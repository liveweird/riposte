import type { PaddleIntent } from "../input/keys";
import type { GameState, MatchConfig } from "../protocol";
import init, { Game } from "../wasm/riposte_wasm";
import { FixedTimestep } from "./fixed-timestep";

/**
 * A server-driven match with client-side prediction — online and vs-CPU play
 * (see ADR 0005).
 *
 * The server is authoritative: every snapshot re-anchors this match through
 * {@link reconcile}, so prediction can only ever run ahead by the time
 * between snapshots — the server always wins. Between snapshots the local WASM
 * core steps with this player's own input; the opponent's paddle is held
 * neutral because their input never reaches this client, so predicting it
 * would be guessing.
 *
 * Created once per server session, then driven by the frame loop:
 * {@link setPlayer} arms it when the welcome arrives, {@link setInput}
 * records intent, {@link reconcile} re-anchors on every snapshot, and
 * {@link advance} returns the state to render.
 */
export class ServerMatch {
  #game: Game;
  #input: PaddleIntent = { up: false, down: false, action: false };
  #playerId: number | null = null;
  #clock = new FixedTimestep();

  private constructor(game: Game) {
    this.#game = game;
  }

  /** Load the WASM core and create a match awaiting its first snapshot,
   * armed with the rules the server will play (ADR 0014) — prediction and
   * authority start from the same rules, so they cannot disagree about them. */
  static async create(config: MatchConfig): Promise<ServerMatch> {
    await init();
    const seed = BigInt(Math.floor(Math.random() * Number.MAX_SAFE_INTEGER));
    return new ServerMatch(Game.with_config(JSON.stringify(config), seed));
  }

  /**
   * Arm prediction for this player (`0` = left paddle, `1` = right, matching
   * the server's slot order). Until then {@link advance} predicts nothing and
   * the client renders raw snapshots.
   */
  setPlayer(playerId: number): void {
    this.#playerId = playerId;
    this.#clock.start(performance.now());
  }

  /** Record this player's intent; consumed by the next predicted tick. */
  setInput(intent: PaddleIntent): void {
    this.#input = { up: intent.up, down: intent.down, action: intent.action };
  }

  /**
   * Re-anchor to an authoritative snapshot. The server's state replaces the
   * prediction wholesale — prediction may run ahead, never diverge.
   */
  reconcile(state: GameState): void {
    this.#game.reconcile(JSON.stringify(state));
  }

  /**
   * Step the prediction up to wall-clock `nowMs` and return the state to
   * render, or `null` before {@link setPlayer} arms the match.
   */
  advance(nowMs: number): GameState | null {
    if (this.#playerId === null) {
      return null;
    }
    this.#clock.advance(nowMs, () => this.#step());
    return JSON.parse(this.#game.state_json()) as GameState;
  }

  /** Free the WASM match. */
  dispose(): void {
    this.#clock.stop();
    this.#game.free();
  }

  #step(): void {
    const { up, down, action } = this.#input;
    // The opponent's paddle is held neutral: their input never reaches this
    // client (ADR 0005).
    if (this.#playerId === 0) {
      this.#game.tick(up, down, action, false, false, false);
    } else {
      this.#game.tick(false, false, false, up, down, action);
    }
  }
}

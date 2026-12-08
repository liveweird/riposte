import type { PaddleIntent } from "../input/keys";
import type { GameState, MatchConfig } from "../protocol";
import init, { Game } from "../wasm/riposte_wasm";
import { FixedTimestep } from "./fixed-timestep";

/**
 * A local match simulated in the browser through the WASM core — no server.
 *
 * Created once per hotseat session, then started and advanced by the frame
 * loop: {@link setInputs} records each paddle's intent and {@link advance}
 * steps the simulation at the core's fixed tick rate, returning the state to
 * render. The rules themselves live in `riposte-core`, the same crate the
 * authoritative server runs.
 */
export class HotseatMatch {
  #game: Game;
  #left: PaddleIntent = { up: false, down: false, action: false };
  #right: PaddleIntent = { up: false, down: false, action: false };
  #clock = new FixedTimestep();

  private constructor(game: Game) {
    this.#game = game;
  }

  /** Load the WASM core and create a fresh, unstarted match with the chosen
   * rules (ADR 0014).
   *
   * The match is seeded from the browser's clock, so the power-up pattern
   * differs between matches while a given seed still replays the same match
   * (ADR 0013). */
  static async create(config: MatchConfig): Promise<HotseatMatch> {
    await init();
    const seed = BigInt(Math.floor(Math.random() * Number.MAX_SAFE_INTEGER));
    return new HotseatMatch(Game.with_config(JSON.stringify(config), seed));
  }

  /** Begin play, serving toward player 2 (the server's convention). */
  start(): void {
    this.#game.start(true);
    this.#clock.start(performance.now());
  }

  /** Record each paddle's intent; consumed by the next {@link advance}. */
  setInputs(left: PaddleIntent, right: PaddleIntent): void {
    this.#left = { up: left.up, down: left.down, action: left.action };
    this.#right = { up: right.up, down: right.down, action: right.action };
  }

  /**
   * Step the simulation up to wall-clock `nowMs` at the core's fixed timestep
   * and return the current state for rendering.
   */
  advance(nowMs: number): GameState {
    this.#clock.advance(nowMs, () => this.#step());
    const state = JSON.parse(this.#game.state_json()) as GameState;
    if (state.status === "Finished") {
      this.#clock.stop();
    }
    return state;
  }

  /** Free the WASM match. */
  dispose(): void {
    this.#game.free();
    this.#clock.stop();
  }

  #step(): void {
    this.#game.tick(
      this.#left.up,
      this.#left.down,
      this.#left.action,
      this.#right.up,
      this.#right.down,
      this.#right.action,
    );
  }
}

import { TICK_RATE } from "../constants";
import type { PaddleIntent } from "../input/keys";
import type { GameState } from "../protocol";
import init, { Game } from "../wasm/riposte_wasm";

const TICK_MS = 1000 / TICK_RATE;
// Cap catch-up after a stalled frame (e.g. a backgrounded tab) so one
// animation frame can never run thousands of ticks.
const MAX_TICKS_PER_FRAME = 8;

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
  #left: PaddleIntent = { up: false, down: false };
  #right: PaddleIntent = { up: false, down: false };
  #running = false;
  #lastMs = 0;
  #carryMs = 0;

  private constructor(game: Game) {
    this.#game = game;
  }

  /** Load the WASM core and create a fresh, unstarted match. */
  static async create(): Promise<HotseatMatch> {
    await init();
    return new HotseatMatch(new Game());
  }

  /** Begin play, serving toward player 2 (the server's convention). */
  start(): void {
    this.#game.start(true);
    this.#running = true;
    this.#lastMs = performance.now();
    this.#carryMs = 0;
  }

  /** Record each paddle's intent; consumed by the next {@link advance}. */
  setInputs(left: PaddleIntent, right: PaddleIntent): void {
    this.#left = { up: left.up, down: left.down };
    this.#right = { up: right.up, down: right.down };
  }

  /**
   * Step the simulation up to wall-clock `nowMs` at the core's fixed timestep
   * and return the current state for rendering.
   */
  advance(nowMs: number): GameState {
    if (this.#running) {
      this.#carryMs += nowMs - this.#lastMs;
      this.#lastMs = nowMs;
      let ticks = 0;
      while (this.#carryMs >= TICK_MS && ticks < MAX_TICKS_PER_FRAME) {
        this.#step();
        ticks += 1;
      }
      if (this.#carryMs >= TICK_MS) {
        // Fell too far behind to catch up; drop the backlog.
        this.#carryMs = 0;
      }
    }
    const state = JSON.parse(this.#game.state_json()) as GameState;
    if (state.status === "Finished") {
      this.#running = false;
    }
    return state;
  }

  /** Free the WASM match. */
  dispose(): void {
    this.#game.free();
    this.#running = false;
  }

  #step(): void {
    this.#game.tick(this.#left.up, this.#left.down, this.#right.up, this.#right.down);
    this.#carryMs -= TICK_MS;
  }
}

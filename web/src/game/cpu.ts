import type { PaddleIntent } from "../input/keys";
import type { GameState } from "../protocol";
import init, { CpuGame, Difficulty } from "../wasm/riposte_wasm";
import { FixedTimestep } from "./fixed-timestep";

/** The CPU's difficulty, as chosen in the UI. */
export type CpuDifficulty = "easy" | "medium" | "hard";

const DIFFICULTIES: Record<CpuDifficulty, Difficulty> = {
  easy: Difficulty.Easy,
  medium: Difficulty.Medium,
  hard: Difficulty.Hard,
};

/**
 * A match against the CPU, simulated in the browser — no server.
 *
 * The human drives the left paddle; the right paddle is driven by the CPU
 * policy in `riposte-core` through the WASM facade (ADR 0008). Created once
 * per session, then started and advanced by the frame loop: {@link setHuman}
 * records intent and {@link advance} steps the simulation at the core's fixed
 * tick rate, returning the state to render.
 */
export class CpuMatch {
  #game: CpuGame;
  #human: PaddleIntent = { up: false, down: false };
  #clock = new FixedTimestep();

  private constructor(game: CpuGame) {
    this.#game = game;
  }

  /** Load the WASM core and create a fresh match at the given difficulty. */
  static async create(difficulty: CpuDifficulty): Promise<CpuMatch> {
    await init();
    return new CpuMatch(new CpuGame(DIFFICULTIES[difficulty], seed()));
  }

  /** Begin play, serving toward the human (the guest gets first touch). */
  start(): void {
    this.#game.start(false);
    this.#clock.start(performance.now());
  }

  /** Record the human's intent; consumed by the next {@link advance}. */
  setHuman(intent: PaddleIntent): void {
    this.#human = { up: intent.up, down: intent.down };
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
    this.#game.tick(this.#human.up, this.#human.down);
  }
}

/**
 * A fresh seed per match, so the CPU's aim error varies between matches —
 * while a single match still replays deterministically from its seed.
 */
function seed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}

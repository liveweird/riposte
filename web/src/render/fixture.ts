import { PADDLE_HEIGHT } from "../constants";
import type { GameState } from "../protocol";
import { DEFAULT_SETTINGS, toConfig } from "../settings";

/**
 * A centred, in-play match state for renderer tests to vary.
 *
 * Test-only fixture: the production bundle never imports this file (Vite
 * builds from the `main.ts` graph alone).
 */
export function matchState(overrides: Partial<GameState> = {}): GameState {
  return {
    tick: 0,
    status: "Playing",
    balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 0, spin: 0 }],
    bricks: [],
    left_paddle: { y: 9, height: PADDLE_HEIGHT, effects: [] },
    right_paddle: { y: 9, height: PADDLE_HEIGHT, effects: [] },
    score: { left: 0, right: 0 },
    serve_ticks: 0,
    serve_right: true,
    power_ups: [],
    spawn_ticks: 400,
    spawn_rng: 1,
    config: toConfig(DEFAULT_SETTINGS),
    ...overrides,
  };
}

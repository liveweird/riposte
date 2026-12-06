import type { GameState } from "../protocol";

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
    ball: { pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 } },
    left_paddle: { y: 9 },
    right_paddle: { y: 9 },
    score: { left: 0, right: 0 },
    serve_ticks: 0,
    serve_right: true,
    ...overrides,
  };
}

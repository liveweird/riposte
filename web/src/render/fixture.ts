import { PADDLE_HEIGHT } from "../constants";
import type { GameState, Paddle } from "../protocol";
import { DEFAULT_SETTINGS, toConfig } from "../settings";

/** A centred paddle with the fields a test usually does not vary defaulted. */
function paddle(overrides: Partial<Paddle> = {}): Paddle {
  return {
    y: 9,
    height: PADDLE_HEIGHT,
    effects: [],
    buffs: [],
    frozen_ticks: 0,
    action_held: false,
    shield_ticks: 0,
    ...overrides,
  };
}

/**
 * Overrides for {@link matchState}: paddles may be varied field by field, so a
 * test that only cares about height need not spell out the rest.
 */
type MatchStateOverrides = Omit<Partial<GameState>, "left_paddle" | "right_paddle"> & {
  left_paddle?: Partial<Paddle>;
  right_paddle?: Partial<Paddle>;
};

/**
 * A centred, in-play match state for renderer tests to vary.
 *
 * Test-only fixture: the production bundle never imports this file (Vite
 * builds from the `main.ts` graph alone).
 */
export function matchState(overrides: MatchStateOverrides = {}): GameState {
  const { left_paddle, right_paddle, ...rest } = overrides;
  return {
    tick: 0,
    status: "Playing",
    balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 0, spin: 0 }],
    bricks: [],
    brick_wave_ticks: 240,
    left_paddle: paddle(left_paddle),
    right_paddle: paddle(right_paddle),
    score: { left: 0, right: 0 },
    serve_ticks: 0,
    serve_right: true,
    power_ups: [],
    spawn_ticks: 400,
    spawn_rng: 1,
    icicles: [],
    fireballs: [],
    magnets: [],
    buff_pickups: [],
    buff_spawn_ticks: 400,
    nitro_ticks: 0,
    config: toConfig(DEFAULT_SETTINGS),
    ...rest,
  };
}

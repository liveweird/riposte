// Rendering constants for the client.
//
// The simulation subset is generated from the core (Tenet 1): `make contract`
// regenerates `sim-constants.ts`, and CI fails if regenerating it changes the
// file. The rendering-only choices below stay hand-written — the sim treats
// paddles as one-dimensional and the ball as a point, so their visual sizes
// belong to the client.

import {
  BALL_RADIUS,
  BALL_SPEED,
  BRICK_CAP,
  BRICK_GHOST_TICKS,
  BRICK_WAVE_TICKS,
  COURT_HEIGHT,
  COURT_WIDTH,
  EFFECT_TICKS,
  MAGNET_FORCE,
  MAGNET_RANGE,
  MAX_BALL_SPEED,
  MAX_POWER_UPS,
  PADDLE_HEIGHT,
  PADDLE_INSET,
  PADDLE_POWERUP_DRIFT_SPEED,
  POWERUP_LIFETIME_TICKS,
  POWERUP_RADIUS,
  SERVE_DELAY_TICKS,
  SPAWN_MAX_TICKS,
  SPAWN_MIN_TICKS,
  SPEED_INCREMENT,
  SPIN_STRENGTH_DEFAULT,
  TICK_RATE,
  TOXIC_LIFETIME_TICKS,
  WALL_BEHIND,
  WINNING_SCORE,
} from "./sim-constants";

export {
  BALL_RADIUS,
  BALL_SPEED,
  BRICK_CAP,
  BRICK_GHOST_TICKS,
  BRICK_WAVE_TICKS,
  COURT_HEIGHT,
  COURT_WIDTH,
  EFFECT_TICKS,
  MAGNET_FORCE,
  MAGNET_RANGE,
  MAX_BALL_SPEED,
  MAX_POWER_UPS,
  PADDLE_HEIGHT,
  PADDLE_INSET,
  PADDLE_POWERUP_DRIFT_SPEED,
  POWERUP_LIFETIME_TICKS,
  POWERUP_RADIUS,
  SERVE_DELAY_TICKS,
  SPAWN_MAX_TICKS,
  SPAWN_MIN_TICKS,
  SPEED_INCREMENT,
  SPIN_STRENGTH_DEFAULT,
  TICK_RATE,
  TOXIC_LIFETIME_TICKS,
  WALL_BEHIND,
  WINNING_SCORE,
};

// Rendering-only choices (the sim treats paddles as one-dimensional):
export const PADDLE_WIDTH = 0.5;
export const BALL_SIZE = BALL_RADIUS * 2;

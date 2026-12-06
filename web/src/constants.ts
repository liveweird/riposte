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
  COURT_HEIGHT,
  COURT_WIDTH,
  MAX_BALL_SPEED,
  PADDLE_HEIGHT,
  PADDLE_INSET,
  PADDLE_POWERUP_DRIFT_SPEED,
  POWERUP_RADIUS,
  TICK_RATE,
  WALL_BEHIND,
} from "./sim-constants";

export {
  BALL_RADIUS,
  BALL_SPEED,
  COURT_HEIGHT,
  COURT_WIDTH,
  MAX_BALL_SPEED,
  PADDLE_HEIGHT,
  PADDLE_INSET,
  PADDLE_POWERUP_DRIFT_SPEED,
  POWERUP_RADIUS,
  TICK_RATE,
  WALL_BEHIND,
};

// Rendering-only choices (the sim treats paddles as one-dimensional):
export const PADDLE_WIDTH = 0.5;
export const BALL_SIZE = BALL_RADIUS * 2;

// Rendering-relevant subset of `riposte-core::sim` constants.
//
// TODO(contract): consider deriving these from the core instead of mirroring.

export const TICK_RATE = 60;

export const COURT_WIDTH = 32;
export const COURT_HEIGHT = 18;
export const PADDLE_HEIGHT = 4;
export const PADDLE_INSET = 1;
export const BALL_RADIUS = 0.4;

// Rendering-only choices (the sim treats paddles as one-dimensional):
export const PADDLE_WIDTH = 0.5;
export const BALL_SIZE = BALL_RADIUS * 2;

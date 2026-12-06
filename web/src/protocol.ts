// Mirror of the Rust contract in `riposte-protocol` / `riposte-core`.
//
// TODO(contract): replace with ts-rs–generated types so client and server can
// never drift (see docs/adr/0001). Hand-mirrored for Milestone 1 only.

export type MatchStatus = "Waiting" | "Playing" | "Finished";

export interface Vec2 {
  x: number;
  y: number;
}

export interface Ball {
  pos: Vec2;
  vel: Vec2;
}

export interface Paddle {
  y: number;
}

export interface Score {
  left: number;
  right: number;
}

export interface GameState {
  tick: number;
  status: MatchStatus;
  ball: Ball;
  left_paddle: Paddle;
  right_paddle: Paddle;
  score: Score;
  /**
   * Ticks until the next serve; 0 means the ball is live (or the match has
   * not started). After a point the ball waits at centre for this many ticks.
   */
  serve_ticks: number;
  /** Which side the ball will be served toward when the countdown ends. */
  serve_right: boolean;
}

/** Messages a client sends to the server. */
export type ClientMessage =
  | { type: "join"; name: string }
  | { type: "ready" }
  | { type: "input"; up: boolean; down: boolean }
  | { type: "ping"; t: number };

/** Messages the server sends to a client. */
export type ServerMessage =
  | { type: "welcome"; player_id: number; match_id: number }
  | { type: "snapshot"; state: GameState }
  | { type: "score"; scorer: number; score: Score }
  | { type: "match_end"; winner: number }
  | { type: "pong"; t: number }
  | { type: "error"; message: string };

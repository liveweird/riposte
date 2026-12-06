// GENERATED FROM RUST — DO NOT EDIT.
// Source: crates/riposte-core/src/{state,cpu}.rs and
// crates/riposte-protocol/src/lib.rs. Regenerate with: make contract

export type Vec2 = { x: number; y: number };

export type Ball = { pos: Vec2; vel: Vec2 };

export type Paddle = { y: number };

export type Score = { left: number; right: number };

export type MatchStatus = "Waiting" | "Playing" | "Finished";

export type GameState = {
  tick: number;
  status: MatchStatus;
  ball: Ball;
  left_paddle: Paddle;
  right_paddle: Paddle;
  score: Score;
  /**
   * Ticks until the next serve; `0` means the ball is live (or the match
   * has not started). After a point the ball waits at centre for this many
   * ticks before being served.
   *
   * `serde(default)` keeps snapshots from before this field existed
   * parseable: a missing countdown means "no pending serve", which is what
   * those snapshots meant anyway.
   */
  serve_ticks: number;
  /**
   * Which side the ball will be served toward once `serve_ticks` reaches
   * zero — the player who conceded the point. Only meaningful while
   * `serve_ticks` is non-zero.
   */
  serve_right: boolean;
};

export type Difficulty = "easy" | "medium" | "hard";

export type ClientMessage =
  | { type: "join"; name: string }
  | { type: "join_cpu"; difficulty: Difficulty }
  | { type: "ready" }
  | { type: "input"; up: boolean; down: boolean }
  | { type: "ping"; t: number };

export type ServerMessage =
  | { type: "welcome"; player_id: number; match_id: number }
  | { type: "snapshot"; state: GameState }
  | { type: "score"; scorer: number; score: Score }
  | { type: "match_end"; winner: number }
  | { type: "pong"; t: number }
  | { type: "error"; message: string };

// GENERATED FROM RUST — DO NOT EDIT.
// Source: crates/riposte-core/src/{state,cpu}.rs and
// crates/riposte-protocol/src/lib.rs. Regenerate with: make contract

export type Vec2 = { x: number; y: number };

export type PowerUpKind =
  | "ball_faster"
  | "paddle_longer"
  | "paddle_shorter"
  | "paddle_faster"
  | "paddle_slower"
  | "extra_ball"
  | "wall"
  | "toxic_ball";

export type ActiveEffect = {
  /**
   * Which power-up the effect came from.
   */
  kind: PowerUpKind;
  /**
   * Ticks left before the effect expires.
   */
  ticks: number;
};

export type PowerUp = {
  /**
   * Which power-up this is.
   */
  kind: PowerUpKind;
  /**
   * Where it sits — its centre.
   */
  pos: Vec2;
  /**
   * Ticks left before it expires untouched.
   */
  ticks: number;
};

export type Ball = {
  pos: Vec2;
  vel: Vec2;
  /**
   * Remaining life of a toxic ball; `0` means the ball is ordinary.
   */
  toxic_ticks: number;
};

export type Paddle = {
  y: number;
  /**
   * Live height: the base height times the active size effects' factors.
   */
  height: number;
  /**
   * Power-up effects running on this paddle, each with its own timer.
   */
  effects: Array<ActiveEffect>;
};

export type Score = { left: number; right: number };

export type MatchStatus = "Waiting" | "Playing" | "Finished";

export type GameState = {
  tick: number;
  status: MatchStatus;
  /**
   * Every ball on the court. A rally usually carries one; extra-ball and the
   * toxic ball add more (ADR 0013).
   */
  balls: Array<Ball>;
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
  /**
   * Power-ups waiting on the court (ADR 0013).
   */
  power_ups: Array<PowerUp>;
  /**
   * Ticks until the next power-up spawn attempt.
   */
  spawn_ticks: number;
  /**
   * The seeded generator that drives spawning, so a match replays exactly
   * from its seed. Seeded from the wall clock on the server and from
   * `Math.random` in the browser.
   */
  spawn_rng: number;
};

export type Difficulty = "easy" | "medium" | "hard";

export type ClientMessage =
  | { type: "join"; name: string }
  | { type: "join_cpu"; difficulty: Difficulty }
  | { type: "input"; up: boolean; down: boolean }
  | { type: "ping"; t: number };

export type ServerMessage =
  | { type: "welcome"; player_id: number; match_id: number }
  | { type: "snapshot"; state: GameState }
  | { type: "pong"; t: number }
  | { type: "error"; message: string };

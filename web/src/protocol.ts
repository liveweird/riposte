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
  | "toxic_ball"
  | "magnet_attract"
  | "magnet_repel"
  | "controls_reversed";

export type BuffKind = "freeze" | "rapid" | "shield" | "nitro" | "fireball";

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

export type BuffPickup = {
  /**
   * Which buff this is.
   */
  kind: BuffKind;
  /**
   * Where it sits — its centre.
   */
  pos: Vec2;
  /**
   * Ticks left before it expires untouched.
   */
  ticks: number;
};

export type Icicle = {
  /**
   * The icicle's position.
   */
  pos: Vec2;
  /**
   * The icicle's velocity, in court units per second.
   */
  vel: Vec2;
};

export type Fireball = {
  /**
   * The fireball's position.
   */
  pos: Vec2;
  /**
   * The fireball's velocity, in court units per second.
   */
  vel: Vec2;
};

export type Magnet = {
  /**
   * The magnet's position — the field radiates from here.
   */
  pos: Vec2;
  /**
   * Which field this is: `true` pulls the ball toward the magnet, `false`
   * pushes it away.
   */
  attracting: boolean;
  /**
   * Ticks left before the field fades.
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
  /**
   * The ball's spin: a signed scalar. Positive rotates its heading
   * counter-clockwise in flight; a moving paddle imparts it at contact and it
   * decays over time (ADR 0019). `serde(default)` keeps pre-spin snapshots
   * parseable: a missing field means an ordinary, unspun ball.
   */
  spin: number;
};

export type Brick = {
  /**
   * The brick's centre.
   */
  pos: Vec2;
  /**
   * The brick's full width.
   */
  width: number;
  /**
   * The brick's full height.
   */
  height: number;
  /**
   * Ticks left before the brick solidifies: while positive the brick ghosts
   * and the ball passes through it. `serde(default)` keeps pre-wave bricks
   * parseable: a missing window means a solid brick, which is what they
   * were.
   */
  ghost_ticks: number;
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
  /**
   * The usable buffs this paddle holds, ready to spend with the action
   * button (ADR 0020). A usable buff is banked when it is caught and spent
   * later, at the player's chosen moment — unlike a power-up, which fires
   * the instant it is caught. `serde(default)` keeps pre-buff snapshots
   * parseable: a missing field means an empty inventory.
   */
  buffs: Array<BuffKind>;
  /**
   * Ticks this paddle is frozen for: while positive the paddle cannot move
   * (ADR 0020). An icicle sets this on arrival. `serde(default)` keeps
   * pre-freeze snapshots parseable.
   */
  frozen_ticks: number;
  /**
   * Whether the action button was held on the previous tick, so the sim
   * spends a buff on the press edge rather than every tick the key stays
   * down (ADR 0020). `serde(default)` keeps pre-action snapshots parseable.
   */
  action_held: boolean;
  /**
   * Ticks the paddle's shield is raised for: while positive, the power-ups
   * drifting toward this paddle's plane are turned aside instead of caught
   * (ADR 0023). `serde(default)` keeps pre-shield snapshots parseable.
   */
  shield_ticks: number;
};

export type Score = { left: number; right: number };

export type MatchConfig = {
  /**
   * Points required to win the match.
   */
  winning_score: number;
  /**
   * Initial ball speed, in court units per second.
   */
  ball_speed: number;
  /**
   * Speed added to the ball on every paddle hit (rallies accelerate).
   */
  speed_increment: number;
  /**
   * Upper bound on ball speed.
   */
  max_ball_speed: number;
  /**
   * Ticks the ball waits at centre after a point before being served again.
   */
  serve_delay_ticks: number;
  /**
   * Lower end of the power-up spawn window, in ticks.
   */
  spawn_min_ticks: number;
  /**
   * Upper end of the power-up spawn window, in ticks.
   */
  spawn_max_ticks: number;
  /**
   * The most power-ups on the court at once.
   */
  max_power_ups: number;
  /**
   * A power-up expires untouched after this many ticks.
   */
  power_up_lifetime_ticks: number;
  /**
   * A paddle effect lasts this many ticks.
   */
  effect_ticks: number;
  /**
   * A toxic ball lives this many ticks.
   */
  toxic_lifetime_ticks: number;
  /**
   * How hard a moving paddle spins the ball: a multiplier on the spin
   * imparted at contact. `0` is no curl, `1` the base feel, above it more
   * (ADR 0019). `serde(default)` keeps pre-spin configs parseable, folding a
   * config that names no spin to the base feel.
   */
  spin_strength: number;
  /**
   * How far a magnet's field reaches, in court units (ADR 0025). `serde
   * (default)` keeps pre-magnet configs parseable, folding a config that
   * names no reach to the court's standing range.
   */
  magnet_range: number;
  /**
   * How hard a magnet's field bends the ball, in court units per second
   * (ADR 0025). `serde(default)` keeps pre-magnet configs parseable.
   */
  magnet_force: number;
  /**
   * Ticks between brick waves (ADR 0026). `serde(default)` keeps pre-brick
   * configs parseable, folding a config that names no cadence to the
   * standing one.
   */
  brick_wave_ticks: number;
  /**
   * The most bricks standing at once (ADR 0026). `serde(default)` keeps
   * pre-brick configs parseable.
   */
  brick_cap: number;
  /**
   * Ticks a brick ghosts before it solidifies (ADR 0026). `serde(default)`
   * keeps pre-brick configs parseable.
   */
  brick_ghost_ticks: number;
};

export type MatchStatus = "Waiting" | "Playing" | "Finished";

export type GameState = {
  tick: number;
  status: MatchStatus;
  /**
   * Every ball on the court. A rally usually carries one; extra-ball and the
   * toxic ball add more (ADR 0013).
   */
  balls: Array<Ball>;
  /**
   * The bricks standing in the court's central section (ADR 0018, ADR
   * 0026): they wave in — every so often a few spawn ghosting at random
   * central positions, solidify, and stand until the ball breaks them. The
   * court starts with none; the waves build the field and the rally erodes
   * it. `serde(default)` keeps snapshots from before bricks existed
   * parseable: a missing field means no bricks, which is what those matches
   * had anyway.
   */
  bricks: Array<Brick>;
  /**
   * Ticks until the next brick wave (ADR 0026): on its own cadence from the
   * power-up and buff spawns. When it reaches zero a wave of bricks spawns
   * and the countdown resets. `serde(default)` keeps pre-wave snapshots
   * parseable: a missing countdown means the wave is due, which is harmless.
   */
  brick_wave_ticks: number;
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
  /**
   * The icicles in flight toward the paddles (ADR 0020): the projectiles a
   * spent freeze buff fires. `serde(default)` keeps pre-icicle snapshots
   * parseable: a missing field means no icicles, which is what those matches
   * had anyway.
   */
  icicles: Array<Icicle>;
  /**
   * The fireballs in flight toward the paddles (ADR 0023): the projectiles a
   * spent fireball buff fires. On arrival one wins the point for its spender.
   * `serde(default)` keeps pre-fireball snapshots parseable.
   */
  fireballs: Array<Fireball>;
  /**
   * The magnets floating in the middle of the court (ADR 0025): fields a
   * caught magnet power-up deploys, bending every ball within their reach
   * until they fade. `serde(default)` keeps pre-magnet snapshots parseable.
   */
  magnets: Array<Magnet>;
  /**
   * The usable buffs waiting on the court, to be caught and banked (ADR
   * 0020). `serde(default)` keeps pre-buff snapshots parseable.
   */
  buff_pickups: Array<BuffPickup>;
  /**
   * Ticks until the next buff-pickup spawn attempt (ADR 0020), on its own
   * cadence from the power-up spawn. `serde(default)` keeps pre-buff
   * snapshots parseable.
   */
  buff_spawn_ticks: number;
  /**
   * Ticks the nitro is accelerating every ball for (ADR 0023): while positive
   * the balls move faster than their own velocity carries them. `serde(default)`
   * keeps pre-nitro snapshots parseable.
   */
  nitro_ticks: number;
  /**
   * The rules this match is played with (ADR 0014). `serde(default)` keeps
   * snapshots from before the config existed parseable: a missing config
   * means the defaults, which is what those matches played with anyway.
   */
  config: MatchConfig;
};

export type Difficulty = "easy" | "medium" | "hard";

export type ClientMessage =
  | { type: "create_room"; config: MatchConfig }
  | { type: "join_room"; code: string }
  | { type: "join_cpu"; difficulty: Difficulty; config: MatchConfig }
  | { type: "ready"; ready: boolean }
  | { type: "rematch" }
  | { type: "input"; up: boolean; down: boolean; action: boolean }
  | { type: "ping"; t: number };

export type ServerMessage =
  | { type: "seated"; code: string; player_id: number; config: MatchConfig }
  | {
      type: "lobby";
      host_connected: boolean;
      guest_connected: boolean;
      host_ready: boolean;
      guest_ready: boolean;
    }
  | { type: "snapshot"; state: GameState }
  | { type: "pong"; t: number }
  | { type: "error"; message: string };

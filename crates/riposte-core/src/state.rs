//! Core game-state types.
//!
//! These are plain, serializable data — the same shapes travel over the wire and
//! into WebAssembly. All behaviour lives in [`crate::sim`].

use crate::sim::{
    BRICK_CAP, BRICK_GHOST_TICKS, BRICK_WAVE_TICKS, MAGNET_FORCE, MAGNET_RANGE,
    SPIN_STRENGTH_DEFAULT,
};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// A point in logical court space (not pixels). Rendering maps these to screen.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
pub struct Vec2 {
    pub x: f64,
    pub y: f64,
}

/// The ball: the position of its centre and its velocity in units per second.
///
/// `toxic_ticks` counts a cursed ball's life down: `0` is an ordinary ball,
/// while a positive value marks a toxic ball — it curses whoever strikes it and
/// expires when the count reaches zero (ADR 0013). `spin` is the ball's curl:
/// a signed scalar a moving paddle imparts at contact, which rotates the
/// ball's heading in flight and decays over time (ADR 0019).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
pub struct Ball {
    pub pos: Vec2,
    pub vel: Vec2,
    /// Remaining life of a toxic ball; `0` means the ball is ordinary.
    pub toxic_ticks: u32,
    /// The ball's spin: a signed scalar. Positive rotates its heading
    /// counter-clockwise in flight; a moving paddle imparts it at contact and it
    /// decays over time (ADR 0019). `serde(default)` keeps pre-spin snapshots
    /// parseable: a missing field means an ordinary, unspun ball.
    #[serde(default)]
    pub spin: f64,
}

/// A brick in the court's central section (ADR 0018, ADR 0026): an axis-aligned
/// block the ball bounces off and destroys. Only living bricks travel — a
/// destroyed brick leaves the list, so the snapshot carries exactly what the
/// court shows. A brick waves in: it spawns ghosting — transparent, the ball
/// passes straight through — and solidifies after its window, when it begins to
/// bounce and break.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
pub struct Brick {
    /// The brick's centre.
    pub pos: Vec2,
    /// The brick's full width.
    pub width: f64,
    /// The brick's full height.
    pub height: f64,
    /// Ticks left before the brick solidifies: while positive the brick ghosts
    /// and the ball passes through it. `serde(default)` keeps pre-wave bricks
    /// parseable: a missing window means a solid brick, which is what they
    /// were.
    #[serde(default)]
    pub ghost_ticks: u32,
}

/// A vertical paddle, identified by the y-coordinate of its centre.
///
/// `height` is the paddle's live height — the base height scaled by whichever
/// size effects are running — so the renderer draws exactly what the sim
/// computes (ADR 0013). `effects` are the power-up effects currently running on
/// this paddle, each with its own expiry timer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct Paddle {
    pub y: f64,
    /// Live height: the base height times the active size effects' factors.
    pub height: f64,
    /// Power-up effects running on this paddle, each with its own timer.
    pub effects: Vec<ActiveEffect>,
    /// The usable buffs this paddle holds, ready to spend with the action
    /// button (ADR 0020). A usable buff is banked when it is caught and spent
    /// later, at the player's chosen moment — unlike a power-up, which fires
    /// the instant it is caught. `serde(default)` keeps pre-buff snapshots
    /// parseable: a missing field means an empty inventory.
    #[serde(default)]
    pub buffs: Vec<BuffKind>,
    /// Ticks this paddle is frozen for: while positive the paddle cannot move
    /// (ADR 0020). An icicle sets this on arrival. `serde(default)` keeps
    /// pre-freeze snapshots parseable.
    #[serde(default)]
    pub frozen_ticks: u32,
    /// Whether the action button was held on the previous tick, so the sim
    /// spends a buff on the press edge rather than every tick the key stays
    /// down (ADR 0020). `serde(default)` keeps pre-action snapshots parseable.
    #[serde(default)]
    pub action_held: bool,
    /// Ticks the paddle's shield is raised for: while positive, the power-ups
    /// drifting toward this paddle's plane are turned aside instead of caught
    /// (ADR 0023). `serde(default)` keeps pre-shield snapshots parseable.
    #[serde(default)]
    pub shield_ticks: u32,
}

/// One power-up effect running on a paddle, with its own expiry timer.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
pub struct ActiveEffect {
    /// Which power-up the effect came from.
    pub kind: PowerUpKind,
    /// Ticks left before the effect expires.
    pub ticks: u32,
}

/// The power-ups of the court (ADR 0013, ADR 0017).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum PowerUpKind {
    /// Every ball speeds up. Springs off the ball; positive.
    BallFaster,
    /// The paddle grows. Springs off a paddle; positive.
    PaddleLonger,
    /// The paddle shrinks. Springs off a paddle; negative.
    PaddleShorter,
    /// The paddle moves faster. Springs off a paddle; positive.
    PaddleFaster,
    /// The paddle moves slower. Springs off a paddle; negative.
    PaddleSlower,
    /// A second ball joins the court. Springs off the ball; positive.
    ExtraBall,
    /// A full-height barrier rises behind the paddle. Springs off a paddle;
    /// positive.
    Wall,
    /// A cursed ball joins; striking it curses the striker. Springs off the
    /// ball; negative.
    ToxicBall,
    /// A field pulls the ball toward a floating magnet. Springs off a paddle;
    /// positive.
    MagnetAttract,
    /// A field pushes the ball away from a floating magnet. Springs off a
    /// paddle; positive.
    MagnetRepel,
    /// The paddle's controls are reversed: up pulls down, down pulls up.
    /// Springs off a paddle; negative.
    ControlsReversed,
}

/// A power-up waiting on the court.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
pub struct PowerUp {
    /// Which power-up this is.
    pub kind: PowerUpKind,
    /// Where it sits — its centre.
    pub pos: Vec2,
    /// Ticks left before it expires untouched.
    pub ticks: u32,
}

/// A usable buff: a consumable effect a player catches, banks, and spends with
/// the action button (ADR 0020). Where a [`PowerUpKind`] fires the moment it is
/// caught, a buff waits in the paddle's inventory until its player chooses to
/// spend it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum BuffKind {
    /// Fire an icicle that freezes the opponent's paddle where it lands.
    Freeze,
    /// Speed your own paddle up for a short burst (ADR 0023).
    Rapid,
    /// Raise a shield that turns aside the power-ups drifting toward you
    /// (ADR 0023).
    Shield,
    /// Accelerate every ball for a very short burst (ADR 0023).
    Nitro,
    /// Fire a fireball that wins the point outright when it lands (ADR 0023).
    Fireball,
}

/// A usable buff waiting on the court, to be caught and banked (ADR 0020). It
/// drifts toward the nearer paddle like a paddle power-up, but catching it
/// stocks the inventory rather than firing an effect.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
pub struct BuffPickup {
    /// Which buff this is.
    pub kind: BuffKind,
    /// Where it sits — its centre.
    pub pos: Vec2,
    /// Ticks left before it expires untouched.
    pub ticks: u32,
}

/// An icicle in flight toward the opponent's paddle (ADR 0020): the projectile
/// a spent [`BuffKind::Freeze`] fires. It flies straight from the spender's
/// plane and freezes the far paddle on arrival; a point clears it with the rest
/// of the court.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
pub struct Icicle {
    /// The icicle's position.
    pub pos: Vec2,
    /// The icicle's velocity, in court units per second.
    pub vel: Vec2,
}

/// A fireball in flight toward the opponent's paddle (ADR 0023): the projectile
/// a spent fireball buff fires. It flies straight from the spender's plane and,
/// on arrival, wins the point for the spender — the far paddle's owner loses it.
/// Like the icicle it ignores walls, bricks, and the ball.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
pub struct Fireball {
    /// The fireball's position.
    pub pos: Vec2,
    /// The fireball's velocity, in court units per second.
    pub vel: Vec2,
}

/// A magnet floating in the middle of the court (ADR 0025): a field that pulls
/// or pushes every ball within its reach, anchored to this object rather than
/// to a paddle. It is deployed when a paddle catches a magnet power-up and
/// fades when its window runs out.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
pub struct Magnet {
    /// The magnet's position — the field radiates from here.
    pub pos: Vec2,
    /// Which field this is: `true` pulls the ball toward the magnet, `false`
    /// pushes it away.
    pub attracting: bool,
    /// Ticks left before the field fades.
    pub ticks: u32,
}

/// The rules a match is played with (ADR 0014).
///
/// Every knob the court bends lives here, so a match can be tuned without
/// touching the code — the defaults are the rules the game has always played
/// with. The config travels with the state: the same rules tick the
/// authoritative server, the WASM core, and every client's prediction, and a
/// snapshot missing the config parses as the defaults.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
pub struct MatchConfig {
    /// Points required to win the match.
    pub winning_score: u32,
    /// Initial ball speed, in court units per second.
    pub ball_speed: f64,
    /// Speed added to the ball on every paddle hit (rallies accelerate).
    pub speed_increment: f64,
    /// Upper bound on ball speed.
    pub max_ball_speed: f64,
    /// Ticks the ball waits at centre after a point before being served again.
    pub serve_delay_ticks: u32,
    /// Lower end of the power-up spawn window, in ticks.
    pub spawn_min_ticks: u32,
    /// Upper end of the power-up spawn window, in ticks.
    pub spawn_max_ticks: u32,
    /// The most power-ups on the court at once.
    pub max_power_ups: u32,
    /// A power-up expires untouched after this many ticks.
    pub power_up_lifetime_ticks: u32,
    /// A paddle effect lasts this many ticks.
    pub effect_ticks: u32,
    /// A toxic ball lives this many ticks.
    pub toxic_lifetime_ticks: u32,
    /// How hard a moving paddle spins the ball: a multiplier on the spin
    /// imparted at contact. `0` is no curl, `1` the base feel, above it more
    /// (ADR 0019). `serde(default)` keeps pre-spin configs parseable, folding a
    /// config that names no spin to the base feel.
    #[serde(default = "spin_strength_default")]
    pub spin_strength: f64,
    /// How far a magnet's field reaches, in court units (ADR 0025). `serde
    /// (default)` keeps pre-magnet configs parseable, folding a config that
    /// names no reach to the court's standing range.
    #[serde(default = "magnet_range_default")]
    pub magnet_range: f64,
    /// How hard a magnet's field bends the ball, in court units per second
    /// (ADR 0025). `serde(default)` keeps pre-magnet configs parseable.
    #[serde(default = "magnet_force_default")]
    pub magnet_force: f64,
    /// Ticks between brick waves (ADR 0026). `serde(default)` keeps pre-brick
    /// configs parseable, folding a config that names no cadence to the
    /// standing one.
    #[serde(default = "brick_wave_ticks_default")]
    pub brick_wave_ticks: u32,
    /// The most bricks standing at once (ADR 0026). `serde(default)` keeps
    /// pre-brick configs parseable.
    #[serde(default = "brick_cap_default")]
    pub brick_cap: u32,
    /// Ticks a brick ghosts before it solidifies (ADR 0026). `serde(default)`
    /// keeps pre-brick configs parseable.
    #[serde(default = "brick_ghost_ticks_default")]
    pub brick_ghost_ticks: u32,
}

/// The wire default for a config that names no spin strength: the base feel
/// (ADR 0019). This is the first MatchConfig field to carry a wire default —
/// the earlier knobs folded to their constants only through the config's own
/// `Default`.
fn spin_strength_default() -> f64 {
    SPIN_STRENGTH_DEFAULT
}

/// The wire defaults for the magnets' and bricks' standing tuning (ADR 0025,
/// ADR 0026): a config that names none of them folds to the constants the court
/// has always played with.
fn magnet_range_default() -> f64 {
    MAGNET_RANGE
}

fn magnet_force_default() -> f64 {
    MAGNET_FORCE
}

fn brick_wave_ticks_default() -> u32 {
    BRICK_WAVE_TICKS
}

fn brick_cap_default() -> u32 {
    BRICK_CAP as u32
}

fn brick_ghost_ticks_default() -> u32 {
    BRICK_GHOST_TICKS
}

/// Whether play is live or the match has ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
pub enum MatchStatus {
    /// Waiting for players to be ready.
    Waiting,
    /// The rally is live.
    Playing,
    /// A player has reached the winning score.
    Finished,
}

/// Points scored by each side.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Score {
    pub left: u32,
    pub right: u32,
}

/// The full authoritative state of a match at one instant.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct GameState {
    pub tick: u64,
    pub status: MatchStatus,
    /// Every ball on the court. A rally usually carries one; extra-ball and the
    /// toxic ball add more (ADR 0013).
    pub balls: Vec<Ball>,
    /// The bricks standing in the court's central section (ADR 0018, ADR
    /// 0026): they wave in — every so often a few spawn ghosting at random
    /// central positions, solidify, and stand until the ball breaks them. The
    /// court starts with none; the waves build the field and the rally erodes
    /// it. `serde(default)` keeps snapshots from before bricks existed
    /// parseable: a missing field means no bricks, which is what those matches
    /// had anyway.
    #[serde(default)]
    pub bricks: Vec<Brick>,
    /// Ticks until the next brick wave (ADR 0026): on its own cadence from the
    /// power-up and buff spawns. When it reaches zero a wave of bricks spawns
    /// and the countdown resets. `serde(default)` keeps pre-wave snapshots
    /// parseable: a missing countdown means the wave is due, which is harmless.
    #[serde(default)]
    pub brick_wave_ticks: u32,
    pub left_paddle: Paddle,
    pub right_paddle: Paddle,
    pub score: Score,
    /// Ticks until the next serve; `0` means the ball is live (or the match
    /// has not started). After a point the ball waits at centre for this many
    /// ticks before being served.
    ///
    /// `serde(default)` keeps snapshots from before this field existed
    /// parseable: a missing countdown means "no pending serve", which is what
    /// those snapshots meant anyway.
    #[serde(default)]
    pub serve_ticks: u32,
    /// Which side the ball will be served toward once `serve_ticks` reaches
    /// zero — the player who conceded the point. Only meaningful while
    /// `serve_ticks` is non-zero.
    #[serde(default)]
    pub serve_right: bool,
    /// Power-ups waiting on the court (ADR 0013).
    pub power_ups: Vec<PowerUp>,
    /// Ticks until the next power-up spawn attempt.
    pub spawn_ticks: u32,
    /// The seeded generator that drives spawning, so a match replays exactly
    /// from its seed. Seeded from the wall clock on the server and from
    /// `Math.random` in the browser.
    pub spawn_rng: u64,
    /// The icicles in flight toward the paddles (ADR 0020): the projectiles a
    /// spent freeze buff fires. `serde(default)` keeps pre-icicle snapshots
    /// parseable: a missing field means no icicles, which is what those matches
    /// had anyway.
    #[serde(default)]
    pub icicles: Vec<Icicle>,
    /// The fireballs in flight toward the paddles (ADR 0023): the projectiles a
    /// spent fireball buff fires. On arrival one wins the point for its spender.
    /// `serde(default)` keeps pre-fireball snapshots parseable.
    #[serde(default)]
    pub fireballs: Vec<Fireball>,
    /// The magnets floating in the middle of the court (ADR 0025): fields a
    /// caught magnet power-up deploys, bending every ball within their reach
    /// until they fade. `serde(default)` keeps pre-magnet snapshots parseable.
    #[serde(default)]
    pub magnets: Vec<Magnet>,
    /// The usable buffs waiting on the court, to be caught and banked (ADR
    /// 0020). `serde(default)` keeps pre-buff snapshots parseable.
    #[serde(default)]
    pub buff_pickups: Vec<BuffPickup>,
    /// Ticks until the next buff-pickup spawn attempt (ADR 0020), on its own
    /// cadence from the power-up spawn. `serde(default)` keeps pre-buff
    /// snapshots parseable.
    #[serde(default)]
    pub buff_spawn_ticks: u32,
    /// Ticks the nitro is accelerating every ball for (ADR 0023): while positive
    /// the balls move faster than their own velocity carries them. `serde(default)`
    /// keeps pre-nitro snapshots parseable.
    #[serde(default)]
    pub nitro_ticks: u32,
    /// The rules this match is played with (ADR 0014). `serde(default)` keeps
    /// snapshots from before the config existed parseable: a missing config
    /// means the defaults, which is what those matches played with anyway.
    #[serde(default)]
    pub config: MatchConfig,
}

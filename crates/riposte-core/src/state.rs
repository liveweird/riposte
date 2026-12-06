//! Core game-state types.
//!
//! These are plain, serializable data — the same shapes travel over the wire and
//! into WebAssembly. All behaviour lives in [`crate::sim`].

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
/// expires when the count reaches zero (ADR 0013).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
pub struct Ball {
    pub pos: Vec2,
    pub vel: Vec2,
    /// Remaining life of a toxic ball; `0` means the ball is ordinary.
    pub toxic_ticks: u32,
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
}

/// One power-up effect running on a paddle, with its own expiry timer.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
pub struct ActiveEffect {
    /// Which power-up the effect came from.
    pub kind: PowerUpKind,
    /// Ticks left before the effect expires.
    pub ticks: u32,
}

/// The eight power-ups of the court (ADR 0013).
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
}

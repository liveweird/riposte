//! Core game-state types.
//!
//! These are plain, serializable data — the same shapes travel over the wire and
//! into WebAssembly. All behaviour lives in [`crate::sim`].

use serde::{Deserialize, Serialize};

/// A point in logical court space (not pixels). Rendering maps these to screen.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Vec2 {
    pub x: f64,
    pub y: f64,
}

/// The ball: the position of its centre and its velocity in units per second.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Ball {
    pub pos: Vec2,
    pub vel: Vec2,
}

/// A vertical paddle, identified by the y-coordinate of its centre.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Paddle {
    pub y: f64,
}

/// Whether play is live or the match has ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum MatchStatus {
    /// Waiting for players to be ready.
    Waiting,
    /// The rally is live.
    Playing,
    /// A player has reached the winning score.
    Finished,
}

/// Points scored by each side.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Score {
    pub left: u32,
    pub right: u32,
}

/// The full authoritative state of a match at one instant.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GameState {
    pub tick: u64,
    pub status: MatchStatus,
    pub ball: Ball,
    pub left_paddle: Paddle,
    pub right_paddle: Paddle,
    pub score: Score,
}

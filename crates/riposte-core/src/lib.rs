//! Deterministic Pong simulation core.
//!
//! This crate is the single source of truth for the rules of Riposte. It is pure
//! and deterministic: a fixed-timestep [`sim::tick`] maps `(state, inputs)` to
//! the next state, with no I/O. It compiles to both native (the authoritative
//! server) and WebAssembly (the browser client).

pub mod cpu;
pub mod input;
pub mod sim;
pub mod state;

pub use cpu::{Cpu, Difficulty};
pub use input::Input;
pub use sim::tick;
pub use state::{
    ActiveEffect, Ball, GameState, MatchConfig, MatchStatus, Paddle, PowerUp, PowerUpKind, Score,
    Vec2,
};

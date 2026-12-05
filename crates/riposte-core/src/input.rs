//! Per-tick player input.
//!
//! Input is abstract so that a keyboard, a CPU policy, or the network can all
//! feed the same simulation.

use serde::{Deserialize, Serialize};

/// What a player is asking for on a single tick.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Input {
    pub up: bool,
    pub down: bool,
}

impl Input {
    /// A neutral input: no movement.
    #[must_use]
    pub const fn neutral() -> Self {
        Self {
            up: false,
            down: false,
        }
    }
}

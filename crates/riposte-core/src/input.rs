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
    /// The action button: spend a held usable buff. The sim acts on the press
    /// edge, so holding the key spends one buff per press, not per tick (ADR
    /// 0020).
    pub action: bool,
}

impl Input {
    /// A neutral input: no movement, no action.
    #[must_use]
    pub const fn neutral() -> Self {
        Self {
            up: false,
            down: false,
            action: false,
        }
    }
}

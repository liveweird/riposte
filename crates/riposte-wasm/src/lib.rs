//! WebAssembly bindings for the Riposte simulation core.
//!
//! A thin facade that lets the browser run local matches with no server:
//! hotseat (two humans, one keyboard) and vs-CPU (a human against the
//! `riposte_core` CPU policy). Every rule still lives in [`riposte_core`];
//! this crate only exposes the simulation to JavaScript through
//! `wasm-bindgen`, so there is a single source of truth for the game (see
//! ADR 0001).

use riposte_core::Difficulty as CoreDifficulty;
use riposte_core::{Cpu, GameState, Input};
use wasm_bindgen::prelude::*;

/// The CPU's difficulty, as the client chooses it.
///
/// Mirrors [`CoreDifficulty`]: `wasm-bindgen` can only export enums defined
/// in this crate, so the conversion lives here — compile-checked, so the two
/// can never drift silently.
#[wasm_bindgen]
pub enum Difficulty {
    /// Slow to react and loose with its aim — beatable.
    Easy,
    /// A steady rally partner.
    Medium,
    /// Sharp tracking with minimal aim error — a real challenge.
    Hard,
}

impl From<Difficulty> for CoreDifficulty {
    fn from(difficulty: Difficulty) -> Self {
        match difficulty {
            Difficulty::Easy => Self::Easy,
            Difficulty::Medium => Self::Medium,
            Difficulty::Hard => Self::Hard,
        }
    }
}

/// A local match the client creates, starts, and advances tick by tick.
///
/// The client drives it from a fixed-timestep loop: [`Game::start`] once, then
/// [`Game::tick`] each tick with both paddles' inputs, reading [`Game::state_json`]
/// to render.
#[wasm_bindgen]
pub struct Game {
    state: GameState,
}

#[wasm_bindgen]
impl Game {
    /// A fresh match in the waiting state, ball and paddles centred.
    #[wasm_bindgen(constructor)]
    #[must_use]
    pub fn new() -> Self {
        Self {
            state: GameState::new(),
        }
    }

    /// Serve the ball toward `serve_right` and begin play.
    pub fn start(&mut self, serve_right: bool) {
        self.state.start(serve_right);
    }

    /// Advance the simulation by exactly one tick with the given paddle inputs.
    pub fn tick(&mut self, left_up: bool, left_down: bool, right_up: bool, right_down: bool) {
        riposte_core::tick(
            &mut self.state,
            Input {
                up: left_up,
                down: left_down,
            },
            Input {
                up: right_up,
                down: right_down,
            },
        );
    }

    /// The current match state as JSON, shaped exactly like the server's
    /// `snapshot` payload so the same client renderer draws both modes.
    pub fn state_json(&self) -> String {
        serde_json::to_string(&self.state).expect("GameState is always serialisable")
    }

    /// Re-anchor this match to an authoritative snapshot, so client-side
    /// prediction reconciles with the server instead of drifting from it.
    ///
    /// Returns `false` only when the snapshot cannot be parsed — which never
    /// happens for a snapshot this client received or produced; the `bool`
    /// keeps the binding total instead of panicking on malformed input.
    pub fn reconcile(&mut self, state_json: &str) -> bool {
        match serde_json::from_str::<GameState>(state_json) {
            Ok(state) => {
                self.state = state;
                true
            }
            Err(_) => false,
        }
    }
}

impl Default for Game {
    fn default() -> Self {
        Self::new()
    }
}

/// A local match against the CPU: the human drives the left paddle, the
/// [`Cpu`] policy in `riposte-core` drives the right.
///
/// The client drives it from the same fixed-timestep loop as [`Game`]:
/// construct once with a difficulty and a seed, [`CpuGame::start`] once, then
/// [`CpuGame::tick`] each tick with the human's input only.
#[wasm_bindgen]
pub struct CpuGame {
    game: Game,
    cpu: Cpu,
}

#[wasm_bindgen]
impl CpuGame {
    /// A fresh match at the given difficulty. `seed` varies the CPU's aim
    /// error; the same seed replays the same match.
    #[wasm_bindgen(constructor)]
    #[must_use]
    pub fn new(difficulty: Difficulty, seed: u32) -> Self {
        Self {
            game: Game::new(),
            cpu: Cpu::new(difficulty.into(), u64::from(seed)),
        }
    }

    /// Serve the ball toward `serve_right` and begin play.
    pub fn start(&mut self, serve_right: bool) {
        self.game.start(serve_right);
    }

    /// Advance the simulation by exactly one tick: the human's input on the
    /// left paddle, the CPU policy's on the right.
    pub fn tick(&mut self, human_up: bool, human_down: bool) {
        let right = self.cpu.input(&self.game.state);
        self.game.tick(human_up, human_down, right.up, right.down);
    }

    /// The current match state as JSON, shaped exactly like the server's
    /// `snapshot` payload so the same client renderer draws every mode.
    pub fn state_json(&self) -> String {
        self.game.state_json()
    }
}

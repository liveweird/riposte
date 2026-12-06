//! WebAssembly bindings for the Riposte simulation core.
//!
//! A thin facade that lets the browser run a local (hotseat) match with no
//! server. Every rule still lives in [`riposte_core`]; this crate only exposes
//! the simulation to JavaScript through `wasm-bindgen`, so there is a single
//! source of truth for the game (see ADR 0001).

use riposte_core::{GameState, Input};
use wasm_bindgen::prelude::*;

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
}

impl Default for Game {
    fn default() -> Self {
        Self::new()
    }
}

//! WebAssembly bindings for the Riposte simulation core.
//!
//! A thin facade that lets the browser run local matches with no server:
//! hotseat (two humans, one keyboard). Every rule still lives in
//! [`riposte_core`]; this crate only exposes the simulation to JavaScript
//! through `wasm-bindgen`, so there is a single source of truth for the game
//! (see ADR 0001).
//!
//! Matches against the CPU are no longer simulated here: the server seats
//! the same `riposte_core` policy for online vs-CPU play (ADR 0011).

use riposte_core::{GameState, Input, MatchConfig};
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

    /// A fresh match seeded for spawning: the browser hotseat seeds from
    /// `Math.random`, so the power-up pattern differs between matches while a
    /// given seed still replays the same match. The core masks a zero seed, so
    /// zero cannot stick.
    #[must_use]
    pub fn with_seed(seed: u64) -> Self {
        Self {
            state: GameState::with_seed(seed),
        }
    }

    /// A fresh match played with the client's chosen rules and seed (ADR
    /// 0014). The config arrives as JSON shaped exactly like the generated
    /// `MatchConfig` type, so client and core cannot disagree about the
    /// schema; a malformed config is an error the caller sees, never a panic.
    /// The error is a plain message: wasm-bindgen throws it as a `JsError` in
    /// the browser, and the facade tests exercise it natively.
    pub fn with_config(config_json: &str, seed: u64) -> Result<Self, String> {
        let config: MatchConfig = serde_json::from_str(config_json)
            .map_err(|error| format!("invalid match config: {error}"))?;
        Ok(Self {
            state: GameState::with_config(config, seed),
        })
    }

    /// Serve the ball toward `serve_right` and begin play.
    pub fn start(&mut self, serve_right: bool) {
        self.state.start(serve_right);
    }

    /// Advance the simulation by exactly one tick with the given paddle inputs.
    /// Each paddle carries its movement and its action button; the sim spends a
    /// held usable buff on the action's press edge (ADR 0020).
    pub fn tick(
        &mut self,
        left_up: bool,
        left_down: bool,
        left_action: bool,
        right_up: bool,
        right_down: bool,
        right_action: bool,
    ) {
        riposte_core::tick(
            &mut self.state,
            Input {
                up: left_up,
                down: left_down,
                action: left_action,
            },
            Input {
                up: right_up,
                down: right_down,
                action: right_action,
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

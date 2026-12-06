//! The CPU opponent: a deterministic policy that drives one paddle.
//!
//! The policy is pure state — it sees the match state and answers with the
//! input for one tick — so it runs wherever the sim runs: in the browser via
//! WASM (local vs-CPU), or later on the authoritative server. It shares the
//! core's rules: no I/O, no wall clock, and the same seed replays the same
//! match.

use crate::input::Input;
use crate::sim::{BALL_RADIUS, COURT_HEIGHT, COURT_WIDTH, PADDLE_INSET};
use crate::state::{Ball, GameState};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use ts_rs::TS;

/// How strongly the CPU plays.
///
/// Serialisable and contract-bound: an online match against the CPU names
/// its tier on the wire (ADR 0011), and the same tier drives the local
/// policy — one vocabulary, one source.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Difficulty {
    /// Slow to react and loose with its aim — beatable.
    Easy,
    /// A steady rally partner.
    Medium,
    /// Sharp tracking with minimal aim error — a real challenge.
    Hard,
}

/// The CPU's tuning knobs, one set per difficulty tier.
#[derive(Debug, Clone, Copy)]
struct Tuning {
    /// Ticks between target updates while the ball approaches: the CPU's
    /// reaction delay.
    reaction_ticks: u32,
    /// Half-width of the CPU's aim error, in court units. The CPU aims at the
    /// ball's intercept offset by up to this much, so large values make it
    /// miss.
    aim_error: f64,
}

impl Difficulty {
    /// The tuning for this tier.
    const fn tuning(self) -> Tuning {
        match self {
            Self::Easy => Tuning {
                reaction_ticks: 30,
                aim_error: 2.2,
            },
            Self::Medium => Tuning {
                reaction_ticks: 15,
                aim_error: 1.0,
            },
            Self::Hard => Tuning {
                reaction_ticks: 4,
                aim_error: 0.4,
            },
        }
    }
}

/// A tiny deterministic generator (xorshift64\*) so the aim error varies from
/// tick to tick without a dependency — and replays identically from the same
/// seed.
#[derive(Debug, Clone)]
struct Rng(u64);

impl Rng {
    const fn new(seed: u64) -> Self {
        // Zero is a fixed point of xorshift, so mask the seed to a nonzero
        // state.
        Self(seed | 1)
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }

    /// A uniform value in `[-1, 1]`.
    fn unit(&mut self) -> f64 {
        // 53 bits of the generator — below 2^53, so the cast is exact.
        (self.next_u64() >> 11) as f64 / (u64::MAX >> 11) as f64 * 2.0 - 1.0
    }
}

/// A CPU player: pure state, driven tick by tick alongside the sim.
///
/// The CPU always plays the right paddle (the human sits on the left); a
/// future online-vs-CPU match can run the same policy on the server.
#[derive(Debug, Clone)]
pub struct Cpu {
    tuning: Tuning,
    rng: Rng,
    /// Ticks until the next target update; zero means the next approaching
    /// tick refreshes the aim.
    cooldown: u32,
    /// The `y` the paddle is steering toward.
    target: f64,
}

impl Cpu {
    /// A CPU at the given difficulty. `seed` varies the aim error; the same
    /// seed replays the same match.
    #[must_use]
    pub fn new(difficulty: Difficulty, seed: u64) -> Self {
        Self {
            tuning: difficulty.tuning(),
            rng: Rng::new(seed),
            cooldown: 0,
            target: COURT_HEIGHT / 2.0,
        }
    }

    /// The input for one tick, given the state *before* the tick.
    #[must_use]
    pub fn input(&mut self, state: &GameState) -> Input {
        if let Some(ball) = most_threatening(state) {
            // A ball is coming at the CPU: refresh the aim on the reaction
            // cadence, then steer toward it.
            if self.cooldown == 0 {
                self.target = intercept_y(ball) + self.rng.unit() * self.tuning.aim_error;
                self.cooldown = self.tuning.reaction_ticks;
            } else {
                self.cooldown -= 1;
            }
        } else {
            // None is coming — held for a serve, or all travelling away:
            // recentre with no reaction delay, and be ready to refresh the
            // aim at once.
            self.target = COURT_HEIGHT / 2.0;
            self.cooldown = 0;
        }
        steer(state.right_paddle.y, self.target)
    }
}

/// The ball most threatening to the CPU's paddle: the approaching ball that
/// will reach the paddle's plane soonest. With several balls (an extra ball,
/// a toxic ball), the most urgent one wins; power-up spawns are ignored — the
/// CPU plays pure Pong (ADR 0013).
fn most_threatening(state: &GameState) -> Option<&Ball> {
    let plane = COURT_WIDTH - PADDLE_INSET;
    state
        .balls
        .iter()
        .filter(|ball| ball.vel.x > 0.0)
        .min_by(|a, b| {
            let seconds_a = (plane - a.pos.x) / a.vel.x;
            let seconds_b = (plane - b.pos.x) / b.vel.x;
            seconds_a.partial_cmp(&seconds_b).unwrap_or(Ordering::Equal)
        })
}

/// Steer the paddle toward `target`, with a deadband so it settles instead of
/// jittering around the aim.
fn steer(paddle_y: f64, target: f64) -> Input {
    const DEADBAND: f64 = 0.1;
    if target - paddle_y > DEADBAND {
        Input {
            up: true,
            down: false,
        }
    } else if paddle_y - target > DEADBAND {
        Input {
            up: false,
            down: true,
        }
    } else {
        Input::neutral()
    }
}

/// The ball's `y` where it will cross the CPU's paddle plane, reflecting off
/// the top and bottom walls.
///
/// The ball's centre is confined to `[BALL_RADIUS, COURT_HEIGHT -
/// BALL_RADIUS]`, so its `y` traces a triangle wave: fold the straight-line
/// prediction into that band with the wave's period.
fn intercept_y(ball: &Ball) -> f64 {
    let plane = COURT_WIDTH - PADDLE_INSET;
    let vx = ball.vel.x;
    if vx <= 0.0 {
        // Not travelling toward the CPU's plane; the caller recentres anyway.
        return ball.pos.y;
    }
    let seconds = (plane - ball.pos.x) / vx;
    let span = COURT_HEIGHT - 2.0 * BALL_RADIUS;
    let mut folded = (ball.pos.y + ball.vel.y * seconds - BALL_RADIUS).rem_euclid(2.0 * span);
    if folded > span {
        folded = 2.0 * span - folded;
    }
    folded + BALL_RADIUS
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::tick;
    use crate::state::{MatchStatus, Vec2};

    fn playing() -> GameState {
        let mut state = GameState::new();
        state.status = MatchStatus::Playing;
        state
    }

    #[test]
    fn the_cpu_steers_toward_an_approaching_ball() {
        let mut state = playing();
        // A ball well left of centre, travelling right and up: its intercept
        // on the CPU's plane is high, so the CPU must rise to meet it.
        state.balls[0].pos = Vec2 { x: 4.0, y: 4.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 8.0 };
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let before = state.right_paddle.y;
        for _ in 0..30 {
            let input = cpu.input(&state);
            tick(&mut state, Input::neutral(), input);
        }
        assert!(
            state.right_paddle.y > before,
            "the CPU rises to meet the ball"
        );
    }

    #[test]
    fn the_cpu_recentres_when_the_ball_travels_away() {
        let mut state = playing();
        state.right_paddle.y = 15.0;
        state.balls[0].pos = Vec2 { x: 20.0, y: 15.0 };
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        let mut cpu = Cpu::new(Difficulty::Easy, 7);
        for _ in 0..60 {
            let input = cpu.input(&state);
            tick(&mut state, Input::neutral(), input);
        }
        assert!(state.right_paddle.y < 15.0, "the CPU drifts back to centre");
    }

    #[test]
    fn the_same_seed_replays_the_same_match() {
        let run = |seed: u64| {
            let mut state = GameState::new();
            state.start(true);
            let mut cpu = Cpu::new(Difficulty::Medium, seed);
            let mut inputs = Vec::new();
            for _ in 0..600 {
                let input = cpu.input(&state);
                inputs.push((input.up, input.down));
                tick(&mut state, Input::neutral(), input);
            }
            (inputs, state)
        };
        let (a_inputs, a_state) = run(123);
        let (b_inputs, b_state) = run(123);
        assert_eq!(a_inputs, b_inputs, "the input sequence must replay");
        assert_eq!(a_state, b_state, "the match must replay");
    }

    #[test]
    fn the_tiers_order_the_knobs() {
        assert!(
            Difficulty::Easy.tuning().reaction_ticks > Difficulty::Medium.tuning().reaction_ticks
                && Difficulty::Medium.tuning().reaction_ticks
                    > Difficulty::Hard.tuning().reaction_ticks,
            "easy reacts more slowly than medium, which reacts more slowly than hard"
        );
        assert!(
            Difficulty::Easy.tuning().aim_error > Difficulty::Medium.tuning().aim_error
                && Difficulty::Medium.tuning().aim_error > Difficulty::Hard.tuning().aim_error,
            "easy aims more loosely than medium, which aims more loosely than hard"
        );
    }

    #[test]
    fn the_intercept_folds_at_the_walls() {
        // A ball crossing the court without touching a wall.
        let mut state = playing();
        state.balls[0].pos = Vec2 { x: 4.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        assert!((intercept_y(&state.balls[0]) - 9.0).abs() < 1e-9);

        // A ball heading for the top wall folds back down.
        state.balls[0].pos = Vec2 { x: 2.0, y: 17.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 10.0 };
        let y = intercept_y(&state.balls[0]);
        assert!(
            (BALL_RADIUS..=COURT_HEIGHT - BALL_RADIUS).contains(&y),
            "the prediction stays inside the court"
        );
        assert!(y < 17.0, "the fold brought the prediction back down");
    }

    #[test]
    fn the_rng_is_deterministic_and_bounded() {
        let mut a = Rng::new(1);
        let mut b = Rng::new(1);
        let mut c = Rng::new(2);
        for _ in 0..16 {
            let value = a.next_u64();
            assert_eq!(value, b.next_u64(), "the same seed replays the stream");
            assert_ne!(value, c.next_u64(), "different seeds diverge");
        }
        for _ in 0..64 {
            let unit = a.unit();
            assert!((-1.0..=1.0).contains(&unit), "unit stays in [-1, 1]");
        }
    }

    #[test]
    fn a_zero_seed_does_not_stick() {
        // Zero is xorshift's fixed point; the seed mask must defeat it.
        let mut rng = Rng::new(0);
        assert_ne!(rng.next_u64(), 0);
    }
}

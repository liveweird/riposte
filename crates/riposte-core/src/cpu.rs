//! The CPU opponent: a deterministic policy that drives one paddle.
//!
//! The policy is pure state — it sees the match state and answers with the
//! input for one tick — so it runs wherever the sim runs: in the browser via
//! WASM (local vs-CPU), or later on the authoritative server. It shares the
//! core's rules: no I/O, no wall clock, and the same seed replays the same
//! match.

use crate::input::Input;
use crate::sim::{
    COURT_HEIGHT, COURT_WIDTH, PADDLE_INSET, PADDLE_POWERUP_DRIFT_SPEED, POWERUP_RADIUS, TICK_RATE,
    bend, bounce_bricks, bounce_walls, curl_step,
};
use crate::state::{Ball, BuffKind, GameState, Vec2};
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

/// How the CPU treats the drops drifting toward its plane — paddle power-ups
/// and buff pickups alike. The tier decides the sense: the easiest tier plays
/// blind, the middle tier is wary, and the hardest tier hunts (ADR 0013,
/// extended to the ice by ADR 0022).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PowerupSense {
    /// Pure Pong: the drops are invisible to it.
    Blind,
    /// Slides away from traps, and snatches pickups only in the safe gaps
    /// between rallies.
    Wary,
    /// Hunts pickups by weighing each drop's urgency against the ball's, and
    /// slides away from traps.
    Hunting,
}

/// How close a trap must be — in seconds of drift — before the CPU slides away
/// from it: close enough that standing still would spring it, far enough that
/// the slide has time to pay off.
const DODGE_WINDOW: f64 = 2.5;

/// How far past a trap's reach the CPU's dodge target sits. It must exceed the
/// steering deadband and one movement step, so the paddle comes to rest
/// clearly clear of the trap instead of balancing on its edge.
const DODGE_CLEARANCE: f64 = 0.6;

/// Ticks the CPU waits between spending two buffs. The sim spends one buff
/// per press, so this cadence — not the press edge — is what paces the spend:
/// the CPU wades its shelf out over the rally instead of emptying the
/// inventory in one burst (ADR 0022, ADR 0024).
const SPEND_COOLDOWN_TICKS: u32 = 60;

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
    /// How the CPU treats the drops drifting toward its plane — paddle
    /// power-ups and buff pickups alike.
    powerup_sense: PowerupSense,
}

impl Difficulty {
    /// The tuning for this tier.
    const fn tuning(self) -> Tuning {
        match self {
            Self::Easy => Tuning {
                reaction_ticks: 30,
                aim_error: 4.5,
                powerup_sense: PowerupSense::Blind,
            },
            Self::Medium => Tuning {
                reaction_ticks: 15,
                aim_error: 3.5,
                powerup_sense: PowerupSense::Wary,
            },
            Self::Hard => Tuning {
                reaction_ticks: 4,
                aim_error: 0.5,
                powerup_sense: PowerupSense::Hunting,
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
    /// Ticks until the CPU may spend another buff; paces the spend so the CPU
    /// wades its shelf out over the rally rather than emptying the inventory
    /// in one burst (ADR 0022, ADR 0024).
    spend_cooldown: u32,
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
            spend_cooldown: 0,
        }
    }

    /// The input for one tick, given the state *before* the tick.
    #[must_use]
    pub fn input(&mut self, state: &GameState) -> Input {
        // The ball's demand, always computed: it refreshes the aim on the
        // reaction cadence, and recentres when nothing approaches.
        if let Some(ball) = most_threatening(state) {
            if self.cooldown == 0 {
                self.target = intercept_y(ball, state) + self.rng.unit() * self.tuning.aim_error;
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
        // A drop drifting toward the CPU's plane can override the ball's
        // demand, per the tier's sense (ADR 0013).
        let target = self.powerup_target(state).unwrap_or(self.target);
        let mut input = steer(state.right_paddle.y, target);
        // The spend (ADR 0022, ADR 0024): press the action button when the
        // buff at the front of the bank has its moment and the cooldown has
        // elapsed. The sim spends on the press edge, so one press spends one
        // buff; the cooldown paces the presses.
        if self.spend_cooldown > 0 {
            self.spend_cooldown -= 1;
        } else if self.wants_to_spend(state) {
            input.action = true;
            self.spend_cooldown = SPEND_COOLDOWN_TICKS;
        }
        input
    }

    /// Whether the CPU should press the action button this tick: the buff it
    /// would spend — the oldest in the bank, since the spend is first-in first-
    /// out (ADR 0023) — is one whose moment has come (ADR 0024). Every tier
    /// wields the whole shelf it holds; the sense gates the chase, not the
    /// spend (ADR 0022).
    fn wants_to_spend(&self, state: &GameState) -> bool {
        let Some(&front) = state.right_paddle.buffs.first() else {
            return false;
        };
        match front {
            // Ice: the offensive moment — a ball is closing on the human's
            // plane, so the icicle lands where the human must defend.
            BuffKind::Freeze => state.balls.iter().any(|ball| ball.vel.x < 0.0),
            // Rapid: the defensive moment — a ball is closing on the CPU's own
            // plane, so the burst of speed covers the ground.
            BuffKind::Rapid => state.balls.iter().any(|ball| ball.vel.x > 0.0),
            // Shield: a paddle-sprung power-up is drifting toward the CPU's
            // plane, so the window turns it aside.
            BuffKind::Shield => state.power_ups.iter().any(|power_up| {
                !power_up.kind.sprung_by_ball() && power_up.pos.x >= COURT_WIDTH / 2.0
            }),
            // Nitro: the rally favours the CPU — a ball is closing on the
            // human and none is closing on the CPU, so the court-wide burst
            // hastens the threat without hastening the oncoming one.
            BuffKind::Nitro => {
                let closing_on_human = state.balls.iter().any(|ball| ball.vel.x < 0.0);
                let closing_on_self = state.balls.iter().any(|ball| ball.vel.x > 0.0);
                closing_on_human && !closing_on_self
            }
            // Fireball: the point in the bank — spend it whenever one sits at
            // the front and none is already in flight, since a landing wins
            // the point outright.
            BuffKind::Fireball => state.fireballs.is_empty(),
        }
    }

    /// The drop's demand on the paddle, if this tier's sense acts on the drop
    /// drifting toward the CPU's plane. `None` leaves the paddle to the ball.
    fn powerup_target(&self, state: &GameState) -> Option<f64> {
        let drop = drifting_drop(state)?;
        match self.tuning.powerup_sense {
            PowerupSense::Blind => None,
            PowerupSense::Wary | PowerupSense::Hunting => {
                if drop.beneficial {
                    // A pickup: snatch it when this tier's hunting says so.
                    self.hunt(state, &drop).then_some(drop.pos.y)
                } else if drop_seconds(&drop) < DODGE_WINDOW {
                    // A trap is close: hold the ball's demand, but just clear
                    // of the drop's reach, so the paddle never springs it.
                    Some(clear_of(self.target, &drop, state))
                } else {
                    None
                }
            }
        }
    }

    /// Whether this tier snatches the beneficial drop: the wary tier only in
    /// the safe gaps between rallies, the hunting tier whenever the drop
    /// outranks the ball in urgency.
    fn hunt(&self, state: &GameState, drop: &DriftingDrop) -> bool {
        match self.tuning.powerup_sense {
            PowerupSense::Wary => most_threatening(state).is_none(),
            PowerupSense::Hunting => match most_threatening(state) {
                None => true,
                Some(ball) => drop_seconds(drop) < ball_seconds(ball),
            },
            PowerupSense::Blind => false,
        }
    }
}

/// A drop drifting toward the CPU's plane: a paddle power-up or a buff pickup,
/// seen as one thing the CPU's sense can act on. `beneficial` is whether
/// catching it helps the catcher — every power-up kind knows its own nature,
/// and a buff pickup always does.
#[derive(Debug, Clone, Copy)]
struct DriftingDrop {
    pos: Vec2,
    beneficial: bool,
}

/// The drop drifting toward the CPU's plane that will dock soonest — a paddle
/// power-up or a buff pickup. Ball power-ups sit still, and drops left of
/// centre drift away from the CPU, so neither is the CPU's to chase.
fn drifting_drop(state: &GameState) -> Option<DriftingDrop> {
    let power_ups = state
        .power_ups
        .iter()
        .filter(|power_up| !power_up.kind.sprung_by_ball() && power_up.pos.x >= COURT_WIDTH / 2.0)
        .map(|power_up| DriftingDrop {
            pos: power_up.pos,
            beneficial: power_up.kind.positive(),
        });
    let buffs = state
        .buff_pickups
        .iter()
        .filter(|buff| buff.pos.x >= COURT_WIDTH / 2.0)
        .map(|buff| DriftingDrop {
            pos: buff.pos,
            beneficial: true,
        });
    power_ups.chain(buffs).min_by(|a, b| {
        drop_seconds(a)
            .partial_cmp(&drop_seconds(b))
            .unwrap_or(Ordering::Equal)
    })
}

/// Seconds until the drop docks at the CPU's plane.
fn drop_seconds(drop: &DriftingDrop) -> f64 {
    let plane = COURT_WIDTH - PADDLE_INSET;
    (plane - drop.pos.x) / PADDLE_POWERUP_DRIFT_SPEED
}

/// Seconds until the ball reaches the CPU's plane.
fn ball_seconds(ball: &Ball) -> f64 {
    let plane = COURT_WIDTH - PADDLE_INSET;
    (plane - ball.pos.x) / ball.vel.x
}

/// The ball's demand, shifted just clear of a close trap's reach if it sits
/// inside it: the paddle defends and dodges at once.
fn clear_of(ball_target: f64, drop: &DriftingDrop, state: &GameState) -> f64 {
    let reach = state.right_paddle.height / 2.0 + POWERUP_RADIUS;
    let half = state.right_paddle.height / 2.0;
    let drop_y = drop.pos.y;
    if (ball_target - drop_y).abs() <= reach {
        if ball_target >= drop_y {
            (drop_y + reach + DODGE_CLEARANCE).min(COURT_HEIGHT - half)
        } else {
            (drop_y - reach - DODGE_CLEARANCE).max(half)
        }
    } else {
        ball_target
    }
}

/// The ball most threatening to the CPU's paddle: the approaching ball that
/// will reach the paddle's plane soonest. With several balls (an extra ball,
/// a toxic ball), the most urgent one wins.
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
            // Steering never spends; `input` layers the spend on top (ADR 0022).
            action: false,
        }
    } else if paddle_y - target > DEADBAND {
        Input {
            up: false,
            down: true,
            action: false,
        }
    } else {
        Input::neutral()
    }
}

/// The most ticks the intercept's forward integration runs: long enough to
/// reach the far plane at any sane speed, bounded so a pathological state
/// can never spin the CPU into an unbounded loop.
const PREDICT_TICKS: u32 = 600;

/// The ball's `y` where it will cross the CPU's paddle plane, forward-
/// integrating the sim's own flight math — the magnets' bend, the curl, the
/// wall reflection, and the brick strike tick by tick — so the prediction
/// models the flight the ball actually flies (ADR 0019, ADR 0025, ADR 0026).
/// The bricks are cloned per prediction: a hypothetical strike destroys its
/// brick here, as in the rally, and the court's own bricks wait for the real
/// tick. The magnets are read as they stand — a field that fades mid-flight
/// or a wave that spawns mid-flight is not seen. The paddles, the ball-ball
/// clashes, the nitro, the power-ups, and the magnets' ageing are still
/// ignored: the CPU re-aims every `reaction_ticks`, so any deviation
/// self-corrects.
fn intercept_y(ball: &Ball, state: &GameState) -> f64 {
    let plane = COURT_WIDTH - PADDLE_INSET;
    if ball.vel.x <= 0.0 {
        // Not travelling toward the CPU's plane; the caller recentres anyway.
        return ball.pos.y;
    }
    let mut flight = *ball;
    let mut bricks = state.bricks.clone();
    for _ in 0..PREDICT_TICKS {
        bend(&mut flight, &state.magnets, &state.config);
        curl_step(&mut flight);
        flight.pos.x += flight.vel.x / f64::from(TICK_RATE);
        flight.pos.y += flight.vel.y / f64::from(TICK_RATE);
        bounce_walls(&mut flight);
        bounce_bricks(&mut bricks, &mut flight);
        if flight.pos.x >= plane {
            return flight.pos.y;
        }
    }
    flight.pos.y
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::{
        BALL_RADIUS, BRICK_HEIGHT, BRICK_WIDTH, PADDLE_HEIGHT, POWERUP_LIFETIME_TICKS, tick,
    };
    use crate::state::{
        Brick, BuffKind, BuffPickup, Fireball, Magnet, MatchStatus, PowerUp, PowerUpKind, Vec2,
    };

    fn playing() -> GameState {
        let mut state = GameState::new();
        state.status = MatchStatus::Playing;
        state
    }

    #[test]
    fn the_fallible_tiers_can_geometrically_miss() {
        // A miss needs the aim error to push the paddle more than half a
        // paddle-height off the ball's intercept; below that the paddle's
        // extent always covers the ball and the tier can never concede to
        // aim alone. Easy and Medium must be fallible; Hard stays sharp.
        let half = PADDLE_HEIGHT / 2.0;
        assert!(Difficulty::Easy.tuning().aim_error > half);
        assert!(Difficulty::Medium.tuning().aim_error > half);
        assert!(Difficulty::Hard.tuning().aim_error < half);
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
                inputs.push((input.up, input.down, input.action));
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
        assert!((intercept_y(&state.balls[0], &state) - 9.0).abs() < 1e-9);

        // A ball heading for the top wall folds back down.
        state.balls[0].pos = Vec2 { x: 2.0, y: 17.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 10.0 };
        let y = intercept_y(&state.balls[0], &state);
        assert!(
            (BALL_RADIUS..=COURT_HEIGHT - BALL_RADIUS).contains(&y),
            "the prediction stays inside the court"
        );
        assert!(y < 17.0, "the fold brought the prediction back down");
    }

    #[test]
    fn the_intercept_matches_where_the_curled_ball_actually_lands() {
        // The regression test that locks the CPU decision (ADR 0019): the
        // prediction models the curl, so it meets the ball exactly where
        // the ball actually crosses the plane — not where a straight line
        // would have it.
        let mut state = playing();
        // A clean court: the prediction models the curl and the wall
        // reflection only, so the wave stands aside for the measurement —
        // its clock is parked so no brick spawns while it runs.
        state.bricks.clear();
        state.brick_wave_ticks = u32::MAX;
        state.balls[0].pos = Vec2 { x: 4.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        state.balls[0].spin = 0.9;
        let predicted = intercept_y(&state.balls[0], &state);
        // A level shot: the straight-line prediction would stay at 9. The
        // curve is what the new intercept models.
        assert!(
            (predicted - 9.0).abs() > 1.0,
            "the curl bends the aim off the straight line"
        );
        // Park the paddle out of the way: the ball must cross the plane.
        state.right_paddle.y = 2.0;
        let plane = COURT_WIDTH - PADDLE_INSET;
        let mut actual = None;
        for _ in 0..300 {
            tick(&mut state, Input::neutral(), Input::neutral());
            if state.balls[0].pos.x >= plane {
                actual = Some(state.balls[0].pos.y);
                break;
            }
        }
        let actual = actual.expect("the ball crosses the plane");
        assert!(
            (actual - predicted).abs() < 1e-9,
            "the prediction meets the ball where it actually crosses: {actual} vs {predicted}"
        );
    }

    #[test]
    fn the_intercept_models_the_magnet_bend() {
        // The regression test that locks the CPU's field awareness (ADR 0030):
        // a field bends the ball's flight, and the prediction models the bend
        // — it meets the ball exactly where the ball actually crosses the
        // plane, not where the empty court would have it.
        let mut state = playing();
        // A clean court for the measurement: the wave's clock is parked so no
        // brick spawns while the shot runs.
        state.bricks.clear();
        state.brick_wave_ticks = u32::MAX;
        // A field above the ball's path, pulling: the level shot curves up.
        state.magnets.push(Magnet {
            pos: Vec2 { x: 16.0, y: 14.2 },
            attracting: true,
            ticks: 600,
        });
        state.balls[0].pos = Vec2 { x: 4.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        let predicted = intercept_y(&state.balls[0], &state);
        // A level shot on the empty court would stay at 9. The bend is what
        // the new intercept models.
        assert!(
            (predicted - 9.0).abs() > 1.0,
            "the field bends the aim off the level line"
        );
        // The same geometry, repelling: the field pushes the ball the other
        // way, and the prediction reads the polarity too.
        state.magnets[0].attracting = false;
        let repelled = intercept_y(&state.balls[0], &state);
        assert!(
            (repelled - predicted).abs() > 1.0,
            "the repel bends the aim the other way"
        );
        state.magnets[0].attracting = true;
        // Park the paddle out of the way: the ball must cross the plane.
        state.right_paddle.y = 2.0;
        let plane = COURT_WIDTH - PADDLE_INSET;
        let mut actual = None;
        for _ in 0..300 {
            tick(&mut state, Input::neutral(), Input::neutral());
            if state.balls[0].pos.x >= plane {
                actual = Some(state.balls[0].pos.y);
                break;
            }
        }
        let actual = actual.expect("the ball crosses the plane");
        assert!(
            (actual - predicted).abs() < 1e-9,
            "the prediction meets the ball where it actually crosses: {actual} vs {predicted}"
        );
    }

    #[test]
    fn the_intercept_models_the_brick_strike() {
        // The regression test that locks the CPU's wall awareness (ADR 0030):
        // a solid brick in the flight path reflects the ball, and the
        // prediction models the reflection — it meets the ball exactly where
        // the ball actually crosses the plane, not where the empty court would
        // have it.
        let mut state = playing();
        // A clean court for the measurement: the wave's clock is parked so no
        // brick spawns while the shot runs.
        state.bricks.clear();
        state.brick_wave_ticks = u32::MAX;
        state.balls[0].pos = Vec2 { x: 4.0, y: 8.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 1.2 };
        // The empty court's crossing: no brick stands yet.
        let empty = intercept_y(&state.balls[0], &state);
        // A solid brick low in the centre: the rising shot grazes its
        // underside and is reflected downward, its crossing well below the
        // empty court's line.
        state.bricks.push(Brick {
            pos: Vec2 { x: 16.0, y: 10.0 },
            width: BRICK_WIDTH,
            height: BRICK_HEIGHT,
            ghost_ticks: 0,
        });
        let predicted = intercept_y(&state.balls[0], &state);
        assert!(
            (predicted - empty).abs() > 1.0,
            "the strike bends the aim off the empty court's line"
        );
        // Park the paddle out of the way: the ball must cross the plane.
        state.right_paddle.y = 2.0;
        let plane = COURT_WIDTH - PADDLE_INSET;
        let mut actual = None;
        for _ in 0..300 {
            tick(&mut state, Input::neutral(), Input::neutral());
            if state.balls[0].pos.x >= plane {
                actual = Some(state.balls[0].pos.y);
                break;
            }
        }
        let actual = actual.expect("the ball crosses the plane");
        assert!(
            (actual - predicted).abs() < 1e-9,
            "the prediction meets the ball where it actually crosses: {actual} vs {predicted}"
        );
    }

    #[test]
    fn the_intercept_passes_through_a_ghosting_brick() {
        // A ghosting brick is not yet solid (ADR 0026): the prediction reads
        // it as the rally does — the ball passes straight through, and the
        // aim stays on the empty court's line (ADR 0030).
        let mut state = playing();
        // A clean court for the measurement: the wave's clock is parked so no
        // brick spawns while the shot runs.
        state.bricks.clear();
        state.brick_wave_ticks = u32::MAX;
        state.balls[0].pos = Vec2 { x: 4.0, y: 8.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 1.2 };
        // The empty court's crossing: no brick stands yet.
        let empty = intercept_y(&state.balls[0], &state);
        // The same brick as the strike test, but ghosting: the ball passes
        // through it, so the aim must not move.
        state.bricks.push(Brick {
            pos: Vec2 { x: 16.0, y: 10.0 },
            width: BRICK_WIDTH,
            height: BRICK_HEIGHT,
            ghost_ticks: 10,
        });
        let ghosted = intercept_y(&state.balls[0], &state);
        assert!(
            (ghosted - empty).abs() < 1e-9,
            "the ghosting brick let the aim stand: {ghosted} vs {empty}"
        );
    }

    #[test]
    fn the_cpu_meets_the_curve_that_a_straight_aim_would_miss() {
        // The same shot twice (ADR 0019): a spinning ball from the left.
        // The curve-aware CPU meets it and returns it; a paddle parked at
        // the straight-line intercept — where an unspun ball would arrive —
        // is beaten by the curve.
        let shot = |with_cpu: bool| {
            let mut state = playing();
            // The wave stands aside for the measurement: its clock is parked
            // so no brick spawns while the shot runs.
            state.bricks.clear();
            state.brick_wave_ticks = u32::MAX;
            state.balls[0].pos = Vec2 { x: 4.0, y: 9.0 };
            state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
            state.balls[0].spin = 0.9;
            if with_cpu {
                let mut policy = Cpu::new(Difficulty::Hard, 42);
                for _ in 0..300 {
                    let input = policy.input(&state);
                    tick(&mut state, Input::neutral(), input);
                    if state.balls[0].vel.x < 0.0 {
                        return true; // the CPU returned the curve
                    }
                }
                false
            } else {
                // A spin-ignoring defence: the paddle parks at the
                // straight-line intercept and never moves.
                state.right_paddle.y = 9.0;
                for _ in 0..300 {
                    tick(&mut state, Input::neutral(), Input::neutral());
                    if state.score.left > 0 {
                        return false; // the curve beat the straight aim
                    }
                }
                state.score.left > 0
            }
        };
        assert!(shot(true), "the curve-aware CPU returns the curled ball");
        assert!(!shot(false), "a straight-line aim is beaten by the curve");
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

    // --- Milestone 6: power-up awareness (ADR 0013) ---

    #[test]
    fn the_tiers_give_the_cpu_its_powerup_sense() {
        assert_eq!(Difficulty::Easy.tuning().powerup_sense, PowerupSense::Blind);
        assert_eq!(
            Difficulty::Medium.tuning().powerup_sense,
            PowerupSense::Wary
        );
        assert_eq!(
            Difficulty::Hard.tuning().powerup_sense,
            PowerupSense::Hunting
        );
    }

    #[test]
    fn the_blind_tier_ignores_a_pickup() {
        let mut state = playing();
        // The ball travels away, so the CPU's ball demand is to recentre (9).
        state.balls[0].pos = Vec2 { x: 16.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        // A beneficial drop drifts toward the CPU's plane, high on the court.
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::PaddleLonger,
            pos: Vec2 { x: 20.0, y: 15.0 },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        // The paddle starts high (13): recentring pulls it down toward 9,
        // hunting would pull it up toward the drop. The blind tier recentres.
        state.right_paddle.y = 13.0;
        let mut cpu = Cpu::new(Difficulty::Easy, 42);
        for _ in 0..30 {
            let input = cpu.input(&state);
            tick(&mut state, Input::neutral(), input);
        }
        assert!(
            state.right_paddle.y < 13.0,
            "the blind tier recentres, ignoring the drop"
        );
    }

    #[test]
    fn the_wary_tier_hunts_a_pickup_in_a_safe_gap() {
        let mut state = playing();
        state.balls[0].pos = Vec2 { x: 16.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::PaddleLonger,
            pos: Vec2 { x: 20.0, y: 15.0 },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        state.right_paddle.y = 13.0;
        let mut cpu = Cpu::new(Difficulty::Medium, 42);
        for _ in 0..30 {
            let input = cpu.input(&state);
            tick(&mut state, Input::neutral(), input);
        }
        assert!(
            state.right_paddle.y > 13.0,
            "the wary tier rises to snatch the drop in the safe gap"
        );
    }

    #[test]
    fn the_cpu_slides_away_from_a_close_trap() {
        let mut state = playing();
        // The ball travels away: the CPU's ball demand is to recentre (9).
        state.balls[0].pos = Vec2 { x: 16.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        // A harmful trap drifts toward the CPU's plane, close enough to be
        // imminent, sitting right on the recentre line.
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::PaddleSlower,
            pos: Vec2 { x: 29.0, y: 9.0 },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        state.right_paddle.y = 9.0;
        let mut cpu = Cpu::new(Difficulty::Medium, 42);
        for _ in 0..45 {
            let input = cpu.input(&state);
            tick(&mut state, Input::neutral(), input);
        }
        assert!(
            state.power_ups.is_empty(),
            "the trap was wasted, not caught"
        );
        assert!(
            state.right_paddle.effects.is_empty(),
            "the CPU slid clear of the trap"
        );
    }

    #[test]
    fn the_cpu_slides_away_from_the_reversal_trap() {
        let mut state = playing();
        // The reversal is a trap too (ADR 0028): the CPU's power-up sense reads
        // it as harmful, so it slides clear rather than catching its own
        // inversion — the same dodge the slower-paddle trap earns.
        state.balls[0].pos = Vec2 { x: 16.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::ControlsReversed,
            pos: Vec2 { x: 29.0, y: 9.0 },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        state.right_paddle.y = 9.0;
        let mut cpu = Cpu::new(Difficulty::Medium, 42);
        for _ in 0..45 {
            let input = cpu.input(&state);
            tick(&mut state, Input::neutral(), input);
        }
        assert!(
            state.power_ups.is_empty(),
            "the reversal was wasted, not caught"
        );
        assert!(
            state.right_paddle.effects.is_empty(),
            "the CPU slid clear of its own inversion"
        );
    }

    #[test]
    fn the_hunting_tier_weighs_a_drop_against_the_ball() {
        // A ball approaches with its intercept low (5); a beneficial drop docks
        // sooner, high (15). The hunting tier weighs the drop over the ball and
        // rises; the wary tier holds the ball's demand and sinks.
        let run = |difficulty: Difficulty| {
            let mut state = playing();
            state.balls[0].pos = Vec2 { x: 10.0, y: 5.0 };
            state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
            state.power_ups.push(PowerUp {
                kind: PowerUpKind::PaddleLonger,
                pos: Vec2 { x: 29.0, y: 15.0 },
                ticks: POWERUP_LIFETIME_TICKS,
            });
            state.right_paddle.y = 13.0;
            let mut cpu = Cpu::new(difficulty, 42);
            for _ in 0..30 {
                let input = cpu.input(&state);
                tick(&mut state, Input::neutral(), input);
            }
            state.right_paddle.y
        };
        let hard = run(Difficulty::Hard);
        let medium = run(Difficulty::Medium);
        assert!(hard > 13.0, "the hunting tier rises to the drop");
        assert!(medium < 13.0, "the wary tier holds the ball's demand");
    }

    // --- The CPU's shelf: bank and spend (ADR 0022, ADR 0024) ---

    #[test]
    fn the_cpu_spends_a_banked_freeze_when_the_ball_closes_on_the_human() {
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Freeze);
        // A ball travels away from the CPU, closing on the human's plane — the
        // offensive moment the CPU ices it.
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(input.action, "the CPU presses the action button");
        tick(&mut state, Input::neutral(), input);
        assert!(state.right_paddle.buffs.is_empty(), "the freeze was spent");
        assert_eq!(state.icicles.len(), 1, "the icicle was fired");
    }

    #[test]
    fn the_cpu_holds_its_ice_when_no_ball_closes_on_the_human() {
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Freeze);
        // The ball travels toward the CPU, away from the human: no offensive
        // moment, so the CPU keeps its ice.
        state.balls[0].pos = Vec2 { x: 4.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(
            !input.action,
            "the CPU does not spend when no ball closes on the human"
        );
    }

    #[test]
    fn the_blind_tier_spends_the_ice_it_holds() {
        // The spend is open to every tier: the easy CPU does not go out of its
        // way for the ice, but ice it holds is its to spend when the rally
        // turns on the human.
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Freeze);
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        let mut cpu = Cpu::new(Difficulty::Easy, 42);
        let input = cpu.input(&state);
        assert!(input.action, "the blind tier spends the ice it holds");
    }

    #[test]
    fn the_cpu_spends_rapid_when_a_ball_closes_on_itself() {
        // The defensive moment: a ball is closing on the CPU's own plane, so
        // the burst of speed covers the ground (ADR 0024).
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Rapid);
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(input.action, "the CPU presses for the rapid");
        tick(&mut state, Input::neutral(), input);
        assert!(state.right_paddle.buffs.is_empty(), "the rapid was spent");
    }

    #[test]
    fn the_cpu_holds_rapid_when_no_ball_closes_on_itself() {
        // A ball travelling away from the CPU is no defensive moment: the CPU
        // keeps the rapid for one that is closing on it.
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Rapid);
        state.balls[0].pos = Vec2 { x: 12.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(!input.action, "the CPU holds the rapid");
    }

    #[test]
    fn the_cpu_spends_shield_when_a_power_up_drifts_toward_it() {
        // A paddle-sprung power-up is drifting toward the CPU's plane, so the
        // window turns it aside (ADR 0024).
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Shield);
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::PaddleLonger,
            pos: Vec2 { x: 20.0, y: 9.0 },
            ticks: 100,
        });
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(input.action, "the CPU presses for the shield");
    }

    #[test]
    fn the_cpu_holds_shield_when_no_power_up_drifts_toward_it() {
        // With no power-up drifting toward its plane, the shield stays banked.
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Shield);
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(!input.action, "the CPU holds the shield");
    }

    #[test]
    fn the_cpu_holds_shield_when_a_power_up_drifts_toward_the_human() {
        // A paddle-sprung power-up on the human's half drifts away from the
        // CPU, so it is no moment for the CPU's shield (ADR 0024).
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Shield);
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::PaddleLonger,
            pos: Vec2 { x: 8.0, y: 9.0 },
            ticks: 100,
        });
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(!input.action, "the CPU does not shield a drop headed away");
    }

    #[test]
    fn the_cpu_holds_shield_for_a_ball_sprung_power_up() {
        // A ball-sprung drop sits still and is not the shield's to turn aside,
        // even on the CPU's half (ADR 0023's scope, held by ADR 0024).
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Shield);
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::BallFaster,
            pos: Vec2 { x: 20.0, y: 9.0 },
            ticks: 100,
        });
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(!input.action, "the shield does not turn a ball-sprung drop");
    }

    #[test]
    fn the_cpu_spends_nitro_when_the_rally_favours_it() {
        // A ball is closing on the human and none on the CPU: the court-wide
        // burst hastens the threat without hastening the oncoming one.
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Nitro);
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(input.action, "the CPU presses for the nitro");
    }

    #[test]
    fn the_cpu_holds_nitro_when_a_ball_closes_on_it_too() {
        // Two balls — one closing on each plane: the burst would hasten the
        // oncoming one too, so the CPU keeps the nitro.
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Nitro);
        state.balls[0].pos = Vec2 { x: 12.0, y: 7.0 };
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        state.balls.push(Ball {
            pos: Vec2 { x: 20.0, y: 11.0 },
            vel: Vec2 { x: 16.0, y: 0.0 },
            toxic_ticks: 0,
            spin: 0.0,
        });
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(!input.action, "the CPU holds the nitro");
    }

    #[test]
    fn the_cpu_holds_nitro_when_no_ball_closes_on_the_human() {
        // A ball travelling across the court — closing on neither plane — is no
        // threat to hasten: the nitro waits for a rally that closes on the
        // human (ADR 0024).
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Nitro);
        state.balls[0].pos = Vec2 { x: 16.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 0.0, y: 16.0 };
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(
            !input.action,
            "the CPU holds the nitro with no threat inbound"
        );
    }

    #[test]
    fn the_cpu_spends_fireball_when_one_sits_at_the_front() {
        // The point in the bank: a landing wins the outright, so the CPU spends
        // it whenever one sits at the front and none is in flight.
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Fireball);
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(input.action, "the CPU presses for the fireball");
    }

    #[test]
    fn the_cpu_holds_the_fireball_while_one_is_in_flight() {
        // A fireball already crosses the court; spending another would be
        // wasted, so the CPU waits for the landing.
        let mut state = playing();
        state.right_paddle.buffs.push(BuffKind::Fireball);
        state.fireballs.push(Fireball {
            pos: Vec2 { x: 24.0, y: 9.0 },
            vel: Vec2 { x: -30.0, y: 0.0 },
        });
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(!input.action, "the CPU holds the fireball in flight");
    }

    #[test]
    fn the_cpu_spends_the_front_buff_whatever_its_kind() {
        // The spend stays first-in first-out: a rapid banked ahead of the ice
        // is the one spent when its moment comes — the ice waits behind it.
        let mut state = playing();
        state.right_paddle.buffs = vec![BuffKind::Rapid, BuffKind::Freeze];
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        let input = cpu.input(&state);
        assert!(input.action, "the CPU presses for the front buff");
        tick(&mut state, Input::neutral(), input);
        assert_eq!(
            state.right_paddle.buffs,
            vec![BuffKind::Freeze],
            "the rapid at the front was spent, the ice waits"
        );
    }

    #[test]
    fn the_spend_is_paced_not_dumped() {
        let mut state = playing();
        state.right_paddle.buffs = vec![BuffKind::Freeze; 3];
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        // Over a window as long as the cooldown the CPU presses once: the
        // cadence paces the spend instead of emptying the inventory at once.
        let mut presses = 0;
        for _ in 0..SPEND_COOLDOWN_TICKS {
            if cpu.input(&state).action {
                presses += 1;
            }
        }
        assert_eq!(presses, 1, "the cooldown paces the spend to one press");
    }

    #[test]
    fn the_cpu_never_skips_ahead_in_the_bank() {
        // The spend is first-in first-out (ADR 0023): the CPU presses only for
        // the buff at the front, never reaching past it. Here a ball closes on
        // the human — the moment the ice behind would use — but a rapid sits at
        // the front and has no moment of its own, so the CPU holds the whole
        // bank rather than skip to the ice (ADR 0024).
        let mut state = playing();
        state.right_paddle.buffs = vec![BuffKind::Rapid, BuffKind::Freeze];
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        assert!(
            !cpu.input(&state).action,
            "a rapid at the front is not skipped for the ice behind"
        );
    }

    #[test]
    fn the_hunting_tier_rises_to_a_buff_pickup() {
        let mut state = playing();
        // The ball approaches the CPU with its intercept low; the buff docks
        // sooner, high. The hunting tier weighs the buff over the ball. The
        // ball travels toward the CPU, so there is no spend to muddy the chase.
        state.balls[0].pos = Vec2 { x: 10.0, y: 5.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        state.buff_pickups.push(BuffPickup {
            kind: BuffKind::Freeze,
            pos: Vec2 { x: 29.0, y: 15.0 },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        state.right_paddle.y = 13.0;
        let mut cpu = Cpu::new(Difficulty::Hard, 42);
        for _ in 0..30 {
            let input = cpu.input(&state);
            tick(&mut state, Input::neutral(), input);
        }
        assert!(
            state.right_paddle.y > 13.0,
            "the hunting tier rises to the buff"
        );
    }

    #[test]
    fn the_blind_tier_ignores_a_buff_pickup() {
        let mut state = playing();
        // The ball travels away, so the CPU's ball demand is to recentre (9).
        state.balls[0].pos = Vec2 { x: 16.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: -16.0, y: 0.0 };
        // A buff drifts toward the CPU's plane, high on the court.
        state.buff_pickups.push(BuffPickup {
            kind: BuffKind::Freeze,
            pos: Vec2 { x: 20.0, y: 15.0 },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        // The paddle starts high (13): recentring pulls it down toward 9,
        // hunting would pull it up toward the buff. The blind tier recentres.
        state.right_paddle.y = 13.0;
        let mut cpu = Cpu::new(Difficulty::Easy, 42);
        for _ in 0..30 {
            let input = cpu.input(&state);
            tick(&mut state, Input::neutral(), input);
        }
        assert!(
            state.right_paddle.y < 13.0,
            "the blind tier recentres, ignoring the buff"
        );
    }
}

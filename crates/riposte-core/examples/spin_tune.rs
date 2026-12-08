//! The spin tuning harness (ADR 0019): measures the feel of the curl at
//! `spin_strength` 1.0 — the spin a full-speed swipe imparts, the heading a
//! spun ball turns and the error a straight-line prediction makes at the
//! opponent's plane, and whether the CPU meets a curve a straight aim would
//! miss. Run with: `cargo run -p riposte-core --example spin_tune`.

use riposte_core::cpu::{Cpu, Difficulty};
use riposte_core::input::Input;
use riposte_core::sim::{
    BALL_RADIUS, BALL_SPEED, COURT_HEIGHT, COURT_WIDTH, PADDLE_INSET, PADDLE_SPEED, TICK_RATE,
};
use riposte_core::state::{Ball, GameState, MatchConfig, MatchStatus, Vec2};
use riposte_core::tick;

/// One tick of full-speed paddle travel — the displacement a full-speed
/// swipe carries into the contact.
const SWIPE: f64 = PADDLE_SPEED / TICK_RATE as f64;

/// The plane the right paddle defends.
const PLANE: f64 = COURT_WIDTH - PADDLE_INSET;

/// The tier's knobs, mirrored from the policy's tuning: the harness needs
/// them to run the spin-ignoring defence at the same cadence and error, so
/// the comparison is the prediction alone.
#[derive(Clone, Copy)]
struct TierTuning {
    reaction_ticks: u32,
    aim_error: f64,
}

fn main() {
    println!("== spin_tune — the feel of the curl (ADR 0019) ==");
    let imparted = swipe_spin(1.0);
    println!(
        "spin imparted per full-speed swipe ({SWIPE:.4}/tick of travel): \
         {imparted:.4} at spin_strength 1.0, {:.4} at 2.0",
        swipe_spin(2.0)
    );
    curve_measurements(imparted);
    cpu_measurements(imparted);
}

/// One tick of a ball about to strike the left paddle, which swipes at full
/// speed with the knob at `strength`; returns the spin the contact imparted.
fn swipe_spin(strength: f64) -> f64 {
    let mut state = shot_state(9.0, 0.0);
    state.config = MatchConfig {
        spin_strength: strength,
        ..MatchConfig::default()
    };
    state.left_paddle.y = COURT_HEIGHT / 2.0;
    state.balls[0].pos = Vec2 {
        x: PADDLE_INSET + BALL_RADIUS + 0.01,
        y: COURT_HEIGHT / 2.0,
    };
    state.balls[0].vel = Vec2 {
        x: -BALL_SPEED,
        y: 0.0,
    };
    tick(
        &mut state,
        Input {
            up: true,
            down: false,
            action: false,
        },
        Input::neutral(),
    );
    state.balls[0].spin
}

/// The heading a ball spun at `spin` turns in flight, the error a
/// straight-line prediction makes at the opponent's plane, and the spin
/// still carried when it arrives.
fn curve_measurements(spin: f64) {
    let mut state = shot_state(6.0, spin);
    // A clean court: the measurement is the curl alone, so the bricks stand
    // aside and the paddle waits out of the flight's way.
    state.right_paddle.y = 2.0;
    let heading0 = state.balls[0].vel.y.atan2(state.balls[0].vel.x);
    let straight = state.balls[0].pos.y;
    let mut ticks = 0;
    while state.balls[0].pos.x < PLANE {
        tick(&mut state, Input::neutral(), Input::neutral());
        ticks += 1;
    }
    let ball = state.balls[0];
    let heading1 = ball.vel.y.atan2(ball.vel.x);
    let turn = wrap(heading1 - heading0);
    // A level shot: the straight-line prediction would stay at the launch
    // height; the curve is what it cannot see.
    println!(
        "spin {spin:.3}: turned {:.1}° in {ticks} ticks, straight-line \
         prediction off by {:.2} units, spin at arrival {:.4}",
        turn.to_degrees(),
        (ball.pos.y - straight).abs(),
        ball.spin
    );
}

/// Whether the CPU meets the curve: the real policy against a straight-aim
/// one with the same tuning, the same shot repeated over start heights and
/// seeds — at every tier, so the comparison is the prediction alone.
fn cpu_measurements(spin: f64) {
    // The policy masks its seed with `| 1` (zero is xorshift's fixed point),
    // so adjacent seeds replay the same aim-error stream — seeds 2 and 3
    // are one stream. Odd seeds are all distinct: twelve independent aims
    // per tier, so the counts are not paired noise.
    let seeds: [u64; 12] = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23];
    let tiers = [
        (
            "easy",
            Difficulty::Easy,
            TierTuning {
                reaction_ticks: 30,
                aim_error: 4.5,
            },
        ),
        (
            "medium",
            Difficulty::Medium,
            TierTuning {
                reaction_ticks: 15,
                aim_error: 3.5,
            },
        ),
        (
            "hard",
            Difficulty::Hard,
            TierTuning {
                reaction_ticks: 4,
                aim_error: 0.5,
            },
        ),
    ];
    for (name, difficulty, tuning) in tiers {
        let mut curve_met = 0;
        let mut straight_met = 0;
        let mut shots = 0;
        for seed in seeds {
            for start_y in [4.0, 7.0, 10.0, 13.0] {
                shots += 1;
                if plays(seed, start_y, spin, difficulty) {
                    curve_met += 1;
                }
                if plays_spin_ignoring(seed, start_y, spin, tuning) {
                    straight_met += 1;
                }
            }
        }
        println!(
            "CPU returns over {shots} spun shots ({name}): curve-aware \
             {curve_met}/{shots}, straight-aim {straight_met}/{shots}"
        );
    }
}

/// One shot: a ball spun at `spin` travels right from the left side; the
/// right paddle runs the real (curve-aware) policy at `difficulty`.
/// Returns whether the paddle met the ball — sent it back — before the
/// point resolved.
fn plays(seed: u64, start_y: f64, spin: f64, difficulty: Difficulty) -> bool {
    let mut state = shot_state(start_y, spin);
    let mut cpu = Cpu::new(difficulty, seed);
    for _ in 0..300 {
        let input = cpu.input(&state);
        tick(&mut state, Input::neutral(), input);
        if state.balls[0].vel.x < 0.0 {
            return true; // met: the paddle sent it back
        }
        if state.score.left > 0 || state.score.right > 0 {
            return false; // missed: the ball left the court
        }
    }
    false
}

/// The same shot against the spin-ignoring defence: the tier's own
/// reaction cadence and aim error, but a straight-line prediction.
fn plays_spin_ignoring(seed: u64, start_y: f64, spin: f64, tuning: TierTuning) -> bool {
    let mut state = shot_state(start_y, spin);
    let mut aim = StraightAim::new(seed, tuning);
    for _ in 0..300 {
        let input = aim.input(&state);
        tick(&mut state, Input::neutral(), input);
        if state.balls[0].vel.x < 0.0 {
            return true; // met: the paddle sent it back
        }
        if state.score.left > 0 || state.score.right > 0 {
            return false; // missed: the ball left the court
        }
    }
    false
}

/// A fresh playing match with one ball at the left side, spun at `spin`
/// and travelling right at serve speed. The wave clock is parked so no brick
/// spawns mid-measurement: both predictions ignore bricks, so a brick hit
/// would confound the measurement.
fn shot_state(start_y: f64, spin: f64) -> GameState {
    let mut state = GameState::new();
    state.status = MatchStatus::Playing;
    state.brick_wave_ticks = u32::MAX;
    state.balls[0].pos = Vec2 { x: 4.0, y: start_y };
    state.balls[0].vel = Vec2 {
        x: BALL_SPEED,
        y: 0.0,
    };
    state.balls[0].spin = spin;
    state
}

/// The spin-ignoring defence: the straight-line intercept folded at the
/// walls — the prediction the CPU ran before it learned to model the curve
/// (ADR 0019) — steered with the policy's own deadband.
struct StraightAim {
    tuning: TierTuning,
    rng: u64,
    cooldown: u32,
    target: f64,
}

impl StraightAim {
    fn new(seed: u64, tuning: TierTuning) -> Self {
        Self {
            tuning,
            // Zero is a fixed point of xorshift, so mask the seed nonzero.
            rng: seed | 1,
            cooldown: 0,
            target: COURT_HEIGHT / 2.0,
        }
    }

    /// The input for one tick, given the state before the tick.
    fn input(&mut self, state: &GameState) -> Input {
        let ball = state.balls[0];
        if ball.vel.x > 0.0 {
            if self.cooldown == 0 {
                self.target = straight_intercept(&ball) + self.unit() * self.tuning.aim_error;
                self.cooldown = self.tuning.reaction_ticks;
            } else {
                self.cooldown -= 1;
            }
        } else {
            self.target = COURT_HEIGHT / 2.0;
            self.cooldown = 0;
        }
        steer(state.right_paddle.y, self.target)
    }

    /// A uniform value in `[-1, 1]` from the same generator the policy runs.
    fn unit(&mut self) -> f64 {
        let mut x = self.rng;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.rng = x;
        (x >> 11) as f64 / (u64::MAX >> 11) as f64 * 2.0 - 1.0
    }
}

/// The straight-line intercept, folded at the walls: where an unspun ball
/// with this velocity would cross the plane.
fn straight_intercept(ball: &Ball) -> f64 {
    let seconds = (PLANE - ball.pos.x) / ball.vel.x;
    let span = COURT_HEIGHT - 2.0 * BALL_RADIUS;
    let mut folded = (ball.pos.y + ball.vel.y * seconds - BALL_RADIUS).rem_euclid(2.0 * span);
    if folded > span {
        folded = 2.0 * span - folded;
    }
    folded + BALL_RADIUS
}

/// Steer the paddle toward `target`, with the policy's deadband.
fn steer(paddle_y: f64, target: f64) -> Input {
    const DEADBAND: f64 = 0.1;
    if target - paddle_y > DEADBAND {
        Input {
            up: true,
            down: false,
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

/// Wrap an angle into (−π, π].
fn wrap(angle: f64) -> f64 {
    let mut a = angle.rem_euclid(2.0 * std::f64::consts::PI);
    if a > std::f64::consts::PI {
        a -= 2.0 * std::f64::consts::PI;
    }
    a
}

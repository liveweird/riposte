//! The simulation: world constants, constructors, and the fixed-timestep tick.
//!
//! Pure and deterministic: [`tick`] maps `(state, inputs)` to the next state with
//! no I/O and no wall clock.

use crate::input::Input;
use crate::state::{
    ActiveEffect, Ball, Brick, BuffKind, BuffPickup, Fireball, GameState, Icicle, Magnet,
    MatchConfig, MatchStatus, Paddle, PowerUp, PowerUpKind, Score, Vec2,
};

/// Simulation ticks per second.
pub const TICK_RATE: u32 = 60;
/// Logical court width (horizontal axis, `x`).
pub const COURT_WIDTH: f64 = 32.0;
/// Logical court height (vertical axis, `y`).
pub const COURT_HEIGHT: f64 = 18.0;
/// Paddle height along `y`.
pub const PADDLE_HEIGHT: f64 = 4.0;
/// Distance from a side wall to that side's paddle centre-line.
pub const PADDLE_INSET: f64 = 1.0;
/// Ball radius.
pub const BALL_RADIUS: f64 = 0.4;
/// Paddle speed, in court units per second.
pub const PADDLE_SPEED: f64 = 14.0;
/// Initial ball speed, in court units per second.
pub const BALL_SPEED: f64 = 16.0;
/// Speed added to the ball on every paddle hit (rallies accelerate).
pub const SPEED_INCREMENT: f64 = 1.0;
/// Upper bound on ball speed.
pub const MAX_BALL_SPEED: f64 = 40.0;
/// Maximum rebound angle off a paddle edge (π/3 = 60°).
pub const MAX_REBOUND_ANGLE: f64 = std::f64::consts::FRAC_PI_3;
/// Points required to win the match.
pub const WINNING_SCORE: u32 = 11;
/// Ticks the ball waits at centre after a point before being served again
/// (1.6 s at the tick rate): the window the point replay plays over (ADR
/// 0027) — long enough for the replay to play out and for the conceding
/// player to reposition, while keeping the rhythm.
pub const SERVE_DELAY_TICKS: u32 = 96;

/// Ticks between power-up spawn attempts, re-randomised each time (~6–9 s at
/// the tick rate).
pub const SPAWN_MIN_TICKS: u32 = 360;
/// Upper end of the spawn window (~9 s).
pub const SPAWN_MAX_TICKS: u32 = 540;
/// The most power-ups on the court at once.
pub const MAX_POWER_UPS: u32 = 2;
/// A power-up expires untouched after ~12 s.
pub const POWERUP_LIFETIME_TICKS: u32 = 720;
/// A paddle effect lasts ~8 s.
pub const EFFECT_TICKS: u32 = 480;
/// A toxic ball lives ~10 s.
pub const TOXIC_LIFETIME_TICKS: u32 = 600;
/// A power-up's radius: how big it sits on the court, and how far a paddle or
/// ball must reach to spring it.
pub const POWERUP_RADIUS: f64 = 0.6;
/// The spawn band's x-range: power-ups appear in the court's middle.
pub const SPAWN_X_MIN: f64 = 8.0;
/// Upper end of the spawn band's x-range.
pub const SPAWN_X_MAX: f64 = 24.0;
/// The spawn band's lower y-range.
pub const SPAWN_Y_MIN: f64 = 3.0;
/// Upper end of the spawn band's y-range.
pub const SPAWN_Y_MAX: f64 = 15.0;
/// Two power-ups must be at least this far apart.
pub const MIN_SPAWN_DISTANCE: f64 = 4.0;
/// Paddle power-ups drift toward the nearest paddle plane at this speed, in
/// court units per second — the middle band is out of a paddle's reach, so the
/// drift is what makes them catchable.
pub const PADDLE_POWERUP_DRIFT_SPEED: f64 = 3.0;
/// "Ball faster" multiplies every ball's speed by this.
pub const BALL_FASTER_FACTOR: f64 = 1.25;
/// The wall rises this far behind the paddle's plane.
pub const WALL_BEHIND: f64 = 0.5;
/// A magnet's field reaches this far from the object, in court units: inside
/// the reach the ball is pulled or pushed, outside it the field is silent. The
/// renderer draws the field at this radius (ADR 0017, ADR 0025).
pub const MAGNET_RANGE: f64 = 6.0;

/// How many times spawning tries to honour the minimum distance.
const SPAWN_ATTEMPTS: u32 = 8;
/// The size multiplier a "paddle longer" applies.
const SIZE_LONGER: f64 = 1.5;
/// The size multiplier a "paddle shorter" applies.
const SIZE_SHORTER: f64 = 0.6;
/// The speed multiplier a "paddle faster" applies.
const SPEED_FASTER: f64 = 1.5;
/// The speed multiplier a "paddle slower" applies.
const SPEED_SLOWER: f64 = 0.6;
/// The clamps on the combined size factor, so no paddle becomes absurd.
const SIZE_FACTOR_MIN: f64 = 0.5;
/// Upper clamp on the combined size factor.
const SIZE_FACTOR_MAX: f64 = 2.0;
/// The clamps on the combined speed factor.
const SPEED_FACTOR_MIN: f64 = 0.5;
/// Upper clamp on the combined speed factor.
const SPEED_FACTOR_MAX: f64 = 2.0;
/// How close a power-up must be to a paddle plane to be caught.
const CATCH_EPSILON: f64 = 0.001;
/// A magnet's pull or push on a ball within its reach, in court units per
/// second squared: the velocity change per tick is this divided by the tick
/// rate, enough to bend a rally visibly without teleporting the ball (ADR
/// 0017, ADR 0025).
pub const MAGNET_FORCE: f64 = 15.0;
/// The default of the spin-strength knob (ADR 0019): the base feel. A
/// multiplier on the spin a moving paddle imparts at contact — `0` is no
/// curl, `1` the base feel, above it more. It travels with the generated
/// constants, so the client's Settings panel derives its default from the
/// same number the core ticks with.
pub const SPIN_STRENGTH_DEFAULT: f64 = 1.0;
/// The spin a paddle swipe imparts per unit of paddle displacement (ADR
/// 0019): the curl is proportional to how far the paddle moved this tick, so
/// a still paddle imparts none.
const SPIN_IMPULSE: f64 = 4.0;
/// The fixed ceiling on spin: no swipe, however hard, spins the ball past
/// this. The spin-strength knob scales the impart, never the ceiling (ADR
/// 0019).
const MAX_SPIN: f64 = 1.5;
/// How hard spin curls the heading, in radians per second per unit of spin:
/// the velocity vector rotates by this times the spin each second (ADR 0019).
const CURL_RATE: f64 = 1.2;
/// The fraction of spin that survives each tick: the curl fades as the ball
/// flies (ADR 0019).
const SPIN_DECAY: f64 = 0.96;
/// Below this the spin is dropped entirely, so a long flight ends unspun
/// rather than curling forever (ADR 0019).
const SPIN_EPSILON: f64 = 0.001;
/// How long a frozen paddle is held still, in ticks (~1 s at the tick rate):
/// an icicle that lands immobilises the far paddle for this long (ADR 0020).
const FREEZE_TICKS: u32 = 60;
/// The most usable buffs a paddle may hold at once (ADR 0020). A catch beyond
/// the cap is wasted — the court does not stockpile past the inventory.
const MAX_BUFFS: u32 = 3;
/// An icicle flies at this speed, in court units per second (ADR 0020): quick
/// enough to read as a projectile, slow enough to cross the court in about a
/// second.
const ICICLE_SPEED: f64 = 30.0;
/// Ticks between buff-pickup spawn attempts, re-randomised each time (~10–15 s
/// at the tick rate): usable buffs are rarer than power-ups (ADR 0020).
const BUFF_SPAWN_MIN_TICKS: u32 = 600;
/// Upper end of the buff-pickup spawn window.
const BUFF_SPAWN_MAX_TICKS: u32 = 900;
/// The most buff pickups on the court at once (ADR 0020).
const MAX_BUFF_PICKUPS: u32 = 1;
/// How long a spent rapid speeds the spender's paddle up, in ticks (ADR 0023):
/// shorter than the standard power-up effect, a brief burst rather than a
/// lasting change.
const RAPID_TICKS: u32 = 180;
/// How long a spent shield stays raised, in ticks (ADR 0023): a window of
/// protection against the power-ups drifting toward the spender's plane.
const SHIELD_TICKS: u32 = 300;
/// How long a spent nitro accelerates every ball, in ticks (ADR 0023): a very
/// short burst — the balls fly faster for barely a moment.
const NITRO_TICKS: u32 = 30;
/// The factor a nitro multiplies the balls' motion by while it is live (ADR
/// 0023), clamped to the speed ceiling so the burst stays playable.
const NITRO_FACTOR: f64 = 2.0;
/// A fireball flies at this speed, in court units per second (ADR 0023): the
/// same quick crossing as an icicle, so the projectile reads the same way.
const FIREBALL_SPEED: f64 = 30.0;
/// A brick's width and height, in court units (ADR 0018). The renderer draws
/// each brick from the dimensions the snapshot carries, so these only shape
/// the bricks the simulation spawns. The CPU's intercept reads them to model
/// the strike (ADR 0030).
pub(crate) const BRICK_WIDTH: f64 = 1.4;
pub(crate) const BRICK_HEIGHT: f64 = 1.5;
/// The brick waves (ADR 0026): the court starts with no bricks; every
/// `BRICK_WAVE_TICKS` a wave of one to three spawns ghosting at random central
/// positions, and a wave never raises the standing count past `BRICK_CAP`. A
/// spawned brick ghosts for `BRICK_GHOST_TICKS` — transparent, the ball passes
/// straight through — before it solidifies and begins to bounce and break.
pub const BRICK_WAVE_TICKS: u32 = 240;
pub const BRICK_GHOST_TICKS: u32 = 36;
pub const BRICK_CAP: usize = 6;
/// The serve corridor a wave keeps clear, in court units above and below the
/// centre line (ADR 0018, ADR 0026): the serve, fired from the centre, passes
/// straight through the open band.
const BRICK_CORRIDOR: f64 = 2.0;
/// The horizontal band a brick wave spawns in, centred on the court's middle:
/// bricks stand near the centre line, not out by the paddles.
const BRICK_X_MIN: f64 = COURT_WIDTH / 2.0 - 4.0;
const BRICK_X_MAX: f64 = COURT_WIDTH / 2.0 + 4.0;
/// The breathing room a wave keeps between bricks and balls, in court units:
/// a spawned brick never lands on top of another brick or a ball.
const BRICK_SPAWN_CLEARANCE: f64 = 0.5;

impl Default for MatchConfig {
    /// The defaults are the constants above — one source of truth: a match
    /// played with the default config plays exactly the game the court has
    /// always played.
    fn default() -> Self {
        Self {
            winning_score: WINNING_SCORE,
            ball_speed: BALL_SPEED,
            speed_increment: SPEED_INCREMENT,
            max_ball_speed: MAX_BALL_SPEED,
            serve_delay_ticks: SERVE_DELAY_TICKS,
            spawn_min_ticks: SPAWN_MIN_TICKS,
            spawn_max_ticks: SPAWN_MAX_TICKS,
            max_power_ups: MAX_POWER_UPS,
            power_up_lifetime_ticks: POWERUP_LIFETIME_TICKS,
            effect_ticks: EFFECT_TICKS,
            toxic_lifetime_ticks: TOXIC_LIFETIME_TICKS,
            spin_strength: SPIN_STRENGTH_DEFAULT,
            magnet_range: MAGNET_RANGE,
            magnet_force: MAGNET_FORCE,
            brick_wave_ticks: BRICK_WAVE_TICKS,
            brick_cap: BRICK_CAP as u32,
            brick_ghost_ticks: BRICK_GHOST_TICKS,
        }
    }
}

impl MatchConfig {
    /// The config clamped to sane bounds. A match is configured from whatever
    /// a client sends, so every knob folds back into a playable range: a
    /// reversed spawn window, a zero ball speed, or a thousand-point match
    /// cannot reach the tick. The speed ceiling never sits below the serve
    /// speed, and the spawn window never reverses.
    #[must_use]
    pub fn sanitized(self) -> Self {
        let winning_score = self.winning_score.clamp(1, 99);
        let ball_speed = self.ball_speed.clamp(1.0, 100.0);
        let speed_increment = self.speed_increment.clamp(0.0, 10.0);
        let max_ball_speed = self.max_ball_speed.clamp(ball_speed, 200.0);
        let serve_delay_ticks = self.serve_delay_ticks.min(3600);
        let spawn_min_ticks = self.spawn_min_ticks.clamp(1, 100_000);
        let spawn_max_ticks = self.spawn_max_ticks.max(spawn_min_ticks).min(100_000);
        let max_power_ups = self.max_power_ups.min(16);
        let power_up_lifetime_ticks = self.power_up_lifetime_ticks.clamp(1, 100_000);
        let effect_ticks = self.effect_ticks.clamp(1, 100_000);
        let toxic_lifetime_ticks = self.toxic_lifetime_ticks.clamp(1, 100_000);
        let spin_strength = self.spin_strength.clamp(0.0, 2.0);
        let magnet_range = self.magnet_range.clamp(0.0, 32.0);
        let magnet_force = self.magnet_force.clamp(0.0, 100.0);
        let brick_wave_ticks = self.brick_wave_ticks.clamp(1, 3600);
        let brick_cap = self.brick_cap.clamp(0, 32);
        let brick_ghost_ticks = self.brick_ghost_ticks.clamp(0, 600);
        Self {
            winning_score,
            ball_speed,
            speed_increment,
            max_ball_speed,
            serve_delay_ticks,
            spawn_min_ticks,
            spawn_max_ticks,
            max_power_ups,
            power_up_lifetime_ticks,
            effect_ticks,
            toxic_lifetime_ticks,
            spin_strength,
            magnet_range,
            magnet_force,
            brick_wave_ticks,
            brick_cap,
            brick_ghost_ticks,
        }
    }
}

impl PowerUpKind {
    /// Whether this power-up springs when the **ball** strikes it, as opposed to
    /// when a **paddle** touches it.
    pub fn sprung_by_ball(self) -> bool {
        matches!(self, Self::BallFaster | Self::ExtraBall | Self::ToxicBall)
    }

    /// Whether the effect is positive for the one who springs it. Negatives are
    /// the traps.
    pub fn positive(self) -> bool {
        !matches!(
            self,
            Self::PaddleShorter | Self::PaddleSlower | Self::ToxicBall | Self::ControlsReversed
        )
    }

    /// The size multiplier for a size power-up, if this is one.
    pub fn size_factor(self) -> Option<f64> {
        match self {
            Self::PaddleLonger => Some(SIZE_LONGER),
            Self::PaddleShorter => Some(SIZE_SHORTER),
            _ => None,
        }
    }

    /// The speed multiplier for a speed power-up, if this is one.
    pub fn speed_factor(self) -> Option<f64> {
        match self {
            Self::PaddleFaster => Some(SPEED_FASTER),
            Self::PaddleSlower => Some(SPEED_SLOWER),
            _ => None,
        }
    }
}

impl GameState {
    /// A fresh match in [`MatchStatus::Waiting`], ball and paddles centred.
    #[must_use]
    pub fn new() -> Self {
        Self::with_seed(0)
    }

    /// A fresh match seeded for spawning: the same seed replays the same
    /// power-up spawns and toxic-ball serves. The seed is masked to a nonzero
    /// state, so zero cannot stick.
    #[must_use]
    pub fn with_seed(seed: u64) -> Self {
        Self::with_config(MatchConfig::default(), seed)
    }

    /// A fresh match played with the given rules, seeded for spawning. The
    /// rules are sanitised on the way in (ADR 0014): whatever a match is
    /// configured with, the config that ticks is always playable — the
    /// server applies this to configs a client sends over the wire, so no
    /// knob can arrive absurd.
    #[must_use]
    pub fn with_config(config: MatchConfig, seed: u64) -> Self {
        let config = config.sanitized();
        let mut spawn_rng = seed | 1;
        let spawn_ticks = rng_range(
            &mut spawn_rng,
            config.spawn_min_ticks,
            config.spawn_max_ticks,
        );
        let buff_spawn_ticks =
            rng_range(&mut spawn_rng, BUFF_SPAWN_MIN_TICKS, BUFF_SPAWN_MAX_TICKS);
        Self {
            tick: 0,
            status: MatchStatus::Waiting,
            balls: vec![Ball {
                pos: centre(),
                vel: Vec2 { x: 0.0, y: 0.0 },
                toxic_ticks: 0,
                spin: 0.0,
            }],
            bricks: Vec::new(),
            brick_wave_ticks: config.brick_wave_ticks,
            left_paddle: centred_paddle(),
            right_paddle: centred_paddle(),
            score: Score { left: 0, right: 0 },
            serve_ticks: 0,
            serve_right: true,
            power_ups: Vec::new(),
            spawn_ticks,
            spawn_rng,
            icicles: Vec::new(),
            fireballs: Vec::new(),
            magnets: Vec::new(),
            buff_pickups: Vec::new(),
            buff_spawn_ticks,
            nitro_ticks: 0,
            config,
        }
    }

    /// Serve the ball toward `serve_right` and begin play.
    ///
    /// Play begins immediately — the serve delay only follows a point.
    pub fn start(&mut self, serve_right: bool) {
        self.serve_right = serve_right;
        self.serve_ticks = 0;
        let dir = if serve_right { 1.0 } else { -1.0 };
        for ball in &mut self.balls {
            ball.vel = Vec2 {
                x: dir * self.config.ball_speed,
                y: 0.0,
            };
        }
        self.status = MatchStatus::Playing;
    }
}

impl Default for GameState {
    fn default() -> Self {
        Self::new()
    }
}

/// The court's centre.
fn centre() -> Vec2 {
    Vec2 {
        x: COURT_WIDTH / 2.0,
        y: COURT_HEIGHT / 2.0,
    }
}

/// A paddle centred at its full, unmodified height.
fn centred_paddle() -> Paddle {
    Paddle {
        y: COURT_HEIGHT / 2.0,
        height: PADDLE_HEIGHT,
        effects: Vec::new(),
        buffs: Vec::new(),
        frozen_ticks: 0,
        action_held: false,
        shield_ticks: 0,
    }
}

/// Step the brick waves (ADR 0026): age every standing brick's ghost window,
/// and when the wave countdown runs out, spawn a wave of one to three bricks
/// at random central positions — never past the standing cap — and reset the
/// countdown. The waves run whether or not the rally is live, like every other
/// court clock; the bricks persist for the match, eroding as the rally breaks
/// them.
fn step_bricks(state: &mut GameState) {
    let GameState {
        bricks,
        balls,
        brick_wave_ticks,
        spawn_rng,
        config,
        ..
    } = state;
    // Age the ghosts: a ghosting brick solidifies when its window runs out.
    for brick in bricks.iter_mut() {
        brick.ghost_ticks = brick.ghost_ticks.saturating_sub(1);
    }
    // Count down the wave; when it reaches zero, spawn a wave and reset.
    *brick_wave_ticks = brick_wave_ticks.saturating_sub(1);
    if *brick_wave_ticks > 0 {
        return;
    }
    *brick_wave_ticks = config.brick_wave_ticks;
    // A wave never raises the standing count past the cap.
    let room = (config.brick_cap as usize).saturating_sub(bricks.len());
    if room == 0 {
        return;
    }
    let wanted = 1 + rng_range(spawn_rng, 0, 2);
    let count = wanted.min(room as u32) as usize;
    for _ in 0..count {
        let pos = brick_spawn_position(bricks, balls, spawn_rng);
        bricks.push(Brick {
            pos,
            width: BRICK_WIDTH,
            height: BRICK_HEIGHT,
            ghost_ticks: config.brick_ghost_ticks,
        });
    }
}

/// Pick a position for a wave brick (ADR 0026): a random central spot that
/// stands fully clear of the serve corridor, clear of every standing brick, and
/// clear of every ball. The seeded generator drives it, so a match replays
/// exactly from its seed.
fn brick_spawn_position(bricks: &[Brick], balls: &[Ball], seed: &mut u64) -> Vec2 {
    let mut candidate = Vec2 {
        x: BRICK_X_MIN,
        y: BRICK_HEIGHT / 2.0,
    };
    for _ in 0..SPAWN_ATTEMPTS {
        let x = rng_float(seed, BRICK_X_MIN, BRICK_X_MAX);
        // The brick stands below or above the open corridor, fully clear of it.
        let below = rng_side(seed);
        let (lo, hi) = if below {
            (
                BRICK_HEIGHT / 2.0,
                COURT_HEIGHT / 2.0 - BRICK_CORRIDOR - BRICK_HEIGHT / 2.0,
            )
        } else {
            (
                COURT_HEIGHT / 2.0 + BRICK_CORRIDOR + BRICK_HEIGHT / 2.0,
                COURT_HEIGHT - BRICK_HEIGHT / 2.0,
            )
        };
        let y = rng_float(seed, lo, hi);
        candidate = Vec2 { x, y };
        let clear_of_bricks = bricks.iter().all(|brick| {
            (candidate.x - brick.pos.x).abs()
                >= (brick.width + BRICK_WIDTH) / 2.0 + BRICK_SPAWN_CLEARANCE
                || (candidate.y - brick.pos.y).abs()
                    >= (brick.height + BRICK_HEIGHT) / 2.0 + BRICK_SPAWN_CLEARANCE
        });
        let clear_of_balls = balls.iter().all(|ball| {
            (candidate.x - ball.pos.x).abs()
                >= BRICK_WIDTH / 2.0 + BALL_RADIUS + BRICK_SPAWN_CLEARANCE
                || (candidate.y - ball.pos.y).abs()
                    >= BRICK_HEIGHT / 2.0 + BALL_RADIUS + BRICK_SPAWN_CLEARANCE
        });
        if clear_of_bricks && clear_of_balls {
            break;
        }
    }
    candidate
}

/// Advance the simulation by exactly one tick.
///
/// A no-op unless the match is [`MatchStatus::Playing`]. While a serve is
/// pending the ball waits at centre and the paddles keep moving; the final
/// tick of the countdown serves toward the player recorded in
/// [`GameState::serve_right`].
pub fn tick(state: &mut GameState, left: Input, right: Input) {
    if state.status != MatchStatus::Playing {
        return;
    }
    state.tick += 1;
    let dt = 1.0 / f64::from(TICK_RATE);
    // Effects tick first, so the paddles move with their live size and speed.
    step_effects(&mut state.left_paddle);
    step_effects(&mut state.right_paddle);
    let left_dy = move_paddle(&mut state.left_paddle, left, dt);
    let right_dy = move_paddle(&mut state.right_paddle, right, dt);
    // A press of the action button spends a held buff: the sim acts on the
    // rising edge, so holding the key spends one buff per press rather than
    // emptying the inventory tick by tick (ADR 0020). The icicle leaves from
    // the paddle's post-move position.
    use_buffs(state, left, right);
    step_power_ups(state);
    step_buff_pickups(state);
    step_icicles(state, dt);
    step_fireballs(state, dt);
    // A fireball that lands can decide the match on the spot. Once it has, this
    // tick has nothing left to simulate — and a ball still crossing the line
    // must not be scored a second time (ADR 0023).
    if state.status != MatchStatus::Playing {
        return;
    }
    // The magnets age whether or not the rally is live — their window is real
    // time, like every other court object's — so a magnet deployed while a
    // serve is held keeps counting down (ADR 0025).
    age_magnets(state);
    // The brick waves run on their own real-time clock, whether or not the
    // rally is live (ADR 0026).
    step_bricks(state);
    if state.serve_ticks > 0 {
        state.serve_ticks -= 1;
        if state.serve_ticks == 0 {
            serve(state);
        }
    } else {
        // The magnets bend the balls before they move, so this tick's motion
        // already carries the pull or push (ADR 0017, ADR 0025).
        step_magnets(state);
        // The spin curls the balls before they move too, exactly like the
        // magnets: this tick's motion already carries the curve (ADR 0019).
        state.balls.iter_mut().for_each(curl_step);
        move_balls(state, dt, left_dy, right_dy);
        // A pending serve holds the balls, so ball power-ups only spring off
        // live play; paddle power-ups spring whenever a paddle can reach them.
        collect_ball_power_ups(state);
    }
    collect_paddle_power_ups(state);
    collect_buff_pickups(state);
    waste_docked_power_ups(state);
    waste_docked_buff_pickups(state);
    step_toxic(state);
    // The nitro is aged once per tick, whether or not the balls moved: while the
    // rally is live it hastens this tick's motion, and a nitro spent while a
    // serve is held simply counts down (ADR 0023).
    state.nitro_ticks = state.nitro_ticks.saturating_sub(1);
}

/// Set the ball in motion toward the side recorded in the state.
fn serve(state: &mut GameState) {
    let dir = if state.serve_right { 1.0 } else { -1.0 };
    for ball in &mut state.balls {
        ball.vel = Vec2 {
            x: dir * state.config.ball_speed,
            y: 0.0,
        };
    }
}

/// Move one paddle by its input, at its live (effect-adjusted) speed, clamped
/// to the court by its live height, and return the displacement actually
/// applied — a moving paddle's displacement is what spins the ball at
/// contact (ADR 0019).
fn move_paddle(paddle: &mut Paddle, input: Input, dt: f64) -> f64 {
    // A frozen paddle is held still: it does not move, and — its displacement
    // being zero — it imparts no spin at contact (ADR 0020).
    if paddle.frozen_ticks > 0 {
        return 0.0;
    }
    let mut direction = i8::from(input.up) - i8::from(input.down);
    // A reversed paddle's controls are inverted (ADR 0028): up pulls down and
    // down pulls up. The debuff is a property of the paddle, so it inverts
    // whoever steers it — the player or the CPU alike.
    if paddle
        .effects
        .iter()
        .any(|effect| effect.kind == PowerUpKind::ControlsReversed)
    {
        direction = -direction;
    }
    let half = paddle.height / 2.0;
    let next = (paddle.y + f64::from(direction) * live_speed(paddle) * dt)
        .clamp(half, COURT_HEIGHT - half);
    let dy = next - paddle.y;
    paddle.y = next;
    dy
}

/// Move every ball, bounce it off the walls, paddles, and any power-up wall,
/// settle collisions between the balls, then resolve exits. The paddle
/// displacements feed the spin imparted at paddle contact (ADR 0019).
fn move_balls(state: &mut GameState, dt: f64, left_dy: f64, right_dy: f64) {
    move_every_ball(state, dt, left_dy, right_dy);
    collide_balls(state);
    check_scores(state);
}

/// Integrate one tick of ball physics. The balls, paddles, walls, and bricks
/// are disjoint fields, so the borrows do not overlap.
fn move_every_ball(state: &mut GameState, dt: f64, left_dy: f64, right_dy: f64) {
    let GameState {
        balls,
        bricks,
        left_paddle,
        right_paddle,
        config,
        nitro_ticks,
        ..
    } = state;
    let nitro = *nitro_ticks > 0;
    for ball in balls.iter_mut() {
        if nitro {
            // The nitro hastens the ball's motion, clamped to the ceiling so the
            // burst stays playable (ADR 0023). The ball's own velocity is
            // untouched — the boost rides on the motion, so a bounce during the
            // burst reflects the true velocity and the nitro simply scales it.
            let vx = ball.vel.x * NITRO_FACTOR;
            let vy = ball.vel.y * NITRO_FACTOR;
            let speed = vx.hypot(vy);
            let scale = (config.max_ball_speed / speed).min(1.0);
            ball.pos.x += vx * scale * dt;
            ball.pos.y += vy * scale * dt;
        } else {
            ball.pos.x += ball.vel.x * dt;
            ball.pos.y += ball.vel.y * dt;
        }
        bounce_walls(ball);
        bounce_paddles(left_paddle, right_paddle, ball, config, left_dy, right_dy);
        bounce_power_up_walls(left_paddle, right_paddle, ball);
        bounce_bricks(bricks, ball);
    }
}

/// Resolve collisions between the balls: two balls bounce off each other
/// rather than pass through (ADR 0016). Pairs are visited in a fixed order, so
/// the resolution is deterministic; the rally's speed survives the clash,
/// because an elastic collision between equal masses only trades the velocity
/// components along the collision normal.
fn collide_balls(state: &mut GameState) {
    let mut i = 0;
    while i + 1 < state.balls.len() {
        let mut j = i + 1;
        while j < state.balls.len() {
            // A ball that has left the court is no longer in play: it cannot
            // clash, and it cannot be clashed with — the score resolves it at
            // the end of the tick (ADR 0016).
            if in_play(&state.balls[i]) && in_play(&state.balls[j]) {
                // Two mutable borrows of one vector need a split: the pair is
                // disjoint by construction (i < j).
                let (head, tail) = state.balls.split_at_mut(j);
                collide_pair(&mut head[i], &mut tail[0]);
            }
            j += 1;
        }
        i += 1;
    }
}

/// Is this ball still on the court? A ball past the goal line is on its way
/// out; the score resolves it at the end of the tick.
fn in_play(ball: &Ball) -> bool {
    ball.pos.x >= 0.0 && ball.pos.x <= COURT_WIDTH
}

/// Resolve one pair of balls. Overlapping balls are pushed apart along the
/// normal between their centres — half the overlap each — and, if they were
/// approaching, exchange the velocity components along that normal: equal
/// masses in an elastic collision trade normal velocities and keep their
/// tangential ones. A toxic ball's curse is not carried between balls; the
/// curse belongs to the paddle that strikes it (ADR 0013).
fn collide_pair(a: &mut Ball, b: &mut Ball) {
    let dx = b.pos.x - a.pos.x;
    let dy = b.pos.y - a.pos.y;
    let diameter = 2.0 * BALL_RADIUS;
    let dist_sq = dx * dx + dy * dy;
    if dist_sq >= diameter * diameter {
        return;
    }
    let dist = dist_sq.sqrt();
    // The normal from a to b. Coincident centres fall back to a fixed
    // direction, so the resolution stays deterministic and never divides by
    // zero — a spawn can land a fresh ball exactly on another.
    let (nx, ny) = if dist > 0.0 {
        (dx / dist, dy / dist)
    } else {
        (1.0, 0.0)
    };
    // Separate: each ball moves half the overlap along the normal.
    let push = (diameter - dist) / 2.0;
    a.pos.x -= nx * push;
    a.pos.y -= ny * push;
    b.pos.x += nx * push;
    b.pos.y += ny * push;
    // Exchange the normal velocity components, but only while approaching;
    // a pair already separating keeps its velocities. The separation above
    // stands either way, so the pair ends the tick not overlapping.
    let approach = (a.vel.x - b.vel.x) * nx + (a.vel.y - b.vel.y) * ny;
    if approach <= 0.0 {
        return;
    }
    a.vel.x -= approach * nx;
    a.vel.y -= approach * ny;
    b.vel.x += approach * nx;
    b.vel.y += approach * ny;
}

/// Age the court's magnets and drop the faded ones (ADR 0025). The window is
/// real time — the magnets age whether or not the rally is live, exactly like
/// every other court object's window — so a magnet deployed while a serve is
/// held keeps counting down.
fn age_magnets(state: &mut GameState) {
    let GameState { magnets, .. } = state;
    for magnet in magnets.iter_mut() {
        magnet.ticks = magnet.ticks.saturating_sub(1);
    }
    magnets.retain(|magnet| magnet.ticks > 0);
}

/// Bend one ball by every living field within its reach (ADR 0025): each
/// field pulls or pushes along the line between ball and object, and the
/// fields sum — an attract and a repel of equal strength cancel. The kick is
/// applied before the ball moves, so this tick's motion already carries it; a
/// ball's speed is capped at the ceiling, so the field bends a rally without
/// ever outrunning the rules.
///
/// The live tick runs this per ball; the CPU's intercept runs it per
/// hypothetical tick, so one source of the bend serves both (ADR 0030).
pub(crate) fn bend(ball: &mut Ball, magnets: &[Magnet], config: &MatchConfig) {
    let kick = config.magnet_force / f64::from(TICK_RATE);
    let mut vx = 0.0;
    let mut vy = 0.0;
    for magnet in magnets.iter() {
        let dx = magnet.pos.x - ball.pos.x;
        let dy = magnet.pos.y - ball.pos.y;
        let dist = dx.hypot(dy);
        if dist == 0.0 || dist > config.magnet_range {
            continue;
        }
        let sign = if magnet.attracting { 1.0 } else { -1.0 };
        let scale = kick / dist * sign;
        vx += dx * scale;
        vy += dy * scale;
    }
    if vx == 0.0 && vy == 0.0 {
        return;
    }
    ball.vel.x += vx;
    ball.vel.y += vy;
    // Cap the speed at the ceiling, keeping the direction: the field
    // bends a rally, it does not accelerate it past the rules.
    let speed = ball.vel.x.hypot(ball.vel.y);
    if speed > config.max_ball_speed {
        let cap = config.max_ball_speed / speed;
        ball.vel.x *= cap;
        ball.vel.y *= cap;
    }
}

/// Bend every ball within a living field's reach (ADR 0025), one `bend` per
/// ball: the fields sum, and the ceiling holds.
fn step_magnets(state: &mut GameState) {
    let GameState {
        balls,
        magnets,
        config,
        ..
    } = state;
    for ball in balls.iter_mut() {
        bend(ball, magnets, config);
    }
}

/// Curl the ball one tick (ADR 0019): rotate its velocity by its spin and
/// decay the spin. The rotation preserves the speed exactly — it turns the
/// heading, it never accelerates — so the speed-cap logic stays valid. It
/// runs before the balls move, exactly like the magnets, so this tick's
/// motion already carries the curve. A spin of zero costs nothing.
pub(crate) fn curl_step(ball: &mut Ball) {
    if ball.spin == 0.0 {
        return;
    }
    let turn = ball.spin * CURL_RATE / f64::from(TICK_RATE);
    let (sin, cos) = turn.sin_cos();
    let (vx, vy) = (ball.vel.x, ball.vel.y);
    ball.vel.x = vx * cos - vy * sin;
    ball.vel.y = vx * sin + vy * cos;
    ball.spin *= SPIN_DECAY;
    if ball.spin.abs() < SPIN_EPSILON {
        ball.spin = 0.0;
    }
}

/// Reflect a ball off the top and bottom walls.
pub(crate) fn bounce_walls(ball: &mut Ball) {
    if ball.pos.y - BALL_RADIUS < 0.0 {
        ball.pos.y = BALL_RADIUS;
        ball.vel.y = -ball.vel.y;
    } else if ball.pos.y + BALL_RADIUS > COURT_HEIGHT {
        ball.pos.y = COURT_HEIGHT - BALL_RADIUS;
        ball.vel.y = -ball.vel.y;
    }
}

/// Reflect a ball off whichever paddle it has reached, angling the rebound by
/// how off-centre the hit was and accelerating the rally. A moving paddle
/// spins the ball at contact — the curl is proportional to the paddle's
/// displacement this tick, signed by its direction, scaled by the
/// spin-strength knob, and clamped to the fixed ceiling (ADR 0019); a still
/// paddle imparts none. A toxic ball curses whoever strikes it.
fn bounce_paddles(
    left: &mut Paddle,
    right: &mut Paddle,
    ball: &mut Ball,
    config: &MatchConfig,
    left_dy: f64,
    right_dy: f64,
) {
    let hit_left =
        ball.vel.x < 0.0 && ball.pos.x - BALL_RADIUS <= PADDLE_INSET && covers(ball.pos.y, left);
    if hit_left {
        ball.pos.x = PADDLE_INSET + BALL_RADIUS;
        rebound(ball, left.y, left.height, 1.0, config);
        ball.spin =
            (ball.spin + SPIN_IMPULSE * left_dy * config.spin_strength).clamp(-MAX_SPIN, MAX_SPIN);
        if ball.toxic_ticks > 0 {
            curse(left, config);
        }
    }
    let hit_right = ball.vel.x > 0.0
        && ball.pos.x + BALL_RADIUS >= COURT_WIDTH - PADDLE_INSET
        && covers(ball.pos.y, right);
    if hit_right {
        ball.pos.x = COURT_WIDTH - PADDLE_INSET - BALL_RADIUS;
        rebound(ball, right.y, right.height, -1.0, config);
        ball.spin =
            (ball.spin + SPIN_IMPULSE * right_dy * config.spin_strength).clamp(-MAX_SPIN, MAX_SPIN);
        if ball.toxic_ticks > 0 {
            curse(right, config);
        }
    }
}

/// Does the paddle's live extent cover `y`? The ball's rebound and the
/// projectile strike (ADR 0033) both read the paddle's extent this way: a
/// dodge that moves the paddle out of the projectile's height beats the shot.
fn covers(y: f64, paddle: &Paddle) -> bool {
    let half = paddle.height / 2.0;
    y >= paddle.y - half && y <= paddle.y + half
}

/// Reflect the ball off a paddle, angling the rebound by how off-centre the hit
/// was and accelerating the rally.
fn rebound(
    ball: &mut Ball,
    paddle_y: f64,
    paddle_height: f64,
    direction: f64,
    config: &MatchConfig,
) {
    let offset = ((ball.pos.y - paddle_y) / (paddle_height / 2.0)).clamp(-1.0, 1.0);
    let base = ball.vel.x.hypot(ball.vel.y);
    let speed = (base + config.speed_increment).min(config.max_ball_speed);
    let angle = offset * MAX_REBOUND_ANGLE;
    ball.vel = Vec2 {
        x: direction * speed * angle.cos(),
        y: speed * angle.sin(),
    };
}

/// Bounce a ball off a power-up wall: a full-height barrier behind a paddle
/// that has one. The ball cannot pass it, so a point cannot be scored past it.
fn bounce_power_up_walls(left: &Paddle, right: &Paddle, ball: &mut Ball) {
    if has_wall(left) && ball.vel.x < 0.0 {
        let wall_x = PADDLE_INSET - WALL_BEHIND;
        if ball.pos.x - BALL_RADIUS <= wall_x {
            ball.pos.x = wall_x + BALL_RADIUS;
            ball.vel.x = -ball.vel.x;
        }
    }
    if has_wall(right) && ball.vel.x > 0.0 {
        let wall_x = COURT_WIDTH - PADDLE_INSET + WALL_BEHIND;
        if ball.pos.x + BALL_RADIUS >= wall_x {
            ball.pos.x = wall_x - BALL_RADIUS;
            ball.vel.x = -ball.vel.x;
        }
    }
}

/// Does this paddle have a wall raised behind it?
fn has_wall(paddle: &Paddle) -> bool {
    paddle
        .effects
        .iter()
        .any(|effect| effect.kind == PowerUpKind::Wall)
}

/// Resolve the ball against the standing bricks: the first solid brick it
/// touches is struck — the ball reflects off the face it hit, is seated one
/// radius clear of it, and the brick is destroyed (ADR 0018). A ghosting brick
/// is not yet solid — the ball passes straight through it (ADR 0026). Bricks
/// are visited in list order, so the resolution is deterministic; a ball
/// ploughing the field at speed breaks one brick per tick. The live tick runs
/// this per ball; the CPU's intercept runs it per hypothetical tick against
/// its own copy of the bricks, so one source of the strike serves both (ADR
/// 0030).
pub(crate) fn bounce_bricks(bricks: &mut Vec<Brick>, ball: &mut Ball) {
    let Some(index) = bricks.iter().position(|brick| {
        // A ghosting brick is not yet solid: the ball passes through it.
        if brick.ghost_ticks > 0 {
            return false;
        }
        let nearest = nearest_point_on_brick(brick, ball.pos);
        (ball.pos.x - nearest.x).hypot(ball.pos.y - nearest.y) < BALL_RADIUS
    }) else {
        return;
    };
    let brick = bricks.remove(index);
    let nearest = nearest_point_on_brick(&brick, ball.pos);
    // The normal runs from the brick to the ball: from the nearest point on
    // the brick to the ball's centre. When the centre sits inside the brick —
    // a fast ball can cross a face in a single tick — the normal is the face
    // the centre penetrates least, so the resolution stays deterministic and
    // never divides by zero.
    let dx = ball.pos.x - nearest.x;
    let dy = ball.pos.y - nearest.y;
    let dist = dx.hypot(dy);
    let (nx, ny) = if dist > 0.0 {
        (dx / dist, dy / dist)
    } else {
        least_penetrated_face(&brick, ball.pos)
    };
    // Reflect the velocity's component along the normal, but only when the
    // ball was approaching: a ball already leaving keeps its path.
    let along = ball.vel.x * nx + ball.vel.y * ny;
    if along < 0.0 {
        ball.vel.x -= 2.0 * along * nx;
        ball.vel.y -= 2.0 * along * ny;
    }
    // Seat the ball one radius clear of the brick along the normal, so it
    // leaves the tick resting on the face it struck, never inside it.
    let surface = if dist > 0.0 {
        nearest
    } else {
        // The centre sat inside: the surface point is the ball's position
        // projected onto the face it is pushed out through.
        Vec2 {
            x: if nx < 0.0 {
                brick.pos.x - brick.width / 2.0
            } else if nx > 0.0 {
                brick.pos.x + brick.width / 2.0
            } else {
                ball.pos.x
            },
            y: if ny < 0.0 {
                brick.pos.y - brick.height / 2.0
            } else if ny > 0.0 {
                brick.pos.y + brick.height / 2.0
            } else {
                ball.pos.y
            },
        }
    };
    ball.pos.x = surface.x + nx * BALL_RADIUS;
    ball.pos.y = surface.y + ny * BALL_RADIUS;
}

/// The point on a brick's surface nearest to `pos`.
fn nearest_point_on_brick(brick: &Brick, pos: Vec2) -> Vec2 {
    Vec2 {
        x: pos.x.clamp(
            brick.pos.x - brick.width / 2.0,
            brick.pos.x + brick.width / 2.0,
        ),
        y: pos.y.clamp(
            brick.pos.y - brick.height / 2.0,
            brick.pos.y + brick.height / 2.0,
        ),
    }
}

/// The unit normal of the face an interior point penetrates least — the face
/// the point is nearest to push out through.
fn least_penetrated_face(brick: &Brick, pos: Vec2) -> (f64, f64) {
    let left = pos.x - (brick.pos.x - brick.width / 2.0);
    let right = (brick.pos.x + brick.width / 2.0) - pos.x;
    let bottom = pos.y - (brick.pos.y - brick.height / 2.0);
    let top = (brick.pos.y + brick.height / 2.0) - pos.y;
    if left <= right && left <= bottom && left <= top {
        (-1.0, 0.0)
    } else if right <= bottom && right <= top {
        (1.0, 0.0)
    } else if bottom <= top {
        (0.0, -1.0)
    } else {
        (0.0, 1.0)
    }
}

/// Resolve ball exits. A ball that leaves the court is gone; only the last
/// ball's exit scores, so earlier exits vanish with no point (ADR 0013).
fn check_scores(state: &mut GameState) {
    let mut last_exit: Option<bool> = None;
    state.balls.retain(|ball| {
        if ball.pos.x < 0.0 {
            last_exit = Some(true);
            false
        } else if ball.pos.x > COURT_WIDTH {
            last_exit = Some(false);
            false
        } else {
            true
        }
    });
    if let Some(right_scored) = last_exit
        && state.balls.is_empty()
    {
        award(state, right_scored);
    }
}

/// Credit a point, end the match if it is won, otherwise clear the court, reset
/// to a single ball at centre, and schedule a serve toward the player who
/// conceded the point.
fn award(state: &mut GameState, right_scored: bool) {
    if right_scored {
        state.score.right += 1;
    } else {
        state.score.left += 1;
    }
    // The court clears on a point: every live power-up is removed, and so is
    // every icicle in flight, every fireball, every floating magnet, and every
    // buff pickup waiting to be caught. The paddles' banked buffs and running
    // effects are player state, not court, and survive the point (ADR 0020).
    state.power_ups.clear();
    state.icicles.clear();
    state.fireballs.clear();
    state.magnets.clear();
    state.buff_pickups.clear();
    let won = state.score.left >= state.config.winning_score
        || state.score.right >= state.config.winning_score;
    if won {
        state.status = MatchStatus::Finished;
        return;
    }
    state.balls = vec![Ball {
        pos: centre(),
        vel: Vec2 { x: 0.0, y: 0.0 },
        toxic_ticks: 0,
        // A point clears the court's spin: the next rally starts unspun.
        spin: 0.0,
    }];
    state.serve_right = !right_scored;
    state.serve_ticks = state.config.serve_delay_ticks;
}

/// Step the power-up court: age and drift the live power-ups, expire them, and
/// run the spawn cadence.
fn step_power_ups(state: &mut GameState) {
    for power_up in &mut state.power_ups {
        power_up.ticks = power_up.ticks.saturating_sub(1);
        if !power_up.kind.sprung_by_ball() {
            drift_to_nearest_plane(&mut power_up.pos);
        }
    }
    state.power_ups.retain(|power_up| power_up.ticks > 0);
    state.spawn_ticks = state.spawn_ticks.saturating_sub(1);
    if state.spawn_ticks == 0 {
        if (state.power_ups.len() as u32) < state.config.max_power_ups {
            spawn_power_up(state);
        }
        state.spawn_ticks = rng_range(
            &mut state.spawn_rng,
            state.config.spawn_min_ticks,
            state.config.spawn_max_ticks,
        );
    }
}

/// Drift a paddle power-up horizontally toward the nearest paddle plane, so a
/// paddle can slide to it and catch it.
fn drift_to_nearest_plane(pos: &mut Vec2) {
    let target = if pos.x < COURT_WIDTH / 2.0 {
        PADDLE_INSET
    } else {
        COURT_WIDTH - PADDLE_INSET
    };
    let step = PADDLE_POWERUP_DRIFT_SPEED / f64::from(TICK_RATE);
    if pos.x < target {
        pos.x = (pos.x + step).min(target);
    } else if pos.x > target {
        pos.x = (pos.x - step).max(target);
    }
}

/// A paddle power-up that has drifted to a paddle's plane is either caught by
/// the paddle standing there — which ran just before this — or wasted. This
/// clears the wasted ones, so a drop never lingers on the boundary: reaching
/// the plane uncaught is a missed opportunity, and the court moves on.
fn waste_docked_power_ups(state: &mut GameState) {
    state.power_ups.retain(|power_up| {
        power_up.kind.sprung_by_ball()
            || (!near_plane(power_up.pos.x, PADDLE_INSET)
                && !near_plane(power_up.pos.x, COURT_WIDTH - PADDLE_INSET))
    });
}

/// Spend the usable buffs a paddle holds, on the press edge of the action
/// button (ADR 0020). The edge is remembered per paddle, so holding the key
/// spends one buff per press rather than emptying the inventory tick by tick.
/// A press with an empty inventory does nothing.
fn use_buffs(state: &mut GameState, left: Input, right: Input) {
    spend_buff(state, Side::Left, left);
    spend_buff(state, Side::Right, right);
}

/// One paddle's share of [`use_buffs`]: on the press edge, spend the oldest
/// buff in the inventory — whatever its kind — and play its effect (ADR 0023).
/// The bank is first-in, first-out: what you caught first is what you spend
/// first. The freeze hurls an icicle, the rapid quickens the spender's own
/// paddle, the shield rises, the nitro hastens every ball, and the fireball
/// hurls a fireball that will win the point.
fn spend_buff(state: &mut GameState, side: Side, input: Input) {
    let pressed = {
        let paddle = paddle_mut(state, side);
        let pressed = input.action && !paddle.action_held;
        paddle.action_held = input.action;
        pressed
    };
    if !pressed {
        return;
    }
    let Some(kind) = paddle_mut(state, side).buffs.first().copied() else {
        return;
    };
    paddle_mut(state, side).buffs.remove(0);
    match kind {
        BuffKind::Freeze => {
            let (x, dir) = launch_plane(side);
            let y = paddle_mut(state, side).y;
            state.icicles.push(Icicle {
                pos: Vec2 { x, y },
                vel: Vec2 {
                    x: dir * ICICLE_SPEED,
                    y: 0.0,
                },
            });
        }
        BuffKind::Rapid => {
            apply_effect_ticks(
                paddle_mut(state, side),
                PowerUpKind::PaddleFaster,
                RAPID_TICKS,
            );
        }
        BuffKind::Shield => {
            paddle_mut(state, side).shield_ticks = SHIELD_TICKS;
        }
        BuffKind::Nitro => {
            state.nitro_ticks = NITRO_TICKS;
        }
        BuffKind::Fireball => {
            let (x, dir) = launch_plane(side);
            let y = paddle_mut(state, side).y;
            state.fireballs.push(Fireball {
                pos: Vec2 { x, y },
                vel: Vec2 {
                    x: dir * FIREBALL_SPEED,
                    y: 0.0,
                },
            });
        }
    }
}

/// The paddle on one side of the court, so the spend and collection paths can
/// share one way of reaching it.
fn paddle_mut(state: &mut GameState, side: Side) -> &mut Paddle {
    match side {
        Side::Left => &mut state.left_paddle,
        Side::Right => &mut state.right_paddle,
    }
}

/// The x of the plane a paddle on `side` launches from, and the direction its
/// projectile flies: the left plane launches right, the right plane left.
fn launch_plane(side: Side) -> (f64, f64) {
    match side {
        Side::Left => (PADDLE_INSET, 1.0),
        Side::Right => (COURT_WIDTH - PADDLE_INSET, -1.0),
    }
}

/// Step the buff-pickup court: age and drift the live pickups, expire them,
/// and run the spawn cadence. Usable buffs are rarer than power-ups, so they
/// drift on their own, slower cadence (ADR 0020).
fn step_buff_pickups(state: &mut GameState) {
    for buff_pickup in &mut state.buff_pickups {
        buff_pickup.ticks = buff_pickup.ticks.saturating_sub(1);
        drift_to_nearest_plane(&mut buff_pickup.pos);
    }
    state
        .buff_pickups
        .retain(|buff_pickup| buff_pickup.ticks > 0);
    state.buff_spawn_ticks = state.buff_spawn_ticks.saturating_sub(1);
    if state.buff_spawn_ticks == 0 {
        if (state.buff_pickups.len() as u32) < MAX_BUFF_PICKUPS {
            spawn_buff_pickup(state);
        }
        state.buff_spawn_ticks = rng_range(
            &mut state.spawn_rng,
            BUFF_SPAWN_MIN_TICKS,
            BUFF_SPAWN_MAX_TICKS,
        );
    }
}

/// Place a new buff pickup on the court: a kind drawn uniformly from the shelf,
/// at a middle-band position at least [`MIN_SPAWN_DISTANCE`] from the power-ups
/// and buff pickups already on court and clear of the brick wall (ADR 0023).
fn spawn_buff_pickup(state: &mut GameState) {
    let kind = spawn_buff_kind(&mut state.spawn_rng);
    let avoid: Vec<Vec2> = state
        .power_ups
        .iter()
        .map(|power_up| power_up.pos)
        .chain(state.buff_pickups.iter().map(|buff_pickup| buff_pickup.pos))
        .collect();
    let pos = spawn_position(&avoid, &state.bricks, &mut state.spawn_rng);
    state.buff_pickups.push(BuffPickup {
        kind,
        pos,
        ticks: state.config.power_up_lifetime_ticks,
    });
}

/// Pick a buff kind uniformly from the shelf (ADR 0023). The shelf is small, so
/// a uniform draw keeps every buff reachable; what paces them is the court's
/// rarity — at most one pickup, on a slow spawn cadence — not the draw.
fn spawn_buff_kind(seed: &mut u64) -> BuffKind {
    const KINDS: [BuffKind; 5] = [
        BuffKind::Freeze,
        BuffKind::Rapid,
        BuffKind::Shield,
        BuffKind::Nitro,
        BuffKind::Fireball,
    ];
    KINDS[rng_range(seed, 0, 4) as usize]
}

/// Bank the buff pickups a paddle caught this tick: catching one stocks the
/// inventory rather than firing an effect. A catch beyond the inventory cap is
/// wasted — the court does not stockpile past it (ADR 0020).
fn collect_buff_pickups(state: &mut GameState) {
    let mut i = 0;
    while i < state.buff_pickups.len() {
        if let Some(side) = touched_by_paddle(
            state,
            state.buff_pickups[i].pos.x,
            state.buff_pickups[i].pos.y,
        ) {
            let kind = state.buff_pickups.remove(i).kind;
            let paddle = match side {
                Side::Left => &mut state.left_paddle,
                Side::Right => &mut state.right_paddle,
            };
            if (paddle.buffs.len() as u32) < MAX_BUFFS {
                paddle.buffs.push(kind);
            }
            continue;
        }
        i += 1;
    }
}

/// A buff pickup that has drifted to a paddle's plane is either caught by the
/// paddle standing there — which ran just before this — or wasted, exactly as
/// a power-up is.
fn waste_docked_buff_pickups(state: &mut GameState) {
    state.buff_pickups.retain(|buff_pickup| {
        !near_plane(buff_pickup.pos.x, PADDLE_INSET)
            && !near_plane(buff_pickup.pos.x, COURT_WIDTH - PADDLE_INSET)
    });
}

/// Step the icicles in flight: move each straight toward the far paddle, and
/// on a strike freeze that paddle where it stands. The icicle ignores walls,
/// bricks, and the ball — it flies its straight line to the target plane. The
/// freeze lands only if the far paddle is actually in the icicle's path: its
/// live extent must cover the icicle's height. A dodge beats the shot, and the
/// icicle spends itself on the empty plane (ADR 0033).
fn step_icicles(state: &mut GameState, dt: f64) {
    let mut i = 0;
    while i < state.icicles.len() {
        let icicle = &mut state.icicles[i];
        icicle.pos.x += icicle.vel.x * dt;
        icicle.pos.y += icicle.vel.y * dt;
        // Arrival is crossing the target's plane: an icicle flying right has
        // reached the right paddle, one flying left the left one.
        let bound_right = icicle.vel.x > 0.0;
        let arrived = if bound_right {
            icicle.pos.x >= COURT_WIDTH - PADDLE_INSET
        } else {
            icicle.pos.x <= PADDLE_INSET
        };
        if arrived {
            let struck = if bound_right {
                covers(icicle.pos.y, &state.right_paddle)
            } else {
                covers(icicle.pos.y, &state.left_paddle)
            };
            if struck {
                let target = if bound_right {
                    &mut state.right_paddle
                } else {
                    &mut state.left_paddle
                };
                target.frozen_ticks = FREEZE_TICKS;
            }
            state.icicles.remove(i);
            continue;
        }
        i += 1;
    }
}

/// Step the fireballs in flight: move each straight toward the far paddle, and
/// on a strike win the point for its spender — the far paddle's owner loses it
/// (ADR 0023, ADR 0033). Like the icicle it ignores walls, bricks, and the
/// ball, flying its straight line to the target plane; the point is the whole
/// payoff, but it lands only if the far paddle is actually in the fireball's
/// path — its live extent must cover the fireball's height. A dodge beats the
/// shot, and the fireball spends itself on the empty plane.
fn step_fireballs(state: &mut GameState, dt: f64) {
    let mut i = 0;
    while i < state.fireballs.len() {
        let (arrived, right_scored, struck) = {
            let fireball = &mut state.fireballs[i];
            fireball.pos.x += fireball.vel.x * dt;
            fireball.pos.y += fireball.vel.y * dt;
            let arrived = if fireball.vel.x > 0.0 {
                fireball.pos.x >= COURT_WIDTH - PADDLE_INSET
            } else {
                fireball.pos.x <= PADDLE_INSET
            };
            // A fireball flying left was spent by the right paddle and is bound
            // for the left one: the left side loses, the right side scores. One
            // flying right is the mirror.
            let right_scored = fireball.vel.x < 0.0;
            // The strike reads the target paddle's live extent: the fireball's
            // height must be covered by the paddle it is bound for (ADR 0033).
            let struck = if right_scored {
                covers(fireball.pos.y, &state.left_paddle)
            } else {
                covers(fireball.pos.y, &state.right_paddle)
            };
            (arrived, right_scored, struck)
        };
        if arrived {
            if struck {
                // The point is awarded and the court clears beneath the landing,
                // so stepping stops here: whatever else was in flight is gone.
                award(state, right_scored);
                return;
            }
            // A dodge beats the shot: the fireball spends itself on the empty
            // plane and the rally goes on.
            state.fireballs.remove(i);
            continue;
        }
        i += 1;
    }
}

/// Place a new power-up on the court: a random kind at a random middle-band
/// position, at least [`MIN_SPAWN_DISTANCE`] from the others and clear of the
/// brick wall.
fn spawn_power_up(state: &mut GameState) {
    let kind = spawn_kind(&mut state.spawn_rng);
    let avoid: Vec<Vec2> = state
        .power_ups
        .iter()
        .map(|power_up| power_up.pos)
        .collect();
    let pos = spawn_position(&avoid, &state.bricks, &mut state.spawn_rng);
    state.power_ups.push(PowerUp {
        kind,
        pos,
        ticks: state.config.power_up_lifetime_ticks,
    });
}

/// Pick a kind uniformly from the eleven.
fn spawn_kind(seed: &mut u64) -> PowerUpKind {
    const KINDS: [PowerUpKind; 11] = [
        PowerUpKind::BallFaster,
        PowerUpKind::PaddleLonger,
        PowerUpKind::PaddleShorter,
        PowerUpKind::PaddleFaster,
        PowerUpKind::PaddleSlower,
        PowerUpKind::ExtraBall,
        PowerUpKind::Wall,
        PowerUpKind::ToxicBall,
        PowerUpKind::MagnetAttract,
        PowerUpKind::MagnetRepel,
        PowerUpKind::ControlsReversed,
    ];
    KINDS[rng_range(seed, 0, 10) as usize]
}

/// Pick a spawn position in the middle band, retrying to keep it at least
/// [`MIN_SPAWN_DISTANCE`] from the pickups already on court and clear of the
/// standing bricks, so no drop ever hides inside a brick. `avoid` carries the
/// positions to keep clear — power-ups for a power-up, and both kinds of
/// pickup for a buff (ADR 0020).
fn spawn_position(avoid: &[Vec2], bricks: &[Brick], seed: &mut u64) -> Vec2 {
    let mut candidate = Vec2 {
        x: SPAWN_X_MIN,
        y: SPAWN_Y_MIN,
    };
    for _ in 0..SPAWN_ATTEMPTS {
        candidate = Vec2 {
            x: rng_float(seed, SPAWN_X_MIN, SPAWN_X_MAX),
            y: rng_float(seed, SPAWN_Y_MIN, SPAWN_Y_MAX),
        };
        let far_enough = avoid.iter().all(|other| {
            (other.x - candidate.x).hypot(other.y - candidate.y) >= MIN_SPAWN_DISTANCE
        });
        let clear_of_bricks = bricks.iter().all(|brick| {
            (candidate.x - brick.pos.x).abs() >= brick.width / 2.0 + POWERUP_RADIUS
                || (candidate.y - brick.pos.y).abs() >= brick.height / 2.0 + POWERUP_RADIUS
        });
        if far_enough && clear_of_bricks {
            break;
        }
    }
    candidate
}

/// Spring the ball power-ups a ball struck this tick.
fn collect_ball_power_ups(state: &mut GameState) {
    let mut i = 0;
    while i < state.power_ups.len() {
        let power_up = state.power_ups[i];
        if power_up.kind.sprung_by_ball() {
            let struck = state.balls.iter().any(|ball| {
                (ball.pos.x - power_up.pos.x).hypot(ball.pos.y - power_up.pos.y)
                    <= BALL_RADIUS + POWERUP_RADIUS
            });
            if struck {
                state.power_ups.remove(i);
                apply_ball_power_up(state, power_up.kind);
                continue;
            }
        }
        i += 1;
    }
}

/// Apply the global effect of a ball power-up.
fn apply_ball_power_up(state: &mut GameState, kind: PowerUpKind) {
    match kind {
        PowerUpKind::BallFaster => speed_up_all_balls(state),
        PowerUpKind::ExtraBall => spawn_served_ball(state, 0),
        PowerUpKind::ToxicBall => spawn_served_ball(state, state.config.toxic_lifetime_ticks),
        _ => {}
    }
}

/// Multiply every ball's speed by [`BALL_FASTER_FACTOR`], clamped to the
/// ceiling — one rule, the whole rally accelerates.
fn speed_up_all_balls(state: &mut GameState) {
    for ball in &mut state.balls {
        let speed = ball.vel.x.hypot(ball.vel.y);
        if speed > 0.0 {
            let boosted = (speed * BALL_FASTER_FACTOR).min(state.config.max_ball_speed);
            let scale = boosted / speed;
            ball.vel.x *= scale;
            ball.vel.y *= scale;
        }
    }
}

/// Add a ball at centre, served toward a seeded-random side. A toxic count
/// gives it a cursed life.
fn spawn_served_ball(state: &mut GameState, toxic_ticks: u32) {
    let serve_right = rng_side(&mut state.spawn_rng);
    let dir = if serve_right { 1.0 } else { -1.0 };
    state.balls.push(Ball {
        pos: centre(),
        vel: Vec2 {
            x: dir * state.config.ball_speed,
            y: 0.0,
        },
        toxic_ticks,
        spin: 0.0,
    });
}

/// Spring the paddle power-ups a paddle touched this tick. A paddle whose shield
/// is raised turns the power-up aside instead: it bounces off the shield and is
/// gone, and no effect lands (ADR 0023).
fn collect_paddle_power_ups(state: &mut GameState) {
    let mut i = 0;
    while i < state.power_ups.len() {
        let power_up = state.power_ups[i];
        if !power_up.kind.sprung_by_ball()
            && let Some(side) = touched_by_paddle(state, power_up.pos.x, power_up.pos.y)
        {
            state.power_ups.remove(i);
            let shielded = match side {
                Side::Left => state.left_paddle.shield_ticks > 0,
                Side::Right => state.right_paddle.shield_ticks > 0,
            };
            if !shielded {
                match power_up.kind {
                    // A magnet is no paddle effect: it is deployed as a
                    // floating object at the court's centre, bending every
                    // ball within its reach until it fades (ADR 0025).
                    PowerUpKind::MagnetAttract | PowerUpKind::MagnetRepel => {
                        let attracting = power_up.kind == PowerUpKind::MagnetAttract;
                        let ticks = state.config.effect_ticks;
                        state.magnets.push(Magnet {
                            pos: Vec2 {
                                x: COURT_WIDTH / 2.0,
                                y: COURT_HEIGHT / 2.0,
                            },
                            attracting,
                            ticks,
                        });
                    }
                    _ => match side {
                        Side::Left => {
                            apply_effect(&mut state.left_paddle, power_up.kind, &state.config)
                        }
                        Side::Right => {
                            apply_effect(&mut state.right_paddle, power_up.kind, &state.config)
                        }
                    },
                }
            }
            continue;
        }
        i += 1;
    }
}

/// Which paddle (if any) has reached a docked pickup at `(x, y)`: the one whose
/// plane the pickup has drifted to, with its live extent covering the pickup's
/// y. Shared by power-up and buff-pickup collection (ADR 0020).
fn touched_by_paddle(state: &GameState, x: f64, y: f64) -> Option<Side> {
    if near_plane(x, PADDLE_INSET) && paddle_covers(&state.left_paddle, y) {
        Some(Side::Left)
    } else if near_plane(x, COURT_WIDTH - PADDLE_INSET) && paddle_covers(&state.right_paddle, y) {
        Some(Side::Right)
    } else {
        None
    }
}

/// Is `x` at `plane`, close enough to count as docked?
fn near_plane(x: f64, plane: f64) -> bool {
    (x - plane).abs() < CATCH_EPSILON
}

/// Does the paddle's live extent — widened by the power-up's radius — cover
/// `y`?
fn paddle_covers(paddle: &Paddle, y: f64) -> bool {
    let half = paddle.height / 2.0 + POWERUP_RADIUS;
    y >= paddle.y - half && y <= paddle.y + half
}

/// A paddle side, for naming who touched a power-up.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Side {
    Left,
    Right,
}

/// Refresh an existing effect of this kind, or add a new one, and make the
/// paddle's live height reflect it at once — the paddle is never a tick stale
/// about its own size. The duration is the config's standard effect window.
fn apply_effect(paddle: &mut Paddle, kind: PowerUpKind, config: &MatchConfig) {
    apply_effect_ticks(paddle, kind, config.effect_ticks);
}

/// [`apply_effect`] with an explicit duration: the rapid buff's burst is
/// shorter than the standard window (ADR 0023), so the spend names its own.
fn apply_effect_ticks(paddle: &mut Paddle, kind: PowerUpKind, ticks: u32) {
    match paddle.effects.iter_mut().find(|effect| effect.kind == kind) {
        Some(effect) => effect.ticks = ticks,
        None => paddle.effects.push(ActiveEffect { kind, ticks }),
    }
    paddle.height = live_height(paddle);
}

/// Curse a paddle: slower and smaller, for the effect duration.
fn curse(paddle: &mut Paddle, config: &MatchConfig) {
    apply_effect(paddle, PowerUpKind::PaddleSlower, config);
    apply_effect(paddle, PowerUpKind::PaddleShorter, config);
}

/// Age the paddle's effects, drop the expired ones, and refresh the live
/// height from whatever is still running. A freeze ages here too, so the
/// paddle is held still for exactly its duration (ADR 0020), and so does the
/// shield (ADR 0023).
fn step_effects(paddle: &mut Paddle) {
    for effect in &mut paddle.effects {
        effect.ticks = effect.ticks.saturating_sub(1);
    }
    paddle.effects.retain(|effect| effect.ticks > 0);
    paddle.height = live_height(paddle);
    paddle.frozen_ticks = paddle.frozen_ticks.saturating_sub(1);
    paddle.shield_ticks = paddle.shield_ticks.saturating_sub(1);
}

/// The paddle's live height: the base height times the running size effects'
/// factors, clamped so no paddle becomes absurd.
fn live_height(paddle: &Paddle) -> f64 {
    let mut factor = 1.0;
    for effect in &paddle.effects {
        if let Some(kind_factor) = effect.kind.size_factor() {
            factor *= kind_factor;
        }
    }
    (PADDLE_HEIGHT * factor).clamp(
        PADDLE_HEIGHT * SIZE_FACTOR_MIN,
        PADDLE_HEIGHT * SIZE_FACTOR_MAX,
    )
}

/// The paddle's live speed: the base speed times the running speed effects'
/// factors, clamped.
fn live_speed(paddle: &Paddle) -> f64 {
    let mut factor = 1.0;
    for effect in &paddle.effects {
        if let Some(kind_factor) = effect.kind.speed_factor() {
            factor *= kind_factor;
        }
    }
    (PADDLE_SPEED * factor).clamp(
        PADDLE_SPEED * SPEED_FACTOR_MIN,
        PADDLE_SPEED * SPEED_FACTOR_MAX,
    )
}

/// Age the toxic balls, drop the expired ones, and respawn a fresh ball if a
/// toxic ball was the last one alive — so toxic-ball play can never dead-end
/// into zero balls.
fn step_toxic(state: &mut GameState) {
    let mut respawn = false;
    let mut i = 0;
    while i < state.balls.len() {
        if state.balls[i].toxic_ticks > 0 {
            state.balls[i].toxic_ticks -= 1;
            if state.balls[i].toxic_ticks == 0 {
                state.balls.remove(i);
                if state.balls.is_empty() {
                    respawn = true;
                }
                continue;
            }
        }
        i += 1;
    }
    if respawn {
        spawn_served_ball(state, 0);
    }
}

/// Advance the xorshift64\* generator; the same seed replays the same stream.
fn rng_step(seed: &mut u64) -> u64 {
    let mut x = *seed;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *seed = x;
    x
}

/// A uniform value in `[0, 1)` from the generator's high 53 bits.
fn rng_unit(seed: &mut u64) -> f64 {
    (rng_step(seed) >> 11) as f64 / (u64::MAX >> 11) as f64
}

/// A uniform integer in `[lo, hi]`, inclusive. The bounds are normalised
/// first, so a reversed range cannot underflow the span: the generator is
/// total whatever the state carries.
fn rng_range(seed: &mut u64, lo: u32, hi: u32) -> u32 {
    let (lo, hi) = (lo.min(hi), lo.max(hi));
    let span = u64::from(hi) - u64::from(lo) + 1;
    lo + (rng_step(seed) % span) as u32
}

/// A uniform float in `[lo, hi)`.
fn rng_float(seed: &mut u64, lo: f64, hi: f64) -> f64 {
    lo + rng_unit(seed) * (hi - lo)
}

/// A seeded-random side: `true` serves right.
fn rng_side(seed: &mut u64) -> bool {
    rng_step(seed) & 1 == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn playing() -> GameState {
        let mut state = GameState::new();
        state.status = MatchStatus::Playing;
        state
    }

    #[test]
    fn tick_is_a_noop_until_playing() {
        let mut state = GameState::new();
        let before = state.clone();
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state, before);
    }

    #[test]
    fn paddle_moves_up_and_clamps_at_the_top() {
        let mut state = playing();
        for _ in 0..TICK_RATE {
            tick(
                &mut state,
                Input {
                    up: true,
                    down: false,
                    action: false,
                },
                Input::neutral(),
            );
        }
        let top = COURT_HEIGHT - PADDLE_HEIGHT / 2.0;
        assert!((state.left_paddle.y - top).abs() < 1e-9);
    }

    #[test]
    fn a_reversed_paddle_moves_against_its_input() {
        // The debuff inverts the controls (ADR 0028): with the effect running,
        // up pulls the paddle down and down pulls it up.
        let mut state = playing();
        apply_effect_ticks(
            &mut state.left_paddle,
            PowerUpKind::ControlsReversed,
            EFFECT_TICKS,
        );
        let before = state.left_paddle.y;
        tick(
            &mut state,
            Input {
                up: true,
                down: false,
                action: false,
            },
            Input::neutral(),
        );
        assert!(
            state.left_paddle.y < before,
            "reversed, up pulls the paddle down"
        );
    }

    #[test]
    fn the_reversal_wears_off_with_the_effect() {
        // The debuff lasts exactly its duration: once the window runs out the
        // controls return to normal, no longer inverted.
        let mut state = playing();
        apply_effect_ticks(&mut state.left_paddle, PowerUpKind::ControlsReversed, 2);
        tick(&mut state, Input::neutral(), Input::neutral()); // ages to 1, still reversed
        let before = state.left_paddle.y;
        tick(
            &mut state,
            Input {
                up: true,
                down: false,
                action: false,
            },
            Input::neutral(),
        ); // the window runs out this tick
        assert!(
            state.left_paddle.y > before,
            "the reversal has worn off, so up moves up again"
        );
    }

    #[test]
    fn ball_bounces_off_the_top_wall() {
        let mut state = playing();
        state.balls[0].pos = Vec2 {
            x: COURT_WIDTH / 2.0,
            y: COURT_HEIGHT - BALL_RADIUS - 0.01,
        };
        state.balls[0].vel = Vec2 {
            x: 0.0,
            y: BALL_SPEED,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(state.balls[0].vel.y < 0.0);
    }

    #[test]
    fn off_centre_hit_rebounds_at_an_angle_and_accelerates() {
        let mut state = playing();
        state.left_paddle.y = COURT_HEIGHT / 2.0;
        state.balls[0].pos = Vec2 {
            x: PADDLE_INSET + BALL_RADIUS + 0.01,
            y: COURT_HEIGHT / 2.0 + 1.0,
        };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(state.balls[0].vel.x > 0.0, "ball must rebound to the right");
        assert!(state.balls[0].vel.y > 0.0, "off-centre hit deflects upward");
        let speed = state.balls[0].vel.x.hypot(state.balls[0].vel.y);
        assert!(speed > BALL_SPEED, "rally accelerates");
    }

    #[test]
    fn ball_past_the_left_edge_scores_for_right() {
        let mut state = playing();
        state.balls[0].pos = Vec2 { x: -0.1, y: 1.0 };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.score.right, 1);
        assert_eq!(state.status, MatchStatus::Playing);
        assert_eq!(
            state.balls[0].pos.x,
            COURT_WIDTH / 2.0,
            "ball resets to centre"
        );
        assert_eq!(
            state.serve_ticks, SERVE_DELAY_TICKS,
            "a serve is scheduled after the point"
        );
    }

    #[test]
    fn a_point_holds_the_ball_then_serves_toward_the_conceder() {
        let mut state = playing();
        // Right scores: the ball has passed the left edge.
        state.balls[0].pos = Vec2 { x: -0.1, y: 1.0 };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(
            state.serve_ticks, SERVE_DELAY_TICKS,
            "the serve is scheduled"
        );
        assert!(!state.serve_right, "the serve goes to the conceder");

        // The ball waits at the centre while the countdown runs.
        for _ in 0..SERVE_DELAY_TICKS - 1 {
            tick(&mut state, Input::neutral(), Input::neutral());
            assert_eq!(
                state.balls[0].vel,
                Vec2 { x: 0.0, y: 0.0 },
                "the ball is held"
            );
            assert_eq!(state.balls[0].pos.x, COURT_WIDTH / 2.0, "the ball waits");
        }
        // The final tick of the countdown serves.
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.serve_ticks, 0);
        assert_eq!(
            state.balls[0].vel.x, -BALL_SPEED,
            "served toward the conceder"
        );
        assert_eq!(state.balls[0].vel.y, 0.0);
    }

    #[test]
    fn paddles_keep_moving_during_the_serve_delay() {
        let mut state = playing();
        state.balls[0].pos = Vec2 { x: -0.1, y: 1.0 };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral()); // the point
        let before = state.left_paddle.y;
        tick(
            &mut state,
            Input {
                up: true,
                down: false,
                action: false,
            },
            Input::neutral(),
        );
        assert!(
            state.left_paddle.y > before,
            "paddles move during the delay"
        );
        assert_eq!(state.balls[0].vel.y, 0.0, "the ball is still held");
    }

    #[test]
    fn the_match_starts_without_a_delay() {
        let mut state = GameState::new();
        state.start(true);
        assert_eq!(state.serve_ticks, 0, "play begins immediately");
        assert!(state.balls[0].vel.x > 0.0);
    }

    #[test]
    fn match_finishes_at_the_winning_score() {
        let mut state = playing();
        state.score.right = WINNING_SCORE - 1;
        state.balls[0].pos = Vec2 { x: -0.1, y: 1.0 };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.score.right, WINNING_SCORE);
        assert_eq!(state.status, MatchStatus::Finished);
        assert_eq!(
            state.serve_ticks, 0,
            "the match ends without a pending serve"
        );
    }

    #[test]
    fn game_state_roundtrips_through_json() {
        let state = GameState::new();
        let json = serde_json::to_string(&state).expect("serialize");
        let back: GameState = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(state, back);
    }

    // --- Milestone 6: power-ups (ADR 0013) ---

    #[test]
    fn a_power_up_spawns_on_the_cadence() {
        let mut state = playing();
        state.spawn_ticks = 1;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.power_ups.len(), 1, "the cadence spawns one");
        let power_up = state.power_ups[0];
        assert!(
            (SPAWN_X_MIN..=SPAWN_X_MAX).contains(&power_up.pos.x),
            "the spawn sits in the middle band"
        );
        assert!(
            (SPAWN_Y_MIN..=SPAWN_Y_MAX).contains(&power_up.pos.y),
            "the spawn sits in the middle band"
        );
        assert_eq!(
            power_up.ticks, POWERUP_LIFETIME_TICKS,
            "it starts full-lived"
        );
    }

    #[test]
    fn at_most_two_power_ups_share_the_court() {
        let mut state = playing();
        state.spawn_ticks = 1;
        for _ in 0..4 * TICK_RATE {
            tick(&mut state, Input::neutral(), Input::neutral());
        }
        assert!(
            (state.power_ups.len() as u32) <= MAX_POWER_UPS,
            "the court never holds more than the cap"
        );
    }

    #[test]
    fn a_paddle_power_up_drifts_toward_a_plane() {
        let mut state = playing();
        // Right of centre: the nearest plane is the right one, so it drifts
        // right, toward the right paddle.
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::PaddleLonger,
            pos: Vec2 {
                x: COURT_WIDTH / 2.0 + 4.0,
                y: COURT_HEIGHT / 2.0,
            },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        let before = state.power_ups[0].pos.x;
        tick(&mut state, Input::neutral(), Input::neutral());
        let after = state.power_ups[0].pos.x;
        let step = PADDLE_POWERUP_DRIFT_SPEED / f64::from(TICK_RATE);
        assert!(after > before, "right of centre, it drifts right");
        assert!(
            (after - before - step).abs() < 1e-9,
            "it drifts at the drift speed"
        );

        // Left of centre: the nearest plane is the left one, so it drifts left.
        state.power_ups[0].pos.x = COURT_WIDTH / 2.0 - 4.0;
        let before = state.power_ups[0].pos.x;
        tick(&mut state, Input::neutral(), Input::neutral());
        let after = state.power_ups[0].pos.x;
        assert!(after < before, "left of centre, it drifts left");
    }

    #[test]
    fn an_uncaught_drop_is_wasted_when_it_reaches_the_boundary() {
        let mut state = playing();
        // Right of centre, three units short of the right plane: one second of
        // drift at the drift speed, then it docks.
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::PaddleLonger,
            pos: Vec2 {
                x: COURT_WIDTH - PADDLE_INSET - 3.0,
                y: COURT_HEIGHT / 2.0,
            },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        // The right paddle sits far from the drop's height, so it cannot catch
        // it: the drop reaches the boundary as a wasted opportunity.
        state.right_paddle.y = 2.0;
        for _ in 0..TICK_RATE + 2 {
            tick(&mut state, Input::neutral(), Input::neutral());
        }
        assert!(
            state.power_ups.is_empty(),
            "the uncaught drop is wasted at the boundary"
        );
        assert!(
            state.right_paddle.effects.is_empty(),
            "no effect landed on a paddle that never touched it"
        );
    }

    #[test]
    fn a_paddle_catches_the_drop_as_it_reaches_the_boundary() {
        let mut state = playing();
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::PaddleLonger,
            pos: Vec2 {
                x: COURT_WIDTH - PADDLE_INSET - 3.0,
                y: COURT_HEIGHT / 2.0,
            },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        // The right paddle waits at the drop's height: when the drop docks, it
        // is caught rather than wasted.
        state.right_paddle.y = COURT_HEIGHT / 2.0;
        for _ in 0..TICK_RATE + 2 {
            tick(&mut state, Input::neutral(), Input::neutral());
        }
        assert!(
            state.power_ups.is_empty(),
            "the drop was caught, not wasted"
        );
        assert_eq!(state.right_paddle.effects.len(), 1, "the effect landed");
        assert_eq!(
            state.right_paddle.effects[0].kind,
            PowerUpKind::PaddleLonger,
            "the caught drop's effect is the one it carried"
        );
    }

    #[test]
    fn a_ball_springs_a_ball_power_up() {
        let mut state = playing();
        let kind = PowerUpKind::ExtraBall;
        state.power_ups.push(PowerUp {
            kind,
            pos: Vec2 {
                x: COURT_WIDTH / 2.0,
                y: COURT_HEIGHT / 2.0,
            },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        state.balls[0].pos = Vec2 {
            x: COURT_WIDTH / 2.0,
            y: COURT_HEIGHT / 2.0,
        };
        state.balls[0].vel = Vec2 { x: 0.0, y: 0.0 };
        let balls_before = state.balls.len();
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.power_ups.len(), 0, "the power-up was consumed");
        assert_eq!(
            state.balls.len(),
            balls_before + 1,
            "extra ball joined the court"
        );
    }

    #[test]
    fn a_paddle_touches_a_paddle_power_up() {
        let mut state = playing();
        let paddle_y = COURT_HEIGHT / 2.0;
        state.left_paddle.y = paddle_y;
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::PaddleLonger,
            pos: Vec2 {
                x: PADDLE_INSET,
                y: paddle_y,
            },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.power_ups.len(), 0, "the power-up was consumed");
        assert_eq!(state.left_paddle.effects.len(), 1, "the effect landed");
        assert_eq!(state.left_paddle.effects[0].kind, PowerUpKind::PaddleLonger);
        assert!(state.left_paddle.height > PADDLE_HEIGHT, "the paddle grew");
    }

    #[test]
    fn a_toxic_ball_curses_its_striker() {
        let mut state = playing();
        state.left_paddle.y = COURT_HEIGHT / 2.0;
        state.balls[0].pos = Vec2 {
            x: PADDLE_INSET + BALL_RADIUS + 0.01,
            y: COURT_HEIGHT / 2.0,
        };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        state.balls[0].toxic_ticks = TOXIC_LIFETIME_TICKS;
        tick(&mut state, Input::neutral(), Input::neutral());
        let kinds: Vec<PowerUpKind> = state.left_paddle.effects.iter().map(|e| e.kind).collect();
        assert!(kinds.contains(&PowerUpKind::PaddleSlower), "cursed slower");
        assert!(
            kinds.contains(&PowerUpKind::PaddleShorter),
            "cursed smaller"
        );
    }

    // --- ball-ball collisions (ADR 0016) ---

    fn ball_at(x: f64, y: f64, vx: f64, vy: f64) -> Ball {
        Ball {
            pos: Vec2 { x, y },
            vel: Vec2 { x: vx, y: vy },
            toxic_ticks: 0,
            spin: 0.0,
        }
    }

    fn near(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-9
    }

    #[test]
    fn a_head_on_clash_swaps_the_velocities() {
        // Two equal masses meeting head-on: an elastic clash trades their
        // normal velocities, which here is the whole velocity.
        let mut a = ball_at(10.0, 9.0, 16.0, 0.0);
        let mut b = ball_at(10.5, 9.0, -16.0, 0.0);
        collide_pair(&mut a, &mut b);
        assert!(near(a.vel.x, -16.0) && near(a.vel.y, 0.0), "a rebounded");
        assert!(near(b.vel.x, 16.0) && near(b.vel.y, 0.0), "b rebounded");
        // The overlap is separated: exactly one diameter apart, along x.
        assert!(near(
            (b.pos.x - a.pos.x).hypot(b.pos.y - a.pos.y),
            2.0 * BALL_RADIUS
        ));
    }

    #[test]
    fn a_clash_keeps_each_balls_speed() {
        // The rally's acceleration belongs to paddle hits, not to clashes:
        // an elastic collision preserves each ball's speed.
        let mut a = ball_at(10.0, 9.0, 16.0, 0.0);
        let mut b = ball_at(10.5, 9.0, -16.0, 0.0);
        let before = a.vel.x.hypot(a.vel.y) + b.vel.x.hypot(b.vel.y);
        collide_pair(&mut a, &mut b);
        let after = a.vel.x.hypot(a.vel.y) + b.vel.x.hypot(b.vel.y);
        assert!(
            near(before, after),
            "the clash kept the court's total speed"
        );
    }

    #[test]
    fn a_glancing_clash_trades_only_the_normal_component() {
        // Balls on a diagonal: the tangential components survive, the normal
        // ones are exchanged, and the pair ends up separating.
        let mut a = ball_at(10.0, 9.0, 16.0, 0.0);
        let mut b = ball_at(10.5, 9.5, -16.0, 0.0);
        let dx = b.pos.x - a.pos.x;
        let dy = b.pos.y - a.pos.y;
        let dist = dx.hypot(dy);
        let nx = dx / dist;
        let ny = dy / dist;
        let approach = (a.vel.x - b.vel.x) * nx + (a.vel.y - b.vel.y) * ny;
        collide_pair(&mut a, &mut b);
        let after = (a.vel.x - b.vel.x) * nx + (a.vel.y - b.vel.y) * ny;
        assert!(near(after, -approach), "the normal velocity reversed");
        assert!(after < 0.0, "the pair separates after the clash");
    }

    #[test]
    fn separating_balls_keep_their_velocities() {
        // Overlapping but already moving apart: the positions separate, the
        // velocities are untouched — a clash never re-reflects a pair.
        let mut a = ball_at(10.0, 9.0, -16.0, 0.0);
        let mut b = ball_at(10.5, 9.0, 16.0, 0.0);
        collide_pair(&mut a, &mut b);
        assert!(near(a.vel.x, -16.0), "a keeps its velocity");
        assert!(near(b.vel.x, 16.0), "b keeps its velocity");
        assert!(
            (b.pos.x - a.pos.x) >= 2.0 * BALL_RADIUS - 1e-9,
            "the overlap was separated"
        );
    }

    #[test]
    fn distant_balls_are_untouched() {
        let mut a = ball_at(10.0, 9.0, 16.0, 0.0);
        let mut b = ball_at(11.0, 9.0, -16.0, 0.0);
        let before = (a, b);
        collide_pair(&mut a, &mut b);
        assert_eq!((a, b), before, "a pair out of reach is nobody's business");
    }

    #[test]
    fn coincident_balls_resolve_deterministically() {
        // A spawn can land a fresh ball exactly on another: the resolution
        // must not divide by zero or produce NaN.
        let mut a = ball_at(10.0, 9.0, 4.0, 0.0);
        let mut b = ball_at(10.0, 9.0, -4.0, 0.0);
        collide_pair(&mut a, &mut b);
        assert!(
            a.pos.x.is_finite() && a.pos.y.is_finite(),
            "a stayed finite"
        );
        assert!(
            b.pos.x.is_finite() && b.pos.y.is_finite(),
            "b stayed finite"
        );
        assert!(
            (b.pos.x - a.pos.x).hypot(b.pos.y - a.pos.y) >= 2.0 * BALL_RADIUS - 1e-9,
            "the coincidence was separated"
        );
    }

    #[test]
    fn two_balls_on_the_court_clash_rather_than_pass() {
        // Through the whole tick: two balls converging mid-court end the tick
        // apart, not merged. Each integrates 16/60 per tick, so a pair 1.2
        // apart meets inside one tick.
        let mut state = playing();
        state.balls = vec![
            ball_at(15.0, 9.0, 16.0, 0.0),
            ball_at(16.2, 9.0, -16.0, 0.0),
        ];
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.balls.len(), 2, "both balls survived the clash");
        let (a, b) = (state.balls[0], state.balls[1]);
        let gap = (b.pos.x - a.pos.x).hypot(b.pos.y - a.pos.y);
        assert!(gap >= 2.0 * BALL_RADIUS - 1e-9, "they ended the tick apart");
        assert!(a.vel.x < 0.0 && b.vel.x > 0.0, "each was sent its own way");
    }

    #[test]
    fn a_toxic_clash_does_not_carry_the_curse() {
        // The curse belongs to the paddle that strikes a toxic ball; a clash
        // between balls is purely physical.
        let mut state = playing();
        let mut cursed = ball_at(15.0, 9.0, 16.0, 0.0);
        cursed.toxic_ticks = TOXIC_LIFETIME_TICKS;
        state.balls = vec![cursed, ball_at(16.2, 9.0, -16.0, 0.0)];
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(
            state.balls[1].toxic_ticks, 0,
            "the ordinary ball stayed ordinary"
        );
        assert!(
            state.balls[0].toxic_ticks > 0,
            "the cursed ball stayed cursed"
        );
    }

    #[test]
    fn an_exited_ball_does_not_clash_with_a_live_one() {
        // A ball past the goal line is already gone: it must not deflect the
        // ball it overlaps as the score resolves it. The pair sits low, where
        // no paddle reaches, so only the clash rules apply.
        let mut state = playing();
        state.balls = vec![
            ball_at(-0.05, 1.0, -16.0, 0.0),
            ball_at(0.15, 1.0, 16.0, 0.0),
        ];
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.balls.len(), 1, "the ghost was resolved away");
        assert!(
            state.balls[0].vel.x > 0.0,
            "the live ball kept its course, undeflected"
        );
        assert!(
            state.score.left == 0 && state.score.right == 0,
            "no point: a ball remains"
        );
    }

    // --- magnets (ADR 0017, ADR 0025) ---

    #[test]
    fn a_magnet_pulls_the_ball_toward_itself() {
        let mut state = playing();
        // A floating magnet at the court's centre, pulling.
        state.magnets.push(Magnet {
            pos: Vec2 { x: 16.0, y: 9.0 },
            attracting: true,
            ticks: 100,
        });
        // The ball sits right of the magnet, level with it, escaping.
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        tick(&mut state, Input::neutral(), Input::neutral());
        // The pull bent the ball back toward the magnet: it slowed its escape.
        assert!(
            state.balls[0].vel.x < 16.0,
            "the magnet pulled the ball back"
        );
    }

    #[test]
    fn a_magnet_pushes_the_ball_away_from_itself() {
        let mut state = playing();
        state.magnets.push(Magnet {
            pos: Vec2 { x: 16.0, y: 9.0 },
            attracting: false,
            ticks: 100,
        });
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        tick(&mut state, Input::neutral(), Input::neutral());
        // The push sent the ball further from the magnet.
        assert!(
            state.balls[0].vel.x > 16.0,
            "the magnet pushed the ball away"
        );
    }

    #[test]
    fn two_magnets_of_opposite_poles_cancel() {
        let mut state = playing();
        let centre = Vec2 { x: 16.0, y: 9.0 };
        state.magnets.push(Magnet {
            pos: centre,
            attracting: true,
            ticks: 100,
        });
        state.magnets.push(Magnet {
            pos: centre,
            attracting: false,
            ticks: 100,
        });
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        tick(&mut state, Input::neutral(), Input::neutral());
        // Equal and opposite: the ball flies straight, the fields cancelling.
        assert!(near(state.balls[0].vel.x, 16.0), "the fields cancelled");
        assert!(near(state.balls[0].vel.y, 0.0), "no sideways drift");
    }

    #[test]
    fn two_magnets_at_distinct_positions_sum_their_fields() {
        let mut state = playing();
        // Two attractors at distinct positions: one level with the ball, one
        // above it. Both are within reach; the ball feels their vector sum.
        state.magnets.push(Magnet {
            pos: Vec2 { x: 16.0, y: 9.0 },
            attracting: true,
            ticks: 100,
        });
        state.magnets.push(Magnet {
            pos: Vec2 { x: 16.0, y: 12.0 },
            attracting: true,
            ticks: 100,
        });
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        tick(&mut state, Input::neutral(), Input::neutral());
        // The level magnet pulls the ball back along x; the upper one adds a
        // sideways pull. Neither field alone bends the ball in both directions.
        assert!(state.balls[0].vel.x < 16.0, "pulled back along x");
        assert!(state.balls[0].vel.y > 0.0, "pulled up by the upper magnet");
    }

    #[test]
    fn a_ball_out_of_reach_feels_no_magnet() {
        let mut state = playing();
        state.magnets.push(Magnet {
            pos: Vec2 { x: 16.0, y: 9.0 },
            attracting: true,
            ticks: 100,
        });
        // The ball sits well beyond the magnet's reach.
        state.balls[0].pos = Vec2 { x: 28.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(near(state.balls[0].vel.x, 16.0), "out of reach, no pull");
    }

    #[test]
    fn the_magnet_never_outruns_the_speed_ceiling() {
        let mut state = playing();
        state.magnets.push(Magnet {
            pos: Vec2 { x: 16.0, y: 9.0 },
            attracting: false,
            ticks: 100,
        });
        // A ball at the ceiling, pushed by the field: the cap holds.
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 39.9, y: 0.0 };
        tick(&mut state, Input::neutral(), Input::neutral());
        let speed = state.balls[0].vel.x.hypot(state.balls[0].vel.y);
        assert!(
            speed <= state.config.max_ball_speed + 1e-9,
            "the ceiling holds"
        );
    }

    #[test]
    fn a_caught_magnet_deploys_a_floating_magnet() {
        let mut state = playing();
        let paddle_y = COURT_HEIGHT / 2.0;
        state.left_paddle.y = paddle_y;
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::MagnetAttract,
            pos: Vec2 {
                x: PADDLE_INSET,
                y: paddle_y,
            },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.power_ups.len(), 0, "the magnet was consumed");
        assert_eq!(state.magnets.len(), 1, "a floating magnet was deployed");
        let magnet = state.magnets[0];
        assert!(magnet.attracting, "the pole follows the power-up");
        assert!(
            near(magnet.pos.x, COURT_WIDTH / 2.0) && near(magnet.pos.y, COURT_HEIGHT / 2.0),
            "the magnet floats at the court's centre"
        );
        assert!(
            !state
                .left_paddle
                .effects
                .iter()
                .any(|effect| effect.kind == PowerUpKind::MagnetAttract),
            "the magnet is no paddle effect"
        );
    }

    #[test]
    fn a_magnet_fades_after_its_window() {
        let mut state = playing();
        state.magnets.push(Magnet {
            pos: Vec2 { x: 16.0, y: 9.0 },
            attracting: true,
            ticks: 1,
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        // The window ran out: the magnet is gone with the tick that spent it.
        assert!(state.magnets.is_empty(), "the magnet faded");
    }

    #[test]
    fn the_magnet_acts_only_while_it_floats() {
        let mut state = playing();
        state.magnets.push(Magnet {
            pos: Vec2 { x: 16.0, y: 9.0 },
            attracting: true,
            ticks: 100,
        });
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(state.balls[0].vel.x < 16.0, "pulled while it floats");
        // Expire the magnet by hand: the field goes silent.
        state.magnets.clear();
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(
            near(state.balls[0].vel.x, 16.0),
            "silent once the magnet is gone"
        );
    }

    #[test]
    fn a_wall_stops_the_ball_past_the_paddle() {
        let mut state = playing();
        apply_effect(&mut state.left_paddle, PowerUpKind::Wall, &state.config);
        // The ball travels left past the paddle's plane (the paddle is centred,
        // the ball is low, so no paddle hit) toward the wall behind it.
        state.balls[0].pos = Vec2 { x: 1.4, y: 1.0 };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        for _ in 0..4 {
            tick(&mut state, Input::neutral(), Input::neutral());
        }
        assert!(state.balls[0].vel.x > 0.0, "the wall bounced it back");
        assert_eq!(state.score.left, 0, "no point was scored past the wall");
        assert_eq!(state.score.right, 0, "no point was scored past the wall");
    }

    #[test]
    fn only_the_last_ball_scores() {
        let mut state = playing();
        // Two balls: one is about to exit left, one stays in play.
        state.balls[0].pos = Vec2 { x: -0.1, y: 1.0 };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        state.balls.push(Ball {
            pos: Vec2 {
                x: COURT_WIDTH / 2.0,
                y: COURT_HEIGHT / 2.0,
            },
            vel: Vec2 { x: 0.0, y: 0.0 },
            toxic_ticks: 0,
            spin: 0.0,
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.score.left, 0, "an earlier exit scores nothing");
        assert_eq!(state.score.right, 0, "an earlier exit scores nothing");
        assert_eq!(state.balls.len(), 1, "the exited ball vanished");
    }

    #[test]
    fn the_last_ball_exit_scores() {
        let mut state = playing();
        state.balls[0].pos = Vec2 { x: -0.1, y: 1.0 };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.score.right, 1, "the last ball's exit scores");
        assert_eq!(state.balls.len(), 1, "the court resets to one ball");
    }

    #[test]
    fn a_toxic_ball_expires_and_respawns_if_it_was_last() {
        let mut state = playing();
        state.balls[0].toxic_ticks = 1;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.balls.len(), 1, "a fresh ball respawned");
        assert_eq!(state.balls[0].toxic_ticks, 0, "the respawn is ordinary");
        assert_ne!(state.balls[0].vel, Vec2 { x: 0.0, y: 0.0 }, "it is served");
    }

    #[test]
    fn effects_expire_after_their_duration() {
        let mut state = playing();
        apply_effect(
            &mut state.left_paddle,
            PowerUpKind::PaddleLonger,
            &state.config,
        );
        for _ in 0..EFFECT_TICKS {
            tick(&mut state, Input::neutral(), Input::neutral());
        }
        assert!(
            state.left_paddle.effects.is_empty(),
            "the effect expired and was dropped"
        );
        assert_eq!(state.left_paddle.height, PADDLE_HEIGHT, "the height reset");
    }

    #[test]
    fn re_collecting_refreshes_the_timer() {
        let mut state = playing();
        apply_effect(
            &mut state.left_paddle,
            PowerUpKind::PaddleLonger,
            &state.config,
        );
        for _ in 0..EFFECT_TICKS / 2 {
            tick(&mut state, Input::neutral(), Input::neutral());
        }
        apply_effect(
            &mut state.left_paddle,
            PowerUpKind::PaddleLonger,
            &state.config,
        );
        for _ in 0..EFFECT_TICKS / 2 {
            tick(&mut state, Input::neutral(), Input::neutral());
        }
        assert_eq!(
            state.left_paddle.effects.len(),
            1,
            "re-collecting refreshed, not stacked"
        );
        assert!(
            state.left_paddle.effects[0].ticks > 0,
            "the refreshed timer is still running"
        );
    }

    #[test]
    fn ball_faster_speeds_up_every_ball() {
        let mut state = playing();
        state.balls[0].vel = Vec2 {
            x: BALL_SPEED,
            y: 0.0,
        };
        state.balls.push(Ball {
            pos: centre(),
            vel: Vec2 {
                x: -BALL_SPEED,
                y: 0.0,
            },
            toxic_ticks: 0,
            spin: 0.0,
        });
        let before: Vec<f64> = state.balls.iter().map(|b| b.vel.x.hypot(b.vel.y)).collect();
        speed_up_all_balls(&mut state);
        for (ball, speed) in state.balls.iter().zip(&before) {
            let after = ball.vel.x.hypot(ball.vel.y);
            assert!(after > *speed, "every ball sped up");
            assert!(after <= MAX_BALL_SPEED, "the speed stays clamped");
        }
    }

    #[test]
    fn a_point_clears_the_court_of_power_ups() {
        let mut state = playing();
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::Wall,
            pos: centre(),
            ticks: POWERUP_LIFETIME_TICKS,
        });
        state.balls[0].pos = Vec2 { x: -0.1, y: 1.0 };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(state.power_ups.is_empty(), "the point cleared the court");
    }

    #[test]
    fn the_rng_is_deterministic_and_bounded() {
        let mut a = 12345u64;
        let mut b = 12345u64;
        for _ in 0..16 {
            assert_eq!(rng_step(&mut a), rng_step(&mut b), "the seed replays");
        }
        for _ in 0..64 {
            let value = rng_unit(&mut a);
            assert!((0.0..1.0).contains(&value), "unit stays in [0, 1)");
        }
        for _ in 0..64 {
            let value = rng_range(&mut a, 360, 540);
            assert!(
                (SPAWN_MIN_TICKS..=SPAWN_MAX_TICKS).contains(&value),
                "range holds"
            );
        }
    }

    #[test]
    fn a_zero_seed_does_not_stick() {
        // Zero is xorshift's fixed point; the seed mask must defeat it.
        let state = GameState::with_seed(0);
        assert_ne!(state.spawn_rng, 0, "the seed is masked nonzero");
    }

    // --- Milestone 7: configurable rules (ADR 0014) ---

    #[test]
    fn the_default_config_is_the_rules_the_court_always_played() {
        let config = MatchConfig::default();
        assert_eq!(config.winning_score, WINNING_SCORE);
        assert_eq!(config.ball_speed, BALL_SPEED);
        assert_eq!(config.speed_increment, SPEED_INCREMENT);
        assert_eq!(config.max_ball_speed, MAX_BALL_SPEED);
        assert_eq!(config.serve_delay_ticks, SERVE_DELAY_TICKS);
        assert_eq!(config.spawn_min_ticks, SPAWN_MIN_TICKS);
        assert_eq!(config.spawn_max_ticks, SPAWN_MAX_TICKS);
        assert_eq!(config.max_power_ups, MAX_POWER_UPS);
        assert_eq!(config.power_up_lifetime_ticks, POWERUP_LIFETIME_TICKS);
        assert_eq!(config.effect_ticks, EFFECT_TICKS);
        assert_eq!(config.toxic_lifetime_ticks, TOXIC_LIFETIME_TICKS);
        assert_eq!(config.spin_strength, SPIN_STRENGTH_DEFAULT);
        assert_eq!(config.magnet_range, MAGNET_RANGE);
        assert_eq!(config.magnet_force, MAGNET_FORCE);
        assert_eq!(config.brick_wave_ticks, BRICK_WAVE_TICKS);
        assert_eq!(config.brick_cap, BRICK_CAP as u32);
        assert_eq!(config.brick_ghost_ticks, BRICK_GHOST_TICKS);
    }

    #[test]
    fn a_configured_match_is_served_and_won_at_its_own_rules() {
        let config = MatchConfig {
            winning_score: 3,
            ball_speed: 24.0,
            ..MatchConfig::default()
        };
        let mut state = GameState::with_config(config, 7);
        assert_eq!(state.config.winning_score, 3);
        state.start(true);
        assert_eq!(
            state.balls[0].vel.x, 24.0,
            "the serve runs at the configured speed"
        );
        // Three points end the match at the configured score: the ball exits
        // left, which scores for the right player.
        state.score.right = 2;
        state.balls[0].pos = Vec2 { x: -0.1, y: 1.0 };
        state.balls[0].vel = Vec2 { x: -24.0, y: 0.0 };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.status, MatchStatus::Finished, "the match ends at 3");
    }

    #[test]
    fn the_configured_spawn_window_and_cap_are_honoured() {
        let config = MatchConfig {
            spawn_min_ticks: 2,
            spawn_max_ticks: 2,
            max_power_ups: 1,
            ..MatchConfig::default()
        };
        let mut state = GameState::with_config(config, 7);
        assert_eq!(state.spawn_ticks, 2, "the first spawn sits in the window");
        state.status = MatchStatus::Playing;
        // Two cadences with a cap of one: the court never exceeds it.
        for _ in 0..8 {
            tick(&mut state, Input::neutral(), Input::neutral());
        }
        assert_eq!(
            state.power_ups.len(),
            1,
            "the cap holds at the configured maximum"
        );
    }

    #[test]
    fn the_configured_magnet_and_brick_knobs_reach_the_tick() {
        // Each knob below is driven away from its constant and observed: a
        // regression that reverted the sim to reading the constants would
        // fail one of these, not fold silently into the defaults (ADR 0029).

        // Zero force bends nothing: the pull is there, the kick is not.
        let mut state = playing();
        state.config = MatchConfig {
            magnet_force: 0.0,
            ..MatchConfig::default()
        };
        state.magnets.push(Magnet {
            pos: Vec2 { x: 16.0, y: 9.0 },
            attracting: true,
            ticks: 100,
        });
        state.balls[0].pos = Vec2 { x: 20.0, y: 9.0 };
        state.balls[0].vel = Vec2 { x: 16.0, y: 0.0 };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(near(state.balls[0].vel.x, 16.0), "zero force bends nothing");

        // A cadence of one tick waves every tick: the countdown resets to the
        // configured cadence, not the standing one.
        let mut state = playing();
        state.config = MatchConfig {
            brick_wave_ticks: 1,
            ..MatchConfig::default()
        };
        state.brick_wave_ticks = 1;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(
            (1..=3).contains(&state.bricks.len()),
            "a wave spawned at the configured cadence"
        );
        assert_eq!(
            state.brick_wave_ticks, 1,
            "the countdown reset to the configured cadence"
        );

        // A cap of zero stands nothing, whatever the wave wanted.
        let mut state = playing();
        state.config = MatchConfig {
            brick_cap: 0,
            ..MatchConfig::default()
        };
        state.brick_wave_ticks = 1;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(state.bricks.is_empty(), "a zero cap stands no bricks");

        // A ghost window of zero spawns solid: the brick is breakable at once.
        let mut state = playing();
        state.config = MatchConfig {
            brick_ghost_ticks: 0,
            ..MatchConfig::default()
        };
        state.brick_wave_ticks = 1;
        tick(&mut state, Input::neutral(), Input::neutral());
        for brick in &state.bricks {
            assert_eq!(brick.ghost_ticks, 0, "the brick spawned solid");
        }
    }

    #[test]
    fn a_snapshot_without_a_config_parses_as_the_defaults() {
        // The wire keeps old snapshots parseable: a state serialised before
        // the config field existed reads back with the default rules.
        let state = GameState::new();
        let mut value = serde_json::to_value(&state).expect("serialize");
        value.as_object_mut().expect("an object").remove("config");
        let back: GameState = serde_json::from_value(value).expect("deserialize");
        assert_eq!(back.config, MatchConfig::default());
    }

    #[test]
    fn an_absurd_config_is_folded_back_into_playable_bounds() {
        // Whatever a client sends over the wire, the config that ticks is
        // always playable: the bounds fold, the spawn window never reverses,
        // and the speed ceiling never sits below the serve speed.
        let absurd = MatchConfig {
            winning_score: 0,
            ball_speed: -5.0,
            speed_increment: -1.0,
            max_ball_speed: 0.0,
            serve_delay_ticks: u32::MAX,
            spawn_min_ticks: 900,
            spawn_max_ticks: 2,
            max_power_ups: 999,
            power_up_lifetime_ticks: 0,
            effect_ticks: 0,
            toxic_lifetime_ticks: 0,
            spin_strength: 99.0,
            magnet_range: -5.0,
            magnet_force: -1.0,
            brick_wave_ticks: 0,
            brick_cap: 999,
            brick_ghost_ticks: 99_999,
        };
        let config = absurd.sanitized();
        assert_eq!(config.winning_score, 1);
        assert!(config.ball_speed >= 1.0);
        assert_eq!(config.speed_increment, 0.0);
        assert!(
            config.max_ball_speed >= config.ball_speed,
            "the ceiling never sits below the serve speed"
        );
        assert_eq!(config.serve_delay_ticks, 3600);
        assert!(
            config.spawn_max_ticks >= config.spawn_min_ticks,
            "the spawn window never reverses"
        );
        assert_eq!(config.max_power_ups, 16);
        assert!(config.power_up_lifetime_ticks >= 1);
        assert!(config.effect_ticks >= 1);
        assert!(config.toxic_lifetime_ticks >= 1);
        assert_eq!(config.spin_strength, 2.0, "the spin knob folds into [0, 2]");
        assert_eq!(config.magnet_range, 0.0, "the reach folds into [0, 32]");
        assert_eq!(config.magnet_force, 0.0, "the force folds into [0, 100]");
        assert_eq!(
            config.brick_wave_ticks, 1,
            "the cadence folds into [1, 3600]"
        );
        assert_eq!(config.brick_cap, 32, "the cap folds into [0, 32]");
        assert_eq!(
            config.brick_ghost_ticks, 600,
            "the ghost window folds into [0, 600]"
        );
    }

    #[test]
    fn a_match_built_from_an_absurd_config_is_still_playable() {
        // The constructor sanitises on the way in, so even a hand-built
        // absurd config cannot wedge the tick: the match serves and plays.
        let absurd = MatchConfig {
            spawn_min_ticks: 900,
            spawn_max_ticks: 2,
            ball_speed: 0.0,
            ..MatchConfig::default()
        };
        let mut state = GameState::with_config(absurd, 7);
        assert!(
            state.spawn_ticks >= 1,
            "the first spawn sits in a sane window"
        );
        state.status = MatchStatus::Playing;
        state.start(true);
        assert!(
            state.balls[0].vel.x.abs() >= 1.0,
            "the serve runs at a sane speed"
        );
    }

    // --- bricks (ADR 0018, ADR 0026) ---

    #[test]
    fn the_court_starts_with_no_bricks() {
        // The waves build the field: the court starts empty, not with a wall.
        let state = GameState::new();
        assert!(state.bricks.is_empty(), "the court starts empty");
    }

    #[test]
    fn a_wave_spawns_bricks_ghosting() {
        let mut state = playing();
        // The countdown is about to run out: the next tick spawns a wave.
        state.brick_wave_ticks = 1;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(
            (1..=3).contains(&state.bricks.len()),
            "a wave of one to three spawned"
        );
        for brick in &state.bricks {
            // The wave's bricks spawn ghosting — their window has not begun to
            // age, since aging runs before the spawn within the tick.
            assert_eq!(
                brick.ghost_ticks, BRICK_GHOST_TICKS,
                "the brick spawns ghosting"
            );
        }
    }

    #[test]
    fn a_ghosting_brick_lets_the_ball_pass_through() {
        let mut state = playing();
        // A ghosting brick where a solid one would bounce the ball back.
        state.bricks.push(Brick {
            pos: Vec2 { x: 16.0, y: 1.75 },
            width: BRICK_WIDTH,
            height: BRICK_HEIGHT,
            ghost_ticks: 10,
        });
        state.balls[0].pos = Vec2 { x: 14.8, y: 1.75 };
        state.balls[0].vel = Vec2 {
            x: BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        // The ball kept its course and the brick still stands.
        assert!(
            near(state.balls[0].vel.x, BALL_SPEED),
            "the ball passed straight through"
        );
        assert_eq!(state.bricks.len(), 1, "the ghosting brick was not broken");
    }

    #[test]
    fn a_solid_brick_bounces_the_ball_and_breaks() {
        let mut state = playing();
        // The same strike as the ghosting test, but the brick is solid: the
        // ball reflects off its face and the brick is destroyed.
        state.bricks.push(Brick {
            pos: Vec2 { x: 16.0, y: 1.75 },
            width: BRICK_WIDTH,
            height: BRICK_HEIGHT,
            ghost_ticks: 0,
        });
        state.balls[0].pos = Vec2 { x: 14.8, y: 1.75 };
        state.balls[0].vel = Vec2 {
            x: BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(state.bricks.is_empty(), "the struck brick is destroyed");
        assert!(
            near(state.balls[0].vel.x, -BALL_SPEED),
            "the ball is reflected back"
        );
        assert!(
            near(state.balls[0].vel.y, 0.0),
            "its sideways course is kept"
        );
        assert!(
            near(
                state.balls[0].pos.x,
                COURT_WIDTH / 2.0 - BRICK_WIDTH / 2.0 - BALL_RADIUS
            ),
            "the ball is seated one radius clear of the brick"
        );
    }

    #[test]
    fn a_brick_struck_at_a_joint_destroys_exactly_one() {
        let mut state = playing();
        // Two solid bricks stand shoulder to shoulder; a ball centred on their
        // joint overlaps both, and the resolution breaks the first in list
        // order and leaves the other standing — a collision never takes the
        // field with it.
        state.bricks.push(Brick {
            pos: Vec2 { x: 16.0, y: 4.0 },
            width: BRICK_WIDTH,
            height: BRICK_HEIGHT,
            ghost_ticks: 0,
        });
        state.bricks.push(Brick {
            pos: Vec2 {
                x: 16.0,
                y: 4.0 + BRICK_HEIGHT,
            },
            width: BRICK_WIDTH,
            height: BRICK_HEIGHT,
            ghost_ticks: 0,
        });
        state.balls[0].pos = Vec2 {
            x: 16.0,
            y: 4.0 + BRICK_HEIGHT / 2.0,
        };
        state.balls[0].vel = Vec2 { x: 0.0, y: 0.0 };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.bricks.len(), 1, "exactly one brick is destroyed");
    }

    #[test]
    fn a_wave_never_raises_the_count_past_the_cap() {
        let mut state = playing();
        // Fill the court to the cap, then let a wave fall due: it spawns
        // nothing, because there is no room.
        for _ in 0..BRICK_CAP {
            state.bricks.push(Brick {
                pos: Vec2 {
                    x: BRICK_X_MIN,
                    y: 4.0,
                },
                width: BRICK_WIDTH,
                height: BRICK_HEIGHT,
                ghost_ticks: 0,
            });
        }
        state.brick_wave_ticks = 1;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(
            state.bricks.len(),
            BRICK_CAP,
            "the cap holds: the wave spawned nothing"
        );
    }

    #[test]
    fn a_wave_keeps_the_serve_corridor_clear() {
        let mut state = playing();
        // Let several waves fall, then check every brick stands fully clear of
        // the corridor the serve crosses.
        for _ in 0..20 {
            state.brick_wave_ticks = 1;
            tick(&mut state, Input::neutral(), Input::neutral());
        }
        assert!(!state.bricks.is_empty(), "the waves built a field");
        let corridor_lo = COURT_HEIGHT / 2.0 - BRICK_CORRIDOR;
        let corridor_hi = COURT_HEIGHT / 2.0 + BRICK_CORRIDOR;
        for brick in &state.bricks {
            assert!(
                brick.pos.x >= BRICK_X_MIN && brick.pos.x <= BRICK_X_MAX,
                "the brick stands in the central band"
            );
            assert!(
                brick.pos.y + brick.height / 2.0 <= corridor_lo
                    || brick.pos.y - brick.height / 2.0 >= corridor_hi,
                "the brick stands clear of the corridor"
            );
        }
    }

    #[test]
    fn a_point_leaves_the_bricks_standing() {
        let mut state = playing();
        // A solid brick stands on the court; the ball leaves the left edge and
        // the point is scored. The point clears the court but not the bricks —
        // they persist for the match.
        state.bricks.push(Brick {
            pos: Vec2 { x: 16.0, y: 4.0 },
            width: BRICK_WIDTH,
            height: BRICK_HEIGHT,
            ghost_ticks: 0,
        });
        state.balls[0].pos = Vec2 { x: -0.1, y: 1.0 };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.score.right, 1, "the point is scored");
        assert_eq!(state.bricks.len(), 1, "the point did not clear the brick");
    }

    #[test]
    fn a_wave_spawn_stays_central_and_clear_of_the_corridor() {
        // The spawn position is always in the central band and clear of the
        // corridor, whatever the seed.
        let bricks: Vec<Brick> = Vec::new();
        let balls: Vec<Ball> = Vec::new();
        let corridor_lo = COURT_HEIGHT / 2.0 - BRICK_CORRIDOR;
        let corridor_hi = COURT_HEIGHT / 2.0 + BRICK_CORRIDOR;
        for seed in 1..=100u64 {
            let mut rng = seed;
            let pos = brick_spawn_position(&bricks, &balls, &mut rng);
            assert!(
                pos.x >= BRICK_X_MIN && pos.x <= BRICK_X_MAX,
                "seed {seed} spawned outside the central band"
            );
            assert!(
                pos.y + BRICK_HEIGHT / 2.0 <= corridor_lo
                    || pos.y - BRICK_HEIGHT / 2.0 >= corridor_hi,
                "seed {seed} spawned in the corridor"
            );
        }
    }

    #[test]
    fn a_power_up_spawn_never_hides_inside_a_brick() {
        // The power-up and buff spawns keep clear of the standing bricks,
        // whatever the wave field looks like.
        let bricks = vec![
            Brick {
                pos: Vec2 { x: 16.0, y: 4.0 },
                width: BRICK_WIDTH,
                height: BRICK_HEIGHT,
                ghost_ticks: 0,
            },
            Brick {
                pos: Vec2 { x: 16.0, y: 13.0 },
                width: BRICK_WIDTH,
                height: BRICK_HEIGHT,
                ghost_ticks: 0,
            },
        ];
        let existing: Vec<Vec2> = Vec::new();
        for seed in 1..=100u64 {
            let mut rng = seed;
            let pos = spawn_position(&existing, &bricks, &mut rng);
            let clear = bricks.iter().all(|brick| {
                (pos.x - brick.pos.x).abs() >= brick.width / 2.0 + POWERUP_RADIUS
                    || (pos.y - brick.pos.y).abs() >= brick.height / 2.0 + POWERUP_RADIUS
            });
            assert!(clear, "seed {seed} spawned a power-up inside a brick");
        }
    }

    // --- Milestone 12: spin — the moving paddle curls the ball (ADR 0019) ---

    /// One tick of a ball about to strike the left paddle, which swipes by
    /// one tick's full-speed displacement at the given knob; returns the
    /// spin the strike imparted.
    fn swiped_spin(spin_strength: f64) -> f64 {
        let mut state = playing();
        state.config = MatchConfig {
            spin_strength,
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

    #[test]
    fn a_moving_paddle_curls_the_ball_at_contact() {
        // The swipe's displacement is the spin's source: a full-speed swipe
        // imparts SPIN_IMPULSE per unit of displacement, scaled by the knob.
        let swipe = PADDLE_SPEED / f64::from(TICK_RATE);
        let base = SPIN_IMPULSE * swipe;
        assert!(near(swiped_spin(1.0), base), "the swipe curls the ball");
        assert!(
            near(swiped_spin(0.5), base / 2.0),
            "the knob scales the impart"
        );
    }

    #[test]
    fn a_still_paddle_imparts_no_spin() {
        // Neutral input: the paddle does not move, so it spins nothing.
        let mut state = playing();
        state.left_paddle.y = COURT_HEIGHT / 2.0;
        state.balls[0].pos = Vec2 {
            x: PADDLE_INSET + BALL_RADIUS + 0.01,
            y: COURT_HEIGHT / 2.0,
        };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.balls[0].spin, 0.0, "a still paddle imparts none");
    }

    #[test]
    fn a_zero_knob_never_curls() {
        // The knob at zero: even a full-speed swipe spins nothing.
        let swipe = PADDLE_SPEED / f64::from(TICK_RATE);
        let impart = SPIN_IMPULSE * swipe;
        assert!(impart > 0.0, "the sanity of the measurement");
        assert_eq!(swiped_spin(0.0), 0.0, "no knob, no curl");
    }

    #[test]
    fn the_curl_rotates_the_heading_and_keeps_the_speed() {
        let mut ball = ball_at(16.0, 9.0, 16.0, 0.0);
        ball.spin = 0.8;
        let before = ball.vel.x.hypot(ball.vel.y);
        curl_step(&mut ball);
        let after = ball.vel.x.hypot(ball.vel.y);
        // The rotation preserves the speed exactly — it turns the heading,
        // it never accelerates — so the speed-cap logic stays valid.
        assert!(near(after, before), "the rotation keeps the speed");
        // A positive spin rotates the heading counter-clockwise: the ball's
        // sideways velocity rises.
        assert!(ball.vel.y > 0.0, "positive spin rotates counter-clockwise");
        assert!(ball.vel.x < 16.0, "the heading turned off the x-axis");
        assert!(
            near(ball.spin, 0.8 * SPIN_DECAY),
            "the spin decayed with the curl"
        );
    }

    #[test]
    fn the_spin_decays_to_zero() {
        let mut ball = ball_at(16.0, 9.0, 16.0, 0.0);
        ball.spin = 0.5;
        for _ in 0..1000 {
            curl_step(&mut ball);
            assert!(
                ball.spin.abs() <= 0.5 + 1e-12,
                "the spin never grows in flight"
            );
        }
        assert_eq!(
            ball.spin, 0.0,
            "the spin decays below the epsilon and is dropped"
        );
    }

    #[test]
    fn the_spin_persists_through_a_wall_bounce() {
        // The bounce reflects the velocity; the spin is untouched by it.
        let mut ball = ball_at(16.0, COURT_HEIGHT - BALL_RADIUS + 0.01, 12.0, BALL_SPEED);
        ball.spin = 0.7;
        bounce_walls(&mut ball);
        assert!(ball.vel.y < 0.0, "the wall reflected the ball");
        assert_eq!(ball.spin, 0.7, "the bounce leaves the spin alone");
    }

    #[test]
    fn opposite_swipes_cancel_and_the_ceiling_holds() {
        let mut left = centred_paddle();
        let mut right = centred_paddle();
        let mut ball = ball_at(PADDLE_INSET + BALL_RADIUS, COURT_HEIGHT / 2.0, -16.0, 0.0);
        let config = MatchConfig::default();
        let swipe = PADDLE_SPEED / f64::from(TICK_RATE);
        // Each strike re-approaches the paddle: the spin accumulates across
        // strikes, cancels across opposite swipes, and the fixed ceiling
        // holds whatever the swipes do.
        let mut strike = |ball: &mut Ball, dy: f64| {
            ball.vel = Vec2 {
                x: -BALL_SPEED,
                y: 0.0,
            };
            bounce_paddles(&mut left, &mut right, ball, &config, dy, 0.0);
        };
        strike(&mut ball, swipe);
        assert!(
            near(ball.spin, SPIN_IMPULSE * swipe),
            "an upward swipe curls it"
        );
        strike(&mut ball, -swipe);
        assert_eq!(ball.spin, 0.0, "the opposite swipe cancelled it");
        for _ in 0..8 {
            strike(&mut ball, swipe);
        }
        assert!(near(ball.spin, MAX_SPIN), "the fixed ceiling holds");
    }

    #[test]
    fn a_point_clears_the_spin() {
        // The spinning ball exits: the fresh ball at centre starts unspun.
        let mut state = playing();
        state.balls[0].pos = Vec2 { x: -0.1, y: 1.0 };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        state.balls[0].spin = 1.2;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.score.right, 1, "the point is scored");
        assert_eq!(state.balls[0].spin, 0.0, "the fresh ball is unspun");
    }

    #[test]
    fn the_speed_ceiling_holds_with_spin() {
        // The curl rotates the velocity without changing its speed, so a
        // ball at the ceiling stays at the ceiling.
        let mut state = playing();
        state.balls[0].pos = Vec2 { x: 16.0, y: 9.0 };
        state.balls[0].vel = Vec2 {
            x: MAX_BALL_SPEED,
            y: 0.0,
        };
        state.balls[0].spin = 0.9;
        tick(&mut state, Input::neutral(), Input::neutral());
        let speed = state.balls[0].vel.x.hypot(state.balls[0].vel.y);
        assert!(speed <= MAX_BALL_SPEED + 1e-9, "the ceiling holds");
        assert!(near(speed, MAX_BALL_SPEED), "the curl kept the speed");
    }

    #[test]
    fn the_spin_knob_folds_into_its_bounds() {
        let fold = |spin_strength: f64| {
            MatchConfig {
                spin_strength,
                ..MatchConfig::default()
            }
            .sanitized()
            .spin_strength
        };
        assert_eq!(fold(-3.0), 0.0, "a negative knob folds to no curl");
        assert_eq!(fold(99.0), 2.0, "a huge knob folds to the ceiling");
        assert_eq!(fold(1.4), 1.4, "a sane knob passes through");
    }

    #[test]
    fn a_config_without_a_spin_strength_parses_as_the_base_feel() {
        // The wire keeps pre-spin configs parseable: a config serialised
        // before the knob existed reads back at the base feel.
        let mut value = serde_json::to_value(MatchConfig::default()).expect("serialize");
        value
            .as_object_mut()
            .expect("an object")
            .remove("spin_strength");
        let back: MatchConfig = serde_json::from_value(value).expect("deserialize");
        assert_eq!(back.spin_strength, SPIN_STRENGTH_DEFAULT);
    }

    #[test]
    fn a_snapshot_without_a_spin_parses_as_an_ordinary_ball() {
        // The wire keeps pre-spin snapshots parseable: a ball serialised
        // before the spin field existed reads back as an ordinary, unspun
        // ball — the client's reconcile keeps re-anchoring instead of
        // silently dropping it.
        let state = GameState::new();
        let mut value = serde_json::to_value(&state).expect("serialize");
        value
            .pointer_mut("/balls/0")
            .and_then(|ball| ball.as_object_mut())
            .expect("a ball")
            .remove("spin");
        let back: GameState = serde_json::from_value(value).expect("deserialize");
        assert_eq!(back.balls[0].spin, 0.0);
    }

    // --- Milestone 13: usable buffs — catch, bank, and spend (ADR 0020) ---

    #[test]
    fn the_action_button_spends_one_buff_per_press() {
        // The sim acts on the press edge, so holding the key spends one buff
        // per press rather than emptying the inventory tick by tick.
        let mut state = playing();
        state.left_paddle.buffs = vec![BuffKind::Freeze, BuffKind::Freeze];
        let press = Input {
            up: false,
            down: false,
            action: true,
        };
        // First press: spend one buff, fire one icicle.
        tick(&mut state, press, Input::neutral());
        assert_eq!(
            state.left_paddle.buffs.len(),
            1,
            "one press spends one buff"
        );
        assert_eq!(state.icicles.len(), 1, "the press fired an icicle");
        // Hold the key down: no further spend.
        tick(&mut state, press, Input::neutral());
        assert_eq!(
            state.left_paddle.buffs.len(),
            1,
            "holding spends nothing more"
        );
        assert_eq!(state.icicles.len(), 1, "holding fires nothing more");
        // Release, then press again: spend one more.
        tick(&mut state, Input::neutral(), Input::neutral());
        tick(&mut state, press, Input::neutral());
        assert_eq!(
            state.left_paddle.buffs.len(),
            0,
            "a second press spends one more"
        );
        assert_eq!(
            state.icicles.len(),
            2,
            "a second press fires another icicle"
        );
    }

    #[test]
    fn a_press_with_an_empty_inventory_does_nothing() {
        // No buff held: the press is a no-op, not a panic or a stray icicle.
        let mut state = playing();
        tick(
            &mut state,
            Input {
                up: false,
                down: false,
                action: true,
            },
            Input::neutral(),
        );
        assert!(state.left_paddle.buffs.is_empty(), "no buff to spend");
        assert!(state.icicles.is_empty(), "nothing fired");
    }

    #[test]
    fn an_icicle_freezes_the_far_paddle_on_arrival() {
        // An icicle just short of the right paddle's plane, flying right and
        // aimed at the paddle's own height: the paddle's live extent covers the
        // icicle's y, so the strike lands the freeze (ADR 0033).
        let mut state = playing();
        state.icicles.push(Icicle {
            pos: Vec2 {
                x: COURT_WIDTH - PADDLE_INSET - 0.1,
                y: state.right_paddle.y,
            },
            vel: Vec2 {
                x: ICICLE_SPEED,
                y: 0.0,
            },
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(
            state.icicles.is_empty(),
            "the icicle arrived and was removed"
        );
        assert_eq!(
            state.right_paddle.frozen_ticks, FREEZE_TICKS,
            "the struck paddle is frozen for its duration"
        );
    }

    #[test]
    fn an_icicle_that_misses_the_paddle_spends_itself_on_the_plane() {
        // A dodge beats the shot: an icicle flying at a height the far paddle
        // has vacated arrives, finds the plane empty, and spends itself — no
        // freeze lands (ADR 0033).
        let mut state = playing();
        state.icicles.push(Icicle {
            pos: Vec2 {
                x: COURT_WIDTH - PADDLE_INSET - 0.1,
                y: 5.0,
            },
            vel: Vec2 {
                x: ICICLE_SPEED,
                y: 0.0,
            },
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(
            state.icicles.is_empty(),
            "the icicle arrived and was removed"
        );
        assert_eq!(state.right_paddle.frozen_ticks, 0, "the miss froze nobody");
    }

    #[test]
    fn a_frozen_paddle_cannot_move() {
        // A frozen paddle is held still: movement input is ignored for the
        // duration of the freeze.
        let mut state = playing();
        state.right_paddle.frozen_ticks = FREEZE_TICKS;
        let y = state.right_paddle.y;
        let up = Input {
            up: true,
            down: false,
            action: false,
        };
        for _ in 0..FREEZE_TICKS / 2 {
            tick(&mut state, Input::neutral(), up);
        }
        assert_eq!(state.right_paddle.y, y, "the frozen paddle does not move");
    }

    #[test]
    fn a_caught_buff_pickup_is_banked() {
        // A buff pickup docked at the left paddle's plane, at the paddle's y,
        // is caught and banked into the inventory rather than fired.
        let mut state = playing();
        state.buff_pickups.push(BuffPickup {
            kind: BuffKind::Freeze,
            pos: Vec2 {
                x: PADDLE_INSET,
                y: state.left_paddle.y,
            },
            ticks: 100,
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(
            state.left_paddle.buffs,
            vec![BuffKind::Freeze],
            "the catch banked the buff"
        );
        assert!(state.buff_pickups.is_empty(), "the pickup was consumed");
    }

    #[test]
    fn a_catch_beyond_the_inventory_cap_is_wasted() {
        // A full inventory does not stockpile past the cap: the catch is
        // consumed, but the bank does not grow.
        let mut state = playing();
        state.left_paddle.buffs = vec![BuffKind::Freeze; MAX_BUFFS as usize];
        state.buff_pickups.push(BuffPickup {
            kind: BuffKind::Freeze,
            pos: Vec2 {
                x: PADDLE_INSET,
                y: state.left_paddle.y,
            },
            ticks: 100,
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(
            state.left_paddle.buffs.len(),
            MAX_BUFFS as usize,
            "the full inventory did not grow"
        );
        assert!(
            state.buff_pickups.is_empty(),
            "the pickup was still consumed"
        );
    }

    #[test]
    fn a_point_clears_the_court_but_keeps_the_players_assets() {
        // On a point the court clears — every icicle and fireball in flight,
        // every floating magnet, every buff pickup waiting — while the paddles'
        // banked buffs and running freeze are player state and survive (ADR
        // 0020, ADR 0023, ADR 0025).
        let mut state = playing();
        state.left_paddle.buffs = vec![BuffKind::Freeze];
        state.left_paddle.frozen_ticks = 30;
        state.icicles.push(Icicle {
            pos: Vec2 { x: 16.0, y: 9.0 },
            vel: Vec2 {
                x: ICICLE_SPEED,
                y: 0.0,
            },
        });
        state.buff_pickups.push(BuffPickup {
            kind: BuffKind::Freeze,
            pos: Vec2 { x: 16.0, y: 5.0 },
            ticks: 100,
        });
        // A fireball in flight — mid-court, flying toward the far plane — is
        // cleared with the rest of the court when the point is decided.
        state.fireballs.push(Fireball {
            pos: Vec2 { x: 16.0, y: 7.0 },
            vel: Vec2 {
                x: FIREBALL_SPEED,
                y: 0.0,
            },
        });
        // A floating magnet at the court's centre is court, not player state:
        // the point clears it with the rest of the court.
        state.magnets.push(Magnet {
            pos: Vec2 { x: 16.0, y: 9.0 },
            attracting: true,
            ticks: 100,
        });
        // A ball leaving the left edge scores the point for the right. Its y
        // sits well clear of the centred paddle, so it exits rather than
        // bouncing back into play.
        state.balls[0].pos = Vec2 { x: -0.1, y: 1.0 };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(state.icicles.is_empty(), "the point cleared the icicles");
        assert!(
            state.buff_pickups.is_empty(),
            "the point cleared the buff pickups"
        );
        assert!(state.magnets.is_empty(), "the point cleared the magnets");
        assert!(
            state.fireballs.is_empty(),
            "the point cleared the fireballs"
        );
        assert_eq!(
            state.left_paddle.buffs,
            vec![BuffKind::Freeze],
            "the banked buff survived the point"
        );
        // The freeze aged one tick on the way through, but was not cleared.
        assert_eq!(
            state.left_paddle.frozen_ticks, 29,
            "the freeze survived the point"
        );
    }

    #[test]
    fn a_snapshot_without_buffs_parses_as_an_ordinary_match() {
        // The wire keeps old snapshots parseable: a state serialised before the
        // court's grown fields existed reads back with their defaults — empty
        // inventories, no icicles or fireballs or magnets, no brick waves, no
        // nitro, shields down — the client's reconcile keeps re-anchoring
        // instead of silently dropping it. A brick that predates the wave
        // carries no ghost window, and reads back solid.
        let state = GameState::new();
        let mut value = serde_json::to_value(&state).expect("serialize");
        let root = value.as_object_mut().expect("an object");
        root.remove("icicles");
        root.remove("fireballs");
        root.remove("magnets");
        root.remove("buff_pickups");
        root.remove("buff_spawn_ticks");
        root.remove("brick_wave_ticks");
        root.remove("nitro_ticks");
        // A pre-wave brick: no ghost window, which must read back solid.
        root.get_mut("bricks")
            .and_then(|bricks| bricks.as_array_mut())
            .expect("a bricks array")
            .push(serde_json::json!({
                "pos": { "x": 16.0, "y": 4.0 },
                "width": 1.4,
                "height": 1.5,
            }));
        for paddle in ["left_paddle", "right_paddle"] {
            let paddle = root
                .get_mut(paddle)
                .and_then(|paddle| paddle.as_object_mut())
                .expect("a paddle");
            paddle.remove("buffs");
            paddle.remove("frozen_ticks");
            paddle.remove("action_held");
            paddle.remove("shield_ticks");
        }
        let back: GameState = serde_json::from_value(value).expect("deserialize");
        assert!(back.icicles.is_empty(), "no icicles by default");
        assert!(back.fireballs.is_empty(), "no fireballs by default");
        assert!(back.magnets.is_empty(), "no magnets by default");
        assert!(back.buff_pickups.is_empty(), "no buff pickups by default");
        assert_eq!(
            back.buff_spawn_ticks, 0,
            "the spawn cadence defaults to zero"
        );
        assert_eq!(back.brick_wave_ticks, 0, "the brick wave defaults to zero");
        assert_eq!(back.nitro_ticks, 0, "the nitro is idle by default");
        assert_eq!(back.bricks.len(), 1, "the pre-wave brick parsed");
        assert_eq!(back.bricks[0].ghost_ticks, 0, "the brick reads back solid");
        assert!(back.left_paddle.buffs.is_empty(), "an empty inventory");
        assert!(back.right_paddle.buffs.is_empty(), "an empty inventory");
        assert_eq!(back.left_paddle.frozen_ticks, 0, "not frozen");
        assert_eq!(back.left_paddle.shield_ticks, 0, "the shield is down");
        assert!(!back.left_paddle.action_held, "the action button is up");
    }

    #[test]
    fn a_freeze_expires_and_the_paddle_moves_again() {
        // The freeze is a clock, not a life sentence: once it ages out the
        // paddle is free to move again (ADR 0020).
        let mut state = playing();
        state.right_paddle.frozen_ticks = FREEZE_TICKS;
        let y = state.right_paddle.y;
        let up = Input {
            up: true,
            down: false,
            action: false,
        };
        for _ in 0..FREEZE_TICKS + 1 {
            tick(&mut state, Input::neutral(), up);
        }
        assert_eq!(state.right_paddle.frozen_ticks, 0, "the freeze aged out");
        assert_ne!(state.right_paddle.y, y, "the paddle moves once free");
    }

    #[test]
    fn an_icicle_flying_left_freezes_the_left_paddle() {
        // The mirror of the rightward arrival: an icicle just right of the left
        // paddle's plane, flying left and aimed at the paddle's own height, so
        // the strike lands the freeze (ADR 0033).
        let mut state = playing();
        state.icicles.push(Icicle {
            pos: Vec2 {
                x: PADDLE_INSET + 0.1,
                y: state.left_paddle.y,
            },
            vel: Vec2 {
                x: -ICICLE_SPEED,
                y: 0.0,
            },
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(
            state.icicles.is_empty(),
            "the icicle arrived and was removed"
        );
        assert_eq!(
            state.left_paddle.frozen_ticks, FREEZE_TICKS,
            "the struck paddle is frozen for its duration"
        );
    }

    #[test]
    fn the_right_paddle_fires_an_icicle_that_flies_left() {
        // The spend path is symmetric: the right paddle's press fires an
        // icicle toward the left, the velocity sign pointing the other way
        // (ADR 0020).
        let mut state = playing();
        state.right_paddle.buffs = vec![BuffKind::Freeze];
        let press = Input {
            up: false,
            down: false,
            action: true,
        };
        tick(&mut state, Input::neutral(), press);
        assert_eq!(
            state.right_paddle.buffs.len(),
            0,
            "the press spent the buff"
        );
        assert_eq!(state.icicles.len(), 1, "the press fired an icicle");
        assert!(
            state.icicles[0].vel.x < 0.0,
            "the icicle flies left, toward the far paddle"
        );
    }

    #[test]
    fn a_buff_pickup_spawns_on_the_cadence() {
        // Usable buffs are rarer than power-ups, but they drop on a cadence of
        // their own (ADR 0020).
        let mut state = playing();
        state.buff_spawn_ticks = 1;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.buff_pickups.len(), 1, "the cadence spawns one");
        let pickup = state.buff_pickups[0];
        assert!(
            (SPAWN_X_MIN..=SPAWN_X_MAX).contains(&pickup.pos.x),
            "the spawn sits in the middle band"
        );
        assert!(
            (SPAWN_Y_MIN..=SPAWN_Y_MAX).contains(&pickup.pos.y),
            "the spawn sits in the middle band"
        );
        assert_eq!(pickup.ticks, POWERUP_LIFETIME_TICKS, "it starts full-lived");
    }

    #[test]
    fn the_buff_draw_reaches_every_kind() {
        // The spawn draw is uniform over the shelf: run it enough times that
        // every buff comes up, so a biased or unreachable kind would fail
        // (ADR 0023).
        let mut seed = 1u64;
        let mut seen = [false; 5];
        for _ in 0..500 {
            let index = match spawn_buff_kind(&mut seed) {
                BuffKind::Freeze => 0,
                BuffKind::Rapid => 1,
                BuffKind::Shield => 2,
                BuffKind::Nitro => 3,
                BuffKind::Fireball => 4,
            };
            seen[index] = true;
        }
        assert!(
            seen.iter().all(|&drawn| drawn),
            "the draw reaches all five buffs"
        );
    }

    #[test]
    fn the_power_up_draw_reaches_every_kind() {
        // The spawn draw is uniform over the shelf: run it enough times that
        // every power-up comes up, so a biased or unreachable kind would fail.
        // An off-by-one in the range would silently drop a kind with every
        // other gate green — this is the one that proves the draw reaches the
        // shelf's whole breadth, the debuff of ADR 0028 included.
        let mut seed = 1u64;
        let mut seen = [false; 11];
        for _ in 0..1100 {
            let index = match spawn_kind(&mut seed) {
                PowerUpKind::BallFaster => 0,
                PowerUpKind::PaddleLonger => 1,
                PowerUpKind::PaddleShorter => 2,
                PowerUpKind::PaddleFaster => 3,
                PowerUpKind::PaddleSlower => 4,
                PowerUpKind::ExtraBall => 5,
                PowerUpKind::Wall => 6,
                PowerUpKind::ToxicBall => 7,
                PowerUpKind::MagnetAttract => 8,
                PowerUpKind::MagnetRepel => 9,
                PowerUpKind::ControlsReversed => 10,
            };
            seen[index] = true;
        }
        assert!(
            seen.iter().all(|&drawn| drawn),
            "the draw reaches all eleven power-ups"
        );
    }

    #[test]
    fn a_spent_rapid_quickens_the_spender() {
        // The rapid buff, spent, grants the spender a short speed boost — its
        // own duration, shorter than the standard power-up window (ADR 0023).
        let mut state = playing();
        state.left_paddle.buffs = vec![BuffKind::Rapid];
        let press = Input {
            up: false,
            down: false,
            action: true,
        };
        tick(&mut state, press, Input::neutral());
        assert!(
            state.left_paddle.buffs.is_empty(),
            "the press spent the rapid"
        );
        let effect = state
            .left_paddle
            .effects
            .iter()
            .find(|effect| effect.kind == PowerUpKind::PaddleFaster);
        assert!(effect.is_some(), "the rapid granted a speed effect");
        assert_eq!(
            effect.unwrap().ticks,
            RAPID_TICKS,
            "the burst is the rapid's own duration"
        );
    }

    #[test]
    fn a_spent_shield_rises_for_its_duration() {
        // The shield buff, spent, raises the spender's shield for its window
        // (ADR 0023).
        let mut state = playing();
        state.left_paddle.buffs = vec![BuffKind::Shield];
        let press = Input {
            up: false,
            down: false,
            action: true,
        };
        tick(&mut state, press, Input::neutral());
        assert!(
            state.left_paddle.buffs.is_empty(),
            "the press spent the shield"
        );
        assert_eq!(
            state.left_paddle.shield_ticks, SHIELD_TICKS,
            "the shield is raised"
        );
    }

    #[test]
    fn a_shield_turns_the_power_ups_aside() {
        // A power-up docked at a shielded paddle's plane is turned aside: it is
        // removed and no effect lands (ADR 0023).
        let mut state = playing();
        state.left_paddle.shield_ticks = SHIELD_TICKS;
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::PaddleLonger,
            pos: Vec2 {
                x: PADDLE_INSET,
                y: state.left_paddle.y,
            },
            ticks: 100,
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(
            state.power_ups.is_empty(),
            "the shield turned the power-up aside"
        );
        assert!(state.left_paddle.effects.is_empty(), "no effect landed");
    }

    #[test]
    fn a_shielded_magnet_catch_deploys_nothing() {
        // The shield's scope includes the magnet power-ups: a shielded catch
        // turns them aside and deploys no floating magnet (ADR 0025).
        let mut state = playing();
        state.left_paddle.shield_ticks = SHIELD_TICKS;
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::MagnetRepel,
            pos: Vec2 {
                x: PADDLE_INSET,
                y: state.left_paddle.y,
            },
            ticks: POWERUP_LIFETIME_TICKS,
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(
            state.power_ups.is_empty(),
            "the shield turned the magnet aside"
        );
        assert!(state.magnets.is_empty(), "no magnet was deployed");
    }

    #[test]
    fn a_shield_does_not_turn_a_buff_pickup_aside() {
        // The shield turns aside the power-ups drifting toward the spender's
        // plane — but a buff pickup is not one of them: a shielded paddle still
        // catches it and banks it (ADR 0023).
        let mut state = playing();
        state.left_paddle.shield_ticks = SHIELD_TICKS;
        state.buff_pickups.push(BuffPickup {
            kind: BuffKind::Rapid,
            pos: Vec2 {
                x: PADDLE_INSET,
                y: state.left_paddle.y,
            },
            ticks: 100,
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(
            state.buff_pickups.is_empty(),
            "the shield did not turn the buff pickup aside"
        );
        assert_eq!(
            state.left_paddle.buffs,
            vec![BuffKind::Rapid],
            "the shielded paddle still caught the buff"
        );
    }

    #[test]
    fn a_shield_does_not_turn_a_ball_sprung_power_up_aside() {
        // The shield's ward is scoped to the power-ups a paddle springs: a
        // ball-sprung drop is not one of them, so a shielded paddle does not
        // turn it aside — the drop drifts on, untouched (ADR 0023).
        let mut state = playing();
        state.left_paddle.shield_ticks = SHIELD_TICKS;
        state.power_ups.push(PowerUp {
            kind: PowerUpKind::BallFaster,
            pos: Vec2 {
                x: PADDLE_INSET,
                y: state.left_paddle.y,
            },
            ticks: 100,
        });
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(
            state.power_ups.len(),
            1,
            "the shield did not turn the ball-sprung drop aside"
        );
        assert!(state.left_paddle.effects.is_empty(), "no effect landed");
    }

    #[test]
    fn the_nitro_hastens_the_balls_motion() {
        // With the nitro live the balls cover more ground per tick, while their
        // own velocity is untouched — the boost rides on the motion (ADR 0023).
        let mut plain = playing();
        plain.balls[0].pos = Vec2 {
            x: COURT_WIDTH / 2.0,
            y: COURT_HEIGHT / 2.0,
        };
        plain.balls[0].vel = Vec2 { x: 10.0, y: 0.0 };
        let mut boosted = plain.clone();
        boosted.nitro_ticks = NITRO_TICKS;
        tick(&mut plain, Input::neutral(), Input::neutral());
        tick(&mut boosted, Input::neutral(), Input::neutral());
        let plain_dx = plain.balls[0].pos.x - COURT_WIDTH / 2.0;
        let boosted_dx = boosted.balls[0].pos.x - COURT_WIDTH / 2.0;
        assert!(boosted_dx > plain_dx, "the nitro carries the ball farther");
        assert_eq!(
            boosted.balls[0].vel.x, plain.balls[0].vel.x,
            "the nitro leaves the ball's own velocity alone"
        );
    }

    #[test]
    fn a_spent_nitro_is_live_then_ages() {
        // The nitro, spent, is live for its short window and then counts down
        // (ADR 0023).
        let mut state = playing();
        state.left_paddle.buffs = vec![BuffKind::Nitro];
        let press = Input {
            up: false,
            down: false,
            action: true,
        };
        tick(&mut state, press, Input::neutral());
        assert!(
            state.nitro_ticks > 0,
            "the spent nitro is live for its window"
        );
        for _ in 0..NITRO_TICKS {
            tick(&mut state, Input::neutral(), Input::neutral());
        }
        assert_eq!(state.nitro_ticks, 0, "the nitro aged out");
    }

    #[test]
    fn the_nitro_clamps_to_the_speed_ceiling() {
        // The nitro's boost is clamped to the speed ceiling, so a fast ball does
        // not fly faster than the court allows even mid-burst (ADR 0023).
        let mut state = playing();
        state.nitro_ticks = NITRO_TICKS;
        // A ball already moving fast: the nitro would carry its motion past the
        // ceiling, but the clamp holds it back.
        state.balls[0].pos = Vec2 {
            x: COURT_WIDTH / 2.0,
            y: COURT_HEIGHT / 2.0,
        };
        state.balls[0].vel = Vec2 { x: 30.0, y: 0.0 };
        tick(&mut state, Input::neutral(), Input::neutral());
        let dt = 1.0 / f64::from(TICK_RATE);
        let moved = state.balls[0].pos.x - COURT_WIDTH / 2.0;
        assert!(
            moved > state.balls[0].vel.x * dt,
            "the nitro carries the ball farther than its own velocity"
        );
        assert!(
            moved <= state.config.max_ball_speed * dt + 1e-9,
            "the nitro holds the ball to the speed ceiling"
        );
    }

    #[test]
    fn a_spent_fireball_wins_the_point_on_landing() {
        // The fireball, spent, flies toward the far paddle; on landing it wins
        // the point for its spender — the far side loses it (ADR 0023).
        let mut state = playing();
        state.left_paddle.buffs = vec![BuffKind::Fireball];
        let press = Input {
            up: false,
            down: false,
            action: true,
        };
        tick(&mut state, press, Input::neutral());
        assert!(
            state.left_paddle.buffs.is_empty(),
            "the press spent the fireball"
        );
        assert_eq!(state.fireballs.len(), 1, "the press fired a fireball");
        assert!(
            state.fireballs[0].vel.x > 0.0,
            "it flies right, toward the far paddle"
        );
        // Carry it to the far plane: it lands and the right side loses.
        state.fireballs[0].pos.x = COURT_WIDTH - PADDLE_INSET - 0.1;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(state.fireballs.is_empty(), "the fireball arrived");
        assert_eq!(state.score.left, 1, "the spender scored");
        assert_eq!(state.score.right, 0, "the far side lost the point");
    }

    #[test]
    fn a_fireball_flying_left_wins_the_point_for_the_right() {
        // The mirror of the rightward landing: the right paddle's fireball flies
        // left and wins the point for the right when it lands (ADR 0023).
        let mut state = playing();
        state.right_paddle.buffs = vec![BuffKind::Fireball];
        let press = Input {
            up: false,
            down: false,
            action: true,
        };
        tick(&mut state, Input::neutral(), press);
        assert_eq!(state.fireballs.len(), 1, "the press fired a fireball");
        assert!(
            state.fireballs[0].vel.x < 0.0,
            "it flies left, toward the far paddle"
        );
        state.fireballs[0].pos.x = PADDLE_INSET + 0.1;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(state.fireballs.is_empty(), "the fireball arrived");
        assert_eq!(state.score.right, 1, "the spender scored");
        assert_eq!(state.score.left, 0, "the far side lost the point");
    }

    #[test]
    fn a_fireball_that_misses_the_paddle_spends_itself_on_the_plane() {
        // A dodge beats the shot: the far paddle has vacated the fireball's
        // height, so the arriving fireball finds the plane empty and spends
        // itself — the point is not won (ADR 0033).
        let mut state = playing();
        state.left_paddle.buffs = vec![BuffKind::Fireball];
        state.right_paddle.y = 3.0; // the target has dodged out of the path
        let press = Input {
            up: false,
            down: false,
            action: true,
        };
        tick(&mut state, press, Input::neutral());
        // Carry it to the far plane: it lands, finds the paddle gone, and is
        // removed with no point.
        state.fireballs[0].pos.x = COURT_WIDTH - PADDLE_INSET - 0.1;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(state.fireballs.is_empty(), "the fireball arrived");
        assert_eq!(state.score.left, 0, "the miss won no point");
        assert_eq!(state.score.right, 0, "the far side lost nothing");
    }

    #[test]
    fn the_bank_is_first_in_first_out() {
        // The spend is FIFO: the oldest buff is spent first, whatever its kind.
        // A bank of [rapid, freeze] spends the rapid and keeps the freeze (ADR
        // 0023).
        let mut state = playing();
        state.left_paddle.buffs = vec![BuffKind::Rapid, BuffKind::Freeze];
        let press = Input {
            up: false,
            down: false,
            action: true,
        };
        tick(&mut state, press, Input::neutral());
        assert_eq!(
            state.left_paddle.buffs,
            vec![BuffKind::Freeze],
            "the rapid went first"
        );
        assert!(
            state.icicles.is_empty(),
            "spending the rapid fired no icicle"
        );
        assert!(
            state
                .left_paddle
                .effects
                .iter()
                .any(|effect| effect.kind == PowerUpKind::PaddleFaster),
            "the rapid quickened the paddle"
        );
    }

    #[test]
    fn a_spent_fireball_can_win_the_match() {
        // A fireball that lands with its spender one point from victory ends the
        // match for them: the fireball wins a point, and a point can be the last
        // one (ADR 0023).
        let mut state = playing();
        state.score.left = WINNING_SCORE - 1;
        state.left_paddle.buffs = vec![BuffKind::Fireball];
        let press = Input {
            up: false,
            down: false,
            action: true,
        };
        tick(&mut state, press, Input::neutral());
        assert_eq!(state.fireballs.len(), 1, "the press fired a fireball");
        // Carry it to the far plane: it lands and wins the match.
        state.fireballs[0].pos.x = COURT_WIDTH - PADDLE_INSET - 0.1;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(
            state.status,
            MatchStatus::Finished,
            "the fireball ended the match"
        );
        assert_eq!(
            state.score.left, WINNING_SCORE,
            "the spender reached the winning score"
        );
    }

    #[test]
    fn a_winning_fireball_does_not_score_a_second_time() {
        // A fireball that lands on the very tick the last ball exits must not
        // award the point twice: the fireball decides the match, and the ball
        // still crossing the line is cleared with it rather than scoring again
        // (ADR 0023).
        let mut state = playing();
        state.score.left = WINNING_SCORE - 1;
        state.left_paddle.buffs = vec![BuffKind::Fireball];
        let press = Input {
            up: false,
            down: false,
            action: true,
        };
        tick(&mut state, press, Input::neutral());
        assert_eq!(state.fireballs.len(), 1, "the press fired a fireball");
        // The ball, a stride from the left wall and off the paddle's line, flies
        // left and would cross it on the landing tick.
        state.balls[0].pos = Vec2 { x: 0.2, y: 2.0 };
        state.balls[0].vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        // Carry the fireball to the far plane: it lands on that same tick.
        state.fireballs[0].pos.x = COURT_WIDTH - PADDLE_INSET - 0.1;
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(
            state.status,
            MatchStatus::Finished,
            "the fireball ended the match"
        );
        assert_eq!(
            state.score.left, WINNING_SCORE,
            "the fireball scored the winning point"
        );
        assert_eq!(
            state.score.right, 0,
            "the exiting ball scored no second point"
        );
    }
}

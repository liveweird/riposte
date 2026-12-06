//! The simulation: world constants, constructors, and the fixed-timestep tick.
//!
//! Pure and deterministic: [`tick`] maps `(state, inputs)` to the next state with
//! no I/O and no wall clock.

use crate::input::Input;
use crate::state::{Ball, GameState, MatchStatus, Paddle, Score, Vec2};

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
/// (0.75 s at the tick rate): long enough for the conceding player to
/// reposition, short enough to keep the rhythm.
pub const SERVE_DELAY_TICKS: u32 = 45;

impl GameState {
    /// A fresh match in [`MatchStatus::Waiting`], ball and paddles centred.
    #[must_use]
    pub fn new() -> Self {
        Self {
            tick: 0,
            status: MatchStatus::Waiting,
            ball: Ball {
                pos: Vec2 {
                    x: COURT_WIDTH / 2.0,
                    y: COURT_HEIGHT / 2.0,
                },
                vel: Vec2 { x: 0.0, y: 0.0 },
            },
            left_paddle: Paddle {
                y: COURT_HEIGHT / 2.0,
            },
            right_paddle: Paddle {
                y: COURT_HEIGHT / 2.0,
            },
            score: Score { left: 0, right: 0 },
            serve_ticks: 0,
            serve_right: true,
        }
    }

    /// Serve the ball toward `serve_right` and begin play.
    ///
    /// Play begins immediately — the serve delay only follows a point.
    pub fn start(&mut self, serve_right: bool) {
        self.serve_right = serve_right;
        self.serve_ticks = 0;
        let dir = if serve_right { 1.0 } else { -1.0 };
        self.ball.vel = Vec2 {
            x: dir * BALL_SPEED,
            y: 0.0,
        };
        self.status = MatchStatus::Playing;
    }
}

impl Default for GameState {
    fn default() -> Self {
        Self::new()
    }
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
    move_paddle(&mut state.left_paddle, left, dt);
    move_paddle(&mut state.right_paddle, right, dt);
    if state.serve_ticks > 0 {
        state.serve_ticks -= 1;
        if state.serve_ticks == 0 {
            serve(state);
        }
    } else {
        move_ball(state, dt);
    }
}

/// Set the ball in motion toward the side recorded in the state.
fn serve(state: &mut GameState) {
    let dir = if state.serve_right { 1.0 } else { -1.0 };
    state.ball.vel = Vec2 {
        x: dir * BALL_SPEED,
        y: 0.0,
    };
}

fn move_paddle(paddle: &mut Paddle, input: Input, dt: f64) {
    let direction = i8::from(input.up) - i8::from(input.down);
    let half = PADDLE_HEIGHT / 2.0;
    paddle.y =
        (paddle.y + f64::from(direction) * PADDLE_SPEED * dt).clamp(half, COURT_HEIGHT - half);
}

fn move_ball(state: &mut GameState, dt: f64) {
    state.ball.pos.x += state.ball.vel.x * dt;
    state.ball.pos.y += state.ball.vel.y * dt;
    bounce_walls(state);
    bounce_paddles(state);
    check_score(state);
}

fn bounce_walls(state: &mut GameState) {
    if state.ball.pos.y - BALL_RADIUS < 0.0 {
        state.ball.pos.y = BALL_RADIUS;
        state.ball.vel.y = -state.ball.vel.y;
    } else if state.ball.pos.y + BALL_RADIUS > COURT_HEIGHT {
        state.ball.pos.y = COURT_HEIGHT - BALL_RADIUS;
        state.ball.vel.y = -state.ball.vel.y;
    }
}

fn bounce_paddles(state: &mut GameState) {
    // Left paddle: the ball travelling left has reached its plane.
    if state.ball.vel.x < 0.0
        && state.ball.pos.x - BALL_RADIUS <= PADDLE_INSET
        && within_paddle(state.ball.pos.y, state.left_paddle.y)
    {
        state.ball.pos.x = PADDLE_INSET + BALL_RADIUS;
        rebound(state, state.left_paddle.y, 1.0);
    }
    // Right paddle: the ball travelling right has reached its plane.
    if state.ball.vel.x > 0.0
        && state.ball.pos.x + BALL_RADIUS >= COURT_WIDTH - PADDLE_INSET
        && within_paddle(state.ball.pos.y, state.right_paddle.y)
    {
        state.ball.pos.x = COURT_WIDTH - PADDLE_INSET - BALL_RADIUS;
        rebound(state, state.right_paddle.y, -1.0);
    }
}

fn within_paddle(ball_y: f64, paddle_y: f64) -> bool {
    let half = PADDLE_HEIGHT / 2.0;
    ball_y >= paddle_y - half && ball_y <= paddle_y + half
}

/// Reflect the ball off a paddle, angling the rebound by how off-centre the hit
/// was and accelerating the rally.
fn rebound(state: &mut GameState, paddle_y: f64, direction: f64) {
    let offset = ((state.ball.pos.y - paddle_y) / (PADDLE_HEIGHT / 2.0)).clamp(-1.0, 1.0);
    let base = state.ball.vel.x.hypot(state.ball.vel.y);
    let speed = (base + SPEED_INCREMENT).min(MAX_BALL_SPEED);
    let angle = offset * MAX_REBOUND_ANGLE;
    state.ball.vel = Vec2 {
        x: direction * speed * angle.cos(),
        y: speed * angle.sin(),
    };
}

fn check_score(state: &mut GameState) {
    if state.ball.pos.x < 0.0 {
        award(state, true);
    } else if state.ball.pos.x > COURT_WIDTH {
        award(state, false);
    }
}

/// Credit a point, end the match if it is won, otherwise reset the ball to
/// centre and schedule a serve toward the player who conceded the point.
fn award(state: &mut GameState, right_scored: bool) {
    if right_scored {
        state.score.right += 1;
    } else {
        state.score.left += 1;
    }
    if state.score.left >= WINNING_SCORE || state.score.right >= WINNING_SCORE {
        state.status = MatchStatus::Finished;
        state.ball.vel = Vec2 { x: 0.0, y: 0.0 };
        return;
    }
    state.ball.pos = Vec2 {
        x: COURT_WIDTH / 2.0,
        y: COURT_HEIGHT / 2.0,
    };
    state.ball.vel = Vec2 { x: 0.0, y: 0.0 };
    state.serve_right = !right_scored;
    state.serve_ticks = SERVE_DELAY_TICKS;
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
                },
                Input::neutral(),
            );
        }
        let top = COURT_HEIGHT - PADDLE_HEIGHT / 2.0;
        assert!((state.left_paddle.y - top).abs() < 1e-9);
    }

    #[test]
    fn ball_bounces_off_the_top_wall() {
        let mut state = playing();
        state.ball.pos = Vec2 {
            x: COURT_WIDTH / 2.0,
            y: COURT_HEIGHT - BALL_RADIUS - 0.01,
        };
        state.ball.vel = Vec2 {
            x: 0.0,
            y: BALL_SPEED,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(state.ball.vel.y < 0.0);
    }

    #[test]
    fn off_centre_hit_rebounds_at_an_angle_and_accelerates() {
        let mut state = playing();
        state.left_paddle.y = COURT_HEIGHT / 2.0;
        state.ball.pos = Vec2 {
            x: PADDLE_INSET + BALL_RADIUS + 0.01,
            y: COURT_HEIGHT / 2.0 + 1.0,
        };
        state.ball.vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert!(state.ball.vel.x > 0.0, "ball must rebound to the right");
        assert!(state.ball.vel.y > 0.0, "off-centre hit deflects upward");
        let speed = state.ball.vel.x.hypot(state.ball.vel.y);
        assert!(speed > BALL_SPEED, "rally accelerates");
    }

    #[test]
    fn ball_past_the_left_edge_scores_for_right() {
        let mut state = playing();
        state.ball.pos = Vec2 { x: -0.1, y: 1.0 };
        state.ball.vel = Vec2 {
            x: -BALL_SPEED,
            y: 0.0,
        };
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.score.right, 1);
        assert_eq!(state.status, MatchStatus::Playing);
        assert_eq!(state.ball.pos.x, COURT_WIDTH / 2.0, "ball resets to centre");
        assert_eq!(
            state.serve_ticks, SERVE_DELAY_TICKS,
            "a serve is scheduled after the point"
        );
    }

    #[test]
    fn a_point_holds_the_ball_then_serves_toward_the_conceder() {
        let mut state = playing();
        // Right scores: the ball has passed the left edge.
        state.ball.pos = Vec2 { x: -0.1, y: 1.0 };
        state.ball.vel = Vec2 {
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
            assert_eq!(state.ball.vel, Vec2 { x: 0.0, y: 0.0 }, "the ball is held");
            assert_eq!(state.ball.pos.x, COURT_WIDTH / 2.0, "the ball waits");
        }
        // The final tick of the countdown serves.
        tick(&mut state, Input::neutral(), Input::neutral());
        assert_eq!(state.serve_ticks, 0);
        assert_eq!(state.ball.vel.x, -BALL_SPEED, "served toward the conceder");
        assert_eq!(state.ball.vel.y, 0.0);
    }

    #[test]
    fn paddles_keep_moving_during_the_serve_delay() {
        let mut state = playing();
        state.ball.pos = Vec2 { x: -0.1, y: 1.0 };
        state.ball.vel = Vec2 {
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
            },
            Input::neutral(),
        );
        assert!(
            state.left_paddle.y > before,
            "paddles move during the delay"
        );
        assert_eq!(state.ball.vel.y, 0.0, "the ball is still held");
    }

    #[test]
    fn the_match_starts_without_a_delay() {
        let mut state = GameState::new();
        state.start(true);
        assert_eq!(state.serve_ticks, 0, "play begins immediately");
        assert!(state.ball.vel.x > 0.0);
    }

    #[test]
    fn match_finishes_at_the_winning_score() {
        let mut state = playing();
        state.score.right = WINNING_SCORE - 1;
        state.ball.pos = Vec2 { x: -0.1, y: 1.0 };
        state.ball.vel = Vec2 {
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
}

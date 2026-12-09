//! Regenerate `web/src/sim-constants.ts` from the simulation core (Tenet 1).
//!
//! The client renders with the same constants the simulation ticks with, so
//! they travel as generated code rather than a hand-kept mirror. Run via
//! `make contract`; CI fails if regenerating them changes the file.

use riposte_core::sim::{
    BALL_RADIUS, BALL_SPEED, BRICK_CAP, BRICK_GHOST_TICKS, BRICK_WAVE_TICKS, COURT_HEIGHT,
    COURT_WIDTH, EFFECT_TICKS, MAGNET_FORCE, MAGNET_RANGE, MAX_BALL_SPEED, MAX_POWER_UPS,
    PADDLE_HEIGHT, PADDLE_INSET, PADDLE_POWERUP_DRIFT_SPEED, POWERUP_LIFETIME_TICKS,
    POWERUP_RADIUS, SERVE_DELAY_TICKS, SPAWN_MAX_TICKS, SPAWN_MIN_TICKS, SPEED_INCREMENT,
    SPIN_STRENGTH_DEFAULT, TICK_RATE, TOXIC_LIFETIME_TICKS, WALL_BEHIND, WINNING_SCORE,
};

/// Written above the generated values so the file never looks hand-maintained.
const HEADER: &str = "// GENERATED FROM RUST — DO NOT EDIT.\n// Source: crates/riposte-core/src/sim.rs. Regenerate with: make contract\n\n";

fn main() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../web/src/sim-constants.ts"
    );
    let mut out = String::from(HEADER);
    for (name, value) in [
        ("TICK_RATE", TICK_RATE.to_string()),
        ("COURT_WIDTH", COURT_WIDTH.to_string()),
        ("COURT_HEIGHT", COURT_HEIGHT.to_string()),
        ("PADDLE_HEIGHT", PADDLE_HEIGHT.to_string()),
        ("PADDLE_INSET", PADDLE_INSET.to_string()),
        ("BALL_RADIUS", BALL_RADIUS.to_string()),
        ("BALL_SPEED", BALL_SPEED.to_string()),
        ("POWERUP_RADIUS", POWERUP_RADIUS.to_string()),
        ("WALL_BEHIND", WALL_BEHIND.to_string()),
        // The magnet's reach: the renderer builds the field disc at this
        // radius and scales it to the config's reach, so it travels with the
        // other court constants (ADR 0017, ADR 0029).
        ("MAGNET_RANGE", MAGNET_RANGE.to_string()),
        // The magnet's force, a match-config knob (ADR 0025, ADR 0029): the
        // client's Settings panel derives its default from this, never from a
        // hand-kept mirror.
        ("MAGNET_FORCE", MAGNET_FORCE.to_string()),
        ("MAX_BALL_SPEED", MAX_BALL_SPEED.to_string()),
        (
            "PADDLE_POWERUP_DRIFT_SPEED",
            PADDLE_POWERUP_DRIFT_SPEED.to_string(),
        ),
        // The rules a match can be configured with (ADR 0014): the client
        // builds a MatchConfig from these, never from hand-kept mirrors.
        ("WINNING_SCORE", WINNING_SCORE.to_string()),
        ("SPEED_INCREMENT", SPEED_INCREMENT.to_string()),
        ("SERVE_DELAY_TICKS", SERVE_DELAY_TICKS.to_string()),
        ("SPAWN_MIN_TICKS", SPAWN_MIN_TICKS.to_string()),
        ("SPAWN_MAX_TICKS", SPAWN_MAX_TICKS.to_string()),
        ("MAX_POWER_UPS", MAX_POWER_UPS.to_string()),
        ("POWERUP_LIFETIME_TICKS", POWERUP_LIFETIME_TICKS.to_string()),
        ("EFFECT_TICKS", EFFECT_TICKS.to_string()),
        ("TOXIC_LIFETIME_TICKS", TOXIC_LIFETIME_TICKS.to_string()),
        // The base feel of the spin knob (ADR 0019): the client's Settings
        // panel derives its default from this, never from a hand-kept mirror.
        ("SPIN_STRENGTH_DEFAULT", SPIN_STRENGTH_DEFAULT.to_string()),
        // The bricks' standing tuning, match-config knobs (ADR 0026,
        // ADR 0029): the client's Settings panel derives its defaults from
        // these, never from hand-kept mirrors.
        ("BRICK_WAVE_TICKS", BRICK_WAVE_TICKS.to_string()),
        ("BRICK_CAP", BRICK_CAP.to_string()),
        ("BRICK_GHOST_TICKS", BRICK_GHOST_TICKS.to_string()),
    ] {
        out.push_str(&format!("export const {name} = {value};\n"));
    }
    std::fs::write(path, out).expect("write the generated constants from the repo root");
    println!("constants written to web/src/sim-constants.ts");
}

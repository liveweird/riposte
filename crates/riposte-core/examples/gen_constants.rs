//! Regenerate `web/src/sim-constants.ts` from the simulation core (Tenet 1).
//!
//! The client renders with the same constants the simulation ticks with, so
//! they travel as generated code rather than a hand-kept mirror. Run via
//! `make contract`; CI fails if regenerating them changes the file.

use riposte_core::sim::{
    BALL_RADIUS, BALL_SPEED, COURT_HEIGHT, COURT_WIDTH, MAX_BALL_SPEED, PADDLE_HEIGHT,
    PADDLE_INSET, PADDLE_POWERUP_DRIFT_SPEED, POWERUP_RADIUS, TICK_RATE, WALL_BEHIND,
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
        ("MAX_BALL_SPEED", MAX_BALL_SPEED.to_string()),
        (
            "PADDLE_POWERUP_DRIFT_SPEED",
            PADDLE_POWERUP_DRIFT_SPEED.to_string(),
        ),
    ] {
        out.push_str(&format!("export const {name} = {value};\n"));
    }
    std::fs::write(path, out).expect("write the generated constants from the repo root");
    println!("constants written to web/src/sim-constants.ts");
}

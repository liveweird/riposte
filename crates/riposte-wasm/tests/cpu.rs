//! CPU facade tests: the vs-CPU surface the browser drives, exercised natively.
//!
//! These run on the host (no wasm runtime needed) and lock the properties the
//! client depends on: the match lifecycle matches the local `Game` facade's,
//! and the CPU policy actually plays. The policy's own mechanics are unit
//! tested in `riposte-core`.

use riposte_wasm::{CpuGame, Difficulty};

fn parse(json: &str) -> serde_json::Value {
    serde_json::from_str(json).expect("state_json must be valid JSON")
}

#[test]
fn a_cpu_match_runs_to_completion_with_the_cpu_outplaying_a_parked_human() {
    // A parked human (neutral input) against the CPU: the CPU returns the
    // ball, a parked paddle cannot cover the angled returns, and the match
    // finishes. Deterministic: the seed fixes the CPU's aim error.
    let mut game = CpuGame::new(Difficulty::Medium, 7);
    game.start(false); // serve toward the human
    let mut ticks = 0;
    loop {
        game.tick(false, false);
        ticks += 1;
        let value = parse(&game.state_json());
        if value["status"].as_str() == Some("Finished") {
            assert!(
                value["score"]["right"].as_u64().expect("number")
                    > value["score"]["left"].as_u64().expect("number"),
                "the CPU outplays a parked human"
            );
            return;
        }
        assert!(ticks < 60 * 60 * 10, "match must finish");
    }
}

#[test]
fn the_same_seed_and_inputs_replay_the_same_match() {
    let run = || {
        let mut game = CpuGame::new(Difficulty::Hard, 99);
        game.start(true);
        for i in 0..300 {
            // A scripted human: alternate up and down to exercise the input
            // path.
            game.tick(i % 30 < 15, i % 30 >= 15);
        }
        game.state_json()
    };
    assert_eq!(run(), run(), "the same seed replays the same match");
}

#[test]
fn the_human_input_drives_the_left_paddle() {
    let mut game = CpuGame::new(Difficulty::Medium, 3);
    game.start(true);
    for _ in 0..30 {
        game.tick(true, false);
    }
    let value = parse(&game.state_json());
    assert!(
        value["left_paddle"]["y"].as_f64().expect("number") > 9.0,
        "the human's input moves the left paddle"
    );
}

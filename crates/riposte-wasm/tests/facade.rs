//! Facade tests: the WASM surface the browser drives, exercised natively.
//!
//! These run on the host (no wasm runtime needed) and lock the contract the
//! client depends on: `state_json` is shaped exactly like the server's
//! `snapshot` payload, and the match lifecycle matches the authoritative
//! server's. The simulation rules themselves are tested in `riposte-core`.

use riposte_wasm::Game;

fn parse(json: &str) -> serde_json::Value {
    serde_json::from_str(json).expect("state_json must be valid JSON")
}

fn number(value: &serde_json::Value, path: &[&str]) -> f64 {
    let mut node = value;
    for key in path {
        node = &node[key];
    }
    node.as_f64().expect("expected a number")
}

#[test]
fn a_fresh_game_is_waiting_and_centred() {
    let value = parse(&Game::new().state_json());
    assert_eq!(value["status"].as_str(), Some("Waiting"));
    assert_eq!(value["tick"], 0);
    assert_eq!(value["score"]["left"], 0);
    assert_eq!(value["score"]["right"], 0);
    let x = value["balls"][0]["pos"]["x"]
        .as_f64()
        .expect("the ball's x is a number");
    assert!((x - 16.0).abs() < 1e-9);
}

#[test]
fn ticking_before_start_is_a_no_op() {
    let mut game = Game::new();
    game.tick(true, true, false, true, true, false);
    let value = parse(&game.state_json());
    assert_eq!(value["tick"], 0);
    assert_eq!(value["status"].as_str(), Some("Waiting"));
}

#[test]
fn state_json_matches_the_server_snapshot_shape() {
    // The client draws online and hotseat matches with one renderer, so the
    // field names must match the protocol's snapshot exactly.
    let value = parse(&Game::new().state_json());
    let mut keys: Vec<&str> = value
        .as_object()
        .expect("state must be a JSON object")
        .keys()
        .map(String::as_str)
        .collect();
    keys.sort_unstable();
    assert_eq!(
        keys,
        [
            "balls",
            "brick_wave_ticks",
            "bricks",
            "buff_pickups",
            "buff_spawn_ticks",
            "config",
            "fireballs",
            "icicles",
            "left_paddle",
            "magnets",
            "nitro_ticks",
            "power_ups",
            "right_paddle",
            "score",
            "serve_right",
            "serve_ticks",
            "spawn_rng",
            "spawn_ticks",
            "status",
            "tick"
        ]
    );
    assert!(value["balls"].is_array());
    assert!(value["balls"][0]["pos"].is_object());
    assert!(value["balls"][0]["vel"].is_object());
    assert!(value["balls"][0]["toxic_ticks"].is_number());
    assert!(value["balls"][0]["spin"].is_number());
    assert!(value["bricks"].is_array());
    assert!(value["brick_wave_ticks"].is_number());
    assert!(value["left_paddle"]["y"].is_number());
    assert!(value["left_paddle"]["height"].is_number());
    assert!(value["left_paddle"]["effects"].is_array());
    assert!(value["left_paddle"]["buffs"].is_array());
    assert!(value["left_paddle"]["frozen_ticks"].is_number());
    assert!(value["left_paddle"]["action_held"].is_boolean());
    assert!(value["left_paddle"]["shield_ticks"].is_number());
    assert!(value["right_paddle"]["y"].is_number());
    assert!(value["power_ups"].is_array());
    // The buff court rides with the state (ADR 0020, ADR 0023).
    assert!(value["icicles"].is_array());
    assert!(value["fireballs"].is_array());
    assert!(value["buff_pickups"].is_array());
    assert!(value["nitro_ticks"].is_number());
    // The floating magnets ride with the state (ADR 0025).
    assert!(value["magnets"].is_array());
    // The rules ride with the state (ADR 0014).
    assert!(value["config"]["winning_score"].is_number());
    assert!(value["config"]["ball_speed"].is_number());
}

#[test]
fn with_config_plays_the_match_by_the_clients_rules() {
    // The config travels as JSON shaped exactly like the generated type; a
    // malformed config is an error, never a panic.
    let config = serde_json::json!({
        "winning_score": 3,
        "ball_speed": 24.0,
        "speed_increment": 1.0,
        "max_ball_speed": 40.0,
        "serve_delay_ticks": 45,
        "spawn_min_ticks": 360,
        "spawn_max_ticks": 540,
        "max_power_ups": 2,
        "power_up_lifetime_ticks": 720,
        "effect_ticks": 480,
        "toxic_lifetime_ticks": 600,
        "spin_strength": 1.0,
    });
    let game = Game::with_config(&config.to_string(), 7).expect("a valid config");
    let value = parse(&game.state_json());
    assert_eq!(value["config"]["winning_score"], 3);
    // The config names none of the magnets' and bricks' knobs, so the wire
    // defaults fold them to the standing tuning (ADR 0029): the fold is
    // asserted, not just assumed to parse.
    assert_eq!(value["config"]["magnet_range"].as_f64(), Some(6.0));
    assert_eq!(value["config"]["magnet_force"].as_f64(), Some(15.0));
    assert_eq!(value["config"]["brick_wave_ticks"], 240);
    assert_eq!(value["config"]["brick_cap"], 12);
    assert_eq!(value["config"]["brick_ghost_ticks"], 36);
    assert!(
        Game::with_config("not json", 7).is_err(),
        "a malformed config is an error"
    );
}

#[test]
fn start_serves_right_and_ticks_advance_the_simulation() {
    let mut game = Game::new();
    game.start(true);
    let value = parse(&game.state_json());
    assert_eq!(value["status"].as_str(), Some("Playing"));
    let vx = value["balls"][0]["vel"]["x"]
        .as_f64()
        .expect("the ball's velocity is a number");
    assert!(vx > 0.0, "serves right");
    for _ in 0..60 {
        game.tick(false, false, false, false, false, false);
    }
    let value = parse(&game.state_json());
    assert_eq!(value["tick"], 60);
    // One second of play: the ball has travelled and bounced off the right
    // paddle, but is still right of centre.
    let x = value["balls"][0]["pos"]["x"]
        .as_f64()
        .expect("the ball's x is a number");
    assert!(x > 16.0);
}

#[test]
fn inputs_move_both_paddles() {
    let mut game = Game::new();
    game.start(true);
    for _ in 0..30 {
        game.tick(true, false, false, true, false, false);
    }
    let value = parse(&game.state_json());
    assert!(number(&value, &["left_paddle", "y"]) > 9.0);
    assert!(number(&value, &["right_paddle", "y"]) > 9.0);
}

#[test]
fn the_action_button_spends_a_buff_through_the_facade() {
    // The facade has no buff setter, so a held buff arrives via a reconciled
    // snapshot. Pressing the action button must reach the sim through the new
    // sixth parameter: the buff is spent and an icicle fires (ADR 0020).
    let mut game = Game::new();
    game.start(true);
    let mut value = parse(&game.state_json());
    value["left_paddle"]["buffs"] = serde_json::json!(["freeze"]);
    let json = serde_json::to_string(&value).expect("serialize");
    assert!(game.reconcile(&json), "the snapshot must reconcile");
    // Left paddle presses the action button; the right paddle is neutral.
    game.tick(false, false, true, false, false, false);
    let value = parse(&game.state_json());
    assert!(
        value["left_paddle"]["buffs"]
            .as_array()
            .expect("an array")
            .is_empty(),
        "the buff was spent"
    );
    assert!(
        !value["icicles"].as_array().expect("an array").is_empty(),
        "the icicle fired"
    );
}

#[test]
fn reconcile_reanchors_to_the_authoritative_state() {
    // Drive a match away from its initial state, then re-anchor a fresh game
    // to that state: the client's prediction reconciles with the server this
    // way, with no drift.
    let mut authoritative = Game::new();
    authoritative.start(true);
    for _ in 0..30 {
        authoritative.tick(true, false, false, false, false, false);
    }
    let json = authoritative.state_json();

    let mut local = Game::new();
    assert!(local.reconcile(&json), "a server snapshot must reconcile");
    assert_eq!(local.state_json(), json);
    // The re-anchored game keeps simulating from the authoritative state.
    local.tick(false, false, false, false, false, false);
    assert_ne!(local.state_json(), json);
}

#[test]
fn reconcile_rejects_malformed_state_and_leaves_the_game_untouched() {
    let mut game = Game::new();
    let before = game.state_json();
    assert!(!game.reconcile("not json"));
    assert_eq!(
        game.state_json(),
        before,
        "a rejected snapshot changes nothing"
    );
}

#[test]
fn a_deterministic_match_reaches_finished() {
    // Park the left paddle at the top: every serve it concedes passes it by,
    // so the right player runs away with the match. The sim has no RNG, so
    // this is fully deterministic.
    let mut game = Game::new();
    game.start(true);
    let mut ticks = 0;
    loop {
        game.tick(true, false, false, false, false, false);
        ticks += 1;
        let value = parse(&game.state_json());
        if value["status"].as_str() == Some("Finished") {
            assert_eq!(value["score"]["right"], 11);
            assert_eq!(value["score"]["left"], 0);
            return;
        }
        assert!(ticks < 60 * 60 * 10, "match must finish");
    }
}

#[test]
fn with_seed_replays_the_same_match() {
    // The same seed replays the same match — power-up spawns included — while
    // a different seed diverges. This is what lets the hotseat seed from
    // `Math.random` and still keep a match replayable.
    let run = |seed: u64| {
        let mut game = Game::with_seed(seed);
        game.start(true);
        for _ in 0..600 {
            game.tick(false, false, false, false, false, false);
        }
        game.state_json()
    };
    assert_eq!(run(7), run(7), "the same seed replays");
    assert_ne!(run(7), run(8), "a different seed diverges");
}

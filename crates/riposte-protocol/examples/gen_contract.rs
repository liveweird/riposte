//! Regenerate `web/src/protocol.ts` from the Rust contract (Tenet 1).
//!
//! The TypeScript types are generated from the same Rust structs and enums
//! that travel over the wire, so client and server cannot drift. Run via
//! `make contract`; CI fails if regenerating the committed file changes it.

use riposte_core::Difficulty;
use riposte_core::state::{
    ActiveEffect, Ball, Brick, BuffKind, BuffPickup, Fireball, GameState, Icicle, Magnet,
    MatchConfig, MatchStatus, Paddle, PowerUp, PowerUpKind, Score, Vec2,
};
use riposte_protocol::{ClientMessage, ServerMessage};
use ts_rs::{Config, TS};

/// Written above the generated types so the file never looks hand-maintained.
const HEADER: &str = "// GENERATED FROM RUST — DO NOT EDIT.\n// Source: crates/riposte-core/src/{state,cpu}.rs and\n// crates/riposte-protocol/src/lib.rs. Regenerate with: make contract\n\n";

fn main() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../web/src/protocol.ts");
    // serde_json puts integers on the wire as JSON numbers, and the only
    // large integers in the contract (tick counters, the ping clock) stay
    // far below 2^53 — so they bind to `number`, not ts-rs's default
    // `bigint`, which would misdescribe the wire format.
    let cfg = Config::new().with_large_int("number");
    let mut out = String::from(HEADER);
    // `decl` yields just each type's declaration — no per-file headers or
    // cross-file imports, which is what a single-file contract needs.
    for def in [
        Vec2::decl(&cfg),
        PowerUpKind::decl(&cfg),
        BuffKind::decl(&cfg),
        ActiveEffect::decl(&cfg),
        PowerUp::decl(&cfg),
        BuffPickup::decl(&cfg),
        Icicle::decl(&cfg),
        Fireball::decl(&cfg),
        Magnet::decl(&cfg),
        Ball::decl(&cfg),
        Brick::decl(&cfg),
        Paddle::decl(&cfg),
        Score::decl(&cfg),
        MatchConfig::decl(&cfg),
        MatchStatus::decl(&cfg),
        GameState::decl(&cfg),
        Difficulty::decl(&cfg),
        ClientMessage::decl(&cfg),
        ServerMessage::decl(&cfg),
    ] {
        out.push_str("export ");
        out.push_str(&def);
        out.push_str("\n\n");
    }
    std::fs::write(path, out).expect("write the generated contract from the repo root");
    println!("contract written to web/src/protocol.ts");
}

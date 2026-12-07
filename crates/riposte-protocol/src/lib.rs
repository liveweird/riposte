//! The WebSocket contract between clients and the authoritative server.
//!
//! These enums are the canonical message schema. TypeScript bindings are
//! generated from them (see `docs/adr/0001`) so client and server cannot drift.

use riposte_core::Difficulty;
use riposte_core::state::{GameState, MatchConfig};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// A message a client sends to the server.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientMessage {
    /// Ask to join a match.
    Join { name: String },
    /// Ask to join a match against the CPU at the given difficulty, played
    /// with the client's chosen rules (ADR 0014). The server seats the CPU on
    /// the right paddle and starts at once; the request is refused unless the
    /// match is empty (ADR 0011).
    JoinCpu {
        difficulty: Difficulty,
        config: MatchConfig,
    },
    /// This tick's input for the sender's paddle.
    Input { up: bool, down: bool },
    /// Keep-alive probe; the server answers with [`ServerMessage::Pong`].
    Ping { t: u64 },
}

/// A message the server sends to a client.
///
/// The server sends exactly four kinds of message: everything else a client
/// needs (score, match end) is derivable from the snapshots (ADR 0012).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMessage {
    /// Sent once after a successful join; carries the assigned identity.
    Welcome { player_id: u32, match_id: u32 },
    /// The authoritative state for the current tick.
    Snapshot { state: GameState },
    /// Reply to [`ClientMessage::Ping`].
    Pong { t: u64 },
    /// Something went wrong; `message` is human-readable.
    Error { message: String },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn client_message_roundtrips_with_a_type_tag() {
        let msg = ClientMessage::Input {
            up: true,
            down: false,
        };
        let json = serde_json::to_string(&msg).expect("serialize");
        assert!(json.contains("\"type\":\"input\""));
        let back: ClientMessage = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(msg, back);
    }

    #[test]
    fn a_cpu_join_names_its_difficulty_and_rules_on_the_wire() {
        let msg = ClientMessage::JoinCpu {
            difficulty: Difficulty::Medium,
            config: MatchConfig::default(),
        };
        let json = serde_json::to_string(&msg).expect("serialize");
        assert!(
            json.contains("\"type\":\"join_cpu\""),
            "the tag is snake_case"
        );
        assert!(
            json.contains("\"difficulty\":\"medium\""),
            "the tier is snake_case"
        );
        assert!(json.contains("\"config\""), "the rules ride along");
        let back: ClientMessage = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(msg, back);
    }

    #[test]
    fn server_snapshot_carries_game_state() {
        let msg = ServerMessage::Snapshot {
            state: GameState::new(),
        };
        let json = serde_json::to_string(&msg).expect("serialize");
        let back: ServerMessage = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(msg, back);
    }
}

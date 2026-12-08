//! The WebSocket contract between clients and the authoritative server.
//!
//! These enums are the canonical message schema. TypeScript bindings are
//! generated from them (see `docs/adr/0001`) so client and server cannot drift.
//!
//! Play is organised in **rooms** (ADR 0015): a host creates one with the
//! rules it chose and receives a shareable code; a guest joins with that
//! code; both mark ready and the match starts. A solo player may instead ask
//! for the CPU, which seats the server's policy in a room of its own.

use riposte_core::Difficulty;
use riposte_core::state::{GameState, MatchConfig};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// A message a client sends to the server.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientMessage {
    /// Ask to host a room played with these rules (ADR 0014). The sender
    /// takes the left paddle and the room answers with its code.
    CreateRoom { config: MatchConfig },
    /// Ask to join the room carrying this code. The sender takes the right
    /// paddle; the request is refused when the code is unknown or the room
    /// is full.
    JoinRoom { code: String },
    /// Ask to play against the CPU at the given difficulty, with the chosen
    /// rules (ADR 0011, ADR 0014). The server seats the policy in a room of
    /// its own and starts at once.
    JoinCpu {
        difficulty: Difficulty,
        config: MatchConfig,
    },
    /// Mark this paddle ready — or not. The match starts when both paddles
    /// are ready.
    Ready { ready: bool },
    /// Ask for a rematch: the same room and rules, a fresh match. An online
    /// room returns to its lobby; a CPU room restarts at once.
    Rematch,
    /// This tick's input for the sender's paddle. The action button spends a
    /// held usable buff; the sim acts on its press edge (ADR 0020).
    Input { up: bool, down: bool, action: bool },
    /// Keep-alive probe; the server answers with [`ServerMessage::Pong`].
    Ping { t: u64 },
}

/// A message the server sends to a client.
///
/// Beyond these, everything a client needs (score, match end) is derivable
/// from the snapshots (ADR 0012).
// The Snapshot variant carries the whole court by design, so the enum is
// sized by that payload; the other messages are small and rare. The state is
// already mostly heap (its vectors), so boxing it would add an indirection
// per snapshot without meaningfully shrinking what a message costs — a wash
// at the tick rate, and not worth churning the wire for.
#[allow(clippy::large_enum_variant)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMessage {
    /// You are seated: the room's code, your paddle, and the room's rules.
    Seated {
        code: String,
        player_id: u32,
        config: MatchConfig,
    },
    /// The lobby: who is in and who is ready. Pushed on every change.
    Lobby {
        host_connected: bool,
        guest_connected: bool,
        host_ready: bool,
        guest_ready: bool,
    },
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
            action: true,
        };
        let json = serde_json::to_string(&msg).expect("serialize");
        assert!(json.contains("\"type\":\"input\""));
        assert!(json.contains("\"action\":true"), "the action rides along");
        let back: ClientMessage = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(msg, back);
    }

    #[test]
    fn a_room_ask_names_its_code_on_the_wire() {
        let msg = ClientMessage::JoinRoom {
            code: "K7MP".to_string(),
        };
        let json = serde_json::to_string(&msg).expect("serialize");
        assert!(
            json.contains("\"type\":\"join_room\""),
            "the tag is snake_case"
        );
        assert!(json.contains("\"code\":\"K7MP\""), "the code rides along");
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
    fn a_ready_ask_carries_its_verdict() {
        let msg = ClientMessage::Ready { ready: true };
        let json = serde_json::to_string(&msg).expect("serialize");
        assert!(json.contains("\"type\":\"ready\""));
        assert!(json.contains("\"ready\":true"));
        let back: ClientMessage = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(msg, back);
    }

    #[test]
    fn a_rematch_is_a_unit_tag() {
        let json = serde_json::to_string(&ClientMessage::Rematch).expect("serialize");
        assert_eq!(json, "{\"type\":\"rematch\"}");
    }

    #[test]
    fn seating_names_the_code_the_paddle_and_the_rules() {
        let msg = ServerMessage::Seated {
            code: "K7MP".to_string(),
            player_id: 1,
            config: MatchConfig::default(),
        };
        let json = serde_json::to_string(&msg).expect("serialize");
        assert!(
            json.contains("\"type\":\"seated\""),
            "the tag is snake_case"
        );
        assert!(json.contains("\"player_id\":1"));
        assert!(json.contains("\"config\""), "the rules ride along");
        let back: ServerMessage = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(msg, back);
    }

    #[test]
    fn the_lobby_reports_who_is_in_and_who_is_ready() {
        let msg = ServerMessage::Lobby {
            host_connected: true,
            guest_connected: false,
            host_ready: false,
            guest_ready: false,
        };
        let json = serde_json::to_string(&msg).expect("serialize");
        assert!(json.contains("\"type\":\"lobby\""));
        assert!(json.contains("\"guest_connected\":false"));
        let back: ServerMessage = serde_json::from_str(&json).expect("deserialize");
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

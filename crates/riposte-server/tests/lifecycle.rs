//! Integration tests for the connection lifecycle over real WebSocket sockets.
//!
//! Each test drives the server exactly as a client does — connect, name a
//! room, mark ready, send input, read snapshots — and asserts the room
//! lifecycle: a host creates a room with its rules, a guest joins with the
//! code, the match starts when both are ready, a room survives a departing
//! paddle and goes when the last one empties, and a CPU ask seats the policy
//! in a room of its own.

use std::time::Duration;

use axum::serve;
use futures_util::{SinkExt, StreamExt};
use riposte_core::{Difficulty, MatchConfig, MatchStatus};
use riposte_protocol::{ClientMessage, ServerMessage};
use riposte_server::{Shared, router};
use tokio::net::TcpListener;
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

/// How long to wait for a lifecycle event before the test fails.
const TIMEOUT: Duration = Duration::from_secs(8);

type WsStream = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// Spawn the tick loop and the server on an ephemeral port; returns the WS URL.
async fn spawn_server() -> String {
    let shared = Shared::new();
    tokio::spawn(shared.clone().run_tick_loop());
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let addr = listener.local_addr().expect("local addr");
    tokio::spawn(async move {
        serve(listener, router(shared)).await.expect("serve");
    });
    format!("ws://{addr}/ws")
}

/// Connect a raw socket, without naming a room.
async fn connect(url: &str) -> WsStream {
    let (ws, _) = connect_async(url).await.expect("connect");
    ws
}

/// Ask to host a room with the given rules; returns the stream and its code.
async fn host_room(url: &str, config: &MatchConfig) -> (WsStream, String) {
    let mut ws = connect(url).await;
    send(&mut ws, &ClientMessage::CreateRoom { config: *config }).await;
    let (ws, message) = read_until(ws, is_seated).await;
    let ServerMessage::Seated { code, .. } = message else {
        unreachable!("read_until only returns the seating")
    };
    (ws, code)
}

/// Ask to join the room with the given code; returns the stream and paddle.
async fn guest_room(url: &str, code: &str) -> (WsStream, u32) {
    let mut ws = connect(url).await;
    send(
        &mut ws,
        &ClientMessage::JoinRoom {
            code: code.to_string(),
        },
    )
    .await;
    let (ws, message) = read_until(ws, is_seated).await;
    let ServerMessage::Seated { player_id, .. } = message else {
        unreachable!("read_until only returns the seating")
    };
    (ws, player_id)
}

/// Ask to play against the CPU with the given difficulty and rules.
async fn join_cpu(url: &str, difficulty: Difficulty, config: &MatchConfig) -> WsStream {
    let mut ws = connect(url).await;
    send(
        &mut ws,
        &ClientMessage::JoinCpu {
            difficulty,
            config: *config,
        },
    )
    .await;
    let (ws, _) = read_until(ws, is_seated).await;
    ws
}

/// Mark this paddle ready — or not.
async fn ready(ws: &mut WsStream, value: bool) {
    send(ws, &ClientMessage::Ready { ready: value }).await;
}

/// Ask for a rematch.
async fn rematch(ws: &mut WsStream) {
    send(ws, &ClientMessage::Rematch).await;
}

/// Send one tick's input for this paddle.
async fn send_input(ws: &mut WsStream, up: bool, down: bool, action: bool) {
    send(ws, &ClientMessage::Input { up, down, action }).await;
}

/// Serialise a client message and write it to the socket.
async fn send(ws: &mut WsStream, message: &ClientMessage) {
    let json = serde_json::to_string(message).expect("serialize");
    ws.send(Message::Text(json.into())).await.expect("send");
}

/// Read until `wanted` matches; panics on timeout or an unexpected close.
async fn read_until<F>(mut ws: WsStream, wanted: F) -> (WsStream, ServerMessage)
where
    F: Fn(&ServerMessage) -> bool,
{
    loop {
        let incoming = tokio::time::timeout(TIMEOUT, ws.next()).await;
        let Ok(Some(Ok(Message::Text(text)))) = incoming else {
            panic!("expected a matching message before timeout or close");
        };
        let message: ServerMessage = serde_json::from_str(&text).expect("valid protocol message");
        if wanted(&message) {
            return (ws, message);
        }
    }
}

fn is_seated(message: &ServerMessage) -> bool {
    matches!(message, ServerMessage::Seated { .. })
}

fn is_playing(message: &ServerMessage) -> bool {
    matches!(
        message,
        ServerMessage::Snapshot { state } if state.status == MatchStatus::Playing
    )
}

fn is_host_ready(message: &ServerMessage) -> bool {
    matches!(
        message,
        ServerMessage::Lobby {
            host_ready: true,
            ..
        }
    )
}

fn is_waiting(message: &ServerMessage) -> bool {
    matches!(
        message,
        ServerMessage::Snapshot { state } if state.status == MatchStatus::Waiting
    )
}

fn is_finished(message: &ServerMessage) -> bool {
    matches!(
        message,
        ServerMessage::Snapshot { state } if state.status == MatchStatus::Finished
    )
}

fn is_error(message: &ServerMessage) -> bool {
    matches!(message, ServerMessage::Error { .. })
}

#[tokio::test]
async fn a_room_starts_when_both_players_are_ready() {
    let url = spawn_server().await;
    let (mut host, code) = host_room(&url, &MatchConfig::default()).await;
    let (mut guest, guest_id) = guest_room(&url, &code).await;
    assert_eq!(guest_id, 1, "the guest takes the right paddle");

    // One ready paddle is not enough: the match waits for the pair.
    ready(&mut host, true).await;
    // The readys are spaced so the pairing order is the test's, not the
    // network's: the host waits for the lobby to confirm her ready landed
    // before the guest marks hers, so the guest always completes the pair.
    let (host, message) = read_until(host, is_host_ready).await;
    assert!(
        matches!(
            &message,
            ServerMessage::Lobby {
                guest_ready: false,
                ..
            }
        ),
        "the guest is still unready"
    );
    // The guest completes the pair, so the serve goes toward the guest.
    ready(&mut guest, true).await;

    let (_, message) = read_until(host, is_playing).await;
    let ServerMessage::Snapshot { state } = message else {
        unreachable!("predicate only matches snapshots")
    };
    assert!(
        state.balls[0].vel.x > 0.0,
        "serves toward the second ready paddle"
    );
}

#[tokio::test]
async fn an_unknown_room_code_is_refused() {
    let url = spawn_server().await;
    let mut ws = connect(&url).await;
    send(
        &mut ws,
        &ClientMessage::JoinRoom {
            code: "NOPE".to_string(),
        },
    )
    .await;
    let (_, message) = read_until(ws, is_error).await;
    let ServerMessage::Error { message } = message else {
        unreachable!("predicate only matches errors")
    };
    assert!(message.contains("no room"), "the refusal says why");
}

#[tokio::test]
async fn a_full_room_is_refused() {
    let url = spawn_server().await;
    let (_host, code) = host_room(&url, &MatchConfig::default()).await;
    let (_guest, _) = guest_room(&url, &code).await;

    // The room carries two paddles; a third ask is refused with a reason.
    let mut third = connect(&url).await;
    send(&mut third, &ClientMessage::JoinRoom { code: code.clone() }).await;
    let (_, message) = read_until(third, is_error).await;
    let ServerMessage::Error { message } = message else {
        unreachable!("predicate only matches errors")
    };
    assert!(message.contains("full"), "the refusal says why");
}

#[tokio::test]
async fn a_connection_that_never_names_a_room_is_ignored() {
    let url = spawn_server().await;
    let mut ws = connect(&url).await;
    // The server says nothing until the client names a room: no welcome, no
    // seat, no noise.
    let incoming = tokio::time::timeout(Duration::from_millis(300), ws.next()).await;
    assert!(
        incoming.is_err(),
        "a silent connection earns no message within the window"
    );
}

#[tokio::test]
async fn a_second_room_ask_is_refused() {
    let url = spawn_server().await;
    let (mut host, _code) = host_room(&url, &MatchConfig::default()).await;
    // Already seated: a second room ask is refused.
    send(
        &mut host,
        &ClientMessage::CreateRoom {
            config: MatchConfig::default(),
        },
    )
    .await;
    let (_, message) = read_until(host, is_error).await;
    let ServerMessage::Error { message } = message else {
        unreachable!("predicate only matches errors")
    };
    assert!(message.contains("seated"), "the refusal says why");
}

#[tokio::test]
async fn a_disconnect_frees_the_seat_and_the_room_survives() {
    let url = spawn_server().await;
    let (mut host, code) = host_room(&url, &MatchConfig::default()).await;
    let (mut guest, _) = guest_room(&url, &code).await;
    ready(&mut host, true).await;
    ready(&mut guest, true).await;
    let (guest, _) = read_until(guest, is_playing).await;

    // The guest leaves mid-match: the room survives, the match resets, and
    // the lobby tells the host its guest is gone. The lobby push and the
    // reset snapshots race, so read the lobby first — the Waiting snapshots
    // keep coming and can never be consumed by the lobby read.
    drop(guest);
    let (host, message) = read_until(host, |message| {
        matches!(
            message,
            ServerMessage::Lobby {
                guest_connected: false,
                ..
            }
        )
    })
    .await;
    let (mut host, _) = read_until(host, is_waiting).await;
    let ServerMessage::Lobby {
        host_connected,
        guest_connected,
        ..
    } = message
    else {
        unreachable!("predicate only matches lobbies")
    };
    assert!(host_connected, "the host is still in");
    assert!(!guest_connected, "the guest is gone");

    // The refreshed guest rejoins with the same code, on the freed seat.
    let (mut guest, guest_id) = guest_room(&url, &code).await;
    assert_eq!(guest_id, 1, "the freed seat is reusable");
    // Both mark ready again: the match starts.
    ready(&mut host, true).await;
    ready(&mut guest, true).await;
    let (_, _) = read_until(guest, is_playing).await;
}

#[tokio::test]
async fn input_moves_the_senders_paddle() {
    let url = spawn_server().await;
    let (mut host, code) = host_room(&url, &MatchConfig::default()).await;
    let (mut guest, guest_id) = guest_room(&url, &code).await;
    assert_eq!(guest_id, 1);
    ready(&mut host, true).await;
    ready(&mut guest, true).await;

    // The guest is the right paddle; hold "up" and watch it climb.
    send_input(&mut guest, true, false, false).await;
    let (_, message) = read_until(guest, |message| {
        matches!(
            message,
            ServerMessage::Snapshot { state } if state.right_paddle.y > 10.0
        )
    })
    .await;
    let ServerMessage::Snapshot { state } = message else {
        unreachable!("predicate only matches snapshots")
    };
    assert!(state.right_paddle.y > 10.0, "the sender's paddle moves");
    assert_eq!(state.left_paddle.y, 9.0, "the other paddle stays put");
}

#[tokio::test]
async fn a_cpu_join_starts_a_match_with_the_server_policy() {
    let url = spawn_server().await;
    let ws = join_cpu(&url, Difficulty::Medium, &MatchConfig::default()).await;

    // The match starts at once, serving toward the human.
    let (_, message) = read_until(ws, is_playing).await;
    let ServerMessage::Snapshot { state } = message else {
        unreachable!("predicate only matches snapshots")
    };
    assert!(
        state.balls[0].vel.x < 0.0,
        "the serve goes toward the human"
    );
}

#[tokio::test]
async fn a_cpu_match_is_played_with_the_rules_the_player_chose() {
    let url = spawn_server().await;
    // A slow ball and a short match: the rules must survive the trip from
    // the client to the authoritative state.
    let config = MatchConfig {
        winning_score: 3,
        ball_speed: 8.0,
        ..MatchConfig::default()
    };
    let ws = join_cpu(&url, Difficulty::Easy, &config).await;

    let (_, message) = read_until(ws, is_playing).await;
    let ServerMessage::Snapshot { state } = message else {
        unreachable!("predicate only matches snapshots")
    };
    assert_eq!(state.config, config, "the match carries the chosen rules");
    assert_eq!(
        state.balls[0].vel.x.abs(),
        8.0,
        "the serve runs at the configured speed"
    );
}

#[tokio::test]
async fn the_cpu_paddle_moves_without_any_input() {
    let url = spawn_server().await;
    let ws = join_cpu(&url, Difficulty::Medium, &MatchConfig::default()).await;

    // The human says nothing: once the serve travels to the left paddle and
    // rebounds, the policy must steer the right paddle on its own.
    let (_, message) = read_until(ws, |message| {
        matches!(
            message,
            ServerMessage::Snapshot { state } if state.right_paddle.y != 9.0
        )
    })
    .await;
    let ServerMessage::Snapshot { state } = message else {
        unreachable!("predicate only matches snapshots")
    };
    assert_ne!(state.right_paddle.y, 9.0, "the CPU steers without input");
}

#[tokio::test]
async fn two_cpu_asks_coexist_in_their_own_rooms() {
    let url = spawn_server().await;
    // Rooms are per-ask: one player's CPU match cannot block another's.
    let first = join_cpu(&url, Difficulty::Easy, &MatchConfig::default()).await;
    let second = join_cpu(&url, Difficulty::Hard, &MatchConfig::default()).await;
    let (_, first_message) = read_until(first, is_playing).await;
    let (_, second_message) = read_until(second, is_playing).await;
    let ServerMessage::Snapshot { state: first_state } = first_message else {
        unreachable!("predicate only matches snapshots")
    };
    let ServerMessage::Snapshot {
        state: second_state,
    } = second_message
    else {
        unreachable!("predicate only matches snapshots")
    };
    assert_eq!(first_state.score.left, 0);
    assert_eq!(second_state.score.left, 0);
}

#[tokio::test]
async fn a_rematch_returns_an_online_room_to_its_lobby() {
    let url = spawn_server().await;
    // A one-point match: a single conceded point ends it.
    let config = MatchConfig {
        winning_score: 1,
        ..MatchConfig::default()
    };
    let (mut host, code) = host_room(&url, &config).await;
    let (mut guest, _) = guest_room(&url, &code).await;
    ready(&mut host, true).await;
    ready(&mut guest, true).await;

    // The guest holds "down": the serve travels right, the paddle moves
    // away, and the point ends the match.
    send_input(&mut guest, false, true, false).await;
    let (mut guest, _) = read_until(guest, is_finished).await;

    // The rematch returns the room to its lobby: both must mark ready again.
    rematch(&mut host).await;
    let (mut host, _) = read_until(host, is_waiting).await;
    ready(&mut host, true).await;
    ready(&mut guest, true).await;
    let (_, message) = read_until(guest, is_playing).await;
    let ServerMessage::Snapshot { state } = message else {
        unreachable!("predicate only matches snapshots")
    };
    assert_eq!(state.score.left, 0, "the rematch starts a clean match");
    assert_eq!(
        state.config.winning_score, 1,
        "the rematch keeps the room's rules"
    );
}

#[tokio::test]
async fn a_cpu_rematch_restarts_at_once() {
    let url = spawn_server().await;
    // A one-point CPU match: the human concedes one point on purpose.
    let config = MatchConfig {
        winning_score: 1,
        ..MatchConfig::default()
    };
    let ws = join_cpu(&url, Difficulty::Medium, &config).await;
    let (mut ws, message) = read_until(ws, is_playing).await;
    let ServerMessage::Snapshot { state } = message else {
        unreachable!("predicate only matches snapshots")
    };
    assert_eq!(state.config.winning_score, 1);

    // The serve goes toward the human, who holds "down": the paddle moves
    // away and the point ends the match.
    send_input(&mut ws, false, true, false).await;
    let (mut ws, _) = read_until(ws, is_finished).await;

    // The CPU room restarts at once: the policy needs no consent.
    rematch(&mut ws).await;
    let (_, message) = read_until(ws, is_playing).await;
    let ServerMessage::Snapshot { state } = message else {
        unreachable!("predicate only matches snapshots")
    };
    assert_eq!(state.score.left, 0, "the rematch starts a clean match");
}

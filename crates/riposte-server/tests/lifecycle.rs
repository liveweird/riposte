//! Integration tests for the connection lifecycle over real WebSocket sockets.
//!
//! Each test drives the server exactly as a client does — connect, receive a
//! welcome, send input, read snapshots — and asserts the match lifecycle:
//! slots are claimed in order, the match starts when the pair completes, a
//! full server is refused, a disconnect resets the match and frees the
//! slot, and a CPU join seats the policy and starts at once.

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
const TIMEOUT: Duration = Duration::from_secs(5);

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

/// Connect and read the welcome; returns the stream and the assigned slot.
async fn join(url: &str) -> (WsStream, u32) {
    let (ws, _) = connect_async(url).await.expect("connect");
    let (ws, message) = read_until(ws, is_welcome).await;
    let ServerMessage::Welcome { player_id, .. } = message else {
        unreachable!("read_until only returns the welcome")
    };
    (ws, player_id)
}

/// Send one tick's input for this paddle.
async fn send_input(ws: &mut WsStream, up: bool, down: bool) {
    let message = ClientMessage::Input { up, down };
    let json = serde_json::to_string(&message).expect("serialize");
    ws.send(Message::Text(json.into())).await.expect("send");
}

/// Ask to play against the CPU at the given difficulty, with the default
/// rules.
async fn send_join_cpu(ws: &mut WsStream, difficulty: Difficulty) {
    send_join_cpu_with(ws, difficulty, MatchConfig::default()).await;
}

/// Ask to play against the CPU with explicit rules.
async fn send_join_cpu_with(ws: &mut WsStream, difficulty: Difficulty, config: MatchConfig) {
    let message = ClientMessage::JoinCpu { difficulty, config };
    let json = serde_json::to_string(&message).expect("serialize");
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

fn is_welcome(message: &ServerMessage) -> bool {
    matches!(message, ServerMessage::Welcome { .. })
}

fn is_playing(message: &ServerMessage) -> bool {
    matches!(
        message,
        ServerMessage::Snapshot { state } if state.status == MatchStatus::Playing
    )
}

fn is_waiting(message: &ServerMessage) -> bool {
    matches!(
        message,
        ServerMessage::Snapshot { state } if state.status == MatchStatus::Waiting
    )
}

#[tokio::test]
async fn the_match_starts_when_the_second_player_joins() {
    let url = spawn_server().await;
    let (_first, first_id) = join(&url).await;
    let (second, second_id) = join(&url).await;
    assert_eq!(first_id, 0, "first joiner claims slot 0");
    assert_eq!(second_id, 1, "second joiner claims slot 1");

    // The serve goes toward the player who completed the pair (slot 1 →
    // toward the right).
    let (_, message) = read_until(second, is_playing).await;
    let ServerMessage::Snapshot { state } = message else {
        unreachable!("predicate only matches snapshots")
    };
    assert!(
        state.balls[0].vel.x > 0.0,
        "serves toward the second joiner"
    );
}

#[tokio::test]
async fn a_third_connection_is_refused_without_a_welcome() {
    let url = spawn_server().await;
    let (_first, _) = join(&url).await;
    let (_second, _) = join(&url).await;

    // The handshake completes, but the server must never welcome a third
    // player: it closes the socket instead.
    let (mut ws, _) = connect_async(&url).await.expect("connect");
    let incoming = tokio::time::timeout(TIMEOUT, ws.next()).await;
    if let Ok(Some(Ok(Message::Text(text)))) = &incoming {
        let message: Result<ServerMessage, _> = serde_json::from_str(text);
        assert!(
            !matches!(message, Ok(ServerMessage::Welcome { .. })),
            "a full server must not welcome a third player"
        );
    }
}

#[tokio::test]
async fn a_disconnect_resets_the_match_and_frees_the_slot() {
    let url = spawn_server().await;
    let (first, _) = join(&url).await;
    let (second, _) = join(&url).await;
    let (second, _) = read_until(second, is_playing).await;

    // The first player leaves: the match must reset to a clean waiting state.
    drop(first);
    let (_, message) = read_until(second, is_waiting).await;
    let ServerMessage::Snapshot { state } = message else {
        unreachable!("predicate only matches snapshots")
    };
    assert_eq!(state.score.left, 0, "score resets");
    assert_eq!(state.score.right, 0, "score resets");

    // A fresh client claims the freed slot.
    let (_third, id) = join(&url).await;
    assert_eq!(id, 0, "the freed slot is reusable");
}

#[tokio::test]
async fn input_moves_the_senders_paddle() {
    let url = spawn_server().await;
    let (_first, _) = join(&url).await;
    let (mut second, second_id) = join(&url).await;
    assert_eq!(second_id, 1);

    // Slot 1 is the right paddle; hold "up" and watch it climb.
    send_input(&mut second, true, false).await;
    let (_, message) = read_until(second, |message| {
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
    let (mut ws, player_id) = join(&url).await;
    assert_eq!(player_id, 0, "the first joiner claims the left paddle");

    send_join_cpu(&mut ws, Difficulty::Medium).await;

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
    let (mut ws, _) = join(&url).await;

    // A slow ball and a short match: the rules must survive the trip from
    // the client to the authoritative state.
    let config = MatchConfig {
        winning_score: 3,
        ball_speed: 8.0,
        ..MatchConfig::default()
    };
    send_join_cpu_with(&mut ws, Difficulty::Easy, config.clone()).await;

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
    let (mut ws, _) = join(&url).await;
    send_join_cpu(&mut ws, Difficulty::Medium).await;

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
async fn a_cpu_join_is_refused_when_the_match_is_not_empty() {
    let url = spawn_server().await;
    let (_first, _) = join(&url).await;
    let (mut second, second_id) = join(&url).await;
    assert_eq!(second_id, 1, "the second joiner claims the right paddle");

    // The policy drives the right paddle, so a right-slot human cannot ask
    // for a CPU match: the server refuses and closes.
    send_join_cpu(&mut second, Difficulty::Easy).await;
    let (_, message) = read_until(second, |message| {
        matches!(message, ServerMessage::Error { .. })
    })
    .await;
    let ServerMessage::Error { message } = message else {
        unreachable!("predicate only matches errors")
    };
    assert!(message.contains("empty"), "the refusal says why");
}

#[tokio::test]
async fn the_cpu_seat_is_freed_when_its_human_disconnects() {
    let url = spawn_server().await;
    let (mut first, _) = join(&url).await;
    send_join_cpu(&mut first, Difficulty::Medium).await;
    let (first, _) = read_until(first, is_playing).await;

    // The human leaves mid-match...
    drop(first);
    // ...and the reset is broadcast to nobody, so give the server a moment
    // to notice the close before claiming the freed paddles.
    tokio::time::sleep(Duration::from_millis(300)).await;

    // Both paddles are free again: a fresh pair can play each other.
    let (_a, a_id) = join(&url).await;
    let (b, b_id) = join(&url).await;
    assert_eq!(a_id, 0, "the human slot is reusable");
    assert_eq!(b_id, 1, "the CPU slot is reusable");
    let (_, _) = read_until(b, is_playing).await;
}

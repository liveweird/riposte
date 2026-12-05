//! The authoritative Riposte server.
//!
//! Runs the deterministic simulation in a fixed-timestep tick loop and pushes
//! state snapshots to connected WebSocket clients. Clients send per-tick input;
//! the server is the single source of truth (see ADR 0002).
//!
//! Connection lifecycle: each client claims one of two paddle slots. The match
//! begins when *both* slots are occupied. When a client disconnects its slot is
//! freed (so a refreshed player can rejoin) and the match is reset, because a
//! one-on-one rally cannot continue with an empty paddle.

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::get;
use futures_util::stream::SplitSink;
use futures_util::{SinkExt, StreamExt};
use riposte_core::sim::TICK_RATE;
use riposte_core::{GameState, Input, MatchStatus, tick};
use riposte_protocol::{ClientMessage, ServerMessage};
use tokio::sync::{Mutex, broadcast};

/// Paddle slots in a match (left, right).
const PLAYER_SLOTS: usize = 2;
/// Capacity of the snapshot broadcast channel.
const SNAPSHOT_CAPACITY: usize = 256;

/// Authoritative match state, shared by the tick loop and every connection.
pub struct Shared {
    state: Mutex<GameState>,
    inputs: Mutex<[Input; PLAYER_SLOTS]>,
    /// Occupancy of each paddle slot; `true` means the slot is taken.
    slots: Mutex<[bool; PLAYER_SLOTS]>,
    events: broadcast::Sender<ServerMessage>,
}

impl Shared {
    /// Build the shared state together with a broadcast channel for snapshots.
    #[must_use]
    pub fn new() -> Arc<Self> {
        let (events, _) = broadcast::channel(SNAPSHOT_CAPACITY);
        Arc::new(Self {
            state: Mutex::new(GameState::new()),
            inputs: Mutex::new([Input::neutral(); PLAYER_SLOTS]),
            slots: Mutex::new([false; PLAYER_SLOTS]),
            events,
        })
    }

    /// Advance the simulation and broadcast a snapshot, once per tick.
    ///
    /// Spawned once by the binary; runs for the lifetime of the process.
    pub async fn run_tick_loop(self: Arc<Self>) {
        let period = Duration::from_nanos(1_000_000_000 / u64::from(TICK_RATE));
        let mut interval = tokio::time::interval(period);
        loop {
            interval.tick().await;
            let (left, right) = {
                let inputs = self.inputs.lock().await;
                (inputs[0], inputs[1])
            };
            let snapshot = {
                let mut state = self.state.lock().await;
                tick(&mut state, left, right);
                ServerMessage::Snapshot {
                    state: state.clone(),
                }
            };
            // A send error only means "no subscribers yet", which is normal.
            let _ = self.events.send(snapshot);
        }
    }
}

/// Build the router with the shared state attached.
pub fn router(shared: Arc<Shared>) -> Router {
    Router::new()
        .route("/healthz", get(healthz))
        .route("/ws", get(ws_upgrade))
        .with_state(shared)
}

/// Liveness probe.
async fn healthz() -> StatusCode {
    StatusCode::OK
}

/// Upgrade an HTTP request to a WebSocket game connection.
async fn ws_upgrade(State(shared): State<Arc<Shared>>, ws: WebSocketUpgrade) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, shared))
}

/// Drive one client connection through its full lifecycle.
async fn handle_socket(socket: WebSocket, shared: Arc<Shared>) {
    // Claim a paddle slot; close the connection if the match is already full.
    let Some(player) = claim_slot(&shared).await else {
        return;
    };
    // The second player to join starts the match.
    maybe_start_match(&shared, player).await;
    // Read input, write snapshots, until the connection ends.
    run_connection(socket, &shared, player).await;
    // Free the slot so a refreshed player can rejoin.
    on_disconnect(&shared, player).await;
}

/// Claim the first free paddle slot. `None` if both are already taken.
async fn claim_slot(shared: &Shared) -> Option<usize> {
    let mut slots = shared.slots.lock().await;
    let free = slots.iter().position(|&taken| !taken)?;
    slots[free] = true;
    Some(free)
}

/// Begin play once both slots are occupied and the match is still waiting.
async fn maybe_start_match(shared: &Shared, player: usize) {
    let both_taken = {
        let slots = shared.slots.lock().await;
        slots.iter().all(|&taken| taken)
    };
    if !both_taken {
        return;
    }
    let mut state = shared.state.lock().await;
    if state.status == MatchStatus::Waiting {
        // Serve toward the player who completed the pair.
        state.start(player == 1);
    }
}

/// Read client input and write server snapshots until the connection ends.
async fn run_connection(socket: WebSocket, shared: &Shared, player: usize) {
    // Split into independent halves so we can select on reads and writes.
    let (mut sink, mut stream) = socket.split();
    let mut snapshots = shared.events.subscribe();

    let welcome = ServerMessage::Welcome {
        player_id: player as u32,
        match_id: 0,
    };
    if !send(&mut sink, &welcome).await {
        return;
    }

    loop {
        tokio::select! {
            incoming = stream.next() => {
                let Some(Ok(message)) = incoming else { break };
                if handle_client_message(&mut sink, shared, player, message).await {
                    break;
                }
            }
            snapshot = snapshots.recv() => {
                let Ok(snapshot) = snapshot else { break };
                if !send(&mut sink, &snapshot).await {
                    break;
                }
            }
        }
    }
}

/// A player has disconnected: free their slot, neutralise their input, and
/// reset the match so the next pair of connected players starts clean.
async fn on_disconnect(shared: &Shared, player: usize) {
    shared.slots.lock().await[player] = false;
    shared.inputs.lock().await[player] = Input::neutral();
    *shared.state.lock().await = GameState::new();
}

/// Apply one client message. Returns `true` to disconnect the player.
async fn handle_client_message(
    sink: &mut SplitSink<WebSocket, Message>,
    shared: &Shared,
    player: usize,
    message: Message,
) -> bool {
    let Message::Text(text) = message else {
        return false;
    };
    match serde_json::from_str::<ClientMessage>(&text) {
        Ok(ClientMessage::Input { up, down }) => {
            shared.inputs.lock().await[player] = Input { up, down };
        }
        Ok(ClientMessage::Ping { t }) => {
            if !send(sink, &ServerMessage::Pong { t }).await {
                return true;
            }
        }
        Ok(ClientMessage::Join { .. }) | Ok(ClientMessage::Ready) => {}
        Err(_) => {
            let _ = send(
                sink,
                &ServerMessage::Error {
                    message: "malformed message".to_string(),
                },
            )
            .await;
            return true;
        }
    }
    false
}

/// Serialise a message and write it to the socket. `false` on failure.
async fn send(sink: &mut SplitSink<WebSocket, Message>, message: &ServerMessage) -> bool {
    let Ok(json) = serde_json::to_string(message) else {
        return false;
    };
    sink.send(Message::Text(json.into())).await.is_ok()
}

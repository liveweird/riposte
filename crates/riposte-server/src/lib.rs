//! The authoritative Riposte server.
//!
//! Runs the deterministic simulation in a fixed-timestep tick loop and pushes
//! state snapshots to connected WebSocket clients. Clients send per-tick input;
//! the server is the single source of truth (see ADR 0002).
//!
//! Play is organised in **rooms** (ADR 0015): each room owns one match — its
//! state, its paddles, its rules, and its snapshot channel. A host creates a
//! room with the rules it chose and receives a shareable code; a guest joins
//! with that code; both mark ready and the match starts. A room outlives a
//! departing paddle, so a refreshed player can rejoin with the same code; it
//! goes when the last paddle empties.
//!
//! A solo player may instead ask for the CPU ([`ClientMessage::JoinCpu`]):
//! the server seats the core's policy in a room of its own and starts at once.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::Router;
use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::get;
use futures_util::stream::{SplitSink, SplitStream};
use futures_util::{SinkExt, StreamExt};
use riposte_core::sim::TICK_RATE;
use riposte_core::{Cpu, Difficulty, GameState, Input, MatchConfig, MatchStatus, tick};
use riposte_protocol::{ClientMessage, ServerMessage};
use tokio::sync::{Mutex, broadcast};

/// Paddle slots in a room (left, right).
const PLAYER_SLOTS: usize = 2;
/// Capacity of a room's snapshot broadcast channel.
const SNAPSHOT_CAPACITY: usize = 256;
/// The alphabet room codes are drawn from: unambiguous characters only — no
/// I, L, O, 0, or 1 — so a code survives being read aloud or retyped.
const CODE_ALPHABET: &[u8; 31] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";
/// The length of a room code, in characters.
const CODE_LENGTH: usize = 4;

/// The server's whole world: the rooms on offer, keyed by code.
pub struct Shared {
    rooms: Mutex<HashMap<String, Arc<Room>>>,
}

impl Shared {
    /// Build an empty server.
    #[must_use]
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            rooms: Mutex::new(HashMap::new()),
        })
    }

    /// Advance every room's simulation and broadcast a snapshot, once per
    /// tick.
    ///
    /// Spawned once by the binary; runs for the lifetime of the process.
    pub async fn run_tick_loop(self: Arc<Self>) {
        let period = Duration::from_nanos(1_000_000_000 / u64::from(TICK_RATE));
        let mut interval = tokio::time::interval(period);
        loop {
            interval.tick().await;
            // Snapshot the room list so the registry lock is only held for
            // the clone; ticking locks each room in turn.
            let rooms: Vec<Arc<Room>> = { self.rooms.lock().await.values().cloned().collect() };
            for room in rooms {
                room.tick_and_broadcast().await;
            }
        }
    }
}

/// One room: a match, its two paddle seats, and everything it owns.
pub struct Room {
    code: String,
    /// Everything mutable about the match, behind one lock: the tick loop and
    /// every connection contend on this, and one lock means one ordering rule
    /// to reason about.
    inner: Mutex<RoomInner>,
    /// The room's snapshot channel; every seated member subscribes.
    events: broadcast::Sender<ServerMessage>,
}

/// The mutable heart of a room.
struct RoomInner {
    state: GameState,
    inputs: [Input; PLAYER_SLOTS],
    /// Occupancy of each paddle slot; `true` means the seat is taken.
    slots: [bool; PLAYER_SLOTS],
    /// Whether each paddle has marked ready; the match starts when both have.
    ready: [bool; PLAYER_SLOTS],
    /// The seated CPU, if any: its policy drives the right paddle.
    cpu: Option<Cpu>,
}

impl Room {
    /// A fresh room with the given code and rules, waiting for its pair.
    fn new(code: String, config: MatchConfig) -> Self {
        let (events, _) = broadcast::channel(SNAPSHOT_CAPACITY);
        Self {
            code,
            inner: Mutex::new(RoomInner {
                state: GameState::with_config(config, fresh_seed()),
                inputs: [Input::neutral(); PLAYER_SLOTS],
                slots: [false; PLAYER_SLOTS],
                ready: [false; PLAYER_SLOTS],
                cpu: None,
            }),
            events,
        }
    }

    /// Advance this room's simulation and broadcast a snapshot, once per
    /// tick. A seated CPU drives the right paddle with the core's policy; an
    /// empty right seat reads the last input its client sent.
    async fn tick_and_broadcast(&self) {
        let snapshot = {
            let mut inner = self.inner.lock().await;
            // One rebinding so the CPU and the state borrow disjoint fields
            // of the same room, not the same lock twice.
            let room = &mut *inner;
            let right = match &mut room.cpu {
                Some(cpu) => cpu.input(&room.state),
                None => room.inputs[1],
            };
            tick(&mut room.state, room.inputs[0], right);
            ServerMessage::Snapshot {
                state: room.state.clone(),
            }
        };
        // A send error only means "no subscribers yet", which is normal.
        let _ = self.events.send(snapshot);
    }

    /// The lobby as it stands right now.
    async fn lobby(&self) -> ServerMessage {
        let inner = self.inner.lock().await;
        ServerMessage::Lobby {
            host_connected: inner.slots[0],
            guest_connected: inner.slots[1],
            host_ready: inner.ready[0],
            guest_ready: inner.ready[1],
        }
    }

    /// Tell every member the lobby changed.
    async fn push_lobby(&self) {
        let lobby = self.lobby().await;
        let _ = self.events.send(lobby);
    }
}

/// A client's seat in a room: which paddle it holds.
#[derive(Clone)]
struct Seat {
    code: String,
    player: usize,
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

/// Drive one client connection through its full lifecycle: name a room, play
/// it, and free the seat when the connection ends.
async fn handle_socket(socket: WebSocket, shared: Arc<Shared>) {
    let (mut sink, mut stream) = socket.split();
    // Phase one: the room ask. The client must name its room before the
    // server seats it.
    let Some(seat) = await_seating(&mut sink, &mut stream, &shared).await else {
        return;
    };
    // Phase two: seated — drive the match until the connection ends.
    run_seated(&mut sink, &mut stream, &shared, &seat).await;
    // Phase three: free the seat. The room outlives a departing paddle so a
    // refreshed player can rejoin with the same code; it goes when the last
    // paddle empties.
    on_disconnect(&shared, &seat).await;
}

/// Wait for the client's room ask and seat it. `None` ends the connection —
/// an error was sent, or the client left before naming a room.
async fn await_seating(
    sink: &mut SplitSink<WebSocket, Message>,
    stream: &mut SplitStream<WebSocket>,
    shared: &Shared,
) -> Option<Seat> {
    loop {
        let Some(Ok(message)) = stream.next().await else {
            // The connection ended (or errored) before a room was named.
            return None;
        };
        let Message::Text(text) = message else {
            // Non-text frames (protocol pings, closes) are not asks.
            continue;
        };
        match serde_json::from_str::<ClientMessage>(&text) {
            Ok(ClientMessage::Ping { t }) => {
                if !send(sink, &ServerMessage::Pong { t }).await {
                    return None;
                }
            }
            Ok(ClientMessage::CreateRoom { config }) => {
                return seat_host(sink, shared, config).await;
            }
            Ok(ClientMessage::JoinRoom { code }) => {
                return seat_guest(sink, shared, &code).await;
            }
            Ok(ClientMessage::JoinCpu { difficulty, config }) => {
                return seat_cpu(sink, shared, difficulty, config).await;
            }
            Ok(_) => {
                // Anything else arrives before a room is named.
                let _ = send(sink, &error("name a room first")).await;
                return None;
            }
            Err(_) => {
                let _ = send(sink, &error("malformed message")).await;
                return None;
            }
        }
    }
}

/// Seat the sender as the host of a fresh room with the given rules.
async fn seat_host(
    sink: &mut SplitSink<WebSocket, Message>,
    shared: &Shared,
    config: MatchConfig,
) -> Option<Seat> {
    let code = {
        let mut rooms = shared.rooms.lock().await;
        let code = fresh_code(&rooms);
        let mut room = Room::new(code.clone(), config);
        // The host takes the left paddle at birth, before the room is shared:
        // a room is never briefly empty, and no other task can reach it yet.
        room.inner.get_mut().slots[0] = true;
        rooms.insert(code.clone(), Arc::new(room));
        code
    };
    if !send(
        sink,
        &ServerMessage::Seated {
            code: code.clone(),
            player_id: 0,
            config,
        },
    )
    .await
    {
        // The host left before being seated: the room never lived.
        shared.rooms.lock().await.remove(&code);
        return None;
    }
    Some(Seat { code, player: 0 })
}

/// Seat the sender in the room carrying the given code, on the first free
/// paddle. `None` on an unknown code, a full room, or a dead connection.
async fn seat_guest(
    sink: &mut SplitSink<WebSocket, Message>,
    shared: &Shared,
    code: &str,
) -> Option<Seat> {
    let room = {
        let rooms = shared.rooms.lock().await;
        match rooms.get(code) {
            Some(room) => Arc::clone(room),
            None => {
                let _ = send(sink, &error(format!("no room called {code}"))).await;
                return None;
            }
        }
    };
    let (player, config) = {
        let mut inner = room.inner.lock().await;
        match inner.slots.iter().position(|&taken| !taken) {
            Some(free) => {
                inner.slots[free] = true;
                (free, inner.state.config)
            }
            None => {
                let _ = send(sink, &error("that room is full")).await;
                return None;
            }
        }
    };
    // The lobby changed: the host learns its guest arrived.
    room.push_lobby().await;
    if !send(
        sink,
        &ServerMessage::Seated {
            code: room.code.clone(),
            player_id: player as u32,
            config,
        },
    )
    .await
    {
        // The guest left before being seated: free the seat it took.
        room.inner.lock().await.slots[player] = false;
        return None;
    }
    Some(Seat {
        code: room.code.clone(),
        player,
    })
}

/// Seat the CPU on the right paddle of a room of its own and start at once.
///
/// The policy drives the right paddle; the human holds the left. The serve
/// goes toward the human — the guest gets first touch, the rule the local mode
/// followed (ADR 0008). The room is rebuilt with the rules the player chose
/// (ADR 0014).
async fn seat_cpu(
    sink: &mut SplitSink<WebSocket, Message>,
    shared: &Shared,
    difficulty: Difficulty,
    config: MatchConfig,
) -> Option<Seat> {
    let (code, room) = {
        let mut rooms = shared.rooms.lock().await;
        let code = fresh_code(&rooms);
        let room = Arc::new(Room::new(code.clone(), config));
        rooms.insert(code.clone(), Arc::clone(&room));
        (code, room)
    };
    {
        let mut inner = room.inner.lock().await;
        inner.slots = [true; PLAYER_SLOTS];
        inner.cpu = Some(Cpu::new(difficulty, fresh_seed()));
        inner.state.start(false);
    }
    if !send(
        sink,
        &ServerMessage::Seated {
            code: code.clone(),
            player_id: 0,
            config,
        },
    )
    .await
    {
        shared.rooms.lock().await.remove(&code);
        return None;
    }
    Some(Seat { code, player: 0 })
}

/// A fresh seed per match, so the power-up pattern and the CPU's aim error
/// vary between matches — while a single match still replays deterministically
/// from its seed (the rule the local mode followed, ADR 0008). The core masks
/// a zero seed, so the clock's edge case cannot stick.
fn fresh_seed() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|since_epoch| since_epoch.as_nanos() as u64)
        .unwrap_or(0)
}

/// Draw a room code that no live room carries. The alphabet is unambiguous;
/// the generator is a clock-seeded xorshift — a code need not be secret, only
/// unguessable enough that two players do not collide by accident.
fn fresh_code(rooms: &HashMap<String, Arc<Room>>) -> String {
    let alphabet_len = u64::try_from(CODE_ALPHABET.len()).expect("alphabet fits in u64");
    let mut rng = fresh_seed() | 1;
    loop {
        let code: String = (0..CODE_LENGTH)
            .map(|_| {
                rng ^= rng << 13;
                rng ^= rng >> 7;
                rng ^= rng << 17;
                CODE_ALPHABET[(rng % alphabet_len) as usize] as char
            })
            .collect();
        if !rooms.contains_key(&code) {
            return code;
        }
    }
}

/// A human-readable refusal.
fn error(message: impl Into<String>) -> ServerMessage {
    ServerMessage::Error {
        message: message.into(),
    }
}

/// Drive a seated connection: read client input, write server snapshots,
/// until the connection ends.
async fn run_seated(
    sink: &mut SplitSink<WebSocket, Message>,
    stream: &mut SplitStream<WebSocket>,
    shared: &Shared,
    seat: &Seat,
) {
    let Some(room) = lookup(shared, &seat.code).await else {
        // The room went between seating and playing; the client learns of it
        // through the snapshots it no longer receives, and the connection ends.
        return;
    };
    let mut snapshots = room.events.subscribe();
    // Close the race between seating and subscribing: the client is told the
    // lobby as it stands, once the subscription is live.
    if !send(sink, &room.lobby().await).await {
        return;
    }
    loop {
        tokio::select! {
            incoming = stream.next() => {
                let Some(Ok(message)) = incoming else { break };
                if handle_client_message(sink, &room, seat.player, message).await {
                    break;
                }
            }
            snapshot = snapshots.recv() => {
                let Ok(snapshot) = snapshot else { break };
                if !send(sink, &snapshot).await {
                    break;
                }
            }
        }
    }
}

/// Find a live room by code.
async fn lookup(shared: &Shared, code: &str) -> Option<Arc<Room>> {
    shared.rooms.lock().await.get(code).cloned()
}

/// A player has disconnected: free their seat. The room outlives a departing
/// paddle — a refreshed player can rejoin with the same code — and goes when
/// the last paddle empties. A CPU seat cannot outlive its human (ADR 0011):
/// its room goes at once.
async fn on_disconnect(shared: &Shared, seat: &Seat) {
    let Some(room) = lookup(shared, &seat.code).await else {
        return;
    };
    let last_gone = {
        let mut inner = room.inner.lock().await;
        inner.slots[seat.player] = false;
        inner.inputs[seat.player] = Input::neutral();
        inner.ready = [false; PLAYER_SLOTS];
        if inner.cpu.is_some() {
            // The CPU seat cannot outlive its human: the room goes.
            true
        } else {
            // Reset so the next pair starts clean, by the room's own rules.
            let config = inner.state.config;
            inner.state = GameState::with_config(config, fresh_seed());
            inner.slots.iter().all(|&taken| !taken)
        }
    };
    if last_gone {
        shared.rooms.lock().await.remove(&room.code);
    } else {
        // The pair is still (partly) here: tell them the lobby changed.
        room.push_lobby().await;
    }
}

/// Apply one client message. Returns `true` to disconnect the player.
async fn handle_client_message(
    sink: &mut SplitSink<WebSocket, Message>,
    room: &Room,
    player: usize,
    message: Message,
) -> bool {
    let Message::Text(text) = message else {
        return false;
    };
    match serde_json::from_str::<ClientMessage>(&text) {
        Ok(ClientMessage::Input { up, down, action }) => {
            room.inner.lock().await.inputs[player] = Input { up, down, action };
        }
        Ok(ClientMessage::Ping { t }) => {
            if !send(sink, &ServerMessage::Pong { t }).await {
                return true;
            }
        }
        Ok(ClientMessage::Ready { ready }) => {
            set_ready(room, player, ready).await;
        }
        Ok(ClientMessage::Rematch) => {
            rematch(room).await;
        }
        Ok(ClientMessage::CreateRoom { .. })
        | Ok(ClientMessage::JoinRoom { .. })
        | Ok(ClientMessage::JoinCpu { .. }) => {
            // Already seated: a second room ask is refused.
            let _ = send(sink, &error("already seated")).await;
            return true;
        }
        Err(_) => {
            let _ = send(sink, &error("malformed message")).await;
            return true;
        }
    }
    false
}

/// Mark a paddle ready — or not — and start the match when both are.
///
/// The match starts when both paddles are taken, both are ready, and the
/// court is still waiting. The serve goes toward the player who completed the
/// pair, the rule the first joiner of a pair followed (ADR 0006).
async fn set_ready(room: &Room, player: usize, ready: bool) {
    {
        let mut inner = room.inner.lock().await;
        inner.ready[player] = ready;
        let both_ready = inner.slots.iter().all(|&taken| taken)
            && inner.ready.iter().all(|&r| r)
            && inner.state.status == MatchStatus::Waiting;
        if both_ready {
            // Serve toward the player who completed the pair.
            inner.state.start(player == 1);
        }
    }
    room.push_lobby().await;
}

/// A rematch: the same room and rules, a fresh match.
///
/// An online room returns to its lobby — both players must mark ready again.
/// A CPU room restarts at once: the policy needs no consent, and the human's
/// rematch ask is the consent.
async fn rematch(room: &Room) {
    {
        let mut inner = room.inner.lock().await;
        if inner.state.status != MatchStatus::Finished {
            // Only a finished match rematches; a rally in flight is left
            // alone.
            return;
        }
        let config = inner.state.config;
        let has_cpu = inner.cpu.is_some();
        inner.state = GameState::with_config(config, fresh_seed());
        inner.inputs = [Input::neutral(); PLAYER_SLOTS];
        inner.ready = [false; PLAYER_SLOTS];
        if has_cpu {
            // The CPU room restarts at once, serving toward the human.
            inner.state.start(false);
        }
    }
    room.push_lobby().await;
}

/// Serialise a message and write it to the socket. `false` on failure.
async fn send(sink: &mut SplitSink<WebSocket, Message>, message: &ServerMessage) -> bool {
    let Ok(json) = serde_json::to_string(message) else {
        return false;
    };
    sink.send(Message::Text(json.into())).await.is_ok()
}

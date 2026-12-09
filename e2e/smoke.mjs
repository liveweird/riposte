// End-to-end smoke test against a running Riposte stack.
//
// Drives a full client lifecycle through the deployed topology
// (nginx → authoritative server): a host creates a room, a guest joins with
// its code, both mark ready and the match starts toward the second ready
// paddle, input reaches the sender's paddle and is seen by the other client,
// keep-alive round-trips, a full room is refused, and a CPU ask seats the
// server policy in a room of its own. Exits non-zero on the first failed
// check.
//
// Usage: node e2e/smoke.mjs [ws://host:port/ws]   (default: Compose stack)

const URL = process.argv[2] || "ws://localhost:8000/ws";
// The stack may still be starting when the test begins.
const STARTUP_GRACE_MS = 20_000;
const WATCHDOG_MS = 45_000;
const MESSAGE_TIMEOUT_MS = 10_000;

function check(condition, label) {
  if (!condition) {
    throw new Error(`FAIL: ${label}`);
  }
  console.log(`ok: ${label}`);
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.onopen = () => resolve(socket);
    socket.onerror = () => reject(new Error(`cannot connect to ${url}`));
  });
}

// The next message matching `predicate`; non-matching messages (the snapshot
// flood) are ignored. Rejects on timeout, socket error, or close.
function nextMessage(socket, predicate, label, timeoutMs = MESSAGE_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`FAIL: timeout waiting for ${label}`)),
      timeoutMs,
    );
    const settle = (error) => {
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("close", onClose);
      reject(error);
    };
    const onMessage = (event) => {
      const message = JSON.parse(event.data);
      if (!predicate(message)) {
        return;
      }
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("close", onClose);
      resolve(message);
    };
    const onClose = () => settle(new Error(`FAIL: socket closed waiting for ${label}`));
    socket.addEventListener("message", onMessage);
    socket.addEventListener("close", onClose);
  });
}

function send(socket, message) {
  socket.send(JSON.stringify(message));
}

// Connect, retrying until the stack is up.
async function connectWithRetry(url) {
  const deadline = Date.now() + STARTUP_GRACE_MS;
  for (;;) {
    try {
      return await connect(url);
    } catch (error) {
      if (Date.now() > deadline) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

// Connect and ask to host a room with the default rules; returns the socket
// and its seating (code, paddle, rules).
async function hostRoom(url) {
  const socket = await connectWithRetry(url);
  send(socket, { type: "create_room", config: DEFAULT_CONFIG });
  const seated = await nextMessage(socket, (m) => m.type === "seated", "seated");
  return { socket, seated };
}

// Connect and ask to join the room with the given code; returns the socket
// and its seating.
async function joinRoom(url, code) {
  const socket = await connectWithRetry(url);
  send(socket, { type: "join_room", code });
  const seated = await nextMessage(socket, (m) => m.type === "seated", "seated");
  return { socket, seated };
}

// Mark this paddle ready.
function ready(socket) {
  send(socket, { type: "ready", ready: true });
}

const isSnapshot = (message) => message.type === "snapshot";
const isPlaying = (message) => isSnapshot(message) && message.state.status === "Playing";

// The default rules (ADR 0014): the client picks them, the server plays them.
// Written out here because the smoke test drives the wire directly.
const DEFAULT_CONFIG = {
  winning_score: 11,
  ball_speed: 16,
  speed_increment: 1,
  max_ball_speed: 40,
  serve_delay_ticks: 96,
  spawn_min_ticks: 360,
  spawn_max_ticks: 540,
  max_power_ups: 2,
  power_up_lifetime_ticks: 720,
  effect_ticks: 480,
  toxic_lifetime_ticks: 600,
  spin_strength: 1,
  magnet_range: 6,
  magnet_force: 15,
  brick_wave_ticks: 240,
  brick_cap: 12,
  brick_ghost_ticks: 36,
};

async function main() {
  // The host creates a room and is seated on the left paddle.
  const { socket: alice, seated: aliceSeat } = await hostRoom(URL);
  check(aliceSeat.player_id === 0, "the host is seated as player 1");
  check(
    typeof aliceSeat.code === "string" && aliceSeat.code.length === 4,
    "the room carries a four-character code",
  );
  check(
    aliceSeat.config.winning_score === DEFAULT_CONFIG.winning_score,
    "the seating carries the rules the host chose",
  );

  // Snapshots stream and keep-alive round-trips.
  const snapshot = await nextMessage(alice, isSnapshot, "first snapshot");
  check(
    typeof snapshot.state.score.left === "number" &&
      typeof snapshot.state.score.right === "number",
    "snapshot carries the score shape",
  );
  check(
    Array.isArray(snapshot.state.balls) &&
      Array.isArray(snapshot.state.power_ups) &&
      typeof snapshot.state.spawn_ticks === "number" &&
      typeof snapshot.state.spawn_rng === "number",
    "snapshot carries the milestone-6 state shape",
  );
  check(
    typeof snapshot.state.balls[0].spin === "number",
    "snapshot carries the milestone-12 ball spin",
  );
  check(
    Array.isArray(snapshot.state.bricks) &&
      typeof snapshot.state.brick_wave_ticks === "number",
    "snapshot carries the brick-wave state shape",
  );
  check(
    Array.isArray(snapshot.state.icicles) &&
      Array.isArray(snapshot.state.buff_pickups) &&
      typeof snapshot.state.buff_spawn_ticks === "number" &&
      Array.isArray(snapshot.state.left_paddle.buffs) &&
      typeof snapshot.state.left_paddle.frozen_ticks === "number" &&
      typeof snapshot.state.left_paddle.action_held === "boolean" &&
      Array.isArray(snapshot.state.right_paddle.buffs) &&
      typeof snapshot.state.right_paddle.frozen_ticks === "number" &&
      typeof snapshot.state.right_paddle.action_held === "boolean",
    "snapshot carries the milestone-13 buff state shape",
  );
  send(alice, { type: "ping", t: 42 });
  const pong = await nextMessage(alice, (m) => m.type === "pong", "pong");
  check(pong.t === 42, "ping round-trips as pong");

  // The guest joins with the code: the lobby tells the host its guest arrived.
  const { socket: bob, seated: bobSeat } = await joinRoom(URL, aliceSeat.code);
  check(bobSeat.player_id === 1, "the guest is seated as player 2");
  check(bobSeat.code === aliceSeat.code, "the guest joins the host's room");
  const lobby = await nextMessage(
    alice,
    (m) => m.type === "lobby" && m.guest_connected,
    "lobby update",
  );
  check(!lobby.host_ready && !lobby.guest_ready, "the lobby starts unready");

  // Both mark ready: the match starts, served toward the second ready paddle.
  // The readys are spaced so the pairing order is the test's, not the
  // network's: the host waits for the lobby to confirm her ready landed
  // before the guest marks hers, so the guest always completes the pair.
  ready(alice);
  const hostReady = await nextMessage(
    alice,
    (m) => m.type === "lobby" && m.host_ready,
    "host ready",
  );
  check(!hostReady.guest_ready, "the guest is still unready");
  ready(bob);
  const playing = await nextMessage(alice, isPlaying, "match start");
  check(playing.state.balls[0].vel.x > 0, "serve goes toward the second ready paddle");
  check(
    playing.state.bricks.length === 0,
    "the court starts with no bricks — the waves build the field",
  );

  // Input from player 1 moves the left paddle; player 2 sees it too.
  send(alice, { type: "input", up: true, down: false, action: false });
  const paddleMoved = (m) => isSnapshot(m) && m.state.left_paddle.y > 9.5;
  await nextMessage(alice, paddleMoved, "left paddle movement");
  check(true, "player 1's input moves the left paddle");
  await nextMessage(bob, paddleMoved, "paddle movement seen by player 2");
  check(true, "player 2 receives the same snapshots");

  // Player 2 never moves, so the ball rebounds off his centred paddle and
  // passes player 1 (whose paddle is pinned at the top): player 2 scores.
  // The point is followed by a serve delay, then a serve toward the conceder.
  const scored = await nextMessage(
    alice,
    (m) => isSnapshot(m) && m.state.score.right === 1,
    "first point",
  );
  check(scored.state.serve_ticks > 0, "a point is followed by a serve delay");
  check(scored.state.power_ups.length === 0, "a point clears the court of power-ups");
  const served = await nextMessage(
    alice,
    (m) => isSnapshot(m) && m.state.serve_ticks === 0 && m.state.status === "Playing",
    "serve after the delay",
  );
  check(served.state.balls[0].vel.x < 0, "the serve goes toward the player who conceded");

  // The spawn cadence: within ~9 seconds of live play a power-up appears,
  // one of the eleven kinds, sitting in the court and full-lived.
  const spawned = await nextMessage(
    alice,
    (m) => isSnapshot(m) && m.state.power_ups.length > 0,
    "power-up spawn",
    15_000,
  );
  const powerUp = spawned.state.power_ups[0];
  check(
    [
      "ball_faster",
      "paddle_longer",
      "paddle_shorter",
      "paddle_faster",
      "paddle_slower",
      "extra_ball",
      "wall",
      "toxic_ball",
      "magnet_attract",
      "magnet_repel",
      "controls_reversed",
    ].includes(powerUp.kind),
    "the spawn is one of the eleven kinds",
  );
  check(powerUp.ticks > 0, "the spawn starts full-lived");

  // The room is full: a third ask with the same code is refused with a reason.
  const carol = await connectWithRetry(URL);
  send(carol, { type: "join_room", code: aliceSeat.code });
  const refusal = await nextMessage(carol, (m) => m.type === "error", "refusal");
  check(refusal.message.includes("full"), "a full room is refused with a reason");
  carol.close();

  alice.close();
  bob.close();

  // The CPU case: a lone ask seats the server policy in a room of its own —
  // with rules of the player's choosing.
  const cpuSocket = await connectWithRetry(URL);
  const cpuConfig = { ...DEFAULT_CONFIG, ball_speed: 20 };
  send(cpuSocket, { type: "join_cpu", difficulty: "medium", config: cpuConfig });
  const cpuSeat = await nextMessage(cpuSocket, (m) => m.type === "seated", "cpu seated");
  check(cpuSeat.player_id === 0, "the CPU joiner is seated as player 1");
  const cpuPlaying = await nextMessage(cpuSocket, isPlaying, "cpu match start");
  check(cpuPlaying.state.balls[0].vel.x < 0, "the CPU match serves toward the human");
  check(
    cpuPlaying.state.config.ball_speed === 20,
    "the match carries the rules the player chose",
  );
  const cpuMoved = (m) => isSnapshot(m) && m.state.right_paddle.y !== 9;
  await nextMessage(cpuSocket, cpuMoved, "cpu paddle movement");
  check(true, "the server CPU steers without any input");
  cpuSocket.close();

  console.log("SMOKE OK");
}

const watchdog = setTimeout(() => {
  console.error("FAIL: watchdog expired");
  process.exit(1);
}, WATCHDOG_MS);

main()
  .then(() => clearTimeout(watchdog))
  .catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
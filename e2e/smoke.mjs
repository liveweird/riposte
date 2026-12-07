// End-to-end smoke test against a running Riposte stack.
//
// Drives a full client lifecycle through the deployed topology
// (nginx → authoritative server): two players join, the match starts toward
// the second joiner, input reaches the sender's paddle and is seen by the
// other client, keep-alive round-trips, a third connection is refused, and a
// CPU join seats the server policy once the server is empty again.
// Exits non-zero on the first failed check.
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

// Connect and receive a welcome, retrying until the server has noticed any
// recent disconnects: the match reset is broadcast to nobody, and a
// connection to a not-yet-freed server closes without a welcome.
async function connectWelcomed(url) {
  const deadline = Date.now() + STARTUP_GRACE_MS;
  for (;;) {
    const socket = await connect(url).catch(() => null);
    if (socket !== null) {
      const welcome = await nextMessage(socket, (m) => m.type === "welcome", "welcome")
        .then((message) => message)
        .catch(() => null);
      if (welcome !== null) {
        return { socket, welcome };
      }
      socket.close();
    }
    if (Date.now() > deadline) {
      throw new Error("FAIL: the server never welcomed a joiner");
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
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
  serve_delay_ticks: 45,
  spawn_min_ticks: 360,
  spawn_max_ticks: 540,
  max_power_ups: 2,
  power_up_lifetime_ticks: 720,
  effect_ticks: 480,
  toxic_lifetime_ticks: 600,
};

async function main() {
  // Player 1 joins and is welcomed into slot 0.
  const alice = await connectWithRetry(URL);
  const welcome = await nextMessage(alice, (m) => m.type === "welcome", "welcome");
  check(welcome.player_id === 0, "first player is welcomed as player 1 (slot 0)");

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
  send(alice, { type: "ping", t: 42 });
  const pong = await nextMessage(alice, (m) => m.type === "pong", "pong");
  check(pong.t === 42, "ping round-trips as pong");

  // Player 2 joins: the match starts, served toward the second joiner.
  const bob = await connectWithRetry(URL);
  const bobWelcome = await nextMessage(bob, (m) => m.type === "welcome", "second welcome");
  check(bobWelcome.player_id === 1, "second player is welcomed as player 2 (slot 1)");
  const playing = await nextMessage(alice, isPlaying, "match start");
  check(playing.state.balls[0].vel.x > 0, "serve goes toward the second joiner");

  // Input from player 1 moves the left paddle; player 2 sees it too.
  send(alice, { type: "input", up: true, down: false });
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
  // one of the eight kinds, sitting in the court and full-lived.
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
    ].includes(powerUp.kind),
    "the spawn is one of the eight kinds",
  );
  check(powerUp.ticks > 0, "the spawn starts full-lived");

  // The server is full: a third connection must not be welcomed.
  let thirdWelcomed = false;
  const carol = await connect(URL).catch(() => null);
  if (carol !== null) {
    thirdWelcomed = await nextMessage(carol, (m) => m.type === "welcome", "welcome")
      .then(() => true)
      .catch(() => false);
    carol.close();
  }
  check(!thirdWelcomed, "a third connection is refused without a welcome");

  alice.close();
  bob.close();

  // The CPU case: with the pair gone the server frees its slots, and a lone
  // joiner can ask for the CPU — with rules of their own choosing.
  const { socket: cpuJoiner, welcome: cpuWelcome } = await connectWelcomed(URL);
  check(cpuWelcome.player_id === 0, "the CPU joiner is welcomed as player 1");
  const cpuConfig = { ...DEFAULT_CONFIG, ball_speed: 20 };
  send(cpuJoiner, { type: "join_cpu", difficulty: "medium", config: cpuConfig });
  const cpuPlaying = await nextMessage(cpuJoiner, isPlaying, "cpu match start");
  check(cpuPlaying.state.balls[0].vel.x < 0, "the CPU match serves toward the human");
  check(
    cpuPlaying.state.config.ball_speed === 20,
    "the match carries the rules the player chose",
  );
  const cpuMoved = (m) => isSnapshot(m) && m.state.right_paddle.y !== 9;
  await nextMessage(cpuJoiner, cpuMoved, "cpu paddle movement");
  check(true, "the server CPU steers without any input");
  cpuJoiner.close();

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
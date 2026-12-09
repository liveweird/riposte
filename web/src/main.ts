import { AudioEngine } from "./audio/engine";
import { HotseatMatch } from "./game/hotseat";
import { ServerMatch } from "./game/server";
import { HotseatKeyboard } from "./input/hotseat-keyboard";
import { KeyboardInput } from "./input/keyboard";
import { Connection } from "./net/connection";
import type { Difficulty, GameState, MatchConfig } from "./protocol";
import { Renderer } from "./render/renderer";
import { type Frequency, loadSettings, type Settings, saveSettings, toConfig } from "./settings";
import { Hud, type Mode } from "./ui/hud";
import { Lobby } from "./ui/lobby";

const canvas = document.querySelector<HTMLCanvasElement>("#game");
if (!canvas) {
  throw new Error("canvas #game not found");
}

const onlineButton = document.querySelector<HTMLButtonElement>("#mode-online");
const hotseatButton = document.querySelector<HTMLButtonElement>("#mode-hotseat");
const cpuButton = document.querySelector<HTMLButtonElement>("#mode-cpu");
const difficultySelect = document.querySelector<HTMLSelectElement>("#cpu-difficulty");
const settingsButton = document.querySelector<HTMLButtonElement>("#mode-settings");
const settingsPanel = document.querySelector<HTMLElement>("#settings");
const rematchButton = document.querySelector<HTMLButtonElement>("#rematch");
const soundButton = document.querySelector<HTMLButtonElement>("#sound");
if (
  !onlineButton ||
  !hotseatButton ||
  !cpuButton ||
  !difficultySelect ||
  !settingsButton ||
  !settingsPanel ||
  !rematchButton ||
  !soundButton
) {
  throw new Error("mode controls not found");
}
// Grouped after the guard so every use site is non-null without assertions.
const controls = {
  online: onlineButton,
  hotseat: hotseatButton,
  cpu: cpuButton,
  difficulty: difficultySelect,
  settings: settingsButton,
  panel: settingsPanel,
  rematch: rematchButton,
  sound: soundButton,
};

// --- audio: one voice per derived event (ADR 0010) ---

/** The localStorage key holding the sound preference. */
const SOUND_KEY = "riposte.sound";

const audio = new AudioEngine();
// Browsers only allow audio after a user gesture; the first click or keypress
// unlocks it.
const unlock = () => audio.unlock();
document.addEventListener("pointerdown", unlock, { once: true });
document.addEventListener("keydown", unlock, { once: true });
// The sound preference persists between visits.
audio.muted = localStorage.getItem(SOUND_KEY) === "off";

const renderer = new Renderer(canvas, (events) => audio.play(events));
const hud = new Hud();

let mode: Mode = "online";
let latestState: GameState | null = null;
// Bumped on every mode switch, so a slow async start can never land after
// the user has already switched again.
let generation = 0;

// --- settings: the rules the player tunes (ADR 0014) ---

/** The rules as last chosen; they persist between visits. */
let settings: Settings = loadSettings();

function control<T extends HTMLElement>(id: string): T {
  const element = document.querySelector<T>(id);
  if (!element) {
    throw new Error(`settings control ${id} not found`);
  }
  return element;
}

/** Read the panel's controls into settings. */
function readPanel(): Settings {
  return {
    winning_score: Number(control<HTMLInputElement>("#set-winning-score").value),
    ball_speed: Number(control<HTMLInputElement>("#set-ball-speed").value),
    speed_increment: Number(control<HTMLInputElement>("#set-speed-increment").value),
    frequency: control<HTMLSelectElement>("#set-frequency").value as Frequency,
    effect_seconds: Number(control<HTMLInputElement>("#set-effect-seconds").value),
    max_power_ups: Number(control<HTMLInputElement>("#set-max-power-ups").value),
    spin_strength: Number(control<HTMLInputElement>("#set-spin-strength").value),
    magnet_range: Number(control<HTMLInputElement>("#set-magnet-range").value),
    magnet_force: Number(control<HTMLInputElement>("#set-magnet-force").value),
    brick_wave_ticks: Number(control<HTMLInputElement>("#set-brick-wave-ticks").value),
    brick_cap: Number(control<HTMLInputElement>("#set-brick-cap").value),
    brick_ghost_ticks: Number(control<HTMLInputElement>("#set-brick-ghost-ticks").value),
  };
}

/** Write settings into the panel's controls. */
function writePanel(settings: Settings): void {
  control<HTMLInputElement>("#set-winning-score").value = String(settings.winning_score);
  control<HTMLInputElement>("#set-ball-speed").value = String(settings.ball_speed);
  control<HTMLInputElement>("#set-speed-increment").value = String(settings.speed_increment);
  control<HTMLSelectElement>("#set-frequency").value = settings.frequency;
  control<HTMLInputElement>("#set-effect-seconds").value = String(settings.effect_seconds);
  control<HTMLInputElement>("#set-max-power-ups").value = String(settings.max_power_ups);
  control<HTMLInputElement>("#set-spin-strength").value = String(settings.spin_strength);
  control<HTMLInputElement>("#set-magnet-range").value = String(settings.magnet_range);
  control<HTMLInputElement>("#set-magnet-force").value = String(settings.magnet_force);
  control<HTMLInputElement>("#set-brick-wave-ticks").value = String(settings.brick_wave_ticks);
  control<HTMLInputElement>("#set-brick-cap").value = String(settings.brick_cap);
  control<HTMLInputElement>("#set-brick-ghost-ticks").value = String(settings.brick_ghost_ticks);
  updateOutputs();
}

/** Keep the sliders' readouts honest with their values. */
function updateOutputs(): void {
  control<HTMLOutputElement>("#out-ball-speed").textContent =
    `${control<HTMLInputElement>("#set-ball-speed").value} u/s`;
  control<HTMLOutputElement>("#out-speed-increment").textContent =
    `+${control<HTMLInputElement>("#set-speed-increment").value} per hit`;
  control<HTMLOutputElement>("#out-effect-seconds").textContent =
    `${control<HTMLInputElement>("#set-effect-seconds").value} s`;
  control<HTMLOutputElement>("#out-spin-strength").textContent =
    `×${control<HTMLInputElement>("#set-spin-strength").value}`;
  control<HTMLOutputElement>("#out-magnet-range").textContent =
    `${control<HTMLInputElement>("#set-magnet-range").value} u`;
  control<HTMLOutputElement>("#out-magnet-force").textContent =
    `${control<HTMLInputElement>("#set-magnet-force").value} u/s`;
}

writePanel(settings);

// A committed change (release, not drag) re-reads, persists, and restarts a
// local match so the new rules take effect at once.
for (const element of settingsPanel.querySelectorAll("input, select")) {
  element.addEventListener("change", () => {
    settings = readPanel();
    saveSettings(settings);
    updateOutputs();
    if (mode === "hotseat" || mode === "cpu") {
      void setMode(mode);
    }
  });
  element.addEventListener("input", updateOutputs);
}

controls.settings.addEventListener("click", () => {
  settingsPanel.hidden = !settingsPanel.hidden;
  controls.settings.setAttribute("aria-expanded", String(!settingsPanel.hidden));
});

// --- server sessions: online play and vs-CPU, both over one WebSocket ---

let connection: Connection | null = null;
let server: ServerMatch | null = null;
let detachOnlineInput: (() => void) | null = null;
// The seated room, for the rematch ask: an online room carries a code both
// players share (ADR 0015).
let roomCode: string | null = null;
let roomPlayer: number | null = null;

/**
 * The online lobby panel (ADR 0015): create a room, or join one with its
 * code; then mark ready and play.
 */
const lobby = new Lobby({
  create: () => connection?.sendCreateRoom(toConfig(settings)),
  join: (code) => connection?.sendJoinRoom(code),
  ready: (ready) => connection?.sendReady(ready),
});

/**
 * Start a server-driven session: online play, or a match against the CPU
 * (ADR 0011). Online play names a room first — create one, or join one with
 * its code (ADR 0015) — and the CPU ask rides the open: the server seats the
 * policy in a room of its own and starts at once.
 */
function startServer(kind: "online" | "cpu"): void {
  const conn = new Connection();
  const keyboard = new KeyboardInput();
  detachOnlineInput = keyboard.attach((intent) => {
    conn.sendInput(intent.up, intent.down, intent.action);
    server?.setInput(intent);
  });
  conn.connect({
    onOpen: () => {
      if (kind === "cpu") {
        conn.sendJoinCpu(readDifficulty(), toConfig(settings));
      }
    },
    onSeated: (seated) => {
      hud.setMode(kind, seated.player_id);
      if (kind === "online") {
        roomCode = seated.code;
        roomPlayer = seated.player_id;
        lobby.showRoom(seated.code, seated.player_id);
      }
      // Prediction arms with the room's rules: the same config ticks the
      // authority and the prediction, so they cannot disagree (ADR 0014).
      void armPrediction(seated.player_id, seated.config);
    },
    onLobby: (lobbyMessage) => {
      if (kind === "online") {
        lobby.update(lobbyMessage);
      }
    },
    onSnapshot: (state) => {
      latestState = state;
      server?.reconcile(state);
      if (kind === "online" && state.status === "Playing") {
        // The match is under way: the lobby has done its job.
        lobby.hide();
      }
    },
    onError: (message) => hud.setStatus(message),
  });
  connection = conn;
  hud.setMode(kind, null);
  if (kind === "online") {
    lobby.showAsk();
  }
}

/**
 * Turn on client-side prediction once the room seats us. Prediction is an
 * enhancement: until it is armed (or if the WASM core fails to load) the
 * client renders the authoritative snapshots as-is.
 */
async function armPrediction(playerId: number, config: MatchConfig): Promise<void> {
  const mine = generation;
  try {
    const match = await ServerMatch.create(config);
    if (mine !== generation) {
      // The user switched modes while the WASM core was loading.
      match.dispose();
      return;
    }
    match.setPlayer(playerId);
    server = match;
  } catch (error) {
    hud.setStatus(`Prediction unavailable: ${String(error)}`);
  }
}

function stopServer(): void {
  detachOnlineInput?.();
  detachOnlineInput = null;
  server?.dispose();
  server = null;
  connection?.close();
  connection = null;
  roomCode = null;
  roomPlayer = null;
  lobby.hide();
}

// --- hotseat session: two humans, one keyboard, the WASM core in-browser ---

let hotseat: HotseatMatch | null = null;
let hotseatKeyboard: HotseatKeyboard | null = null;
let detachHotseatInput: (() => void) | null = null;

function stopHotseat(): void {
  detachHotseatInput?.();
  detachHotseatInput = null;
  hotseat?.dispose();
  hotseat = null;
  hotseatKeyboard = null;
}

async function startHotseat(mine: number): Promise<void> {
  try {
    const match = await HotseatMatch.create(toConfig(settings));
    if (mine !== generation) {
      // The user switched modes while the WASM core was loading.
      match.dispose();
      return;
    }
    const keyboard = new HotseatKeyboard();
    detachHotseatInput = keyboard.attach();
    hotseat = match;
    hotseatKeyboard = keyboard;
    match.start();
    hud.setMode("hotseat", null);
  } catch (error) {
    // The bindings are a build artifact: they only exist after `make wasm`
    // (or a Docker image build).
    hud.setMode("hotseat", null);
    hud.setStatus(`Local play failed to load: ${String(error)}`);
  }
}

// --- cpu difficulty: the ask the server acts on ---

/** The difficulty chosen in the UI; the select only offers these three. */
function readDifficulty(): Difficulty {
  const value = controls.difficulty.value;
  return value === "easy" || value === "medium" || value === "hard" ? value : "medium";
}

// --- mode switching ---

async function setMode(next: Mode): Promise<void> {
  generation += 1;
  const mine = generation;
  stopServer();
  stopHotseat();
  latestState = null;
  mode = next;
  hud.setStatus(null);
  updateModeButtons();
  if (next === "online" || next === "cpu") {
    startServer(next);
  } else {
    await startHotseat(mine);
  }
}

function updateModeButtons(): void {
  controls.online.classList.toggle("active", mode === "online");
  controls.hotseat.classList.toggle("active", mode === "hotseat");
  controls.cpu.classList.toggle("active", mode === "cpu");
  controls.difficulty.hidden = mode !== "cpu";
  // Online matches play the default rules until rooms carry settings, so the
  // panel only shows for the modes it governs.
  controls.settings.hidden = mode === "online";
  if (mode === "online") {
    controls.panel.hidden = true;
    controls.settings.setAttribute("aria-expanded", "false");
  }
}

controls.online.addEventListener("click", () => void setMode("online"));
controls.hotseat.addEventListener("click", () => void setMode("hotseat"));
controls.cpu.addEventListener("click", () => void setMode("cpu"));
// A finished match restarts: a local match in place; a server match asks the
// room for a rematch (ADR 0015) — an online room returns to its lobby, a CPU
// room restarts at once.
controls.rematch.addEventListener("click", () => {
  if (mode === "hotseat") {
    void setMode("hotseat");
  } else if (connection !== null) {
    connection.sendRematch();
    if (mode === "online" && roomCode !== null && roomPlayer !== null) {
      lobby.showRoom(roomCode, roomPlayer);
    }
  } else {
    void setMode(mode);
  }
});
controls.difficulty.addEventListener("change", () => {
  if (mode === "cpu") {
    void setMode("cpu");
  }
});

/** Label the sound toggle and keep its accessibility state honest. */
function updateSoundButton(): void {
  controls.sound.textContent = audio.muted ? "Sound: off" : "Sound: on";
  controls.sound.setAttribute("aria-pressed", String(!audio.muted));
}
controls.sound.addEventListener("click", () => {
  audio.muted = !audio.muted;
  // Unmuting is itself a gesture: resume the context if it is still locked.
  audio.unlock();
  localStorage.setItem(SOUND_KEY, audio.muted ? "off" : "on");
  updateSoundButton();
});
updateSoundButton();

// --- frame loop ---

function animate(now: number): void {
  requestAnimationFrame(animate);
  if (mode === "hotseat" && hotseat !== null && hotseatKeyboard !== null) {
    hotseat.setInputs(hotseatKeyboard.left, hotseatKeyboard.right);
    latestState = hotseat.advance(now);
  }
  if ((mode === "online" || mode === "cpu") && server !== null) {
    // Render the prediction; it re-anchors to every authoritative snapshot.
    // In a CPU match the predicted right paddle runs neutral — the policy's
    // input never reaches this client — and the snapshots correct it.
    latestState = server.advance(now) ?? latestState;
  }
  if (latestState !== null) {
    renderer.render(latestState);
    hud.update(latestState);
  }
  controls.rematch.hidden = !(
    latestState?.status === "Finished" &&
    (mode === "hotseat" || connection !== null)
  );
}

// The surface re-fits to the screen whenever the viewport changes.
window.addEventListener("resize", () => renderer.resize());

void setMode("online");
requestAnimationFrame(animate);

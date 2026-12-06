import { AudioEngine } from "./audio/engine";
import { HotseatMatch } from "./game/hotseat";
import { ServerMatch } from "./game/server";
import { HotseatKeyboard } from "./input/hotseat-keyboard";
import { KeyboardInput } from "./input/keyboard";
import { Connection } from "./net/connection";
import type { Difficulty, GameState } from "./protocol";
import { Renderer } from "./render/renderer";
import { Hud, type Mode } from "./ui/hud";

const canvas = document.querySelector<HTMLCanvasElement>("#game");
if (!canvas) {
  throw new Error("canvas #game not found");
}

const onlineButton = document.querySelector<HTMLButtonElement>("#mode-online");
const hotseatButton = document.querySelector<HTMLButtonElement>("#mode-hotseat");
const cpuButton = document.querySelector<HTMLButtonElement>("#mode-cpu");
const difficultySelect = document.querySelector<HTMLSelectElement>("#cpu-difficulty");
const rematchButton = document.querySelector<HTMLButtonElement>("#rematch");
const soundButton = document.querySelector<HTMLButtonElement>("#sound");
if (
  !onlineButton ||
  !hotseatButton ||
  !cpuButton ||
  !difficultySelect ||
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

// --- server sessions: online play and vs-CPU, both over one WebSocket ---

let connection: Connection | null = null;
let server: ServerMatch | null = null;
let detachOnlineInput: (() => void) | null = null;

/**
 * Start a server-driven session: online play, or a match against the CPU
 * (ADR 0011). The CPU ask rides the welcome — once the server tells us which
 * paddle we hold, we ask it to seat the policy — and prediction arms the same
 * way in both modes.
 */
function startServer(kind: "online" | "cpu"): void {
  const conn = new Connection();
  const keyboard = new KeyboardInput();
  detachOnlineInput = keyboard.attach((intent) => {
    conn.sendInput(intent.up, intent.down);
    server?.setInput(intent);
  });
  conn.connect({
    onWelcome: (playerId) => {
      hud.setMode(kind, playerId);
      if (kind === "cpu") {
        conn.sendJoinCpu(readDifficulty());
      }
      void armPrediction(playerId);
    },
    onSnapshot: (state) => {
      latestState = state;
      server?.reconcile(state);
    },
    onError: (message) => hud.setStatus(message),
  });
  connection = conn;
  hud.setMode(kind, null);
}

/**
 * Turn on client-side prediction once the welcome tells us which paddle we
 * control. Prediction is an enhancement: until it is armed (or if the WASM
 * core fails to load) the client renders the authoritative snapshots as-is.
 */
async function armPrediction(playerId: number): Promise<void> {
  const mine = generation;
  try {
    const match = await ServerMatch.create();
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
    const match = await HotseatMatch.create();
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
}

controls.online.addEventListener("click", () => void setMode("online"));
controls.hotseat.addEventListener("click", () => void setMode("hotseat"));
controls.cpu.addEventListener("click", () => void setMode("cpu"));
// A finished local match restarts in the same mode; a difficulty change
// restarts the CPU match so it takes effect at once.
controls.rematch.addEventListener("click", () => void setMode(mode));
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
    hud.update(latestState, mode);
  }
  controls.rematch.hidden = !(
    (mode === "hotseat" || mode === "cpu") &&
    latestState?.status === "Finished"
  );
}

// The surface re-fits to the screen whenever the viewport changes.
window.addEventListener("resize", () => renderer.resize());

void setMode("online");
requestAnimationFrame(animate);

import { HotseatMatch } from "./game/hotseat";
import { OnlineMatch } from "./game/online";
import { HotseatKeyboard } from "./input/hotseat-keyboard";
import { KeyboardInput } from "./input/keyboard";
import { Connection } from "./net/connection";
import type { GameState } from "./protocol";
import { Renderer } from "./render/renderer";
import { Hud, type Mode } from "./ui/hud";

const canvas = document.querySelector<HTMLCanvasElement>("#game");
if (!canvas) {
  throw new Error("canvas #game not found");
}

const onlineButton = document.querySelector<HTMLButtonElement>("#mode-online");
const hotseatButton = document.querySelector<HTMLButtonElement>("#mode-hotseat");
const rematchButton = document.querySelector<HTMLButtonElement>("#rematch");
if (!onlineButton || !hotseatButton || !rematchButton) {
  throw new Error("mode controls not found");
}
// Grouped after the guard so every use site is non-null without assertions.
const controls = {
  online: onlineButton,
  hotseat: hotseatButton,
  rematch: rematchButton,
};

const renderer = new Renderer(canvas);
const hud = new Hud();

let mode: Mode = "online";
let latestState: GameState | null = null;
// Bumped on every mode switch, so a slow async start can never land after
// the user has already switched again.
let generation = 0;

// --- online session: the authoritative server over a WebSocket ---

let connection: Connection | null = null;
let online: OnlineMatch | null = null;
let detachOnlineInput: (() => void) | null = null;

function startOnline(): void {
  const conn = new Connection();
  const keyboard = new KeyboardInput();
  detachOnlineInput = keyboard.attach((intent) => {
    conn.sendInput(intent.up, intent.down);
    online?.setInput(intent);
  });
  conn.connect({
    onWelcome: (playerId) => {
      hud.setMode("online", playerId);
      void armPrediction(playerId);
    },
    onSnapshot: (state) => {
      latestState = state;
      online?.reconcile(state);
    },
  });
  connection = conn;
  hud.setMode("online", null);
}

/**
 * Turn on client-side prediction once the welcome tells us which paddle we
 * control. Prediction is an enhancement: until it is armed (or if the WASM
 * core fails to load) the client renders the authoritative snapshots as-is.
 */
async function armPrediction(playerId: number): Promise<void> {
  const mine = generation;
  try {
    const match = await OnlineMatch.create();
    if (mine !== generation) {
      // The user switched modes while the WASM core was loading.
      match.dispose();
      return;
    }
    match.setPlayer(playerId);
    online = match;
  } catch (error) {
    hud.setStatus(`Prediction unavailable: ${String(error)}`);
  }
}

function stopOnline(): void {
  detachOnlineInput?.();
  detachOnlineInput = null;
  online?.dispose();
  online = null;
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

// --- mode switching ---

async function setMode(next: Mode): Promise<void> {
  generation += 1;
  const mine = generation;
  stopOnline();
  stopHotseat();
  latestState = null;
  mode = next;
  hud.setStatus(null);
  updateModeButtons();
  if (next === "online") {
    startOnline();
  } else {
    await startHotseat(mine);
  }
}

function updateModeButtons(): void {
  controls.online.classList.toggle("active", mode === "online");
  controls.hotseat.classList.toggle("active", mode === "hotseat");
}

controls.online.addEventListener("click", () => void setMode("online"));
controls.hotseat.addEventListener("click", () => void setMode("hotseat"));
// A finished hotseat match restarts by creating a fresh WASM match.
controls.rematch.addEventListener("click", () => void setMode("hotseat"));

// --- frame loop ---

function animate(now: number): void {
  requestAnimationFrame(animate);
  if (mode === "hotseat" && hotseat !== null && hotseatKeyboard !== null) {
    hotseat.setInputs(hotseatKeyboard.left, hotseatKeyboard.right);
    latestState = hotseat.advance(now);
  }
  if (mode === "online" && online !== null) {
    // Render the prediction; it re-anchors to every authoritative snapshot.
    latestState = online.advance(now) ?? latestState;
  }
  if (latestState !== null) {
    renderer.render(latestState);
    hud.update(latestState, mode);
  }
  controls.rematch.hidden = !(mode === "hotseat" && latestState?.status === "Finished");
}

void setMode("online");
requestAnimationFrame(animate);

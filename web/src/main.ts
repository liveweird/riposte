import { KeyboardInput } from "./input/keyboard";
import { Connection } from "./net/connection";
import type { GameState } from "./protocol";
import { Renderer } from "./render/renderer";

const canvas = document.querySelector<HTMLCanvasElement>("#game");
if (!canvas) {
  throw new Error("canvas #game not found");
}

const renderer = new Renderer(canvas);
const connection = new Connection();
const keyboard = new KeyboardInput();

let latestState: GameState | null = null;

connection.connect({
  onWelcome: (playerId) => {
    console.info(`riposte: you are player ${playerId}`);
  },
  onSnapshot: (state) => {
    latestState = state;
  },
});

keyboard.attach((up, down) => {
  connection.sendInput(up, down);
});

function animate(): void {
  requestAnimationFrame(animate);
  if (latestState !== null) {
    renderer.render(latestState);
  }
}
animate();

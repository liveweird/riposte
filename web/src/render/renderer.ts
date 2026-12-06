import * as THREE from "three";
import type { GameState } from "../protocol";
import { Effects } from "./effects";
import { deriveEvents } from "./events";
import { GameScene } from "./scene";

const CANVAS_WIDTH = 960;
const CANVAS_HEIGHT = 540;
// Cap the juice step so a backgrounded tab cannot age it in one jump.
const MAX_DT = 0.1;

/**
 * The GL shell: owns the WebGL renderer, the 3D scene, and the juice state,
 * and drives one frame per call (ADR 0009). Everything with logic — the
 * scene, the event inference, the effects — lives in tested modules; this
 * class only wires them to the canvas.
 */
export class Renderer {
  #gl: THREE.WebGLRenderer;
  #scene: GameScene;
  #effects = new Effects();
  #previous: GameState | null = null;
  #lastMs: number | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.#gl = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.#gl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.#gl.setSize(CANVAS_WIDTH, CANVAS_HEIGHT);
    this.#gl.shadowMap.enabled = true;
    this.#gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.#scene = new GameScene(CANVAS_WIDTH / CANVAS_HEIGHT);
  }

  /** Draw one authoritative state, firing and ageing the juice around it. */
  render(state: GameState): void {
    const nowMs = performance.now();
    const dt = this.#lastMs === null ? 0 : Math.min((nowMs - this.#lastMs) / 1000, MAX_DT);
    this.#lastMs = nowMs;

    if (this.#previous !== null) {
      for (const event of deriveEvents(this.#previous, state)) {
        this.#effects.fire(event);
      }
    }
    this.#previous = state;
    this.#effects.trackBall(state.ball.pos.x, state.ball.pos.y);
    this.#effects.update(dt);

    this.#scene.sync(state, this.#effects);
    this.#gl.render(this.#scene.scene, this.#scene.camera);
  }
}

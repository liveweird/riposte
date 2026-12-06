import * as THREE from "three";
import type { GameState } from "../protocol";
import { Effects } from "./effects";
import { deriveEvents, type GameEvent } from "./events";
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
 *
 * The derived events are also handed to `onEvents` (ADR 0010), so audio and
 * any future listener ride the one inference instead of diffing snapshots
 * themselves.
 */
export class Renderer {
  #gl: THREE.WebGLRenderer;
  #scene: GameScene;
  #effects = new Effects();
  #previous: GameState | null = null;
  #lastMs: number | null = null;
  #onEvents: ((events: GameEvent[]) => void) | null;

  constructor(canvas: HTMLCanvasElement, onEvents: ((events: GameEvent[]) => void) | null = null) {
    this.#gl = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.#gl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.#gl.setSize(CANVAS_WIDTH, CANVAS_HEIGHT);
    this.#gl.shadowMap.enabled = true;
    this.#gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.#scene = new GameScene(CANVAS_WIDTH / CANVAS_HEIGHT);
    this.#onEvents = onEvents;
  }

  /** Draw one authoritative state, firing and ageing the juice around it. */
  render(state: GameState): void {
    const nowMs = performance.now();
    const dt = this.#lastMs === null ? 0 : Math.min((nowMs - this.#lastMs) / 1000, MAX_DT);
    this.#lastMs = nowMs;

    if (this.#previous !== null) {
      const events = deriveEvents(this.#previous, state);
      for (const event of events) {
        this.#effects.fire(event);
      }
      this.#onEvents?.(events);
    }
    this.#previous = state;
    // Every ball lays its own trail: with several on court (ADR 0013) the
    // court's motion is the whole court's motion.
    for (const ball of state.balls) {
      this.#effects.trackBall(ball.pos.x, ball.pos.y);
    }
    this.#effects.update(dt);

    this.#scene.sync(state, this.#effects);
    this.#gl.render(this.#scene.scene, this.#scene.camera);
  }
}

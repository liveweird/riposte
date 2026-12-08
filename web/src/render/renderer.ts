import * as THREE from "three";
import type { GameState } from "../protocol";
import { CameraHighlight } from "./camera-highlight";
import { Effects } from "./effects";
import { deriveEvents, type GameEvent } from "./events";
import { GameScene } from "./scene";

// The court is 32×18 — sixteen by nine — so the canvas keeps that aspect and
// takes the largest slice of the viewport it can: on a sixteen-by-nine screen
// it fills the whole thing, on any other shape it letterboxes rather than
// cropping the court or stretching the rally.
const COURT_ASPECT = 960 / 540;
// Cap the juice step so a backgrounded tab cannot age it in one jump.
const MAX_DT = 0.1;

/** The largest court-aspect rectangle that fits the viewport, in CSS pixels. */
function fittedSize(): { width: number; height: number } {
  const width = Math.min(window.innerWidth, window.innerHeight * COURT_ASPECT);
  return { width, height: width / COURT_ASPECT };
}

/**
 * The GL shell: owns the WebGL renderer, the 3D scene, and the juice state,
 * and drives one frame per call (ADR 0009). Everything with logic — the
 * scene, the event inference, the effects — lives in tested modules; this
 * class only wires them to the canvas.
 *
 * The derived events are also handed to `onEvents` (ADR 0010), so audio and
 * any future listener ride the one inference instead of diffing snapshots
 * themselves. A decided point also cues the camera: one highlight move plays
 * over the serve hold that follows, then the camera rests at its base.
 *
 * The surface sizes itself to the screen: {@link resize} takes the largest
 * court-aspect rectangle the viewport allows, so the game uses all the space
 * it can on any display.
 */
export class Renderer {
  #gl: THREE.WebGLRenderer;
  #scene: GameScene;
  #effects = new Effects();
  #highlight = new CameraHighlight();
  #previous: GameState | null = null;
  #lastMs: number | null = null;
  #onEvents: ((events: GameEvent[]) => void) | null;

  constructor(canvas: HTMLCanvasElement, onEvents: ((events: GameEvent[]) => void) | null = null) {
    this.#gl = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.#gl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const { width, height } = fittedSize();
    this.#gl.setSize(width, height);
    this.#gl.shadowMap.enabled = true;
    this.#gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.#scene = new GameScene(COURT_ASPECT);
    this.#onEvents = onEvents;
  }

  /** Re-fit the surface to the viewport: the court keeps its aspect and takes
   * the largest slice of the screen it can. */
  resize(): void {
    const { width, height } = fittedSize();
    this.#gl.setSize(width, height);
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
        if (event.kind === "score") {
          // A decided point is the camera's cue: play one highlight move over
          // the serve hold that follows.
          this.#highlight.fire(event);
        }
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
    this.#highlight.update(dt);

    this.#scene.sync(state, this.#effects, this.#highlight);
    this.#gl.render(this.#scene.scene, this.#scene.camera);
  }
}

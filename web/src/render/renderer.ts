import * as THREE from "three";
import {
  BALL_SIZE,
  COURT_HEIGHT,
  COURT_WIDTH,
  PADDLE_HEIGHT,
  PADDLE_INSET,
  PADDLE_WIDTH,
} from "../constants";
import type { GameState } from "../protocol";

const CANVAS_WIDTH = 960;
const CANVAS_HEIGHT = 540;

/** 2D renderer for the authoritative game state (orthographic camera). */
export class Renderer {
  #gl: THREE.WebGLRenderer;
  #scene: THREE.Scene;
  #camera: THREE.OrthographicCamera;
  #leftPaddle: THREE.Mesh;
  #rightPaddle: THREE.Mesh;
  #ball: THREE.Mesh;

  constructor(canvas: HTMLCanvasElement) {
    this.#gl = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.#gl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.#gl.setSize(CANVAS_WIDTH, CANVAS_HEIGHT);

    this.#scene = new THREE.Scene();
    this.#scene.background = new THREE.Color(0x0a0a0a);

    const halfWidth = COURT_WIDTH / 2;
    const halfHeight = COURT_HEIGHT / 2;
    this.#camera = new THREE.OrthographicCamera(
      -halfWidth,
      halfWidth,
      halfHeight,
      -halfHeight,
      0.1,
      100,
    );
    this.#camera.position.z = 10;

    const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const paddleGeometry = new THREE.PlaneGeometry(PADDLE_WIDTH, PADDLE_HEIGHT);
    this.#leftPaddle = new THREE.Mesh(paddleGeometry, material);
    this.#rightPaddle = new THREE.Mesh(paddleGeometry, material);
    this.#scene.add(this.#leftPaddle, this.#rightPaddle);

    const ballGeometry = new THREE.PlaneGeometry(BALL_SIZE, BALL_SIZE);
    this.#ball = new THREE.Mesh(ballGeometry, material);
    this.#scene.add(this.#ball);

    this.#scene.add(this.#centerLine());
  }

  /** Draw one authoritative state. */
  render(state: GameState): void {
    const offsetX = COURT_WIDTH / 2;
    const offsetY = COURT_HEIGHT / 2;
    this.#leftPaddle.position.set(PADDLE_INSET - offsetX, state.left_paddle.y - offsetY, 0);
    this.#rightPaddle.position.set(
      COURT_WIDTH - PADDLE_INSET - offsetX,
      state.right_paddle.y - offsetY,
      0,
    );
    this.#ball.position.set(state.ball.pos.x - offsetX, state.ball.pos.y - offsetY, 0);
    this.#gl.render(this.#scene, this.#camera);
  }

  #centerLine(): THREE.Mesh {
    const geometry = new THREE.PlaneGeometry(0.15, COURT_HEIGHT);
    const material = new THREE.MeshBasicMaterial({
      color: 0x333333,
      transparent: true,
      opacity: 0.6,
    });
    const line = new THREE.Mesh(geometry, material);
    line.position.z = -0.1;
    return line;
  }
}

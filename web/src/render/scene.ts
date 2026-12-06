import * as THREE from "three";
import {
  BALL_RADIUS,
  COURT_HEIGHT,
  COURT_WIDTH,
  PADDLE_HEIGHT,
  PADDLE_INSET,
  PADDLE_WIDTH,
} from "../constants";
import type { GameState } from "../protocol";
import { type CloudPoint, type Effects, PARTICLE_MAX, TRAIL_MAX } from "./effects";

// Scene geometry and camera tuning (rendering-only choices; the sim treats the
// court as two-dimensional and knows none of this).
export const WALL_THICKNESS = 0.6;
export const WALL_HEIGHT = 1.6;
const PADDLE_DEPTH = 1.2;
const BALL_HEIGHT = BALL_RADIUS;
const BACKDROP_DISTANCE = 7;
const CENTER_LINE_WIDTH = 0.15;
// A slight tilt from above the centre: perspective depth without giving up
// the 1:1 ball tracking Pong needs. The camera base and the fit envelope are
// pinned by the scene tests.
const CAMERA_FOV = 50;
const CAMERA_TILT = 6;
const CAMERA_HEIGHT = 26;
const CAMERA_NEAR = 0.1;
const CAMERA_FAR = 200;
// Juice rendering.
const SHAKE_AMPLITUDE = 0.9;
const TRAIL_SIZE = 0.5;
const TRAIL_COLOR = 0x7fa8ff;
const TRAIL_Z = BALL_HEIGHT;
const PARTICLE_SIZE = 0.35;
const PARTICLE_COLOR = 0xffffff;
const PARTICLE_Z = 0.5;

/**
 * The 3D court: geometry, materials, lights, and the slight-tilt perspective
 * camera (ADR 0009).
 *
 * The logical court maps 1:1 onto the scene's x-y plane, centred on the
 * origin; objects carry depth in +z, toward the camera. {@link sync} places
 * the moving objects from a snapshot and the juice from the effects state.
 * The class holds no WebGL state, so it builds headlessly — which is what
 * makes the scene and the camera fit unit-testable.
 */
export class GameScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly leftPaddle: THREE.Mesh;
  readonly rightPaddle: THREE.Mesh;
  readonly ball: THREE.Mesh;
  readonly trail: THREE.Points;
  readonly particles: THREE.Points;
  #ballLight: THREE.PointLight;
  #cameraBase: THREE.Vector3;

  constructor(aspect: number) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05050a);

    this.#ballLight = new THREE.PointLight(0x99bbff, 25, 14);
    this.scene.add(this.#ballLight);

    const ambient = new THREE.AmbientLight(0x404060, 0.8);
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(12, 16, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 20;
    sun.shadow.camera.bottom = -20;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 80;
    sun.shadow.bias = -0.0004;
    this.scene.add(ambient, sun);

    this.scene.add(this.#courtFloor(), this.#backdrop(), this.#walls(), this.#centerLine());

    const paddleGeometry = new THREE.BoxGeometry(PADDLE_WIDTH, PADDLE_HEIGHT, PADDLE_DEPTH);
    const paddleMaterial = new THREE.MeshStandardMaterial({
      color: 0xf5f5f5,
      roughness: 0.35,
      metalness: 0.1,
    });
    this.leftPaddle = new THREE.Mesh(paddleGeometry, paddleMaterial);
    this.rightPaddle = new THREE.Mesh(paddleGeometry, paddleMaterial);
    this.leftPaddle.castShadow = true;
    this.rightPaddle.castShadow = true;
    this.scene.add(this.leftPaddle, this.rightPaddle);

    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS, 24, 16),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x6688cc,
        emissiveIntensity: 0.5,
        roughness: 0.25,
      }),
    );
    this.ball.castShadow = true;
    this.scene.add(this.ball);

    this.trail = this.#cloud(TRAIL_MAX, TRAIL_SIZE, TRAIL_COLOR);
    this.particles = this.#cloud(PARTICLE_MAX, PARTICLE_SIZE, PARTICLE_COLOR);
    this.scene.add(this.trail, this.particles);

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, aspect, CAMERA_NEAR, CAMERA_FAR);
    this.#cameraBase = new THREE.Vector3(0, -CAMERA_TILT, CAMERA_HEIGHT);
    this.camera.position.copy(this.#cameraBase);
    this.camera.lookAt(0, 0, 0);
  }

  /** Place the moving objects from a snapshot and the juice from the effects. */
  sync(state: GameState, effects: Effects): void {
    const offsetX = COURT_WIDTH / 2;
    const offsetY = COURT_HEIGHT / 2;
    this.leftPaddle.position.set(
      PADDLE_INSET - offsetX,
      state.left_paddle.y - offsetY,
      PADDLE_DEPTH / 2,
    );
    this.rightPaddle.position.set(
      COURT_WIDTH - PADDLE_INSET - offsetX,
      state.right_paddle.y - offsetY,
      PADDLE_DEPTH / 2,
    );
    const ballX = state.ball.pos.x - offsetX;
    const ballY = state.ball.pos.y - offsetY;
    this.ball.position.set(ballX, ballY, BALL_HEIGHT);
    this.#ballLight.position.set(ballX, ballY, BALL_HEIGHT + 1.2);

    this.#fillCloud(this.trail, TRAIL_Z, effects.trail);
    this.#fillCloud(this.particles, PARTICLE_Z, effects.particles);

    // Screen shake translates the camera around its base; the orientation set
    // in the constructor stays put, so the view slides rather than swivels.
    const shake = effects.shake;
    if (shake > 0) {
      this.camera.position.set(
        this.#cameraBase.x + (Math.random() * 2 - 1) * shake * SHAKE_AMPLITUDE,
        this.#cameraBase.y + (Math.random() * 2 - 1) * shake * SHAKE_AMPLITUDE,
        this.#cameraBase.z,
      );
    } else {
      this.camera.position.copy(this.#cameraBase);
    }
  }

  #cloud(count: number, size: number, color: number): THREE.Points {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const material = new THREE.PointsMaterial({
      size,
      color,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    return new THREE.Points(geometry, material);
  }

  #fillCloud(cloud: THREE.Points, z: number, points: readonly CloudPoint[]): void {
    const positions = cloud.geometry.getAttribute("position") as THREE.BufferAttribute;
    const colors = cloud.geometry.getAttribute("color") as THREE.BufferAttribute;
    const count = Math.min(points.length, positions.count);
    for (let i = 0; i < count; i += 1) {
      const point = points[i];
      positions.setXYZ(i, point.x - COURT_WIDTH / 2, point.y - COURT_HEIGHT / 2, z);
      // Additive blending: fading the colour to black fades the point out.
      const fade = Math.max(0, 1 - point.age / point.life);
      colors.setXYZ(i, fade, fade, fade);
    }
    positions.needsUpdate = true;
    colors.needsUpdate = true;
    cloud.geometry.setDrawRange(0, count);
  }

  #courtFloor(): THREE.Mesh {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(COURT_WIDTH, COURT_HEIGHT),
      new THREE.MeshStandardMaterial({ color: 0x0c0c14, roughness: 0.95 }),
    );
    floor.position.z = -0.05;
    floor.receiveShadow = true;
    return floor;
  }

  #backdrop(): THREE.Mesh {
    const backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(COURT_WIDTH * 2.2, COURT_HEIGHT * 2.6),
      new THREE.MeshStandardMaterial({ color: 0x07070d, roughness: 1 }),
    );
    backdrop.position.z = -BACKDROP_DISTANCE;
    backdrop.receiveShadow = true;
    return backdrop;
  }

  #walls(): THREE.Group {
    const group = new THREE.Group();
    const geometry = new THREE.BoxGeometry(
      COURT_WIDTH + 2 * WALL_THICKNESS,
      WALL_THICKNESS,
      WALL_HEIGHT,
    );
    const material = new THREE.MeshStandardMaterial({
      color: 0x14141e,
      roughness: 0.7,
      metalness: 0.1,
    });
    for (const sign of [-1, 1]) {
      const wall = new THREE.Mesh(geometry, material);
      wall.position.set(0, sign * (COURT_HEIGHT / 2 + WALL_THICKNESS / 2), WALL_HEIGHT / 2);
      wall.castShadow = true;
      group.add(wall);
    }
    return group;
  }

  #centerLine(): THREE.Mesh {
    const line = new THREE.Mesh(
      new THREE.BoxGeometry(CENTER_LINE_WIDTH, COURT_HEIGHT, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x101018, emissive: 0x1c1c2c }),
    );
    line.position.z = 0.03;
    return line;
  }
}

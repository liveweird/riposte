import * as THREE from "three";
import {
  BALL_RADIUS,
  COURT_HEIGHT,
  COURT_WIDTH,
  PADDLE_HEIGHT,
  PADDLE_INSET,
  PADDLE_WIDTH,
  POWERUP_RADIUS,
  WALL_BEHIND,
} from "../constants";
import type { GameState, PowerUpKind } from "../protocol";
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
// Power-up rendering (ADR 0013): one colour per kind, so the court reads at a
// glance — warm hues help, cold and sickly hues are the traps.
const POWERUP_COLORS: Record<PowerUpKind, number> = {
  ball_faster: 0xff9944,
  paddle_longer: 0x44dd77,
  paddle_shorter: 0xdd4455,
  paddle_faster: 0x44ccff,
  paddle_slower: 0x9955dd,
  extra_ball: 0xffcc44,
  wall: 0xccd5e0,
  toxic_ball: 0x77ff33,
};
const POWERUP_EMISSIVE_INTENSITY = 0.7;
// The toxic ball's cursed look: sickly green, unmistakable at a glance.
const TOXIC_COLOR = 0x77ff33;
const TOXIC_EMISSIVE = 0x33aa11;
// The toxic ball pulses while it lives: a scale swing driven by the match
// tick, so the curse reads as "alive and dangerous" without a clock.
const TOXIC_PULSE_AMPLITUDE = 0.12;
const TOXIC_PULSE_RATE = 0.45;
// Effect orbs (ADR 0013): one glowing orb per active effect, circling the
// paddle it belongs to — the effect made visible, including the speed ones
// a paddle's own body cannot show. The orbit hugs the paddle's live height
// and turns with the match tick.
const ORB_RADIUS = 0.22;
const ORB_ORBIT_GAP = 0.55;
const ORB_RATE = 0.08;
const ORB_Z = PADDLE_DEPTH + 0.3;
// The power-up wall: a translucent barrier behind the paddle's plane.
const POWERUP_WALL_THICKNESS = 0.3;
const POWERUP_WALL_COLOR = 0x8fb7dd;

/**
 * The 3D court: geometry, materials, lights, and the slight-tilt perspective
 * camera (ADR 0009).
 *
 * The logical court maps 1:1 onto the scene's x-y plane, centred on the
 * origin; objects carry depth in +z, toward the camera. {@link sync} places
 * the moving objects from a snapshot and the juice from the effects state.
 * The class holds no WebGL state, so it builds headlessly — which is what
 * makes the scene and the camera fit unit-testable.
 *
 * Milestone 6 made the state multi-entity (ADR 0013): the ball is a pool of
 * meshes (one per ball, toxic ones tinted), power-ups are a pool of glowing
 * gems coloured by kind, and each paddle can raise a wall behind its plane.
 * Pools grow on demand and hide their surplus, so the court stays sane under
 * any number of balls.
 */
export class GameScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly leftPaddle: THREE.Mesh;
  readonly rightPaddle: THREE.Mesh;
  readonly balls: THREE.Mesh[] = [];
  readonly powerUps: THREE.Mesh[] = [];
  readonly effectOrbs: THREE.Mesh[] = [];
  readonly leftWall: THREE.Mesh;
  readonly rightWall: THREE.Mesh;
  readonly trail: THREE.Points;
  readonly particles: THREE.Points;
  #ballLight: THREE.PointLight;
  #ballGeometry: THREE.SphereGeometry;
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

    // One ball mesh per ball on court; each owns its material so the toxic
    // tint never leaks between balls.
    this.#ballGeometry = new THREE.SphereGeometry(BALL_RADIUS, 24, 16);
    // The power-up walls stand behind each paddle's plane, rising exactly
    // while that paddle carries the wall effect (ADR 0013).
    this.leftWall = this.#powerUpWall();
    this.leftWall.position.x = PADDLE_INSET - WALL_BEHIND - COURT_WIDTH / 2;
    this.rightWall = this.#powerUpWall();
    this.rightWall.position.x = COURT_WIDTH - PADDLE_INSET + WALL_BEHIND - COURT_WIDTH / 2;
    this.scene.add(this.leftWall, this.rightWall);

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
    // The paddle's live height scales the mesh: the renderer draws exactly
    // what the sim computes, never a tick stale (ADR 0013).
    this.leftPaddle.position.set(
      PADDLE_INSET - offsetX,
      state.left_paddle.y - offsetY,
      PADDLE_DEPTH / 2,
    );
    this.leftPaddle.scale.y = state.left_paddle.height / PADDLE_HEIGHT;
    this.rightPaddle.position.set(
      COURT_WIDTH - PADDLE_INSET - offsetX,
      state.right_paddle.y - offsetY,
      PADDLE_DEPTH / 2,
    );
    this.rightPaddle.scale.y = state.right_paddle.height / PADDLE_HEIGHT;

    this.#syncBalls(state, offsetX, offsetY);
    this.#syncPowerUps(state, offsetX, offsetY);
    this.#syncEffectOrbs(state);
    this.#syncWalls(state);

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

  /** Place one mesh per ball; toxic balls wear their cursed tint. The pool
   * grows on demand and hides its surplus, so any ball count stays sane. */
  #syncBalls(state: GameState, offsetX: number, offsetY: number): void {
    while (this.balls.length < state.balls.length) {
      const mesh = new THREE.Mesh(
        this.#ballGeometry,
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0x6688cc,
          emissiveIntensity: 0.5,
          roughness: 0.25,
        }),
      );
      mesh.castShadow = true;
      this.balls.push(mesh);
      this.scene.add(mesh);
    }
    state.balls.forEach((ball, i) => {
      const mesh = this.balls[i];
      mesh.visible = true;
      mesh.position.set(ball.pos.x - offsetX, ball.pos.y - offsetY, BALL_HEIGHT);
      const material = mesh.material as THREE.MeshStandardMaterial;
      const toxic = ball.toxic_ticks > 0;
      material.color.setHex(toxic ? TOXIC_COLOR : 0xffffff);
      material.emissive.setHex(toxic ? TOXIC_EMISSIVE : 0x6688cc);
      // The curse pulses; an ordinary ball stands still in its look.
      mesh.scale.setScalar(
        toxic ? 1 + TOXIC_PULSE_AMPLITUDE * Math.sin(state.tick * TOXIC_PULSE_RATE) : 1,
      );
    });
    for (let i = state.balls.length; i < this.balls.length; i += 1) {
      this.balls[i].visible = false;
    }
    // The ball light follows the first ball — with several on court, one light
    // is enough to read the rally (the court's own glow carries the rest).
    const first = state.balls[0];
    if (first !== undefined) {
      this.#ballLight.position.set(first.pos.x - offsetX, first.pos.y - offsetY, BALL_HEIGHT + 1.2);
    }
  }

  /** Place one glowing gem per power-up, coloured by kind (ADR 0013). */
  #syncPowerUps(state: GameState, offsetX: number, offsetY: number): void {
    while (this.powerUps.length < state.power_ups.length) {
      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(POWERUP_RADIUS),
        new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.2 }),
      );
      this.powerUps.push(mesh);
      this.scene.add(mesh);
    }
    state.power_ups.forEach((powerUp, i) => {
      const mesh = this.powerUps[i];
      mesh.visible = true;
      mesh.position.set(powerUp.pos.x - offsetX, powerUp.pos.y - offsetY, POWERUP_RADIUS);
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.color.setHex(POWERUP_COLORS[powerUp.kind]);
      material.emissive.setHex(POWERUP_COLORS[powerUp.kind]);
      material.emissiveIntensity = POWERUP_EMISSIVE_INTENSITY;
    });
    for (let i = state.power_ups.length; i < this.powerUps.length; i += 1) {
      this.powerUps[i].visible = false;
    }
  }

  /** Raise or lower each paddle's wall: visible exactly while its paddle
   * carries the wall effect. */
  #syncWalls(state: GameState): void {
    this.leftWall.visible = state.left_paddle.effects.some((effect) => effect.kind === "wall");
    this.rightWall.visible = state.right_paddle.effects.some((effect) => effect.kind === "wall");
  }

  /** Circle one glowing orb per active effect around the paddle it belongs
   * to — the effect made visible, coloured by kind like the gem it came
   * from. The orbit hugs the paddle's live height and turns with the match
   * tick; the pool grows on demand and hides its surplus. */
  #syncEffectOrbs(state: GameState): void {
    let used = 0;
    for (const [paddle, paddleState] of [
      [this.leftPaddle, state.left_paddle],
      [this.rightPaddle, state.right_paddle],
    ] as const) {
      const count = paddleState.effects.length;
      const orbit = paddleState.height / 2 + ORB_ORBIT_GAP;
      paddleState.effects.forEach((effect, i) => {
        while (this.effectOrbs.length <= used) {
          const orb = new THREE.Mesh(
            new THREE.SphereGeometry(ORB_RADIUS, 12, 8),
            new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.1 }),
          );
          this.effectOrbs.push(orb);
          this.scene.add(orb);
        }
        const orb = this.effectOrbs[used];
        orb.visible = true;
        const angle = state.tick * ORB_RATE + (i * 2 * Math.PI) / Math.max(count, 1);
        orb.position.set(
          paddle.position.x + Math.cos(angle) * orbit,
          paddle.position.y + Math.sin(angle) * orbit,
          ORB_Z,
        );
        const material = orb.material as THREE.MeshStandardMaterial;
        material.color.setHex(POWERUP_COLORS[effect.kind]);
        material.emissive.setHex(POWERUP_COLORS[effect.kind]);
        material.emissiveIntensity = POWERUP_EMISSIVE_INTENSITY;
        used += 1;
      });
    }
    for (let i = used; i < this.effectOrbs.length; i += 1) {
      this.effectOrbs[i].visible = false;
    }
  }

  #powerUpWall(): THREE.Mesh {
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(POWERUP_WALL_THICKNESS, COURT_HEIGHT, PADDLE_DEPTH),
      new THREE.MeshStandardMaterial({
        color: POWERUP_WALL_COLOR,
        emissive: 0x223344,
        transparent: true,
        opacity: 0.85,
      }),
    );
    wall.visible = false;
    wall.position.z = PADDLE_DEPTH / 2;
    return wall;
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

import * as THREE from "three";
import {
  BALL_RADIUS,
  BALL_SPEED,
  COURT_HEIGHT,
  COURT_WIDTH,
  MAGNET_RANGE,
  MAX_BALL_SPEED,
  PADDLE_HEIGHT,
  PADDLE_INSET,
  PADDLE_WIDTH,
  POWERUP_RADIUS,
  WALL_BEHIND,
} from "../constants";
import type { ActiveEffect, BuffKind, GameState, Paddle, PowerUpKind } from "../protocol";
import { type CloudPoint, type Effects, PARTICLE_MAX, TRAIL_MAX } from "./effects";
import type { PlaybackFrame, Replay } from "./replay";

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
// The replay's ghost ball (ADR 0027): a cool, translucent echo of the ball
// that left, distinct from the live ball so the playback reads as a replay.
const REPLAY_GHOST_COLOR = 0x9fc4ff;
const REPLAY_GHOST_EMISSIVE = 0x3a6fd8;
const REPLAY_GHOST_OPACITY = 0.45;
// The replay's ghost court (ADR 0031): translucent echoes of every moving
// object — the paddles, the bricks, the power-ups, the projectiles, the
// magnets — drawn in place of the live court while a replay plays, and faded
// out over the same stretch the camera glides home, so the court never snaps.
const GHOST_PADDLE_OPACITY = 0.4;
const GHOST_WALL_OPACITY = 0.3;
const GHOST_BRICK_OPACITY = 0.4;
// A ghosting brick echoes as an even fainter hint: it was not yet solid.
const GHOST_BRICK_GHOSTING_OPACITY = 0.18;
const GHOST_POWERUP_OPACITY = 0.45;
const GHOST_ICICLE_OPACITY = 0.4;
const GHOST_FIREBALL_OPACITY = 0.45;
const GHOST_BUFF_OPACITY = 0.45;
const GHOST_MAGNET_FIELD_OPACITY = 0.18;
const GHOST_MAGNET_ORB_OPACITY = 0.5;
// The shockwave rings (ADR 0031): unit rings the scene scales to each
// moment's area — the point's burst, the brick giving way, the ice landing.
const RING_INNER = 0.82;
const RING_Z = 0.02;
const RING_OPACITY = 0.85;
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
  // The magnet pair (ADR 0017): a cool field pulls, a hot one pushes, so the
  // two read apart at a glance — and the paddle's field wears the same hue.
  magnet_attract: 0x4488ff,
  magnet_repel: 0xee44ff,
  // The reversed-controls debuff (ADR 0028): a jarring rose, the loudest of
  // the traps, so the drop that inverts your controls reads at a glance.
  controls_reversed: 0xff4499,
};
const POWERUP_EMISSIVE_INTENSITY = 0.7;
// The paddle's resting look (ADR 0013): the paddle wears its effects — a
// slowed paddle freezes semi-transparent and icy, a sped-up one charges hot
// orange and pulses, and everything else tints it with the gem hue it came
// from. Size reads through the paddle's scale; the wall through its barrier.
const PADDLE_COLOR = 0xf5f5f5;
const FROST_COLOR = 0xa8d8f0;
const FROST_MIX = 0.7;
const FROST_OPACITY = 0.55;
const CHARGE_COLOR = 0xff7733;
const CHARGE_PULSE_RATE = 0.22;
const CHARGE_MIN = 0.5;
const CHARGE_SPAN = 0.5;
const GLOW_INTENSITY = 0.45;
// The reversed-controls debuff (ADR 0028): the paddle pulses with its gem hue
// — the debuff is the loudest trouble a paddle can be in, because missing it
// is fatal.
const REVERSED_PULSE_RATE = 0.3;
const REVERSED_MIN = 0.4;
const REVERSED_SPAN = 0.5;
// The toxic ball's cursed look: sickly green, unmistakable at a glance — and
// it drips poison: a few drops fall from it as it travels, fading as they go.
const TOXIC_COLOR = 0x77ff33;
const TOXIC_EMISSIVE = 0x33aa11;
const TOXIC_PULSE_AMPLITUDE = 0.12;
const TOXIC_PULSE_RATE = 0.45;
const DRIP_RADIUS = 0.1;
const DRIPS_PER_BALL = 5;
const DRIP_SPAN = 2.4;
const DRIP_RATE = 0.05;
// The ball runs hot with speed: at serve speed it glows a cool blue, and as
// the rally accelerates toward the ceiling its glow heats toward red-hot.
const HEAT_COLD = 0x6688cc;
const HEAT_HOT = 0xff5522;
const HEAT_BASE_INTENSITY = 0.5;
const HEAT_SPAN_INTENSITY = 0.6;
// The power-up wall: a translucent barrier behind the paddle's plane.
const POWERUP_WALL_THICKNESS = 0.3;
const POWERUP_WALL_COLOR = 0x8fb7dd;
// The magnet (ADR 0017, ADR 0025): a floating object at the court's centre,
// deployed when a paddle catches a magnet power-up. The object is a glowing
// orb; its field is a translucent disc around it, scaled to the config's reach
// and pulsing gently so the field reads as alive — the force itself is
// invisible, so the reach is what the player sees (ADR 0029).
const MAGNET_ORB_RADIUS = 0.35;
const MAGNET_OPACITY_MIN = 0.1;
const MAGNET_OPACITY_SPAN = 0.12;
const MAGNET_PULSE_RATE = 0.18;
// The bricks (ADR 0018, ADR 0026): warm clay blocks that wave in at random
// central positions, which the ball bounces off and destroys. A brick waves in
// ghosting — drawn translucent, the ball passes through it — and solidifies
// after its window, when it turns opaque. Each block is drawn at the size the
// snapshot carries, so the field the player sees is exactly the field the
// simulation ticks.
const BRICK_COLOR = 0xc0765a;
const BRICK_DEPTH = 1.0;
// A ghosting brick is drawn at this opacity: visible as a warning of where it
// will stand, but plainly not yet solid.
const BRICK_GHOST_OPACITY = 0.3;
// The icicle and the buff pickups (ADR 0020, ADR 0023): the icicle is an icy
// shard fired from the paddle's plane that ices the far paddle on arrival; the
// buff pickups are gems waiting to be caught and banked. The shelf has grown
// past ice, so each gem now wears its buff's own hue — cold for the freeze,
// warm for the fire and the bursts — and still reads distinct from the
// power-up gems, so the court tells the two apart at a glance.
const ICICLE_RADIUS = 0.22;
const ICICLE_LENGTH = 1.1;
const ICICLE_COLOR = 0xcfeaff;
const ICICLE_EMISSIVE = 0x66aaff;
const ICICLE_EMISSIVE_INTENSITY = 0.8;
// The fireball (ADR 0023): a sphere of fire flown at the far paddle, hot where
// the icicle is cold — a bright core with an ember glow, unmistakable in flight.
const FIREBALL_RADIUS = 0.3;
const FIREBALL_COLOR = 0xff5522;
const FIREBALL_EMISSIVE = 0xff2200;
const FIREBALL_EMISSIVE_INTENSITY = 0.9;
const BUFF_RADIUS = 0.5;
const BUFF_PULSE_RATE = 0.3;
const BUFF_PULSE_SPAN = 0.1;
const BUFF_COLORS: Record<BuffKind, number> = {
  freeze: FROST_COLOR,
  rapid: 0xffcc33,
  shield: 0x55bbee,
  nitro: 0xff8811,
  fireball: 0xff3322,
};

/** The look a paddle wears while its effects run: pure data, so the tests
 * pin it without a scene. */
export interface PaddleLook {
  /** Body colour. */
  color: number;
  /** Emissive tint. */
  emissive: number;
  /** Emissive strength: `0` is a plain paddle. */
  emissiveIntensity: number;
  /** Body opacity: below `1` reads as frozen. */
  opacity: number;
}

/** Mix two hex colours, weighted toward `b` by `t` in `[0, 1]`. */
function mixColor(a: number, b: number, t: number): number {
  const channel = (shift: number) =>
    Math.round(((a >> shift) & 0xff) * (1 - t) + ((b >> shift) & 0xff) * t);
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

/** The average gem hue of the running effects: one tint that reads as
 * "something is running" without inventing a colour per combination. */
function gemTint(effects: readonly ActiveEffect[]): number {
  if (effects.length === 0) {
    return 0x000000;
  }
  let red = 0;
  let green = 0;
  let blue = 0;
  for (const effect of effects) {
    const hue = POWERUP_COLORS[effect.kind];
    red += (hue >> 16) & 0xff;
    green += (hue >> 8) & 0xff;
    blue += hue & 0xff;
  }
  const count = effects.length;
  return (
    ((Math.round(red / count) << 16) |
      (Math.round(green / count) << 8) |
      Math.round(blue / count)) >>>
    0
  );
}

/**
 * What a paddle looks like while its effects run: frosted when slowed or iced
 * by an icicle, charged when sped up, tinted with the gem hues of everything
 * else. Pure — effects, tick, and frozen ticks in, look out — so the tests pin
 * it without a scene.
 */
export function paddleLook(
  effects: readonly ActiveEffect[],
  tick: number,
  frozenTicks = 0,
): PaddleLook {
  const slowed = effects.some((effect) => effect.kind === "paddle_slower");
  const charged = effects.some((effect) => effect.kind === "paddle_faster");
  // An icicle's freeze locks the paddle in ice: it wears the same frost a
  // slowed paddle wears, for a full stop rather than a slow one.
  const frozen = frozenTicks > 0;
  let color = PADDLE_COLOR;
  let opacity = 1;
  let emissive = gemTint(effects);
  let emissiveIntensity = effects.length === 0 ? 0 : GLOW_INTENSITY;
  if (slowed || frozen) {
    color = mixColor(PADDLE_COLOR, FROST_COLOR, FROST_MIX);
    opacity = FROST_OPACITY;
  }
  if (charged) {
    // The charge is the dominant signal: it owns the glow, pulsing with the
    // match tick so a charged paddle never sits still in its look.
    emissive = CHARGE_COLOR;
    const pulse = 0.5 + 0.5 * Math.sin(tick * CHARGE_PULSE_RATE);
    emissiveIntensity = CHARGE_MIN + CHARGE_SPAN * pulse;
  }
  const reversed = effects.some((effect) => effect.kind === "controls_reversed");
  if (reversed) {
    // The debuff is the loudest signal of all: reversed controls are fatal to
    // miss, so it owns the glow — pulsing with its gem hue, over the charge,
    // until the effect runs out.
    emissive = POWERUP_COLORS.controls_reversed;
    const pulse = 0.5 + 0.5 * Math.sin(tick * REVERSED_PULSE_RATE);
    emissiveIntensity = REVERSED_MIN + REVERSED_SPAN * pulse;
  }
  return { color, emissive, emissiveIntensity, opacity };
}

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
 * meshes (toxic ones tinted and dripping, every ball running hot with its
 * speed), power-ups are a pool of glowing gems coloured by kind, each paddle
 * wears its effects as its own look, and each paddle can raise a wall behind
 * its plane. Pools grow on demand and hide their surplus, so the court stays
 * sane under any number of balls.
 */
export class GameScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly leftPaddle: THREE.Mesh;
  readonly rightPaddle: THREE.Mesh;
  readonly balls: THREE.Mesh[] = [];
  readonly powerUps: THREE.Mesh[] = [];
  readonly bricks: THREE.Mesh[] = [];
  readonly drips: THREE.Mesh[] = [];
  readonly icicles: THREE.Mesh[] = [];
  readonly fireballs: THREE.Mesh[] = [];
  readonly buffPickups: THREE.Mesh[] = [];
  readonly leftWall: THREE.Mesh;
  readonly rightWall: THREE.Mesh;
  readonly magnetFields: THREE.Mesh[] = [];
  readonly magnetOrbs: THREE.Mesh[] = [];
  readonly trail: THREE.Points;
  readonly particles: THREE.Points;
  #ballLight: THREE.PointLight;
  #ballGeometry: THREE.SphereGeometry;
  readonly ghostBall: THREE.Mesh;
  // The replay's ghost court (ADR 0031): one pool per echoed object, grown on
  // demand and hidden when no replay plays, like every other pool here.
  readonly ghostPaddles: THREE.Mesh[] = [];
  readonly ghostWalls: THREE.Mesh[] = [];
  readonly ghostBalls: THREE.Mesh[] = [];
  readonly ghostBricks: THREE.Mesh[] = [];
  readonly ghostPowerUps: THREE.Mesh[] = [];
  readonly ghostIcicles: THREE.Mesh[] = [];
  readonly ghostFireballs: THREE.Mesh[] = [];
  readonly ghostBuffPickups: THREE.Mesh[] = [];
  readonly ghostMagnetFields: THREE.Mesh[] = [];
  readonly ghostMagnetOrbs: THREE.Mesh[] = [];
  // The shockwave rings (ADR 0031): one pool, scaled to each moment's area.
  readonly rings: THREE.Mesh[] = [];
  #ringGeometry: THREE.RingGeometry;
  #brickGeometry: THREE.BoxGeometry;
  #icicleGeometry: THREE.ConeGeometry;
  #fireballGeometry: THREE.SphereGeometry;
  #magnetOrbGeometry: THREE.SphereGeometry;
  #magnetFieldGeometry: THREE.CircleGeometry;
  #cameraBase: THREE.Vector3;
  #cameraBaseQuat: THREE.Quaternion;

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
    // Each paddle owns its material: the look it wears is its own, and the
    // frost's transparency never leaks between the two.
    this.leftPaddle = new THREE.Mesh(paddleGeometry, this.#paddleMaterial());
    this.rightPaddle = new THREE.Mesh(paddleGeometry, this.#paddleMaterial());
    this.leftPaddle.castShadow = true;
    this.rightPaddle.castShadow = true;
    this.scene.add(this.leftPaddle, this.rightPaddle);

    // One ball mesh per ball on court; each owns its material so the toxic
    // tint never leaks between balls.
    this.#ballGeometry = new THREE.SphereGeometry(BALL_RADIUS, 24, 16);
    // The replay's ghost ball (ADR 0027): one translucent sphere that traces
    // the recorded path of the ball that left, so the moment plays back as an
    // echo of the rally. It casts no shadow and wears its own translucent look,
    // distinct from the live ball.
    this.ghostBall = new THREE.Mesh(
      this.#ballGeometry,
      new THREE.MeshStandardMaterial({
        color: REPLAY_GHOST_COLOR,
        emissive: REPLAY_GHOST_EMISSIVE,
        emissiveIntensity: 0.5,
        roughness: 0.25,
        transparent: true,
        opacity: REPLAY_GHOST_OPACITY,
      }),
    );
    this.ghostBall.visible = false;
    this.ghostBall.castShadow = false;
    this.scene.add(this.ghostBall);
    // A unit block each brick is scaled to: the snapshot carries the size, so
    // one geometry serves every brick (ADR 0018).
    this.#brickGeometry = new THREE.BoxGeometry(1, 1, 1);
    // One icy shard geometry serves every icicle; each mesh is rotated to point
    // where it flies (ADR 0020).
    this.#icicleGeometry = new THREE.ConeGeometry(ICICLE_RADIUS, ICICLE_LENGTH, 8);
    // One sphere of fire serves every fireball (ADR 0023); a sphere reads the
    // same from any angle, so no rotation is needed.
    this.#fireballGeometry = new THREE.SphereGeometry(FIREBALL_RADIUS, 16, 12);
    // One sphere serves every floating magnet's object (ADR 0025); the fields
    // and orbs grow on demand in sync, so nothing is fixed here.
    this.#magnetOrbGeometry = new THREE.SphereGeometry(MAGNET_ORB_RADIUS, 16, 12);
    // One disc geometry serves every floating magnet's field, as one sphere
    // serves every orb (ADR 0025).
    this.#magnetFieldGeometry = new THREE.CircleGeometry(MAGNET_RANGE, 48);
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

    // The replay's ghost court (ADR 0031): the two paddle echoes and the two
    // wall echoes stand ready; the rest of the pools grow on demand in sync.
    this.ghostPaddles.push(this.#ghostPaddle(), this.#ghostPaddle());
    this.ghostWalls.push(this.#ghostWall(), this.#ghostWall());
    this.ghostWalls[0].position.x = PADDLE_INSET - WALL_BEHIND - COURT_WIDTH / 2;
    this.ghostWalls[1].position.x = COURT_WIDTH - PADDLE_INSET + WALL_BEHIND - COURT_WIDTH / 2;
    // One unit ring serves every shockwave; the scene scales it to the
    // moment's area.
    this.#ringGeometry = new THREE.RingGeometry(RING_INNER, 1, 48);

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, aspect, CAMERA_NEAR, CAMERA_FAR);
    this.#cameraBase = new THREE.Vector3(0, -CAMERA_TILT, CAMERA_HEIGHT);
    this.camera.position.copy(this.#cameraBase);
    this.camera.lookAt(0, 0, 0);
    // The resting orientation, captured once: the shake slides the position and
    // keeps it, so the view slides rather than swivels while it plays.
    this.#cameraBaseQuat = this.camera.quaternion.clone();
  }

  /** Place the moving objects from a snapshot and the juice from the effects.
   * While a point replay is playing, the live court yields to its echoes
   * (ADR 0031): the playback draws in their place, and the camera is dressed
   * with the replay that is playing. */
  sync(state: GameState, effects: Effects, replay: Replay | null = null): void {
    // The playback takes the court over while it plays; with no replay
    // playing, the live court stands and the ghosts hide.
    const playback = replay?.active ? replay.playback() : null;
    if (playback !== null && replay !== null) {
      this.#hideLive();
      this.#syncReplay(state, playback, replay);
      this.trail.visible = false;
    } else {
      this.#syncLive(state, effects);
      this.#hideGhosts();
    }

    this.#fillCloud(this.particles, PARTICLE_Z, effects.particles);
    this.#syncRings(effects);

    // The camera: its resting base, plus any point replay that is playing,
    // plus the screen shake. The replay swivels the view (its look-at) and
    // zooms (its FOV); the shake only slides the position, so the view slides
    // rather than swivels while it plays. Both retire to the base, so the 1:1
    // ball tracking the rally needs is never given up.
    const pose = replay?.pose() ?? null;
    const shake = effects.shake;
    const shakeX = shake > 0 ? (Math.random() * 2 - 1) * shake * SHAKE_AMPLITUDE : 0;
    const shakeY = shake > 0 ? (Math.random() * 2 - 1) * shake * SHAKE_AMPLITUDE : 0;
    this.camera.position.set(
      this.#cameraBase.x + (pose?.dx ?? 0) + shakeX,
      this.#cameraBase.y + (pose?.dy ?? 0) + shakeY,
      this.#cameraBase.z + (pose?.dz ?? 0),
    );
    if (pose !== null) {
      this.camera.fov = CAMERA_FOV + pose.dFov;
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(pose.lx, pose.ly, pose.lz);
    } else {
      // Rest the FOV and the orientation back where the constructor left them,
      // in case a replay moved them.
      if (this.camera.fov !== CAMERA_FOV) {
        this.camera.fov = CAMERA_FOV;
        this.camera.updateProjectionMatrix();
      }
      this.camera.quaternion.copy(this.#cameraBaseQuat);
    }
  }

  /** Place every live object from a snapshot, and lay the ball trail. */
  #syncLive(state: GameState, effects: Effects): void {
    const offsetX = COURT_WIDTH / 2;
    const offsetY = COURT_HEIGHT / 2;
    // The court stands again: a replay that played may have hidden it.
    this.leftPaddle.visible = true;
    this.rightPaddle.visible = true;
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
    this.#applyPaddleLook(this.leftPaddle, state.left_paddle, state.tick);
    this.#applyPaddleLook(this.rightPaddle, state.right_paddle, state.tick);

    this.#syncBalls(state, offsetX, offsetY);
    this.#syncPowerUps(state, offsetX, offsetY);
    this.#syncBricks(state, offsetX, offsetY);
    this.#syncDrips(state, offsetX, offsetY);
    this.#syncIcicles(state, offsetX, offsetY);
    this.#syncFireballs(state, offsetX, offsetY);
    this.#syncBuffPickups(state, offsetX, offsetY);
    this.#syncWalls(state);
    this.#syncMagnets(state, offsetX, offsetY);

    this.trail.visible = true;
    this.#fillCloud(this.trail, TRAIL_Z, effects.trail);
  }

  /** Hide every live moving object: the replay's echoes stand in for them
   * while it plays (ADR 0031). */
  #hideLive(): void {
    for (const mesh of this.balls) {
      mesh.visible = false;
    }
    this.leftPaddle.visible = false;
    this.rightPaddle.visible = false;
    for (const mesh of this.bricks) {
      mesh.visible = false;
    }
    for (const mesh of this.powerUps) {
      mesh.visible = false;
    }
    for (const mesh of this.drips) {
      mesh.visible = false;
    }
    for (const mesh of this.icicles) {
      mesh.visible = false;
    }
    for (const mesh of this.fireballs) {
      mesh.visible = false;
    }
    for (const mesh of this.buffPickups) {
      mesh.visible = false;
    }
    for (const mesh of this.magnetFields) {
      mesh.visible = false;
    }
    for (const mesh of this.magnetOrbs) {
      mesh.visible = false;
    }
    this.leftWall.visible = false;
    this.rightWall.visible = false;
  }

  /** Draw the playback: the ghost ball tracing the ball that left, the ghost
   * court echoing every other moving object, and the ball light riding the
   * ghost — the moment plays back in translucent echoes while the live court
   * waits (ADR 0027, ADR 0031). */
  #syncReplay(state: GameState, playback: PlaybackFrame, replay: Replay): void {
    const offsetX = COURT_WIDTH / 2;
    const offsetY = COURT_HEIGHT / 2;
    const fade = replay.ghostFade();

    // The paddle echoes, scaled to the heights the rally carried.
    playback.paddles.forEach((paddle, i) => {
      const mesh = this.ghostPaddles[i];
      mesh.visible = true;
      mesh.position.set(
        (i === 0 ? PADDLE_INSET : COURT_WIDTH - PADDLE_INSET) - offsetX,
        paddle.y - offsetY,
        PADDLE_DEPTH / 2,
      );
      mesh.scale.y = paddle.height / PADDLE_HEIGHT;
      (mesh.material as THREE.MeshStandardMaterial).opacity = GHOST_PADDLE_OPACITY * fade;
    });
    // The wall echoes rise exactly where the rally raised them.
    this.ghostWalls.forEach((wall, i) => {
      wall.visible = playback.paddles[i].wall;
      (wall.material as THREE.MeshStandardMaterial).opacity = GHOST_WALL_OPACITY * fade;
    });

    // The ghost ball: the ball that left, traced back as an echo of the rally.
    const ghost = replay.ghost();
    if (ghost !== null) {
      this.ghostBall.visible = true;
      this.ghostBall.position.set(ghost.x - offsetX, ghost.y - offsetY, BALL_HEIGHT);
      (this.ghostBall.material as THREE.MeshStandardMaterial).opacity = REPLAY_GHOST_OPACITY * fade;
      // The ball light rides the ghost: the playback is lit by its own ball.
      this.#ballLight.position.set(ghost.x - offsetX, ghost.y - offsetY, BALL_HEIGHT + 1.2);
    }

    this.#syncGhostBalls(playback, offsetX, offsetY, fade);
    this.#syncGhostBricks(playback, offsetX, offsetY, fade);
    this.#syncGhostPowerUps(playback, offsetX, offsetY, fade);
    this.#syncGhostIcicles(playback, offsetX, offsetY, fade);
    this.#syncGhostFireballs(playback, offsetX, offsetY, fade);
    this.#syncGhostBuffPickups(playback, offsetX, offsetY, fade);
    this.#syncGhostMagnets(state, playback, offsetX, offsetY, fade);
  }

  /** Hide every ghost: no replay is playing, so the live court stands alone. */
  #hideGhosts(): void {
    this.ghostBall.visible = false;
    const pools = [
      this.ghostPaddles,
      this.ghostWalls,
      this.ghostBalls,
      this.ghostBricks,
      this.ghostPowerUps,
      this.ghostIcicles,
      this.ghostFireballs,
      this.ghostBuffPickups,
      this.ghostMagnetFields,
      this.ghostMagnetOrbs,
    ];
    for (const pool of pools) {
      for (const mesh of pool) {
        mesh.visible = false;
      }
    }
  }

  /** A translucent echo material: no shadow, no depth write, so the echoes
   * layer cleanly over one another. */
  #ghostMaterial(color: number, emissive: number, opacity: number): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color,
      emissive,
      emissiveIntensity: 0.5,
      roughness: 0.3,
      metalness: 0.1,
      transparent: true,
      opacity,
      depthWrite: false,
    });
  }

  #ghostPaddle(): THREE.Mesh {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(PADDLE_WIDTH, PADDLE_HEIGHT, PADDLE_DEPTH),
      this.#ghostMaterial(0xdfe8ff, REPLAY_GHOST_EMISSIVE, GHOST_PADDLE_OPACITY),
    );
    mesh.visible = false;
    mesh.castShadow = false;
    this.scene.add(mesh);
    return mesh;
  }

  #ghostWall(): THREE.Mesh {
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(POWERUP_WALL_THICKNESS, COURT_HEIGHT, PADDLE_DEPTH),
      this.#ghostMaterial(POWERUP_WALL_COLOR, 0x223344, GHOST_WALL_OPACITY),
    );
    wall.visible = false;
    wall.position.z = PADDLE_DEPTH / 2;
    this.scene.add(wall);
    return wall;
  }

  /** One echo per ball the playback carries, except the one the ghost ball
   * traces; toxic ones echo in their cursed hue. The pools grow on demand and
   * hide their surplus, as every other pool does. */
  #syncGhostBalls(playback: PlaybackFrame, offsetX: number, offsetY: number, fade: number): void {
    while (this.ghostBalls.length < playback.balls.length) {
      const mesh = new THREE.Mesh(
        this.#ballGeometry,
        this.#ghostMaterial(0xffffff, REPLAY_GHOST_EMISSIVE, REPLAY_GHOST_OPACITY),
      );
      mesh.castShadow = false;
      this.ghostBalls.push(mesh);
      this.scene.add(mesh);
    }
    playback.balls.forEach((ball, i) => {
      const mesh = this.ghostBalls[i];
      mesh.visible = i !== playback.ghostIndex;
      if (!mesh.visible) {
        return;
      }
      mesh.position.set(ball.x - offsetX, ball.y - offsetY, BALL_HEIGHT);
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.color.setHex(ball.toxic ? TOXIC_COLOR : 0xffffff);
      material.emissive.setHex(ball.toxic ? TOXIC_EMISSIVE : REPLAY_GHOST_EMISSIVE);
      material.opacity = REPLAY_GHOST_OPACITY * fade;
    });
    for (let i = playback.balls.length; i < this.ghostBalls.length; i += 1) {
      this.ghostBalls[i].visible = false;
    }
  }

  /** One echo per standing brick, scaled to the size the rally carried; a
   * ghosting brick echoes as an even fainter hint. */
  #syncGhostBricks(playback: PlaybackFrame, offsetX: number, offsetY: number, fade: number): void {
    while (this.ghostBricks.length < playback.bricks.length) {
      const mesh = new THREE.Mesh(
        this.#brickGeometry,
        this.#ghostMaterial(BRICK_COLOR, BRICK_COLOR, GHOST_BRICK_OPACITY),
      );
      mesh.castShadow = false;
      this.ghostBricks.push(mesh);
      this.scene.add(mesh);
    }
    playback.bricks.forEach((brick, i) => {
      const mesh = this.ghostBricks[i];
      mesh.visible = true;
      mesh.position.set(brick.x - offsetX, brick.y - offsetY, BRICK_DEPTH / 2);
      mesh.scale.set(brick.width, brick.height, BRICK_DEPTH);
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.opacity = (brick.ghost ? GHOST_BRICK_GHOSTING_OPACITY : GHOST_BRICK_OPACITY) * fade;
    });
    for (let i = playback.bricks.length; i < this.ghostBricks.length; i += 1) {
      this.ghostBricks[i].visible = false;
    }
  }

  /** One echo per power-up the rally carried, coloured by kind. */
  #syncGhostPowerUps(
    playback: PlaybackFrame,
    offsetX: number,
    offsetY: number,
    fade: number,
  ): void {
    while (this.ghostPowerUps.length < playback.powerUps.length) {
      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(POWERUP_RADIUS),
        this.#ghostMaterial(0xffffff, 0xffffff, GHOST_POWERUP_OPACITY),
      );
      mesh.castShadow = false;
      this.ghostPowerUps.push(mesh);
      this.scene.add(mesh);
    }
    playback.powerUps.forEach((powerUp, i) => {
      const mesh = this.ghostPowerUps[i];
      mesh.visible = true;
      mesh.position.set(powerUp.x - offsetX, powerUp.y - offsetY, POWERUP_RADIUS);
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.color.setHex(POWERUP_COLORS[powerUp.kind]);
      material.emissive.setHex(POWERUP_COLORS[powerUp.kind]);
      material.opacity = GHOST_POWERUP_OPACITY * fade;
    });
    for (let i = playback.powerUps.length; i < this.ghostPowerUps.length; i += 1) {
      this.ghostPowerUps[i].visible = false;
    }
  }

  /** One echo per icicle in flight, tipped the way the rally flew it. */
  #syncGhostIcicles(playback: PlaybackFrame, offsetX: number, offsetY: number, fade: number): void {
    while (this.ghostIcicles.length < playback.icicles.length) {
      const mesh = new THREE.Mesh(
        this.#icicleGeometry,
        this.#ghostMaterial(ICICLE_COLOR, ICICLE_EMISSIVE, GHOST_ICICLE_OPACITY),
      );
      mesh.castShadow = false;
      this.ghostIcicles.push(mesh);
      this.scene.add(mesh);
    }
    playback.icicles.forEach((icicle, i) => {
      const mesh = this.ghostIcicles[i];
      mesh.visible = true;
      mesh.position.set(icicle.x - offsetX, icicle.y - offsetY, BALL_HEIGHT);
      mesh.rotation.z = icicle.dir >= 0 ? -Math.PI / 2 : Math.PI / 2;
      (mesh.material as THREE.MeshStandardMaterial).opacity = GHOST_ICICLE_OPACITY * fade;
    });
    for (let i = playback.icicles.length; i < this.ghostIcicles.length; i += 1) {
      this.ghostIcicles[i].visible = false;
    }
  }

  /** One echo per fireball in flight. */
  #syncGhostFireballs(
    playback: PlaybackFrame,
    offsetX: number,
    offsetY: number,
    fade: number,
  ): void {
    while (this.ghostFireballs.length < playback.fireballs.length) {
      const mesh = new THREE.Mesh(
        this.#fireballGeometry,
        this.#ghostMaterial(FIREBALL_COLOR, FIREBALL_EMISSIVE, GHOST_FIREBALL_OPACITY),
      );
      mesh.castShadow = false;
      this.ghostFireballs.push(mesh);
      this.scene.add(mesh);
    }
    playback.fireballs.forEach((fireball, i) => {
      const mesh = this.ghostFireballs[i];
      mesh.visible = true;
      mesh.position.set(fireball.x - offsetX, fireball.y - offsetY, BALL_HEIGHT);
      (mesh.material as THREE.MeshStandardMaterial).opacity = GHOST_FIREBALL_OPACITY * fade;
    });
    for (let i = playback.fireballs.length; i < this.ghostFireballs.length; i += 1) {
      this.ghostFireballs[i].visible = false;
    }
  }

  /** One echo per buff pickup waiting on the rally's court, coloured by kind. */
  #syncGhostBuffPickups(
    playback: PlaybackFrame,
    offsetX: number,
    offsetY: number,
    fade: number,
  ): void {
    while (this.ghostBuffPickups.length < playback.buffPickups.length) {
      const mesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(BUFF_RADIUS),
        this.#ghostMaterial(0xffffff, 0xffffff, GHOST_BUFF_OPACITY),
      );
      mesh.castShadow = false;
      this.ghostBuffPickups.push(mesh);
      this.scene.add(mesh);
    }
    playback.buffPickups.forEach((buff, i) => {
      const mesh = this.ghostBuffPickups[i];
      mesh.visible = true;
      mesh.position.set(buff.x - offsetX, buff.y - offsetY, BUFF_RADIUS);
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.color.setHex(BUFF_COLORS[buff.kind]);
      material.emissive.setHex(BUFF_COLORS[buff.kind]);
      material.opacity = GHOST_BUFF_OPACITY * fade;
    });
    for (let i = playback.buffPickups.length; i < this.ghostBuffPickups.length; i += 1) {
      this.ghostBuffPickups[i].visible = false;
    }
  }

  /** One echo per deployed magnet: the field disc scaled to the config's
   * reach and the orb at its centre, coloured by polarity. */
  #syncGhostMagnets(
    state: GameState,
    playback: PlaybackFrame,
    offsetX: number,
    offsetY: number,
    fade: number,
  ): void {
    while (this.ghostMagnetFields.length < playback.magnets.length) {
      const field = this.#magnetField();
      const orb = new THREE.Mesh(
        this.#magnetOrbGeometry,
        this.#ghostMaterial(
          POWERUP_COLORS.magnet_attract,
          POWERUP_COLORS.magnet_attract,
          GHOST_MAGNET_ORB_OPACITY,
        ),
      );
      orb.visible = false;
      this.ghostMagnetFields.push(field);
      this.ghostMagnetOrbs.push(orb);
      this.scene.add(field, orb);
    }
    playback.magnets.forEach((magnet, i) => {
      const hue = magnet.attracting ? POWERUP_COLORS.magnet_attract : POWERUP_COLORS.magnet_repel;
      const field = this.ghostMagnetFields[i];
      field.visible = true;
      field.position.set(magnet.x - offsetX, magnet.y - offsetY, PADDLE_DEPTH / 2);
      field.scale.setScalar(state.config.magnet_range / MAGNET_RANGE);
      const material = field.material as THREE.MeshBasicMaterial;
      material.color.setHex(hue);
      material.opacity = GHOST_MAGNET_FIELD_OPACITY * fade;
      const orb = this.ghostMagnetOrbs[i];
      orb.visible = true;
      orb.position.set(magnet.x - offsetX, magnet.y - offsetY, BALL_HEIGHT);
      const orbMaterial = orb.material as THREE.MeshStandardMaterial;
      orbMaterial.color.setHex(hue);
      orbMaterial.emissive.setHex(hue);
      orbMaterial.opacity = GHOST_MAGNET_ORB_OPACITY * fade;
    });
    for (let i = playback.magnets.length; i < this.ghostMagnetFields.length; i += 1) {
      this.ghostMagnetFields[i].visible = false;
      this.ghostMagnetOrbs[i].visible = false;
    }
  }

  /** Draw one expanding, fading ring per live shockwave: the moment's area
   * highlighted where it happened (ADR 0031). The ring widens on an ease-out
   * and its colour fades to nothing, so every ring retires on its own. */
  #syncRings(effects: Effects): void {
    while (this.rings.length < effects.rings.length) {
      const mesh = new THREE.Mesh(
        this.#ringGeometry,
        new THREE.MeshBasicMaterial({
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      mesh.visible = false;
      this.rings.push(mesh);
      this.scene.add(mesh);
    }
    effects.rings.forEach((ring, i) => {
      const mesh = this.rings[i];
      mesh.visible = true;
      const progress = Math.min(1, ring.age / ring.life);
      // The ring widens fast and settles: an ease-out over its life.
      const radius = ring.radius * (1 - (1 - progress) ** 3);
      mesh.position.set(ring.x - COURT_WIDTH / 2, ring.y - COURT_HEIGHT / 2, RING_Z);
      mesh.scale.setScalar(Math.max(0.001, radius));
      const material = mesh.material as THREE.MeshBasicMaterial;
      material.color.setHex(ring.color);
      material.opacity = (1 - progress) * RING_OPACITY;
    });
    for (let i = effects.rings.length; i < this.rings.length; i += 1) {
      this.rings[i].visible = false;
    }
  }

  /** Dress one paddle in the look its effects and freeze earn, from the pure
   * {@link paddleLook}. */
  #applyPaddleLook(mesh: THREE.Mesh, paddle: Paddle, tick: number): void {
    const look = paddleLook(paddle.effects, tick, paddle.frozen_ticks);
    const material = mesh.material as THREE.MeshStandardMaterial;
    material.color.setHex(look.color);
    material.emissive.setHex(look.emissive);
    material.emissiveIntensity = look.emissiveIntensity;
    material.opacity = look.opacity;
  }

  #paddleMaterial(): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color: PADDLE_COLOR,
      roughness: 0.35,
      metalness: 0.1,
      // Always transparent so the frost needs no shader recompile; at opacity
      // one the paddle still reads as solid.
      transparent: true,
    });
  }

  /** Place one mesh per ball; toxic balls wear their cursed look and run hot
   * with speed. The pool grows on demand and hides its surplus, so any ball
   * count stays sane. */
  #syncBalls(state: GameState, offsetX: number, offsetY: number): void {
    while (this.balls.length < state.balls.length) {
      const mesh = new THREE.Mesh(
        this.#ballGeometry,
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: HEAT_COLD,
          emissiveIntensity: HEAT_BASE_INTENSITY,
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
      if (toxic) {
        material.emissive.setHex(TOXIC_EMISSIVE);
        material.emissiveIntensity = 0.6;
        // The curse pulses; an ordinary ball stands still in its look.
        mesh.scale.setScalar(1 + TOXIC_PULSE_AMPLITUDE * Math.sin(state.tick * TOXIC_PULSE_RATE));
      } else {
        // The rally's heat: serve speed glows cool, top speed runs red-hot.
        const speed = Math.hypot(ball.vel.x, ball.vel.y);
        const heat = clamp01((speed - BALL_SPEED) / (MAX_BALL_SPEED - BALL_SPEED));
        material.emissive.setHex(mixColor(HEAT_COLD, HEAT_HOT, heat));
        material.emissiveIntensity = HEAT_BASE_INTENSITY + HEAT_SPAN_INTENSITY * heat;
        mesh.scale.setScalar(1);
      }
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

  /** Place one mesh per standing brick: a block scaled to the dimensions the
   * snapshot carries, so the renderer draws exactly the field the sim ticks
   * (ADR 0018, ADR 0026). A ghosting brick is drawn translucent — a warning of
   * where it will stand — and a solid one opaque. The pool grows on demand and
   * hides its surplus, so an eroded field simply hides the meshes it no longer
   * needs. */
  #syncBricks(state: GameState, offsetX: number, offsetY: number): void {
    while (this.bricks.length < state.bricks.length) {
      const mesh = new THREE.Mesh(
        this.#brickGeometry,
        new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.05 }),
      );
      mesh.castShadow = true;
      this.bricks.push(mesh);
      this.scene.add(mesh);
    }
    state.bricks.forEach((brick, i) => {
      const mesh = this.bricks[i];
      mesh.visible = true;
      mesh.position.set(brick.pos.x - offsetX, brick.pos.y - offsetY, BRICK_DEPTH / 2);
      mesh.scale.set(brick.width, brick.height, BRICK_DEPTH);
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.color.setHex(BRICK_COLOR);
      // A ghosting brick is not yet solid: draw it translucent. A solid one is
      // opaque. `transparent` is part of the compiled program's cache key, so a
      // pooled mesh reused from solid to ghost (or back) must bump `needsUpdate`
      // when the flag flips, or the program keeps the old define and the ghost
      // renders opaque.
      const ghosting = brick.ghost_ticks > 0;
      if (material.transparent !== ghosting) {
        material.transparent = ghosting;
        material.needsUpdate = true;
      }
      material.opacity = ghosting ? BRICK_GHOST_OPACITY : 1;
    });
    for (let i = state.bricks.length; i < this.bricks.length; i += 1) {
      this.bricks[i].visible = false;
    }
  }

  /** Let the toxic balls drip: a fixed few drops fall from each cursed ball,
   * staggered in phase and fading as they fall, driven by the match tick so
   * the drip needs no clock of its own. The pool grows on demand and hides
   * its surplus. */
  #syncDrips(state: GameState, offsetX: number, offsetY: number): void {
    let used = 0;
    for (const ball of state.balls) {
      if (ball.toxic_ticks === 0) {
        continue;
      }
      for (let i = 0; i < DRIPS_PER_BALL; i += 1) {
        while (this.drips.length <= used) {
          const drip = new THREE.Mesh(
            new THREE.SphereGeometry(DRIP_RADIUS, 8, 6),
            new THREE.MeshStandardMaterial({
              color: TOXIC_COLOR,
              emissive: TOXIC_EMISSIVE,
              transparent: true,
            }),
          );
          this.drips.push(drip);
          this.scene.add(drip);
        }
        const drip = this.drips[used];
        drip.visible = true;
        const fall = (state.tick * DRIP_RATE + (i / DRIPS_PER_BALL) * DRIP_SPAN) % DRIP_SPAN;
        drip.position.set(
          ball.pos.x - offsetX + Math.sin(i * 2.4) * 0.15,
          ball.pos.y - offsetY - BALL_RADIUS - fall,
          BALL_HEIGHT,
        );
        (drip.material as THREE.MeshStandardMaterial).opacity = 1 - fall / DRIP_SPAN;
        used += 1;
      }
    }
    for (let i = used; i < this.drips.length; i += 1) {
      this.drips[i].visible = false;
    }
  }

  /** Place one icy shard per icicle in flight, tipped in the direction it
   * flies (ADR 0020). The pool grows on demand and hides its surplus. */
  #syncIcicles(state: GameState, offsetX: number, offsetY: number): void {
    while (this.icicles.length < state.icicles.length) {
      const mesh = new THREE.Mesh(
        this.#icicleGeometry,
        new THREE.MeshStandardMaterial({
          color: ICICLE_COLOR,
          emissive: ICICLE_EMISSIVE,
          emissiveIntensity: ICICLE_EMISSIVE_INTENSITY,
          roughness: 0.2,
          metalness: 0.1,
          transparent: true,
          opacity: 0.9,
        }),
      );
      this.icicles.push(mesh);
      this.scene.add(mesh);
    }
    state.icicles.forEach((icicle, i) => {
      const mesh = this.icicles[i];
      mesh.visible = true;
      mesh.position.set(icicle.pos.x - offsetX, icicle.pos.y - offsetY, BALL_HEIGHT);
      // The shard points where it flies: right-bound icicles tip right, and
      // left-bound ones tip left. A cone's tip sits at +y, so a quarter turn
      // about z lays it along the flight path.
      mesh.rotation.z = icicle.vel.x >= 0 ? -Math.PI / 2 : Math.PI / 2;
    });
    for (let i = state.icicles.length; i < this.icicles.length; i += 1) {
      this.icicles[i].visible = false;
    }
  }

  /** Place one sphere of fire per fireball in flight (ADR 0023): the projectile
   * a spent fireball buff flies at the far paddle. The pool grows on demand and
   * hides its surplus, as every other pool does. */
  #syncFireballs(state: GameState, offsetX: number, offsetY: number): void {
    while (this.fireballs.length < state.fireballs.length) {
      const mesh = new THREE.Mesh(
        this.#fireballGeometry,
        new THREE.MeshStandardMaterial({
          color: FIREBALL_COLOR,
          emissive: FIREBALL_EMISSIVE,
          emissiveIntensity: FIREBALL_EMISSIVE_INTENSITY,
          roughness: 0.3,
          metalness: 0.1,
        }),
      );
      this.fireballs.push(mesh);
      this.scene.add(mesh);
    }
    state.fireballs.forEach((fireball, i) => {
      const mesh = this.fireballs[i];
      mesh.visible = true;
      mesh.position.set(fireball.pos.x - offsetX, fireball.pos.y - offsetY, BALL_HEIGHT);
    });
    for (let i = state.fireballs.length; i < this.fireballs.length; i += 1) {
      this.fireballs[i].visible = false;
    }
  }

  /** Place one gem per buff pickup waiting on the court (ADR 0020, ADR 0023): a
   * bankable buff, distinct from a power-up's instant gem by shape, hue, and a
   * gentle pulse, and wearing its buff's own colour. The pool grows on demand
   * and hides its surplus. */
  #syncBuffPickups(state: GameState, offsetX: number, offsetY: number): void {
    while (this.buffPickups.length < state.buff_pickups.length) {
      const mesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(BUFF_RADIUS),
        new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.2 }),
      );
      this.buffPickups.push(mesh);
      this.scene.add(mesh);
    }
    state.buff_pickups.forEach((buff, i) => {
      const mesh = this.buffPickups[i];
      mesh.visible = true;
      mesh.position.set(buff.pos.x - offsetX, buff.pos.y - offsetY, BUFF_RADIUS);
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.color.setHex(BUFF_COLORS[buff.kind]);
      material.emissive.setHex(BUFF_COLORS[buff.kind]);
      material.emissiveIntensity = POWERUP_EMISSIVE_INTENSITY;
      // A banked buff pulses so it reads as "catch me", alive where a power-up
      // stands steady.
      const pulse = 0.5 + 0.5 * Math.sin(state.tick * BUFF_PULSE_RATE);
      mesh.scale.setScalar(1 + BUFF_PULSE_SPAN * pulse);
    });
    for (let i = state.buff_pickups.length; i < this.buffPickups.length; i += 1) {
      this.buffPickups[i].visible = false;
    }
  }

  /** Raise or lower each paddle's wall: visible exactly while its paddle
   * carries the wall effect. */
  #syncWalls(state: GameState): void {
    this.leftWall.visible = state.left_paddle.effects.some((effect) => effect.kind === "wall");
    this.rightWall.visible = state.right_paddle.effects.some((effect) => effect.kind === "wall");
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

  /** Place one floating magnet per deployed field (ADR 0025): the object
   * itself — a glowing orb — and the translucent field around it, scaled to
   * the config's reach, coloured by polarity and pulsing with the tick. The
   * pools grow on demand and hide their surplus, as every other pool does. */
  #syncMagnets(state: GameState, offsetX: number, offsetY: number): void {
    while (this.magnetFields.length < state.magnets.length) {
      const field = this.#magnetField();
      const orb = new THREE.Mesh(
        this.#magnetOrbGeometry,
        new THREE.MeshStandardMaterial({
          color: POWERUP_COLORS.magnet_attract,
          emissive: POWERUP_COLORS.magnet_attract,
          emissiveIntensity: 0.9,
          roughness: 0.3,
          metalness: 0.1,
        }),
      );
      orb.visible = false;
      this.magnetFields.push(field);
      this.magnetOrbs.push(orb);
      this.scene.add(field, orb);
    }
    state.magnets.forEach((magnet, i) => {
      const hue = magnet.attracting ? POWERUP_COLORS.magnet_attract : POWERUP_COLORS.magnet_repel;
      const field = this.magnetFields[i];
      field.visible = true;
      field.position.set(magnet.pos.x - offsetX, magnet.pos.y - offsetY, PADDLE_DEPTH / 2);
      // The disc is built at the standing reach; the config's reach scales it,
      // so the drawn field is exactly the field the sim bends within (ADR 0029).
      field.scale.setScalar(state.config.magnet_range / MAGNET_RANGE);
      const material = field.material as THREE.MeshBasicMaterial;
      material.color.setHex(hue);
      const pulse = 0.5 + 0.5 * Math.sin(state.tick * MAGNET_PULSE_RATE);
      material.opacity = MAGNET_OPACITY_MIN + MAGNET_OPACITY_SPAN * pulse;
      // The object floats at the ball's height, a glowing orb at the centre of
      // the field it spreads.
      const orb = this.magnetOrbs[i];
      orb.visible = true;
      orb.position.set(magnet.pos.x - offsetX, magnet.pos.y - offsetY, BALL_HEIGHT);
      const orbMaterial = orb.material as THREE.MeshStandardMaterial;
      orbMaterial.color.setHex(hue);
      orbMaterial.emissive.setHex(hue);
    });
    for (let i = state.magnets.length; i < this.magnetFields.length; i += 1) {
      this.magnetFields[i].visible = false;
      this.magnetOrbs[i].visible = false;
    }
  }

  #magnetField(): THREE.Mesh {
    const field = new THREE.Mesh(
      this.#magnetFieldGeometry,
      new THREE.MeshBasicMaterial({
        color: POWERUP_COLORS.magnet_attract,
        transparent: true,
        opacity: MAGNET_OPACITY_MIN,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    field.visible = false;
    field.position.z = PADDLE_DEPTH / 2;
    return field;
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

/** Clamp to `[0, 1]`. */
function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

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
import { type CloudPoint, type Effects, PARTICLE_MAX } from "./effects";
import type { CourtPoint } from "./events";
import type { PlaybackFrame, Replay } from "./replay";
import { gridPixels, type PixelTexture, panelPixels, seamPixels, starPixels } from "./textures";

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
const TRAIL_Z = BALL_HEIGHT;
const PARTICLE_SIZE = 0.35;
const PARTICLE_COLOR = 0xffffff;
const PARTICLE_Z = 0.5;
// The ball's ribbon trail (ADR 0032): a tapered strip behind each ball, its
// hue running hot with the ball's speed and its colour fading to black toward
// the tail — additive blending, so black is invisible. The trail is the
// rally's motion drawn as a ribbon, not a point cloud.
const TRAIL_SAMPLES = 24;
const TRAIL_WIDTH = 0.42;
// A position jump beyond this is a new ball or a court reset, not a step of
// the rally: the ribbon restarts rather than streaking across the court.
const TRAIL_JUMP = 2.5;
// The court's theme (ADR 0032): the bricks wear a machined panel with glowing
// seams, the floor a station grid, the walls a neon trim, and the backdrop a
// starfield — the court reads as a station deck, not a void.
const BRICK_EMISSIVE = 0xff9944;
const BRICK_EMISSIVE_INTENSITY = 0.45;
const TRIM_COLOR = 0x33ccee;
const STAR_COUNT = 160;
const STAR_SIZE = 0.55;
// The themed forms' motion: every drifting form turns a slow tumble about its
// axes, the flame flickers, the plasma pulses, and the magnet's ring spins —
// each driven by the match tick, so the juice needs no clock of its own.
const FLAME_FLICKER_RATE = 0.35;
const PLASMA_PULSE_RATE = 0.25;
const PLASMA_PULSE_AMPLITUDE = 0.08;
const MAGNET_SPIN_RATE = 0.05;
// The drift's tumble: one unhurried rate, turned at three mutually
// incommensurate rates per axis, so a drifting gem never reads as a
// single-axis spin and its pose never visibly repeats.
const POWERUP_SPIN_RATE = 0.02;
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

/** A kind that wears a themed form (ADR 0032): a power-up kind or a buff
 * kind — both are gems the court catches, and both wear a mesh shaped like
 * what they do. */
type ThemedKind = PowerUpKind | BuffKind;

/** The hue a themed kind wears: a power-up's gem hue, or a buff's own. */
function themedHue(kind: ThemedKind): number {
  if (kind in POWERUP_COLORS) {
    return POWERUP_COLORS[kind as PowerUpKind];
  }
  return BUFF_COLORS[kind as BuffKind];
}

/** Turn a themed slot into its drift's tumble: three unhurried, mutually
 * incommensurate rates about the axes, so the drift never reads as a
 * single-axis spin and the pose never visibly repeats. Pure — the tick in,
 * the turn out — so the live court and the replay's echoes turn alike. */
function tumble(slot: THREE.Object3D, tick: number): void {
  slot.rotation.set(
    tick * POWERUP_SPIN_RATE * 0.7,
    tick * POWERUP_SPIN_RATE,
    tick * POWERUP_SPIN_RATE * 1.3,
  );
}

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
  // The power-ups and the buff pickups (ADR 0032): pools of themed slots —
  // one Group per object, dressed in the mesh its kind wears and rebuilt only
  // when the kind changes.
  readonly powerUps: THREE.Group[] = [];
  readonly buffPickups: THREE.Group[] = [];
  readonly bricks: THREE.Mesh[] = [];
  readonly drips: THREE.Mesh[] = [];
  readonly icicles: THREE.Mesh[] = [];
  readonly fireballs: THREE.Mesh[] = [];
  readonly leftWall: THREE.Mesh;
  readonly rightWall: THREE.Mesh;
  readonly magnetFields: THREE.Mesh[] = [];
  readonly magnetOrbs: THREE.Mesh[] = [];
  // The ball's ribbon trail (ADR 0032): one tapered strip per ball, and the
  // ghost's ribbon for the replay; the pools grow on demand in sync.
  readonly trails: THREE.Mesh[] = [];
  readonly ghostTrail: THREE.Mesh;
  readonly particles: THREE.Points;
  // The starfield beyond the backdrop (ADR 0032).
  readonly stars: THREE.Points;
  #ballLight: THREE.PointLight;
  #ballGeometry: THREE.SphereGeometry;
  readonly ghostBall: THREE.Mesh;
  // The replay's ghost court (ADR 0031): one pool per echoed object, grown on
  // demand and hidden when no replay plays, like every other pool here.
  readonly ghostPaddles: THREE.Mesh[] = [];
  readonly ghostWalls: THREE.Mesh[] = [];
  readonly ghostBalls: THREE.Mesh[] = [];
  readonly ghostBricks: THREE.Mesh[] = [];
  readonly ghostPowerUps: THREE.Group[] = [];
  readonly ghostIcicles: THREE.Mesh[] = [];
  readonly ghostFireballs: THREE.Mesh[] = [];
  readonly ghostBuffPickups: THREE.Group[] = [];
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
  // The court's textures (ADR 0032): generated pixels wrapped as data
  // textures, built once and shared by every material that wears them.
  #panelTexture: THREE.DataTexture;
  #seamTexture: THREE.DataTexture;
  #gridTexture: THREE.DataTexture;
  #starTexture: THREE.DataTexture;
  // The themed forms' shared materials (ADR 0032): one per kind per pool —
  // the live court's and the ghost court's — and the shared geometries.
  #powerUpMaterials = new Map<ThemedKind, THREE.MeshStandardMaterial>();
  #ghostPowerUpMaterials = new Map<ThemedKind, THREE.MeshStandardMaterial>();
  #formGeometries = new Map<string, THREE.BufferGeometry>();
  // The ribbon trail's history: one path per ball index, restarted wherever
  // the court reset it.
  #trailHistory: CourtPoint[][] = [];

  constructor(aspect: number) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05050a);

    // The court's textures (ADR 0032): generated pixels wrapped as data
    // textures, built before the floor and bricks that wear them.
    this.#panelTexture = this.#dataTexture(panelPixels());
    this.#seamTexture = this.#dataTexture(seamPixels());
    this.#gridTexture = this.#dataTexture(gridPixels());
    this.#starTexture = this.#dataTexture(starPixels());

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

    this.particles = this.#cloud(PARTICLE_MAX, PARTICLE_SIZE, PARTICLE_COLOR);
    this.scene.add(this.particles);

    // The ball's ribbon trail (ADR 0032): one tapered strip per ball, grown
    // on demand in sync; the ghost's ribbon for the replay stands ready here.
    this.ghostTrail = this.#trailMesh();
    this.scene.add(this.ghostTrail);

    // The starfield beyond the backdrop (ADR 0032).
    this.stars = this.#starfield();
    this.scene.add(this.stars);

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
    } else {
      this.#syncLive(state);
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

  /** Place every live object from a snapshot, and lay the ball trails. */
  #syncLive(state: GameState): void {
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
    this.#syncTrails(state);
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
    for (const mesh of this.trails) {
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
    // The ghost's ribbon: the path it has traced, in the ghost's cool hue.
    this.#fillTrail(this.ghostTrail, replay.ghostPath(), REPLAY_GHOST_COLOR);
  }

  /** Hide every ghost: no replay is playing, so the live court stands alone. */
  #hideGhosts(): void {
    this.ghostBall.visible = false;
    this.ghostTrail.visible = false;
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

  /** One themed echo per power-up the rally carried, dressed in the ghost
   * court's translucent form of its kind and turned by the recorded tick's
   * tumble, so the echo drifts as the rally's gem did. */
  #syncGhostPowerUps(
    playback: PlaybackFrame,
    offsetX: number,
    offsetY: number,
    fade: number,
  ): void {
    while (this.ghostPowerUps.length < playback.powerUps.length) {
      const slot = new THREE.Group();
      this.ghostPowerUps.push(slot);
      this.scene.add(slot);
    }
    playback.powerUps.forEach((powerUp, i) => {
      const slot = this.ghostPowerUps[i];
      slot.visible = true;
      slot.position.set(powerUp.x - offsetX, powerUp.y - offsetY, POWERUP_RADIUS);
      this.#dressSlot(slot, powerUp.kind, true);
      tumble(slot, playback.tick);
      this.#themedMaterial(powerUp.kind, true).opacity = GHOST_POWERUP_OPACITY * fade;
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

  /** One themed echo per buff pickup waiting on the rally's court, dressed in
   * the ghost court's translucent form of its kind. */
  #syncGhostBuffPickups(
    playback: PlaybackFrame,
    offsetX: number,
    offsetY: number,
    fade: number,
  ): void {
    while (this.ghostBuffPickups.length < playback.buffPickups.length) {
      const slot = new THREE.Group();
      this.ghostBuffPickups.push(slot);
      this.scene.add(slot);
    }
    playback.buffPickups.forEach((buff, i) => {
      const slot = this.ghostBuffPickups[i];
      slot.visible = true;
      slot.position.set(buff.x - offsetX, buff.y - offsetY, BUFF_RADIUS);
      this.#dressSlot(slot, buff.kind, true);
      this.#themedMaterial(buff.kind, true).opacity = GHOST_BUFF_OPACITY * fade;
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

  /** Place one themed slot per power-up, dressed in the mesh its kind wears
   * (ADR 0032): the pool of slots grows on demand, and a slot is rebuilt only
   * when its kind changes. */
  #syncPowerUps(state: GameState, offsetX: number, offsetY: number): void {
    while (this.powerUps.length < state.power_ups.length) {
      const slot = new THREE.Group();
      this.powerUps.push(slot);
      this.scene.add(slot);
    }
    state.power_ups.forEach((powerUp, i) => {
      const slot = this.powerUps[i];
      slot.visible = true;
      slot.position.set(powerUp.pos.x - offsetX, powerUp.pos.y - offsetY, POWERUP_RADIUS);
      this.#dressSlot(slot, powerUp.kind, false);
      this.#animateSlot(slot, powerUp.kind, state.tick);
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
        new THREE.MeshStandardMaterial({
          color: BRICK_COLOR,
          map: this.#panelTexture,
          emissive: BRICK_EMISSIVE,
          emissiveMap: this.#seamTexture,
          emissiveIntensity: BRICK_EMISSIVE_INTENSITY,
          roughness: 0.6,
          metalness: 0.05,
        }),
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

  /** Place one themed slot per buff pickup waiting on the court (ADR 0020,
   * ADR 0023, ADR 0032): a bankable buff, distinct from a power-up's instant
   * gem by shape, hue, and a gentle pulse, and wearing its buff's own themed
   * form. The pool grows on demand and hides its surplus. */
  #syncBuffPickups(state: GameState, offsetX: number, offsetY: number): void {
    while (this.buffPickups.length < state.buff_pickups.length) {
      const slot = new THREE.Group();
      this.buffPickups.push(slot);
      this.scene.add(slot);
    }
    state.buff_pickups.forEach((buff, i) => {
      const slot = this.buffPickups[i];
      slot.visible = true;
      slot.position.set(buff.pos.x - offsetX, buff.pos.y - offsetY, BUFF_RADIUS);
      this.#dressSlot(slot, buff.kind, false);
      // A banked buff pulses so it reads as "catch me", alive where a power-up
      // stands steady.
      const pulse = 0.5 + 0.5 * Math.sin(state.tick * BUFF_PULSE_RATE);
      slot.scale.setScalar(1 + BUFF_PULSE_SPAN * pulse);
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

  /** Wrap generated pixels as a three.js texture (ADR 0032): RGBA bytes, sRGB
   * for the colour maps, no mipmaps — the court is viewed from one distance
   * and the pixels are meant to read crisp. */
  #dataTexture(pixels: PixelTexture): THREE.DataTexture {
    const texture = new THREE.DataTexture(pixels.data, pixels.width, pixels.height);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
  }

  /** Dress one slot in the themed form its kind wears (ADR 0032), rebuilding
   * it only when the kind changes: a pooled slot never wears the wrong form. */
  #dressSlot(slot: THREE.Group, kind: ThemedKind, ghost: boolean): void {
    if (slot.userData.kind === kind) {
      return;
    }
    slot.clear();
    const material = this.#themedMaterial(kind, ghost);
    for (const mesh of this.#themedForm(kind, material)) {
      slot.add(mesh);
    }
    slot.userData.kind = kind;
  }

  /** The shared material one kind wears in one pool (ADR 0032): the live
   * court's gems glow at full strength; the ghost court's are translucent. */
  #themedMaterial(kind: ThemedKind, ghost: boolean): THREE.MeshStandardMaterial {
    const cache = ghost ? this.#ghostPowerUpMaterials : this.#powerUpMaterials;
    let material = cache.get(kind);
    if (material === undefined) {
      const hue = themedHue(kind);
      material = new THREE.MeshStandardMaterial({
        color: hue,
        emissive: hue,
        emissiveIntensity: POWERUP_EMISSIVE_INTENSITY,
        roughness: 0.3,
        metalness: 0.2,
      });
      if (ghost) {
        material.transparent = true;
        material.opacity = GHOST_POWERUP_OPACITY;
        material.depthWrite = false;
      }
      cache.set(kind, material);
    }
    return material;
  }

  /** The themed meshes one kind wears (ADR 0032): a mesh shaped like what the
   * kind does — a flame for the ball's speed, an icicle for the slow, a hex
   * plate for the wall — built from the shared geometries. The buff pickups
   * reuse the power-up forms: the freeze is the icicle, the rapid and the
   * nitro are darts, the shield is the hex plate, the fireball is the flame. */
  #themedForm(kind: ThemedKind, material: THREE.MeshStandardMaterial): THREE.Mesh[] {
    const mesh = (key: string, build: () => THREE.BufferGeometry): THREE.Mesh =>
      new THREE.Mesh(this.#formGeometry(key, build), material);
    switch (kind) {
      case "ball_faster":
      case "fireball": {
        // The flame: a teardrop of fire, wide at the base and drawing to a
        // point — the ball running hot.
        const flame = mesh(
          "flame",
          () =>
            new THREE.LatheGeometry(
              [
                new THREE.Vector2(0.04, -0.45),
                new THREE.Vector2(0.3, -0.3),
                new THREE.Vector2(0.36, -0.05),
                new THREE.Vector2(0.28, 0.2),
                new THREE.Vector2(0.14, 0.4),
                new THREE.Vector2(0.02, 0.52),
              ],
              12,
            ),
        );
        return [flame];
      }
      case "paddle_longer": {
        // The long bar: the paddle stretched, lying across the court.
        const bar = mesh("bar-long", () => new THREE.CapsuleGeometry(0.16, 1.3, 4, 10));
        bar.rotation.z = Math.PI / 2;
        return [bar];
      }
      case "paddle_shorter": {
        // The stubby bar: the paddle shrunk.
        const bar = mesh("bar-short", () => new THREE.CapsuleGeometry(0.22, 0.5, 4, 10));
        bar.rotation.z = Math.PI / 2;
        return [bar];
      }
      case "paddle_faster": {
        // The dart: an arrow aimed up-court, the speed it brings.
        const dart = mesh("dart", () => new THREE.ConeGeometry(0.32, 0.8, 4));
        return [dart];
      }
      case "paddle_slower": {
        // The icicle: a shard pointing down, the slow it brings.
        const shard = mesh("shard", () => new THREE.ConeGeometry(0.26, 0.9, 6));
        shard.rotation.z = Math.PI;
        return [shard];
      }
      case "extra_ball": {
        // The cluster: three balls, the extra it brings.
        const cluster: THREE.Mesh[] = [];
        for (const [dx, dy] of [
          [0, 0.26],
          [-0.26, -0.18],
          [0.26, -0.18],
        ] as const) {
          const ball = mesh("cluster-ball", () => new THREE.SphereGeometry(0.2, 12, 8));
          ball.position.set(dx, dy, 0);
          cluster.push(ball);
        }
        return cluster;
      }
      case "wall": {
        // The hex plate: the barrier it raises, facing the camera.
        const plate = mesh("hex-plate", () => new THREE.CylinderGeometry(0.42, 0.42, 0.16, 6));
        plate.rotation.x = Math.PI / 2;
        return [plate];
      }
      case "toxic_ball": {
        // The plasma: a cursed orb, pulsing with its own light.
        const plasma = mesh("plasma", () => new THREE.IcosahedronGeometry(0.4, 1));
        return [plasma];
      }
      case "magnet_attract":
      case "magnet_repel": {
        // The magnet: an orb with a spinning ring, its field's reach.
        const orb = mesh("magnet-orb", () => new THREE.SphereGeometry(0.28, 16, 12));
        const ring = mesh("magnet-ring", () => new THREE.TorusGeometry(0.46, 0.05, 8, 28));
        ring.userData.spin = true;
        return [orb, ring];
      }
      case "controls_reversed": {
        // The dodecahedron: the jarring shape of controls turned about.
        const dodeca = mesh("dodeca", () => new THREE.DodecahedronGeometry(0.42));
        return [dodeca];
      }
      case "freeze": {
        // The freeze is the icicle: a shard pointing down.
        const shard = mesh("shard", () => new THREE.ConeGeometry(0.26, 0.9, 6));
        shard.rotation.z = Math.PI;
        return [shard];
      }
      case "rapid":
      case "nitro": {
        // The rapid and the nitro are darts: the speed they bring.
        const dart = mesh("dart", () => new THREE.ConeGeometry(0.32, 0.8, 4));
        return [dart];
      }
      case "shield": {
        // The shield is the hex plate: the barrier it raises.
        const plate = mesh("hex-plate", () => new THREE.CylinderGeometry(0.42, 0.42, 0.16, 6));
        plate.rotation.x = Math.PI / 2;
        return [plate];
      }
    }
  }

  /** One shared geometry per form key (ADR 0032), built on first wear. */
  #formGeometry(key: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let geometry = this.#formGeometries.get(key);
    if (geometry === undefined) {
      geometry = build();
      this.#formGeometries.set(key, geometry);
    }
    return geometry;
  }

  /** Animate one themed slot's form by the match tick (ADR 0032): every form
   * turns the drift's tumble about its axes, the flame flickers, the plasma
   * pulses, the magnet's ring spins — each driven by the tick, so the juice
   * needs no clock of its own. A slot returning to a still form from an
   * animated one is reset. */
  #animateSlot(slot: THREE.Group, kind: ThemedKind, tick: number): void {
    tumble(slot, tick);
    switch (kind) {
      case "ball_faster":
      case "fireball": {
        // The flame flickers: a quick wobble in height and width.
        const flicker = Math.sin(tick * FLAME_FLICKER_RATE);
        slot.scale.set(1 + 0.05 * flicker, 1 + 0.1 * flicker, 1 + 0.05 * flicker);
        break;
      }
      case "toxic_ball": {
        // The plasma pulses: a slow breathe.
        slot.scale.setScalar(1 + PLASMA_PULSE_AMPLITUDE * Math.sin(tick * PLASMA_PULSE_RATE));
        break;
      }
      case "magnet_attract":
      case "magnet_repel": {
        // The ring spins about the orb.
        for (const child of slot.children) {
          if (child.userData.spin === true) {
            child.rotation.z = tick * MAGNET_SPIN_RATE;
          }
        }
        break;
      }
      default:
        slot.scale.setScalar(1);
    }
  }

  /** One ball's ribbon trail (ADR 0032): a tapered indexed strip, two
   * vertices per sample, the tail fading to black — additive blending, so
   * black is invisible. The draw range trims it to the samples laid. */
  #trailMesh(): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 2 * 3), 3),
    );
    geometry.setAttribute(
      "color",
      new THREE.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 2 * 3), 3),
    );
    const indices = new Uint16Array((TRAIL_SAMPLES - 1) * 6);
    for (let i = 0; i < TRAIL_SAMPLES - 1; i += 1) {
      const a = i * 2;
      indices.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
    }
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    const material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.visible = false;
    // The ribbon's bounds move with the rally; culling it would need bounds
    // the scene never recomputes.
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Lay one ribbon: the samples' positions offset perpendicular to the
   * flight, the width tapering to nothing at the tail, the colour fading to
   * black toward the tail — the ball's end runs in the rally's heat. */
  #fillTrail(mesh: THREE.Mesh, history: readonly CourtPoint[], color: number): void {
    const count = history.length;
    if (count < 2) {
      mesh.visible = false;
      return;
    }
    const positions = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const colors = mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
    const offsetX = COURT_WIDTH / 2;
    const offsetY = COURT_HEIGHT / 2;
    const red = ((color >> 16) & 0xff) / 255;
    const green = ((color >> 8) & 0xff) / 255;
    const blue = (color & 0xff) / 255;
    for (let i = 0; i < count; i += 1) {
      const point = history[i];
      // The flight's direction at this sample: the central difference,
      // clamped at the ends; a degenerate step lays the ribbon flat.
      const before = history[Math.max(0, i - 1)];
      const after = history[Math.min(count - 1, i + 1)];
      let dx = after.x - before.x;
      let dy = after.y - before.y;
      const length = Math.hypot(dx, dy);
      if (length < 1e-6) {
        dx = 1;
        dy = 0;
      } else {
        dx /= length;
        dy /= length;
      }
      // The width tapers to nothing at the tail and runs full at the ball.
      const taper = i / (count - 1);
      const half = (TRAIL_WIDTH * taper) / 2;
      const x = point.x - offsetX;
      const y = point.y - offsetY;
      positions.setXYZ(i * 2, x - dy * half, y + dx * half, TRAIL_Z);
      positions.setXYZ(i * 2 + 1, x + dy * half, y - dx * half, TRAIL_Z);
      // Additive blending: fading the colour to black fades the ribbon out.
      colors.setXYZ(i * 2, red * taper, green * taper, blue * taper);
      colors.setXYZ(i * 2 + 1, red * taper, green * taper, blue * taper);
    }
    positions.needsUpdate = true;
    colors.needsUpdate = true;
    mesh.geometry.setDrawRange(0, (count - 1) * 6);
    mesh.visible = true;
  }

  /** Lay one ribbon trail per ball: the history of its recent positions, its
   * hue running hot with its speed, restarting wherever the court reset it
   * (ADR 0032). The pools grow on demand and hide their surplus. */
  #syncTrails(state: GameState): void {
    while (this.trails.length < state.balls.length) {
      const mesh = this.#trailMesh();
      this.trails.push(mesh);
      this.scene.add(mesh);
    }
    // The history is per ball index: with the field shrinking, the surplus
    // histories go, so a returning ball never streaks from a stale path.
    this.#trailHistory.length = state.balls.length;
    state.balls.forEach((ball, i) => {
      let history = this.#trailHistory[i];
      if (history === undefined) {
        history = [];
        this.#trailHistory[i] = history;
      }
      const last = history[history.length - 1];
      const gap =
        last === undefined ? Infinity : Math.hypot(ball.pos.x - last.x, ball.pos.y - last.y);
      if (gap > TRAIL_JUMP) {
        // A jump beyond reach is a new ball or a court reset: restart.
        history.length = 0;
      }
      if (history.length === 0 || gap > 0.02) {
        history.push({ x: ball.pos.x, y: ball.pos.y });
        if (history.length > TRAIL_SAMPLES) {
          history.splice(0, history.length - TRAIL_SAMPLES);
        }
      }
      const speed = Math.hypot(ball.vel.x, ball.vel.y);
      const heat = clamp01((speed - BALL_SPEED) / (MAX_BALL_SPEED - BALL_SPEED));
      this.#fillTrail(this.trails[i], history, mixColor(HEAT_COLD, HEAT_HOT, heat));
    });
    for (let i = state.balls.length; i < this.trails.length; i += 1) {
      this.trails[i].visible = false;
    }
  }

  /** The starfield beyond the backdrop (ADR 0032): a scatter of soft stars
   * just in front of the backdrop, so the court reads as a station deck in
   * space and not a void. */
  #starfield(): THREE.Points {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(STAR_COUNT * 3);
    for (let i = 0; i < STAR_COUNT; i += 1) {
      positions[i * 3] = (Math.random() * 2 - 1) * COURT_WIDTH * 1.15;
      positions[i * 3 + 1] = (Math.random() * 2 - 1) * COURT_HEIGHT * 1.35;
      positions[i * 3 + 2] = -BACKDROP_DISTANCE + 0.4;
    }
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      size: STAR_SIZE,
      map: this.#starTexture,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return new THREE.Points(geometry, material);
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
      // The grid map carries the deck's colour (ADR 0032); the material's own
      // colour stays white so the map reads true.
      new THREE.MeshStandardMaterial({ color: 0xffffff, map: this.#gridTexture, roughness: 0.95 }),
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
    // The trim (ADR 0032): a thin emissive strip along each wall's top edge —
    // the court's neon rim, the station's lit edge.
    const trimGeometry = new THREE.BoxGeometry(COURT_WIDTH + 2 * WALL_THICKNESS, 0.12, 0.12);
    const trimMaterial = new THREE.MeshStandardMaterial({
      color: TRIM_COLOR,
      emissive: TRIM_COLOR,
      emissiveIntensity: 0.9,
    });
    for (const sign of [-1, 1]) {
      const wall = new THREE.Mesh(geometry, material);
      wall.position.set(0, sign * (COURT_HEIGHT / 2 + WALL_THICKNESS / 2), WALL_HEIGHT / 2);
      wall.castShadow = true;
      group.add(wall);
      const trim = new THREE.Mesh(trimGeometry, trimMaterial);
      trim.position.set(0, sign * (COURT_HEIGHT / 2 + WALL_THICKNESS / 2), WALL_HEIGHT);
      group.add(trim);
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

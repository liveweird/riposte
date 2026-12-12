import type { CourtPoint, GameEvent } from "./events";

/** A fading point the scene draws — a particle. */
export interface CloudPoint {
  x: number;
  y: number;
  age: number;
  life: number;
}

/** An expanding shockwave ring the scene draws — a moment's area highlight:
 * the point's burst, the brick giving way, the ice landing, each rings the
 * court where it happened. */
export interface ShockRing {
  x: number;
  y: number;
  age: number;
  life: number;
  /** The ring's final radius, in court units: the area it highlights. */
  radius: number;
  /** The ring's hue. */
  color: number;
}

/** A particle: a cloud point with a velocity. */
interface Particle extends CloudPoint {
  vx: number;
  vy: number;
}

// Juice tuning (rendering-only choices; the sim knows none of this).
export const PARTICLE_MAX = 160;
export const RING_MAX = 8;
const PARTICLE_MIN_LIFE = 0.3;
const PARTICLE_LIFE_SPAN = 0.25;
const PADDLE_HIT_COUNT = 14;
const PADDLE_HIT_SPEED = 9;
const WALL_BOUNCE_COUNT = 8;
const WALL_BOUNCE_SPEED = 6;
const SCORE_COUNT = 30;
const SCORE_SPEED = 12;
const COLLECT_COUNT = 16;
const COLLECT_SPEED = 7;
const ICICLE_FIRE_COUNT = 12;
const ICICLE_FIRE_SPEED = 8;
const FREEZE_COUNT = 22;
const FREEZE_SPEED = 11;
const BRICK_BREAK_COUNT = 12;
const BRICK_BREAK_SPEED = 7;
const FIREBALL_COUNT = 24;
const FIREBALL_SPEED = 12;
// The fizzle: a spent shot's small, quiet puff — no ring, no shake.
const FIZZLE_COUNT = 8;
const FIZZLE_SPEED = 4;
// The shockwave rings: a point rings the court it left, a broken brick rings
// tight where it stood, the ice lands in a wide cold ring, and the fireball
// detonates in a hot one.
const SCORE_RING_RADIUS = 5;
const SCORE_RING_LIFE = 0.6;
const SCORE_RING_COLOR = 0xffcc66;
const BRICK_RING_RADIUS = 1.5;
const BRICK_RING_LIFE = 0.35;
const BRICK_RING_COLOR = 0xe0a184;
const FREEZE_RING_RADIUS = 2.6;
const FREEZE_RING_LIFE = 0.5;
const FREEZE_RING_COLOR = 0xa8d8f0;
const FIREBALL_RING_RADIUS = 2.7;
const FIREBALL_RING_LIFE = 0.5;
const FIREBALL_RING_COLOR = 0xff7733;
const SHAKE_DECAY = 3.2;
const PADDLE_HIT_SHAKE = 0.25;
const SCORE_SHAKE = 1;
const ICICLE_FIRE_SHAKE = 0.2;
const FREEZE_SHAKE = 0.5;
const FIREBALL_SHAKE = 0.55;

/**
 * The juice state: event particles, shockwave rings, and screen shake.
 *
 * Pure data advanced by an explicit `dt` — no three.js, no clock — so the
 * whole lifecycle is unit-testable; the scene reads it each frame to draw.
 * Particle velocities are random (decorative): the simulation remains the
 * single source of truth, and nothing here needs to replay.
 */
export class Effects {
  #particles: Particle[] = [];
  #rings: ShockRing[] = [];
  #shake = 0;

  /** Fire the juice for one derived event. */
  fire(event: GameEvent): void {
    switch (event.kind) {
      case "serve":
        // The serve is heard, not seen: the ball is already centred and the
        // ribbon trail restarts with the rally.
        break;
      case "paddle-hit":
        this.#burst(event.at, PADDLE_HIT_COUNT, PADDLE_HIT_SPEED);
        this.#addShake(PADDLE_HIT_SHAKE);
        break;
      case "wall-bounce":
        this.#burst(event.at, WALL_BOUNCE_COUNT, WALL_BOUNCE_SPEED);
        break;
      case "score":
        this.#burst(event.at, SCORE_COUNT, SCORE_SPEED);
        this.#ring(event.at, SCORE_RING_RADIUS, SCORE_RING_LIFE, SCORE_RING_COLOR);
        this.#addShake(SCORE_SHAKE);
        break;
      case "collected":
        // The spring itself: a burst where the power-up stood. No shake —
        // the court's moment, not the court's earthquake.
        this.#burst(event.at, COLLECT_COUNT, COLLECT_SPEED);
        break;
      case "icicle-fired":
        // The launch: a cold spray from the paddle's plane and a light jolt —
        // the shot leaving, not the court shaking.
        this.#burst(event.at, ICICLE_FIRE_COUNT, ICICLE_FIRE_SPEED);
        this.#addShake(ICICLE_FIRE_SHAKE);
        break;
      case "freeze-landed":
        // The impact: a hard frost burst, a wide cold ring, and a real shake
        // — a paddle locked in ice is the court's event, not a murmur.
        this.#burst(event.at, FREEZE_COUNT, FREEZE_SPEED);
        this.#ring(event.at, FREEZE_RING_RADIUS, FREEZE_RING_LIFE, FREEZE_RING_COLOR);
        this.#addShake(FREEZE_SHAKE);
        break;
      case "brick-broken":
        // The masonry giving way: a tight burst and a small ring where the
        // brick stood. No shake — the rally's rhythm, not its earthquake.
        this.#burst(event.at, BRICK_BREAK_COUNT, BRICK_BREAK_SPEED);
        this.#ring(event.at, BRICK_RING_RADIUS, BRICK_RING_LIFE, BRICK_RING_COLOR);
        break;
      case "fireball-landed":
        // The detonation: a hot burst, a wide fire ring, and a real shake —
        // the shot that won the point. The particles are one white cloud, so
        // the fire reads through the ring's color.
        this.#burst(event.at, FIREBALL_COUNT, FIREBALL_SPEED);
        this.#ring(event.at, FIREBALL_RING_RADIUS, FIREBALL_RING_LIFE, FIREBALL_RING_COLOR);
        this.#addShake(FIREBALL_SHAKE);
        break;
      case "projectile-missed":
        // The fizzle: a spent shot's small puff on the empty plane. No ring, no
        // shake — a dodge is a murmur, not a moment.
        this.#burst(event.at, FIZZLE_COUNT, FIZZLE_SPEED);
        break;
    }
  }

  /** Age and move the particles and rings, and decay the shake, by `dt`
   * seconds. */
  update(dt: number): void {
    for (const point of this.#particles) {
      point.age += dt;
      point.x += point.vx * dt;
      point.y += point.vy * dt;
    }
    this.#particles = this.#particles.filter((point) => point.age < point.life);
    for (const ring of this.#rings) {
      ring.age += dt;
    }
    this.#rings = this.#rings.filter((ring) => ring.age < ring.life);
    this.#shake = Math.max(0, this.#shake - SHAKE_DECAY * dt);
  }

  /** The live particles. */
  get particles(): readonly CloudPoint[] {
    return this.#particles;
  }

  /** The live shockwave rings. */
  get rings(): readonly ShockRing[] {
    return this.#rings;
  }

  /** Screen-shake magnitude: 0 (still) to 1 (maximum). */
  get shake(): number {
    return this.#shake;
  }

  #addShake(amount: number): void {
    this.#shake = Math.min(1, this.#shake + amount);
  }

  #burst(at: CourtPoint, count: number, speed: number): void {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const velocity = speed * (0.4 + 0.6 * Math.random());
      this.#particles.push({
        x: at.x,
        y: at.y,
        age: 0,
        life: PARTICLE_MIN_LIFE + Math.random() * PARTICLE_LIFE_SPAN,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity,
      });
    }
    if (this.#particles.length > PARTICLE_MAX) {
      this.#particles.splice(0, this.#particles.length - PARTICLE_MAX);
    }
  }

  #ring(at: CourtPoint, radius: number, life: number, color: number): void {
    this.#rings.push({ x: at.x, y: at.y, age: 0, life, radius, color });
    if (this.#rings.length > RING_MAX) {
      this.#rings.splice(0, this.#rings.length - RING_MAX);
    }
  }
}

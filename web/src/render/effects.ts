import type { CourtPoint, GameEvent } from "./events";

/** A fading point the scene draws — a trail sample or a particle. */
export interface CloudPoint {
  x: number;
  y: number;
  age: number;
  life: number;
}

/** A particle: a cloud point with a velocity. */
interface Particle extends CloudPoint {
  vx: number;
  vy: number;
}

// Juice tuning (rendering-only choices; the sim knows none of this).
export const TRAIL_MAX = 24;
export const PARTICLE_MAX = 160;
const TRAIL_LIFE = 0.35;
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
const SHAKE_DECAY = 3.2;
const PADDLE_HIT_SHAKE = 0.25;
const SCORE_SHAKE = 1;

/**
 * The juice state: ball trail, event particles, and screen shake.
 *
 * Pure data advanced by an explicit `dt` — no three.js, no clock — so the
 * whole lifecycle is unit-testable; the scene reads it each frame to draw.
 * Particle velocities are random (decorative): the simulation remains the
 * single source of truth, and nothing here needs to replay.
 */
export class Effects {
  #trail: CloudPoint[] = [];
  #particles: Particle[] = [];
  #shake = 0;

  /** Record the ball's position for the trail. */
  trackBall(x: number, y: number): void {
    this.#trail.push({ x, y, age: 0, life: TRAIL_LIFE });
    if (this.#trail.length > TRAIL_MAX) {
      this.#trail.shift();
    }
  }

  /** Fire the juice for one derived event. */
  fire(event: GameEvent): void {
    switch (event.kind) {
      case "serve":
        // The serve is heard, not seen: the ball is already centred and the
        // trail fades naturally during the hold.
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
        this.#addShake(SCORE_SHAKE);
        break;
      case "collected":
        // The spring itself: a burst where the power-up stood. No shake —
        // the court's moment, not the court's earthquake.
        this.#burst(event.at, COLLECT_COUNT, COLLECT_SPEED);
        break;
    }
  }

  /** Age and move the trail and particles, and decay the shake, by `dt` seconds. */
  update(dt: number): void {
    for (const point of this.#trail) {
      point.age += dt;
    }
    this.#trail = this.#trail.filter((point) => point.age < point.life);
    for (const point of this.#particles) {
      point.age += dt;
      point.x += point.vx * dt;
      point.y += point.vy * dt;
    }
    this.#particles = this.#particles.filter((point) => point.age < point.life);
    this.#shake = Math.max(0, this.#shake - SHAKE_DECAY * dt);
  }

  /** The trail samples, oldest first. */
  get trail(): readonly CloudPoint[] {
    return this.#trail;
  }

  /** The live particles. */
  get particles(): readonly CloudPoint[] {
    return this.#particles;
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
}

import { describe, expect, it } from "vitest";
import { Effects, PARTICLE_MAX, RING_MAX } from "./effects";
import type { GameEvent } from "./events";

const hit: GameEvent = { kind: "paddle-hit", side: "left", at: { x: 1.4, y: 9 } };
const bounce: GameEvent = { kind: "wall-bounce", at: { x: 16, y: 0.4 } };
const point: GameEvent = { kind: "score", scorer: "right", at: { x: 0, y: 9 } };
const collect: GameEvent = { kind: "collected", at: { x: 12, y: 6 } };
const icicleFired: GameEvent = { kind: "icicle-fired", at: { x: 1, y: 9 } };
const freezeLanded: GameEvent = { kind: "freeze-landed", side: "right", at: { x: 31, y: 9 } };
const brickBroken: GameEvent = { kind: "brick-broken", at: { x: 16, y: 6.25 } };
const fireballLanded: GameEvent = { kind: "fireball-landed", at: { x: 31, y: 9 } };
const projectileMissed: GameEvent = { kind: "projectile-missed", at: { x: 31, y: 9 } };

describe("Effects", () => {
  it("bursts particles and shakes on a paddle hit", () => {
    const effects = new Effects();
    effects.fire(hit);
    expect(effects.particles.length).toBeGreaterThan(0);
    expect(effects.shake).toBeGreaterThan(0);
  });

  it("bursts on a collected power-up, without shaking the court", () => {
    // The spring is the court's moment, not its earthquake.
    const effects = new Effects();
    effects.fire(collect);
    expect(effects.particles.length).toBeGreaterThan(0);
    for (const particle of effects.particles) {
      expect(particle.x).toBe(collect.at.x);
      expect(particle.y).toBe(collect.at.y);
    }
    expect(effects.shake).toBe(0);
  });

  it("spawns every particle at the event", () => {
    const effects = new Effects();
    effects.fire(bounce);
    for (const particle of effects.particles) {
      expect(particle.x).toBe(bounce.at.x);
      expect(particle.y).toBe(bounce.at.y);
    }
  });

  it("moves and retires particles", () => {
    const effects = new Effects();
    effects.fire(hit);
    const before = effects.particles.map((p) => `${p.x},${p.y}`);
    effects.update(0.1);
    const moved = effects.particles.some((p, i) => `${p.x},${p.y}` !== before[i]);
    expect(moved).toBe(true);
    effects.update(10); // every life is far shorter
    expect(effects.particles).toHaveLength(0);
  });

  it("caps the particle pool", () => {
    const effects = new Effects();
    for (let i = 0; i < 20; i += 1) {
      effects.fire(point);
    }
    expect(effects.particles.length).toBeLessThanOrEqual(PARTICLE_MAX);
  });

  it("decays the shake to stillness", () => {
    const effects = new Effects();
    effects.fire(point);
    expect(effects.shake).toBe(1);
    effects.update(1);
    expect(effects.shake).toBe(0);
  });

  it("bursts and jolts lightly when an icicle is fired", () => {
    const effects = new Effects();
    effects.fire(icicleFired);
    expect(effects.particles.length).toBeGreaterThan(0);
    expect(effects.shake).toBeGreaterThan(0);
  });

  it("bursts hard and shakes the court when a freeze lands, harder than a launch", () => {
    const freeze = new Effects();
    freeze.fire(freezeLanded);
    const launch = new Effects();
    launch.fire(icicleFired);
    expect(freeze.particles.length).toBeGreaterThan(0);
    expect(freeze.shake).toBeGreaterThan(launch.shake);
  });

  // --- The shockwave rings (ADR 0031) ---

  it("rings the court where a point was decided", () => {
    const effects = new Effects();
    effects.fire(point);
    expect(effects.rings).toHaveLength(1);
    expect(effects.rings[0].x).toBe(point.at.x);
    expect(effects.rings[0].y).toBe(point.at.y);
    expect(effects.rings[0].radius).toBeGreaterThan(0);
  });

  it("bursts and rings where a brick breaks, without shaking the court", () => {
    // The rally's rhythm, not its earthquake: the break is seen, not felt.
    const effects = new Effects();
    effects.fire(brickBroken);
    expect(effects.particles.length).toBeGreaterThan(0);
    expect(effects.rings).toHaveLength(1);
    expect(effects.rings[0].x).toBe(brickBroken.at.x);
    expect(effects.shake).toBe(0);
  });

  it("rings the point wider than the brick it covers", () => {
    const score = new Effects();
    score.fire(point);
    const brick = new Effects();
    brick.fire(brickBroken);
    expect(score.rings[0].radius).toBeGreaterThan(brick.rings[0].radius);
  });

  it("rings a cold ring where the freeze lands", () => {
    const effects = new Effects();
    effects.fire(freezeLanded);
    expect(effects.rings).toHaveLength(1);
    expect(effects.rings[0].x).toBe(freezeLanded.at.x);
  });

  it("ages rings out", () => {
    const effects = new Effects();
    effects.fire(point);
    expect(effects.rings).toHaveLength(1);
    effects.update(1); // every life is far shorter
    expect(effects.rings).toHaveLength(0);
  });

  it("caps the ring pool", () => {
    const effects = new Effects();
    for (let i = 0; i < 20; i += 1) {
      effects.fire(point);
    }
    expect(effects.rings.length).toBeLessThanOrEqual(RING_MAX);
  });

  // --- The shot must strike (ADR 0033): the detonation and the fizzle ---

  it("bursts, rings in fire, and shakes the court when a fireball lands", () => {
    const effects = new Effects();
    effects.fire(fireballLanded);
    expect(effects.particles.length).toBeGreaterThan(0);
    expect(effects.rings).toHaveLength(1);
    expect(effects.rings[0].x).toBe(fireballLanded.at.x);
    expect(effects.rings[0].y).toBe(fireballLanded.at.y);
    expect(effects.shake).toBeGreaterThan(0);
  });

  it("puffs a small fizzle when a shot spends itself, without ringing or shaking", () => {
    // A dodge is a murmur: a quiet puff, no ring, no shake.
    const effects = new Effects();
    effects.fire(projectileMissed);
    expect(effects.particles.length).toBeGreaterThan(0);
    expect(effects.rings).toHaveLength(0);
    expect(effects.shake).toBe(0);
  });

  it("puffs the fizzle smaller than the fireball's detonation", () => {
    const landed = new Effects();
    landed.fire(fireballLanded);
    const missed = new Effects();
    missed.fire(projectileMissed);
    expect(missed.particles.length).toBeLessThan(landed.particles.length);
  });
});

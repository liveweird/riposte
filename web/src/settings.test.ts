import { describe, expect, it } from "vitest";
import {
  BALL_SPEED,
  BRICK_CAP,
  BRICK_GHOST_TICKS,
  BRICK_WAVE_TICKS,
  EFFECT_TICKS,
  MAGNET_FORCE,
  MAGNET_RANGE,
  MAX_BALL_SPEED,
  MAX_POWER_UPS,
  POWERUP_LIFETIME_TICKS,
  SERVE_DELAY_TICKS,
  SPAWN_MAX_TICKS,
  SPAWN_MIN_TICKS,
  SPEED_INCREMENT,
  SPIN_STRENGTH_DEFAULT,
  TOXIC_LIFETIME_TICKS,
  WINNING_SCORE,
} from "./constants";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, toConfig } from "./settings";

describe("toConfig", () => {
  it("maps the defaults to the rules the court always played", () => {
    const config = toConfig(DEFAULT_SETTINGS);
    expect(config.winning_score).toBe(WINNING_SCORE);
    expect(config.ball_speed).toBe(BALL_SPEED);
    expect(config.speed_increment).toBe(SPEED_INCREMENT);
    expect(config.max_ball_speed).toBe(MAX_BALL_SPEED);
    expect(config.serve_delay_ticks).toBe(SERVE_DELAY_TICKS);
    expect(config.spawn_min_ticks).toBe(SPAWN_MIN_TICKS);
    expect(config.spawn_max_ticks).toBe(SPAWN_MAX_TICKS);
    expect(config.max_power_ups).toBe(MAX_POWER_UPS);
    expect(config.power_up_lifetime_ticks).toBe(POWERUP_LIFETIME_TICKS);
    expect(config.effect_ticks).toBe(EFFECT_TICKS);
    expect(config.toxic_lifetime_ticks).toBe(TOXIC_LIFETIME_TICKS);
    expect(config.spin_strength).toBe(SPIN_STRENGTH_DEFAULT);
    expect(config.magnet_range).toBe(MAGNET_RANGE);
    expect(config.magnet_force).toBe(MAGNET_FORCE);
    expect(config.brick_wave_ticks).toBe(BRICK_WAVE_TICKS);
    expect(config.brick_cap).toBe(BRICK_CAP);
    expect(config.brick_ghost_ticks).toBe(BRICK_GHOST_TICKS);
  });

  it("scales the spawn window with the drop frequency", () => {
    const relaxed = toConfig({ ...DEFAULT_SETTINGS, frequency: "relaxed" });
    const frantic = toConfig({ ...DEFAULT_SETTINGS, frequency: "frantic" });
    expect(relaxed.spawn_min_ticks).toBeGreaterThan(SPAWN_MIN_TICKS);
    expect(relaxed.spawn_max_ticks).toBeGreaterThan(SPAWN_MAX_TICKS);
    expect(frantic.spawn_max_ticks).toBeLessThan(SPAWN_MAX_TICKS);
    // The window never reverses, whatever the scale.
    expect(frantic.spawn_max_ticks).toBeGreaterThan(frantic.spawn_min_ticks);
  });

  it("folds absurd values into the same bounds the core sanitises to", () => {
    const config = toConfig({
      winning_score: -5,
      ball_speed: 999,
      speed_increment: -1,
      frequency: "normal",
      effect_seconds: 0,
      max_power_ups: 0,
      spin_strength: 9,
      magnet_range: -5,
      magnet_force: -1,
      brick_wave_ticks: 0,
      brick_cap: 999,
      brick_ghost_ticks: 99_999,
    });
    expect(config.winning_score).toBe(1);
    expect(config.ball_speed).toBe(100);
    expect(config.speed_increment).toBe(0);
    expect(config.effect_ticks).toBe(1);
    expect(config.max_power_ups).toBe(1);
    expect(config.spin_strength).toBe(2);
    expect(config.magnet_range).toBe(0);
    expect(config.magnet_force).toBe(0);
    expect(config.brick_wave_ticks).toBe(1);
    expect(config.brick_cap).toBe(32);
    expect(config.brick_ghost_ticks).toBe(600);
  });

  it("survives a hand-edited frequency", () => {
    // localStorage is hand-editable: a bogus frequency must not wedge the
    // config, it falls back to the normal window.
    const config = toConfig({
      ...DEFAULT_SETTINGS,
      frequency: "bogus" as unknown as typeof DEFAULT_SETTINGS.frequency,
    });
    expect(config.spawn_min_ticks).toBe(SPAWN_MIN_TICKS);
    expect(config.spawn_max_ticks).toBe(SPAWN_MAX_TICKS);
  });
});

describe("loadSettings", () => {
  it("falls back to the defaults when storage is unavailable", () => {
    // The test host has no browser storage: the guard must hold, and the
    // defaults must come through whole.
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    // Saving without storage is a no-op, never a throw.
    expect(() => saveSettings(DEFAULT_SETTINGS)).not.toThrow();
  });
});

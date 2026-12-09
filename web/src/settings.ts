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
  TICK_RATE,
  TOXIC_LIFETIME_TICKS,
  WINNING_SCORE,
} from "./constants";
import type { MatchConfig } from "./protocol";

// The settings the player can tune (ADR 0014). Everything the court bends is
// a knob here; everything else keeps its default. The values derive from the
// generated constants — Tenet 1: nothing hand-mirrored — and fold into the
// same playable bounds the core sanitises to, so a hand-edited or
// half-remembered setting can never wedge a match.

/** How often power-ups fall, as a scale on the default spawn window. */
const FREQUENCY_SCALES = { relaxed: 1.5, normal: 1, frantic: 0.4 } as const;

/** The drop frequency the player can pick. */
export type Frequency = keyof typeof FREQUENCY_SCALES;

/** The rules the player can tune; everything else keeps its default. */
export interface Settings {
  /** Points required to win the match. */
  winning_score: number;
  /** Initial ball speed, in court units per second. */
  ball_speed: number;
  /** Speed added to the ball on every paddle hit. */
  speed_increment: number;
  /** How often power-ups fall. */
  frequency: Frequency;
  /** How long a paddle effect lasts, in seconds. */
  effect_seconds: number;
  /** The most power-ups on the court at once. */
  max_power_ups: number;
  /** How hard a moving paddle spins the ball (ADR 0019). */
  spin_strength: number;
  /** How far a magnet's field reaches, in court units (ADR 0025). */
  magnet_range: number;
  /** How hard a magnet's field bends the ball (ADR 0025). */
  magnet_force: number;
  /** Ticks between brick waves (ADR 0026). */
  brick_wave_ticks: number;
  /** The most bricks standing at once (ADR 0026). */
  brick_cap: number;
  /** Ticks a brick ghosts before it solidifies (ADR 0026). */
  brick_ghost_ticks: number;
}

/** The defaults: the rules the game has always played with, straight from
 * the generated constants. */
export const DEFAULT_SETTINGS: Settings = {
  winning_score: WINNING_SCORE,
  ball_speed: BALL_SPEED,
  speed_increment: SPEED_INCREMENT,
  frequency: "normal",
  effect_seconds: EFFECT_TICKS / TICK_RATE,
  max_power_ups: MAX_POWER_UPS,
  spin_strength: SPIN_STRENGTH_DEFAULT,
  magnet_range: MAGNET_RANGE,
  magnet_force: MAGNET_FORCE,
  brick_wave_ticks: BRICK_WAVE_TICKS,
  brick_cap: BRICK_CAP,
  brick_ghost_ticks: BRICK_GHOST_TICKS,
};

/** The localStorage key holding the settings. */
const SETTINGS_KEY = "riposte.settings";

/**
 * The rules a match is played with, derived from the settings. Knobs the
 * player does not tune keep their defaults, and absurd values fold into the
 * playable bounds — the same ones the core sanitises to.
 */
export function toConfig(settings: Settings): MatchConfig {
  const scale = FREQUENCY_SCALES[settings.frequency] ?? FREQUENCY_SCALES.normal;
  const spawnMinTicks = Math.max(1, Math.round(SPAWN_MIN_TICKS * scale));
  const spawnMaxTicks = Math.max(spawnMinTicks + 1, Math.round(SPAWN_MAX_TICKS * scale));
  return {
    winning_score: clampInteger(settings.winning_score, 1, 99),
    ball_speed: clamp(settings.ball_speed, 1, 100),
    speed_increment: clamp(settings.speed_increment, 0, 10),
    max_ball_speed: MAX_BALL_SPEED,
    serve_delay_ticks: SERVE_DELAY_TICKS,
    spawn_min_ticks: spawnMinTicks,
    spawn_max_ticks: spawnMaxTicks,
    max_power_ups: clampInteger(settings.max_power_ups, 1, 16),
    power_up_lifetime_ticks: POWERUP_LIFETIME_TICKS,
    effect_ticks: Math.max(1, Math.round(settings.effect_seconds * TICK_RATE)),
    toxic_lifetime_ticks: TOXIC_LIFETIME_TICKS,
    spin_strength: clamp(settings.spin_strength, 0, 2),
    magnet_range: clamp(settings.magnet_range, 0, 32),
    magnet_force: clamp(settings.magnet_force, 0, 100),
    brick_wave_ticks: clampInteger(settings.brick_wave_ticks, 1, 3600),
    brick_cap: clampInteger(settings.brick_cap, 0, 32),
    brick_ghost_ticks: clampInteger(settings.brick_ghost_ticks, 0, 600),
  };
}

/** The settings as persisted between visits; missing or malformed storage
 * falls back to the defaults. */
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw === null) {
      return DEFAULT_SETTINGS;
    }
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    // No storage (a private window, a non-browser host): the defaults hold.
    return DEFAULT_SETTINGS;
  }
}

/** Persist the settings between visits. */
export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be full or blocked; the settings still apply this visit.
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampInteger(value: number, min: number, max: number): number {
  return Math.round(clamp(value, min, max));
}

import type { GameEvent } from "../render/events";

/** A synthesised voice: everything the engine needs to play one sound. */
export interface Voice {
  /** Oscillator waveform. */
  wave: OscillatorType;
  /** Start frequency, in hertz. */
  freq: number;
  /** End frequency of the glide; omitted for a steady tone. */
  glide?: number;
  /** How long the sound lasts, in seconds. */
  duration: number;
  /** Peak loudness, 0 to 1. */
  gain: number;
}

// Voice tuning (rendering-only choices; the sim knows none of this). The
// soundscape is deliberately small: one voice per event, no assets.
const SERVE: Voice = { wave: "sine", freq: 240, glide: 480, duration: 0.14, gain: 0.2 };
const PADDLE_HIT: Voice = { wave: "triangle", freq: 190, glide: 130, duration: 0.1, gain: 0.5 };
const WALL_BOUNCE: Voice = { wave: "sine", freq: 540, duration: 0.05, gain: 0.3 };
const SCORE: Voice = { wave: "triangle", freq: 330, glide: 660, duration: 0.4, gain: 0.45 };
// The spring: a quick rising chirp — the court handing something over.
const COLLECT: Voice = { wave: "sine", freq: 440, glide: 880, duration: 0.12, gain: 0.3 };
// The icicle leaving: a bright crystalline thwip, high and quick.
const ICICLE_FIRE: Voice = { wave: "sine", freq: 1100, glide: 1700, duration: 0.1, gain: 0.3 };
// The freeze landing: a cold descending crack — the paddle icing over.
const FREEZE_LAND: Voice = { wave: "triangle", freq: 320, glide: 110, duration: 0.28, gain: 0.45 };
// The brick giving way: a soft, low descent — masonry settling rather than
// cracking. Kept ambient and mild (sine, well under the rally's voices) so the
// bricks' texture never grates, however many fall in a wave.
const BRICK_BREAK: Voice = { wave: "sine", freq: 300, glide: 160, duration: 0.2, gain: 0.1 };
// The spent shot: a soft, quiet fizzle as a projectile finds the plane empty.
// Deliberately the softest voice in the set — a dodge is a murmur.
const FIZZLE: Voice = { wave: "sine", freq: 260, glide: 180, duration: 0.12, gain: 0.12 };

/**
 * The voice for one derived event, or `null` when the event is silent.
 *
 * Pure data — the switch is exhaustive, so a new event kind cannot slip
 * through unsounded — and free of the Web Audio API, which keeps the mapping
 * unit-testable; the engine that schedules the voices is the thin shell. A
 * `null` voice is deliberate: the fireball's landing rides the score chime
 * (a point is already the loudest moment), so it adds no sound of its own.
 */
export function voiceFor(event: GameEvent): Voice | null {
  switch (event.kind) {
    case "serve":
      return SERVE;
    case "paddle-hit":
      return PADDLE_HIT;
    case "wall-bounce":
      return WALL_BOUNCE;
    case "score":
      return SCORE;
    case "collected":
      return COLLECT;
    case "icicle-fired":
      return ICICLE_FIRE;
    case "freeze-landed":
      return FREEZE_LAND;
    case "brick-broken":
      return BRICK_BREAK;
    case "projectile-missed":
      return FIZZLE;
    case "fireball-landed":
      // Silent: the score chime already carries the moment.
      return null;
  }
}

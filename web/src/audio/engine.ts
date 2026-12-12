import type { GameEvent } from "../render/events";
import { type Voice, voiceFor } from "./voices";

/**
 * The audio shell: synthesises one voice per event with the Web Audio API.
 *
 * Thin like the GL shell — everything with logic (which event sounds like
 * what) lives in the tested `voices.ts`. The audio context can only start
 * after a user gesture, so {@link unlock} is wired to the first click or
 * keypress; until then, or while muted, {@link play} is a no-op.
 */
export class AudioEngine {
  #ctx: AudioContext | null = null;
  #muted = false;

  /** Create or resume the audio context; call from a user gesture. */
  unlock(): void {
    if (this.#ctx === null) {
      this.#ctx = new AudioContext();
    }
    if (this.#ctx.state === "suspended") {
      void this.#ctx.resume();
    }
  }

  /** Whether sound is muted. */
  get muted(): boolean {
    return this.#muted;
  }

  set muted(value: boolean) {
    this.#muted = value;
  }

  /** Play the voices for one frame's events; a no-op when muted or locked. */
  play(events: readonly GameEvent[]): void {
    if (this.#muted || this.#ctx === null || this.#ctx.state !== "running") {
      return;
    }
    for (const event of events) {
      const voice = voiceFor(event);
      if (voice === null) {
        continue; // silent by design (the fireball landing rides the score)
      }
      this.#schedule(voice);
    }
  }

  #schedule(voice: Voice): void {
    const ctx = this.#ctx;
    if (ctx === null) {
      return;
    }
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = voice.wave;
    osc.frequency.setValueAtTime(voice.freq, t);
    if (voice.glide !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(voice.glide, t + voice.duration);
    }
    // A quick attack and an exponential fade — a click-free envelope.
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(voice.gain, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + voice.duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + voice.duration + 0.02);
  }
}

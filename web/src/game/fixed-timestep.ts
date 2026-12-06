import { TICK_RATE } from "../constants";

const TICK_MS = 1000 / TICK_RATE;
// Cap catch-up after a stalled frame (e.g. a backgrounded tab) so one
// animation frame can never run thousands of ticks.
const MAX_TICKS_PER_FRAME = 8;

/**
 * Steps a callback at the core's fixed tick rate, independent of the frame
 * rate.
 *
 * Wall-clock time is accumulated and the callback runs as many whole ticks as
 * fit; catch-up is capped and any unaffordable backlog is dropped, so one slow
 * frame can never run thousands of ticks. Shared by the hotseat and online
 * matches so the timestep logic lives in exactly one place.
 */
export class FixedTimestep {
  #running = false;
  #lastMs = 0;
  #carryMs = 0;

  /** Start (or restart) the clock at wall-clock `nowMs`. */
  start(nowMs: number): void {
    this.#running = true;
    this.#lastMs = nowMs;
    this.#carryMs = 0;
  }

  /** Stop the clock; it will not step until started again. */
  stop(): void {
    this.#running = false;
  }

  /** Run `step` as many whole ticks as fit between the last step and `nowMs`. */
  advance(nowMs: number, step: () => void): void {
    if (!this.#running) {
      return;
    }
    this.#carryMs += nowMs - this.#lastMs;
    this.#lastMs = nowMs;
    let ticks = 0;
    while (this.#carryMs >= TICK_MS && ticks < MAX_TICKS_PER_FRAME) {
      step();
      this.#carryMs -= TICK_MS;
      ticks += 1;
    }
    if (this.#carryMs >= TICK_MS) {
      // Fell too far behind to catch up; drop the backlog.
      this.#carryMs = 0;
    }
  }
}

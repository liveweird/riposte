import { KeyTracker, type PaddleIntent } from "./keys";

// Two humans share one keyboard: W/S for the left paddle, arrows for the
// right. Each player's action button (ADR 0020) sits by their movement keys —
// the outer shift each hand rests on — so neither reach crosses the other.
const LEFT_UP = new Set(["KeyW"]);
const LEFT_DOWN = new Set(["KeyS"]);
const LEFT_ACTION = new Set(["ShiftLeft"]);
const RIGHT_UP = new Set(["ArrowUp"]);
const RIGHT_DOWN = new Set(["ArrowDown"]);
const RIGHT_ACTION = new Set(["ShiftRight"]);

/**
 * Reads both paddles' intent from one keyboard (hotseat mode).
 *
 * The fixed-timestep loop polls {@link left} and {@link right} each tick
 * rather than receiving events, so this class only tracks key state.
 */
export class HotseatKeyboard {
  #left = new KeyTracker(LEFT_UP, LEFT_DOWN, LEFT_ACTION);
  #right = new KeyTracker(RIGHT_UP, RIGHT_DOWN, RIGHT_ACTION);

  /** The left paddle's current intent. */
  get left(): PaddleIntent {
    return this.#left.intent;
  }

  /** The right paddle's current intent. */
  get right(): PaddleIntent {
    return this.#right.intent;
  }

  /** Start listening; returns a function that stops listening. */
  attach(): () => void {
    const onKeyDown = (event: KeyboardEvent) => this.#track(event, true);
    const onKeyUp = (event: KeyboardEvent) => this.#track(event, false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }

  #track(event: KeyboardEvent, pressed: boolean): void {
    if (event.repeat) {
      return;
    }
    // Consume our keys so the page never scrolls mid-rally.
    if (this.#left.handles(event.code) || this.#right.handles(event.code)) {
      event.preventDefault();
    }
    this.#left.track(event.code, pressed);
    this.#right.track(event.code, pressed);
  }
}

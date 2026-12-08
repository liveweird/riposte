import { KeyTracker, type PaddleIntent } from "./keys";

const UP_KEYS = new Set(["ArrowUp", "KeyW"]);
const DOWN_KEYS = new Set(["ArrowDown", "KeyS"]);
// The action button spends a held usable buff (ADR 0020).
const ACTION_KEYS = new Set(["Space"]);

/** Emits the player's up/down/action intent whenever a control key changes. */
export class KeyboardInput {
  #tracker = new KeyTracker(UP_KEYS, DOWN_KEYS, ACTION_KEYS);
  #emit: ((intent: PaddleIntent) => void) | null = null;

  /** Start listening; returns a function that stops listening. */
  attach(emit: (intent: PaddleIntent) => void): () => void {
    this.#emit = emit;
    const onKeyDown = (event: KeyboardEvent) => this.#track(event, true);
    const onKeyUp = (event: KeyboardEvent) => this.#track(event, false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      this.#emit = null;
    };
  }

  #track(event: KeyboardEvent, pressed: boolean): void {
    if (event.repeat) {
      return;
    }
    // Consume our keys so the page never scrolls mid-rally.
    if (this.#tracker.handles(event.code)) {
      event.preventDefault();
    }
    if (this.#tracker.track(event.code, pressed) && this.#emit !== null) {
      this.#emit(this.#tracker.intent);
    }
  }
}

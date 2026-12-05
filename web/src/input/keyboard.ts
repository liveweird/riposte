const UP_KEYS = new Set(["ArrowUp", "KeyW"]);
const DOWN_KEYS = new Set(["ArrowDown", "KeyS"]);

/** Emits the player's up/down intent whenever a control key changes. */
export class KeyboardInput {
  #up = false;
  #down = false;
  #emit: ((up: boolean, down: boolean) => void) | null = null;

  /** Start listening; returns a function that stops listening. */
  attach(emit: (up: boolean, down: boolean) => void): () => void {
    this.#emit = emit;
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
    let changed = false;
    if (UP_KEYS.has(event.code)) {
      this.#up = pressed;
      changed = true;
    } else if (DOWN_KEYS.has(event.code)) {
      this.#down = pressed;
      changed = true;
    }
    if (changed) {
      this.#emit?.(this.#up, this.#down);
    }
  }
}

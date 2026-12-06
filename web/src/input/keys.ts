/** Up/down intent for a single paddle. */
export interface PaddleIntent {
  up: boolean;
  down: boolean;
}

/**
 * Tracks the held state of one paddle's control keys.
 *
 * Shared by the single-paddle (online) and two-paddle (hotseat) keyboards so
 * key handling lives in exactly one place.
 */
export class KeyTracker {
  readonly #upKeys: ReadonlySet<string>;
  readonly #downKeys: ReadonlySet<string>;
  #up = false;
  #down = false;

  constructor(upKeys: ReadonlySet<string>, downKeys: ReadonlySet<string>) {
    this.#upKeys = upKeys;
    this.#downKeys = downKeys;
  }

  /** The paddle's current intent. */
  get intent(): PaddleIntent {
    return { up: this.#up, down: this.#down };
  }

  /** Whether `code` is one of this paddle's control keys. */
  handles(code: string): boolean {
    return this.#upKeys.has(code) || this.#downKeys.has(code);
  }

  /** Apply a key state; returns `true` when the intent changed. */
  track(code: string, pressed: boolean): boolean {
    if (this.#upKeys.has(code)) {
      if (this.#up === pressed) {
        return false;
      }
      this.#up = pressed;
      return true;
    }
    if (this.#downKeys.has(code)) {
      if (this.#down === pressed) {
        return false;
      }
      this.#down = pressed;
      return true;
    }
    return false;
  }
}

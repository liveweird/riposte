/** Up/down/action intent for a single paddle. */
export interface PaddleIntent {
  up: boolean;
  down: boolean;
  /** The action button: spend a held usable buff. The sim acts on its press
   * edge, so this is the held state, not a pulse (ADR 0020). */
  action: boolean;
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
  readonly #actionKeys: ReadonlySet<string>;
  #up = false;
  #down = false;
  #action = false;

  constructor(
    upKeys: ReadonlySet<string>,
    downKeys: ReadonlySet<string>,
    actionKeys: ReadonlySet<string>,
  ) {
    this.#upKeys = upKeys;
    this.#downKeys = downKeys;
    this.#actionKeys = actionKeys;
  }

  /** The paddle's current intent. */
  get intent(): PaddleIntent {
    return { up: this.#up, down: this.#down, action: this.#action };
  }

  /** Whether `code` is one of this paddle's control keys. */
  handles(code: string): boolean {
    return this.#upKeys.has(code) || this.#downKeys.has(code) || this.#actionKeys.has(code);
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
    if (this.#actionKeys.has(code)) {
      if (this.#action === pressed) {
        return false;
      }
      this.#action = pressed;
      return true;
    }
    return false;
  }
}

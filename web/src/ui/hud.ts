import type { BuffKind, GameState, Score } from "../protocol";

/** Which session is driving the game: the server (online) or the browser. */
export type Mode = "online" | "hotseat" | "cpu";

/** One glyph per banked buff, so the inventory reads at a glance (ADR 0020). */
const BUFF_ICONS: Record<BuffKind, string> = {
  freeze: "❄",
  rapid: "⚡",
  shield: "🛡",
  nitro: "💨",
  fireball: "🔥",
};

/**
 * The on-screen HUD: score, player indicator, banked-buff inventory, and match
 * status line.
 *
 * DOM-based rather than 3D text so it stays crisp and independent of the
 * renderer. Every setter is idempotent, so the frame loop can call them
 * unconditionally without thrashing the DOM.
 */
export class Hud {
  #score: HTMLElement;
  #indicator: HTMLElement;
  #buffs: HTMLElement;
  #status: HTMLElement;
  #version: HTMLElement;
  #lastScore: Score | null = null;
  #lastBuffs: string | null = null;
  #lastStatus: string | null = null;

  constructor() {
    const score = document.querySelector<HTMLElement>("#hud-score");
    const indicator = document.querySelector<HTMLElement>("#hud-info");
    const buffs = document.querySelector<HTMLElement>("#hud-buffs");
    const status = document.querySelector<HTMLElement>("#hud-status");
    const version = document.querySelector<HTMLElement>("#hud-version");
    if (!score || !indicator || !buffs || !status || !version) {
      throw new Error("HUD elements not found");
    }
    this.#score = score;
    this.#indicator = indicator;
    this.#buffs = buffs;
    this.#status = status;
    this.#version = version;
    // The build version never changes, so it is written once (ADR 0012 keeps
    // the version the single source of truth: this is the package's own).
    this.#version.textContent = `v${__APP_VERSION__}`;
  }

  /** Set the player indicator for the active mode. */
  setMode(mode: Mode, playerId: number | null): void {
    if (mode === "online") {
      // The server identifies players by paddle slot (0-based).
      this.#indicator.textContent =
        playerId === null ? "Connecting…" : `You are player ${playerId + 1}`;
    } else if (mode === "hotseat") {
      this.#indicator.textContent = "Hotseat — P1: W/S · P2: ↑/↓";
    } else {
      this.#indicator.textContent = "vs CPU — W/S or ↑/↓";
    }
  }

  /** Show a transient status line (waiting, winner, errors); `null` hides it. */
  setStatus(text: string | null): void {
    if (text === this.#lastStatus) {
      return;
    }
    this.#status.textContent = text ?? "";
    this.#status.hidden = text === null;
    this.#lastStatus = text;
  }

  /** Refresh score and status line from the latest game state. */
  update(state: GameState | null): void {
    if (state === null) {
      return;
    }
    const changed =
      this.#lastScore !== null &&
      (this.#lastScore.left !== state.score.left || this.#lastScore.right !== state.score.right);
    if (changed || this.#lastScore === null) {
      this.#score.textContent = `${state.score.left} — ${state.score.right}`;
      this.#lastScore = { left: state.score.left, right: state.score.right };
      if (changed) {
        // The score pops when it changes (ADR 0009).
        this.#score.animate(
          [{ transform: "scale(1)" }, { transform: "scale(1.35)" }, { transform: "scale(1)" }],
          { duration: 300, easing: "ease-out" },
        );
      }
    }
    if (state.status === "Finished") {
      const winner = state.score.left > state.score.right ? 1 : 2;
      this.setStatus(`Player ${winner} wins`);
    } else {
      // The lobby panel owns the waiting story (ADR 0015); the status line
      // stays for errors and the winner, so a refusal is never clobbered.
      this.setStatus(null);
    }
    this.#syncBuffs(state);
  }

  /** Show each player's banked buffs, hidden while both inventories are empty
   * so the HUD stays clean until the first buff is caught (ADR 0020). */
  #syncBuffs(state: GameState): void {
    const empty = state.left_paddle.buffs.length === 0 && state.right_paddle.buffs.length === 0;
    this.#buffs.hidden = empty;
    if (empty) {
      this.#lastBuffs = null;
      return;
    }
    const text = `P1 ${this.#buffIcons(state.left_paddle.buffs)} · P2 ${this.#buffIcons(
      state.right_paddle.buffs,
    )}`;
    if (text !== this.#lastBuffs) {
      this.#buffs.textContent = text;
      this.#lastBuffs = text;
    }
  }

  /** One glyph per banked buff; a dash marks an empty inventory. */
  #buffIcons(buffs: BuffKind[]): string {
    return buffs.length === 0 ? "—" : buffs.map((buff) => BUFF_ICONS[buff]).join("");
  }
}

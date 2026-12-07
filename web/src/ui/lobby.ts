import type { Lobby as LobbyState } from "../net/connection";

/** What the player asks the lobby panel to do. */
export interface LobbyActions {
  /** The player asked to host a room with their chosen rules. */
  create(): void;
  /** The player asked to join the room carrying this code. */
  join(code: string): void;
  /** The player marked their paddle ready — or not. */
  ready(ready: boolean): void;
}

/**
 * The online lobby panel (ADR 0015): create a room or join one with its
 * code, then mark ready and play.
 *
 * DOM-based like the HUD, so it stays crisp and independent of the renderer.
 * Every setter is idempotent, so the frame loop and the message handlers can
 * call them unconditionally without thrashing the DOM.
 */
export class Lobby {
  #panel: HTMLElement;
  #ask: HTMLElement;
  #lobby: HTMLElement;
  #code: HTMLElement;
  #players: HTMLElement;
  #readyButton: HTMLButtonElement;
  #playerId: number | null = null;
  #ready = false;

  constructor(actions: LobbyActions) {
    const panel = document.querySelector<HTMLElement>("#online");
    const ask = document.querySelector<HTMLElement>("#online-ask");
    const lobby = document.querySelector<HTMLElement>("#online-lobby");
    const code = document.querySelector<HTMLElement>("#lobby-code strong");
    const players = document.querySelector<HTMLElement>("#lobby-players");
    const readyButton = document.querySelector<HTMLButtonElement>("#lobby-ready");
    const codeInput = document.querySelector<HTMLInputElement>("#room-code");
    const createButton = document.querySelector<HTMLButtonElement>("#create-room");
    const joinButton = document.querySelector<HTMLButtonElement>("#join-room");
    if (
      !panel ||
      !ask ||
      !lobby ||
      !code ||
      !players ||
      !readyButton ||
      !codeInput ||
      !createButton ||
      !joinButton
    ) {
      throw new Error("lobby elements not found");
    }
    this.#panel = panel;
    this.#ask = ask;
    this.#lobby = lobby;
    this.#code = code;
    this.#players = players;
    this.#readyButton = readyButton;
    createButton.addEventListener("click", () => actions.create());
    joinButton.addEventListener("click", () => actions.join(readCode(codeInput)));
    // Enter in the code box is the join ask.
    codeInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        actions.join(readCode(codeInput));
      }
    });
    readyButton.addEventListener("click", () => {
      this.#ready = !this.#ready;
      this.#paintReady();
      actions.ready(this.#ready);
    });
  }

  /** Show the ask row: create a room, or join one with its code. */
  showAsk(): void {
    this.#panel.hidden = false;
    this.#ask.hidden = false;
    this.#lobby.hidden = true;
    this.#playerId = null;
    this.#setReady(false);
  }

  /** Show the lobby row for a seated room: its code, and the ready button. */
  showRoom(code: string, playerId: number): void {
    this.#panel.hidden = false;
    this.#ask.hidden = true;
    this.#lobby.hidden = false;
    this.#code.textContent = code;
    this.#playerId = playerId;
    // A freshly seated (or rematched) room starts unready.
    this.#setReady(false);
  }

  /** Refresh the lobby from the server's latest word on it. */
  update(lobby: LobbyState): void {
    if (this.#playerId === null) {
      return;
    }
    const opponentReady = this.#playerId === 0 ? lobby.guest_ready : lobby.host_ready;
    let line: string;
    if (lobby.host_connected && lobby.guest_connected) {
      line = opponentReady
        ? "Both players are in — your opponent is ready"
        : "Both players are in — mark ready to start";
    } else if (lobby.host_connected) {
      line = "Waiting for player 2…";
    } else if (lobby.guest_connected) {
      line = "Waiting for player 1…";
    } else {
      line = "The room went quiet — waiting for a player…";
    }
    if (line !== this.#players.textContent) {
      this.#players.textContent = line;
    }
  }

  /** Hide the panel: the match is under way (or the mode changed). */
  hide(): void {
    this.#panel.hidden = true;
  }

  /** Paint the ready button's label and accessibility state. */
  #paintReady(): void {
    this.#readyButton.textContent = this.#ready ? "Not ready" : "Ready up";
    this.#readyButton.classList.toggle("ready", this.#ready);
    this.#readyButton.setAttribute("aria-pressed", String(this.#ready));
  }

  /** Set the ready state without asking the server (seating, rematch). */
  #setReady(ready: boolean): void {
    this.#ready = ready;
    this.#paintReady();
  }
}

/** The code as typed, folded to the room alphabet's case. */
function readCode(input: HTMLInputElement): string {
  return input.value.trim().toUpperCase();
}

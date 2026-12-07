import type { ClientMessage, Difficulty, GameState, MatchConfig, ServerMessage } from "../protocol";

/** Callbacks invoked as server messages arrive. */
export interface ConnectionHandlers {
  onWelcome(playerId: number): void;
  onSnapshot(state: GameState): void;
  /** The server refused something; `message` is human-readable. */
  onError(message: string): void;
}

/** Thin WebSocket client for the authoritative server. */
export class Connection {
  #socket: WebSocket | null = null;
  #handlers: ConnectionHandlers | null = null;

  /** Connect to the game endpoint. Same-origin; Vite proxies it in dev. */
  connect(handlers: ConnectionHandlers): void {
    this.#handlers = handlers;
    const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${scheme}//${window.location.host}/ws`;
    const socket = new WebSocket(url);
    socket.onmessage = (event) => {
      this.#dispatch(JSON.parse(event.data as string) as ServerMessage);
    };
    this.#socket = socket;
  }

  /** Send this tick's input for the player we control. */
  sendInput(up: boolean, down: boolean): void {
    const message: ClientMessage = { type: "input", up, down };
    this.#socket?.send(JSON.stringify(message));
  }

  /** Ask to play against the CPU at the given difficulty, with the chosen
   * rules (ADR 0014). */
  sendJoinCpu(difficulty: Difficulty, config: MatchConfig): void {
    const message: ClientMessage = { type: "join_cpu", difficulty, config };
    this.#socket?.send(JSON.stringify(message));
  }

  /** Close the socket and stop delivering messages. */
  close(): void {
    this.#handlers = null;
    this.#socket?.close();
    this.#socket = null;
  }

  #dispatch(message: ServerMessage): void {
    switch (message.type) {
      case "welcome":
        this.#handlers?.onWelcome(message.player_id);
        break;
      case "snapshot":
        this.#handlers?.onSnapshot(message.state);
        break;
      case "error":
        this.#handlers?.onError(message.message);
        break;
      default:
        break;
    }
  }
}

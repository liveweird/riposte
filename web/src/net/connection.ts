import type { ClientMessage, Difficulty, GameState, MatchConfig, ServerMessage } from "../protocol";

/** The seating message: your paddle, the room's code, and its rules. */
export type Seated = Extract<ServerMessage, { type: "seated" }>;
/** The lobby: who is in and who is ready. */
export type Lobby = Extract<ServerMessage, { type: "lobby" }>;

/** Callbacks invoked as server messages arrive. */
export interface ConnectionHandlers {
  /** The socket is open: the client may ask for its room now. */
  onOpen?(): void;
  /** You are seated: your paddle, the room's code, and its rules. */
  onSeated(seated: Seated): void;
  /** The lobby changed: who is in and who is ready. */
  onLobby(lobby: Lobby): void;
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
    socket.onopen = () => {
      this.#handlers?.onOpen?.();
    };
    socket.onmessage = (event) => {
      this.#dispatch(JSON.parse(event.data as string) as ServerMessage);
    };
    this.#socket = socket;
  }

  /** Send this tick's input for the player we control. */
  sendInput(up: boolean, down: boolean, action: boolean): void {
    const message: ClientMessage = { type: "input", up, down, action };
    this.#socket?.send(JSON.stringify(message));
  }

  /** Ask to host a room played with the chosen rules (ADR 0015). */
  sendCreateRoom(config: MatchConfig): void {
    const message: ClientMessage = { type: "create_room", config };
    this.#socket?.send(JSON.stringify(message));
  }

  /** Ask to join the room carrying this code (ADR 0015). */
  sendJoinRoom(code: string): void {
    const message: ClientMessage = { type: "join_room", code };
    this.#socket?.send(JSON.stringify(message));
  }

  /** Ask to play against the CPU at the given difficulty, with the chosen
   * rules (ADR 0014). */
  sendJoinCpu(difficulty: Difficulty, config: MatchConfig): void {
    const message: ClientMessage = { type: "join_cpu", difficulty, config };
    this.#socket?.send(JSON.stringify(message));
  }

  /** Mark this paddle ready — or not (ADR 0015). */
  sendReady(ready: boolean): void {
    const message: ClientMessage = { type: "ready", ready };
    this.#socket?.send(JSON.stringify(message));
  }

  /** Ask for a rematch: the same room and rules, a fresh match. */
  sendRematch(): void {
    const message: ClientMessage = { type: "rematch" };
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
      case "seated":
        this.#handlers?.onSeated(message);
        break;
      case "lobby":
        this.#handlers?.onLobby(message);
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

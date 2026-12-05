# Riposte — Architecture

> Living document, kept current with the code (see [`TENETS.md`](./TENETS.md)).
> Significant decisions are recorded in [`adr/`](./adr).

## Overview

Riposte is a browser Pong clone. All game rules live in one deterministic
simulation core (`riposte-core`, Rust) that compiles to **native** (for the
authoritative server) and **WebAssembly** (for the browser client). The server is
the source of truth for online play; clients render state and send input.

```
            ┌────────────────────────────────────────────────┐
            │              riposte-core  (Rust)              │
            │  deterministic simulation — physics, rules,   │
            │  scoring.  fixed timestep, zero I/O.          │
            │        compiles to:  native  +  wasm          │
            └──────────────┬─────────────────────┬──────────┘
                    native │                     │ wasm
                           ▼                     ▼
        ┌──────────────────────────┐   ┌─────────────────────────────┐
        │   riposte-server (Rust)   │   │      riposte-web (TS)       │
        │   Axum + tokio            │   │   Three.js renderer         │
        │   authoritative host:     │◄──►   + input + prediction      │
        │   rooms, match, state     │ WS  │   runs local & online     │
        └──────────────────────────┘prot └─────────────────────────────┘
```

## Layers & dependencies

Dependencies point one way only:

| Crate               | Role                                          | Depends on            |
| ------------------- | --------------------------------------------- | --------------------- |
| `riposte-core`      | Pure simulation: state, physics, scoring      | — (leaf)              |
| `riposte-protocol`  | WebSocket message contract                    | `riposte-core`        |
| `riposte-server`    | Authoritative game host (Axum)                | `core`, `protocol`    |
| `riposte-web` (TS)  | Renderer + input + network client             | `core` (wasm), `protocol` |

- The **simulation** never touches the DOM, the clock, or a socket.
- The **renderer** never mutates simulation state; it only reads snapshots.
- **Transport** (local keyboard vs WebSocket vs CPU policy) is swappable behind
  the same simulation API.

## The simulation contract

`riposte-core` exposes a fixed-timestep tick:

```text
(state, [left_input, right_input])  ──tick──►  (next_state)
```

- Fixed timestep (`sim::TICK_RATE`), deterministic, no I/O.
- Inputs are abstract: keyboard, CPU policy, and network all feed the same sim.
- State is serializable, so the same types travel over the wire and into WASM.

## Data flow (online match)

1. Client connects (`/ws`) and sends `Join`; server replies `Welcome`.
2. Server runs the tick loop, advancing `riposte-core`.
3. Server broadcasts `Snapshot` state at a fixed rate; clients render it.
4. Clients send `Input`; server validates and applies it on the next tick.
5. On a point, server emits `Score`; on match end, `MatchEnd`.

Client-side prediction and interpolation for smoothness are a later milestone;
authority is never weakened to achieve them.

## Determinism note

The simulation uses `f64` for positions and velocities. IEEE-754 arithmetic is
deterministic for the basic operations we use, which is sufficient for now. If we
ever need strict cross-platform determinism (e.g. rollback netcode), we will move
the core to fixed-point integers — the public contract and API stay the same.

## Milestones

- **0 — contracts & quality scaffolding (this):** repo, tenets/ADRs, CI, lints,
  and the sim + protocol contracts.
- **1 — web client + server wiring:** Three.js renderer, WASM core, WS protocol,
  a playable online rally.
- **2 — feel & polish:** prediction/interpolation, serve rules, rally tuning.
- **3 — CPU opponent & richer GFX (incl. 3D).**
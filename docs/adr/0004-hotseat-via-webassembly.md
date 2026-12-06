# ADR 0004 — Hotseat mode: the sim core runs in the browser via WASM

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** sebastian + assistant

## Context

Riposte needs a local hotseat mode: two humans sharing one machine and one
keyboard (`W`/`S` for the left paddle, arrows for the right). The simulation
rules already live in `riposte-core`, which ADR 0001 commits to compiling for
both native and WebAssembly. The question is how the browser runs a local match:
drive both paddles from one client over the server's WebSocket, or compile the
core to WASM and simulate the match entirely in the browser.

## Decision

- **The browser runs the match.** `riposte-wasm`, a thin wasm-bindgen facade
  over `riposte-core`, exposes a `Game` (`start`/`tick`/`state_json`, later
  extended with `reconcile` by [ADR 0005](./0005-client-prediction.md)). A
  fixed-timestep loop in the client ticks the core at `sim::TICK_RATE` with
  both paddles' keyboard intent. No server is involved in hotseat play.
- `riposte-core` stays pure: the wasm-bindgen dependency lives in the facade
  crate, not the core.
- `Game::state_json` is shaped exactly like the server's `Snapshot` payload, so
  one renderer draws both online and hotseat matches.
- The WASM bindings are a **build artifact, never committed**: `make wasm`
  generates them for development, and the `riposte-web` image build compiles
  them from source in a Rust stage. The wasm-bindgen CLI version is derived
  from `Cargo.lock` at image build time so CLI and library can never drift.

## Consequences

**Positive**
- One source of truth for the rules: hotseat and online runs are the same
  deterministic core, verified by the same tests.
- Hotseat works with the server down, and needs no network round-trip.
- The ADR 0001 WASM story becomes real code rather than a claim; the facade's
  JSON contract is locked by native tests (`crates/riposte-wasm/tests`).
- Nothing binary in git; the image build is reproducible from source alone.

**Negative / accepted costs**
- The client bundle carries a second copy of the simulation (~77 kB wasm,
  ~37 kB gzipped).
- Developing the web client requires a one-time `make wasm` (plus the
  wasm-bindgen CLI and the `wasm32-unknown-unknown` target) before the web
  gates pass.
- The image build compiles the wasm-bindgen CLI from source once per
  `Cargo.lock` change (layer-cached).

## Alternatives considered

- **Both paddles over the server's WebSocket from one browser:** reuses the
  online path untouched, but couples a mode that needs no server to one, adds
  a network hop to local play, and leaves the WASM core unexercised. Rejected
  in favour of in-browser simulation.
- **Committing built WASM artifacts:** faster client builds, but puts binary
  blobs in git and risks drift between artifact and source. Rejected in favour
  of generating from source in the image.
- **wasm-pack or vite-plugin-wasm:** heavier toolchains for what plain
  wasm-bindgen plus Vite's native asset handling already covers. Not adopted.
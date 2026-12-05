# ADR 0001 — Stack & Architecture

- **Status:** Accepted
- **Date:** 2026-12-05
- **Deciders:** sebastian + assistant

## Context

We are building **Riposte**, a browser Pong clone. It starts as 2D but will grow
toward 3D. It starts with two players and later adds a CPU opponent. We want a
"power-enough" engine, a solid Rust back-end, and a high-quality codebase
(automated tests, linting, static analysis, DRY/SRP/SOLID, contract-first API
design, a conventions repository, a test pyramid, and living docs).

Several foundational choices could reasonably go multiple ways, so we record them.

## Decision

### 1. Polyglot monorepo: Rust core + TypeScript web

A Cargo workspace (`crates/*`) for the back-end and logic, and a TypeScript
package (`web/`) for the browser client, coordinated by a root task runner and CI.

### 2. Deterministic simulation core compiled to **native + WebAssembly**

`riposte-core` is a pure, fixed-timestep, zero-I/O module holding all game rules.
It compiles to:
- **native** — used by the authoritative server, and
- **WebAssembly** — used by the browser client for local play and prediction.

One implementation of the rules is the single source of truth for every mode.

### 3. Authoritative server in **Rust (Axum + tokio)**

`riposte-server` owns the tick loop for online play, validates inputs, and
broadcasts state over WebSocket. Clients render and send input.

### 4. Renderer: **Three.js** (TypeScript)

Three.js renders the simulation state. Orthographic camera for 2D now; a
PerspectiveCamera (and optionally WebGPU) later for 3D. Because we own the
simulation, we do **not** adopt a physics engine.

### 5. Contract-first types

The simulation API and the WebSocket protocol are defined in Rust and are the
canonical contract. TypeScript types are generated from Rust via `ts-rs`, so
client and server cannot drift.

## Consequences

**Positive**
- Single source of truth for game logic across local / CPU / online.
- Server-authoritative online play is clean and testable.
- 2D→3D is a renderer swap; the simulation is untouched.
- Strong type safety and a shared contract across the language boundary.

**Negative / accepted costs**
- WebAssembly toolchain (target, `wasm-bindgen`, `wasm-pack`) adds build setup.
- Two languages and two package ecosystems in one repo.
- Authoritative server adds latency concerns for online play, mitigated by
  client-side prediction and interpolation (a later milestone).

## Alternatives considered

- **TypeScript-only simulation** with the server added later: faster to a
  prototype, but the rules would be rewritten or duplicated when the authoritative
  server arrives. Rejected in favor of a single Rust core.
- **Babylon.js** as the renderer: more built-in (physics, GUI, inspector) but
  heavier and a steeper curve; we own the sim and want maximum flexibility.
- **A physics engine** (e.g. rapier): unnecessary for Pong and would fight our
  deterministic, fixed-timestep model. Rejected.
# ADR 0008 — The CPU opponent: a local policy in the sim core

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** sebastian + assistant

## Context

Milestone 4 adds a CPU opponent. Two questions shape it: where the policy
runs, and how difficulty works. The game already has everything a local mode
needs — the WASM core runs the full sim in the browser (ADR 0004) — while
online play is server-authoritative (ADR 0002). The core's own docs already
anticipated this: input is abstract so "a keyboard, a CPU policy, or the
network" can all feed the same simulation.

## Decision

- **A local "vs CPU" mode beside Online and Hotseat**: the browser runs the
  WASM core and a CPU policy drives the right paddle; the human plays the
  left. No server, no protocol change — the wire contract is untouched.
- **The policy lives in `riposte-core`** as pure, deterministic state
  (`Cpu::input(state) -> Input`), not in the client: it is the same code an
  authoritative server would run, so online-vs-CPU later is a small step, not
  a rewrite.
- **Difficulty tiers (Easy / Medium / Hard) are parameters of one policy** —
  two knobs, reaction delay and aim error — not adaptive rubber-banding. The
  tuning lives next to the sim constants and is unit-tested for ordering.
- **The CPU's aim error is seeded**: a fresh seed per match varies the aim
  between matches, while a single match replays deterministically from its
  seed — the same property that makes the sim testable.
- **The first serve goes to the human.** After that, the existing serve rules
  (toward the conceder) apply unchanged.
- **The policy drives the right paddle; the human sits on the left.** A
  side-parameterised policy can follow when a real need appears.

## Consequences

**Positive**

- The mode ships with no protocol surface: the contract, server, and online
  lifecycle are untouched, so the drift check and smoke test stay valid.
- The policy is unit-testable in isolation (steering, recentring, seeding,
  tier ordering) and end-to-end through the facade (a parked human loses).
- Online-vs-CPU keeps the door open: the server can run the same policy
  without a client-side rewrite.

**Negative / accepted costs**

- `wasm-bindgen` cannot export an enum defined in another crate, so the
  bindings mirror `Difficulty` with a `From` conversion — a small,
  compile-checked duplication.
- The tier knobs are starting points for playtesting, not a balance pass;
  tuning them changes the CPU's feel, which is expected and documented in the
  core.

## Alternatives considered

- **Server-side CPU filling an empty slot** (online vs-CPU): changes the match
  lifecycle (start-on-one-human, disconnect semantics) for a mode not yet
  asked for. Rejected for this milestone; the core-side policy keeps the door
  open.
- **A single tuned policy with no knobs**: simplest, but every player gets the
  same opponent. Rejected in favour of tiers.
- **Adaptive difficulty (rubber-banding)**: more code and a more surprising
  feel; generally overkill for Pong. Rejected.
- **The policy in TypeScript** (client-only): fastest to ship, but it would
  have to be rewritten for server use and could never share the sim's
  determinism guarantees. Rejected in favour of the core.
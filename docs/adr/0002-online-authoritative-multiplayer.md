# ADR 0002 — Multiplayer model: online-authoritative from the start

- **Status:** Accepted
- **Date:** 2026-12-05
- **Deciders:** sebastian + assistant

## Context

The game is for two players. We must decide the priority and the authority model
for multiplayer. Options considered: local hot-seat first, human-vs-CPU first, or
online PvP from the start. We also must decide *where authority lives* — client
(peer) or server.

## Decision

- **Online PvP is a first-class goal from the start**, not a later bolt-on.
- The **server is authoritative**: `riposte-server` runs the deterministic
  simulation, validates every input, and is the source of truth for state.
- Clients are thin: they collect input, send it, render authoritative state, and
  (in a later milestone) predict/interpolate for responsiveness.
- **Local hot-seat and CPU** remain supported as *input sources* into the same
  authoritative simulation, so no game logic is ever duplicated per mode.

## Consequences

**Positive**
- One authority eliminates desync and cheating by construction.
- The same sim powers online, local, and CPU modes (DRY).
- The Rust back-end is central and purposeful from day one.

**Negative / accepted costs**
- Network latency affects online play; mitigated by client-side prediction and
  interpolation (a later milestone), not by weakening authority.
- Requires a running server for online play (local hot-seat can still run the
  WASM core in-browser without a server).

## Alternatives considered

- **Local hot-seat first:** simpler start, but defers the authoritative server and
  risks building client-only logic that must be rewritten for online. Rejected as
  the primary path (still available as a mode).
- **Peer-to-peer / client-authoritative:** lower server cost, but vulnerable to
  cheating and desync; poor fit for a competitive arcade game. Rejected.
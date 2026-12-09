# ADR 0005 — Client-side prediction with snapshot re-anchoring

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** sebastian + assistant

## Context

Online play renders the latest server snapshot. Every drawn frame therefore
waits a full round trip: input → server tick → snapshot → render. On localhost
that is invisible; over a real network the paddle feels laggy. Milestone 3
promised prediction/interpolation, and ADR 0004 made it newly feasible: the
client can now run the same deterministic core locally through `riposte-wasm`.

The constraint that shapes everything: **a client only ever sees its own
input.** The opponent's paddle position is known (it is in every snapshot), but
their *intent* is not, and the ball's rebound depends on it. That rules out the
textbook prediction strategies, which all need both players' inputs.

## Decision

- **The client predicts with its own input only.** `ServerMatch` keeps a local
  `Game` (the WASM core), re-anchored to every authoritative snapshot via
  `Game::reconcile`, and steps it at `sim::TICK_RATE` between snapshots with
  this player's intent. The opponent's paddle is held neutral — predicting it
  would be guessing.
- **The server always wins.** Every snapshot replaces the predicted state
  wholesale; prediction may run *ahead* of the server by at most the time
  between snapshots (about one tick), never diverge from it. Drift is bounded
  and self-correcting by construction.
- **No rollback.** Rollback netcode needs both players' inputs to rewind and
  replay; the protocol deliberately does not carry opponent intent, and adding
  it would leak one player's keys to the other. Rejected on data grounds, not
  taste.
- **Interpolation is subsumed, not deferred.** The prediction loop renders at
  frame rate, so smoothing between snapshots is no longer the mechanism for
  responsiveness. If 60 Hz stepping ever becomes visible on high-refresh
  displays, smoothing *between core ticks* is a separate, additive refinement.
- **Prediction is an enhancement, never a requirement.** If the WASM core fails
  to load, the client renders raw snapshots exactly as before; authority is
  untouched either way (ADR 0002 stands).

## Consequences

**Positive**
- Own-paddle responsiveness no longer waits a round trip — input is applied on
  the client's next tick, locally.
- The same deterministic core runs on both sides; there is no second rules
  implementation to drift (Tenet 1).
- Reconciliation is total and trivial: one binding (`reconcile`), locked by
  native facade tests.

**Negative / accepted costs**
- A stale prediction can produce a small visible snap when a snapshot lands —
  bounded by roughly one tick of motion, and only perceptible when the network
  jitters.
- The client carries the WASM core in online mode too (it already did for
  hotseat; no new bundle cost in practice).
- The protocol mirror (`web/src/protocol.ts`) is generated from the Rust
  contract (`make contract`) and CI fails on drift (ADR 0007), so a contract
  change shows up as a generated-file diff rather than a hand-kept mirror.

## Alternatives considered

- **Rollback / reconciliation with opponent inputs:** the textbook answer, but
  impossible without data the protocol does not carry. Rejected.
- **Pure interpolation (render slightly behind the latest snapshot):** smooth,
  but *adds* latency to every input — the opposite of what prediction is for.
  Rejected for own-paddle feel; the prediction loop replaces it.
- **Server-side input buffering or echo:** no meaningful win — the server
  already applies input on the next tick; an echo would just be a second
  snapshot channel. Not adopted.
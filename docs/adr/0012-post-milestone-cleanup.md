# ADR 0012 — Post-milestone cleanup: dead variants removed, constants generated, naming realigned

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** sebastian + assistant

## Context

The milestone-5 audit — with milestones 0 through 5 all shipped — surfaced
three quality gaps and one missing convention:

- The wire contract still carried message variants that never came alive:
  `Ready` (no client ever sent it; the server accepted it as a no-op), and
  `Score` / `MatchEnd` (the server never sent them — clients read score and
  winner from the snapshots).
- `web/src/constants.ts` hand-mirrored six simulation constants from the
  core, with a TODO to derive them — a mirror is a drift risk by definition.
- `OnlineMatch` / `game/online.ts` came to back *both* server modes (online
  and vs-CPU) after [ADR 0011](./adr/0011-online-vs-cpu.md), while its name
  said "online".
- Nothing in the repo was ever tagged or versioned as a release.

## Decision

- **The dead variants go.** The server sends exactly four kinds of message —
  Welcome, Snapshot, Pong, Error — and everything else a client needs is
  derivable from the snapshots. No deployed client ever spoke the dead
  variants (the deploys are local-only, with no version negotiation), so the
  removal is safe; the contract regenerates and the drift check guards it.
- **The simulation constants are generated.** `make contract` now also emits
  `web/src/sim-constants.ts` from `riposte-core::sim`; `constants.ts`
  re-exports it beside the rendering-only choices (paddle width, ball size),
  which stay hand-written — the sim treats paddles as one-dimensional, so
  their visual sizes belong to the client. The CI drift check covers both
  generated files.
- **Names describe the role.** `OnlineMatch` becomes `ServerMatch`
  (`game/server.ts`), because both server modes ride it.
- **Releases are tagged.** From v0.5.0 on, milestone boundaries carry an
  annotated `vX.Y.Z` tag, with the Cargo workspace and web package versions
  bumped in lockstep.

## Consequences

**Positive**

- The wire is exactly what the server speaks; no dead surface remains.
- Tenet 1 now covers the constants the renderer uses too — no mirror left to
  drift.
- Names and directories tell the truth about what the code does.

**Negative / accepted costs**

- Older ADRs that named the removed variants or `OnlineMatch` were updated as
  living docs (ADR 0005); the decisions they record are unchanged.
- A second generated file joins every `make contract` run and the drift
  check.

## Alternatives considered

- **Keep the dead variants as future surface:** dead code by definition —
  the snapshots already carry score and status. Rejected.
- **A sync test for the hand-written constants:** a test could catch drift,
  but generated code catches it at the source. Rejected.
- **Fold the constants into `protocol.ts`:** they are not wire messages; a
  separate file keeps the contract's meaning sharp. Rejected.
- **Tag without bumping versions:** tags that disagree with the package
  versions confuse more than they inform. Rejected.
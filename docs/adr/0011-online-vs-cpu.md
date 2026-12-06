# ADR 0011 — Online vs CPU: the server seats the policy, the local facade steps aside

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** sebastian + assistant

## Context

Milestone 4a shipped a CPU opponent simulated in the browser through the WASM
facade. Milestone 5 brings the CPU online: the authoritative server drives the
same pure policy (`cpu.rs` was written for exactly this — "a future
online-vs-CPU match can run the same policy on the server"). The two overlap
almost completely from the player's side, so the question is not only how the
server seats the CPU, but what happens to the local mode.

## Decision

- **The server seats the CPU.** A client sends `join_cpu { difficulty }`; the
  server seats the policy on the right paddle and starts the match at once,
  serving toward the human — the guest gets first touch, the rule 4a followed.
- **An empty server only.** The policy drives the right paddle, so the ask
  stands only when the sender holds the left paddle and no CPU is seated;
  otherwise the server refuses with an error and closes.
- **The CPU seat cannot outlive its human.** A disconnect frees both paddles
  and the policy, and resets the match.
- **A fresh seed per match** (the wall clock), deterministic within the match
  — the same rule 4a followed, now chosen server-side.
- **One CPU path.** The local `CpuGame` facade and `CpuMatch` are removed: the
  vs-CPU button rides the server session (welcome, then `join_cpu`) with the
  same prediction and re-anchoring as online play. The predicted right paddle
  runs neutral — the policy's input never reaches this client — and the
  snapshots correct it: prediction stays an enhancement, the server still wins.
- **Difficulty is on the wire.** `Difficulty` gains serde and `ts-rs` derives;
  the generated contract names the tiers (`easy` / `medium` / `hard`), so the
  UI's selector values are the contract's vocabulary — Tenet 1 now covers the
  CPU tier too.
- **Rematch rides the existing reconnect path:** Rematch re-enters the mode,
  which reconnects and re-asks, yielding a fresh match.

## Consequences

**Positive**

- One CPU code path; the single draw path is preserved, and the core policy
  runs wherever the sim runs.
- The contract stays the single source of truth for the difficulty tier.
- Lifecycle tests and the smoke test cover the seat, the refusal, steering
  without input, and the free-on-disconnect.

**Negative / accepted costs**

- Solo play now requires the server — always up in the compose and k8s
  deploys, but the browser can no longer play alone.
- The 4a in-browser CPU path is history (kept in git); its facade and tests
  are removed as dead code rather than carried as duplication.
- A refused CPU ask closes the socket; the status line says why and the player
  picks another mode.
- Predicting the CPU paddle is deliberately neutral, so re-anchors visibly
  correct the right paddle between snapshots — by design (ADR 0005).

## Alternatives considered

- **Keep both local and server CPU:** two code paths with identical gameplay —
  duplication with a worse UX story. Rejected in favour of the swap (the user
  chose replace over keep-both).
- **Auto-fill:** a lone joiner waits, and the CPU steps in after a timeout.
  Timer-driven lifecycle complexity for no gain over the explicit ask.
  Rejected.
- **Mirror the policy for a right-slot human:** would let a slot-1 human play
  the CPU too, but the policy is right-paddle-only by design and mirroring
  doubles its surface. Rejected — the ask is refused instead.
- **Send the seed to the client:** the client could run the same policy for
  perfect prediction, but it grows the contract and couples the client to the
  server's RNG; re-anchoring already bounds the drift. Rejected.
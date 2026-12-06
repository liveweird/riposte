# ADR 0007 — The contract is generated from Rust and committed

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** sebastian + assistant

## Context

Tenet 1 requires the TypeScript types to be generated from Rust via `ts-rs`,
never hand-duplicated. Milestone 1 hand-mirrored them as a transitional measure;
the mirror has since grown (the serve-rule fields of Milestone 3), and the drift
risk it carries is exactly what the tenet forbids. The open question is how
generation reaches the client: commit the generated file, or gitignore it the
way the WASM bindings are gitignored.

## Decision

- **Contract types are generated with `ts-rs` and committed** as
  `web/src/protocol.ts`. `make contract` regenerates them from the Rust
  contract and formats the result with Biome.
- **The derives live on the contract types themselves** — the state types in
  `riposte-core`, the message enums in `riposte-protocol`. `ts-rs` is a
  compile-time derive macro: no runtime dependency, no I/O, and the core stays
  pure.
- **`u64` fields bind to `number`, not `ts-rs`'s default `bigint`**:
  `serde_json` puts integers on the wire as JSON numbers, and the only large
  integers in the contract (tick counters, the ping clock) stay far below
  2^53. `bigint` would misdescribe the wire format.
- **Generated code meets the same Biome bar as hand-written code** — it is
  formatted by `make contract`, not excluded from the lint.
- **CI fails if regenerating the committed file changes it** (drift check in
  the web job): changing the Rust contract without regenerating is a red gate.

## Consequences

**Positive**
- Client and server cannot drift: the types are the Rust types, by construction.
- Contract changes are reviewable — the generated diff shows exactly what the
  wire format now looks like.
- Rust doc comments travel with the types into the client.

**Negative / accepted costs**
- Contract changes touch a generated file in the diff (noise, mitigated by the
  drift check making the file's purpose unambiguous).
- The two crates carrying contract types gain a compile-time proc-macro
  dependency.
- The WASM bindings stay gitignored while the contract is committed — a
  deliberate asymmetry: the bindings are opaque binary artifacts, the contract
  is readable source.

## Alternatives considered

- **Gitignore the generated file and build it in CI** (the WASM precedent):
  cleaner repo, but contract changes become invisible in review and every web
  gate depends on a generation step. Rejected in favour of committing.
- **`ts-rs`'s `#[ts(export)]` test-based export**: writes one file per type
  during `cargo test` — a side-effecting test, and a multi-file layout that
  does not fit the client's single-module contract. Rejected in favour of an
  explicit generator example (`make contract`).
- **Keep the hand-written mirror** (status quo): the Milestone 3 contract
  change proved the drift risk it carries. Rejected.
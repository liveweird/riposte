# Riposte — Tenets & Conventions

The principles we add and respect. This is a living document: when we change a
tenet, we record **why** in an ADR (`docs/adr/`) and update this file. The
numbered ADRs are the decision log; this file is the current rulebook.

---

## Engineering tenets

1. **Contract first.**
   The simulation API and the network protocol are defined *before* their
   implementations. Types are the single source of truth. TypeScript types are
   **generated from Rust** (via `ts-rs`), never hand-duplicated.

2. **One deterministic simulation.**
   Game rules — physics, rebound angles, scoring — live in `riposte-core`: a
   pure, fixed-timestep, zero-I/O module. It is the single source of truth for
   local, CPU, and online play alike. No rule exists anywhere else.

3. **Separation of concerns (SRP).**
   Simulation, transport, and rendering are independent layers with
   one-directional dependencies:
   `core ← protocol ← server` and `core ← web`.
   The renderer never mutates game state; the simulation never touches the DOM,
   the clock, or a socket.

4. **DRY.**
   No logic or type exists in two places. Shared types are generated, not
   copied. Conventions are written once, here.

5. **SOLID.**
   Prefer small, composable units. Depend on abstractions (traits) at the
   boundaries between sim / transport / render. Open for extension (new renderers,
   new input sources, new match modes) but closed for modification of the core.

6. **Quality gates are non-negotiable.**
   CI must be green before anything merges: formatting, `clippy`
   (`-D warnings`), Biome, TypeScript strict, unit/integration tests, and a
   dependency security audit. A red gate blocks the merge, no exceptions.

7. **Test pyramid.**
   Many fast, deterministic **unit** tests on the simulation; fewer **integration**
   tests on contracts and wiring; a thin layer of **end-to-end** tests.
   Property-based tests guard invariants (e.g. "the ball never escapes the court").

8. **Docs are living artifacts.**
   `ARCHITECTURE.md` and these tenets are kept current with the code — updated in
   the same change that alters the design, not written once and abandoned.

---

## Code conventions

### Rust
- Edition **2024**; `clippy` pedantic lints on (denied in CI).
- Default `rustfmt` style; no drive-by reformatting of unrelated code.
- `unsafe_code = "forbid"` at the workspace level.
- Errors: `thiserror` for library errors. No `unwrap()`/`expect()` in library
  code paths (allowed in tests, benches, and examples).
- Public items carry a `///` doc comment and at least one test or doctest.

### TypeScript
- `strict: true`; no `any` (use `unknown` + narrowing).
- Biome for lint **and** format (one tool, one config).
- The wire contract (`web/src/protocol.ts`) and the simulation constants
  (`web/src/sim-constants.ts`) are generated from Rust via `make contract` —
  never hand-edited; CI fails if regenerating them changes the files
  ([ADR 0007](./adr/0007-generated-contract.md),
  [ADR 0012](./adr/0012-post-milestone-cleanup.md)).
- Modules grouped by feature: `audio/`, `game/`, `input/`, `net/`, `render/`,
  `ui/`.

### General
- Small, focused modules; composition over inheritance.
- Names describe intent; avoid abbreviations except universally known ones
  (`e2e`, `ws`, `cpu`).
- Every significant decision gets a numbered ADR. If a decision could reasonably
  go several ways, it gets an ADR.
- Releases are tagged `vX.Y.Z` at milestone boundaries; the Cargo workspace
  and web package versions bump in lockstep
  ([ADR 0012](./adr/0012-post-milestone-cleanup.md)).

---

## Decision log

See [`docs/adr/`](./adr) for the numbered, chronological record of decisions.
Current ADRs:

- **0001** — Stack & architecture: polyglot monorepo, WASM shared core, Three.js.
- **0002** — Multiplayer model: online-authoritative from the start.
- **0003** — Deployment topology: two services (nginx + server).
- **0004** — Hotseat mode: the sim core runs in the browser via WASM.
- **0005** — Client prediction: predict with own input, re-anchor on every snapshot.
- **0006** — Serve rules: a short hold after each point; rally pacing documented.
- **0007** — The contract is generated from Rust and committed; CI fails on drift.
- **0008** — CPU opponent: a local policy in the sim core, with difficulty tiers.
- **0009** — Richer GFX: a slight-tilt 3D scene with renderer-side juice.
- **0010** — Sound: a synthesised soundscape on the inferred events.
- **0011** — Online vs CPU: the server seats the policy; the local facade steps aside.
- **0012** — Post-milestone cleanup: dead variants removed, constants generated, naming realigned.
- **0013** — Power-ups: the court becomes a minefield — eight power-ups, two activation mechanics, seeded spawning.
- **0014** — Game configuration: the player sets the rules — the config rides the state, sanitised at the door.
- **0015** — Room codes: online play becomes invitational — the server hosts rooms; a code is a handshake.
- **0016** — Ball-ball collisions: balls bounce off each other — equal-mass elastic clashes; the curse stays with the paddle.
- **0017** — Magnets: the paddle bends the rally — a field pulls or pushes the ball, the fields sum, the ceiling holds.
- **0018** — Bricks: the centre becomes a wall to break — the ball bounces off bricks and breaks them down; the wall erodes for the match.
- **0019** — Spin: the paddle curls the ball — a moving paddle imparts signed spin at contact, the curl rotates the heading with the speed untouched, and the CPU models the curve.
- **0020** — The action button and usable buffs: the court hands you ice — catch a freeze to bank it, spend it to fire an icicle that ices the far paddle; the bank survives the point.
- **0021** — The point highlight: a decided point cues the camera — four choreographies play over the serve hold; the ball tracking is never given up.
- **0022** — The CPU's ice: every tier spends the freeze it holds when the rally turns — the sense decides the chase, the spend is open.
- **0023** — The shelf grows: rapid, shield, nitro, and fireball join the bank — first-in first-out spend; a fireball's landing wins the point.
- **0024** — The CPU wields the shelf: every tier spends the buffs it holds, each at its own moment — the front of the bank decides what, the moment decides when.
- **0025** — The magnets leave the paddle: a caught magnet deploys a floating object at the court's centre, bending every ball within its reach until it fades — the fields sum and cancel, and the point clears them.
- **0026** — The bricks wave in: the court starts with no wall; every so often a wave of one to three bricks ghosts in at random central spots, solidifies, and stands until the ball breaks it — the field is rebuilt by waves and eroded by the rally.
- **0027** — The point highlight becomes a replay: when a point is decided the renderer replays the ~1.5 s of rally before it — a ghost ball traces the path of the ball that left while the camera follows — and the hold grows to fit it.
- **0028** — The controls reverse: a caught debuff inverts the paddle — up pulls down, down pulls up — for the effect window, inverting the CPU exactly as it inverts the player, and the paddle pulses its jarring rose so the trouble reads at a glance.
- **0029** — The tuning rides with the rules: the magnets' reach and force and the bricks' cadence, cap, and ghost window leave the sim constants for match-config knobs — old configs fold to the standing game, the settings panel tunes them, and the field disc scales to the reach.
- **0030** — The CPU learns the court: the intercept now models the magnets' bend and the bricks' strike, forward-integrating the sim's own flight math, so the CPU aims at the flight the ball actually flies — the field and the wall are no longer blind spots in the opponent.
- **0031** — The replay plays the whole court: the playback records the whole court — paddles, bricks, power-ups, projectiles — and while it plays the live court yields to its echoes, so the moment replays as the whole court did it, destruction included.
- **0032** — The court wears a theme: generated textures dress the court as a station deck in space — panelled bricks, a grid deck, neon-trimmed walls, a starfield — every kind wears a mesh shaped like what it does, and the trail becomes a ribbon.
- **0033** — The shot must strike: a projectile takes effect only if the paddle it is bound for is actually in its path — a dodge beats the icicle and spends the fireball on the empty plane; the snapshot and the wire are untouched.

# ADR 0009 — Richer GFX: a slight-tilt 3D scene with renderer-side juice

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** sebastian + assistant

## Context

Milestone 4b makes the GFX richer: the renderer goes 3D and the game gains
juice — trail, particles, screen shake, score pop. The renderer was chosen as
Three.js from the start (ADR 0001) precisely so 3D could come later without
touching the sim. Two decisions shape the work: how the 3D scene is presented,
and how much juice ships with it.

## Decision

- **A slight-tilt perspective camera** looks down on the court from above:
  perspective depth without giving up the 1:1 ball tracking Pong needs. The
  camera stays centred and symmetric — fair for both hotseat players. The
  logical court maps 1:1 onto the scene's x-y plane; objects carry depth in
  +z, toward the camera.
- **The sim is untouched.** The renderer maps logical court space to the
  scene; the contract, determinism, and server are unchanged, and the
  renderer still only reads snapshots.
- **Juice lives renderer-side**: trail, particles, screen shake, and score
  pop, all derived from diffs between consecutive snapshots. The sim stays
  pure (no events in the contract); the inference is exact for the sim's
  velocity rules, with one documented limitation — a wall bounce on the same
  tick as a point goes unreported, because the point's velocity reset
  overwrites its signature, and the score burst covers the moment.
- **The renderer splits into testable layers**: `events` (pure snapshot-diff
  inference), `effects` (pure juice state, advanced by an explicit `dt`),
  `scene` (the 3D world, headless-buildable), and `renderer` (the thin GL
  shell). Everything but the GL shell is unit-tested — including a
  camera-fit test that projects the court's corners into NDC space and
  proves the whole court is visible.
- **The renderer owns its clock** for juice `dt`, capped so a backgrounded
  tab cannot age the juice in one jump; the frame-loop signature is
  unchanged.
- **Juice uses `Math.random`** — it is decorative; nothing here needs to
  replay. The simulation remains the single source of truth.
- **The score pop is DOM** (Web Animations API), honouring the HUD's
  DOM-first design.
- **Tuning constants** (camera, effect counts, colours) are starting points
  for the eye, documented in their modules — the fit is unit-tested, the
  aesthetics are for playtesting.

## Consequences

**Positive**

- The 3D milestone ships with zero protocol or sim change: the drift check
  and smoke test stay valid.
- Juice logic is unit-tested (event inference, particle lifetimes, shake
  decay) and the camera fit is proven by computation, not by eye.
- The single draw path is preserved: online, hotseat, and CPU all render
  through the same renderer.

**Negative / accepted costs**

- The GL shell itself is untested (it needs WebGL); its logic is delegated
  to tested modules.
- Juice is approximate decoration: the event inference has its documented
  limitation, and particle randomness means the juice differs frame to
  frame — by design.
- Visual aesthetics (colours, tilt, effect strengths) are tuned by
  computation and unit tests, not by eye; the first playtest will likely
  retune constants.

## Alternatives considered

- **Dramatic angled view**: more cinematic, but the far side of the court
  compresses on screen — a real readability trade-off at ball speeds up to
  40 units/s. Rejected.
- **Strict top-down 3D**: readability identical to the 2D view, but the
  least dramatic reading of "3D". Rejected.
- **Scene-only scope (no juice)**: shippable, but the milestone asked for
  richer GFX, and juice is what makes the 3D scene feel alive. Rejected in
  favour of full juice.
- **Emitting events from the sim**: would make juice triggers exact, but it
  puts a presentation concern into the pure core and grows the contract.
  Rejected in favour of renderer-side inference.
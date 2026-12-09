# ADR 0021 — The point highlight: the camera plays a move when a point is decided

- **Status:** Accepted (superseded by [ADR 0027](0027-the-point-highlight-becomes-a-replay.md):
  the highlight is no longer a set of choreographed camera moves — it became a
  replay of the rally before the point)
- **Date:** 2026-12-08
- **Deciders:** sebastian + assistant

## Context

ADR 0009 put juice renderer-side — trail, particles, screen shake, and the score
pop, all inferred from snapshot diffs — and held the camera centred and
symmetric so the 1:1 ball tracking Pong needs is never given up. A decided
point was marked with a burst and a shake: a moment that asked for more. The
player asked for a highlight — the camera itself should mark the moment with a
little dynamism, a zoom and a change of angle.

## Decision

- **A decided point cues the camera.** The renderer already infers a `score`
  event; that event now also starts a short cinematic move. Four
  choreographies ship — a swoop to where the ball left, a lean toward the
  scorer, a settle that visits both, and a wide orbit — and one is picked at
  random for each point, so the moment does not read the same twice.
- **The move is additive and self-retiring.** Every pose is an offset from the
  camera's resting base, and the last keyframe is always the base, so the
  camera always returns to rest and the centred, symmetric view ADR 0009 pinned
  is restored. The 1:1 ball tracking is never given up.
- **The move plays over the serve hold.** It is timed to the 45-tick serve
  delay — 0.7s of move against the hold's 0.75s — while the ball sits at rest,
  so the rally is never disturbed: the camera moves only while the court is
  already paused between points.
- **The sim is untouched.** The move is pure rendering juice, derived from the
  same snapshot-diff inference as every other effect; the contract,
  determinism, and server are unchanged.
- **It lives in a tested layer.** `camera-highlight` is pure data advanced by an
  explicit `dt` — no three.js, no clock — like `effects`, so the whole
  lifecycle (the random pick, the easing, the retire) is unit-tested; the scene
  reads the pose and applies it to the camera.
- **It uses `Math.random`.** The pick and the orbit's swing are decorative;
  nothing here needs to replay (ADR 0009).

## Consequences

### Positive

- The court's biggest moment — a decided point — now reads on the camera, not
  only in the particles.
- The move is unit-tested and self-retiring: the camera always rests at its
  base, so the rally's tracking and the centred view are never at risk.
- The shape generalises: more choreographies slot into the same random pick
  without touching the scene or the renderer.

### Negative / accepted costs

- A short serve-delay setting could let the move overlap the start of a rally;
  the move eases back smoothly, so the overlap is brief and gentle.
- The camera moves on a point, which some players may find distracting; the move
  is short and retires to rest, and that is the trade a highlight makes.

## Alternatives considered

- **A permanent angled view** — rejected: ADR 0009 already weighed the dramatic
  angled view and rejected it on readability; the highlight is a moment, not a
  new resting view.
- **Pausing the sim during the move** — rejected: the serve hold is already the
  pause, and pausing would desync online play and touch the pure core.
- **One fixed move** — rejected: the player asked for variety; a single move
  would read the same at every point.
- **Emitting the cue from the sim** — rejected: the sim stays pure (ADR 0009);
  the renderer infers the score exactly as it infers every other effect.
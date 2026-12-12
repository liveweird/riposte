# ADR 0031 — The replay plays the whole court: the moment back, destruction included

- **Status:** Accepted
- **Date:** 2026-12-12
- **Deciders:** sebastian + assistant

## Context

ADR 0027 turned the point highlight into a replay: a ghost ball traces the
recorded path of the ball that left and the camera follows it, over the
extended serve hold. But the ghost was alone — one translucent sphere
tracing one path. The paddles that slid the rally away stood frozen at
centre, the bricks that broke stayed whole, the power-ups and the
projectiles vanished the instant the point was decided. The replay said
"the ball did this" when the moment was a whole court doing it. The
player saw the echo and not the moment, and called the highlight
inaccurate.

## Decision

### The playback is the whole court

The replay records the whole court each frame: both paddles — their height
and whether their wall was raised — the standing bricks and their ghosting,
the power-ups adrift, the icicles and fireballs in flight, the magnets and
their polarity, the buff pickups waiting. `playback()` reports the court at
the playback's cursor, so the replay draws the rally as it happened: the
paddles move back, the bricks stand and break, the power-ups drift.

### The ghost ball stays an echo; the ghost court replaces the live one

ADR 0027 drew the ghost ball alongside the live ball, which waited at
centre to serve again. That is superseded: while a replay plays, the live
court yields to its echoes. Every moving object is hidden — the balls, the
paddles, the bricks, the power-ups, the drips, the icicles, the fireballs,
the buff pickups, the magnets, the walls — and translucent ghost pools
stand in, faded over the same final stretch the camera glides home over.
The playback is the moment itself, not an echo beside it; the ghosts fade
out with the replay so the court never snaps back to live.

### The destruction is replayed too

The playback notes the bricks the cursor has broken since it last moved —
the recorded frames diffed, a break reported once however many frames the
cursor crossed in one age — and the renderer bursts and sounds them as they
shatter. The point's own score event stays the point's; a brick the replay
breaks is a moment inside the replay, and it reads that way.

### The events learn one new voice

`brick-broken` joins the event vocabulary: derived in `deriveEvents` only
when the tick has advanced — a rematch restarts it backwards, and a lobby
frame is no step at all — the point is not being decided (the point's
burst covers a break on the scoring tick, as the power-up diff's
court-clear stays silent), and a previous brick's exact position is gone.
Bricks never move, so the diff is exact. The voice is a quick descending
crack, distinct from every other event's.

### The shockwave rings mark the moments

The court's area highlights — the point's burst, the brick giving way, the
ice landing — are expanding shockwave rings: a unit ring scaled to each
moment's area, additive and depth-free, widening on an ease-out and fading
to nothing. The point rings wide and warm, the broken brick rings tight in
its clay hue, the freeze lands in a wide cold ring. They are juice like the
particles, aged by the same explicit dt.

## Consequences

### Positive

- The highlight is the moment: the paddles, the bricks, and the projectiles
  play back as they moved, so the player sees how the point happened —
  the whole court doing it, not one ball in it.
- The destruction is legible: a brick the replay breaks bursts and cracks
  as it shatters, so the rally's play is replayed, not just its motion.
- The events gain the one voice the derivation already implied; the replay's
  sound and the court's juice answer the same `brick-broken`.
- The court never snaps: the ghosts fade out over the same stretch the
  camera glides home over, and the live court stands again when the replay
  retires.

### Negative / accepted costs

- The ghost pools add meshes and materials to the scene — ten pools, grown
  on demand — where the old ghost was one sphere. The cost is bounded and
  the pools hide when no replay plays, so the live court pays nothing.
- The playback interpolates the balls and the paddles but stands the rest
  as recorded: a power-up drifting on the recorded frames can read as a
  step at high frame rates. The drift is slow and the step imperceptible;
  interpolating every pool was rejected as machinery for no visible gain.

## Alternatives considered

- **Replaying the live court and drawing the ghost over it** — rejected:
  that was ADR 0027's own arrangement, and it is what the player called
  inaccurate — the court stood frozen while one sphere traced a path.
- **Recording at the tick rate instead of the frame rate** — rejected: the
  replay already replays the frames the player saw; re-sampling them to a
  fixed rate would interpolate the very moments the replay is meant to
  show, and the recorded frames are the honest ones.
- **Interpolating every pool between the recorded frames** — rejected: the
  bricks, the power-ups, and the projectiles move slowly or live briefly;
  a frame's step reads as motion, and the interpolation machinery would buy
  smoothness no one can see.
- **Deriving `brick-broken` from the sim's own events** — rejected: the sim
  emits none, and adding one would change the protocol for a rendering
  concern; the state diff is exact because the bricks never move.
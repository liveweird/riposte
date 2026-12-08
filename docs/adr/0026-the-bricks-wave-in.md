# ADR 0026 — The bricks wave in: the wall becomes a weather

- **Status:** Accepted
- **Date:** 2026-12-08
- **Deciders:** sebastian + assistant

## Context

ADR 0018 laid the brick wall once, at match start: two columns of four standing
on the centre line, the serve corridor open between them, eroding brick by
brick for the rest of the match. The wall was a fixed piece of scenery that
only ever got smaller. The player asked for a different weather: bricks should
arrive in waves, ghosting in at random spots, so the court's middle is built
and broken as the match is played rather than handed out whole at the first
serve.

## Decision

### The court starts empty; the waves build the field

There is no initial wall. Every `BRICK_WAVE_TICKS` (240 ticks, four seconds) a
wave spawns one to three bricks at random central positions, and the countdown
resets. The waves run whether or not the rally is live, like every other court
clock, and the bricks persist for the match: the point clears the court but not
the field, which erodes as the rally breaks it and is rebuilt by the next wave.

### A brick waves in ghosting, then solidifies

A spawned brick carries a ghost window of `BRICK_GHOST_TICKS` (36 ticks). While
the window runs the brick is not yet solid — the renderer draws it translucent
and the ball passes straight through it. When the window runs out the brick
solidifies: it turns opaque, and the ball bounces off it and breaks it as it
always did. The ghost is a visible warning of where the brick will stand.

### The waves keep the court's rules

A wave never stands a brick in the serve corridor — the band two units above
and below the centre line that the serve crosses — nor out by the paddles: the
spawn is a random position in the central band, and the corridor is kept clear
by construction, since the y-band the spawn draws from always excludes it. The
spawn also keeps clear of every standing brick and every ball, best-effort: it
retries a few times for a spot that overlaps neither, and as with the power-up
spawns it settles for the last candidate if the court is too crowded to find
one. A wave never raises the standing count past `BRICK_CAP` (12): when the
field is full, the wave falls due and spawns nothing. The seeded generator
drives the spawn, so a match replays exactly from its seed.

## Consequences

### Positive

- The middle of the court is a place that changes: bricks rise and fall through
  the match, so no two rallies see exactly the same field.
- The ghost gives the ball a fair read — a brick the player can see but not yet
  hit is a warning, not a cheap ambush.
- The waves reuse the court's existing clocks and seeded spawn, so they add no
  new kind of state and replay stays exact.

### Negative / accepted costs

- The field is no longer a steady landmark: a player who learned the wall's
  shape must read a field that rebuilds itself. That is the change the player
  asked for.
- The spawn is random, so the same seed rebuilds the same field but different
  seeds build different fields — a match is no longer reproducible across
  seeds the way a fixed wall was. The seed still replays a match exactly.

## Alternatives considered

- **Clearing the bricks on a decided point** — rejected: the player chose for
  the field to persist for the match, rebuilding by waves rather than resetting
  each rally.
- **Letting the ball bounce off a ghosting brick** — rejected: a brick the ball
  cannot see coming but cannot hit either would read as broken; the ghost is a
  warning, and the ball passing through is what makes it one.
- **Spawning the waves only during a live rally** — rejected: the waves are a
  court clock like the power-up spawns, and gating them on the rally would make
  the field's shape depend on the score rather than the clock.
- **A configurable wave cadence** — deferred: the cadence, cap, and ghost window
  are constants for now; promoting them to the match config is a tuning slice
  of its own, not a mechanic this slice invented.
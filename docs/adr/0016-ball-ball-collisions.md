# ADR 0016 — Ball-ball collisions — the court stops being a pass-through

- **Status:** Accepted
- **Date:** 2026-12-07
- **Deciders:** sebastian + assistant

## Context

The extra-ball and toxic-ball power-ups (ADR 0013) put two — or more — balls
on the court, but the balls ignored each other: they passed straight through,
which reads as a bug every time it happens. The player asked for the missing
rule: multiple balls bounce off each other, they do not pass through.

The balls already share one physics path — walls, paddles, and power-up walls
all reflect them — so the question was where a ball-ball clash belongs and
what "bounce" should mean for two identical circles.

## Decision

### A clash is elastic, along the normal

Two overlapping balls are treated as equal-mass circles in an elastic
collision: they exchange the velocity components along the normal between
their centres and keep their tangential ones, and the overlap is separated by
half a diameter each. Speed is preserved — the rally's acceleration still
belongs to paddle hits alone, so a clash never speeds the game up. A pair
already separating is only separated, never re-reflecting; a pair that meets
exactly (a fresh spawn landing on a live ball) resolves along a fixed
direction, so the outcome is deterministic and never divides by zero.

### The clash is physics, not a rule choice

Ball-ball collisions are always on: there is no config knob. A ball passing
through another ball is not a playable variant, it is a rendering lie, and the
player asked for the fix rather than the option. The ruleset (ADR 0014) keeps
the knobs that change *how* the game is played; this changes what the balls
are.

### The curse stays with the paddle

A toxic ball's curse belongs to the paddle that strikes it (ADR 0013). A
clash between balls is purely physical: a toxic ball that meets an ordinary
one does not spread the curse. Extending it would turn every multi-ball rally
into a contagion sweep, which is a different game.

### Exits resolve the ghosts

A ball that has crossed the goal line is on its way out; the score resolves it
at the end of the tick. Such a ball does not clash, and is not clashed with —
a ghost must not deflect the live ball it overlaps on its way out. Pairs are
visited in a fixed order, so the resolution is deterministic and the
prediction stays in lockstep with the authority (ADR 0005).

## Consequences

### Positive

- Multi-ball play finally reads right: balls deflect each other and rallies
  develop real geometry instead of pass-throughs.
- The clash is deterministic and cheap (one pass over pairs), so prediction
  and the authority cannot disagree, and the tick cost is negligible.
- The ruleset is untouched: no new config, no protocol change, no contract
  drift — the balls were already `Vec<Ball>` on the wire.

### Negative

- A clash can redirect a ball into a paddle or wall it would otherwise have
  missed; multi-ball rallies are less predictable than single-ball ones. That
  is the point of the feature, but it does change rally shape.
- The resolution is a single pass per tick: a ball pushed into a third ball
  by a clash meets the third next tick. With two or three balls this is
  invisible; a large crowd of balls would want an iterative solver, which the
  court does not need.

## Alternatives considered

- **A config knob for collisions** — rejected: a pass-through ball is a bug,
  not a variant; the ruleset is for playable choices, not for rendering lies.
- **Inelastic or damped clashes** — rejected: energy loss would make multi-
  ball rallies die out, and the elastic exchange is the rule players expect
  from "bounce off each other".
- **Collisions as a power-up effect** — rejected: the player asked for the
  balls' natural behaviour, not for a mechanic that springs off a drop.
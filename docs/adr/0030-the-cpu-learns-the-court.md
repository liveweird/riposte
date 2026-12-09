# ADR 0030 — The CPU learns the court

- **Status:** Accepted
- **Date:** 2026-12-09
- **Deciders:** sebastian + assistant

## Context

The CPU's intercept forward-integrates the sim's own flight math — the curl
and the wall reflection, tick by tick — so the CPU aims at the curve the ball
actually flies (ADR 0019). But it explicitly ignored the magnets and the
bricks: "Bricks, magnets, and paddles are ignored: the CPU re-aims every
`reaction_ticks`, so any deviation self-corrects." That was honest while the
court was empty. The court has since grown: the magnets bend every ball within
their reach (ADR 0025), and the bricks stand in the centre and reflect the
rally (ADR 0026). The CPU still aimed at a flight the ball no longer flies —
the field and the wall were blind spots in the opponent.

## Decision

### The intercept models the flight the ball actually flies

The prediction now runs the sim's own math tick by tick: the magnets' bend,
the curl, the wall reflection, and the brick strike — forward-integrated until
the ball crosses the CPU's plane. Where the court bends or blocks the rally,
the CPU aims at the bend or the block.

### One source of the bend and the strike

The magnets' kick is lifted out of `step_magnets` into a per-ball `bend` that
the live tick and the prediction both run; the brick strike is the sim's own
`bounce_bricks`, run against the prediction's own copy of the bricks. No math
is mirrored: a regression in the bend or the strike moves the CPU's aim with
the rally, because there is only one source.

### The prediction clones the bricks

A hypothetical strike destroys its brick in the prediction, exactly as in the
rally; the court's own bricks wait for the real tick. The clone is small — the
cap holds the field at twelve — and runs on the reaction cadence, not every
tick.

### What is still ignored, and why

The paddles, the ball-ball clashes, the nitro, the power-ups, and the
magnets' ageing are still ignored: the CPU re-aims every `reaction_ticks`, so
any deviation self-corrects. A ball-sprung drop that changes the ball's speed
mid-flight, a field that fades mid-flight, or a wave that spawns mid-flight
is not seen by the prediction — the reaction cadence is the bound of this
approximation, and it is documented as such rather than hidden.

### The prediction reads the live config

The magnets' reach and force are match-config knobs (ADR 0029); the bend the
CPU models is the bend the config sets, so a match played at a wider or
weaker field gives the CPU a wider or weaker read.

## Consequences

### Positive

- The CPU's aim is honest: it models the flight the ball actually flies, bend
  and block included, instead of a flight the grown court no longer produces.
- The field and the wall join the CPU's read — the court's newest mechanics
  are no longer blind spots in the opponent.
- One source of the bend and the strike: the live tick and the prediction run
  the same math, so neither can drift from the other.

### Negative / accepted costs

- The prediction is an approximation of the live court: a magnet that fades or
  a wave that spawns mid-flight is not seen. The reaction cadence absorbs the
  deviation — the CPU re-aims every `reaction_ticks` — and the bound is
  documented, not hidden.
- The bricks are cloned per prediction: a small allocation on the reaction
  cadence. The cap holds the field at twelve, so the clone is bounded.

## Alternatives considered

- **Leaving the intercept blind to the field and the wall** — rejected: both
  ADRs named this follow-up; a CPU that aims at a flight the court no longer
  produces is not an opponent, it is a wall with a paddle.
- **Modelling the paddles too** — rejected: the CPU's own paddle is the
  prediction's destination, not part of its path; the human's paddle does not
  bend the ball before the CPU's plane.
- **A per-tier sense of the field** — rejected: the tiers differ in reaction
  and aim, not in what the court is; every tier reads the same court, as the
  sense already gates the drops and not the flight.
- **Running the live tick itself per prediction tick** — rejected: the tick
  moves the paddles, ages every clock, and scores points; the prediction needs
  the ball's flight, not the court's fate, and the clone-and-integrate gives
  it exactly that.
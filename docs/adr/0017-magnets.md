# ADR 0017 — Magnets — the paddle bends the rally

- **Status:** Accepted (amended by [ADR 0025](0025-the-magnets-float.md): the
  fields now float as court objects at the centre, no longer anchored to a
  paddle)
- **Date:** 2026-12-07
- **Deciders:** sebastian + assistant

## Context

The court already lets a paddle raise a wall and let a second ball join, but
the ball's path is always pure Pong: straight lines off walls and paddles. The
player asked for a force the court had never had — a magnet that pulls the
ball toward the paddle, and its mirror, one that pushes it away. A magnet is
the first power-up that acts on the ball at a distance, without anything
touching anything.

## Decision

### Two fields, one mechanic

The magnet arrives as two power-up kinds — `magnet_attract` and `magnet_repel`
— because the enum is the contract: a kind is what the wire, the renderer, and
the spawn list all key on, and "pull" and "push" are different reads at a
glance. Both spring off a paddle like the wall, and both run on the paddle's
own effect timer.

### The field is a reach, not a ray

A magnet acts on every ball within `MAGNET_RANGE` of its paddle's plane,
pulling or pushing along the line between ball and paddle, with a constant
strength per tick. Constant force inside the reach keeps the bend predictable;
a falloff or inverse-square would make the same magnet feel like two different
power-ups depending on where the ball happens to be. The force bends the
velocity before the balls move, so this tick's motion already carries it.

### The field sums, and the ceiling holds

A paddle may carry both magnets; the ball feels their sum, so equal
strengths cancel and the ball flies straight. After the field, the ball's
speed is capped at `max_ball_speed` with the direction preserved — the magnet
bends a rally, it never accelerates it past the rules the player set.

### The reach is what the player sees

A force is invisible, so the renderer spreads a translucent disc of exactly
`MAGNET_RANGE` around a paddle carrying a magnet — cool for the pull, hot for
the push — pulsing gently with the match tick. The disc is drawn at the
generated constant, so the field the player sees is the field the simulation
ticks.

## Consequences

### Positive

- The rally gains a force for the first time: a magnet turns close quarters
  into a real contest of bends, and the two polarities give the holder a
  choice of games.
- The magnet is pure state — it rides the paddle's existing effects and the
  existing effect timer, so the protocol grows two enum members and nothing
  else, and prediction stays in lockstep with the authority.
- The CPU needs no change: it plays the ball it is given, and a bent ball is
  still the ball it tracks.

### Negative

- A magnet near the goal line can bend a ball that was already going out back
  into the court — a save — or finish it off. Both read as the magnet doing
  its job, but the line between "save" and "ghost" is now a force away.
- Two magnets on one paddle cancel; a holder who springs both has spent two
  drops for silence. The rule is honest about it, but the waste is real.

## Alternatives considered

- **One kind with a polarity field** — rejected: the polarity would have to
  ride the effect, changing the shape of every effect on the wire for a
  distinction the kind already carries.
- **A config knob for strength or reach** — rejected for now: the force is a
  feel constant like the wall's depth; the ruleset stays for the knobs that
  change the match, and a magnet tuning can follow if players ask.
- **Magnets that move the paddle instead** — rejected: the ask was a ball
  that bends, and a magnetic paddle is a different power-up with a different
  feel.
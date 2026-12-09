# ADR 0028 — The controls reverse: a debuff that inverts the paddle

- **Status:** Accepted
- **Date:** 2026-12-09
- **Deciders:** sebastian + assistant

## Context

The court's traps — a shorter paddle, a slower paddle, a cursed ball — only ever
weaken a paddle. The player's kept comment from the original four asked for a
different kind of trouble: a debuff that reverses the controls. Not a paddle
that is worse, but a paddle that is no longer yours — up pulls down, down pulls
up, and the rally is steered by the wrong hand. This is the last of the four the
court had not yet grown.

## Decision

### A debuff that inverts the paddle

A new power-up, `ControlsReversed`, springs off a paddle like the other paddle
power-ups and inverts its controls for the standard effect window: while the
effect runs, up pulls the paddle down and down pulls it up. It is a trap —
`positive` returns false — so it joins the shorter and slower paddles and the
cursed ball as one of the court's negatives, and the shield turns it aside like
every other drop (ADR 0023).

### The reversal is a property of the paddle, not of the input

The inversion lives in the paddle's movement, not in the keyboard or the CPU
policy: while the effect runs the paddle moves against its own input. Whoever
steers it — the player at the keyboard or the CPU — is reversed the same way, so
the debuff is symmetric and honest. It needs no new input plumbing and no new
protocol message: it rides the existing effect machinery and the generated
contract, and the CPU's power-up sense already reads it as the trap it is.

### The debuff is loud

A reversed paddle is fatal to miss, so the renderer makes it unmistakable: the
paddle pulses with its gem hue — a jarring rose — over the charge's hot orange,
for as long as the effect runs. The drop on the court wears the same hue, so the
trouble reads at a glance, before it is caught.

## Consequences

### Positive

- The court grows a trap that changes how the paddle is steered, not just how
  well it plays: a new kind of trouble the rally has to read.
- The debuff is symmetric — it inverts the CPU exactly as it inverts the player —
  so it is a fair trap, and it needs no new input or protocol plumbing.
- The loud look makes the debuff fair: a player who sees the rose pulse knows
  their controls are inverted, rather than blaming the paddle.

### Negative / accepted costs

- A reversed paddle is disorienting by design: the player's muscle memory works
  against them for the window. That is the debuff, and the window is short.
- The CPU does not compensate for the inversion — it steers by the wrong hand
  like the player does. Modelling the field so the CPU could read and dodge the
  reversal better is a follow-up of its own, not a mechanic this slice owes.

## Alternatives considered

- **Reversing the controls only for the player** — rejected: a debuff that
  traps the player but not the CPU is not a trap, it is a handicap; the
  inversion is a property of the paddle, so it inverts whoever steers it.
- **A dedicated reversed field on the paddle** — rejected: the debuff is exactly
  a timed paddle effect, so it rides the existing effect machinery rather than
  adding a field the renderer and the contract would both have to carry.
- **Reversing the action button too** — rejected: the action button spends a
  held buff and is not a direction; inverting it would spend the wrong buff, not
  the wrong way. Only up and down reverse.
- **A configurable duration** — deferred: the window is the standard effect
  window for now; promoting the debuff's tuning to the match config is the same
  tuning slice the magnets and bricks are waiting on.
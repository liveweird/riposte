# ADR 0022 — The CPU's ice: the policy banks the freeze and spends it when the rally turns

- **Status:** Accepted
- **Date:** 2026-12-08
- **Deciders:** sebastian + assistant

## Context

ADR 0020 landed the action button, the buff inventory, and the freeze for human
players first, and it was explicit that the CPU sat the mechanic out: *"The CPU
does not spend — yet … teaching the policy to bank and spend is a follow-up, not
a prerequisite."* This is that follow-up. The player noticed the CPU never
touching the ice and asked for it to wield the mechanic too.

## Decision

### The sense decides, and the sense now sees the ice

The CPU's tier sense — blind, wary, hunting — already decided how it treated the
power-ups drifting toward its plane (ADR 0013). That sense now also sees buff
pickups: the drop the CPU chases is one thing, a power-up or a buff alike, so
the bank is governed by the same vocabulary as the chase. The easiest tier stays
blind to the ice and never spends it; the middle tier is wary and the hardest
hunts, exactly as with the power-ups. The tiers keep their meaning — the easy
CPU is still the passive, beatable one.

### The spend is an offensive moment

The freeze is a weapon pointed at the human, not a shield for the CPU: an icicle
spend locks the far paddle, so the CPU spends it to win a point, not to save
one. The policy spends when the CPU holds a freeze, a ball is closing on the
human's plane, and the cadence allows — the ice is thrown at the moment the
rally turns on it, neither hoarded for a rally that may never come nor dumped
the instant it is banked.

### The cadence paces the spend

The sim spends one buff per press, so the press edge already stops the CPU from
emptying the inventory tick by tick. A cooldown paces the presses further: the
CPU wades its ice out over the rally instead of spending it all in one burst, so
the freeze reads as a decision rather than a dump.

### The sim, the contract, and the server are untouched

The policy is the CPU's own — pure state, driven tick by tick, the same seed
replaying the same match. The server already drives the seated CPU through
`Cpu::input`, so it inherits the policy for free. No TS-derived type moves, so
the generated contract is byte-identical.

## Consequences

### Positive

- The CPU is a fuller opponent: it banks the ice and spends it when the rally
  turns on it, so the mechanic reads on both sides of the net.
- The tiers keep their meaning — the easy CPU stays passive and beatable, the
  hard CPU wields the ice.
- The spend is deterministic and tested: the same seed replays the same match,
  and the policy's tests pin the trigger, the gating, the cadence, and the bank.

### Negative / accepted costs

- The easy CPU never uses the ice, so an easy match still plays the human-only
  rule; that is the tier's point, and widening it is a one-line change.
- The spend is a gamble: the icicle takes about a second to land, so a fast ball
  can reach the human before the freeze does. The CPU reads the moment, not the
  icicle's flight.

## Alternatives considered

- **The CPU spending on every difficulty** — rejected: the easy tier is the
  beatable, passive one, and handing it a point-winning weapon would blunt the
  tiers. Widening it is a one-line change if the player prefers.
- **Spending with no cadence** — rejected: the press edge paces one spend per
  press, but the cooldown is what keeps the CPU from reading as a machine
  emptying its inventory in a burst.
- **Spending defensively, to save a point** — rejected: the freeze locks the far
  paddle, so it is a weapon pointed at the human, not a shield; spending it to
  defend would waste it.
- **A separate buff-sense knob per tier** — rejected: the tier sense already
  decides how the CPU treats the court's drops; folding the ice into it keeps
  one vocabulary instead of a second knob.
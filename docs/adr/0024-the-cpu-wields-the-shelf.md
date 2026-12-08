# ADR 0024 — The CPU wields the shelf: every tier spends the buffs it holds, each at its moment

- **Status:** Accepted
- **Date:** 2026-12-08
- **Deciders:** sebastian + assistant

## Context

ADR 0023 grew the shelf to five buffs but kept the CPU's hand on the ice: the
policy pressed only when the bank's front was a freeze, and it named the cost —
*"Teaching the policy to wield the full shelf is a documented follow-up."* The
player noticed the CPU still not wielding the buffs it caught. This is that
follow-up: the CPU now wields the whole shelf, each buff at its own moment, with
the spend and its cadence unchanged.

## Decision

### The front of the bank decides what; the moment decides when

The spend stays first-in first-out (ADR 0023): a press spends only the buff at
the front of the bank. What is new is that every kind has its own moment — the
state question that makes the CPU press:

- **Freeze** — a ball is closing on the human's plane. The offensive moment: the
  icicle lands where the human must defend. Unchanged from ADR 0022.
- **Rapid** — a ball is closing on the CPU's own plane. The defensive moment:
  the burst of speed covers the ground.
- **Shield** — a paddle-sprung power-up is drifting toward the CPU's plane. The
  window rises and turns it aside.
- **Nitro** — a ball is closing on the human and none is closing on the CPU. The
  court-wide burst hastens the threat without hastening the oncoming one.
- **Fireball** — one sits at the front and none is already in flight. A landing
  wins the point outright; spending another while one crosses would be waste.

### Every tier wields the whole shelf

The spend is open to every tier (ADR 0022): the sense gates the chase, not the
spend. The easy CPU does not go out of its way for the buffs, but whatever it
catches — whatever the kind — is its to spend when the moment comes.

### The cadence and the queue are unchanged

The spend cooldown still paces the presses, so the CPU wades the shelf out over
the rally instead of emptying the inventory in one burst. And the CPU presses
only for the front: a rapid at the front with no moment keeps the hand off the
button even when ice behind it would have one — the order the player built
(ADR 0023) binds the CPU too.

## Consequences

### Positive

- The CPU is a real opponent for the whole mechanic now: it catches buffs and
  spends them, so the bank reads as a shared resource with two players rather
  than a player-only toy.
- Every moment is a pure state question — testable, deterministic, and the same
  seed replays the same match.
- The policy stays small and legible: one match of five moments, no new state and
  no new knobs.

### Negative / accepted costs

- The moments are simple heuristics, not an optimisation: the CPU spends the
  nitro on a plain "the rally favours it" reading and may turn a beneficial
  power-up aside with the shield. They are legible, not optimal.
- The queue still binds the CPU's hand: a buff caught without a moment — a rapid
  while no ball closes on the CPU, say — waits at the front, and the buffs behind
  it wait too. The cost ADR 0023 accepted for the human now lands on the CPU too.

## Alternatives considered

- **A kind-selective spend for the CPU** — rejected: the spend is first-in first-
  out for the human (ADR 0023); a CPU that skipped ahead in the bank would read
  as arbitrary and break the one-vocabulary rule.
- **Tier-gating the spend** — rejected: ADR 0022 settled that the spend is open
  to every tier and the sense gates the chase; gating the spend as well would
  return the easy CPU to passivity.
- **Pressing whenever the bank is non-empty** — rejected: spending the fireball
  or the nitro at random wastes the court's strongest tools; each buff has a
  moment worth waiting for.
- **Shielding only against harmful power-ups** — rejected for now: the window
  turns aside whatever drifts toward the plane; a per-kind shield policy is a
  tuning refinement, not a mechanic.
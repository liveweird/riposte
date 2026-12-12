# ADR 0033 — The shot must strike: a projectile takes effect only on a hit

- **Status:** Accepted
- **Date:** 2026-12-12
- **Deciders:** sebastian + assistant

## Context

ADR 0020 hurled the icicle and ADR 0023 the fireball as projectiles you can
watch coming — and both were explicit that the effect landed on arrival
*regardless of the icicle's height*: the target plane **was** the target. An
icicle dodged in y still froze the paddle it was aimed at, and a fireball that
crossed an empty plane still won the point outright.

That made the projectile's stated promise hollow. ADR 0020 sold the icicle as
"a projectile you can watch coming … gives the defender a moment to reposition"
— but repositioning changed nothing, because the effect landed no matter where
the paddle stood. The shot was a tell with no counterplay: a freeze, or a lost
point, could arrive from a shot that never came near the defender. The player
spotted exactly this — a projectile's effect triggering even when it had not
hit them.

## Decision

### The effect lands on a strike, not on the plane

A projectile now takes effect only if the paddle it is bound for is actually in
its path when it arrives. The strike reads the paddle's live extent the same way
the ball's rebound does — the projectile's height must be covered by the paddle
(`covers`). An icicle that arrives at a height the far paddle has vacated
freezes nobody; a fireball that crosses an empty plane wins no point. Both
spend themselves on the empty plane and the rally goes on.

### The dodge becomes the counterplay

The projectile is now a threat that can be beaten. The defender who reads the
shot and steps out of its height defeats it — the repositioning ADR 0020
promised finally matters. The spend is still the attacker's decision, but the
payoff is no longer guaranteed: the fireball's point and the freeze's hold both
now require the landing to connect.

### The snapshot is untouched

The change is confined to *when* the effect lands. The same icicles and
fireballs ride the wire, the same fields, the same `serde(default)` snapshots —
so prediction and authority stay in lockstep and nothing downstream drifts. A
miss simply leaves the projectile list one tick earlier than a landing would.

### The court marks the strike and the miss

The renderer infers the two outcomes from the state diff it already takes: a
freeze that lands (`frozen_ticks` leaving rest) is a strike and rings the court
in frost, a fireball that lands rings it in fire, and a projectile that vanishes
with no freeze and no point spent itself on the empty plane — a quiet fizzle
that is the tell the dodge worked. This is the court's juice, not a rule; the
simulation knows none of it.

## Consequences

### Positive

- The projectile finally carries the counterplay its design promised: a shot can
  be read and dodged, and the rally rewards the defender who does.
- The freeze and the fireball are no longer guaranteed payouts — a well-timed
  dodge turns them aside, so the bank reads as a risk the attacker weighs rather
  than a button that always works.
- The change is confined to when the effect lands; the snapshot, the wire, and
  the prediction are untouched, so nothing downstream drifts.

### Negative / accepted costs

- A fireball is now beatable, so spending one is a gamble rather than a
  near-certain point — the shelf's strongest buff is weaker than it was, by
  design.
- The CPU does not yet dodge projectiles deliberately; its steering reads the
  ball, not the shot. Teaching it to step aside is a follow-up, as with teaching
  it to spend.
- A projectile that misses reads as spent on the empty plane with no strike to
  ring, so the court is briefly quieter than a landing would be. That silence is
  the tell that the dodge worked.

## Alternatives considered

- **Keep the landing on the plane** — rejected: the effect landed no matter
  where the paddle stood, so the dodge the projectile promised never worked and
  the shot was a tell with no counterplay.
- **Aim the projectile at the paddle's current position** — rejected: a
  projectile that curved toward the paddle would erase the dodge entirely and
  turn the shot back into a guaranteed payout.
- **Let a miss fly on past the plane** — rejected: a shot that kept flying after
  its target would read as a bug and clutter the court; the plane is where the
  shot dies either way.
- **Widen the strike by the projectile's radius** — rejected: the projectile is a
  point on the wire and the ball's rebound reads the paddle's raw extent, so the
  strike reads it the same way — one test for both.
# ADR 0020 — The action button and usable buffs: the court hands you ice

- **Status:** Accepted (amended by [ADR 0033](0033-the-shot-must-strike.md):
  the icicle takes effect only if the far paddle is actually in its path — a
  dodge beats the shot instead of freezing whoever was aimed at; the bank, the
  spend, and the freeze itself are unchanged)
- **Date:** 2026-12-08
- **Deciders:** sebastian + assistant

## Context

Power-ups have always fired the instant they are caught (ADR 0013): the court
decides when the benefit lands. The player asked for the opposite shape — a
resource you hold and spend at a moment of your choosing. This milestone adds
that shape in its first form: an **action button**, a per-player **buff
inventory**, and one usable buff, **freeze**. Catch a freeze and it banks; spend
it and an **icicle** flies down the court and locks the far paddle in ice.

Rapid, shield, and nitro are queued as a fast-follow; this slice ships the
mechanic and one buff so the shape is proven before the shelf grows.

## Decision

### A resource you hold, not a moment that happens to you

A usable buff is banked into the catching paddle's inventory when it is caught
and spent later, at the player's chosen moment. The inventory is capped at three
(`MAX_BUFFS`); the action button spends the first freeze held, one per press.
Unlike a power-up — which rewrites the sim the tick it is caught — a banked buff
changes nothing until it is spent, so the rally keeps its shape while the
inventory fills.

### Acquisition: won on the court

Buff pickups drop onto the court on a cadence of their own — rarer and slower
than power-up spawns (`BUFF_SPAWN_MIN_TICKS`/`BUFF_SPAWN_MAX_TICKS`, at most one
on court at a time) — and are caught by the paddle that reaches them, banking
into that paddle's inventory. Usable buffs are a scarcer prize than power-ups,
so the court doles them out more carefully.

### The icicle: a projectile, not a hitscan

Spending a freeze fires an icicle from the spending paddle's plane toward the
far paddle. It travels in a straight line at a fixed speed
(`ICICLE_SPEED`), ignores the walls — it never bounces — and freezes its target
on arrival. The target is read from the direction of travel: an icicle flying
right is bound for the right paddle, and the freeze lands on arrival regardless
of the icicle's height. A projectile you can watch coming gives the defender a
moment to reposition; a hitscan would give them none.

### Freeze: immobilisation with a clock

An icicle that lands freezes the paddle where it stands: the paddle cannot move
while `frozen_ticks` is positive (`FREEZE_TICKS`, about a second of effective
immobility once the tick's own ageing is counted). The freeze is the sim's own
state, aged in the effects step, so prediction and the authority stay in
lockstep. A point ages a frozen paddle but never ices one.

### The banked survives the point

Banked inventory survives a point. A point clears the court — every icicle in
flight and every buff pickup waiting — but keeps the player's assets, so the
inventory you earned is the inventory you carry into the next rally. The court
resets; the bank does not.

### The action button: held, spent on the press

`Input.action` is a held boolean. The sim spends a buff on the press's rising
edge — `Paddle.action_held` remembers the previous tick — so a key that stays
down spends one buff, not one per tick. The wire carries the held state; the
edge is the sim's to read.

### The CPU does not spend — yet

The CPU does not use buffs in this slice: its steer keeps the action button
neutral. The mechanic lands for human players first; teaching the policy to
bank and spend is a follow-up, not a prerequisite.

### The constants stay private

The buff's tuning — freeze duration, inventory cap, icicle speed, spawn cadence
— lives as private sim constants. They are not MatchConfig knobs and not
generated into the web contract: the web renders icicles, frost, and the
inventory from the snapshot, and the rules remain the simulation's single
source of truth. The snapshot grows the fields it needs to draw; nothing else
rides the wire.

## Consequences

### Positive

- The court gains a resource dimension it never had: hold ice, and spend it
  when the rally turns on a single moment.
- The icicle is legible — a projectile in flight, a frost look on the iced
  paddle, a burst and a shake on landing — so the mechanic reads without a
  tutorial.
- The shape generalises: rapid, shield, and nitro slot into the same inventory
  and the same action button, so the fast-follow adds buffs, not machinery.

### Negative

- One usable buff is a thin shelf: the inventory can hold three freezes and the
  only spend is ice, so the first days of the mechanic are a one-trick bank.
- The freeze is a strong effect — a full stop for about a second — and the
  icicle is quick, so a well-timed spend can decide a rally outright before the
  defender has read the shot.
- The CPU sitting this out means online and CPU matches play a slightly richer
  human-only rule until the policy learns to spend.

## Alternatives considered

- **Instant activation, power-up style** — rejected: the whole ask was a
  resource held and spent at will; a buff that fired on catch would be a
  power-up by another name.
- **Hitscan freeze (no projectile)** — rejected: an icicle that lands the
  instant it is spent gives the defender no moment to react and nothing to
  watch; the projectile is the tell.
- **Inventory cleared on a point** — rejected: the bank is the reward for
  catching; wiping it on a point would punish the conceding player twice and
  make the inventory a momentary rather than a carried asset.
- **A MatchConfig knob per buff constant** — rejected: the tuning is the
  simulation's, not the player's; exposing it would put rules on the wire that
  the predictions and the CPU do not read.
- **The CPU spending from day one** — rejected: the mechanic is the milestone;
  teaching the policy to bank and spend is a separate decision with its own
  tuning, and it rides a fast-follow rather than blocking the shape.
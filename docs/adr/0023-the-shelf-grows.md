# ADR 0023 — The shelf grows: rapid, shield, nitro, and fireball join the bank

- **Status:** Accepted (amended by [ADR 0033](0033-the-shot-must-strike.md):
  the fireball wins the point only if the far paddle is actually in its path —
  a fireball that crosses an empty plane wins nothing and spends itself; the
  shelf, the spend, and the fireball itself are unchanged)
- **Date:** 2026-12-08
- **Deciders:** sebastian + assistant

## Context

ADR 0020 landed the action button, the buff inventory, and one usable buff —
freeze — and was explicit that the shelf was thin: *"One usable buff is a thin
shelf … the first days of the mechanic are a one-trick bank."* It queued rapid,
shield, and nitro as a fast-follow; this is that follow-up, plus a fourth the
player asked for: fireball. The mechanic and its shape were proven with ice, so
this slice grows what the shelf holds — four new buffs, each with its own spend
and its own legibility.

## Decision

### The spend is first-in, first-out

ADR 0020 spent "the first freeze held". The shelf is no longer all ice, so the
spend reads the bank the way it is: the oldest buff, whatever its kind, is the
one spent. A press spends `buffs.first()` and removes it. The bank is a queue,
not a kind-select; the order you caught them is the order you spend them.

### Rapid: a brief burst of speed

Spending a rapid quickens the spender's paddle — a `PaddleFaster` effect with a
window of its own (`RAPID_TICKS`, shorter than the standard `EFFECT_TICKS`), a
burst rather than a lasting change. It reuses the power-up's effect, so the
paddle already knows how to move faster; only the duration is the rapid's own.

### Shield: a window that turns power-ups aside

Spending a shield raises the spender's shield for its window (`SHIELD_TICKS`).
While it is up, the power-ups drifting toward the spender's plane are turned
aside: the drop is removed and no effect lands. The shield guards against the
power-ups the court throws at the paddle's plane — it does not touch
ball-sprung drops or the buff pickups — and it ages with the paddle's other
clocks.

### Nitro: the whole court runs hot

Spending a nitro sets a global timer (`NITRO_TICKS`, a very short burst) that
multiplies every ball's motion by `NITRO_FACTOR`, clamped to the speed ceiling
so the burst stays playable. The boost rides on the motion, never on the ball's
own `vel`, so a bounce during the burst reflects the true velocity. It is
court-wide: the nitro one paddle spends hastens the balls for both sides.

### Fireball: the point, won on landing

Spending a fireball flies a fireball from the spender's plane toward the far
paddle, at the same quick crossing as an icicle (`FIREBALL_SPEED`). It is its
own projectile — a separate `Fireball` and its own step, the icicle machinery
untouched — and on landing the spender wins the point: the far side loses it.
The target is read from the direction of travel, as with the icicle. A point
clears the fireballs beneath the landing, as it clears the icicles.

### The court doles the shelf evenly

Buff pickups now spawn uniformly from the five kinds — the draw comes off the
same `spawn_rng` the court already seeds. What paces them is the court's
rarity — at most one pickup, on a slow spawn cadence — not the draw. The shelf
is small, so a uniform draw keeps every buff reachable.

### The CPU keeps its ice — for now

The CPU still spends only ice, and its spend is now FIFO-consistent: it presses
only when the buff it would spend — the oldest — is the ice it wants
(`buffs.first() == Freeze`). A rapid banked ahead of the freeze keeps the CPU's
hand off the button. Teaching the policy to wield the full shelf is a
documented follow-up.

### The constants stay private; the snapshot grows

The tuning — the three windows, the nitro factor, the fireball speed — lives as
private sim constants, as with ADR 0020: not MatchConfig knobs, not generated
into the web contract. The snapshot grows the fields the wire carries: the new
`BuffKind` variants and the `Fireball` type, `GameState.fireballs` which the
renderer draws in flight, and the `Paddle.shield_ticks` and `GameState.nitro_ticks`
clocks that ride the snapshot for the contract and the prediction. Each is
`serde(default)`, so pre-slice snapshots stay parseable. Nothing else rides the
wire; the shield's and nitro's on-court looks are a fast-follow.

## Consequences

### Positive

- The shelf is a shelf: four buffs with four different shapes — a burst, a
  ward, a court-wide hastening, and a point-winning shot — so the bank reads as
  a decision, not a one-trick spend.
- The shape generalised as promised: the fast-follow added buffs, not machinery.
  The inventory, the action button, and the spend edge are unchanged.
- Every buff is deterministic and tested: the same seed replays the same match,
  and the tests pin each spend, the FIFO order, the shield's turn-aside, the
  nitro's boost, and the fireball's landing.

### Negative / accepted costs

- The CPU spends only ice, so on a bank of mixed buffs it may never press — the
  bank is first-in first-out and append-only, so a rapid caught ahead of the ice
  keeps the CPU's hand off the button for the rest of the match. Wielding the
  full shelf is a follow-up.
- A rapid spent while a `PaddleFaster` power-up is already running rewrites that
  effect's remaining window down to the rapid's shorter burst, so the spend can
  shorten a speed boost that was already running.
- The nitro is court-wide, so spending it hastens the balls for the spender's
  rival too; the burst is a shared moment, not a private edge.
- The fireball is strong — it wins the point outright on landing — and the
  crossing is quick, so a well-timed spend can decide a rally the same way a
  well-timed freeze can.

## Alternatives considered

- **Spending by kind, freeze first** — rejected: the bank is a queue of what
  you caught, and a kind-priority spend would let a later-caught ice jump a
  banked rapid, reading as arbitrary. FIFO is the order the player built.
- **Rapid as a new effect kind** — rejected: the paddle already moves faster
  under `PaddleFaster`; a separate effect would duplicate the movement for no
  new behaviour, only a new duration.
- **Nitro scaling the ball's `vel`** — rejected: scaling the motion keeps the
  true velocity intact, so a bounce during the burst reflects where the ball is
  really going; scaling `vel` would bend the rally's geometry.
- **Fireball reusing the icicle step** — rejected: the icicle freezes and the
  fireball scores, and folding the two into one step would couple two different
  landings; separate projectiles keep each legible.
- **A weighted or tiered buff draw** — rejected: the shelf is small and the
  court's rarity already paces the drops; a weighted draw would add a knob to
  tune for no clear gain.
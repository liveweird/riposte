# ADR 0013 — Milestone 6: power-ups — the court becomes a minefield

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** sebastian + assistant

## Context

Every milestone so far has kept the court pure: two paddles, one ball, and the
physics of a rally. Milestone 6 makes the court itself a player of the game —
power-ups spawn in the middle band, spring when struck or caught, and alter the
rules of the rally for a few seconds.

Power-ups are the first feature to touch the simulation core **and** the wire
contract since M3/M5, and the first to make the state genuinely multi-entity:
the toxic ball and the extra ball break the one-ball assumption that every
layer — sim, CPU, protocol, renderer, smoke test — was written against. So the
design is decided up front, in full, before any code is written.

## Decision

### The catalog — eight, always on, every match, every mode

| | power-up | springs on | valence | effect on the activator |
|---|---|---|---|---|
| a | ball faster | ball | + | all balls speed up |
| b | paddle longer | paddle | + | your paddle grows |
| c | paddle shorter | paddle | − | your paddle shrinks |
| d | paddle faster | paddle | + | your paddle moves faster |
| e | paddle slower | paddle | − | your paddle moves slower |
| f | extra ball | ball | + | a second ball joins the court |
| g | wall | paddle | + | a full-height barrier rises behind your paddle |
| h | toxic ball | ball | − | a cursed ball joins; striking it curses the striker |

Two activation mechanics, one per family:

- **Ball power-ups** (a, f, h) spring when the **ball** strikes them. Their
  effects are **global** — "ball faster" speeds up every ball, and extra ball
  and toxic ball join the court — so there is no last-hitter tracking: a
  spring from either side bends the whole rally. The toxic ball's curse is the
  exception: it falls on whoever strikes it, so a bad shot can spring a trap.
- **Paddle power-ups** (b–e, g) spring when a **paddle** touches them. The
  **toucher** receives the effect, whichever paddle it was.

**Valence describes the effect on the activator.** Positives help you; negatives
(c, e, h) are traps — dodge them with your paddle, and watch that your own shots
do not drift into one.

### Spawn rules

- A seeded RNG lives **in the match state** and drives spawning, so the
  simulation stays deterministic and replayable: the server seeds it from the
  wall clock, the browser from `Math.random`.
- One power-up spawns every ~6–9 seconds, at a random position in the court's
  middle band, **at most two on court** at once, and **at least a minimum
  distance apart**.
- Ball power-ups (a, f, h) **sit still** where they spawn — the ball springs
  them. Paddle power-ups (b–e, g) **drift slowly toward the nearest paddle's
  plane**: the middle band is out of a paddle's reach, so the drift is what makes
  them catchable. Either way a power-up **expires untouched after ~12 seconds**.
- When a point is scored, the court clears — every live power-up is removed, so
  every point starts clean.

### The rules each power-up bends

- **Effects last ~8 seconds** and each carries its own timer. Re-collecting an
  effect **refreshes the timer** rather than stacking. Conflicting size/speed
  effects combine multiplicatively and are **clamped**, so no paddle can become
  absurd.
- **Effects persist across points** (they live on their own timers, not on the
  rally), but spawns clear on the point.
- **"Ball faster" speeds up all balls** — one rule, the whole rally accelerates.
- **The wall** is a full-height vertical barrier just behind the paddle's plane:
  the ball bounces off it and cannot pass; a point cannot be scored past it.
- **Multi-ball is uncapped** — every activation of f adds a ball. Scoring keeps
  it sane: **only the last ball's exit scores**; an earlier exit simply vanishes
  with no point, so the court can never be won by a lucky extra ball.
- **The toxic ball** lives ~10 seconds. Every strike on it curses the hitter —
  slower paddle, smaller paddle, for the effect duration. If the toxic ball is
  the **last ball alive when it expires**, the court respawns a fresh ball at
  the centre, served toward a **seeded-random side** — so toxic-ball play can
  never dead-end into zero balls.

### The court reads at a glance

Power-ups and their effects are distinguishable at a glance, and the
renderer — never the sim — owns the look:

- Each power-up is a glowing gem coloured by kind: warm hues help, cold
  and sickly hues are the traps.
- Active effects are visible on the paddle they run on: one orb per
  effect, coloured like the gem it came from, orbiting the paddle at its
  live height — so even the speed effects, which a paddle's own body
  cannot show, are visible.
- The toxic ball is tinted sickly green and pulses while it lives; the
  wall rises as a translucent barrier behind the paddle's plane.
- A spring bursts particles where the power-up stood and sounds its own
  voice; the expiry of an untouched power-up stays silent.

### The CPU keeps playing pure Pong

The policy tracks the most threatening ball in multi-ball play and ignores
power-up spawns entirely. A power-up-hunting CPU stays a future door; the
policy's simplicity is part of what makes it cheap to run and easy to beat.

## Consequences

### Positive

- One deterministic core, extended in place: the same tick drives local, CPU,
  and online play — the new rules exist nowhere else.
- The contract grows honestly: the paddle carries its live size and speed, so
  the renderer draws exactly what the sim computes — no visual lie.
- Multi-ball's last-exit scoring is a strict generalisation of today's rule:
  with one ball it behaves exactly as before, so existing matches are untouched
  in behaviour.
- Seeded spawning in the state keeps server, WASM, and client prediction exact.

### Negative

- The state shape changes (`ball` becomes a collection), rippling through sim,
  CPU, protocol, WASM, renderer, events, and smoke test — the widest single
  change in the repo so far.
- Negative effects can feel unfair to a player who springs a trap by accident;
  the traps are visible, dodgeable, and the valence is the point.
- Uncapped balls mean the court can fill with chaos — the renderer and the smoke
  test must stay sane under it, and the last-exit rule is the fairness anchor.

## Alternatives considered

- **Effects-only paddle model** — the sim keeps the paddle fixed and the
  renderer resizes it. Rejected: the sim and the renderer could disagree about
  the paddle's real size, and clamping and combination rules would have to live
  outside the core.
- **Stacking effects** — re-collecting doubles the effect. Rejected: the court
  becomes a math problem, and clamping has no ceiling to clamp against.
- **A power-up-hunting CPU** — the policy dodges negatives and seeks positives.
  Rejected for now: it doubles the policy's complexity for a CPU that is meant
  to be beatable, and the tier system (ADR 0008) already owns "how hard is the
  CPU".
- **Fixed spawn cadence** — every 7 seconds, always. Rejected: the ~6–9 s
  random window keeps rallies from synchronising to a metronome.
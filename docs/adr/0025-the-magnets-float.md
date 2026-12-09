# ADR 0025 — The magnets leave the paddle: they are objects floating mid-court

- **Status:** Accepted
- **Date:** 2026-12-08
- **Deciders:** sebastian + assistant

## Context

ADR 0017 grew the first force the court had ever felt: two magnet power-ups
whose fields hung on the paddle that caught them, pulling or pushing every
ball within reach of the paddle's plane. The field read well, but it read
*as a paddle's property* — a hidden aura on a paddle, drawn as a translucent
disc. The player asked for a different image: the magnet is a thing the court
has, floating in the middle, bending the rally from wherever it sits.

## Decision

### A catch deploys an object, not an aura

Catching a magnet power-up no longer arms the paddle. It deploys a floating
`Magnet` object at the court's centre — the serve corridor's own point — and
the object is what the field is anchored to. The field reaches `MAGNET_RANGE`
from the object's position, not from any paddle's plane, and it bends every
ball inside that reach whichever side it is on.

### The fields sum and cancel, as they did on the paddle

Several magnets may float at once — an attract from one catch and a repel from
another. Each ball feels the sum of every living field's kick along the line
between ball and object, so an attract and a repel of equal strength still
cancel. The speed ceiling still holds: the field bends a rally, it does not
accelerate it past `max_ball_speed`.

### The window is the magnet's own, and the point clears it

Each object lives for `config.effect_ticks` — the same window the paddle aura
had — and fades when the window runs out. The window is real time: the magnet
ages whether or not the rally is live, exactly like every other court object's
window, so a magnet deployed while a serve is held keeps counting down. A
decided point clears the court's magnets along with every other court object:
the floating magnet is court, like the icicles and the fireballs, not player
state like the banked buffs.

### The shield still turns a magnet aside

The shield's scope is unchanged: a shielded paddle catches nothing that drifts
to its plane, so a shielded catch deploys no magnet. Everything else about
the shield — its window, its read — stands.

## Consequences

### Positive

- The magnet reads as a place on the court rather than a secret of a paddle:
  both players see one object, and the contest over it is visible.
- The force no longer privileges a side — a magnet at the centre bends the
  rally toward whoever is near it, and the two players' fields compete on
  even ground.
- The object is one entry on the snapshot (`magnets`), so the renderer, the
  protocol, and the server replay all grow with the existing pool patterns.

### Negative / accepted costs

- The field's pull no longer rewards the catcher's positioning: whoever
  catches it deploys the same object at the same place. The catch is a
  deployment, not a placement — placement is a tuning question for a later
  slice, not a mechanic this slice invented.
- The two paddle-fixed auras are gone; a player who had learned "my magnet
  protects my plane" must relearn the court as a contested middle. That is
  the relearning the player asked for.

## Alternatives considered

- **Keeping the paddle aura and adding the object as a second magnet** —
  rejected: two magnets with two anchoring rules would double the mechanic's
  vocabulary for no new play.
- **Letting the catcher place the magnet** — deferred, then set aside: the
  player revisited placement and chose to keep the object at the court's
  centre, deployed on the catch. Placement would need its own rules (cost,
  range, who may place) and be a slice of its own; the centre deployment
  stands, and no placement mechanic is owed.
- **Clearing the magnet only on its own window, not on the point** — rejected:
  the point-clear invariant ("each rally starts clean") covers every court
  object; a magnet that outlived the point would be the one object the
  invariant did not cover.
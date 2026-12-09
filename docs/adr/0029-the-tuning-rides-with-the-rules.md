# ADR 0029 — The tuning rides with the rules

- **Status:** Accepted
- **Date:** 2026-12-09
- **Deciders:** sebastian + assistant

## Context

The magnets (ADR 0025) and the bricks (ADR 0026) shipped with their tuning as
sim constants: the magnet's reach and force, the brick wave's cadence, the
standing cap, and the ghost window. Both ADRs deferred the same follow-up —
promote the tuning to the match config so a match can be played at its own
rules. The player asked for the same thing from the other side: the knobs
should be tunable per match, and the settings panel should show them.

## Decision

### The constants become config knobs

Five constants move from the sim into `MatchConfig`: `magnet_range` and
`magnet_force` (ADR 0025), and `brick_wave_ticks`, `brick_cap`, and
`brick_ghost_ticks` (ADR 0026). The constants remain the single source of
truth — the config's `Default` and the wire defaults both fold to them — so a
match that names none of the new knobs plays exactly the game the court has
always played.

### The wire defaults keep old configs parseable

Each field carries a `serde(default)` wired to its constant. A config that
names none of the new knobs — every config written before this slice — parses
and folds to the standing tuning, exactly as the spin knob folded when it
arrived (ADR 0019). The facade's round-trip fixture names none of the new
knobs, so the wire default is proven by the test that sends a pre-slice config.

### The sim reads its own tuning

`step_magnets` bends within `config.magnet_range` at `config.magnet_force`;
`step_bricks` waves at `config.brick_wave_ticks`, up to `config.brick_cap`,
ghosting for `config.brick_ghost_ticks`; `with_config` seeds the wave countdown
from the config. The countdown is runtime state; the cadence is the knob.

### The bounds fold at the door, on both sides

The core sanitises each knob into the bounds the client folds to as well:
reach `[0, 32]`, force `[0, 100]`, cadence `[1, 3600]`, cap `[0, 32]`, ghost
window `[0, 600]`. Zero reach and zero force mean the field bends nothing; a
cadence of one tick waves every tick; a cap of zero stands no bricks. The
settings panel clamps identically, so a hand-edited setting can never wedge a
match.

### The panel grows five controls

The player-facing settings panel gains a control per knob — reach and force as
sliders, the three brick knobs as numbered fields — with defaults derived from
the generated constants (Tenet 1: nothing hand-mirrored). The renderer scales
the magnet's field disc to the config's reach, so the drawn field is exactly
the field the sim bends within.

## Consequences

### Positive

- The court's newest tuning becomes playable: a match can be configured with a
  wider or weaker field, a faster or slower wall, or no bricks at all.
- Old configs keep playing: the wire defaults fold every pre-slice config to
  the standing game, and the facade's round-trip fixture proves it.
- The renderer never draws a stale reach: the field disc scales with the
  config, so what the player sees is what the sim bends within.

### Negative / accepted costs

- Five more knobs on the wire and five more controls on the panel: the config
  grows, and the player has more to tune. The shared bounds and the generated
  defaults keep the surface safe.
- The magnet's force is invisible: a player who turns it up feels the ball
  bend harder but sees no change in the field. The reach is what the player
  sees; the force is what the rally feels.

## Alternatives considered

- **Leaving the tuning as constants** — rejected: both ADRs named this
  follow-up, and the player asked for the knobs to be tunable per match.
- **Config-only knobs, no panel controls** — rejected: the player asked for
  the knobs on the settings panel; a knob the player cannot reach is not a
  knob.
- **A single "tuning preset" knob** — rejected: a preset hides the bounds and
  the defaults; five named knobs fold into the bounds the core already
  sanitises to, and each reads on the panel for what it is.
- **Rebuilding the field geometry per snapshot** — rejected: the disc geometry
  is shared and scaled by the mesh; rebuilding geometry per frame would waste
  what the pool exists to save.
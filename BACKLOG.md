# Backlog

The repo's running list of work not yet shipped. Each top-level item is
tagged: `[next]` is the immediate next slice, `[todo]` is ordered but
later, `[new]` is an item added here that the player has not promoted
yet, `[parked]` and `[blocked]` are on hold. Done items are removed,
not struck through. The order below is the order the player set on
2026-12-09.

## The current chunk

- [next] **Slice 4 / ADR 0027 — the point highlight becomes a replay.**
  The camera's four choreographies give way to a ~1.5s real-time replay
  of the rally before the point, played over an extended post-point
  hold.
- [next] **ADR 0028 — the reversed-controls debuff.** The kept comment
  from the original four: a debuff that reverses the controls.

## Deferred follow-ups

- [todo] **Magnet placement**
  ([ADR 0025](docs/adr/0025-the-magnets-float.md)). Let the catcher place
  the magnet instead of it always deploying at court centre; needs its
  own rules — cost, range, who may place.
- [todo] **Tuning knobs → match config**
  ([ADR 0026](docs/adr/0026-the-bricks-wave-in.md),
  [ADR 0025](docs/adr/0025-the-magnets-float.md)). Magnet range and
  force, and the brick wave cadence, cap, and ghost window, are constants
  today; promote them to the match config so they are tunable per match.
- [todo] **CPU models the field & bricks**
  ([ADR 0024](docs/adr/0024-the-cpu-wields-the-shelf.md),
  [ADR 0026](docs/adr/0026-the-bricks-wave-in.md)). The CPU's intercept
  ignores magnet bending and bricks; modelling them makes the CPU
  smarter.

## Docs hygiene

- [new] **ADR 0005's stale `TODO(contract)` note**
  ([docs/adr/0005-client-prediction.md](docs/adr/0005-client-prediction.md)).
  The protocol mirror is generated now (`make contract`); the note that
  it grows "until the ts-rs codegen lands" is stale.
- [new] **ADR 0006's open-ended tuning note**
  ([docs/adr/0006-serve-rules.md](docs/adr/0006-serve-rules.md)).
  "Further tuning is deferred to playtest" is open-ended; pin it to a
  concrete follow-up or close it.
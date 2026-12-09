# Backlog

The repo's running list of work not yet shipped. Each top-level item is
tagged: `[next]` is the immediate next slice, `[todo]` is ordered but
later, `[new]` is an item added here that the player has not promoted
yet, `[parked]` and `[blocked]` are on hold. Done items are removed,
not struck through. The order below is the order the player set on
2026-12-09.

## Docs hygiene

- [new] **ADR 0005's stale `TODO(contract)` note**
  ([docs/adr/0005-client-prediction.md](docs/adr/0005-client-prediction.md)).
  The protocol mirror is generated now (`make contract`); the note that
  it grows "until the ts-rs codegen lands" is stale.
- [new] **ADR 0006's open-ended tuning note**
  ([docs/adr/0006-serve-rules.md](docs/adr/0006-serve-rules.md)).
  "Further tuning is deferred to playtest" is open-ended; pin it to a
  concrete follow-up or close it.
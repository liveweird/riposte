# ADR 0014 — Game configuration — the player sets the rules

- **Status:** Accepted
- **Date:** 2026-12-07
- **Deciders:** sebastian + assistant

## Context

Every match has been played by the same immutable constants: 11 points, a
serve at 16 units/s, power-ups every ~6–9 seconds, effects lasting ~8
seconds. The court has one rhythm, and the player who wants a slow chess
match or a frantic minefield has no way to get it.

The configuration must travel the same roads every rule has travelled: the
authoritative server and the WASM core must agree on it exactly (Tenet 1),
old snapshots must stay parseable, and a knob a client sends over the wire
must never be able to wedge the tick loop.

## Decision

### The config — one struct, the whole rulebook

`MatchConfig` (riposte-core) carries the eleven knobs a match can bend:
winning score, ball speed, per-hit acceleration, the speed ceiling, serve
delay, the spawn window's bounds, the power-up cap, drop lifetime, effect
duration, and toxic-ball lifetime. Its `Default` is built from the same
constants the court has always used — one source of truth — so a match
played with the default config plays exactly the game the court always
played.

### The config rides the state, not a side channel

`GameState` carries its config. A snapshot therefore carries the rules that
produced it, and client-side prediction reconciles wholesale: prediction and
authority can never disagree about the rules, because there is only one
place the rules live. Old snapshots without the field parse as the defaults
(`serde(default)`), so the wire stays backward compatible.

### The server honours what the client sends — sanitised

`join_cpu` carries the config; the server rebuilds the waiting match with
it and sanitises on the way in (`MatchConfig::sanitized`). Every knob folds
into a playable range: a reversed spawn window never reverses, a zero ball
speed never serves, a thousand-point match never runs, and the speed ceiling
never sits below the serve speed. The config a client sends is untrusted;
the config that ticks is always sane. Online 2P keeps the default rules
until room codes carry settings of their own.

### The client tunes six knobs, persisted

The Settings panel exposes the knobs that change how a match feels: points
to win, ball speed, rally acceleration, drop frequency (relaxed/normal/
frantic — a scale on the generated spawn window), effect duration, and the
power-up cap. The rest keep their defaults. The panel's defaults derive
from the generated constants — never hand-kept mirrors — and settings
persist to localStorage, folding malformed storage back to the defaults.
Changing a setting restarts a local match so the new rules take effect at
once; the panel is hidden in online mode, where the rules are not the
player's to set.

## Consequences

### Positive

- One knob set, one source of truth: the same rules tick the server, the
  WASM core, and prediction; the client builds configs from generated
  constants, so nothing can drift.
- Sanitisation is a single rule applied at one door (the constructor), so
  no tick site ever needs to defend against absurd input.
- Old snapshots and old clients keep working: the field is optional on the
  wire and defaults to the game the court always played.

### Negative

- The state shape grows by one field, rippling through the protocol, the
  WASM facade, the renderer fixture, and the smoke test.
- Configuration is per-match, not per-room: an online 2P match cannot yet
  be tuned, which is honest but incomplete until room codes (next
  milestone) carry settings.

## Alternatives considered

- **A config message separate from the state** — the rules travel beside
  the snapshots. Rejected: two places the rules live means two places they
  can disagree; the state carrying them makes disagreement unrepresentable.
- **Server-side defaults only** — the client asks, the server picks.
  Rejected: the player's chosen rules are part of the request, and the
  server already trusts the client for difficulty; the sanitiser is the
  defence, not the restriction.
- **Unbounded knobs with clamping at each tick site** — defend at the
  point of use. Rejected: every tick site becomes a potential panic under
  absurd input; one door (the constructor) is easier to audit than a dozen.
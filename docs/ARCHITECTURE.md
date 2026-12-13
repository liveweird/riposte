# Riposte — Architecture

> Living document, kept current with the code (see [`TENETS.md`](./TENETS.md)).
> Significant decisions are recorded in [`adr/`](./adr).

## Overview

Riposte is a browser Pong clone. All game rules live in one deterministic
simulation core (`riposte-core`, Rust) that compiles to **native** (for the
authoritative server) and **WebAssembly** (for the browser client). The server is
the source of truth for online play; clients render state and send input.

```
            ┌────────────────────────────────────────────────┐
            │              riposte-core  (Rust)              │
            │  deterministic simulation — physics, rules,   │
            │  scoring.  fixed timestep, zero I/O.          │
            │        compiles to:  native  +  wasm          │
            └──────────────┬─────────────────────┬──────────┘
                    native │                     │ wasm
                           ▼                     ▼
        ┌──────────────────────────┐   ┌─────────────────────────────┐
        │   riposte-server (Rust)   │   │      riposte-web (TS)       │
        │   Axum + tokio            │   │   Three.js renderer         │
        │   authoritative host:     │◄──►   + input + prediction      │
        │   rooms, match, state     │ WS  │   runs local & online     │
        └──────────────────────────┘prot └─────────────────────────────┘
```

## Layers & dependencies

Dependencies point one way only:

| Crate               | Role                                          | Depends on            |
| ------------------- | --------------------------------------------- | --------------------- |
| `riposte-core`      | Pure simulation: state, physics, scoring      | — (leaf)              |
| `riposte-protocol`  | WebSocket message contract                    | `riposte-core`        |
| `riposte-server`    | Authoritative game host (Axum)                | `core`, `protocol`    |
| `riposte-wasm`      | wasm-bindgen facade exposing the core to JS   | `core`                |
| `riposte-web` (TS)  | Renderer + input + network client             | `wasm`, `protocol`    |

The wasm path runs through `riposte-wasm` so `riposte-core` never depends on
wasm-bindgen (see [ADR 0004](./adr/0004-hotseat-via-webassembly.md)).

- The **simulation** never touches the DOM, the clock, or a socket.
- The **renderer** never mutates simulation state; it only reads snapshots.
- The **soundscape** rides the renderer's inferred events; audio never touches
  the simulation ([ADR 0010](./adr/0010-sound.md)).
- **Transport** (local keyboard vs WebSocket vs CPU policy) is swappable behind
  the same simulation API.

## The simulation contract

`riposte-core` exposes a fixed-timestep tick:

```text
(state, [left_input, right_input])  ──tick──►  (next_state)
```

- Fixed timestep (`sim::TICK_RATE`), deterministic, no I/O.
- Inputs are abstract: keyboard, CPU policy, and network all feed the same sim.
- State is serializable, so the same types travel over the wire and into WASM.

## Data flow (online match)

1. Client opens `/ws` and names its room: `create_room` (hosting, with its
   rules) or `join_room` (with the host's code). The server seats it and
   replies `Seated` — the room's code, the assigned `player_id`, and the
   rules; an unknown code or a full room is refused with `Error`
   ([ADR 0015](./adr/0015-room-codes.md)).
2. The lobby pushes `Lobby` on every change — who is in and who is ready. The
   match begins once both paddles are taken, both are ready, and the court is
   waiting, serving toward the player who completed the pair; until then the
   state stays `Waiting`.
3. The server's tick loop advances every room's `riposte-core` at
   `sim::TICK_RATE` and broadcasts a `Snapshot` every tick; clients re-anchor
   their prediction to it and render.
4. Clients send `Input`; the server applies it to that paddle on the next tick.
   Meanwhile the client predicts ahead locally with the same core and its own
   input only — every snapshot re-anchors it, so the server always wins
   ([ADR 0005](./adr/0005-client-prediction.md)).
5. When a client disconnects its seat is freed — so a refreshed player can
   rejoin with the same code — and the match resets, since a rally cannot
   continue with an empty paddle; the room goes when the last paddle empties.
6. After a point the ball waits at centre for `sim::SERVE_DELAY_TICKS` before
   serving toward the player who conceded
   ([ADR 0006](./adr/0006-serve-rules.md)).

## Data flow (hotseat match)

Two humans share one machine; no server is involved ([ADR 0004](./adr/0004-hotseat-via-webassembly.md)):

1. The client loads `riposte-wasm` (the sim core compiled to WebAssembly) and
   creates a `Game`.
2. A fixed-timestep loop in the browser ticks the core at `sim::TICK_RATE`,
   feeding both paddles' keyboard intent (`W`/`S` left, arrows right; each
   player's action button sits by their movement keys — the outer shift).
3. The loop renders `Game::state_json` — shaped exactly like the server's
   `Snapshot` — through the same renderer, so one draw path covers both modes.
4. A finished match is restarted by creating a fresh `Game` (the Rematch
   button); switching modes tears the other session down completely.

## Data flow (vs-CPU match)

A human against the server ([ADR 0011](./adr/0011-online-vs-cpu.md); the CPU
policy itself is [ADR 0008](./adr/0008-cpu-opponent.md)):

1. The client connects and sends `join_cpu` with the chosen difficulty and
   rules; the server seats the `riposte-core` policy in a room of its own on
   the right paddle and starts at once, serving toward the human.
2. The human drives the left paddle with the same keyboard intent as online
   play; prediction and re-anchoring work exactly as in an online match — the
   predicted right paddle runs neutral, and the snapshots correct it.
3. A finished match restarts through Rematch (the room restarts at once — the
   policy needs no consent); a difficulty change restarts the match so it takes
   effect at once.

> **Contract generation.** The web client's TypeScript types
> (`web/src/protocol.ts`) and the simulation constants
> (`web/src/sim-constants.ts`) are generated from the Rust side via `ts-rs`
> and a small generator (`make contract`) and committed; CI fails if
> regenerating them changes the files
> ([ADR 0007](./adr/0007-generated-contract.md),
> [ADR 0012](./adr/0012-post-milestone-cleanup.md)).

## Determinism note

The simulation uses `f64` for positions and velocities. IEEE-754 arithmetic is
deterministic for the basic operations we use, which is sufficient for now. If we
ever need strict cross-platform determinism (e.g. rollback netcode), we will move
the core to fixed-point integers — the public contract and API stay the same.

## Milestones

- **0 — contracts & quality scaffolding:** done — repo, tenets/ADRs, CI, lints,
  and the sim + protocol contracts.
- **1 — web client + server wiring:** done — Three.js renderer, WS protocol,
  and a playable online rally.
- **2 — local hotseat & HUD:** done — the `riposte-wasm` facade; two humans on
  one keyboard with the core simulated in-browser; on-screen score and player
  indicator.
- **3 — feel & polish:** done — client-side prediction with snapshot
  re-anchoring ([ADR 0005](./adr/0005-client-prediction.md)); a serve delay
  after each point and a documented rally-pacing curve
  ([ADR 0006](./adr/0006-serve-rules.md)).
- **4a — CPU opponent:** done — a local vs-CPU mode driven by a deterministic
  policy in the sim core, with Easy/Medium/Hard tiers
  ([ADR 0008](./adr/0008-cpu-opponent.md)).
- **4b — richer GFX (incl. 3D):** done — a slight-tilt perspective 3D scene
  with renderer-side juice (trail, particles, screen shake, score pop); the
  sim and the contract are untouched
  ([ADR 0009](./adr/0009-rich-gfx.md)).
- **4c — sound:** done — a synthesised soundscape (serve, paddle hit, wall
  bounce, score) on the renderer's inferred events, with a persisted mute
  toggle; no contract change
  ([ADR 0010](./adr/0010-sound.md)).
- **5 — online vs CPU:** done — the server seats the CPU policy for a lone
  joiner (`join_cpu`), replacing the browser-side CPU facade; one CPU path,
  one draw path ([ADR 0011](./adr/0011-online-vs-cpu.md)).
- **6 — power-ups:** done — the court becomes a minefield: eight power-ups
  spring off balls or paddles, effects run on their own timers, and the state
  goes multi-entity (multi-ball, seeded spawning in the state, the wall, the
  toxic ball); the CPU keeps playing pure Pong
  ([ADR 0013](./adr/0013-power-ups.md)).
- **7 — game configuration:** done — the player sets the rules: match length,
  ball speed, rally acceleration, drop frequency, effect duration, and the
  power-up cap; the config rides the state, the server sanitises what clients
  send, and settings persist between visits
  ([ADR 0014](./adr/0014-game-configuration.md)).
- **8 — room codes:** done — online play becomes invitational: the server
  hosts rooms, a host generates a shareable code, a guest joins with it, both
  mark ready and the match starts; a room outlives a departing paddle
  ([ADR 0015](./adr/0015-room-codes.md)).
- **9 — ball-ball collisions:** done — balls bounce off each other instead of
  passing through: equal-mass elastic clashes along the collision normal, the
  curse stays with the paddle, ghosts never clash
  ([ADR 0016](./adr/0016-ball-ball-collisions.md)).
- **10 — magnets:** done — the court gains a force: a magnet pulls the ball
  toward its paddle or pushes it away, the fields sum and the speed ceiling
  holds, and the renderer draws the reach the simulation ticks
  ([ADR 0017](./adr/0017-magnets.md)).
- **11 — bricks:** done — the court gains a third kind of object: bricks stand
  in the centre, the ball bounces off them and breaks them down, and the wall
  the rally leaves erodes for the match
  ([ADR 0018](./adr/0018-bricks.md)).
- **12 — spin:** done — the paddle curls the ball: a moving paddle imparts
  signed spin at contact, a spinning ball bends in flight with its speed
  untouched, and the CPU's prediction forward-integrates the curve
  ([ADR 0019](./adr/0019-spin.md)).
- **13 — the action button and usable buffs:** done — the court gains a
  resource: catch a freeze to bank it in a per-player inventory, spend it with
  the action button to fire an icicle that ices the far paddle where it stands;
  the bank survives the point, and the CPU sits this one out
  ([ADR 0020](./adr/0020-action-buffs.md)).
- **14 — the point highlight:** done — a decided point cues the camera: four
  choreographies play over the serve hold, each an offset from rest, so the
  1:1 ball tracking is never given up
  ([ADR 0021](./adr/0021-point-highlight.md)).
- **15 — the cpu's ice:** done — every tier spends the freeze it holds when
  the rally turns; the sense still decides the chase, so the easy tier stays
  passive and beatable
  ([ADR 0022](./adr/0022-cpu-ice.md)).
- **16 — the shelf grows:** done — rapid, shield, nitro, and fireball join the
  bank; the spend is first-in first-out whatever the kind, and a fireball that
  lands wins the point outright
  ([ADR 0023](./adr/0023-the-shelf-grows.md)).
- **17 — the cpu wields the shelf:** done — every tier spends the buffs it
  holds, each at its own moment — the front of the bank decides what, the
  moment decides when
  ([ADR 0024](./adr/0024-the-cpu-wields-the-shelf.md)).
- **18 — the magnets leave the paddle:** done — a caught magnet deploys a
  floating object at the court's centre, bending every ball within its reach
  until it fades — the fields sum and cancel, and the point clears them
  ([ADR 0025](./adr/0025-the-magnets-float.md)).
- **19 — the bricks wave in:** done — the court starts with no wall; every so
  often a wave of one to three bricks ghosts in at random central spots,
  solidifies, and stands until the ball breaks it — the field is rebuilt by
  waves and eroded by the rally
  ([ADR 0026](./adr/0026-the-bricks-wave-in.md)).
- **20 — the point highlight becomes a replay:** done — when a point is decided
  the renderer replays the ~1.5 s of rally before it — a ghost ball traces the
  path of the ball that left while the camera follows — and the hold grows to
  fit it
  ([ADR 0027](./adr/0027-the-point-highlight-becomes-a-replay.md)).
- **21 — the controls reverse:** done — a caught debuff inverts the paddle — up
  pulls down, down pulls up — for the effect window, inverting the CPU exactly
  as it inverts the player, and the paddle pulses its jarring rose so the
  trouble reads at a glance
  ([ADR 0028](./adr/0028-the-controls-reverse.md)).
- **22 — the tuning rides with the rules:** done — the magnets' reach and force
  and the bricks' cadence, cap, and ghost window leave the sim constants for
  match-config knobs — old configs fold to the standing game, the settings
  panel tunes them, and the field disc scales to the reach
  ([ADR 0029](./adr/0029-the-tuning-rides-with-the-rules.md)).
- **23 — the cpu learns the court:** done — the intercept now models the
  magnets' bend and the bricks' strike, forward-integrating the sim's own
  flight math, so the CPU aims at the flight the ball actually flies — the
  field and the wall are no longer blind spots in the opponent
  ([ADR 0030](./adr/0030-the-cpu-learns-the-court.md)).
- **24 — the replay plays the whole court:** done — the playback records the
  whole court — both paddles, the standing bricks and their ghosting, the
  power-ups adrift, the icicles and fireballs in flight — and while it plays
  the live court yields to its echoes, so the moment replays as the whole
  court did it, destruction included
  ([ADR 0031](./adr/0031-the-replay-plays-the-whole-court.md)).
- **25 — the court wears a theme:** done — generated textures dress the court
  as a station deck in space and every kind wears a mesh shaped like what it
  does; the trail becomes a ribbon, and the sim and the contract are untouched
  ([ADR 0032](./adr/0032-the-court-wears-a-theme.md)).
- **26 — the shot must strike:** done — the icicle and the fireball take
  effect only if the paddle they are bound for is actually in their path; a
  dodge beats the shot and spends it on the empty plane, and the court rings
  the landing or fizzles the miss
  ([ADR 0033](./adr/0033-the-shot-must-strike.md)).
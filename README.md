# Riposte

A two-player **Pong** clone that runs in the browser — online against a
server-authoritative Rust backend (including a server-driven CPU opponent),
or local hotseat with the same simulation core compiled to WebAssembly and run
in the browser.

> **Status:** Milestone 6 — playable. Online play (two browsers), local
> hotseat (two players, one keyboard), and a server-driven CPU opponent
> (Easy/Medium/Hard) all work on a slight-tilt 3D court with trail,
> particle, and screen-shake juice plus a synthesised soundscape; online
> clients predict ahead locally and re-anchor to the authoritative server.
> Power-ups make the court a minefield: eight power-ups spring off balls and
> paddles, with multi-ball, a wall, and a toxic ball
> ([ADR 0013](docs/adr/0013-power-ups.md)).
> The player sets the rules — match length, ball speed, acceleration, drop
> frequency, effect duration, and the power-up cap — persisted between visits
> ([ADR 0014](docs/adr/0014-game-configuration.md)).
> Online play is invitational: a host generates a room code, a guest enters
> it, both mark ready, and the match starts
> ([ADR 0015](docs/adr/0015-room-codes.md)).
> Balls bounce off each other instead of passing through — multi-ball rallies
> develop real geometry
> ([ADR 0016](docs/adr/0016-ball-ball-collisions.md)).
> Magnets bend the rally: a field pulls the ball toward the paddle or pushes
> it away, drawn at exactly the reach the simulation ticks
> ([ADR 0017](docs/adr/0017-magnets.md)).
> Bricks stand in the court's centre: the ball bounces off them and breaks
> them down, and the wall the rally leaves erodes for the match
> ([ADR 0018](docs/adr/0018-bricks.md)).
> A moving paddle curls the ball with spin: the spinning ball bends in
> flight, its speed untouched, and the CPU's prediction models the curve
> ([ADR 0019](docs/adr/0019-spin.md)).
> The court hands you ice: catch a freeze to bank it, spend it with the action
> button to fire an icicle that ices the far paddle where it stands — and the
> bank survives the point
> ([ADR 0020](docs/adr/0020-action-buffs.md)).
> A decided point gets its highlight: the camera plays a move — a swoop, a
> lean, a settle, a wide orbit — over the serve hold, and the ball tracking is
> never given up
> ([ADR 0021](docs/adr/0021-point-highlight.md)).
> The CPU wields the ice too: every tier spends the freeze it holds when the
> rally turns, while the tier sense still decides the chase
> ([ADR 0022](docs/adr/0022-cpu-ice.md)).
> The shelf grows: rapid, shield, nitro, and fireball join the bank, spent
> first-in first-out whatever the kind — and a fireball that lands wins the
> point outright
> ([ADR 0023](docs/adr/0023-the-shelf-grows.md)).
> The CPU wields the whole shelf: every tier spends the buffs it holds — ice,
> rapid, shield, nitro, fireball — each at its own moment, the bank still
> first-in first-out
> ([ADR 0024](docs/adr/0024-the-cpu-wields-the-shelf.md)).
> The magnets leave the paddle: a caught magnet deploys a floating object at
> the court's centre, bending every ball within its reach until it fades
> ([ADR 0025](docs/adr/0025-the-magnets-float.md)).
> The bricks wave in: the court starts with no wall; every so often a wave of
> bricks ghosts in at random central spots, solidifies, and stands until the
> ball breaks it
> ([ADR 0026](docs/adr/0026-the-bricks-wave-in.md)).
> The point highlight becomes a replay: when a point is decided the game
> replays the ~1.5 s of rally before it — a ghost ball traces the path of the
> ball that left while the camera follows
> ([ADR 0027](docs/adr/0027-the-point-highlight-becomes-a-replay.md)).
> The controls reverse: a caught debuff inverts the paddle — up pulls down,
> down pulls up — for the effect window, and the paddle pulses its jarring rose
> so the trouble reads at a glance
> ([ADR 0028](docs/adr/0028-the-controls-reverse.md)).
> The tuning rides with the rules: the magnets' reach and force and the
> bricks' cadence, cap, and ghost window become match-config knobs — the
> settings panel tunes them, and a config that names none folds to the
> standing game
> ([ADR 0029](docs/adr/0029-the-tuning-rides-with-the-rules.md)).
> The CPU learns the court: the intercept now models the magnets' bend and the
> bricks' strike, forward-integrating the sim's own flight math, so the CPU
> aims at the flight the ball actually flies
> ([ADR 0030](docs/adr/0030-the-cpu-learns-the-court.md)).

Two paddles, one ball, first to 11. Play online, hotseat, or against the CPU
— on a 3D court that keeps growing.

## Stack

| Concern    | Choice                                   |
| ---------- | ---------------------------------------- |
| Game core  | Rust → native + WebAssembly              |
| Server     | Rust, Axum + tokio (authoritative, WS)   |
| Client     | TypeScript + Three.js + Vite             |
| Quality    | CI-gated fmt / clippy / tests / audit    |

Full design lives in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md); the
decision log is [`docs/adr/`](docs/adr); our working rules are
[`docs/TENETS.md`](docs/TENETS.md).

## Repository layout

```
riposte/
├── Cargo.toml              # cargo workspace
├── Makefile                # task orchestration
├── rust-toolchain.toml     # pinned toolchain + components
├── .github/workflows/ci.yml
├── docs/                   # tenets, architecture, ADRs
├── crates/
│   ├── riposte-core/       # deterministic simulation (native + wasm)
│   ├── riposte-protocol/   # WebSocket message contract
│   ├── riposte-server/     # authoritative game host (Axum)
│   └── riposte-wasm/       # wasm-bindgen facade for the browser
└── web/                    # TypeScript + Three.js client
```

## Development

Prereqs: Rust (stable) and Node. For hotseat development also the
`wasm32-unknown-unknown` target and the wasm-bindgen CLI matching the
`wasm-bindgen` version in `Cargo.lock` (`brew install wasm-bindgen`).

```sh
make check    # full Rust gate: format check + clippy + tests
make wasm     # generate web/src/wasm bindings (gitignored build artifact)
make contract # regenerate the generated TypeScript from the Rust contract
```

The contract types and simulation constants are generated, never hand-edited:
after changing the Rust contract, run `make contract` (it needs
`web/node_modules`) — CI fails if regenerating the committed files changes
them.

Web gates, from `web/`: `npm run check` (Biome), `npm run typecheck`,
`npm test` (unit tests), `npm run build`. Run `make wasm` once before the
first web gate on a fresh clone — the client imports the generated bindings.

Play locally without Docker: `cargo run -p riposte-server` plus
`npm run dev` in `web/`. For the packaged deployment, see
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## License

TBD.
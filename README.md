# Riposte

A two-player **Pong** clone that runs in the browser — online first, built on a
deterministic Rust simulation core shared by the authoritative server and the
WebAssembly client.

> **Status:** Milestone 0 — contracts & quality scaffolding. Not yet playable.

Two paddles, one ball, first to 11. It starts 2D and grows toward 3D; two human
players now, a CPU opponent and richer GFX later.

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
│   └── riposte-server/     # authoritative game host (Axum)
└── web/                    # TypeScript + Three.js client (milestone 1)
```

## Development

Prereqs: Rust (stable) and Node.

```sh
make check    # full gate: format check + clippy + tests
make test     # run the test suite
make lint     # clippy (warnings are errors)
make fmt      # format
```

Running the server/client end-to-end arrives with Milestone 1.

## License

TBD.
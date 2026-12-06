# Riposte — Deployment

> How to run Riposte locally on [OrbStack](https://orbstack.dev). Both methods
> package the same two services: `riposte-server` (the authoritative game
> server) and `riposte-web` (nginx serving the built client and proxying `/ws`
> to the server). See [ADR 0003](./adr/0003-deployment-topology.md) for why the
> topology is two services.

## Prerequisites

- OrbStack with Docker **and** Kubernetes enabled.
- Nothing else — the container images are built locally by either method below.

## Docker Compose

```sh
docker compose up --build
```

Open <http://localhost:8000>. Stop with `docker compose down`.

## Verifying a running stack

`make smoke` drives a full client lifecycle through the deployed topology:
two players join, the match starts, input flows to both clients, keep-alive
round-trips, and a third connection is refused. It needs a clean stack —
connected clients occupy the paddle slots, so restart the server first if a
previous client is still connected:

```sh
docker compose restart riposte-server
make smoke    # or: WS_URL=ws://host:port/ws make smoke
```

CI runs the same script against a freshly built stack on every push.

## Kubernetes

Build the images first (Compose does this for you, or build them directly):

```sh
docker compose build
```

Then deploy:

```sh
kubectl apply -f deploy/k8s/
```

Open <http://localhost:30080> — the `riposte-web` NodePort. Remove everything
with `kubectl delete -f deploy/k8s/`.

OrbStack's Kubernetes runs the images Docker builds directly, so no registry
push is needed; the manifests set `imagePullPolicy: IfNotPresent` to match.

## Notes

- The `riposte-web` image is built from the **repo root** (not `web/`): a Rust
  stage compiles `riposte-wasm` to WebAssembly and generates the JS bindings
  before Vite bundles the client. Nothing binary is committed — the bindings
  are regenerated from source on every image build (see
  [ADR 0004](./adr/0004-hotseat-via-webassembly.md)).
- The game server is **internal** in both setups. `riposte-web` (nginx) is the
  only published entry point; it serves the static client and proxies the
  WebSocket at `/ws` to `riposte-server:3000`.
- The server listens on all interfaces inside its container
  (`RIPOSTE_BIND_ADDR=0.0.0.0:3000`); the binary still defaults to loopback when
  run directly for development.
- A Compose stack and a Kubernetes deployment are **independent** instances; they
  can run at the same time and do not share state.
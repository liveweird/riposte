# ADR 0003 — Deployment topology: two services (nginx + server)

- **Status:** Accepted
- **Date:** 2026-12-05
- **Deciders:** sebastian + assistant

## Context

Riposte must be deployable on local OrbStack, both with Docker Compose and with
Kubernetes. The app has two runnable pieces: the built web client (static assets)
and the authoritative game server (HTTP + WebSocket). We must decide how to
package and expose them. Options considered: a single container in which the Rust
server also serves the static client, or two services — nginx for the static
client plus a reverse proxy, and the Rust server for the game.

## Decision

- **Two services.** `riposte-web` is nginx: it serves the built client and
  reverse-proxies the WebSocket at `/ws` to the server. `riposte-server` is the
  Rust game server and stays **internal**.
- nginx is the only published entry point (Compose: `8000->80`; Kubernetes: a
  NodePort). The server is reached only through it.
- The same images and topology are used for both Compose and Kubernetes; the
  images are built locally and run with `imagePullPolicy: IfNotPresent`.

## Consequences

**Positive**
- Clean separation of concerns: nginx owns static assets and proxying; the server
  binary stays purely about the game.
- Conventional, production-shaped layout that maps directly onto a real ingress
  and TLS later.
- The server needs no static-file-serving code or embedded assets.

**Negative / accepted costs**
- Two containers/pods and an nginx config to maintain instead of one.
- One extra network hop for the WebSocket (nginx → server); negligible locally.

## Alternatives considered

- **Single container (server serves static + WS):** fewer moving parts, but it
  couples static-asset serving into the game binary and departs from the
  conventional split. Rejected in favour of the two-service layout.
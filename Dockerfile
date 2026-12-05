# Multi-stage build for the authoritative Riposte server.
#
#   build   — compiles the release binary from the Cargo workspace.
#   runtime — a slim image carrying only the binary.

# ---- build stage ----
FROM rust:1-slim AS build
WORKDIR /app

# The server depends only on the Cargo workspace; copy manifests and sources.
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
RUN cargo build --release -p riposte-server

# ---- runtime stage ----
FROM debian:bookworm-slim
WORKDIR /app

COPY --from=build /app/target/release/riposte-server /app/riposte-server

# Listen on all interfaces so a reverse proxy (or the host) can reach it;
# override RIPOSTE_BIND_ADDR to change host/port.
ENV RIPOSTE_BIND_ADDR=0.0.0.0:3000
EXPOSE 3000

# Run unprivileged: the server is stateless and needs no writable paths.
USER nobody

CMD ["/app/riposte-server"]
# Multi-stage build for the Riposte web client.
#
#   wasm    — compiles the riposte-wasm facade for wasm32 and generates the
#             JS bindings the client imports.
#   build   — installs deps, drops the bindings in, and builds with Vite.
#   runtime — nginx serves the bundle and proxies /ws to the game server.
#
# The build context is the REPO ROOT so the wasm stage can see
# crates/riposte-wasm (see compose.yaml). Nothing binary is committed: the
# bindings are generated here, from source, on every image build.

# ---- wasm stage ----
FROM rust:1-slim AS wasm
WORKDIR /src

# Manifests first, so the toolchain layer is cached across source edits.
COPY Cargo.toml Cargo.lock ./

# The wasm-bindgen CLI must match the library version pinned in Cargo.lock,
# so derive it from the lockfile instead of pinning it a second time.
RUN set -eux; \
    version=$(awk '/^name = "wasm-bindgen"$/{found=1;next} found && /^version = /{print;exit}' Cargo.lock | sed -e 's/.*"\(.*\)".*/\1/'); \
    test -n "$version"; \
    rustup target add wasm32-unknown-unknown; \
    cargo install wasm-bindgen-cli --version "$version"

# Now the sources: build the facade and generate the bindings.
COPY crates ./crates
RUN cargo build -p riposte-wasm --target wasm32-unknown-unknown --release \
    && wasm-bindgen target/wasm32-unknown-unknown/release/riposte_wasm.wasm \
        --target web --out-dir /bindings

# ---- build stage ----
FROM node:26-slim AS build
WORKDIR /app

# Install dependencies first so this layer is cached across source edits.
COPY web/package.json web/package-lock.json ./
RUN npm ci

# Copy the source, then overlay the bindings generated in the wasm stage.
COPY web ./
COPY --from=wasm /bindings ./src/wasm
RUN npm run build

# ---- runtime stage ----
FROM nginx:alpine

COPY --from=build /app/dist /usr/share/nginx/html
COPY web/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
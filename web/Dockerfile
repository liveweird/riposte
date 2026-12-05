# Multi-stage build for the Riposte web client.
#
#   build   — installs deps and produces the static bundle with Vite.
#   runtime — nginx serves the bundle and proxies /ws to the game server.

# ---- build stage ----
FROM node:26-slim AS build
WORKDIR /app

# Install dependencies first so this layer is cached across source edits.
COPY package.json package-lock.json ./
RUN npm ci

# Copy the source and build the production bundle.
COPY . .
RUN npm run build

# ---- runtime stage ----
FROM nginx:alpine

COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
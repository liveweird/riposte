import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

// The app version rides into the bundle from package.json, so the screen can
// show which build is running without a second source of truth.
const { version } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as { version: string };

// The dev server proxies the game API to the local authoritative server, so the
// client can use a same-origin WebSocket URL in both dev and production.
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  server: {
    proxy: {
      "/ws": {
        target: "ws://localhost:3000",
        ws: true,
        changeOrigin: true,
      },
      "/healthz": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
    },
  },
});

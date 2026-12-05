import { defineConfig } from "vite";

// The dev server proxies the game API to the local authoritative server, so the
// client can use a same-origin WebSocket URL in both dev and production.
export default defineConfig({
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

import { defineConfig } from "vite";

export default defineConfig({
  build: { chunkSizeWarningLimit: 900 },
  server: { proxy: { "/ws": { target: "ws://localhost:8080", ws: true } } },
});

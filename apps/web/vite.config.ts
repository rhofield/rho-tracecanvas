/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const apiTarget = process.env.RHO_TRACECANVAS_API_URL ?? "http://127.0.0.1:7420";
// The server requires a session token on /api. Start it with the same RHO_TRACECANVAS_TOKEN
// so this proxy can present it; the Origin is rewritten to the server's own.
const devToken = process.env.RHO_TRACECANVAS_TOKEN;
const proxyHeaders: Record<string, string> = { origin: apiTarget };
if (devToken) proxyHeaders["x-tracecanvas-token"] = devToken;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: { "/api": { target: apiTarget, changeOrigin: true, headers: proxyHeaders } },
  },
  test: {
    environment: "jsdom",
  },
});

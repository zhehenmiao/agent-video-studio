import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:3000",
      "/media": "http://127.0.0.1:3000",
      "/vendor": "http://127.0.0.1:3000",
      "/skills": "http://127.0.0.1:3000",
      "/mcp": "http://127.0.0.1:3000",
      "/skill.md": "http://127.0.0.1:3000",
      "/health": "http://127.0.0.1:3000",
      "/ws": {
        target: "ws://127.0.0.1:3000",
        ws: true,
      },
    },
  },
});

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// versione_dev: served at "/". In production (Phase 7) VITE_BASE becomes "/<repo-name>/" for GitHub Pages.
export default defineConfig({
  base: process.env.VITE_BASE || "/",
  plugins: [react()],
  server: { port: 5173, strictPort: true },
});

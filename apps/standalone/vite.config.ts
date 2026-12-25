import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // runs from any folder on any static host
  plugins: [react()],
  worker: { format: "es" },
  publicDir: process.env.VITE_ARTIFACT_URL ? false : "public", // artifacts get text packs instead
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1600,
    rollupOptions: { input: { index: resolve(import.meta.dirname, "index.html"), ...(process.env.LAB ? { lab: resolve(import.meta.dirname, "lab.html") } : {}) } },
  },
});

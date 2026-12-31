import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The API runs as its own process on 8000. Proxying keeps the frontend on one
// origin in development, so there is no CORS preflight on every keystroke and
// the same relative URLs work when the built bundle is served by FastAPI.
export default defineConfig(({ mode }) => mode === "browser" ? {
  // Separate entry and output. The static edition has no API proxy or server client.
  root: "browser",
  // Keep JS, CSS, icons and fonts beside the editor, even in a subdirectory.
  base: "./",
  publicDir: "../public",
  plugins: [react(), tailwindcss(), {
    name: "browser-font-licenses",
    generateBundle() {
      for (const family of ["geist", "inter", "source-serif-4"]) {
        const source = readFileSync(`node_modules/@fontsource-variable/${family}/LICENSE`, "utf8");
        this.emitFile({ type: "asset", fileName: `assets/${family}-LICENSE.txt`, source });
      }
    },
  }],
  build: { outDir: "../dist-browser", emptyOutDir: true },
} : {
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:8000", changeOrigin: true },
    },
  },
  build: { outDir: "dist", sourcemap: true },
});

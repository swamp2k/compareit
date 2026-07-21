import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    port: 5173,
    proxy: {
      // `wrangler dev` on 8787 serves the API while Vite serves the SPA.
      "/api": { target: "http://127.0.0.1:8787", changeOrigin: true },
    },
  },
});

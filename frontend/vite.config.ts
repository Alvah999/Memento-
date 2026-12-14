import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // First-party device-trust cookie broker (local Edge Function).
      "/api/device-trust": {
        target: "http://127.0.0.1:54321",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/device-trust/, "/functions/v1/device-trust"),
      },
      "/api": "http://127.0.0.1:8000",
    },
  },
});

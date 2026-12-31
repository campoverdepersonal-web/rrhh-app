import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "path";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      // index.html = App Legajos · mi-puntaje.html = página aparte del personal
      input: {
        main: resolve(__dirname, "index.html"),
        miPuntaje: resolve(__dirname, "mi-puntaje.html"),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:4000",
    },
  },
});

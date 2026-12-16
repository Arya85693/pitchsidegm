import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // three.js (the 3D match view) is one file of about 560 kB that loads only when a match is
    // watched in 3D; every file the rest of the game loads stays under Vite's usual 500 kB.
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // React and the router get a file of their own: it changes rarely, so returning players' browsers keep it.
        codeSplitting: {
          groups: [
            { name: "vendor", test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
            // three.js changes only when it's upgraded, so it gets a file of its own too.
            { name: "three", test: /node_modules[\\/]three[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    setupFiles: ["src/engine/testing/names-from-disk.ts"],
  },
} as Parameters<typeof defineConfig>[0]);

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    setupFiles: ["src/engine/testing/names-from-disk.ts"],
  },
} as Parameters<typeof defineConfig>[0]);

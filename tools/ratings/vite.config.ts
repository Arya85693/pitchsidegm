/**
 * The ratings explorer: a separate local site, not part of the game (Vercel builds only the
 * root config). It reads the game's world file and plots every player's potential against his
 * current rating.  npm run ratings
 */
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here("."),
  publicDir: here("../../public"),
  server: { port: 4190, fs: { allow: [here("../..")] } },
});

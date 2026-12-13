/**
 * Build step (Phase 14): write public/data/world-index.json, the small part of world.json
 * the new-game page needs to list leagues and clubs (about 100 KB instead of 6.8 MB).
 * Each club's strength, squad value, best players and board targets are worked out here, so
 * the page doesn't have to download and read every player. Generated from world.json on every build and dev start,
 * so it can never fall out of step with it.
 *
 *   npx tsx scripts/make-world-index.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { buildWorldIndex } from "../src/engine/world-index";
import { addStartTargets } from "../src/engine/world-index-start";
import type { WorldSnapshot } from "../src/engine/types";

const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const index = buildWorldIndex(snap);
addStartTargets(index, snap);
const json = JSON.stringify(index);
writeFileSync("public/data/world-index.json", json);
console.log(`world-index.json: ${index.clubs.length} clubs, ${(json.length / 1024).toFixed(0)} KB`);

/**
 * Measures how many chances each formation makes and gives away, and writes the corrections that
 * bring it to its character (formations.ts FORMATION_CHARACTER) to formation-balance.json.
 *   npx tsx scripts/calibrate-formations.ts [matches per formation]
 *
 * Each formation plays sides of the same level (77) using the shapes real managers use, in the
 * shares they use them (managers in public/data/world.json), home and away alike, with every
 * correction off. Chances are counted as xG, which is steadier than goals. The corrections are then
 * scaled so that, over that same mix of shapes, the league makes as many chances as before, and by
 * FORMATION_TUNING.season, set from a full simulated season of real squads.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createMatch, simulateToEnd } from "../src/engine/match/engine";
import { FORMATION_BALANCE, FORMATION_CHARACTER, FORMATION_TUNING, FORMATIONS } from "../src/engine/match/formations";
import { DEFAULT_TACTICS, makeSheet } from "../src/engine/match/testkit";
import type { Formation } from "../src/engine/types";

const N = Number(process.argv[2] ?? 500);
const all = Object.keys(FORMATIONS) as Formation[];
for (const f of all) FORMATION_BALANCE[f] = { attack: 1, defence: 1 };

// How often real managers use each shape.
const world = readFileSync("public/data/world.json", "utf-8");
const use = new Map<Formation, number>();
for (const m of world.matchAll(/"formation":"([0-9-]+)"/g)) {
  const f = m[1] as Formation;
  if (f in FORMATIONS) use.set(f, (use.get(f) ?? 0) + 1);
}
const total = [...use.values()].reduce((a, b) => a + b, 0);
const mix = [...use.entries()].map(([f, n]) => ({ f, share: n / total }));
const opponent = (i: number): Formation => {
  let x = ((i * 0.6180339887) % 1), acc = 0;
  for (const { f, share } of mix) { acc += share; if (x < acc) return f; }
  return mix[mix.length - 1].f;
};

const made = new Map<Formation, number>(), given = new Map<Formation, number>();
for (const f of all) {
  let xf = 0, xa = 0;
  for (let seed = 0; seed < N; seed++) {
    const me = makeSheet("m", 77, seed, { ...DEFAULT_TACTICS, formation: f });
    const them = makeSheet("t", 77, seed + 5000, { ...DEFAULT_TACTICS, formation: opponent(seed) });
    const home = seed % 2 === 0;
    const s = simulateToEnd(createMatch(home ? { home: me, away: them, seed } : { home: them, away: me, seed }));
    const [a, b] = home ? [s.home, s.away] : [s.away, s.home];
    xf += a.xg; xa += b.xg;
  }
  made.set(f, xf / N); given.set(f, xa / N);
  console.log(`${f.padEnd(9)} makes ${(xf / N).toFixed(2)} xG, gives away ${(xa / N).toFixed(2)}`);
}

// Over the real mix, the average side makes (and gives away) this much.
const avg = mix.reduce((t, { f, share }) => t + share * (made.get(f)! + given.get(f)!) / 2, 0);
const raw = new Map(all.map((f) => {
  const want = avg * (1 + FORMATION_TUNING.spread * FORMATION_CHARACTER[f]);
  return [f, { attack: want / made.get(f)!, defence: want / given.get(f)! }];
}));
// Keep the league's chances where they were over the real mix.
const norm = (k: "attack" | "defence") => mix.reduce((t, { f, share }) => t + share * raw.get(f)![k], 0);
const na = norm("attack"), nd = norm("defence");
const out: Record<string, { attack: number; defence: number }> = {};
for (const f of all) {
  const r = raw.get(f)!;
  out[f] = { attack: Math.round((r.attack / na) * FORMATION_TUNING.season * 1000) / 1000, defence: Math.round((r.defence / nd) * 1000) / 1000 };
}
writeFileSync("src/engine/match/formation-balance.json", JSON.stringify(out, null, 2) + "\n");
console.log("\nWritten src/engine/match/formation-balance.json");
for (const f of all) console.log(`${f.padEnd(9)} attack ${out[f].attack.toFixed(3)}  defence ${out[f].defence.toFixed(3)}`);

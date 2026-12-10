/**
 * Phase 9 check: play seasons and summarise the transfer market each window.
 *
 *   npx tsx scripts/sim-market.ts [seasons=1] [engine|fake]
 */
import { readFileSync } from "node:fs";
import { overall } from "../src/engine/ratings";
import { newGame, playDay } from "../src/engine/season";
import { engineSimulator } from "../src/engine/sim-adapter";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import type { WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 1);
const sim = process.argv[3] === "engine" ? engineSimulator : fakeSimulator;
const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 9 });
const M = (v: number) => `€${(v / 1e6).toFixed(1)}M`;

function summarise(label: string, from: string, to: string) {
  const ts = (world.transfers ?? []).filter((t) => t.date >= from && t.date <= to);
  const moves = ts.filter((t) => t.kind !== "release");
  const fees = moves.filter((t) => t.fee > 0).map((t) => t.fee).sort((a, b) => a - b);
  const ratio = moves.filter((t) => t.fee > 0).map((t) => t.fee / Math.max(1, world.players[t.playerId].value)).sort((a, b) => a - b);
  console.log(`\n=== ${label} (${from} → ${to})`);
  console.log(`moves ${moves.length} (transfers ${moves.filter((t) => t.kind === "transfer").length}, free ${moves.filter((t) => t.kind === "free").length}, abroad ${moves.filter((t) => t.kind === "abroad").length}) · releases ${ts.filter((t) => t.kind === "release").length}`);
  if (fees.length) console.log(`fees: total ${M(fees.reduce((a, b) => a + b, 0))} · median ${M(fees[Math.floor(fees.length / 2)])} · max ${M(fees[fees.length - 1])} · fee/value median ${ratio[Math.floor(ratio.length / 2)].toFixed(2)}`);
  const top = [...moves].sort((a, b) => b.fee - a.fee).slice(0, 12);
  for (const t of top) {
    const p = world.players[t.playerId];
    console.log(`  ${M(t.fee).padStart(8)} ${p.name.padEnd(24)} ${String(overall(p)).padStart(2)} ${(t.fromClubId ? world.clubs[t.fromClubId].shortName : t.kind).padEnd(16)} → ${world.clubs[t.toClubId!].shortName}`);
  }
  const sizes = Object.keys(world.clubs).map((id) => Object.values(world.players).filter((p) => p.clubId === id && !p.retired).length).sort((a, b) => a - b);
  console.log(`squad sizes: min ${sizes[0]} median ${sizes[Math.floor(sizes.length / 2)]} max ${sizes[sizes.length - 1]} · free agents ${Object.values(world.players).filter((p) => !p.clubId && !p.retired).length}`);
  const offers = (world.offers ?? []).filter((o) => o.date >= from && o.date <= to && o.sellerId === world.meta.userClubId);
  console.log(`bids for the user's players: ${offers.length}${offers.length ? ` (${offers.slice(0, 4).map((o) => `${world.clubs[o.buyerId].shortName} ${M(o.fee)} for ${world.players[o.playerId].name}`).join("; ")})` : ""}`);
}

let windowStart = world.meta.date;
let inWindow = true;
const t0 = performance.now();
for (let day = 0; day < 365 * seasons + 120; day++) {
  const date = world.meta.date;
  const m = Number(date.slice(5, 7));
  const open = m === 1 || (m >= 6 && m <= 8);
  if (open && !inWindow) windowStart = date;
  if (!open && inWindow) summarise(m === 2 ? "winter window" : "summer window", windowStart, date);
  inWindow = open;
  // Turn down bids for the user's players, so the user's squad stays as it is (this script
  // measures the AI market, not the user selling).
  for (const o of world.offers ?? []) if (o.status === "pending" && o.fee >= world.players[o.playerId].value) o.status = "rejected";
  playDay(world, sim);
}
console.log(`\n${((performance.now() - t0) / 1000).toFixed(1)} s`);
const byGroup: Record<string, number> = {};
for (const t of world.transfers ?? []) if (t.kind !== "release") { const g = world.players[t.playerId].positions[0]; const k = g === "GK" ? "GK" : ["CB","RB","LB","RWB","LWB"].includes(g) ? "DEF" : ["DM","CM","AM","RM","LM"].includes(g) ? "MID" : "ATT"; byGroup[k] = (byGroup[k] ?? 0) + 1; }
console.log("moves by group", byGroup);

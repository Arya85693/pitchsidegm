/**
 * Transfer fees in the game against the real record: paid moves per season, fees of €50M and
 * €100M or more, the biggest fees, and fee / market value by age (top five leagues, 2013-2025).
 *
 *   npx tsx scripts/sim-fees.ts [seasons=3]
 */
import { readFileSync } from "node:fs";
import { ageOn } from "../src/engine/ratings";
import { newGame, playUntil, seasonComplete, type MatchSimulator } from "../src/engine/season";
import { pickLineup } from "../src/engine/match/lineup";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import "../src/engine/testing/names-from-disk";
import type { Player, WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 3);
const snap = JSON.parse(readFileSync(process.env.WORLD ?? "public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: Number(process.env.SEED ?? 9) });
const simulate: MatchSimulator = (ctx) => {
  const order = (squad: Player[], club: typeof ctx.home) => {
    if (squad.length < 11) return squad;
    const xi = new Set(pickLineup(squad, club.tactics, { date: world.meta.date }).starters.map((p) => p.id));
    return [...squad.filter((p) => xi.has(p.id)), ...squad.filter((p) => !xi.has(p.id))];
  };
  return fakeSimulator({ ...ctx, homeSquad: order(ctx.homeSquad, ctx.home), awaySquad: order(ctx.awaySquad, ctx.away) });
};

// Real, top-five-league clubs buying or selling, seasons 2017/18 to 2025/26 (Transfermarkt export).
const REAL = { over50: 16, over100: 1.8, medianByAge: { "≤20": 1.69, "21-23": 1.17, "24-27": 1.0, "28-30": 0.78, "31+": 0.67 } as Record<string, number> };
const valueAt = new Map<string, number>();
const fees: { fee: number; ratio: number; age: number; name: string; from: string; to: string; season: string }[] = [];
let seen = 0;
const snapshot = () => { for (const p of Object.values(world.players)) valueAt.set(p.id, p.value); };
const collect = () => {
  const ts = world.transfers ?? [];
  for (const t of ts.slice(seen)) {
    if (t.kind !== "transfer" || t.fee <= 0) continue;
    const p = world.players[t.playerId];
    const v = valueAt.get(t.playerId) ?? p.value;
    fees.push({ fee: t.fee, ratio: t.fee / Math.max(1, v), age: ageOn(p.birthDate, t.date), name: p.name, from: world.clubs[t.fromClubId!]?.shortName ?? "?", to: world.clubs[t.toClubId!]?.shortName ?? "?", season: t.season });
  }
  seen = ts.length;
};
const year = () => Number(world.meta.season.slice(0, 4));
snapshot();
for (let s = 0; s < seasons; s++) {
  // Values are taken just before each window opens, as the real market values were.
  playUntil(world, simulate, (w) => w.meta.date >= `${year()}-12-31`, 420);
  collect(); snapshot();
  playUntil(world, simulate, (w) => w.meta.date >= `${year() + 1}-05-31` || seasonComplete(w), 420);
  collect(); snapshot();
  playUntil(world, simulate, seasonComplete, 420);
  playUntil(world, simulate, (w) => !seasonComplete(w), 30);
  playUntil(world, simulate, (w) => w.meta.date >= `${year()}-09-02`, 120);
}
collect();
const per = (f: (x: (typeof fees)[number]) => boolean) => (fees.filter(f).length / seasons).toFixed(1);
console.log(`per season: paid ${per(() => true)} · €50M+ ${per((x) => x.fee >= 50e6)} (real ${REAL.over50}) · €100M+ ${per((x) => x.fee >= 100e6)} (real ${REAL.over100})`);
const med = (a: number[]) => (a.sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0).toFixed(2);
const bands: [string, (a: number) => boolean][] = [["≤20", (a) => a <= 20], ["21-23", (a) => a >= 21 && a <= 23], ["24-27", (a) => a >= 24 && a <= 27], ["28-30", (a) => a >= 28 && a <= 30], ["31+", (a) => a >= 31]];
for (const [label, f] of bands) {
  const g = fees.filter((x) => f(x.age));
  console.log(`  age ${label.padEnd(6)} n=${String(g.length).padStart(4)} fee/value median ${med(g.map((x) => x.ratio))} (real ${REAL.medianByAge[label]}) · below value ${g.length ? Math.round((100 * g.filter((x) => x.ratio < 1).length) / g.length) : 0}%`);
}
console.log(`below value overall: ${Math.round((100 * fees.filter((x) => x.ratio < 1).length) / Math.max(1, fees.length))}% (real 43%)`);
console.log("biggest fees:");
for (const x of [...fees].sort((a, b) => b.fee - a.fee).slice(0, 15)) console.log(`  ${(x.fee / 1e6).toFixed(0).padStart(4)}M ×${x.ratio.toFixed(2)} ${x.name} (${x.age}) ${x.from} → ${x.to} ${x.season}`);

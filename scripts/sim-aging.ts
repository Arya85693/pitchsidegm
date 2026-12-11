/**
 * Aging and youth-supply check: run many seasons and compare who still plays at 30+, 33+ and 35+
 * with the real big-5 figures (2012/13-2025/26, see docs/Player Ratings Report.md), where new
 * players come from, and whether the world keeps the real age structure.
 *
 *   WORLD=public/data/world.json npx tsx scripts/sim-aging.ts [seasons=12]
 */
import { readFileSync } from "node:fs";
import { ageOn, overall } from "../src/engine/ratings";
import { newGame, playDay, playUntil, seasonComplete } from "../src/engine/season";
import { pickLineup } from "../src/engine/match/lineup";
import type { MatchSimulator } from "../src/engine/season";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import type { Player, WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 12);
/** The quick test simulator plays the first 11 players it is given, so hand it each club's
 *  best XI first (as the real match engine picks it): otherwise nobody added after the start
 *  of the save would ever play. */
const simulate: MatchSimulator = (ctx) => {
  const order = (squad: Player[], club: typeof ctx.home) => {
    if (squad.length < 11) return squad;
    const xi = new Set(pickLineup(squad, club.tactics, { date: world.meta.date }).starters.map((p) => p.id));
    return [...squad.filter((p) => xi.has(p.id)), ...squad.filter((p) => !xi.has(p.id))];
  };
  return fakeSimulator({ ...ctx, homeSquad: order(ctx.homeSquad, ctx.home), awaySquad: order(ctx.awaySquad, ctx.away) });
};
const snap = JSON.parse(readFileSync(process.env.WORLD ?? "public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 11 });
const topTier = new Set(world.leagues.filter((l) => l.tier === 1).map((l) => l.id));
const topClubs = new Set(world.leagues.filter((l) => l.tier === 1).flatMap((l) => l.clubIds));

const GROUP: Record<string, string> = {
  GK: "GK", CB: "CB", LB: "FB", RB: "FB", LWB: "FB", RWB: "FB", DM: "CM", CM: "CM",
  AM: "W/AM", LM: "W/AM", RM: "W/AM", LW: "W/AM", RW: "W/AM", ST: "ST",
};
// Real targets: share of top-flight minutes by age, and share of 29-year-old regulars still regulars.
const REAL_SHARE: Record<string, [number, number, number]> = {
  all: [23.5, 8, 3], GK: [41.2, 19.3, 8.8], CB: [26.1, 8.9, 3.5], ST: [24.6, 9.3, 3.8],
  FB: [21.5, 5.8, 1.6], CM: [21.4, 6.4, 1.7], "W/AM": [16.1, 4.2, 1.3],
};
const REAL_SURVIVAL: Record<number, number> = { 31: 58, 33: 32, 35: 14, 37: 5 };

/** Players at clubs by age band: count and overall (top flight / second tier). */
type Structure = Record<string, { n: number; sum: number; top: number[] }>;
const BANDS: [string, number, number][] = [["17-18", 0, 18], ["19-20", 19, 20], ["21-23", 21, 23], ["24-27", 24, 27], ["28-30", 28, 30], ["31-33", 31, 33], ["34+", 34, 99]];
function structure(date: string, top: boolean): Structure {
  const out: Structure = {};
  for (const p of Object.values(world.players) as Player[]) {
    if (p.retired || !p.clubId || topClubs.has(p.clubId) !== top) continue;
    const a = ageOn(p.birthDate, date);
    const band = BANDS.find(([, lo, hi]) => a >= lo && a <= hi)![0];
    const s = (out[band] ??= { n: 0, sum: 0, top: [] });
    s.n++;
    s.sum += overall(p);
    s.top.push(overall(p));
  }
  return out;
}
function showStructure(label: string, s: Structure, base?: Structure) {
  const cells = BANDS.map(([b]) => {
    const x = s[b];
    if (!x) return `${b} -`;
    const p90 = [...x.top].sort((a, c) => a - c)[Math.floor(0.9 * (x.top.length - 1))];
    const was = base?.[b] ? ` (${base[b].n})` : "";
    return `${b}: ${x.n}${was} avg ${(x.sum / x.n).toFixed(0)} p90 ${p90}`;
  });
  console.log(`${label}  ${cells.join(" | ")}`);
}

/** Top-flight minutes per player per finished season, with the player's age that season. */
const log: { season: number; id: string; age: number; group: string; minutes: number }[] = [];
function record(s: number, season: string) {
  const start = Number(season.slice(0, 4));
  for (const p of Object.values(world.players) as Player[]) {
    const minutes = p.stats.filter((r) => r.season === season && topTier.has(r.competitionId)).reduce((n, r) => n + r.minutes, 0);
    if (minutes <= 0) continue;
    log.push({ season: s, id: p.id, age: ageOn(p.birthDate, `${start + 1}-01-01`), group: GROUP[p.positions[0]] ?? "CM", minutes });
  }
}

/** A year's fate of everyone at a club at the end of a season, by age that summer: still at a
 *  club a season later, retired, moved abroad (out of the game), or unattached. */
const FATE_BANDS: [string, number, number, number][] = [
  // label, from, to, real share still in the ten leagues a year later: the ratio of real cohort
  // sizes one year of age apart, which holds where few players join (24 and older; 0 = unknown)
  ["17-20", 0, 20, 0], ["21-23", 21, 23, 0], ["24-27", 24, 27, 0.94], ["28-30", 28, 30, 0.82],
  ["31-33", 31, 33, 0.8], ["34-35", 34, 35, 0.7], ["36+", 36, 99, 0.51],
];
const fates: Record<string, { n: number; stay: number; retired: number; abroad: number; free: number }> = {};
let watched: Map<string, number> | null = null;
function judgeFates() {
  if (!watched) return;
  for (const [id, age] of watched) {
    const band = FATE_BANDS.find(([, lo, hi]) => age >= lo && age <= hi)![0];
    const f = (fates[band] ??= { n: 0, stay: 0, retired: 0, abroad: 0, free: 0 });
    const p = world.players[id] ?? world.prospects?.[id];
    f.n++;
    if (!p) f.retired++;
    else if (p.retired) p.leftFor === "abroad" ? f.abroad++ : f.retired++;
    else if (p.clubId) f.stay++;
    else f.free++;
  }
}

/**
 * Where the average overall of players at clubs goes in a year (season end to season end):
 * development of those who stay, plus arrivals and minus departures, each counted by how far
 * they sit from last year's average. The parts add up to the change in the average.
 */
let ratingSnap: { ovr: Map<string, number>; mean: number } | null = null;
const drift: { change: number; parts: Record<string, number>; elite: string }[] = [];
function measureDrift() {
  const now = Object.values(world.players).filter((p) => !p.retired && p.clubId) as Player[];
  const ovr = new Map(now.map((p) => [p.id, overall(p)]));
  const mean = now.reduce((n, p) => n + ovr.get(p.id)!, 0) / now.length;
  const elite = `85+ ${now.filter((p) => ovr.get(p.id)! >= 85).length}, 90+ ${now.filter((p) => ovr.get(p.id)! >= 90).length}`;
  if (ratingSnap) {
    const { ovr: was, mean: m } = ratingSnap;
    const parts: Record<string, number> = { development: 0, "academy in": 0, "abroad in": 0, "other in": 0, "retired out": 0, "abroad out": 0, "unattached out": 0 };
    for (const p of now) {
      const o = ovr.get(p.id)!;
      if (was.has(p.id)) parts.development += o - was.get(p.id)!;
      else if (p.academy && p.generated) parts["academy in"] += o - m;
      else if (p.generated && !p.academy && p.id.startsWith("g")) parts["abroad in"] += o - m;
      else parts["other in"] += o - m;
    }
    for (const [id, o] of was) {
      if (ovr.has(id)) continue;
      const p = world.players[id];
      const key = !p || p.retired ? (p?.leftFor === "abroad" ? "abroad out" : "retired out") : "unattached out";
      parts[key] -= o - m;
    }
    for (const k of Object.keys(parts)) parts[k] /= now.length;
    drift.push({ change: mean - m, parts, elite });
  }
  ratingSnap = { ovr, mean };
  return elite;
}

const start = world.meta.date;
const startElite = measureDrift();
const startTop = structure(start, true);
const startSecond = structure(start, false);
for (let s = 0; s < seasons; s++) {
  const season = world.meta.season;
  const before = new Set(Object.values(world.players).filter((p) => !p.retired && p.clubId).map((p) => p.id));
  playUntil(world, simulate, seasonComplete, 420);
  record(s, season);
  judgeFates();
  measureDrift();
  watched = new Map(Object.values(world.players).filter((p) => !p.retired && p.clubId).map((p) => [p.id, ageOn(p.birthDate, `${Number(season.slice(0, 4)) + 1}-07-01`)]));
  playDay(world, simulate); // summer: development, retirements, intake
  const rows = log.filter((r) => r.season === s);
  const total = rows.reduce((n, r) => n + r.minutes, 0);
  const share = (a: number) => ((100 * rows.filter((r) => r.age >= a).reduce((n, r) => n + r.minutes, 0)) / total).toFixed(1);
  const u23 = ((100 * rows.filter((r) => r.age <= 23).reduce((n, r) => n + r.minutes, 0)) / total).toFixed(1);
  // Flows over the year: who arrived (academy or from abroad) and who left the game, by age.
  const date = world.meta.date;
  const all = Object.values(world.players) as Player[];
  const arrived = all.filter((p) => !before.has(p.id) && p.generated && !p.retired && p.clubId);
  const academy = arrived.filter((p) => p.academy).length;
  const abroad = arrived.filter((p) => !p.academy);
  const leftU24 = all.filter((p) => before.has(p.id) && (p.retired === season) && ageOn(p.birthDate, date) <= 24).length;
  const left = all.filter((p) => before.has(p.id) && p.retired === season).length;
  const freeU24 = all.filter((p) => !p.retired && !p.clubId && ageOn(p.birthDate, date) <= 24).length;
  const abroadAge = abroad.length ? (abroad.reduce((n, p) => n + ageOn(p.birthDate, date), 0) / abroad.length).toFixed(1) : "-";
  const prospects = Object.keys(world.prospects ?? {}).length;
  console.log(`${season}: ${prospects} in academies | minutes to 30+ ${share(30)}%, 33+ ${share(33)}%, 23 and under ${u23}% | in: ${academy} academy, ${abroad.length} from abroad (avg age ${abroadAge}) | out: ${left} (${leftU24} aged 24 or under), ${freeU24} free agents 24 or under`);
}
console.log(`\nAverage overall at clubs: change each year and where it comes from (start: ${startElite})`);
for (const [i, d] of drift.entries()) {
  const parts = Object.entries(d.parts).map(([k, v]) => `${k} ${v >= 0 ? "+" : ""}${v.toFixed(2)}`).join(", ");
  console.log(`  year ${i + 1}: ${d.change >= 0 ? "+" : ""}${d.change.toFixed(2)} = ${parts} | ${d.elite}`);
}
console.log("\nA year later, players at a club at a season's end, by age that summer: still at a club (real) / retired / abroad / unattached");
for (const [band, , , real] of FATE_BANDS) {
  const f = fates[band];
  if (!f) continue;
  const pc = (x: number) => `${((100 * x) / f.n).toFixed(0)}%`;
  console.log(`  ${band.padEnd(6)} n ${String(f.n).padStart(5)}  ${pc(f.stay)} (${real ? `${Math.round(real * 100)}%` : "-"}) / ${pc(f.retired)} / ${pc(f.abroad)} / ${pc(f.free)}`);
}
console.log("\nPlayers at clubs by age (start count in brackets):");
showStructure("top flight, start ", startTop);
showStructure("top flight, end   ", structure(world.meta.date, true), startTop);
showStructure("second tier, start", startSecond);
showStructure("second tier, end  ", structure(world.meta.date, false), startSecond);

// Minutes share by age, simulated seasons after a three-season burn-in vs real.
const late = log.filter((r) => r.season >= Math.min(3, seasons - 1));
console.log("\nshare of top-flight minutes, sim (real):    30+          33+          35+");
for (const g of Object.keys(REAL_SHARE)) {
  const rows = g === "all" ? late : late.filter((r) => r.group === g);
  const total = rows.reduce((n, r) => n + r.minutes, 0);
  const share = (a: number) => (100 * rows.filter((r) => r.age >= a).reduce((n, r) => n + r.minutes, 0)) / total;
  const [r30, r33, r35] = REAL_SHARE[g];
  console.log(`  ${g.padEnd(5)} ${share(30).toFixed(1).padStart(5)} (${r30})   ${share(33).toFixed(1).padStart(5)} (${r33})   ${share(35).toFixed(1).padStart(5)} (${r35})`);
}

// Survival: regulars (1,500+ minutes) at 29, still 900+ minutes at 31/33/35/37.
const byKey = new Map(log.map((r) => [`${r.id}:${r.season}`, r]));
const line: string[] = [];
for (const later of [31, 33, 35, 37]) {
  const gap = later - 29;
  const base = log.filter((r) => r.age === 29 && r.minutes >= 1500 && r.season + gap < seasons);
  if (base.length < 20) continue;
  const kept = base.filter((r) => (byKey.get(`${r.id}:${r.season + gap}`)?.minutes ?? 0) >= 900).length;
  line.push(`${later}: ${((100 * kept) / base.length).toFixed(0)}% (real ${REAL_SURVIVAL[later]}%, n ${base.length})`);
}
console.log("regulars at 29 still regulars at", line.join(" · "));

/**
 * Style check: does each club play its real way in the match engine?
 *
 * Starts a save (so every computer club has its manager's tactics), plays every league fixture
 * home and away with each club's best XI, and per club compares with its real numbers this
 * season: possession %, the share of completed passes that are long, and balls won in the
 * final third per match. Real numbers come from the pipeline's saved FotMob stat files (latest
 * season of each league), measured the way pipeline/manager_ratings.py measures style.
 *
 *   npx tsx scripts/style-check.ts [seasons=1]
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { buildTeamSheet, createMatch, finalize, step } from "../src/engine/match";
import type { MatchState, Side, TeamSheet } from "../src/engine/match/types";
import { hashSeed } from "../src/engine/rng";
import { setManagerData, teamStyle } from "../src/engine/managers";
import { newGame } from "../src/engine/season";
import type { WorldSnapshot } from "../src/engine/types";
import { playedLeagues } from "../src/engine/world";

interface Real { league: string; possession: number; high: number | null; long: number | null }
interface Sim { games: number; poss: number; high: number; long: number; passes: number }

const seasons = Number(process.argv[2] ?? 1);
const snap = JSON.parse(readFileSync(process.env.WORLD ?? "public/data/world.json", "utf8")) as WorldSnapshot;
const STATS = "pipeline/data/raw/stats";
const real: Record<string, Real> = {};
type StatRow = { TeamId: number; StatValue?: number; MinutesPlayed?: number };
const statList = (dir: string, name: string): StatRow[] => {
  const f = `${dir}/${name}.json`;
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")).TopLists?.[0]?.StatList ?? []) : [];
};
for (const league of readdirSync(STATS)) {
  const season = readdirSync(`${STATS}/${league}`).sort().at(-1);
  if (!season) continue;
  const dir = `${STATS}/${league}/${season}`;
  const poss = new Map(statList(dir, "possession_percentage_team").map((r) => [r.TeamId, r.StatValue ?? 0]));
  // Player per-90 numbers weighted by minutes: the team's total, as manager_ratings.py adds them up.
  const agg = new Map<number, Record<string, number>>();
  for (const [name, field] of [["poss_won_att_3rd", "high"], ["accurate_long_balls", "long"], ["accurate_pass", "pass"]]) {
    for (const r of statList(dir, name)) {
      const t = agg.get(r.TeamId) ?? {};
      const mins = r.MinutesPlayed ?? 0;
      t[field] = (t[field] ?? 0) + ((r.StatValue ?? 0) * mins) / 90;
      t[field + "Min"] = (t[field + "Min"] ?? 0) + mins;
      agg.set(r.TeamId, t);
    }
  }
  for (const [team, t] of agg) {
    if (!poss.has(team)) continue;
    real[`c${team}`] = { league, possession: poss.get(team)!, high: t.highMin ? (t.high / t.highMin) * 90 * 11 : null, long: t.pass ? (t.long ?? 0) / t.pass : null };
  }
}

// The user's club keeps its own tactics: make it the last club of the last league and leave it out.
const lastLeague = snap.leagues[snap.leagues.length - 1];
const userClub = lastLeague.clubIds[lastLeague.clubIds.length - 1];
// The real managers and their styles, as the game's worker loads them.
setManagerData(JSON.parse(readFileSync("public/data/managers.json", "utf8")));
const world = newGame(snap, { userClubId: userClub, startMode: "season-start", seed: 7 });

const squads = new Map<string, typeof world.players[string][]>();
for (const p of Object.values(world.players)) {
  if (!p.clubId || p.retired) continue;
  if (!squads.has(p.clubId)) squads.set(p.clubId, []);
  squads.get(p.clubId)!.push({ ...p, injury: null, condition: 100 });
}
const sheets = new Map<string, TeamSheet>();
const sheet = (id: string) => {
  if (!sheets.has(id)) {
    const sh = buildTeamSheet(id, squads.get(id) ?? [], world.clubs[id].tactics);
    // Each club's measured style, as the season passes it to the engine (STYLE=0 leaves it out).
    const st = process.env.STYLE === "0" ? undefined : teamStyle(world, id);
    if (st) sh.style = st;
    sheets.set(id, sh);
  }
  return sheets.get(id)!;
};

const sim = new Map<string, Sim>();
const fx = (side: Side, x: number) => (side === "home" ? x : 100 - x);
const PASSES = new Set(["short_pass", "long_pass", "through_ball"]);

function play(h: string, a: string, seed: number): void {
  const s: MatchState = createMatch({ home: sheet(h), away: sheet(a), seed });
  const tally = { home: { high: 0, long: 0, passes: 0 }, away: { high: 0, long: 0, passes: 0 } };
  let guard = 0;
  while (s.phase !== "full_time" && guard++ < 5000) {
    const before = s.possession;
    const { action } = step(s);
    if (action && action.success && PASSES.has(action.type)) {
      tally[action.side].passes++;
      if (action.type === "long_pass") tally[action.side].long++;
    }
    // Won in open play in the final third: possession changes with no restart to follow.
    if (s.possession !== before && !s.restart && s.phase !== "half_time" && fx(s.possession, s.ball.x) >= 200 / 3) tally[s.possession].high++;
  }
  const res = finalize(s);
  for (const [id, side, poss] of [[h, "home", res.home.possession], [a, "away", res.away.possession]] as const) {
    const t = sim.get(id) ?? { games: 0, poss: 0, high: 0, long: 0, passes: 0 };
    t.games++; t.poss += poss; t.high += tally[side].high; t.long += tally[side].long; t.passes += tally[side].passes;
    sim.set(id, t);
  }
}

const t0 = performance.now();
const leagues = playedLeagues(world);
for (let season = 0; season < seasons; season++)
  for (const league of leagues)
    for (const h of league.clubIds) for (const a of league.clubIds) if (h !== a) play(h, a, hashSeed(h, a, season, "style"));
const secs = (performance.now() - t0) / 1000;

// ---------------------------------------------------------------- compare

const pearson = (xs: number[], ys: number[]) => {
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
};
const slope = (xs: number[], ys: number[]) => {
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  return sxy / sxx;
};
/** Rank inside the list, 0 (lowest) to 1 (highest). */
const pct = (vals: number[]) => vals.map((v) => (vals.filter((w) => w < v).length + 0.5) / vals.length);
const sd = (xs: number[]) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };

interface Row { id: string; name: string; league: string; tactics: string; real: Real; poss: number; high: number; long: number; rp: Record<string, number>; sp: Record<string, number> }
const rows: Row[] = [];
for (const league of leagues) {
  const ids = league.clubIds.filter((id) => id !== userClub && real[id] && sim.get(id));
  const lr = ids.map((id) => {
    const s = sim.get(id)!, c = world.clubs[id];
    return { id, name: c.shortName ?? c.name, league: league.id, tactics: `${c.tactics.formation} ${c.tactics.mentality}/${c.tactics.pressing}/${c.tactics.tempo}`,
      real: real[id], poss: s.poss / s.games, high: s.high / s.games, long: s.passes ? s.long / s.passes : 0, rp: {}, sp: {} } as Row;
  });
  for (const k of ["poss", "high", "long"] as const) {
    const rk = k === "poss" ? "possession" : k;
    const ok = lr.filter((r) => r.real[rk] !== null);
    const rpv = pct(ok.map((r) => r.real[rk] as number)), spv = pct(ok.map((r) => r[k]));
    ok.forEach((r, i) => { r.rp[k] = rpv[i]; r.sp[k] = spv[i]; });
  }
  rows.push(...lr);
}

const f1 = (x: number) => x.toFixed(1), f2 = (x: number) => x.toFixed(2), f3 = (x: number) => x.toFixed(3);
console.log(`Style check: ${rows.length} clubs, ${seasons} season(s) of league games, ${secs.toFixed(0)} s\n`);

console.log("Correlation, real vs engine, inside each league (1 = same order, 0 = no link)");
console.log("league   clubs  possession  long-pass share  final-third wins");
const byLeague = new Map<string, Row[]>();
for (const r of rows) { if (!byLeague.has(r.league)) byLeague.set(r.league, []); byLeague.get(r.league)!.push(r); }
const avgCorr = { poss: 0, high: 0, long: 0 };
for (const [lid, lr] of byLeague) {
  const c = (k: "poss" | "high" | "long", rk: keyof Real) => { const ok = lr.filter((r) => r.real[rk] !== null); return pearson(ok.map((r) => r.real[rk] as number), ok.map((r) => r[k])); };
  const cp = c("poss", "possession"), cl = c("long", "long"), ch = c("high", "high");
  avgCorr.poss += cp / byLeague.size; avgCorr.long += cl / byLeague.size; avgCorr.high += ch / byLeague.size;
  console.log(`${lid.padEnd(8)} ${String(lr.length).padStart(5)}  ${f2(cp).padStart(10)}  ${f2(cl).padStart(15)}  ${f2(ch).padStart(16)}`);
}
console.log(`${"average".padEnd(8)} ${"".padStart(5)}  ${f2(avgCorr.poss).padStart(10)}  ${f2(avgCorr.long).padStart(15)}  ${f2(avgCorr.high).padStart(16)}\n`);

const rPoss = rows.map((r) => r.real.possession), sPoss = rows.map((r) => r.poss);
console.log("Spread");
console.log(`  possession: real ${f1(Math.min(...rPoss))}-${f1(Math.max(...rPoss))}% (sd ${f1(sd(rPoss))}), engine ${f1(Math.min(...sPoss))}-${f1(Math.max(...sPoss))}% (sd ${f1(sd(sPoss))}); engine points per real point: ${f2(slope(rPoss, sPoss))}`);
for (const band of [[0, 40], [40, 45], [45, 50], [50, 55], [55, 60], [60, 100]]) {
  const b = rows.filter((r) => r.real.possession >= band[0] && r.real.possession < band[1]);
  if (b.length) console.log(`    real ${band[0]}-${band[1] === 100 ? "" : band[1]}%: ${b.length} clubs, engine average ${f1(b.reduce((t, r) => t + r.poss, 0) / b.length)}%`);
}
const lr = rows.filter((r) => r.real.long !== null), hr = rows.filter((r) => r.real.high !== null);
console.log(`  long-pass share: real sd ${f3(sd(lr.map((r) => r.real.long!)))} around ${f3(lr.reduce((t, r) => t + r.real.long!, 0) / lr.length)}, engine sd ${f3(sd(lr.map((r) => r.long)))} around ${f3(lr.reduce((t, r) => t + r.long, 0) / lr.length)}`);
console.log(`  final-third wins a match: real sd ${f1(sd(hr.map((r) => r.real.high!)))} around ${f1(hr.reduce((t, r) => t + r.real.high!, 0) / hr.length)}, engine sd ${f1(sd(hr.map((r) => r.high)))} around ${f1(hr.reduce((t, r) => t + r.high, 0) / hr.length)}`);

const managerOf = (id: string) => world.managers?.[world.clubs[id].managerId ?? ""];
const known = rows.filter((r) => managerOf(r.id)?.style.known);
console.log(`  managers whose style is measured (not guessed): ${known.length} of ${rows.length} clubs`);
const kc = (k: "poss" | "high" | "long", rk: keyof Real) => { const ok = known.filter((r) => r.real[rk] !== null); return f2(pearson(ok.map((r) => r.real[rk] as number), ok.map((r) => r[k]))); };
const sp = (k: "pressing" | "possession" | "directness", rk: keyof Real) => { const ok = known.filter((r) => r.real[rk] !== null); return f2(pearson(ok.map((r) => r.real[rk] as number), ok.map((r) => managerOf(r.id)!.style[k]))); };
console.log(`  those clubs, all leagues together: engine vs real possession ${kc("poss", "possession")}, long ${kc("long", "long")}, final-third wins ${kc("high", "high")}`);
console.log(`  their manager's style score vs the club's real number: possession ${sp("possession", "possession")}, directness vs long ${sp("directness", "long")}, pressing vs final-third wins ${sp("pressing", "high")}`);

// The engine's style settings: do they move the numbers at all?
console.log("\nEngine numbers by the club's settings");
for (const [label, key, vals] of [["pressing", "pressing", ["low", "medium", "high"]], ["tempo", "tempo", ["slow", "normal", "fast"]], ["mentality", "mentality", ["defensive", "balanced", "attacking"]]] as const) {
  for (const v of vals) {
    const b = rows.filter((r) => (world.clubs[r.id].tactics as unknown as Record<string, string>)[key] === v);
    if (!b.length) continue;
    const m = (f: (r: Row) => number) => b.reduce((t, r) => t + f(r), 0) / b.length;
    console.log(`  ${label} ${v.padEnd(9)} ${String(b.length).padStart(3)} clubs: possession ${f1(m((r) => r.poss))}% (real ${f1(m((r) => r.real.possession))}), long ${f3(m((r) => r.long))} (real ${f3(m((r) => r.real.long ?? 0))}), final-third wins ${f1(m((r) => r.high))} (real ${f1(m((r) => r.real.high ?? 0))})`);
  }
}

for (const [label, k, show] of [
  ["possession (points off)", "poss", (r: Row) => `real ${f1(r.real.possession)}%, engine ${f1(r.poss)}%`],
  ["long-pass share (rank in league off)", "long", (r: Row) => `real ${f3(r.real.long ?? 0)} (rank ${f2(r.rp.long)}), engine ${f3(r.long)} (rank ${f2(r.sp.long)})`],
  ["final-third wins (rank in league off)", "high", (r: Row) => `real ${f1(r.real.high ?? 0)} (rank ${f2(r.rp.high)}), engine ${f1(r.high)} (rank ${f2(r.sp.high)})`],
] as const) {
  const gap = (r: Row) => k === "poss" ? Math.abs(r.poss - r.real.possession) : Math.abs((r.rp[k] ?? 0.5) - (r.sp[k] ?? 0.5));
  console.log(`\n15 furthest from reality: ${label}`);
  for (const r of [...rows].filter((r) => k === "poss" || r.rp[k] !== undefined).sort((a, b) => gap(b) - gap(a)).slice(0, 15))
    console.log(`  ${r.name.padEnd(22)} ${r.league.padEnd(5)} ${show(r).padEnd(52)} ${r.tactics}`);
}

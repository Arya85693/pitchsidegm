/**
 * Phase 2 real-data check: play every league fixture with the real squads (best XI each
 * side, each club's own tactics) for several independent seasons, and compare with real
 * top-five-league numbers. Each season is scored on its own (champion, last place,
 * golden boot...) and those are then averaged, so the numbers mean "a typical season".
 *
 *   npx tsx scripts/real-calibration.ts [seasons=3]   (WORLD=path to check another world file)
 */
import { readFileSync } from "node:fs";
import { buildTeamSheet, createMatch, finalize, simulateToEnd } from "../src/engine/match";
import { FORMATIONS } from "../src/engine/match/formations";
import type { TeamSheet } from "../src/engine/match/types";
import { ratingInPosition } from "../src/engine/ratings";
import { hashSeed } from "../src/engine/rng";
import { POSITION_GROUP } from "../src/engine/types";
import type { Player, WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 3);
const snap = JSON.parse(readFileSync(process.env.WORLD ?? "public/data/world.json", "utf8")) as WorldSnapshot;
const byClub = new Map<string, Player[]>();
const byId = new Map<string, Player>();
for (const p of snap.players) {
  byId.set(p.id, p);
  if (!p.clubId) continue;
  if (!byClub.has(p.clubId)) byClub.set(p.clubId, []);
  byClub.get(p.clubId)!.push({ ...p, injury: null, condition: 100 });
}
const clubs = new Map(snap.clubs.map((c) => [c.id, c]));
const sheets = new Map<string, TeamSheet>();
const strength = new Map<string, number>();
for (const c of snap.clubs) {
  const sh = buildTeamSheet(c.id, byClub.get(c.id) ?? [], c.tactics);
  sheets.set(c.id, sh);
  const slots = FORMATIONS[c.tactics.formation];
  strength.set(c.id, sh.starters.reduce((t, p, i) => t + ratingInPosition(p, slots[i].pos), 0) / 11);
}
const group = (id: string) => POSITION_GROUP[byId.get(id)!.positions[0]];

let matches = 0, goals = 0, hw = 0, dr = 0, shots = 0, sot = 0, xg = 0, possSpread = 0;
let evenN = 0, evenGoals = 0, evenHome = 0, evenDraw = 0;
const gaps = [[0, 3], [4, 7], [8, 11], [12, 99]].map(([lo, hi]) => ({ lo, hi, n: 0, win: 0, draw: 0 }));
const groupGoals: Record<string, number> = { GK: 0, DEF: 0, MID: 0, ATT: 0 };
const groupShots: Record<string, number> = { GK: 0, DEF: 0, MID: 0, ATT: 0 };
let topShareSum = 0, topShareN = 0; // share of each team's goals scored by its top scorer

interface LeagueSeason { champ: number; champName: string; last: number; lastName: string; boot: number; bootName: string; second: number; midTop5: number }
const perLeague = new Map<string, LeagueSeason[]>();

const t0 = performance.now();
for (let season = 0; season < seasons; season++) {
  for (const league of snap.leagues) {
    const ids = league.clubIds;
    const pts = new Map<string, number>(ids.map((id) => [id, 0]));
    const gd = new Map<string, number>(ids.map((id) => [id, 0]));
    const scorer = new Map<string, number>();
    const clubOf = new Map<string, string>();
    for (const h of ids) for (const a of ids) {
      if (h === a) continue;
      const res = finalize(simulateToEnd(createMatch({ home: sheets.get(h)!, away: sheets.get(a)!, seed: hashSeed(h, a, season) })));
      matches++;
      goals += res.homeGoals + res.awayGoals;
      if (res.homeGoals > res.awayGoals) { hw++; pts.set(h, pts.get(h)! + 3); }
      else if (res.homeGoals === res.awayGoals) { dr++; pts.set(h, pts.get(h)! + 1); pts.set(a, pts.get(a)! + 1); }
      else pts.set(a, pts.get(a)! + 3);
      gd.set(h, gd.get(h)! + res.homeGoals - res.awayGoals);
      gd.set(a, gd.get(a)! + res.awayGoals - res.homeGoals);
      shots += res.home.shots + res.away.shots;
      sot += res.home.shotsOnTarget + res.away.shotsOnTarget;
      xg += res.home.xg + res.away.xg;
      possSpread += Math.abs(res.home.possession - 50);
      const gap = strength.get(h)! - strength.get(a)!;
      if (Math.abs(gap) < 2) {
        evenN++; evenGoals += res.homeGoals + res.awayGoals;
        if (res.homeGoals > res.awayGoals) evenHome++; else if (res.homeGoals === res.awayGoals) evenDraw++;
      }
      const bucket = gaps.find((g) => Math.abs(gap) >= g.lo && Math.abs(gap) < g.hi + 1);
      if (bucket) {
        bucket.n++;
        const better = gap >= 0 ? res.homeGoals : res.awayGoals;
        const worse = gap >= 0 ? res.awayGoals : res.homeGoals;
        if (better > worse) bucket.win++; else if (better === worse) bucket.draw++;
      }
      for (const l of res.players) {
        const g = group(l.playerId);
        groupGoals[g] += l.goals;
        groupShots[g] += l.shots;
        if (l.goals) {
          scorer.set(l.playerId, (scorer.get(l.playerId) ?? 0) + l.goals);
          clubOf.set(l.playerId, l.side === "home" ? h : a);
        }
      }
    }
    // Share of team goals by the team's top scorer.
    for (const id of ids) {
      const mine = [...scorer.entries()].filter(([p]) => clubOf.get(p) === id).map(([, g]) => g);
      const total = mine.reduce((x, y) => x + y, 0);
      if (total > 0) { topShareSum += Math.max(...mine) / total; topShareN++; }
    }
    const table = ids.map((id) => ({ id, p: pts.get(id)!, gd: gd.get(id)! })).sort((x, y) => y.p - x.p || y.gd - x.gd);
    const top = [...scorer.entries()].sort((x, y) => y[1] - x[1]);
    const row: LeagueSeason = {
      champ: table[0].p, champName: clubs.get(table[0].id)!.shortName,
      last: table.at(-1)!.p, lastName: clubs.get(table.at(-1)!.id)!.shortName,
      boot: top[0][1], bootName: byId.get(top[0][0])!.name, second: top[1][1],
      midTop5: top.slice(0, 5).filter(([p]) => group(p) === "MID").length,
    };
    if (!perLeague.has(league.name)) perLeague.set(league.name, []);
    perLeague.get(league.name)!.push(row);
  }
}
const ms = performance.now() - t0;
const pct = (n: number, d: number) => (100 * n / d).toFixed(1);
const totalGoals = Object.values(groupGoals).reduce((a, b) => a + b, 0);
const totalShots = Object.values(groupShots).reduce((a, b) => a + b, 0);
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

console.log(`\nReal squads: ${seasons} independent season(s), ${matches} matches, ${(ms / matches).toFixed(1)} ms each`);
console.log(`| Metric | Target | Achieved |\n|---|---|---|`);
// Best XIs, fresh every game: the full game (scripts/sim-season.ts) adds tiredness, rotation,
// injuries and form, which come to about half a goal a game more. Real leagues score 2.6-2.9 there.
console.log(`| Goals per match (full game: about 0.5 more) | 2.1 - 2.4 | ${(goals / matches).toFixed(2)} |`);
console.log(`| Home / draw / away | 43-46 / 23-27 / 29-33% | ${pct(hw, matches)} / ${pct(dr, matches)} / ${pct(matches - hw - dr, matches)}% |`);
console.log(`| Shots per team | 12 - 14 | ${(shots / matches / 2).toFixed(1)} |`);
console.log(`| Shots on target per team | 4 - 5 | ${(sot / matches / 2).toFixed(1)} |`);
console.log(`| xG per team | 1.3 - 1.5 | ${(xg / matches / 2).toFixed(2)} |`);
console.log(`| Avg possession gap from 50 | 5 - 10 | ${(possSpread / matches).toFixed(1)} |`);
console.log(`| Goal share GK/DEF/MID/ATT | ~0/12/28/60% | ${["GK", "DEF", "MID", "ATT"].map((g) => (100 * groupGoals[g] / totalGoals).toFixed(0)).join(" / ")}% |`);
console.log(`| Shot share GK/DEF/MID/ATT | ~0/15/35/50% | ${["GK", "DEF", "MID", "ATT"].map((g) => (100 * groupShots[g] / totalShots).toFixed(0)).join(" / ")}% |`);
// The same XI every game gives the top scorer about 90% of the minutes (real: about 79%), so this
// reads high; the full game (scripts/sim-season.ts) is the fair comparison with the real ~30%.
console.log(`| Team's top scorer share of team goals (best XI every game: reads high) | ~25-35% | ${(100 * topShareSum / topShareN).toFixed(0)}% |`);
console.log(`| Evenly matched only (XI gap < 2) | ~2.5 goals | ${evenN} matches: ${(evenGoals / evenN).toFixed(2)} goals, ${pct(evenHome, evenN)} / ${pct(evenDraw, evenN)} / ${pct(evenN - evenHome - evenDraw, evenN)}% |`);

console.log(`\n| Strength gap (XI rating in position) | Matches | Better side wins | Draw | Better side loses |\n|---|---|---|---|---|`);
for (const g of gaps) if (g.n) console.log(`| ${g.lo}-${g.hi === 99 ? "+" : g.hi} | ${g.n} | ${pct(g.win, g.n)}% | ${pct(g.draw, g.n)}% | ${pct(g.n - g.win - g.draw, g.n)}% |`);

console.log(`\nPer league, average of ${seasons} season(s) (each season scored on its own)`);
console.log(`| League | Champion (80-95) | Last (15-30) | Golden boot (25-38) | 2nd scorer (20-30) | MIDs in top 5 scorers | Season by season (champion / last / boot) |\n|---|---|---|---|---|---|---|`);
const all: LeagueSeason[] = [];
for (const [name, rows] of perLeague) {
  all.push(...rows);
  const detail = rows.map((r) => `${r.champName} ${r.champ} / ${r.lastName} ${r.last} / ${r.bootName} ${r.boot}`).join("; ");
  console.log(`| ${name} | ${avg(rows.map((r) => r.champ)).toFixed(1)} | ${avg(rows.map((r) => r.last)).toFixed(1)} | ${avg(rows.map((r) => r.boot)).toFixed(1)} | ${avg(rows.map((r) => r.second)).toFixed(1)} | ${avg(rows.map((r) => r.midTop5)).toFixed(1)} | ${detail} |`);
}
console.log(`| All leagues | ${avg(all.map((r) => r.champ)).toFixed(1)} | ${avg(all.map((r) => r.last)).toFixed(1)} | ${avg(all.map((r) => r.boot)).toFixed(1)} | ${avg(all.map((r) => r.second)).toFixed(1)} | ${avg(all.map((r) => r.midTop5)).toFixed(1)} | max champion ${Math.max(...all.map((r) => r.champ))}, min last ${Math.min(...all.map((r) => r.last))}, max boot ${Math.max(...all.map((r) => r.boot))} |`);

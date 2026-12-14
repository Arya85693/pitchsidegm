/**
 * Long-run check: play many seasons with the real engine and print, season by season, what
 * should stay steady in a realistic world: scoring and home wins, champions' and bottom clubs'
 * points, title winners, the rating spread (players rated 80+, 85+, the best players), how many
 * generated players reach the top, transfer fees, wages and club cash. A drift that is invisible
 * in one season (ratings creeping up, the rich winning everything) shows here.
 *
 *   npx tsx scripts/sim-decade.ts [seasons=10] [engine|fake] [seed=2026] > decade.txt
 */
import { existsSync, readFileSync } from "node:fs";
import { setIntlData } from "../src/engine/international";
import { setManagerData } from "../src/engine/managers";
import { isYearLeague } from "../src/engine/formats";
import { ageOn, overall } from "../src/engine/ratings";
import { leagueTable, newGame, playUntil, seasonComplete } from "../src/engine/season";
import { engineSimulator } from "../src/engine/sim-adapter";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import type { Player, WorldSnapshot } from "../src/engine/types";
import { playedLeagues, type GameWorld } from "../src/engine/world";

const seasons = Number(process.argv[2] ?? 10);
const simulator = process.argv[3] === "fake" ? fakeSimulator : engineSimulator;
if (existsSync("public/data/managers.json")) setManagerData(JSON.parse(readFileSync("public/data/managers.json", "utf8")));
if (existsSync("public/data/international.json")) setIntlData(JSON.parse(readFileSync("public/data/international.json", "utf8")));
const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: Number(process.argv[4] ?? 2026) });
const TOP = ["eng1", "esp1", "ger1", "ita1", "fra1", "ned1", "por1", "tur1", "bel1", "sco1", "aut1", "sui1", "gre1", "nor1", "cze1", "den1"];
const titles: Record<string, string[]> = {};

const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
};
const M = (x: number) => `${(x / 1e6).toFixed(1)}M`;

function players(w: GameWorld): Player[] {
  return Object.values(w.players).filter((p) => p.clubId && !p.retired && !w.leagues.find((l) => l.id === w.clubs[p.clubId!]?.leagueId)?.external);
}

function snapshot(w: GameWorld, label: string) {
  const ps = players(w);
  const ovr = ps.map(overall);
  const top = [...ps].sort((a, b) => overall(b) - overall(a));
  const gen = (p: Player) => p.id.startsWith("g");
  const ages = top.slice(0, 100).map((p) => ageOn(p.birthDate, w.meta.date));
  console.log(`\n[${label}] ${w.meta.date} players ${ps.length} · 85+ ${ovr.filter((x) => x >= 85).length} · 80+ ${ovr.filter((x) => x >= 80).length} · 75+ ${ovr.filter((x) => x >= 75).length} · median ${pct(ovr, 0.5)}`
    + ` · generated in top 100: ${top.slice(0, 100).filter(gen).length}, top 500: ${top.slice(0, 500).filter(gen).length}, 80+: ${ps.filter((p) => gen(p) && overall(p) >= 80).length}`
    + ` · top-100 mean age ${(ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1)}`);
  console.log(`  best: ${top.slice(0, 8).map((p) => `${p.name} ${overall(p)} (${ageOn(p.birthDate, w.meta.date)})`).join(", ")}`);
  const wages = ps.map((p) => p.contract.wage);
  const values = ps.map((p) => p.value);
  console.log(`  wages/week median ${Math.round(pct(wages, 0.5) / 52).toLocaleString()} p90 ${Math.round(pct(wages, 0.9) / 52).toLocaleString()} max ${Math.round(Math.max(...wages) / 52).toLocaleString()}`
    + ` · values median ${M(pct(values, 0.5))} p99 ${M(pct(values, 0.99))} max ${M(Math.max(...values))}`);
  const clubs = Object.values(w.clubs).filter((c) => TOP.includes(c.leagueId));
  const cash = clubs.map((c) => c.finances.balance);
  console.log(`  top-flight club cash median ${M(pct(cash, 0.5))} p10 ${M(pct(cash, 0.1))} p90 ${M(pct(cash, 0.9))} max ${M(Math.max(...cash))} · in debt ${cash.filter((x) => x < 0).length}/${clubs.length}`);
  // Strength spread inside each league: best club's top-14 average against the median club's.
  const spread = TOP.map((id) => {
    const lg = w.leagues.find((l) => l.id === id);
    if (!lg) return "";
    const s = lg.clubIds.map((cid) => {
      const r = ps.filter((p) => p.clubId === cid).map(overall).sort((a, b) => b - a).slice(0, 14);
      return r.reduce((a, b) => a + b, 0) / Math.max(1, r.length);
    }).sort((a, b) => b - a);
    return `${id} ${s[0].toFixed(1)}/${s[Math.floor(s.length / 2)].toFixed(1)}/${s[s.length - 1].toFixed(1)}`;
  });
  console.log(`  best/median/worst top-14: ${spread.join(" · ")}`);
}

snapshot(world, "start");
for (let s = 0; s < seasons; s++) {
  const season = world.meta.season;
  const t0 = performance.now();
  playUntil(world, simulator, seasonComplete, 420);
  const played = world.fixtures.filter((f) => f.result && !f.real && playedLeagues(world).some((l) => l.id === f.competitionId));
  const goals = played.reduce((n, f) => n + f.result!.homeGoals + f.result!.awayGoals, 0);
  const home = played.filter((f) => f.result!.homeGoals > f.result!.awayGoals).length;
  const draw = played.filter((f) => f.result!.homeGoals === f.result!.awayGoals).length;
  console.log(`\n=== ${season} · ${((performance.now() - t0) / 1000).toFixed(0)} s · league goals/match ${(goals / played.length).toFixed(2)} · home ${(100 * home / played.length).toFixed(1)}% draw ${(100 * draw / played.length).toFixed(1)}%`);
  for (const id of TOP) {
    // A calendar-year league (Norway) is part-way through its next season in June: its last
    // finished one is the one to show.
    const league = world.leagues.find((l) => l.id === id);
    const table = league && isYearLeague(league) && league.final ? league.final.table : leagueTable(world, id);
    if (!table.length) continue;
    const champ = world.clubs[table[0].clubId].shortName;
    (titles[id] ??= []).push(champ);
    const scorer = Object.values(world.players)
      .map((p) => p.stats.filter((x) => x.season === season && x.competitionId === id).reduce((n, x) => n + x.goals, 0))
      .reduce((a, b) => Math.max(a, b), 0);
    console.log(`  ${id}: ${champ} ${table[0].points} (2nd ${table[1].points}), last ${table[table.length - 1].points} · top scorer ${scorer}`);
  }
  const deals = (world.transfers ?? []).filter((t) => t.season === season && t.kind === "transfer");
  const fees = deals.map((t) => t.fee).sort((a, b) => b - a);
  console.log(`  transfers ${deals.length} · total ${M(fees.reduce((a, b) => a + b, 0))} · median ${M(pct(fees, 0.5))} · top ${fees.slice(0, 3).map(M).join(", ")}`);
  for (const c of world.competitions ?? []) {
    if (c.season === season && (c.kind === "europe" || c.kind === "super")) console.log(`  ${c.shortName}: ${world.clubs[c.winnerId ?? ""]?.shortName ?? "-"}`);
  }
  if (s < seasons - 1) {
    playUntil(world, simulator, () => false, 1); // the summer
    snapshot(world, `summer after ${season}`);
  }
}
console.log("\nchampions by league:");
for (const [id, list] of Object.entries(titles)) console.log(`  ${id}: ${list.join(", ")}`);

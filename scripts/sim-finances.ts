/**
 * Phase 8 check: play several seasons and print each club's books and budgets.
 *
 *   npx tsx scripts/sim-finances.ts [seasons=3] [engine|fake]
 */
import { readFileSync } from "node:fs";
import { ledgerTotals } from "../src/engine/finance";
import { newGame, playDay, playUntil, seasonComplete } from "../src/engine/season";
import { engineSimulator } from "../src/engine/sim-adapter";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import type { WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 3);
const sim = process.argv[3] === "engine" ? engineSimulator : fakeSimulator;
const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 3 });
const m = (v: number) => `${(v / 1e6).toFixed(0)}M`.padStart(6);
const show = ["Arsenal", "Manchester City", "Real Madrid", "Bayern München", "Paris Saint-Germain", "Inter", "Brentford", "Le Havre", "Sunderland"];

for (let s = 0; s < seasons; s++) {
  playUntil(world, sim, seasonComplete, 420);
  const record = world.history.length;
  playDay(world, sim);
  const rec = world.history[record];
  console.log(`\n=== after ${rec.season}`);
  console.log("club                   fin  rep |   tv  merit europe  match  comm | wages   opex | profit balance | budget  wage/wk");
  for (const name of show) {
    const club = Object.values(world.clubs).find((c) => c.name === name);
    if (!club) continue;
    const l = club.financeHistory?.at(-1);
    if (!l) continue;
    const t = ledgerTotals(l);
    const finish = rec.tables[club.leagueId].findIndex((r) => r.clubId === club.id) + 1;
    console.log(
      `${name.slice(0, 20).padEnd(20)} ${String(finish).padStart(4)} ${String(club.reputation).padStart(4)} |` +
        `${m(l.income.tv)} ${m(l.income.merit)} ${m(l.income.europe)} ${m(l.income.matchday)} ${m(l.income.commercial)} |` +
        `${m(l.expenses.wages)} ${m(l.expenses.operating)} |${m(t.profit)}  ${m(club.finances.balance)} | ${m(club.finances.transferBudget)} ${(club.finances.wageBudget / 1e3).toFixed(0).padStart(6)}K`,
    );
  }
  const all = Object.values(world.clubs);
  const profits = all.map((c) => ledgerTotals(c.financeHistory!.at(-1)!).profit).sort((a, b) => a - b);
  console.log(`clubs in the red: ${all.filter((c) => c.finances.balance < 0).length} · median profit ${m(profits[Math.floor(profits.length / 2)])} · total budgets ${m(all.reduce((n, c) => n + c.finances.transferBudget, 0))}`);
}

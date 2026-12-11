/**
 * Summer transfer check: sales between top-flight clubs, against the real record for the
 * top five leagues, summers 2013-2025 (Transfermarkt export; docs/Transfer Pull Report.md).
 *
 * At each season's end it records every top-flight club's final position and squad value, and
 * each player's share of league minutes and value rank in his squad. It then plays through the
 * summer window and classifies every paid move from one top-flight club to another: was the
 * player a regular (50%+ of league minutes), a star (a regular among the squad's three most
 * valuable), and was the buyer's squad bigger, similar or smaller (by 15%)?
 *
 *   WORLD=public/data/world.json npx tsx scripts/sim-transfers.ts [seasons=3]
 */
import { readFileSync } from "node:fs";
import { ageOn } from "../src/engine/ratings";
import { leagueTable, newGame, playDay, playUntil, seasonComplete, type MatchSimulator } from "../src/engine/season";
import { pickLineup } from "../src/engine/match/lineup";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import type { Player, WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 3);
const simulate: MatchSimulator = (ctx) => {
  const order = (squad: Player[], club: typeof ctx.home) => {
    if (squad.length < 11) return squad;
    const xi = new Set(pickLineup(squad, club.tactics, { date: world.meta.date }).starters.map((p) => p.id));
    return [...squad.filter((p) => xi.has(p.id)), ...squad.filter((p) => !xi.has(p.id))];
  };
  return fakeSimulator({ ...ctx, homeSquad: order(ctx.homeSquad, ctx.home), awaySquad: order(ctx.awaySquad, ctx.away) });
};
const snap = JSON.parse(readFileSync(process.env.WORLD ?? "public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: Number(process.env.SEED ?? 9) });

// Real targets (summers 2013-2025, top-five-league top flights).
const REAL = {
  perSeason: { paid: 162, regulars: 68, stars: 40, regularsFree: 71 },
  regulars: { bigger: 75, similar: 8, smaller: 17 },
  stars: { bigger: 87, similar: 5, smaller: 8 },
  starsPerClubSeason: { "top 4": 0.3, "5-7": 0.46, "8 to 4th-bottom": 0.42, "bottom 3": 0.47 } as Record<string, number>,
  regularsPerClubSeason: { "top 4": 0.63, "5-7": 0.71, "8 to 4th-bottom": 0.66, "bottom 3": 0.87 } as Record<string, number>,
  feeToValue: 1.05,
};

interface ClubSnap { pos: number; n: number; value: number; prestige?: number; reputation: number }
interface PlayerSnap { share: number; rank: number; age: number; value: number }
type Move = { promoted: boolean; season: number; name: string; age: number; fee: number; value: number; regular: boolean; star: boolean; seller: string; buyer: string; sband: string; dir: string; note: string };
const moves: Move[] = [];
const clubSeasons: Record<string, number> = {};

function band(pos: number, n: number): string {
  if (pos <= 4) return "top 4";
  if (pos <= 7) return "5-7";
  if (pos > n - 3) return "bottom 3";
  return "8 to 4th-bottom";
}

for (let s = 0; s < seasons; s++) {
  playUntil(world, simulate, seasonComplete, 420);
  const season = world.meta.season;
  const year = Number(season.slice(0, 4)) + 1;
  // Season-end snapshot of the top flights.
  const clubs = new Map<string, ClubSnap>();
  const players = new Map<string, PlayerSnap>();
  for (const league of world.leagues.filter((l) => l.tier === 1)) {
    const table = leagueTable(world, league.id);
    const games = (league.clubIds.length - 1) * 2;
    table.forEach((row, i) => {
      const club = world.clubs[row.clubId];
      const squad = Object.values(world.players).filter((p) => !p.retired && p.clubId === club.id && !p.loanFrom);
      const value = squad.reduce((n, p) => n + p.value, 0);
      clubs.set(club.id, { pos: i + 1, n: table.length, value, reputation: club.reputation, prestige: (club as { prestige?: number }).prestige });
      clubSeasons[band(i + 1, table.length)] = (clubSeasons[band(i + 1, table.length)] ?? 0) + 1;
      const byValue = [...squad].sort((a, b) => b.value - a.value);
      for (const p of squad) {
        const minutes = p.stats.filter((x) => x.season === season && x.competitionId === league.id && x.clubId === club.id).reduce((n, x) => n + x.minutes, 0);
        players.set(p.id, { share: minutes / (90 * games), rank: byValue.indexOf(p) + 1, age: ageOn(p.birthDate, `${year}-07-01`), value: p.value });
      }
    });
  }
  // Squad values of every club.
  const values = new Map<string, number>();
  for (const p of Object.values(world.players)) if (!p.retired && p.clubId && !p.loanFrom) values.set(p.clubId, (values.get(p.clubId) ?? 0) + p.value);
  const from = world.meta.date;
  playDay(world, simulate); // summer
  playUntil(world, simulate, (w) => w.meta.date >= `${year}-09-03`, 120);
  const topNow = new Set(world.leagues.filter((l) => l.tier === 1).flatMap((l) => l.clubIds));
  for (const t of world.transfers ?? []) {
    if (t.date < from || t.date > `${year}-09-03` || t.kind !== "transfer" || !t.fromClubId || !t.toClubId) continue;
    const seller = clubs.get(t.fromClubId);
    const ps = players.get(t.playerId);
    if (!seller || !ps || !topNow.has(t.toClubId)) continue;
    const buyer = clubs.get(t.toClubId);
    // As in the real record, a buyer just promoted counts as smaller.
    const bv = buyer ? values.get(t.toClubId) ?? 0 : 0;
    const dir = !buyer || bv < seller.value / 1.15 ? "smaller" : bv > seller.value * 1.15 ? "bigger" : "similar";
    const p = world.players[t.playerId];
    const regular = ps.share >= 0.5;
    moves.push({
      promoted: !buyer, season: s, name: p.name, age: ps.age, fee: t.fee, value: ps.value, regular, star: regular && ps.rank <= 3,
      seller: world.clubs[t.fromClubId].shortName, buyer: world.clubs[t.toClubId].shortName, sband: band(seller.pos, seller.n), dir,
      note: `${seller.pos}${buyer ? ` vs ${buyer.pos}` : " vs promoted"}`,
    });
  }
}

const n = seasons;
const paid = moves.filter((m) => m.fee > 0);
const regs = paid.filter((m) => m.regular);
const stars = paid.filter((m) => m.star);
const pct = (x: number, of: number) => `${of ? Math.round((100 * x) / of) : 0}%`;
console.log(`per summer, sim (real): paid moves ${(paid.length / n).toFixed(0)} (${REAL.perSeason.paid}) · regulars ${(regs.length / n).toFixed(0)} (${REAL.perSeason.regulars}) · stars ${(stars.length / n).toFixed(0)} (${REAL.perSeason.stars})`);
for (const [label, group, real] of [["regulars", regs, REAL.regulars], ["stars", stars, REAL.stars]] as const) {
  const c = (d: string) => group.filter((m) => m.dir === d).length;
  console.log(`${label} to bigger / similar / smaller squads: ${pct(c("bigger"), group.length)} / ${pct(c("similar"), group.length)} / ${pct(c("smaller"), group.length)}  (real ${real.bigger}% / ${real.similar}% / ${real.smaller}%)`);
}
const ratios = paid.map((m) => m.fee / Math.max(1, m.value)).sort((a, b) => a - b);
if (ratios.length) console.log(`fee / value median ${ratios[Math.floor(ratios.length / 2)].toFixed(2)} (real about ${REAL.feeToValue})`);
console.log("per club-season, by the seller's finish: stars sold (real) · regulars sold (real)");
for (const b of ["top 4", "5-7", "8 to 4th-bottom", "bottom 3"]) {
  const cs = clubSeasons[b] ?? 1;
  console.log(`  ${b.padEnd(16)} ${(stars.filter((m) => m.sband === b).length / cs).toFixed(2)} (${REAL.starsPerClubSeason[b]}) · ${(regs.filter((m) => m.sband === b).length / cs).toFixed(2)} (${REAL.regularsPerClubSeason[b]})`);
}
console.log("regulars to bigger / similar / smaller squads, by the seller's finish:");
for (const b of ["top 4", "5-7", "8 to 4th-bottom", "bottom 3"]) {
  const g = regs.filter((m) => m.sband === b);
  const c = (d: string) => g.filter((m) => m.dir === d).length;
  console.log(`  ${b.padEnd(16)} ${pct(c("bigger"), g.length)} / ${pct(c("similar"), g.length)} / ${pct(c("smaller"), g.length)} of ${g.length}`);
}
console.log(`regulars to a just-promoted club: ${pct(regs.filter((m) => m.promoted).length, regs.length)} (real 8%)`);
console.log("\nfirst-team players sold to smaller squads:");
for (const m of regs.filter((m) => m.dir === "smaller").sort((a, b) => b.fee - a.fee).slice(0, 12)) {
  console.log(`  ${(m.fee / 1e6).toFixed(0).padStart(4)}M ${m.name} (${m.age}${m.star ? ", star" : ""}) ${m.seller} → ${m.buyer} [finished ${m.note}]`);
}
console.log("\nstars sold, biggest fees:");
for (const m of [...stars].sort((a, b) => b.fee - a.fee).slice(0, 25)) {
  console.log(`  ${(m.fee / 1e6).toFixed(0).padStart(4)}M ${m.name} (${m.age}) ${m.seller} → ${m.buyer} [finished ${m.note}, ${m.dir}]`);
}

/**
 * Club legacy ("prestige") and transfer pull.
 *
 * Players and clubs judge a club by more than last season: Manchester United in a bad spell
 * still pull players a mid-table club with a better season cannot. Fitted on real summer moves
 * of first-team players between top-five-league clubs, 2013-2025 (pipeline/legacy.py,
 * docs/Transfer Pull Report.md), a club's legacy has two parts:
 *
 * - **Honours**: league titles (1 point) and European Cups (3), fading very slowly (half-life
 *   60 years). Trophies keep a fallen giant's pull for decades.
 * - **Standing**: how high it finished each season, and a point for winning the Champions
 *   League, fading fast (half-life 3 years): the clubs winning now pull most. A club
 *   that keeps finishing high (Como, if it stays good) gains pull within a few seasons; a
 *   giant in a slump loses this part quickly but keeps its trophies.
 *
 * legacy = ln(1 + honours) + 0.2 x standing. Prestige puts legacy on the reputation scale (the
 * club with the n-th highest legacy gets the n-th highest reputation), and a club's transfer
 * pull blends its prestige with its current reputation.
 */
import type { Club } from "./types";
import type { GameWorld, SeasonRecord } from "./world";
import { isExternalClub, playedLeagues } from "./world";

export const LEGACY_TUNING = {
  honourHalfLife: 60,
  standingHalfLife: 3,
  standingWeight: 0.2,
  /** Points for a league title and for winning the Champions League. */
  leagueTitle: 1,
  europeanCup: 3,
  /** A Champions League win also counts in standing, so a recent winner gains pull at once. */
  europeanCupStanding: 1,
  /** Share of a Champions League win's legacy that the other European trophies bring. */
  europeanWeight: { ucl: 1, uel: 0.4, uecl: 0.2 } as Record<string, number>,
  /** A title and a finish in these leagues count for less than in the big five (pipeline/legacy.py). */
  leagueWeight: { NED: 0.4, POR: 0.4, TUR: 0.35, BEL: 0.3, SCO: 0.12, AUT: 0.18, SUI: 0.18, GRE: 0.2, NOR: 0.2, CZE: 0.2, DEN: 0.22 } as Record<string, number>,
  /** Share of a club's transfer pull that comes from its prestige (the rest is reputation). */
  pullWeight: 0.4,
  /** A European run short of winning, added to standing per stage reached (last 16 = 1,
   *  quarter-final 2, semi-final 3, final 4), times the competition's weight above. */
  europeanRunStanding: 0.15,
};

const STAGES: Record<string, number> = { "Round of 16": 1, "Quarter-finals": 2, "Semi-finals": 3, Final: 4 };

/**
 * How far a club went in Europe this season: its best stage (0 = out before the last 16, then
 * last 16, quarter-final, semi-final, final; 5 = won) times the weight of the competition, the
 * Champions League counting in full.
 */
export function europeanRun(world: GameWorld, season: string, clubId: string): number {
  let best = 0;
  for (const c of world.competitions ?? []) {
    if (c.kind !== "europe" || c.season !== season) continue;
    let stage = c.winnerId === clubId ? 5 : 0;
    for (const r of c.rounds ?? []) if (r.ties.some((t) => t.aId === clubId || t.bId === clubId)) stage = Math.max(stage, STAGES[r.name] ?? 0);
    best = Math.max(best, stage * (LEGACY_TUNING.europeanWeight[c.id] ?? 0));
  }
  return best;
}

export function legacyScore(club: Club): number {
  const l = club.legacy;
  return l ? Math.log1p(l.honours) + LEGACY_TUNING.standingWeight * l.standing : 0;
}

/** How strongly a club draws players and keeps its own: current reputation blended with prestige. */
export function pull(club: Club): number {
  const w = LEGACY_TUNING.pullWeight;
  return (1 - w) * club.reputation + w * (club.prestige ?? club.reputation);
}

/** One top-flight season's addition to standing: the share of the table below the club, +0.5
 *  for the top four and +0.5 more for the title (as in pipeline/legacy.py). */
export function finishScore(pos: number, n: number): number {
  return (n - pos) / (n - 1) + (pos <= 4 ? 0.5 : 0) + (pos === 1 ? 0.5 : 0);
}

/** Prestige from legacy: the n-th highest legacy gets the n-th highest reputation. */
export function rankPrestige(world: GameWorld): void {
  const clubs = Object.values(world.clubs).filter((c) => !isExternalClub(world, c.id));
  if (!clubs.some((c) => c.legacy)) return; // a save from before legacies: pull is reputation
  const reps = clubs.map((c) => c.reputation).sort((a, b) => b - a);
  const order = [...clubs].sort((a, b) => legacyScore(b) - legacyScore(a) || b.reputation - a.reputation);
  order.forEach((c, i) => (c.prestige = reps[i]));
}

/**
 * The end of a season: old honours and standing fade, this season's finish and trophies are
 * added, and prestige is ranked again. Run after reputations are updated.
 */
export function updateLegacies(world: GameWorld, record: SeasonRecord): void {
  const t = LEGACY_TUNING;
  const clubs = Object.values(world.clubs).filter((c) => !isExternalClub(world, c.id));
  if (!clubs.some((c) => c.legacy)) return;
  const fadeH = 0.5 ** (1 / t.honourHalfLife);
  const fadeS = 0.5 ** (1 / t.standingHalfLife);
  for (const c of clubs) {
    const l = (c.legacy ??= { honours: 0, standing: 0 });
    l.honours *= fadeH;
    l.standing *= fadeS;
  }
  // Final tables as the season ended (before promotion and relegation moved clubs).
  for (const league of playedLeagues(world).filter((l) => l.tier === 1)) {
    const table = record.tables[league.id] ?? [];
    const weight = t.leagueWeight[league.country] ?? 1;
    table.forEach((row, i) => {
      const l = world.clubs[row.clubId]?.legacy;
      if (!l) return;
      l.standing += weight * finishScore(i + 1, table.length);
      if (i === 0) l.honours += weight * t.leagueTitle;
    });
  }
  // A run that fell short of winning still counts a little: the last 16 and beyond.
  // (A winner is counted below, as a trophy.)
  const winners = new Set((world.competitions ?? []).filter((c) => c.kind === "europe" && c.season === record.season && c.winnerId).map((c) => c.winnerId));
  for (const c of clubs) {
    const run = winners.has(c.id) ? 0 : europeanRun(world, record.season, c.id);
    if (run > 0) c.legacy!.standing += t.europeanRunStanding * run;
  }
  for (const comp of world.competitions ?? []) {
    if (comp.kind === "europe" && comp.season === record.season && comp.winnerId) {
      const l = world.clubs[comp.winnerId]?.legacy;
      if (!l) continue;
      // The Europa League and Conference League count for less than the Champions League.
      const weight = t.europeanWeight[comp.id] ?? 0;
      l.honours += t.europeanCup * weight;
      l.standing += t.europeanCupStanding * weight;
    }
  }
  for (const c of clubs) {
    c.legacy!.honours = Math.round(c.legacy!.honours * 1000) / 1000;
    c.legacy!.standing = Math.round(c.legacy!.standing * 1000) / 1000;
  }
  rankPrestige(world);
}

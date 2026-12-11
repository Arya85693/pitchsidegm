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

export const LEGACY_TUNING = {
  honourHalfLife: 60,
  standingHalfLife: 3,
  standingWeight: 0.2,
  /** Points for a league title and for winning the Champions League. */
  leagueTitle: 1,
  europeanCup: 3,
  /** A Champions League win also counts in standing, so a recent winner gains pull at once. */
  europeanCupStanding: 1,
  /** Share of a club's transfer pull that comes from its prestige (the rest is reputation). */
  pullWeight: 0.4,
};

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
  const clubs = Object.values(world.clubs);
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
  const clubs = Object.values(world.clubs);
  if (!clubs.some((c) => c.legacy)) return;
  const fadeH = 0.5 ** (1 / t.honourHalfLife);
  const fadeS = 0.5 ** (1 / t.standingHalfLife);
  for (const c of clubs) {
    const l = (c.legacy ??= { honours: 0, standing: 0 });
    l.honours *= fadeH;
    l.standing *= fadeS;
  }
  // Final tables as the season ended (before promotion and relegation moved clubs).
  for (const league of world.leagues.filter((l) => l.tier === 1)) {
    const table = record.tables[league.id] ?? [];
    table.forEach((row, i) => {
      const l = world.clubs[row.clubId]?.legacy;
      if (!l) return;
      l.standing += finishScore(i + 1, table.length);
      if (i === 0) l.honours += t.leagueTitle;
    });
  }
  for (const comp of world.competitions ?? []) {
    if (comp.kind === "europe" && comp.season === record.season && comp.winnerId) {
      const l = world.clubs[comp.winnerId]?.legacy;
      if (!l) continue;
      l.honours += t.europeanCup;
      l.standing += t.europeanCupStanding;
    }
  }
  for (const c of clubs) {
    c.legacy!.honours = Math.round(c.legacy!.honours * 1000) / 1000;
    c.legacy!.standing = Math.round(c.legacy!.standing * 1000) / 1000;
  }
  rankPrestige(world);
}

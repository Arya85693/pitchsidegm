/**
 * Matchday rules that differ by competition: how many substitutes a club may name.
 *
 * Real rules (2025/26): the Premier League, Championship, Bundesliga, 2. Bundesliga and Ligue 1
 * name 9; LaLiga and LaLiga2 12 (RFEF competition rules); Serie A 15 (since 2022/23) and
 * Serie B 12; Ligue 2 7 (LFP rules: 18 on the team sheet); UEFA competitions 12; the Eredivisie
 * 12 (23 on the sheet), Liga Portugal 12 (from 2026/27), the Süper Lig 10 and the Pro League 9
 * (a 20-man sheet). Every one of
 * them allows 5 substitutions in at most 3 stoppages, half-time not counted.
 */
import type { GameWorld } from "./world";

export const BENCH_SIZES: Record<string, number> = {
  eng1: 9, eng2: 9, esp1: 12, esp2: 12, ger1: 9, ger2: 9, ita1: 15, ita2: 12, fra1: 9, fra2: 7,
  ned1: 12, por1: 12, tur1: 10, bel1: 9,
  sco1: 9, aut1: 9, sui1: 9, gre1: 9, nor1: 9, cze1: 9, den1: 9,
};
export const EUROPE_BENCH = 12;
export const DEFAULT_BENCH = 9;

/** Substitutes a club may name for a fixture in this competition. A domestic cup uses its
 *  country's top division; a play-off its second division. */
export function benchSize(world: GameWorld, competitionId: string): number {
  if (BENCH_SIZES[competitionId]) return BENCH_SIZES[competitionId];
  const comp = world.competitions?.find((c) => c.id === competitionId);
  if (!comp) return DEFAULT_BENCH;
  if (comp.kind === "europe" || comp.kind === "super") return EUROPE_BENCH;
  const tier = comp.kind === "playoff" ? 2 : 1;
  const league = world.leagues.find((l) => l.country === comp.country && l.tier === tier);
  return (league && BENCH_SIZES[league.id]) || DEFAULT_BENCH;
}

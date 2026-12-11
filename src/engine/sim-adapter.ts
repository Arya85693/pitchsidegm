/**
 * Connects the season loop to the Phase 2 match engine.
 *
 * For each fixture: build both team sheets (the user's chosen line-up, or the best XI
 * the assistant can pick), play the match, and hand back the result, the starting XIs
 * and each player's condition at the final whistle.
 */
import { buildTeamSheet, createMatch, finalConditions, finalize, simulateToEnd } from "./match";
import { clubRotation } from "./match/lineup";
import { FORMATIONS } from "./match/formations";
import type { MatchInput, MatchPlayerInput, TeamSheet } from "./match/types";
import { ratingInPosition } from "./ratings";
import type { MatchContext, MatchSimulator, SimulatedMatch } from "./season";
import type { Club, Player } from "./types";
import type { UserLineup } from "./world";
import { daysBetween } from "./calendar";
import { INJURY_TUNING, injuryRisk, medicalOf } from "./injuries";
import type { InjuryRisk } from "./match/types";

function toInput(p: Player & { form?: number; risk?: InjuryRisk }): MatchPlayerInput {
  return { id: p.id, name: p.name, attrs: p.attrs, positions: p.positions, condition: p.condition, morale: p.morale, form: p.form, ...(p.risk ? { risk: p.risk } : {}) };
}

/**
 * The user's line-up as a team sheet. Any slot whose player can't play (injured,
 * suspended, sold) is filled with the best available player for that position, and
 * the bench is topped up the same way, so a stale line-up never stops a match.
 */
export function sheetFromUserLineup(club: Club, squad: Player[], lineup: UserLineup, size = 9): TeamSheet {
  const slots = FORMATIONS[club.tactics.formation];
  const byId = new Map(squad.map((p) => [p.id, p]));
  const used = new Set<string>();
  const starters: (Player | null)[] = slots.map((_, i) => {
    const p = byId.get(lineup.starters[i]);
    if (p && !used.has(p.id)) {
      used.add(p.id);
      return p;
    }
    return null;
  });
  slots.forEach((slot, i) => {
    if (starters[i]) return;
    let best: Player | null = null;
    for (const p of squad) {
      if (used.has(p.id)) continue;
      if (!best || ratingInPosition(p, slot.pos) > ratingInPosition(best, slot.pos)) best = p;
    }
    if (!best) throw new Error(`${club.name} can't name eleven players`);
    starters[i] = best;
    used.add(best.id);
  });
  const bench: Player[] = [];
  for (const id of lineup.bench) {
    const p = byId.get(id);
    if (p && !used.has(p.id) && bench.length < size) {
      bench.push(p);
      used.add(p.id);
    }
  }
  for (const p of squad) {
    if (bench.length >= size) break;
    if (!used.has(p.id)) {
      bench.push(p);
      used.add(p.id);
    }
  }
  return { clubId: club.id, tactics: club.tactics, starters: starters.map((p) => toInput(p!)), bench: bench.map(toInput) };
}

/** Both team sheets plus seed: the exact input the engine plays for this fixture. */
export function matchInput(ctx: MatchContext): MatchInput {
  const sheet = (side: "home" | "away"): TeamSheet => {
    const club = side === "home" ? ctx.home : ctx.away;
    const raw = side === "home" ? ctx.homeSquad : ctx.awaySquad;
    // Hidden form and injury risk ride along on a copy, so the saved players are untouched.
    const squad = raw.map((p) => {
      const m = medicalOf(p);
      return {
        ...p,
        ...(ctx.form ? { form: ctx.form(p.id) } : {}),
        ...(ctx.pick ? { pick: ctx.pick(p.id, club.id) } : {}),
        risk: injuryRisk(p, ctx.date, true),
        // Played three days ago or less, or carrying a heavy workload: a candidate for a rest.
        congested: (!!m.lastMatch && daysBetween(m.lastMatch, ctx.date) <= 3) || (m.load ?? 0) > INJURY_TUNING.loadFrom + 100,
      };
    });
    const size = ctx.benchSize ?? 9;
    if (ctx.userLineup?.side === side) return sheetFromUserLineup(club, squad, ctx.userLineup.lineup, size);
    return buildTeamSheet(club.id, squad, club.tactics, { date: ctx.date, rotation: clubRotation(club), benchSize: size });
  };
  const home = sheet("home");
  const away = sheet("away");
  return {
    home,
    away,
    seed: ctx.seed,
    // The assistant makes substitutions for AI clubs, and for the user when they simulate.
    // The live match viewer (Phase 5) turns the user's side off and lets them choose.
    autoSubs: { home: true, away: true },
  };
}

export const engineSimulator: MatchSimulator = (ctx): SimulatedMatch => {
  const input = matchInput(ctx);
  const state = simulateToEnd(createMatch(input));
  return {
    result: finalize(state),
    lineups: { home: input.home.starters.map((p) => p.id), away: input.away.starters.map((p) => p.id) },
    conditions: finalConditions(state),
  };
};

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
import { overall } from "./ratings";
import { pitchLimit, sheetMinimum, sheetTrained } from "./registration";
import type { InjuryRisk } from "./match/types";
import { planTactics, type PlanSide } from "./match/plan";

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

/**
 * A league that wants a number of players trained in the country on every team sheet (the Pro
 * League six, the Championship seven): the weakest outsiders on the bench make way for the best
 * trained players left out, keeping a substitute keeper. Starters are never changed.
 */
export function meetSheetMinimum(sheet: TeamSheet, squad: Player[], club: Club, min: number, date: string, size: number): void {
  if (!min) return;
  const byId = new Map(squad.map((p) => [p.id, p]));
  const trained = (id: string) => { const p = byId.get(id); return !!p && sheetTrained(p, club); };
  let have = [...sheet.starters, ...sheet.bench].filter((x) => trained(x.id)).length;
  if (have >= min) return;
  const on = new Set([...sheet.starters, ...sheet.bench].map((x) => x.id));
  const spare = squad
    .filter((p) => !on.has(p.id) && sheetTrained(p, club) && (!p.injury || p.injury.until <= date))
    .sort((a, b) => overall(b) - overall(a));
  while (have < min && spare.length && sheet.bench.length < size) {
    sheet.bench.push(toInput(spare.shift()!));
    have += 1;
  }
  const keepers = () => sheet.bench.filter((x) => x.positions[0] === "GK").length;
  const outsiders = sheet.bench
    .map((x, i) => ({ i, p: byId.get(x.id) }))
    .filter((x) => x.p && !sheetTrained(x.p, club))
    .sort((a, b) => overall(a.p!) - overall(b.p!));
  for (const o of outsiders) {
    if (have >= min || !spare.length) break;
    if (sheet.bench[o.i].positions[0] === "GK" && keepers() <= 1) continue;
    sheet.bench[o.i] = toInput(spare.shift()!);
    have += 1;
  }
}

/**
 * A league that limits foreign players in a match (Switzerland, Greece, Czechia): a starting XI
 * with too many loses its weakest ones for the best players the limit doesn't count, from the
 * bench or the rest of the squad, each in the same slot. The engine keeps the limit on
 * substitutions (match/engine.ts breaksLimit).
 */
export function meetPitchLimit(sheet: TeamSheet, squad: Player[], club: Club, competitionId: string, date: string, size: number): void {
  const limit = pitchLimit(club, competitionId, squad);
  if (!limit) return;
  sheet.limit = limit;
  const counted = new Set(limit.ids);
  const slots = FORMATIONS[sheet.tactics.formation];
  const byId = new Map(squad.map((p) => [p.id, p]));
  for (let guard = 0; guard < 11 && sheet.starters.filter((x) => counted.has(x.id)).length > limit.max; guard++) {
    // The counted starter who matters least in his slot.
    const at = sheet.starters
      .map((x, i) => ({ i, p: byId.get(x.id) }))
      .filter((x) => x.p && counted.has(x.p.id))
      .sort((a, b) => ratingInPosition(a.p!, slots[a.i].pos) - ratingInPosition(b.p!, slots[b.i].pos))[0];
    if (!at) break;
    const pos = slots[at.i].pos;
    const on = new Set(sheet.starters.map((x) => x.id));
    const options = squad
      .filter((p) => !on.has(p.id) && !counted.has(p.id) && (!p.injury || p.injury.until <= date) && (pos === "GK") === (p.positions[0] === "GK"))
      .sort((a, b) => ratingInPosition(b, pos) - ratingInPosition(a, pos));
    const inn = options[0];
    if (!inn) break;
    const out = sheet.starters[at.i];
    sheet.starters[at.i] = toInput(inn);
    // The new starter leaves the bench; the dropped one takes his place there if there's room.
    sheet.bench = sheet.bench.filter((x) => x.id !== inn.id);
    if (sheet.bench.length < size) sheet.bench.push(out);
  }
}

/** Both team sheets plus seed: the exact input the engine plays for this fixture. */
/** How good the eleven named are, each in the slot he plays. */
function elevenStrength(s: TeamSheet): number {
  const slots = FORMATIONS[s.tactics.formation];
  return s.starters.reduce((t, p, i) => t + ratingInPosition(p, slots[i].pos), 0) / Math.max(1, s.starters.length);
}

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
    const s = ctx.userLineup?.side === side
      ? sheetFromUserLineup(club, squad, ctx.userLineup.lineup, size)
      : buildTeamSheet(club.id, squad, club.tactics, { date: ctx.date, rotation: clubRotation(club), benchSize: size });
    const style = ctx.style?.(club.id);
    if (style) s.style = style;
    meetSheetMinimum(s, squad, club, sheetMinimum(club, ctx.fixture.competitionId), ctx.date, size);
    meetPitchLimit(s, squad, club, ctx.fixture.competitionId, ctx.date, size);
    return s;
  };
  const home = sheet("home");
  const away = sheet("away");
  // A computer manager sets up for this opponent, and changes it as the match goes (match/plan.ts).
  const sides: Record<"home" | "away", PlanSide> = {
    home: { strength: elevenStrength(home), home: true, pragmatism: ctx.pragmatism?.(home.clubId) ?? 0 },
    away: { strength: elevenStrength(away), home: false, pragmatism: ctx.pragmatism?.(away.clubId) ?? 0 },
  };
  for (const [s, own, opp] of [[home, sides.home, sides.away], [away, sides.away, sides.home]] as const) {
    if (ctx.pragmatism?.(s.clubId) === undefined) continue;
    s.tactics = planTactics(s.tactics, own, opp);
    s.adapt = { pragmatism: own.pragmatism };
  }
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

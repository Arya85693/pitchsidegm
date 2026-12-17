/**
 * Running a scouting search and explaining each result.
 */
import { ageOn, overall } from "../ratings";
import { POSITION_GROUP, type Attributes, type Player } from "../types";
import type { GameWorld } from "../world";
import { matches, type ScoutFilters, type ScoutRow } from "./filters";
import { spotMatch, spotsFor } from "./positions";
import { bestAttributes, groupStats, signatureAttributes, similarity } from "./similarity";

const LABEL: Record<keyof Attributes, string> = {
  pace: "pace", finishing: "finishing", longShots: "long shots", passing: "passing", vision: "vision",
  crossing: "crossing", dribbling: "dribbling", tackling: "tackling", positioning: "positioning",
  aerial: "aerial ability", strength: "strength", stamina: "stamina", goalkeeping: "goalkeeping",
};

export function scout(world: GameWorld, filters: ScoutFilters, limit = 50): ScoutRow[] {
  const all = Object.values(world.players).filter((p) => !p.retired);
  const stats = groupStats(all);
  const target = filters.similarTo ? world.players[filters.similarTo] : undefined;
  const f: ScoutFilters = { ...filters };
  // "Like X" without a position means "same position group as X".
  if (target && !f.positions?.length && !f.groups?.length) f.groups = [POSITION_GROUP[target.positions[0]]];

  const rows: ScoutRow[] = [];
  for (const p of all) {
    if (!p.clubId && !f.contractExpiresBy) continue;
    if (target && p.id === target.id) continue;
    if (!matches(world, p, f)) continue;
    const season = p.stats.filter((s) => s.season === world.meta.season);
    const ovr = overall(p);
    const m = f.positions?.length || f.groups?.length ? spotMatch(p, ovr, spotsFor(f.positions, f.groups)) : null;
    rows.push({
      player: p,
      overall: ovr,
      match: m?.match,
      posRating: m?.rating,
      age: ageOn(p.birthDate, world.meta.date),
      goals: season.reduce((n, s) => n + s.goals, 0),
      assists: season.reduce((n, s) => n + s.assists, 0),
      similarity: target ? similarity(target, p, stats) : undefined,
      reasons: [],
    });
  }

  // Players whose main position it is come first; those who also play there after them.
  const main = (a: ScoutRow, b: ScoutRow) => (a.match === "also" ? 1 : 0) - (b.match === "also" ? 1 : 0);
  if (target) rows.sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0) || b.overall - a.overall);
  else if ((f.maxAge ?? 99) <= 23 || f.minPotential) rows.sort((a, b) => main(a, b) || b.player.potential - a.player.potential || b.overall - a.overall);
  else rows.sort((a, b) => main(a, b) || b.overall - a.overall || a.player.value - b.player.value);

  // A common position fills the list with its own players: keep a quarter of the places for the
  // best of those who also play there, so they still show up after them.
  const also = rows.filter((r) => r.match === "also");
  const top = also.length && !target
    ? [...rows.filter((r) => r.match !== "also").slice(0, limit - Math.min(also.length, Math.floor(limit / 4))), ...also].slice(0, limit)
    : rows.slice(0, limit);
  for (const r of top) r.reasons = explain(r, f, target, stats[POSITION_GROUP[r.player.positions[0]]]);
  return top;
}

function explain(r: ScoutRow, f: ScoutFilters, target: Player | undefined, stats: ReturnType<typeof groupStats>[keyof ReturnType<typeof groupStats>]): string[] {
  const p = r.player;
  const reasons: string[] = [];
  if (target && r.similarity !== undefined) {
    const shared = signatureAttributes(target, stats, 4).filter((k) => signatureAttributes(p, stats, 4).includes(k));
    reasons.push(`${r.similarity}% match to ${target.name}${shared.length ? `: both stand out for ${shared.map((k) => LABEL[k]).join(", ")}` : ""}`);
  }
  for (const k of Object.keys(f.minAttrs ?? {}) as (keyof Attributes)[]) reasons.push(`${cap(LABEL[k])} ${p.attrs[k]}`);
  if (!target) {
    const sig = bestAttributes(p, stats, 2).filter((k) => !(f.minAttrs && k in f.minAttrs));
    if (sig.length) reasons.push(`Best at ${sig.map((k) => `${LABEL[k]} (${p.attrs[k]})`).join(" and ")}`);
  }
  if (p.potential - r.overall >= 6) reasons.push(`Room to grow: potential ${p.potential}`);
  if (f.maxValue !== undefined) reasons.push(`Valued at €${(p.value / 1e6).toFixed(1)}M, within budget`);
  if (r.goals + r.assists >= 5) reasons.push(`${r.goals} goals, ${r.assists} assists this season`);
  if (p.contract.expires <= (f.contractExpiresBy ?? 0)) reasons.push(`Contract ends June ${p.contract.expires}`);
  return reasons.slice(0, 4);
}

function cap(s: string): string {
  return s[0].toUpperCase() + s.slice(1);
}

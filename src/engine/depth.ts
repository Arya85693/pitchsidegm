/**
 * Squad depth: who covers each place in the team, how far the drop is to the backup, and
 * whether a young squad has any experience on the bench.
 *
 * Real squads (the game's real data, 2026) set the standards:
 *   - cover: almost every club has at least two players who can play each place in its team
 *     (a right-back and someone else who can play there, often a centre-back or a winger);
 *   - the drop from a starter to his best backup: median and 90th percentile by unit (keepers
 *     6 and 15, centre-backs 3 and 8, full-backs 4 and 11...). A drop bigger than nine clubs in
 *     ten have is a hole, even with bodies in the squad (a 77 keeper with a 62 behind him);
 *   - experience: real squads carry about five players aged 30 or over, nine in ten at least two.
 *     The youngest squads (Como, average 23.6) still keep a few: old heads for the bench.
 * Computer clubs use this to protect their last cover and to sign backups (transfers/ai.ts);
 * the chief scout uses it for the user (transfers/recommend.ts).
 */
import { pickLineup } from "./match/lineup";
import { FORMATIONS } from "./match/formations";
import { ageOn, ratingInPosition } from "./ratings";
import type { Club, Player, Position } from "./types";

export type DepthUnit = "GK" | "FB" | "CB" | "CM" | "AM" | "W" | "ST";

/** Positions that cover each other (a right-back and a right wing-back), keyed by the first. */
export const COVER_GROUPS: Record<string, Position[]> = {
  GK: ["GK"], RB: ["RB", "RWB"], LB: ["LB", "LWB"], CB: ["CB"], CM: ["DM", "CM"], AM: ["AM"],
  RW: ["RW", "RM"], LW: ["LW", "LM"], ST: ["ST"],
};
const GROUP_OF = Object.fromEntries(Object.entries(COVER_GROUPS).flatMap(([k, ps]) => ps.map((p) => [p, k]))) as Record<Position, string>;
const UNIT_OF_GROUP: Record<string, DepthUnit> = { GK: "GK", RB: "FB", LB: "FB", CB: "CB", CM: "CM", AM: "AM", RW: "W", LW: "W", ST: "ST" };
export const COVER_NAME: Record<string, string> = {
  GK: "goalkeeper", RB: "right-back", LB: "left-back", CB: "centre-back", CM: "central midfield", AM: "attacking midfield",
  RW: "right wing", LW: "left wing", ST: "striker",
};

export const DEPTH_TUNING = {
  /** Starter to best backup, in rating points: real median and 90th percentile, by unit. */
  gap: { GK: [6, 15], FB: [4, 11], CB: [3, 8], CM: [5, 12], AM: [3, 10], W: [4, 10], ST: [4, 10] } as Record<DepthUnit, [number, number]>,
  /** Players out at least this long don't count as cover. */
  longOutDays: 42,
  /** Experience: age that counts, and the fewest such players a squad keeps (real 10th percentile). */
  veteranAge: 30,
  minVeterans: 2,
  /** A squad this young on average wants one more. */
  youngSquad: 24,
  /** Issue scores (against transfers/ai.ts squad needs, whose thin groups score 1.5 per missing player). */
  coverScore: 3,
  backupScore: 1.4,
  experienceScore: 1.1,
};

export interface DepthIssue {
  kind: "cover" | "backup" | "experience";
  /** The cover group (RB, GK...), or null for experience. */
  group: string | null;
  positions: Position[];
  unit: DepthUnit | null;
  /** Rating a signing should reach. */
  target: number;
  score: number;
  starter?: Player;
  backup?: Player | null;
  gap?: number;
  text: string;
}

function outLong(p: Player, date: string): boolean {
  return !!p.injury && (Date.parse(p.injury.until) - Date.parse(date)) / 86_400_000 >= DEPTH_TUNING.longOutDays;
}

/** Players (not out long-term) who can play a cover group. */
export function coverFor(squad: Player[], group: string, date: string, without?: string): Player[] {
  const ps = COVER_GROUPS[group];
  return squad.filter((p) => p.id !== without && !p.loanFrom && !outLong(p, date) && p.positions.some((x) => ps.includes(x)));
}

/** The cover groups in a formation, with how many places each has. */
export function formationGroups(club: Pick<Club, "tactics">): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of FORMATIONS[club.tactics.formation] ?? FORMATIONS["4-3-3"]) {
    const g = GROUP_OF[s.pos];
    out.set(g, (out.get(g) ?? 0) + 1);
  }
  return out;
}

/** Would losing this player leave a place in the team without two players for it? */
export function isLastCover(p: Player, squad: Player[], club: Pick<Club, "tactics">, date: string): boolean {
  for (const [g, places] of formationGroups(club)) {
    if (!p.positions.some((x) => COVER_GROUPS[g].includes(x))) continue;
    if (coverFor(squad, g, date, p.id).length < places + 1) return true;
  }
  return false;
}

/** The squad's depth problems, worst first. */
export function depthIssues(club: Club, squad: Player[], date: string): DepthIssue[] {
  const t = DEPTH_TUNING;
  const issues: DepthIssue[] = [];
  const able = squad.filter((p) => !outLong(p, date));
  if (able.length < 11) return issues;
  const { starters } = pickLineup(able, club.tactics, { date });
  const slots = FORMATIONS[club.tactics.formation] ?? FORMATIONS["4-3-3"];
  const starting = new Set(starters.map((s) => s.id));
  const byId = new Map(squad.map((p) => [p.id, p]));
  const groups = formationGroups(club);
  const level = starters.reduce((n, s, i) => n + ratingInPosition(s, slots[i].pos), 0) / starters.length;

  for (const [g, places] of groups) {
    const unit = UNIT_OF_GROUP[g];
    const positions = COVER_GROUPS[g];
    const cover = coverFor(squad, g, date);
    // The weakest drop in the group: each starter there against the best fit player left out.
    let worst: { starter: Player; backup: Player | null; gap: number; rating: number } | null = null;
    slots.forEach((s, i) => {
      if (GROUP_OF[s.pos] !== g) return;
      const starter = byId.get(starters[i].id);
      if (!starter) return;
      const rating = ratingInPosition(starter, s.pos);
      const bench = able.filter((p) => !starting.has(p.id) && !p.loanFrom);
      let backup: Player | null = null;
      let best = 40;
      for (const p of bench) {
        const r = ratingInPosition(p, s.pos);
        if (r > best) { best = r; backup = p; }
      }
      const gap = rating - best;
      if (!worst || gap > worst.gap) worst = { starter, backup, gap, rating };
    });
    const w = worst as { starter: Player; backup: Player | null; gap: number; rating: number } | null;
    if (cover.length < places + 1) {
      const fill = w?.backup ? ` If ${w.starter.name} is out, ${w.backup.name} has to fill in out of position.` : "";
      issues.push({
        kind: "cover", group: g, positions, unit, target: Math.round((w?.rating ?? level) - t.gap[unit][0]),
        score: t.coverScore, starter: w?.starter, backup: w?.backup ?? null, gap: w?.gap,
        text: `No cover at ${COVER_NAME[g]}: only ${cover.length === 0 ? "nobody" : cover.map((p) => p.name).join(" and ")} can play there.${fill}`,
      });
    } else if (w && w.gap > t.gap[unit][1]) {
      issues.push({
        kind: "backup", group: g, positions, unit, target: Math.round(w.rating - t.gap[unit][0]),
        score: t.backupScore + (w.gap - t.gap[unit][1]) / 5, starter: w.starter, backup: w.backup, gap: Math.round(w.gap),
        text: `If ${w.starter.name} is out, ${w.backup ? `${w.backup.name} comes in` : "the drop is big"}: ${Math.round(w.gap)} points weaker, a bigger drop than at nine clubs in ten.`,
      });
    }
  }

  const ages = squad.map((p) => ageOn(p.birthDate, date));
  const veterans = ages.filter((a) => a >= t.veteranAge).length;
  const mean = ages.reduce((a, b) => a + b, 0) / Math.max(1, ages.length);
  const wanted = t.minVeterans + (mean < t.youngSquad ? 1 : 0);
  if (veterans < wanted) {
    issues.push({
      kind: "experience", group: null, positions: [], unit: null, target: Math.round(level - 6),
      score: t.experienceScore + (wanted - veterans) * 0.3,
      text: `Only ${veterans} ${veterans === 1 ? "player" : "players"} aged ${t.veteranAge} or over in a squad averaging ${mean.toFixed(1)}: an experienced head for the bench helps a young team.`,
    });
  }
  return issues.sort((a, b) => b.score - a.score);
}

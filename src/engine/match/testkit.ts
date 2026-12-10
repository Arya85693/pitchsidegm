/**
 * Synthetic squads for tests and calibration.
 *
 * makeSquad(level) builds 23 made-up players whose overall ratings sit around `level`.
 * Each position has a template: the attributes that matter for it sit above the level,
 * the ones that do not sit below it, and every value gets a little random noise.
 * This lets the engine be tuned before (and independently of) the real data.
 */
import type { Attributes, Player, Position, Tactics } from "../types";
import { ATTRIBUTE_KEYS } from "../types";
import { overall } from "../ratings";
import { createRng, normal } from "../rng";
import type { Rng } from "../rng";
import { buildTeamSheet } from "./lineup";
import type { TeamSheet } from "./types";

type Template = Partial<Record<keyof Attributes, number>>;

/**
 * Offsets from a player's overall for each position, measured on the real 2026/27
 * squads (public/data/world.json, 2,549 players): e.g. a real centre-back's tackling
 * sits 1 point below his overall and his finishing 31 below. Using real profiles
 * means the synthetic calibration exercises the engine the way real squads do.
 */
const TEMPLATES: Record<string, Template> = {
  GK: { pace: -34, finishing: -54, longShots: -50, passing: -13, vision: -35, crossing: -50, dribbling: -42, tackling: -50, positioning: -8, aerial: -4, strength: 0, stamina: -26, goalkeeping: 2 },
  CB: { pace: -13, finishing: -31, longShots: -23, passing: -2, vision: -21, crossing: -27, dribbling: -19, tackling: -1, positioning: 3, aerial: 3, strength: 2, stamina: -3, goalkeeping: -63 },
  FB: { pace: 2, finishing: -31, longShots: -22, passing: -5, vision: -10, crossing: 1, dribbling: -6, tackling: 6, positioning: 1, aerial: -10, strength: -9, stamina: 0, goalkeeping: -64 },
  DM: { pace: -10, finishing: -23, longShots: -8, passing: 6, vision: -4, crossing: -7, dribbling: -4, tackling: 3, positioning: 4, aerial: -15, strength: -10, stamina: 2, goalkeeping: -66 },
  CM: { pace: -4, finishing: -16, longShots: -4, passing: 7, vision: 2, crossing: -7, dribbling: -1, tackling: -5, positioning: -5, aerial: -18, strength: -11, stamina: 3, goalkeeping: -62 },
  AM: { pace: -2, finishing: -7, longShots: -1, passing: 0, vision: 8, crossing: -3, dribbling: 1, tackling: -22, positioning: -22, aerial: -20, strength: -15, stamina: 0, goalkeeping: -65 },
  W:  { pace: 6, finishing: -4, longShots: -7, passing: -3, vision: -2, crossing: 0, dribbling: 3, tackling: -24, positioning: -23, aerial: -19, strength: -17, stamina: -4, goalkeeping: -65 },
  ST: { pace: 4, finishing: 4, longShots: -1, passing: -12, vision: -6, crossing: -20, dribbling: 1, tackling: -33, positioning: -29, aerial: -4, strength: 0, stamina: -6, goalkeeping: -63 },
};

const TEMPLATE_OF: Record<Position, string> = {
  GK: "GK", CB: "CB", RB: "FB", LB: "FB", RWB: "FB", LWB: "FB", DM: "DM", CM: "CM", AM: "AM",
  RM: "W", LM: "W", RW: "W", LW: "W", ST: "ST",
};

/** Secondary positions real players at each position usually also list. */
const ALSO: Record<Position, Position[]> = {
  GK: [], CB: ["CB"], RB: ["RWB", "RM"], LB: ["LWB", "LM"], RWB: ["RB", "RM"], LWB: ["LB", "LM"],
  DM: ["CM", "CB"], CM: ["DM", "AM"], AM: ["CM", "LW", "RW"], RM: ["RW", "RWB"], LM: ["LW", "LWB"],
  RW: ["RM", "LW", "AM"], LW: ["LM", "RW", "AM"], ST: ["LW", "RW"],
};

/** The 23 positions of a typical squad. */
const SQUAD: Position[] = [
  "GK", "GK", "GK",
  "CB", "CB", "CB", "CB", "RB", "RB", "LB", "LB",
  "DM", "DM", "CM", "CM", "CM", "AM",
  "RW", "LW", "RW", "ST", "ST", "ST",
];

export function makePlayer(id: string, pos: Position, level: number, rng: Rng): Player {
  const tpl = TEMPLATES[TEMPLATE_OF[pos]];
  const attrs = {} as Attributes;
  for (const k of ATTRIBUTE_KEYS) {
    const v = level + (tpl[k] ?? -12) + normal(rng, 0, 7);
    attrs[k] = Math.round(Math.max(5, Math.min(97, v)));
  }
  return {
    id, name: `Player ${id}`, birthDate: "1998-01-01", nationality: "XXX", nationalityName: "Testland",
    height: 180, positions: [pos, ...ALSO[pos].filter((x) => x !== pos)], clubId: null, shirtNumber: null, attrs, potential: level,
    personality: { loyalty: 10, ambition: 10, professionalism: 10 }, contract: { wage: 0, expires: 2028 },
    value: 0, injury: null, morale: 65, condition: 100, joined: "2024-07-01", academy: false, captain: false,
    generated: true, loanFrom: null, transferStatus: "none", stats: [],
  };
}

/** 23 synthetic players at roughly `level` overall. */
export function makeSquad(prefix: string, level: number, seed: number): Player[] {
  const rng = createRng(seed);
  return SQUAD.map((pos, i) => makePlayer(`${prefix}${i}`, pos, level, rng));
}

export const DEFAULT_TACTICS: Tactics = {
  formation: "4-3-3", mentality: "balanced", pressing: "medium", tempo: "normal", width: "normal",
};

export function makeSheet(prefix: string, level: number, seed: number, tactics: Tactics = DEFAULT_TACTICS): TeamSheet {
  return buildTeamSheet(prefix, makeSquad(prefix, level, seed), tactics);
}

/** Average overall of a team sheet's starters, in the positions they are listed for. */
export function sheetLevel(squad: Player[]): number {
  return squad.reduce((t, p) => t + overall(p), 0) / squad.length;
}

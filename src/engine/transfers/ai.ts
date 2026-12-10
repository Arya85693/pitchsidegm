/**
 * Phase 9: computer-run clubs in the transfer market.
 *
 * Every day a window is open, `marketDay` runs:
 *
 * 1. Unhappy players hand in transfer requests; their clubs list them.
 * 2. Each computer club has a chance to act. It finds its biggest squad gap (a position
 *    group that is thin or whose weakest starter is well below the team), looks for an
 *    affordable upgrade it can persuade to come, and buys them. A club whose squad is
 *    too big lists its least wanted players instead.
 * 3. If nobody in the five leagues fits, it may sign a player from abroad (a generated
 *    player, as if from Portugal, the Netherlands, Brazil...). This is how talent flows
 *    into the leagues, as it does in reality.
 * 4. When a club targets one of the user's players, it makes an offer that the user
 *    accepts or rejects (the offer expires after a few days).
 *
 * On the last day of a window, clubs still over the squad limit release players.
 */
import { keepScore, namePools, positionProfiles, uniqueName, clampTrait, freeShirtNumber } from "../development";
import { ageOn, clampRating, overall, overallAt } from "../ratings";
import { createRng, hashSeed, int, next, normal, pick, type Rng } from "../rng";
import { POSITION_GROUP, type Attributes, type Club, type Player, type Position, type PositionGroup } from "../types";
import { ATTRIBUTE_KEYS } from "../types";
import { modelValue, roundMoney } from "../value";
import type { GameWorld } from "../world";
import { newId } from "../world";
import { MARKET_TUNING, completeTransfer, pushNews, release, seasonEndYear, windowOpen, type TransferOffer } from "./market";
import { askingPrice, contractYears, notForSale, refusesToJoin, wageDemand } from "./pricing";

export const AI_TUNING = {
  /** Chance a computer club looks at the market on a given window day. */
  actChance: { summer: 0.07, winter: 0.05 },
  /** Most signings per club per window. */
  maxSignings: { summer: 4, winter: 2 },
  /** Chance of signing from abroad when no one in the five leagues fits. */
  abroadChance: 0.35,
  /** Chance a club below this reputation scouts abroad first (smaller clubs rely on it more). */
  abroadFirstChance: 0.2,
  abroadFirstBelowRep: 82,
  abroadMaxOverall: 83,
  /** Squad size limits for computer clubs. */
  sellAbove: 29,
  minSquadToSell: 22,
  /** Computer clubs may run their wage bill this far over the board's budget. */
  wageTolerance: 1.1,
  releaseAbove: 31,
  /** Minimum players per position group, and starters wanted per group come from the formation. */
  minGroup: { GK: 2, DEF: 7, MID: 7, ATT: 4 } as Record<PositionGroup, number>,
  /** Daily chance that an unhappy player hands in a transfer request. */
  requestChance: 0.08,
  /** Chance a club that wants one of the user's (happy) players bids anyway. */
  poachUserChance: 0.25,
  /** Nationalities signed from abroad, weighted. */
  abroadNations: ["BRA", "ARG", "POR", "NED", "BEL", "URU", "COL", "CRO", "SRB", "DEN", "NOR", "SUI", "AUT", "TUR", "MAR", "SEN", "CIV", "NGA", "JPN", "KOR", "USA", "MEX", "ECU", "SCO", "POL", "CZE", "UKR", "SWE", "GHA"],
};

const GROUPS: PositionGroup[] = ["GK", "DEF", "MID", "ATT"];
const GROUP_POSITIONS: Record<PositionGroup, Position[]> = {
  GK: ["GK"],
  DEF: ["CB", "CB", "RB", "LB"],
  MID: ["DM", "CM", "CM", "AM"],
  ATT: ["ST", "RW", "LW", "ST"],
};

function windowKind(date: string): "summer" | "winter" {
  return date.slice(5, 7) === "01" ? "winter" : "summer";
}

function windowStart(date: string): string {
  return windowKind(date) === "winter" ? `${date.slice(0, 4)}-01-01` : `${date.slice(0, 4)}-06-01`;
}

function isLastWindowDay(date: string): boolean {
  return date.endsWith("-08-31") || date.endsWith("-01-31");
}

/** Starters per group for a formation such as "4-2-3-1": defenders first, attackers last. */
export function startersByGroup(formation: string): Record<PositionGroup, number> {
  const parts = formation.split("-").map(Number);
  return { GK: 1, DEF: parts[0], MID: parts.slice(1, -1).reduce((a, b) => a + b, 0), ATT: parts[parts.length - 1] };
}

export interface SquadNeed {
  group: PositionGroup;
  /** Overall the club wants the new player to have at least. */
  target: number;
  score: number;
}

interface GroupShape {
  level: number;
  weakest: Record<PositionGroup, number>;
  counts: Record<PositionGroup, number>;
}

function groupShape(squad: Player[], formation: string, ovr: (p: Player) => number): GroupShape {
  const starters = startersByGroup(formation);
  const byGroup: Record<PositionGroup, number[]> = { GK: [], DEF: [], MID: [], ATT: [] };
  for (const p of squad) byGroup[POSITION_GROUP[p.positions[0]]].push(ovr(p));
  for (const g of GROUPS) byGroup[g].sort((a, b) => b - a);
  const xi = GROUPS.flatMap((g) => byGroup[g].slice(0, starters[g]));
  const level = xi.length ? xi.reduce((a, b) => a + b, 0) / xi.length : 60;
  const weakest = {} as Record<PositionGroup, number>;
  const counts = {} as Record<PositionGroup, number>;
  for (const g of GROUPS) {
    weakest[g] = byGroup[g][starters[g] - 1] ?? 40;
    counts[g] = byGroup[g].length;
  }
  return { level, weakest, counts };
}

/**
 * How far each group's weakest starter usually sits from the team's level across all
 * clubs, and how much that varies. Keepers' ratings run on a different scale and spread
 * more widely than outfield players', so gaps are judged against what is normal for the
 * group, in units of its usual spread.
 */
export interface GroupNorms {
  offset: Record<PositionGroup, number>;
  spread: Record<PositionGroup, number>;
}

export function groupNorms(shapes: GroupShape[]): GroupNorms {
  const offset = { GK: 0, DEF: 0, MID: 0, ATT: 0 } as Record<PositionGroup, number>;
  const spread = { GK: 3, DEF: 3, MID: 3, ATT: 3 } as Record<PositionGroup, number>;
  if (!shapes.length) return { offset, spread };
  for (const g of GROUPS) {
    const gaps = shapes.map((s) => s.weakest[g] - s.level);
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const sd = Math.sqrt(gaps.reduce((n, x) => n + (x - mean) ** 2, 0) / gaps.length);
    offset[g] = mean;
    spread[g] = Math.max(1.5, sd);
  }
  return { offset, spread };
}

/** The club's biggest gap: a thin group, or a group whose weakest starter lags more than usual. */
export function squadNeed(squad: Player[], formation: string, ovr: (p: Player) => number, norms?: GroupNorms): SquadNeed {
  const shape = groupShape(squad, formation, ovr);
  let best: SquadNeed = { group: "MID", target: Math.round(shape.level), score: -Infinity };
  for (const g of GROUPS) {
    const expected = shape.level + (norms?.offset[g] ?? 0);
    const thin = Math.max(0, AI_TUNING.minGroup[g] - shape.counts[g]) * 1.5;
    const lag = (expected - shape.weakest[g]) / (norms?.spread[g] ?? 3);
    const score = thin + lag;
    if (score > best.score) best = { group: g, target: Math.round(Math.max(shape.weakest[g] + 3, expected)), score };
  }
  return best;
}

interface DayCache {
  ovr: Map<string, number>;
  squads: Map<string, Player[]>;
  active: Player[];
}

function buildCache(world: GameWorld): DayCache {
  const ovr = new Map<string, number>();
  const squads = new Map<string, Player[]>();
  const active: Player[] = [];
  for (const p of Object.values(world.players)) {
    if (p.retired) continue;
    active.push(p);
    ovr.set(p.id, overall(p));
    if (p.clubId) {
      let s = squads.get(p.clubId);
      if (!s) squads.set(p.clubId, (s = []));
      s.push(p);
    }
  }
  return { ovr, squads, active };
}

export interface MarketDayReport {
  signings: number;
  abroad: number;
  offersToUser: number;
  requests: number;
}

export function marketDay(world: GameWorld, date: string): MarketDayReport {
  const report: MarketDayReport = { signings: 0, abroad: 0, offersToUser: 0, requests: 0 };
  expireOffers(world, date);
  if (!windowOpen(date)) return report;
  const rng = createRng(hashSeed(world.meta.seed, "market", date));
  const kind = windowKind(date);
  const cache = buildCache(world);
  const user = world.meta.userClubId;

  report.requests = transferRequests(world, cache, rng);

  const start = windowStart(date);
  const signedThisWindow = new Map<string, number>();
  for (const t of world.transfers ?? []) {
    if (t.date >= start && t.toClubId && t.kind !== "release") signedThisWindow.set(t.toClubId, (signedThisWindow.get(t.toClubId) ?? 0) + 1);
  }

  const clubs = Object.values(world.clubs).filter((c) => c.id !== user);
  const ovrOf = (p: Player) => cache.ovr.get(p.id) ?? overall(p);
  const norms = groupNorms(clubs.map((c) => groupShape(cache.squads.get(c.id) ?? [], c.tactics.formation, ovrOf)));
  // Shuffle so the same clubs don't always move first.
  for (let i = clubs.length - 1; i > 0; i--) {
    const j = Math.floor(next(rng) * (i + 1));
    [clubs[i], clubs[j]] = [clubs[j], clubs[i]];
  }
  for (const club of clubs) {
    if (next(rng) >= AI_TUNING.actChance[kind]) continue;
    if (club.transferBanUntil && club.transferBanUntil > date) continue;
    const squad = cache.squads.get(club.id) ?? [];
    if (squad.length > AI_TUNING.sellAbove) {
      listSurplus(squad, date);
      continue;
    }
    if ((signedThisWindow.get(club.id) ?? 0) >= AI_TUNING.maxSignings[kind]) continue;
    const need = squadNeed(squad, club.tactics.formation, ovrOf, norms);
    if (club.reputation < AI_TUNING.abroadFirstBelowRep && next(rng) < AI_TUNING.abroadFirstChance && signFromAbroad(world, club, need, rng, date)) {
      report.abroad++;
      signedThisWindow.set(club.id, (signedThisWindow.get(club.id) ?? 0) + 1);
      continue;
    }
    const outcome = tryToSign(world, club, need, cache, rng, date);
    if (outcome === "signed") {
      report.signings++;
      signedThisWindow.set(club.id, (signedThisWindow.get(club.id) ?? 0) + 1);
    } else if (outcome === "offered") {
      report.offersToUser++;
    } else if (next(rng) < AI_TUNING.abroadChance && signFromAbroad(world, club, need, rng, date)) {
      report.abroad++;
      signedThisWindow.set(club.id, (signedThisWindow.get(club.id) ?? 0) + 1);
    }
  }

  if (isLastWindowDay(date)) {
    for (const club of Object.values(world.clubs)) {
      if (club.id === user) continue;
      const squad = Object.values(world.players).filter((p) => p.clubId === club.id && !p.retired);
      if (squad.length <= AI_TUNING.releaseAbove) continue;
      squad.sort((a, b) => keepScore(a, ageOn(a.birthDate, date)) - keepScore(b, ageOn(b.birthDate, date)));
      for (const p of squad.slice(0, squad.length - AI_TUNING.releaseAbove)) release(world, p, "release");
    }
  }
  return report;
}

function expireOffers(world: GameWorld, date: string): void {
  for (const o of world.offers ?? []) {
    if (o.status === "pending" && o.expires && o.expires < date) o.status = "expired";
  }
  if (world.offers && world.offers.length > 200) world.offers.splice(0, world.offers.length - 200);
}

/** Unhappy players ask to leave; computer clubs list them, the user hears about it. */
function transferRequests(world: GameWorld, cache: DayCache, rng: Rng): number {
  let n = 0;
  for (const p of cache.active) {
    if (p.transferStatus !== "unsettled" || p.morale > 20 || next(rng) >= AI_TUNING.requestChance) continue;
    p.transferStatus = "requested";
    n++;
    if (p.clubId === world.meta.userClubId) {
      pushNews(world, {
        date: world.meta.date,
        category: "transfers",
        headline: `${p.name} hands in a transfer request`,
        body: `Unhappy with life at the club, ${p.name} has asked to leave. Clubs will be quicker to bid, and the fee will be lower.`,
        clubIds: [world.meta.userClubId],
        playerIds: [p.id],
        importance: 3,
      });
    }
  }
  return n;
}

function listSurplus(squad: Player[], date: string): void {
  const sorted = [...squad].sort((a, b) => keepScore(a, ageOn(a.birthDate, date)) - keepScore(b, ageOn(b.birthDate, date)));
  for (const p of sorted.slice(0, 2)) if (p.transferStatus === "none") p.transferStatus = "listed";
}

function tryToSign(world: GameWorld, club: Club, need: SquadNeed, cache: DayCache, rng: Rng, date: string): "signed" | "offered" | "none" {
  const user = world.meta.userClubId;
  const endYear = seasonEndYear(world);
  const budget = club.finances.transferBudget;
  const squad = cache.squads.get(club.id) ?? [];
  const bill = squad.reduce((n, p) => n + p.contract.wage, 0);
  const wageRoom = club.finances.wageBudget * AI_TUNING.wageTolerance - bill;
  if (wageRoom <= 0) return "none";

  type Option = { p: Player; fee: number; wage: number; score: number };
  const options: Option[] = [];
  for (const p of cache.active) {
    if (p.clubId === club.id) continue;
    if (POSITION_GROUP[p.positions[0]] !== need.group) continue;
    const o = cache.ovr.get(p.id) ?? 0;
    if (o < need.target - 1 || o > need.target + 8) continue;
    const age = ageOn(p.birthDate, date);
    // Clubs don't pay fees for over-31s, but a good free agent is welcome up to 34.
    if (age > (p.clubId ? 31 : 34)) continue;
    const seller = p.clubId ? world.clubs[p.clubId] : null;
    const sellerSquad = seller ? cache.squads.get(seller.id) ?? [] : [];
    const fee = seller ? askingPrice(p, sellerSquad, endYear, seller.finances.ownerWealth) : 0;
    if (fee > budget) continue;
    const wage = wageDemand(p, club, date, seller);
    if (wage > wageRoom) continue;
    if (seller && notForSale(p, sellerSquad, seller, club, date)) continue;
    // Clubs keep enough bodies: no sales from a thin squad unless the player asked to go.
    if (seller && seller.id !== user && sellerSquad.length <= AI_TUNING.minSquadToSell && p.transferStatus !== "requested") continue;
    if (refusesToJoin(p, club, seller, date)) continue;
    if (seller?.id === user && p.transferStatus === "none" && next(rng) >= AI_TUNING.poachUserChance) continue;
    const growth = age <= 23 ? (p.potential - o) * 0.3 : 0;
    const status = p.transferStatus === "none" ? 0 : 1.5;
    const score = o + growth + status - (fee / Math.max(1, budget)) * 3 + normal(rng, 0, 1);
    options.push({ p, fee, wage, score });
  }
  if (!options.length) return "none";
  options.sort((a, b) => b.score - a.score);
  const choice = options[Math.min(options.length - 1, Math.floor(next(rng) * Math.min(3, options.length)))];
  const age = ageOn(choice.p.birthDate, date);

  if (choice.p.clubId === user) {
    const already = world.offers?.some((o) => o.playerId === choice.p.id && o.status === "pending");
    if (already) return "none";
    const fee = roundMoney(choice.fee * (0.88 + next(rng) * 0.14));
    const offer: TransferOffer = {
      id: newId(world, "o"),
      playerId: choice.p.id,
      buyerId: club.id,
      sellerId: user,
      fee,
      wage: choice.wage,
      years: contractYears(age),
      status: "pending",
      date,
      expires: addDaysIso(date, MARKET_TUNING.offerDays),
    };
    (world.offers ??= []).push(offer);
    pushNews(world, {
      date,
      category: "transfers",
      headline: `${club.shortName} bid €${(fee / 1e6).toFixed(1)}M for ${choice.p.name}`,
      body: `${club.name} have made an offer for ${choice.p.name}. Answer it in Transfers before ${offer.expires}.`,
      clubIds: [club.id, user],
      playerIds: [choice.p.id],
      importance: 3,
    });
    return "offered";
  }

  completeTransfer(world, choice.p, club, choice.fee, choice.wage, contractYears(age));
  // Keep the day's cache in step with the move.
  for (const [id, s] of cache.squads) cache.squads.set(id, s.filter((q) => q.id !== choice.p.id));
  cache.squads.set(club.id, [...(cache.squads.get(club.id) ?? []), choice.p]);
  return "signed";
}

function addDaysIso(date: string, days: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Signings from abroad
// ---------------------------------------------------------------------------

let profileCache: { key: number; profiles: Record<string, Attributes>; pools: ReturnType<typeof namePools> } | null = null;

function profilesFor(world: GameWorld) {
  const key = world.meta.seed ^ Object.keys(world.players).length;
  if (!profileCache || profileCache.key !== key) {
    const active = Object.values(world.players).filter((p) => !p.retired);
    profileCache = { key, profiles: positionProfiles(active), pools: namePools(active) };
  }
  return profileCache;
}

/** Create a player from a league outside the five and sign them. */
export function signFromAbroad(world: GameWorld, club: Club, need: SquadNeed, rng: Rng, date: string): boolean {
  const { profiles, pools } = profilesFor(world);
  const position = pick(rng, GROUP_POSITIONS[need.group]);
  const age = int(rng, 20, 28);
  // Players good enough to be bought from abroad top out around 83.
  const current = clampRating(Math.min(AI_TUNING.abroadMaxOverall, need.target + int(rng, -1, 3)));
  const potential = clampRating(Math.max(current, current + Math.round(Math.max(0, 25 - age) * 0.8 + normal(rng, 0, 1.5))));
  // Clubs outside the big five sell for less than the same player would cost inside them.
  const value = roundMoney(modelValue(current, age, potential) * (0.55 + next(rng) * 0.3));
  if (value > club.finances.transferBudget) return false;
  const nations = AI_TUNING.abroadNations.filter((n) => pools.byNation[n]);
  const nation = nations.length ? pick(rng, nations) : club.country;
  const pool = pools.byNation[nation] ?? Object.values(pools.byNation)[0];
  const taken = new Set(Object.values(world.players).map((p) => p.name));
  const profile = profiles[position] ?? profiles.CM;
  const attrs = {} as Attributes;
  for (const k of ATTRIBUTE_KEYS) attrs[k] = clampRating(Math.round(current + profile[k] + normal(rng, 0, 4)));
  const drift = current - overallAt(attrs, position);
  if (drift) for (const k of ATTRIBUTE_KEYS) attrs[k] = clampRating(attrs[k] + drift);
  const year = Number(date.slice(0, 4)) - age;
  const p: Player = {
    id: newId(world, "g"),
    name: uniqueName(pool, taken, rng),
    birthDate: `${year}-${String(int(rng, 1, 12)).padStart(2, "0")}-${String(int(rng, 1, 28)).padStart(2, "0")}`,
    nationality: nation,
    nationalityName: pool.name,
    height: Math.round(normal(rng, position === "GK" ? 189 : position === "CB" ? 186 : 180, 5)),
    positions: [position],
    clubId: null,
    shirtNumber: null,
    attrs,
    potential,
    personality: { loyalty: clampTrait(normal(rng, 10, 4)), ambition: clampTrait(normal(rng, 12, 4)), professionalism: clampTrait(normal(rng, 11, 4)) },
    contract: { wage: 0, expires: 0 },
    value,
    injury: null,
    morale: 70,
    condition: 100,
    joined: date,
    academy: false,
    captain: false,
    generated: true,
    loanFrom: null,
    transferStatus: "none",
    stats: [],
  };
  world.players[p.id] = p;
  const wage = wageDemand(p, club, date, null);
  completeTransfer(world, p, club, value, wage, contractYears(age), "abroad");
  // Abroad fees leave the five leagues: the buyer pays, nobody here receives it.
  p.shirtNumber = freeShirtNumber(Object.values(world.players).filter((q) => q.clubId === club.id && q.id !== p.id));
  return true;
}

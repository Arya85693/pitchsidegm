/**
 * Phase 9: computer-run clubs in the transfer market.
 *
 * Every day a window is open, `marketDay` runs:
 *
 * 0. When a window opens, every computer club reviews its squad (`reviewSquads`): it
 *    lists players for a reason (surplus at their position, a long injury, winding down,
 *    money trouble), puts young players who aren't playing on the loan list, and in
 *    January the best players at clubs heading for relegation may ask to leave.
 * 1. Unhappy players hand in transfer requests.
 * 2. Each computer club has a chance to act. It finds its biggest squad gap (a position
 *    group that is thin or whose weakest starter is well below the team) and looks for a
 *    player who would start, that it can afford, whose club will sell (policy.ts), and
 *    who wants to come. Big fees only go on starters or real prospects. A signing that
 *    leaves too many players in a position pushes the last of them onto the list.
 * 3. If nobody fits, it may take a player on loan, or sign one from abroad (a generated
 *    player, as if from Portugal, the Netherlands, Brazil...). This is how talent flows
 *    into the leagues, as it does in reality.
 * 4. When a club targets one of the user's players, it makes an offer (or a loan offer)
 *    that the user accepts or rejects (the offer expires after a few days).
 *
 * On the last day of a window, clubs still over the squad limit release players.
 */
import { keepScore, namePools, positionProfiles, retireAge, clampTrait, freeShirtNumber } from "../development";
import { injuryRecord } from "../injuries";
import { systemFit } from "../managers";
import { COVER_GROUPS, DEPTH_TUNING, depthIssues, formationGroups, isLastCover, type DepthIssue } from "../depth";
import { generatedName } from "../names";
import { ageOn, clampRating, overall, overallAt } from "../ratings";
import { isAthletic, mayField } from "../academy";
import { signingBlock, squadAt, wouldBeLeftOut } from "../registration";
import { createRng, hashSeed, int, next, normal, pick, weightedIndex, type Rng } from "../rng";
import { POSITION_GROUP, type Attributes, type Club, type Player, type Position, type PositionGroup } from "../types";
import { ATTRIBUTE_KEYS } from "../types";
import { modelValue, roundMoney } from "../value";
import type { GameWorld } from "../world";
import { newId } from "../world";
import { MARKET_TUNING, anyWindowOpen, completeTransfer, endLoans, ownWindow, OWN_WINDOWS, pushNews, release, seasonEndYear, startLoan, windowOpen, type TransferOffer } from "./market";
import { planTotal, weeklyWageFor } from "../finance";
import { bookValue } from "../fairplay-books";
import { LOAN_TUNING, countsTowardLoans, wouldPlay } from "./loans";
import { isFirstTeam, marketContext, sellerTerms, type MarketContext } from "./policy";
import { askingPrice, contractYears, refusesToJoin, startersByGroup, wageDemand } from "./pricing";
import { agreedFee, buyerLimit, releaseClauseOf, stance } from "./negotiation";
import { RUMOUR_TUNING, rumouredTargets } from "../rumours";
import { isExternalClub } from "../world";
import { LISTING_TUNING, playingShare, recentSigning, shareContext } from "./listing";
import { sameOwner } from "./owners";
import { seasonStartYear } from "../calendar";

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
  /** Most signings from abroad per club per season (summer and January together), unless the
   *  squad is short in a position: about 190 a year across the game, as real clubs make. */
  abroadPerSeason: 1,
  /** January: points added to an in-form player's rating when clubs judge him (policy.ts, hot). */
  inFormBonus: 3,
  /** Squad size limits for computer clubs. */
  sellAbove: 29,
  minSquadToSell: 22,
  /** Computer clubs may run their wage bill this far over the board's budget. */
  wageTolerance: 1.1,
  releaseAbove: 31,
  /** Outside the windows: emergency signings of free agents (allowed in all five countries; Spain
   *  and France also let a club replace a long-term injured player). A club signs one when fewer
   *  than `minFit` players are fit, a group has fewer fit than `minFitGroup`, or a starter is out
   *  `longOutDays` or more; at most one a month. */
  emergency: { minFit: 16, minFitGroup: { GK: 1, DEF: 4, MID: 4, ATT: 2 } as Record<PositionGroup, number>, longOutDays: 150, gapDays: 30, coverDays: 28 },
  /** Minimum players per position group, and starters wanted per group come from the formation. */
  minGroup: { GK: 2, DEF: 7, MID: 7, ATT: 4 } as Record<PositionGroup, number>,
  /** Daily chance that an unhappy player hands in a transfer request. */
  requestChance: 0.08,
  /** Chance a club that wants one of the user's (happy) players bids anyway. */
  poachUserChance: 0.6,
  /** The user decides whom to sell, so the selling rules (policy.ts) don't stop a bid for his
   *  players; a bid a computer club's rules would have turned away is a long shot and opens
   *  this far below his worth to the user (a share of the floor), where others open 0.92-1.04. */
  longShotOpen: [0.8, 0.92] as [number, number],
  /** Bids for the user's players start from his worth to the user for a key man (a first-team
   *  player the user isn't trying to sell), from the floor for anyone else, and open this far
   *  either side of it. */
  userOpen: [0.95, 1.06] as [number, number],
  /** Not every buyer plays fair: this share of bids for the user's players open low. */
  lowballChance: 0.2,
  lowballOpen: [0.72, 0.86] as [number, number],
  /** Chance a second club wanting a player the user already has a bid for joins in, and how far
   *  above the best bid it goes (if it can afford to). */
  rivalBidChance: 0.45,
  rivalRaise: [1.03, 1.1] as [number, number],
  /** Keepers are changed less readily than outfield players: their gap counts this much. */
  keeperStability: 0.5,
  /** Most a club pays for a player who won't start (unless he's a real prospect). */
  benchFeeShare: 0.1,
  benchFeeFloor: 3_000_000,
  /** Most for a backup keeper. */
  backupKeeperFee: 5_000_000,
  /** Most players per position area before the last ones are listed: keepers, defenders, midfield and attack. */
  maxKeepers: 3,
  maxDefenders: 9,
  maxFront: 13,
  /** Chance a young player outside the first team is put on the loan list when a window opens,
   *  for a league whose clubs loan out at the average rate. Each league's own rate comes from
   *  real academy graduates who went out on loan and came back (FotMob careers). */
  loanOutChance: 0.6,
  loanRates: { eng1: 0.64, eng2: 0.56, ita1: 0.47, esp1: 0.4, ger1: 0.38, fra1: 0.3 } as Record<string, number>,
  loanRateOther: 0.22,
  loanRateAverage: 0.42,
  loanOutMaxAge: 21,
  /** Chance a club looks for a loan when it can't (or won't) buy. */
  loanChance: 0.6,
  /** Listing for other reasons when a window opens. */
  longInjuryDays: 100,
  /** A player out at least this many more days doesn't count when the club looks for gaps:
   *  a long injury to a starter is a reason to sign cover. */
  coverInjuryDays: 60,
  longInjuryChance: 0.35,
  windDownAge: 33,
  windDownChance: 0.35,
  /** Money trouble: cash below this share of yearly revenue, or wages this far over budget. */
  troubleCash: -0.15,
  troubleWages: 1.25,
  /** Selling clubs (Benfica, Salzburg, Brugge): when wages and running costs come to more than this
   *  share of the season's income without sales, the club lists its most valuable players aged up
   *  to sellAge each summer, at most sellMax, until their values cover the gap. */
  sellGapShare: 0.05,
  sellAge: 26,
  sellMax: 2,
  /** January: a computer club calls back a young loanee (23 or under, no option to buy) who has
   *  played under this share of his borrower's league minutes after `minGames` games, and loans
   *  him out again (Chelsea and Spurs have done it with break clauses). Never the user's loans. */
  recall: { maxAge: 23, share: 0.15, minGames: 8, chance: 0.7 },
  /** Points a loan target from a club with the same owner gains when a club picks whom to borrow. */
  sisterLoanBonus: 4,
  /** January, club heading down: chance a good, ambitious player asks to leave. */
  doomedRequestChance: 0.4,
  /** Ages of players signed from abroad, from 20: the ages at which today's top-flight players
   *  first joined one of the game's clubs, from 20 on (FotMob careers). Median 22. */
  abroadAges: [246, 171, 157, 121, 91, 64, 38, 27, 14, 7, 5],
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

/** The kind of window a club is in: a country with its own (Norway) has its main one in pre-season. */
function windowKind(date: string, country?: string): "summer" | "winter" {
  const own = country ? ownWindow(date, country) : null;
  if (own) return own === "main" ? "summer" : "winter";
  return date.slice(5, 7) === "01" ? "winter" : "summer";
}

function windowStart(date: string, country?: string): string {
  const own = country ? OWN_WINDOWS[country] : undefined;
  const w = own && ownWindow(date, country!);
  if (own && w) return `${date.slice(0, 4)}-${own[w][0]}`;
  return windowKind(date) === "winter" ? `${date.slice(0, 4)}-01-01` : `${date.slice(0, 4)}-06-01`;
}

function isLastWindowDay(date: string, country?: string): boolean {
  const own = country ? OWN_WINDOWS[country] : undefined;
  if (own) return date.endsWith(own.main[1]) || date.endsWith(own.mid[1]);
  return date.endsWith("-08-31") || date.endsWith("-01-31");
}

/** Starters per group for a formation such as "4-2-3-1": defenders first, attackers last. */
export { startersByGroup };

export interface SquadNeed {
  group: PositionGroup;
  /** Overall the club wants the new player to have at least. */
  target: number;
  score: number;
  /** The group's weakest starter now. */
  weakest: number;
  /** The group has fewer players than the minimum (a body is needed, not a star). */
  thin: boolean;
  /** A depth need (depth.ts): only players who list one of these positions. */
  positions?: Position[];
  /** Cover or a backup for a place in the team, or an experienced head for a young squad:
   *  a bench player, bought for value (rating per euro), not the best the money allows. */
  role?: "cover" | "backup" | "veteran";
}

/** A depth problem (depth.ts) as a need for the market. */
function depthNeed(issue: DepthIssue, fallback: SquadNeed): SquadNeed {
  const group = issue.positions.length ? POSITION_GROUP[issue.positions[0]] : fallback.group;
  return {
    group, target: issue.target, score: issue.score, weakest: issue.target, thin: issue.kind === "cover",
    ...(issue.positions.length ? { positions: issue.positions } : {}),
    role: issue.kind === "experience" ? "veteran" : issue.kind,
  };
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
  let best: SquadNeed = { group: "MID", target: Math.round(shape.level), score: -Infinity, weakest: shape.level, thin: false };
  for (const g of GROUPS) {
    const expected = shape.level + (norms?.offset[g] ?? 0);
    const short = Math.max(0, AI_TUNING.minGroup[g] - shape.counts[g]);
    const lag = ((expected - shape.weakest[g]) / (norms?.spread[g] ?? 3)) * (g === "GK" ? AI_TUNING.keeperStability : 1);
    const score = short * 1.5 + lag;
    if (score <= best.score) continue;
    // A club short of keepers wants a backup, not a new number one.
    const target = g === "GK" && short > 0 && shape.counts.GK > 0
      ? Math.round(shape.weakest.GK - 6)
      : Math.round(Math.max(shape.weakest[g] + 3, expected));
    best = { group: g, target, score, weakest: shape.weakest[g], thin: short > 0 };
  }
  return best;
}

interface DayCache {
  ovr: Map<string, number>;
  squads: Map<string, Player[]>;
  active: Player[];
  /** "club|player" for true rumoured links (rumours.ts): the club favours him. */
  linked: Set<string>;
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
  return { ovr, squads, active, linked: rumouredTargets(world, world.meta.date) };
}

export interface MarketDayReport {
  signings: number;
  abroad: number;
  offersToUser: number;
  requests: number;
  loans: number;
}

export function marketDay(world: GameWorld, date: string): MarketDayReport {
  const report: MarketDayReport = { signings: 0, abroad: 0, offersToUser: 0, requests: 0, loans: 0 };
  expireOffers(world, date);
  if (!anyWindowOpen(date)) {
    report.signings += emergencySignings(world, date);
    return report;
  }
  // Only some windows open (Norway's in February and March, everyone else's in June): the clubs
  // whose window is shut can still sign in an emergency.
  const mainOpen = windowOpen(date);
  report.signings += emergencySignings(world, date, (c) => !windowOpen(date, c.country));
  const rng = createRng(hashSeed(world.meta.seed, "market", date));
  const ctx = marketContext(world, date);
  let cache = buildCache(world);
  const user = world.meta.userClubId;

  // Squads are reviewed when the main windows open (Norway's open inside them or soon after).
  const start = windowStart(date);
  if (mainOpen && world.lastSquadReview !== start) {
    world.lastSquadReview = start;
    reviewSquads(world, cache, ctx, rng, windowKind(date));
    if (windowKind(date) === "winter") recallUnused(world, ctx, rng);
    cache = buildCache(world);
  }
  report.requests = transferRequests(world, cache, rng);

  const signedThisWindow = new Map<string, number>();
  const ownStart = new Map(Object.keys(OWN_WINDOWS).map((c) => [c, windowStart(date, c)]));
  for (const t of world.transfers ?? []) {
    if (!t.toClubId || t.kind === "release") continue;
    const from = ownStart.get(world.clubs[t.toClubId]?.country ?? "") ?? start;
    if (t.date >= from) signedThisWindow.set(t.toClubId, (signedThisWindow.get(t.toClubId) ?? 0) + 1);
  }
  const count = (clubId: string) => signedThisWindow.set(clubId, (signedThisWindow.get(clubId) ?? 0) + 1);
  // Signings from abroad this season (since the summer window opened).
  const seasonStart = `${seasonEndYear(world) - 1}-07-01`;
  const imported = new Map<string, number>();
  for (const t of world.transfers ?? []) {
    if (t.date >= seasonStart && t.kind === "abroad" && !t.fromClubId && t.toClubId) imported.set(t.toClubId, (imported.get(t.toClubId) ?? 0) + 1);
  }
  const mayImport = (club: Club, need: SquadNeed) => need.thin || (imported.get(club.id) ?? 0) < AI_TUNING.abroadPerSeason;
  const importFor = (club: Club, need: SquadNeed) => {
    if (!mayImport(club, need) || !signFromAbroad(world, club, need, rng, date)) return false;
    imported.set(club.id, (imported.get(club.id) ?? 0) + 1);
    return true;
  };

  const clubs = Object.values(world.clubs).filter((c) => c.id !== user && !isExternalClub(world, c.id) && windowOpen(date, c.country));
  const ovrOf = (p: Player) => cache.ovr.get(p.id) ?? overall(p);
  const norms = groupNorms(clubs.map((c) => groupShape(cache.squads.get(c.id) ?? [], c.tactics.formation, ovrOf)));
  // Shuffle so the same clubs don't always move first.
  for (let i = clubs.length - 1; i > 0; i--) {
    const j = Math.floor(next(rng) * (i + 1));
    [clubs[i], clubs[j]] = [clubs[j], clubs[i]];
  }
  for (const club of clubs) {
    const kind = windowKind(date, club.country);
    if (next(rng) >= AI_TUNING.actChance[kind]) continue;
    if (club.transferBanUntil && club.transferBanUntil > date) continue;
    const squad = cache.squads.get(club.id) ?? [];
    if (squad.length > AI_TUNING.sellAbove) {
      listSurplus(squad, date, club);
      continue;
    }
    if ((signedThisWindow.get(club.id) ?? 0) >= AI_TUNING.maxSignings[kind]) continue;
    const fit = squad.filter((p) => !p.injury || daysUntil(date, p.injury.until) < AI_TUNING.coverInjuryDays);
    let need = squadNeed(fit, club.tactics.formation, ovrOf, norms);
    // Depth: a place with no cover, a backup far below the starter, a young squad with no old
    // heads. The bigger problem goes first.
    const issue = depthIssues(club, squad, date)[0];
    if (issue && issue.score > need.score) need = depthNeed(issue, need);
    if (club.reputation < AI_TUNING.abroadFirstBelowRep && next(rng) < AI_TUNING.abroadFirstChance && importFor(club, need)) {
      report.abroad++;
      count(club.id);
      continue;
    }
    const outcome = tryToSign(world, club, need, cache, rng, date, ctx);
    if (outcome.result === "signed") {
      report.signings++;
      count(club.id);
      afterSigning(club, outcome.player!, cache, date);
    } else if (outcome.result === "offered") {
      report.offersToUser++;
    } else {
      const loan = next(rng) < AI_TUNING.loanChance ? tryToLoan(world, club, need, cache, rng, date) : "none";
      if (loan === "loaned") {
        report.loans++;
        count(club.id);
      } else if (loan === "offered") {
        report.offersToUser++;
      } else if (next(rng) < AI_TUNING.abroadChance && importFor(club, need)) {
        report.abroad++;
        count(club.id);
      }
    }
  }

  {
    for (const club of Object.values(world.clubs)) {
      if (club.id === user || !isLastWindowDay(date, OWN_WINDOWS[club.country] ? club.country : undefined) || !windowOpen(date, club.country)) continue;
      const squad = Object.values(world.players).filter((p) => p.clubId === club.id && !p.retired && !p.loanFrom);
      if (squad.length <= AI_TUNING.releaseAbove) continue;
      squad.sort((a, b) => keepScore(a, ageOn(a.birthDate, date)) - keepScore(b, ageOn(b.birthDate, date)));
      const surplus = squad.length - AI_TUNING.releaseAbove;
      for (const p of squad.filter((q) => !isLastCover(q, squad, club, date)).slice(0, surplus)) release(world, p, "release");
    }
  }
  return report;
}

/**
 * Emergency signings outside the windows: a computer club with too few fit players (or a starter
 * out for months) signs the best free agent it can afford for the gap, as real clubs do in an
 * injury crisis. At most one a month per club.
 */
export function emergencySignings(world: GameWorld, date: string, only?: (club: Club) => boolean): number {
  const t = AI_TUNING.emergency;
  const user = world.meta.userClubId;
  const fitToday = (p: Player) => !p.injury || p.injury.until <= date;
  const bySquad = new Map<string, Player[]>();
  const free: Player[] = [];
  for (const p of Object.values(world.players)) {
    if (p.retired) continue;
    if (!p.clubId) free.push(p);
    else (bySquad.get(p.clubId) ?? bySquad.set(p.clubId, []).get(p.clubId)!).push(p);
  }
  if (!free.length) return 0;
  let signed = 0;
  for (const [clubId, squad] of bySquad) {
    const club = world.clubs[clubId];
    if (!club || clubId === user || (only && !only(club))) continue;
    if (club.transferBanUntil && club.transferBanUntil > date) continue;
    if (club.lastEmergencySigning && daysUntil(club.lastEmergencySigning, date) < t.gapDays) continue;
    const fit = squad.filter(fitToday);
    const fitIn = (g: PositionGroup) => fit.filter((p) => POSITION_GROUP[p.positions[0]] === g).length;
    let group: PositionGroup | null = GROUPS.find((g) => fitIn(g) < t.minFitGroup[g]) ?? null;
    if (!group && fit.length < t.minFit) {
      group = [...GROUPS].sort((a, b) => fitIn(a) / AI_TUNING.minGroup[a] - fitIn(b) / AI_TUNING.minGroup[b])[0];
    }
    if (!group) {
      const ranked = [...squad].sort((a, b) => overall(b) - overall(a));
      const out = ranked.slice(0, 11).find((p) => p.injury && daysUntil(date, p.injury.until) >= t.longOutDays);
      if (out) group = POSITION_GROUP[out.positions[0]];
    }
    // A place in the team with nobody fit for it for weeks (a right-back out and no other
    // right-back): a free agent who plays there.
    let positions: Position[] | null = null;
    if (!group) {
      const soon = squad.filter((p) => !p.injury || daysUntil(date, p.injury.until) < t.coverDays);
      for (const [g, places] of formationGroups(club)) {
        if (soon.filter((p) => p.positions.some((x) => COVER_GROUPS[g].includes(x))).length < places) {
          positions = COVER_GROUPS[g];
          group = POSITION_GROUP[positions[0]];
          break;
        }
      }
    }
    if (!group) continue;
    const bill = squad.reduce((n, p) => n + weeklyWageFor(p, club.id), 0);
    const wageRoom = club.finances.wageBudget * AI_TUNING.wageTolerance - bill;
    let best: { p: Player; wage: number } | null = null;
    for (const p of free) {
      if (p.clubId || (positions ? !p.positions.some((x) => positions!.includes(x)) : POSITION_GROUP[p.positions[0]] !== group)) continue;
      if (!mayField(club, p)) continue;
      if (retireAge(p, ageOn(p.birthDate, date)) > 36) continue;
      const wage = wageDemand(p, club, date, null);
      if (wage > Math.max(wageRoom, 0) + club.finances.wageBudget * 0.02) continue;
      if (refusesToJoin(p, club, null, date)) continue;
      if (best && overall(p) <= overall(best.p)) continue;
      if (signingBlock(world, club, p) || wouldBeLeftOut(world, club, p)) continue;
      best = { p, wage };
    }
    if (!best) continue;
    completeTransfer(world, best.p, club, 0, best.wage, 1);
    club.lastEmergencySigning = date;
    signed++;
  }
  return signed;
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
    p.statusReason = "Wants regular football";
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

function list(p: Player, status: "listed" | "loanListed", reason: string, keep?: { squad: Player[]; club: Club; date: string }): void {
  if (p.transferStatus === "requested" || p.loanFrom) return;
  // The last cover for a place in the team stays (depth.ts), unless the club must raise money.
  if (keep && isLastCover(p, keep.squad, keep.club, keep.date)) return;
  p.transferStatus = status;
  p.statusReason = reason;
}

function listSurplus(squad: Player[], date: string, club: Club): void {
  const sorted = squad.filter((p) => !p.loanFrom).sort((a, b) => keepScore(a, ageOn(a.birthDate, date)) - keepScore(b, ageOn(b.birthDate, date)));
  for (const p of sorted.slice(0, 2)) if (p.transferStatus === "none") list(p, "listed", "Squad too big", { squad, club, date });
}

type Area = "GK" | "DEF" | "FRONT";
const AREA: Record<PositionGroup, Area> = { GK: "GK", DEF: "DEF", MID: "FRONT", ATT: "FRONT" };
const AREA_NAME: Record<Area, string> = { GK: "keeper", DEF: "the back", FRONT: "his position" };
function areaMax(a: Area): number {
  return a === "GK" ? AI_TUNING.maxKeepers : a === "DEF" ? AI_TUNING.maxDefenders : AI_TUNING.maxFront;
}

/** Players beyond what the club needs in one area of the pitch, least wanted first. */
function surplusIn(squad: Player[], area: Area, date: string, keep?: string): Player[] {
  const inArea = squad.filter((p) => !p.loanFrom && AREA[POSITION_GROUP[p.positions[0]]] === area);
  if (inArea.length <= areaMax(area)) return [];
  inArea.sort((a, b) => keepScore(a, ageOn(a.birthDate, date)) - keepScore(b, ageOn(b.birthDate, date)));
  return inArea.filter((p) => p.id !== keep).slice(0, inArea.length - areaMax(area));
}

function isProspect(p: Player, age: number): boolean {
  return age <= AI_TUNING.loanOutMaxAge && p.potential >= overall(p) + 4;
}

/**
 * A window opens: computer clubs decide who they'd sell or loan out, and why. Listings
 * from the last window are reviewed afresh. In January, clubs heading for relegation
 * see their best ambitious players ask to leave (the user's club included).
 */
function reviewSquads(world: GameWorld, cache: DayCache, ctx: MarketContext, rng: Rng, kind: "summer" | "winter", opening = false): void {
  const t = AI_TUNING;
  const user = world.meta.userClubId;
  const date = ctx.date;
  const sc = shareContext(world, ctx.played);
  for (const club of Object.values(world.clubs)) {
    if (isExternalClub(world, club.id)) continue;
    const squad = (cache.squads.get(club.id) ?? []).filter((p) => !p.loanFrom);
    if (club.id !== user) {
      for (const p of squad) if (p.transferStatus === "listed" || p.transferStatus === "loanListed") { p.transferStatus = "none"; p.statusReason = undefined; }
      const keep = { squad, club, date };
      // Playing time (listing.ts): a regular is never surplus, whatever the ratings say.
      const shares = new Map(squad.map((p) => [p.id, playingShare(world, p, date, sc)]));
      const regular = (p: Player) => (shares.get(p.id) ?? 0) >= LISTING_TUNING.regularShare;
      // Too many players in an area: the least wanted go (young ones on loan).
      for (const area of ["GK", "DEF", "FRONT"] as Area[]) {
        for (const p of surplusIn(squad, area, date)) {
          if (regular(p)) continue;
          const age = ageOn(p.birthDate, date);
          if (isProspect(p, age)) list(p, "loanListed", "Needs first-team football", keep);
          else list(p, "listed", `Surplus at ${AREA_NAME[area]}`, keep);
        }
      }
      // Left off the league's squad list: he can't play, so he goes (young ones on loan).
      for (const id of world.registration?.[club.id]?.league?.out ?? []) {
        const p = world.players[id];
        if (!p || p.clubId !== club.id || p.loanFrom || p.transferStatus !== "none") continue;
        if (ageOn(p.birthDate, date) <= 23) list(p, "loanListed", "Left off the squad list");
        else list(p, "listed", "Left off the squad list");
      }
      // Playing time (listing.ts): players who barely play go, the young and those the club owns
      // for a while yet on loan, the rest for sale; a few of the most surplus each window.
      const lt = LISTING_TUNING;
      const starters = startersByGroup(club.tactics.formation);
      const endYear = seasonStartYear(world.meta.season) + 1;
      const toLoan: { p: Player; score: number; reason: string }[] = [];
      const toSell: { p: Player; score: number }[] = [];
      for (const p of squad) {
        if (p.transferStatus !== "none" || p.captain || recentSigning(p, date)) continue;
        const age = ageOn(p.birthDate, date);
        const firstTeam = isFirstTeam(p, squad);
        const g = POSITION_GROUP[p.positions[0]];
        const rank = squad.filter((q) => POSITION_GROUP[q.positions[0]] === g && overall(q) > overall(p)).length + 1;
        // Behind the starters and the first cover at his position.
        const behind = rank > starters[g] + 1;
        const share = shares.get(p.id) ?? null;
        // Frozen out: barely used though he'd rank higher (never the reserve keeper, who rarely plays).
        // Unknown (back from a loan, say): outside the first team is enough. Not while injured.
        const fringe = !p.injury && (share === null ? !firstTeam : share < lt.fringeShare && (behind || (g !== "GK" && share < lt.outShare)));
        const seasonsLeft = p.contract.expires - endYear;
        if (fringe) {
          const score = (share ?? lt.fringeShare) - rank * 0.01;
          const prospect = age <= lt.prospectAge && p.potential >= overall(p) + 3;
          if (age <= lt.youngAge || prospect) {
            // Barely playing at all: nearly every club sends him out.
            const chance = share !== null && share < lt.outShare ? Math.max(lt.unusedLoanChance, loanOutChance(club.leagueId)) : loanOutChance(club.leagueId);
            if (next(rng) < chance * (kind === "winter" ? lt.winterLoanFactor : 1)) toLoan.push({ p, score, reason: "Needs first-team football" });
          } else if (next(rng) < lt.listChance[kind]) {
            if (age < 30 && seasonsLeft >= lt.loanSeasonsLeft) toLoan.push({ p, score, reason: "Not in the manager's plans: loan" });
            else toSell.push({ p, score });
          }
        } else if (p.injury && daysUntil(date, p.injury.until) >= t.longInjuryDays && age >= 28 && squadRankOf(p, squad) > 3 && next(rng) < t.longInjuryChance) {
          list(p, "listed", "Long-term injury");
        } else if (age >= t.windDownAge && !firstTeam && !regular(p) && next(rng) < t.windDownChance) {
          list(p, "listed", "Winding down his career", keep);
        } else if (seasonsLeft <= 0 && age >= 22 && share !== null && share < lt.regularShare && (kind === "summer" || !firstTeam) && next(rng) < lt.expiringChance[kind]) {
          // Clubs cash in rather than lose him for nothing (in January he can agree a free move
          // abroad), though mid-season they keep the players they'd struggle to replace.
          list(p, "listed", kind === "winter" ? "Six months left on his contract" : "Into the last year of his contract", keep);
        }
      }
      const loanCap = Math.min(8, Math.max(1, Math.round((lt.maxLoan[kind] * (t.loanRates[club.leagueId] ?? t.loanRateOther)) / t.loanRateAverage)));
      for (const c of toLoan.sort((a, b) => a.score - b.score).slice(0, loanCap)) list(c.p, "loanListed", c.reason, keep);
      for (const c of toSell.sort((a, b) => a.score - b.score).slice(0, lt.maxListed[kind])) list(c.p, "listed", "Not in the manager's plans", keep);
      // Financial rules: a club heading for a breach sells in the summer, starting with the
      // players whose sale books the most profit (academy players and cheap buys).
      const toRaise = club.fairPlay?.sell ?? 0;
      if (kind === "summer" && toRaise > 0) {
        const year = Number(date.slice(0, 4));
        let raised = 0;
        const byProfit = squad
          .filter((p) => p.transferStatus === "none" && !p.captain)
          .map((p) => ({ p, profit: p.value - bookValue(p, year) }))
          .sort((a, b) => b.profit - a.profit);
        const sold: Player[] = [];
        for (const { p, profit } of byProfit) {
          if (raised >= toRaise || sold.length >= 3) break;
          list(p, "listed", "Club must sell to meet the financial rules");
          raised += profit;
          sold.push(p);
        }
        if (sold.length && leagueTier(world, club.id) === 1) {
          pushNews(world, {
            date,
            category: "transfers",
            headline: `${club.shortName} must sell to stay inside the spending rules`,
            body: `${club.name} need to raise money from sales this summer. ${sold.map((p) => p.name).join(", ")} could go.`,
            clubIds: [club.id],
            playerIds: sold.map((p) => p.id),
            importance: 1,
          });
        }
      }
      const f = club.finances;
      const bill = squad.reduce((n, p) => n + weeklyWageFor(p, club.id), 0);
      // A selling club: its income without sales doesn't cover wages and running costs, so each
      // summer its best young players are for sale, enough of them to close the gap.
      if (kind === "summer" && f.plan) {
        const revenue = planTotal(f.plan);
        const gap = bill * 52 + (f.costShare ?? 0) * revenue - revenue;
        if (gap > t.sellGapShare * revenue) {
          const young = squad
            .filter((p) => p.transferStatus === "none" && !p.captain && ageOn(p.birthDate, date) <= t.sellAge)
            .sort((a, b) => b.value - a.value);
          const sold: Player[] = [];
          let covered = 0;
          for (const p of young) {
            if (covered >= gap || sold.length >= t.sellMax) break;
            list(p, "listed", "Club sells to balance its books");
            covered += p.value;
            sold.push(p);
          }
          if (sold.length && leagueTier(world, club.id) === 1) {
            pushNews(world, {
              date,
              category: "transfers",
              headline: `${club.shortName} ready to cash in on ${sold[0].name}`,
              body: `${club.name} rely on player sales to pay their way. ${sold.map((p) => p.name).join(" and ")} ${sold.length === 1 ? "is" : "are"} available this summer at the right price.`,
              clubIds: [club.id],
              playerIds: sold.map((p) => p.id),
              importance: 1,
            });
          }
        }
      }
      // Money trouble: the most valuable players are up for sale, in any window.
      if (f.balance < t.troubleCash * f.revenueBase || bill > f.wageBudget * t.troubleWages) {
        const assets = [...squad].filter((p) => p.transferStatus !== "requested").sort((a, b) => b.value - a.value).slice(0, 2);
        for (const p of assets) list(p, "listed", "Club needs to raise money");
        if (assets.length && leagueTier(world, club.id) === 1) {
          pushNews(world, {
            date,
            category: "transfers",
            headline: `${club.shortName} forced to sell to balance the books`,
            body: `With money tight, ${club.name} will listen to offers for ${assets.map((p) => p.name).join(" and ")}.`,
            clubIds: [club.id],
            playerIds: assets.map((p) => p.id),
            importance: 2,
          });
        }
      }
    }
    // January at a club heading down: good, ambitious players want out; the club cashes in on expiring deals.
    if (kind === "winter" && !opening && ctx.doomed.has(club.id)) {
      const endYear = Number(date.slice(0, 4));
      const leaving: Player[] = [];
      for (const p of squad) {
        const age = ageOn(p.birthDate, date);
        const { ambition, loyalty } = p.personality;
        if (p.transferStatus === "requested") continue;
        if (squadRankOf(p, squad) <= 8 && ambition >= 12 && loyalty <= 14 && age <= 30 && !p.academy && !p.captain && next(rng) < t.doomedRequestChance) {
          p.transferStatus = "requested";
          p.statusReason = "Wants to avoid relegation";
          leaving.push(p);
        } else if (club.id !== user && p.contract.expires <= endYear && isFirstTeam(p, squad) && next(rng) < 0.5) {
          list(p, "listed", "Contract running out");
        }
      }
      if (leaving.length && club.id === user) {
        pushNews(world, {
          date,
          category: "transfers",
          headline: leaving.length === 1 ? `${leaving[0].name} asks to leave as relegation looms` : `${leaving.length} players ask to leave as relegation looms`,
          body: `With the club deep in trouble, ${leaving.map((p) => p.name).join(", ")} ${leaving.length === 1 ? "has" : "have"} asked to go this month to stay in the top flight.`,
          clubIds: [club.id],
          playerIds: leaving.map((p) => p.id),
          importance: 3,
        });
      }
    }
  }
}

/** January: young loanees who aren't playing are called back, to be loaned somewhere they will. */
export function recallUnused(world: GameWorld, ctx: MarketContext, rng: Rng): void {
  const t = AI_TUNING.recall;
  const user = world.meta.userClubId;
  const sc = shareContext(world, ctx.played);
  const back = new Set<string>();
  for (const p of Object.values(world.players)) {
    if (!p.loanFrom || !p.loan || p.loan.buy || !p.clubId || p.injury || p.retired) continue;
    if (p.clubId === user || p.loanFrom === user || !world.clubs[p.loanFrom] || isExternalClub(world, p.loanFrom)) continue;
    if (ageOn(p.birthDate, ctx.date) > t.maxAge || (ctx.played.get(p.clubId) ?? 0) < t.minGames) continue;
    const share = playingShare(world, p, ctx.date, sc);
    if (share === null || share >= t.share || next(rng) >= t.chance) continue;
    back.add(p.id);
  }
  if (!back.size) return;
  const borrowers = new Map([...back].map((id) => [id, world.players[id].clubId!]));
  endLoans(world, (p) => back.has(p.id), "Loans cut short");
  for (const id of back) {
    const p = world.players[id];
    if (!p.clubId) continue;
    p.transferStatus = "loanListed";
    p.statusReason = "Recalled from loan: he wasn't playing";
    const parent = world.clubs[p.clubId];
    const from = world.clubs[borrowers.get(id)!];
    if (leagueTier(world, parent.id) === 1) {
      pushNews(world, {
        date: ctx.date,
        category: "transfers",
        headline: `${parent.shortName} recall ${p.name} from ${from.shortName}`,
        body: `${p.name} had barely played at ${from.name}. ${parent.name} bring him back and look for a loan where he will.`,
        clubIds: [parent.id, from.id],
        playerIds: [p.id],
        importance: 1,
      });
    }
  }
}

/**
 * A new save: the computer clubs make their lists at once, so the market has players listed for
 * sale and for loan from the first day (in a Live save, from their real minutes this season).
 * Mid-season it is the January review, without its relegation requests; in a window it counts as
 * that window's review.
 */
export function openingSquadReview(world: GameWorld): void {
  const date = world.meta.date;
  const month = Number(date.slice(5, 7));
  const kind = month >= 6 && month <= 8 ? "summer" : "winter";
  const rng = createRng(hashSeed(world.meta.seed, "opening-review", date));
  reviewSquads(world, buildCache(world), marketContext(world, date), rng, kind, true);
  if (windowOpen(date)) world.lastSquadReview = windowStart(date);
}

/** How readily a league's clubs loan out young players outside the first team. */
export function loanOutChance(leagueId: string): number {
  const t = AI_TUNING;
  return Math.min(0.95, (t.loanOutChance * (t.loanRates[leagueId] ?? t.loanRateOther)) / t.loanRateAverage);
}

function daysUntil(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

function squadRankOf(p: Player, squad: Player[]): number {
  const o = overall(p);
  return squad.filter((q) => q.id !== p.id && overall(q) > o).length + 1;
}

function leagueTier(world: GameWorld, clubId: string): number {
  return world.leagues.find((l) => l.id === world.clubs[clubId]?.leagueId)?.tier ?? 1;
}

/** A signing can push someone down the pecking order: if the area is now overfull, the last one is listed. */
function afterSigning(club: Club, signed: Player, cache: DayCache, date: string): void {
  const squad = cache.squads.get(club.id) ?? [];
  const area = AREA[POSITION_GROUP[signed.positions[0]]];
  for (const p of surplusIn(squad, area, date, signed.id)) {
    if (p.transferStatus !== "none") continue;
    const age = ageOn(p.birthDate, date);
    const keep = { squad, club, date };
    if (isProspect(p, age)) list(p, "loanListed", `Pushed down the pecking order by ${signed.name}`, keep);
    else list(p, "listed", `Pushed down the pecking order by ${signed.name}`, keep);
  }
}

function tryToSign(
  world: GameWorld, club: Club, need: SquadNeed, cache: DayCache, rng: Rng, date: string, ctx: MarketContext,
): { result: "signed" | "offered" | "none"; player?: Player } {
  const user = world.meta.userClubId;
  const endYear = seasonEndYear(world);
  const budget = club.finances.transferBudget;
  const squad = cache.squads.get(club.id) ?? [];
  const bill = squad.reduce((n, p) => n + weeklyWageFor(p, club.id), 0);
  const wageRoom = club.finances.wageBudget * AI_TUNING.wageTolerance - bill;
  if (wageRoom <= 0) return { result: "none" };
  const starters = startersByGroup(club.tactics.formation)[need.group];
  const groupOvrs = squad.filter((p) => POSITION_GROUP[p.positions[0]] === need.group).map((p) => cache.ovr.get(p.id) ?? overall(p));

  type Option = { p: Player; fee: number; wage: number; score: number; valuation: number; longShot: boolean; key: boolean };
  const options: Option[] = [];
  for (const p of cache.active) {
    if (p.clubId === club.id || p.loanFrom) continue;
    if (need.positions ? !p.positions.some((x) => need.positions!.includes(x)) : POSITION_GROUP[p.positions[0]] !== need.group) continue;
    if (!mayField(club, p)) continue;
    // A player in outstanding form this season is judged a little better than his rating:
    // clubs chase the season's breakout players.
    const o = (cache.ovr.get(p.id) ?? 0) + (ctx.hot?.has(p.id) ? AI_TUNING.inFormBonus : 0);
    if (need.role ? o < need.target - 2 || o > need.target + 5 : o < need.target - 1 || o > need.target + 8) continue;
    const age = ageOn(p.birthDate, date);
    // Clubs don't pay fees for over-31s, but a good free agent is welcome up to 36 (by the
    // retirement age: keepers three years younger, slow agers younger too). An old head for
    // the bench can cost a small fee up to 34.
    if ((p.clubId ? age : retireAge(p, age)) > (p.clubId ? (need.role === "veteran" ? 34 : 31) : 36)) continue;
    if (need.role === "veteran" && age < DEPTH_TUNING.veteranAge) continue;
    const seller = p.clubId ? world.clubs[p.clubId] : null;
    const sellerSquad = seller ? cache.squads.get(seller.id) ?? [] : [];
    // A computer club won't sell the last cover for a place in its team unless he asked to go.
    if (seller && seller.id !== user && p.transferStatus !== "requested" && isLastCover(p, sellerSquad, seller, date)) continue;
    const asking = seller ? askingPrice(p, sellerSquad, endYear, seller.finances.ownerWealth) : 0;
    if (asking > budget) continue;
    // Would he start here? Big money only goes on starters, or on real prospects.
    const rank = groupOvrs.filter((x) => x > o).length + 1;
    if (rank > starters) {
      const prospect = age <= 21 && p.potential >= need.target + 2;
      const cheap = asking <= Math.max(AI_TUNING.benchFeeFloor, budget * AI_TUNING.benchFeeShare);
      if (need.group === "GK" && !need.role ? !(need.thin && asking <= AI_TUNING.backupKeeperFee) : !(prospect || cheap)) continue;
    }
    const wage = wageDemand(p, club, date, seller);
    if (wage > wageRoom) continue;
    const terms = seller ? sellerTerms(world, p, sellerSquad, seller, club, ctx) : null;
    // The user decides whether to sell: for his players the rules only make it a long shot.
    if (terms?.block && seller?.id !== user) continue;
    const longShot = !!terms?.block;
    // A buyer that isn't big enough pays the seller's premium. The clubs then settle on a fee
    // between the seller's floor and its ask (negotiation.ts), so fees spread around value.
    const pos = seller ? stance(world, p, club, seller, asking * (terms?.premium ?? 1), isFirstTeam(p, sellerSquad), date) : null;
    const key = !!pos && pos.firstTeam && !pos.keen;
    const fee = pos ? (seller!.id === user ? (key ? pos.valuation : pos.floor) : agreedFee(pos, rng)) : 0;
    if (fee > budget) continue;
    // Clubs keep enough bodies: no sales from a thin squad unless the player asked to go.
    if (seller && seller.id !== user && sellerSquad.length <= AI_TUNING.minSquadToSell && p.transferStatus !== "requested") continue;
    if (refusesToJoin(p, club, seller, date)) continue;
    if (seller?.id === user && p.transferStatus === "none" && next(rng) >= AI_TUNING.poachUserChance) continue;
    const growth = age <= 23 ? (p.potential - o) * 0.3 : 0;
    const status = (p.transferStatus === "none" ? 0 : 1.5) + (cache.linked.has(`${club.id}|${p.id}`) ? RUMOUR_TUNING.linkedBonus : 0);
    // The manager wants players who suit his system (managers.ts): a perfect fit counts like 1.2
    // points, what it adds to an 80 player in matches.
    // …and knock a little off a player who is often injured (his record, as a medical shows it).
    const fit = (world.managers ? systemFit(world, p, club.id, false) * 1.2 : 0) - injuryRecord(p, date).penalty;
    // A bench player is bought for value: rating for the money and the wage, the way the best-run
    // clubs fill a squad. An old head is worth a little more the more he has seen.
    const score = need.role
      ? o + fit - (fee / Math.max(1, budget)) * 8 - (wage / Math.max(1, wageRoom)) * 4 + (need.role === "veteran" ? Math.min(4, age - 28) * 0.5 : 0) + normal(rng, 0, 0.7)
      : o + growth + status + fit - (fee / Math.max(1, budget)) * 3 + normal(rng, 0, 1);
    options.push({ p, fee, wage, score, valuation: pos?.valuation ?? 0, longShot, key });
  }
  const choice = pickAllowed(world, club, options, rng, cache.squads.get(club.id) ?? []);
  if (!choice) return { result: "none" };
  const age = ageOn(choice.p.birthDate, date);

  if (choice.p.clubId === user) {
    const rivals = (world.offers ?? []).filter((o) => o.playerId === choice.p.id && o.status === "pending");
    if (rivals.some((o) => o.buyerId === club.id)) return { result: "none" };
    // Another club already bid: this one joins in (a bidding war) or stays out.
    if (rivals.length && next(rng) >= AI_TUNING.rivalBidChance) return { result: "none" };
    // A release clause the user set low enough is simply paid: he can't refuse it.
    const clause = releaseClauseOf(world, choice.p);
    if (clause && clause <= budget && clause <= choice.valuation * 1.1) {
      pushNews(world, {
        date, category: "transfers",
        headline: `${club.shortName} pay ${choice.p.name}'s release clause`,
        body: `${club.name} have paid the €${(clause / 1e6).toFixed(1)}M release clause in ${choice.p.name}'s contract. You can't stop the move.`,
        clubIds: [club.id, user], playerIds: [choice.p.id], importance: 3,
      });
      completeTransfer(world, choice.p, club, clause, choice.wage, contractYears(age));
      return { result: "signed", player: choice.p };
    }
    // Buyers open near the seller's floor and will go higher if the user counters; a long
    // shot (a smaller club, mid-season, a star) opens lower.
    const lowball = !choice.longShot && !rivals.length && next(rng) < AI_TUNING.lowballChance;
    const [lo, hi] = choice.longShot ? AI_TUNING.longShotOpen : lowball ? AI_TUNING.lowballOpen : AI_TUNING.userOpen;
    const seed = hashSeed(world.meta.seed, choice.p.id, club.id, date);
    const maxFee = buyerLimit(choice.fee, choice.valuation, club, seed, choice.key && !choice.longShot);
    let fee = roundMoney(choice.fee * (lo + next(rng) * (hi - lo)));
    if (rivals.length) {
      // Outbid the best offer on the table, or don't bid at all.
      const [rlo, rhi] = AI_TUNING.rivalRaise;
      const best = Math.max(...rivals.map((o) => o.fee));
      fee = Math.max(fee, roundMoney(best * (rlo + next(rng) * (rhi - rlo))));
      if (fee > maxFee) return { result: "none" };
    }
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
      maxFee: Math.max(fee, maxFee),
      history: [{ date, by: "them", fee, text: rivals.length ? "Top the best bid so far" : lowball ? "A low opening bid" : "Opening bid" }],
    };
    (world.offers ??= []).push(offer);
    pushNews(world, {
      date,
      category: "transfers",
      headline: rivals.length
        ? `${club.shortName} top the bids for ${choice.p.name} with €${(fee / 1e6).toFixed(1)}M`
        : `${club.shortName} bid €${(fee / 1e6).toFixed(1)}M for ${choice.p.name}`,
      body: rivals.length
        ? `${club.name} have joined the race for ${choice.p.name}, beating the best offer so far. Answer it in Transfers before ${offer.expires}.`
        : `${club.name} have made an offer for ${choice.p.name}. Answer it in Transfers before ${offer.expires}.`,
      clubIds: [club.id, user],
      playerIds: [choice.p.id],
      importance: 3,
    });
    return { result: "offered" };
  }

  completeTransfer(world, choice.p, club, choice.fee, choice.wage, contractYears(age));
  // Keep the day's cache in step with the move.
  for (const [id, s] of cache.squads) cache.squads.set(id, s.filter((q) => q.id !== choice.p.id));
  cache.squads.set(club.id, [...(cache.squads.get(club.id) ?? []), choice.p]);
  return { result: "signed", player: choice.p };
}

/**
 * Take a player on loan: someone another club has put on its loan list, who would play
 * here. Loans go to clubs no bigger than the owner (or only a little bigger). A loan
 * target at the user's club becomes a loan offer for the user to answer.
 */
function tryToLoan(world: GameWorld, club: Club, need: SquadNeed, cache: DayCache, rng: Rng, date: string): "loaned" | "offered" | "none" {
  const user = world.meta.userClubId;
  const squad = cache.squads.get(club.id) ?? [];
  // Over the limit for players over 21, a club can still borrow younger ones (FIFA's rule), up to
  // the most real squads carry.
  if (squad.filter((p) => p.loanFrom).length >= LOAN_TUNING.maxLoansInAll) return "none";
  const full = squad.filter((p) => countsTowardLoans(p, date)).length >= LOAN_TUNING.maxLoansIn;
  const bill = squad.reduce((n, p) => n + weeklyWageFor(p, club.id), 0);
  const wageRoom = club.finances.wageBudget * AI_TUNING.wageTolerance - bill;
  if (wageRoom <= 0) return "none";

  type Option = { p: Player; share: number; score: number };
  const options: Option[] = [];
  for (const p of cache.active) {
    if (p.transferStatus !== "loanListed" || !p.clubId || p.clubId === club.id || p.loanFrom) continue;
    if (need.positions ? !p.positions.some((x) => need.positions!.includes(x)) : POSITION_GROUP[p.positions[0]] !== need.group) continue;
    if (!mayField(club, p)) continue;
    if (full && ageOn(p.birthDate, date) > LOAN_TUNING.loanCapExemptAge) continue;
    const owner = world.clubs[p.clubId];
    // A club with the same owner lends whatever the sizes (owners.ts), and is first choice.
    const sister = sameOwner(owner.id, club.id);
    if (owner.reputation < club.reputation - 3 && !sister) continue;
    const o = cache.ovr.get(p.id) ?? 0;
    if (o < need.weakest || o > need.target + 8) continue;
    if (!wouldPlay(world, p, club, squad)) continue;
    // Pay as much of the wage as the budget allows, at least half, in quarters.
    const share = Math.floor(Math.min(1, wageRoom / Math.max(1, p.contract.wage)) * 4) / 4;
    if (share < LOAN_TUNING.minShareListed) continue;
    const age = ageOn(p.birthDate, date);
    if (p.clubId === user && world.offers?.some((x) => x.playerId === p.id && x.status === "pending")) continue;
    const score = o + (age <= 21 ? (p.potential - o) * 0.2 : 0) + (sister ? AI_TUNING.sisterLoanBonus : 0) + normal(rng, 0, 1);
    options.push({ p, share, score });
  }
  const choice = pickAllowed(world, club, options, rng, cache.squads.get(club.id) ?? []);
  if (!choice) return "none";

  if (choice.p.clubId === user) {
    const offer: TransferOffer = {
      id: newId(world, "o"),
      playerId: choice.p.id,
      buyerId: club.id,
      sellerId: user,
      fee: 0,
      wage: Math.round(choice.p.contract.wage * choice.share),
      years: 0,
      status: "pending",
      date,
      expires: addDaysIso(date, MARKET_TUNING.offerDays),
      loan: { wageShare: choice.share },
    };
    (world.offers ??= []).push(offer);
    pushNews(world, {
      date,
      category: "transfers",
      headline: `${club.shortName} want ${choice.p.name} on loan`,
      body: `${club.name} offer to take ${choice.p.name} until the end of the season, paying ${Math.round(choice.share * 100)}% of his wages. Answer it in Transfers before ${offer.expires}.`,
      clubIds: [club.id, user],
      playerIds: [choice.p.id],
      importance: 2,
    });
    return "offered";
  }

  startLoan(world, choice.p, club, choice.share);
  for (const [id, s] of cache.squads) cache.squads.set(id, s.filter((q) => q.id !== choice.p.id));
  cache.squads.set(club.id, [...(cache.squads.get(club.id) ?? []), choice.p]);
  return "loaned";
}

function addDaysIso(date: string, days: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Signings from abroad
// ---------------------------------------------------------------------------

let profileCache: { world: GameWorld; season: string; profiles: Record<string, Attributes>; pools: ReturnType<typeof namePools> } | null = null;

function profilesFor(world: GameWorld) {
  // Once a season per save: a few new players don't change what a position looks like.
  if (!profileCache || profileCache.world !== world || profileCache.season !== world.meta.season) {
    const active = Object.values(world.players).filter((p) => !p.retired);
    profileCache = { world, season: world.meta.season, profiles: positionProfiles(active), pools: namePools(active) };
  }
  return profileCache;
}

/**
 * One of the three best options the league's rules allow (quotas, FIFA's rules on minors, Athletic's
 * policy, a place on the squad list). The rules are checked best first and only until three pass.
 */
function pickAllowed<T extends { p: Player; score: number }>(world: GameWorld, club: Club, options: T[], rng: Rng, known?: Player[]): T | null {
  options.sort((a, b) => b.score - a.score);
  const allowed: T[] = [];
  // The squad doesn't change while candidates are checked: find it once, not once per candidate
  // (the day's cache already has it).
  let squad: Player[] | undefined = known;
  for (const o of options) {
    squad ??= squadAt(world, club.id);
    if (!signingBlock(world, club, o.p, squad) && !wouldBeLeftOut(world, club, o.p, squad)) allowed.push(o);
    if (allowed.length >= 3) break;
  }
  return allowed.length ? allowed[Math.floor(next(rng) * allowed.length)] : null;
}

/**
 * A made-up player at a given level: attributes shaped like real players in his position, a name
 * from his country's pool. Not added to the world.
 */
export function generatePlayer(
  world: GameWorld,
  o: { position: Position; age: number; current: number; potential: number; value: number; nation: string; date: string; rng: Rng },
): Player {
  const { profiles, pools } = profilesFor(world);
  const { position, age, current, potential, value, date, rng } = o;
  const nation = pools.byNation[o.nation] ? o.nation : Object.keys(pools.byNation)[0];
  const pool = pools.byNation[nation] ?? Object.values(pools.byNation)[0];
  const taken = takenNames(world);
  const profile = profiles[position] ?? profiles.CM;
  const attrs = {} as Attributes;
  for (const k of ATTRIBUTE_KEYS) attrs[k] = clampRating(Math.round(current + profile[k] + normal(rng, 0, 4)));
  const drift = current - overallAt(attrs, position);
  if (drift) for (const k of ATTRIBUTE_KEYS) attrs[k] = clampRating(attrs[k] + drift);
  const year = Number(date.slice(0, 4)) - age;
  const name = generatedName(nation, pool, taken, rng);
  taken.add(name);
  return {
    id: newId(world, "g"),
    name,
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
}

/** Names already used, kept for the save while its player count stays the same. */
let takenCache: { world: GameWorld; date: string; names: Set<string> } | null = null;
function takenNames(world: GameWorld): Set<string> {
  // Names made here go into the set as they are made; it is rebuilt once a day for players who
  // came some other way (a youth intake).
  if (!takenCache || takenCache.world !== world || takenCache.date !== world.meta.date) {
    takenCache = { world, date: world.meta.date, names: new Set(Object.values(world.players).map((p) => p.name)) };
  }
  return takenCache.names;
}

/** Create a player from a league outside the five and sign them. */
export function signFromAbroad(world: GameWorld, club: Club, need: SquadNeed, rng: Rng, date: string): boolean {
  // Athletic Club's Basque-only policy: no signings from abroad.
  if (isAthletic(club)) return false;
  const { pools } = profilesFor(world);
  const position = need.positions ? need.positions[0] : pick(rng, GROUP_POSITIONS[need.group]);
  const age = 20 + weightedIndex(rng, AI_TUNING.abroadAges);
  // Players good enough to be bought from abroad top out around 83. A club only brings one
  // in at about its own level, if he would start (or, when it is short of players, as cover).
  const current = clampRating(Math.min(AI_TUNING.abroadMaxOverall, need.target + int(rng, -2, 2)));
  if (!need.thin && current < need.weakest + 1) return false;
  const potential = clampRating(Math.max(current, current + Math.round(Math.max(0, 25 - age) * 0.8 + normal(rng, 0, 1.5))));
  // Clubs outside the big five sell for less than the same player would cost inside them.
  const value = roundMoney(modelValue(current, age, potential, club.leagueId) * (0.55 + next(rng) * 0.3));
  if (value > club.finances.transferBudget) return false;
  const nations = AI_TUNING.abroadNations.filter((n) => pools.byNation[n]);
  const nation = nations.length ? pick(rng, nations) : club.country;
  const p = generatePlayer(world, { position, age, current, potential, value, nation, date, rng });
  if (signingBlock(world, club, p) || wouldBeLeftOut(world, club, p)) return false;
  world.players[p.id] = p;
  const wage = wageDemand(p, club, date, null);
  completeTransfer(world, p, club, value, wage, contractYears(age), "abroad");
  // Abroad fees leave the five leagues: the buyer pays, nobody here receives it.
  p.shirtNumber = freeShirtNumber(Object.values(world.players).filter((q) => q.clubId === club.id && q.id !== p.id));
  return true;
}

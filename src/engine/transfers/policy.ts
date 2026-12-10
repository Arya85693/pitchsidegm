/**
 * Who a club will sell, and to whom.
 *
 * Real clubs don't sell a player just because someone can afford him. This file holds the
 * selling club's side of every deal:
 *
 * - Ordinary players (rated under 80 and worth under €20M) who aren't first-team regulars
 *   can go anywhere, any time, to anyone, rivals included.
 * - A good squad player (not a regular, but good or valuable) needs a reason to go: the
 *   club listed him, he's unhappy about his minutes, or he asked to leave.
 * - A player the club listed, or who asked to leave, is available.
 * - Otherwise a first-team player (a top-11 player, a starter, or anyone who has played
 *   half the league minutes this season) is only sold:
 *     · to a bigger club, and for a club's three best players a clearly bigger one,
 *     · and a club in the European places needs an even bigger buyer for its best players,
 *       who must be ambitious enough to want the step up.
 * - January follows real windows from 2003 to 2026 (docs/January Transfers and Surprise
 *   Seasons Report.md): about one sale in eight happens then. Clubs outside the top four
 *   sell regulars to clearly bigger clubs. A top-four club rarely lets a squad regular go,
 *   and only loses a star to one of the very biggest clubs (Coutinho, Kvaratskhelia, Marmoush).
 *   Outside the top four, a regular with six months left on his deal may be sold rather
 *   than lost for nothing (Eriksen, Alexis Sánchez).
 * - Rivals (rivals.ts) almost never sell each other first-team players. How rarely
 *   depends on the rivalry: once in a generation for the fiercest, now and then for others.
 * - Anyone good signed in the last year stays put (six months for ordinary players),
 *   unless he asked to leave.
 *
 * `MarketContext` is worked out once per market day, so the rules can ask "is this club
 * in the European places?" cheaply for thousands of candidates.
 */
import { overall } from "../ratings";
import { createRng, hashSeed, next } from "../rng";
import { buildTable } from "../table";
import type { Club, Player } from "../types";
import type { GameWorld } from "../world";
import { rivalryTier } from "./rivals";
import { isStarter, squadRank } from "./pricing";

export const POLICY_TUNING = {
  /** Within this many of the squad's best players, or a regular starter, a player is "first team". */
  firstTeamRank: 11,
  /** A player this good, or worth this much, is never just "fringe": a club wants a reason to sell him. */
  notableOverall: 80,
  notableValue: 20_000_000,
  /** Ambition (1 to 20) a European club's star needs before he'll push for a bigger club. */
  starAmbition: 10,
  /** Reputation lead a buyer needs over the seller: best three players / other starters. */
  bestGap: 4,
  starterGap: 1,
  /** The same, when the seller is in (or just finished in) the European places. */
  europeanBestGap: 7,
  europeanStarterGap: 3,
  /** An academy graduate who starts needs a much bigger buyer. */
  academyGap: 10,
  /** Days a new signing stays before he can be sold again: first team / fringe. */
  settleDays: 365,
  settleDaysFringe: 182,
  /** Chance per player per season that a rival sale can happen, by rivalry tier (1 = fiercest). */
  rivalChance: { 1: 0.03, 2: 0.12, 3: 0.35 } as Record<number, number>,
  /** Matches into a season before the current table counts more than last season's. */
  tableMatches: 8,
  /** Share of the possible league minutes that makes a player a regular. */
  regularShare: 0.5,
  /** January: a top-four club's star only goes to a club this big (the elite), and only
   * in this share of seasons. Real data: 3 such sales in 14 seasons across five leagues. */
  eliteRep: 87,
  januaryStarChance: 0.1,
  /** January: share of first-team players a club will even discuss mid-season (one roll per
   * player per season). Tuned so regulars sold per club match 2012-2026: top four 3.6 per
   * 100 clubs, everyone else 11 to 16. */
  winterOpenChance: 0.3,
  winterTop4Chance: 0.3,
  /** The same for a club in the relegation places: real ones sell about three times as many
   * regulars in January (43 per 100 clubs in 2023-2026, against 16 to 20 elsewhere). */
  winterZoneChance: 0.7,
  /** January: reputation lead a buyer needs for a starter (other clubs / European clubs). */
  winterStarterGap: 3,
  winterEuropeanStarterGap: 5,
  /** January: chance a regular in the last six months of his deal won't renew and is sold. */
  expiringSaleChance: 0.35,
  /** A top-flight club this many points from safety by January is heading down. */
  doomedGap: 6,
  doomedMinPlayed: 17,
};

export interface MarketContext {
  date: string;
  window: "summer" | "winter" | "closed";
  /** Clubs in (or just finished in) a European place. */
  european: Set<string>;
  /** Top-flight clubs deep in relegation trouble (only filled in January). */
  doomed: Set<string>;
  /** Top-flight clubs in the top four of the current table (last season's early on). */
  top4: Set<string>;
  /** Top-flight clubs in the relegation places once the table means something. */
  zone: Set<string>;
  /** League matches each club has played this season. */
  played: Map<string, number>;
}

export function windowOf(date: string): MarketContext["window"] {
  const m = Number(date.slice(5, 7));
  return m === 1 ? "winter" : m >= 6 && m <= 8 ? "summer" : "closed";
}

/** Work out which clubs are in the European places and which are heading down. */
export function marketContext(world: GameWorld, date = world.meta.date): MarketContext {
  const european = new Set<string>();
  const doomed = new Set<string>();
  const top4 = new Set<string>();
  const zone = new Set<string>();
  const played = new Map<string, number>();
  const last = world.history[world.history.length - 1];
  for (const league of world.leagues) {
    const fixtures = world.fixtures.filter((f) => f.competitionId === league.id);
    const adjustments: Record<string, number> = {};
    for (const id of league.clubIds) adjustments[id] = world.clubs[id]?.pointsAdjustment ?? 0;
    const table = buildTable(league.clubIds, fixtures, { adjustments });
    for (const r of table) played.set(r.clubId, r.played);
    const minPlayed = table.length ? Math.min(...table.map((r) => r.played)) : 0;
    const places = [...league.europe.ucl, ...league.europe.uel, ...league.europe.uecl];
    if (places.length) {
      // Early in a season, last season's finish says who is a European club; later, the table does.
      let order: string[];
      if (minPlayed >= POLICY_TUNING.tableMatches || !last?.tables[league.id]) order = table.map((r) => r.clubId);
      else order = last.tables[league.id].map((r) => r.clubId).filter((id) => league.clubIds.includes(id));
      if (!order.length) order = [...league.clubIds].sort((a, b) => world.clubs[b].reputation - world.clubs[a].reputation);
      for (const pos of places) if (order[pos - 1]) european.add(order[pos - 1]);
    }
    if (league.tier === 1) {
      const order = minPlayed >= POLICY_TUNING.tableMatches || !last?.tables[league.id]
        ? table.map((r) => r.clubId)
        : last.tables[league.id].map((r) => r.clubId).filter((id) => league.clubIds.includes(id));
      for (const id of order.slice(0, 4)) top4.add(id);
    }
    if (league.tier === 1 && minPlayed >= POLICY_TUNING.tableMatches) for (const pos of league.relegation) if (table[pos - 1]) zone.add(table[pos - 1].clubId);
    if (league.tier === 1 && league.relegation.length && minPlayed >= POLICY_TUNING.doomedMinPlayed) {
      const safety = table[Math.min(...league.relegation) - 2];
      for (const pos of league.relegation) {
        const row = table[pos - 1];
        if (row && safety && safety.points - row.points >= POLICY_TUNING.doomedGap) doomed.add(row.clubId);
      }
    }
  }
  return { date, window: windowOf(date), european, doomed, top4, zone, played };
}

/** Is the player one of the club's first-team regulars? */
export function isFirstTeam(p: Player, squad: Player[]): boolean {
  return squadRank(p, squad) <= POLICY_TUNING.firstTeamRank || isStarter(p, squad);
}

/** Has he played at least half his club's league minutes this season? */
export function isRegular(world: GameWorld, p: Player, ctx: MarketContext): boolean {
  if (!p.clubId) return false;
  const games = ctx.played.get(p.clubId) ?? 0;
  if (games < 5) return false;
  const league = world.clubs[p.clubId].leagueId;
  const st = p.stats.find((x) => x.season === world.meta.season && x.clubId === p.clubId && x.competitionId === league);
  return (st?.minutes ?? 0) >= POLICY_TUNING.regularShare * 90 * games;
}

/** A fixed roll per player per season, so a decision doesn't flicker day to day. */
function seasonRoll(world: GameWorld, p: Player, what: string): number {
  return next(createRng(hashSeed(world.meta.seed, what, p.id, world.meta.season)));
}

/** Good or valuable: a club doesn't let him go without a reason, even if he's not a regular. */
export function isNotable(p: Player): boolean {
  return overall(p) >= POLICY_TUNING.notableOverall || p.value >= POLICY_TUNING.notableValue;
}

/** Whether a rival sale is allowed for this player this season: a fixed roll, so it doesn't flicker. */
export function rivalSaleOpen(world: GameWorld, p: Player, tier: number): boolean {
  return seasonRoll(world, p, "rival") < (POLICY_TUNING.rivalChance[tier] ?? 1);
}

/**
 * Whether the selling club will deal. Returns the reason it won't, or null.
 * `squad` is the seller's current squad.
 */
export function sellerBlock(world: GameWorld, p: Player, squad: Player[], seller: Club, buyer: Club, ctx: MarketContext): string | null {
  const t = POLICY_TUNING;
  if (p.loanFrom) return `${p.name} is on loan at ${seller.shortName}.`;
  const firstTeam = isFirstTeam(p, squad) || isRegular(world, p, ctx);
  const notable = firstTeam || isNotable(p);
  const days = (Date.parse(ctx.date) - Date.parse(p.joined)) / 86_400_000;
  if (p.transferStatus !== "requested" && days < (notable ? t.settleDays : t.settleDaysFringe)) {
    return `${p.name} only joined ${seller.shortName} recently.`;
  }
  // Ordinary players outside the first team can go anywhere: the club is happy to move them on.
  if (!notable) return null;

  const tier = rivalryTier(seller.id, buyer.id);
  if (tier && !rivalSaleOpen(world, p, tier)) return `${seller.shortName} won't sell ${p.name} to their rivals ${buyer.shortName}.`;
  const status = p.transferStatus;
  if (status === "requested" || status === "listed") return null;
  // A good squad player goes if the club wants to move him on or he's unhappy about his minutes.
  if (!firstTeam) {
    if (status === "loanListed" || status === "unsettled") return null;
    return `${seller.shortName} are happy to keep ${p.name} as a squad player.`;
  }

  const gap = buyer.reputation - seller.reputation;
  const best = squadRank(p, squad) <= 3;
  const european = ctx.european.has(seller.id);
  const winter = ctx.window === "winter";
  if (winter) {
    // Six months left and no new deal: sell now rather than lose him for nothing.
    const expiring = p.contract.expires <= Number(ctx.date.slice(0, 4));
    // (A side chasing the title keeps him for the run-in.)
    if (expiring && !ctx.top4.has(seller.id) && gap >= 0 && seasonRoll(world, p, "expiring") < t.expiringSaleChance) return null;
    // A top-four side doesn't weaken itself mid-season; only the elite can prise a star away.
    const roll = seasonRoll(world, p, "winter");
    if (ctx.top4.has(seller.id)) {
      if (!best) {
        // Real top-four January sales are squad regulars to similar or bigger clubs (Weigl, Demme, Trippier).
        if (gap < 0 || roll >= t.winterTop4Chance) return `${seller.shortName} are in the top four and won't weaken the squad in January.`;
      } else if (buyer.reputation < t.eliteRep || gap < t.europeanBestGap || p.personality.ambition < t.starAmbition || roll >= t.januaryStarChance) {
        return `${seller.shortName} won't sell ${p.name} in the middle of a top-four season.`;
      }
    } else if (roll >= (ctx.zone.has(seller.id) ? t.winterZoneChance : t.winterOpenChance)) {
      return `${seller.shortName} won't sell ${p.name} in the middle of the season.`;
    }
  }
  if (best) {
    const need = european ? t.europeanBestGap : t.bestGap;
    if (gap < need) return european
      ? `${seller.shortName} are a European side and won't sell ${p.name}, one of their best players.`
      : `${seller.shortName} consider ${p.name} a key player and won't sell.`;
    if (european && status !== "unsettled" && p.personality.ambition < t.starAmbition) return `${p.name} is happy at ${seller.shortName} and isn't pushing for a move.`;
  }
  if (p.academy && isStarter(p, squad) && gap < t.academyGap) return `${seller.shortName} won't sell an academy graduate who starts for them.`;
  const need = winter
    ? (european ? t.winterEuropeanStarterGap : t.winterStarterGap)
    : (european ? t.europeanStarterGap : t.starterGap);
  if (gap < need) return `${seller.shortName} won't sell a first-team player to a club that isn't bigger.`;
  return null;
}

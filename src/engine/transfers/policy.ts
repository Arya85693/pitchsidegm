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
 * - The user's bids, made in talks, go further: a club always hears a respectable offer from
 *   a buyer a little short of the size it wants (and from further short), and sells a good
 *   squad player, or a good player signed over six months ago, at a premium. In January a
 *   club that would rather not sell mid-season still deals with the user, for a premium on top,
 *   but a top-four side's three best players stay. Elite stars, rivals and this summer's
 *   signings are as strict as for anyone.
 *
 * `MarketContext` is worked out once per market day, so the rules can ask "is this club
 * in the European places?" cheaply for thousands of candidates.
 */
import { difficultyOf } from "../difficulty";
import { pull } from "../legacy";
import { ageOn, overall } from "../ratings";
import { createRng, hashSeed, next } from "../rng";
import { buildTable } from "../table";
import { splitOption, tiebreakOf } from "../formats";
import { POSITION_GROUP, type Club, type Player } from "../types";
import type { GameWorld } from "../world";
import { rivalryTier } from "./rivals";
import { isStarter, squadRank } from "./pricing";

import { isAthletic } from "../academy";
import { playedLeagues } from "../world";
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
  /** A buyer short of the lead above pays this much more per point short (an offer the club
   * respects), up to this many points short: best three players / other first-team players. */
  premiumPerPoint: 0.06,
  bestShortLimit: 3,
  starterShortLimit: 4,
  /** Share of seasons in which a club will listen to such an offer for a given player. */
  premiumOpenChance: 0.5,
  /** A club with this much pull (the great clubs: about the ten biggest) keeps a prime star
   * (this age or younger) unless a clearly bigger club wants him and he's ambitious enough to push. */
  elitePull: 82,
  primeAge: 29,
  /** Days a new signing stays before he can be sold again: first team / fringe. */
  settleDays: 365,
  settleDaysFringe: 182,
  /** Chance per player per season that a rival sale can happen, by rivalry tier (1 = fiercest). */
  rivalChance: { 1: 0.03, 2: 0.12, 3: 0.35 } as Record<number, number>,
  /** January: share of each league's players in a position group, by average match rating,
   * who count as in outstanding form, and the league games they need for their club. A summer
   * signing in that form may be sold on (real: 0.8% of summer signings to top-five clubs were
   * sold the next January, 2013-2025, about a third of them breakout players). */
  hotShare: 0.05,
  hotMinApps: 10,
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
  /** Second-division clubs sell their young players (this age or under) on: half of their
   *  graduates who reach a top flight have been sold by 20, against a third elsewhere. */
  youngSaleAge: 21,
  /** Athletic Club keeps its first-team players: one goes only when an ambitious player wants a
   *  clearly bigger club, which pays his release clause (Laporte, Kepa, Javi Martínez), in this
   *  share of seasons. */
  athleticAmbition: 14,
  athleticGap: 6,
  athleticChance: 0.3,
  releaseClause: 1.5,
  /** The user's own bids, made in talks with the club. It always hears a respectable offer
   *  when he's a little short (computer clubs: premiumOpenChance), up to this many points short:
   *  best three players / other first-team players. */
  userBestShortLimit: 6,
  userStarterShortLimit: 10,
  /** The user can prise away a good squad player the club would rather keep, or last summer's
   *  signing (half a year in), at this premium. This summer's signings still stay. */
  userSquadPremium: 1.2,
  userRecentPremium: 1.3,
  /** January, the user's bids: what a club that would rather not sell mid-season asks on top
   *  (a top-four side, for a regular outside its best three, asks more). */
  userWinterPremium: 1.25,
  userWinterTop4Premium: 1.4,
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
  /** January only: players in outstanding form for their club (top of their league and
   * position by average match rating). Even a summer signing may be sold on. */
  hot?: Set<string>;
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
  for (const league of playedLeagues(world)) {
    const fixtures = world.fixtures.filter((f) => f.competitionId === league.id);
    const adjustments: Record<string, number> = {};
    for (const id of league.clubIds) adjustments[id] = world.clubs[id]?.pointsAdjustment ?? 0;
    const table = buildTable(league.clubIds, fixtures, { adjustments, tiebreak: tiebreakOf(league), split: splitOption(league, world.meta.season) });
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
  const window = windowOf(date);
  return { date, window, european, doomed, top4, zone, played, hot: window === "winter" ? inForm(world) : undefined };
}

/**
 * Players in outstanding form this season: the top share of each league's players in the same
 * position group by average league match rating, with enough games for their current club.
 */
function inForm(world: GameWorld): Set<string> {
  const t = POLICY_TUNING;
  const groups = new Map<string, { id: string; avg: number }[]>();
  for (const p of Object.values(world.players)) {
    if (p.retired || !p.clubId || p.loanFrom) continue;
    const league = world.clubs[p.clubId]?.leagueId;
    const st = p.stats.find((x) => x.season === world.meta.season && x.clubId === p.clubId && x.competitionId === league);
    if (!st || st.apps < t.hotMinApps) continue;
    const key = `${league}|${POSITION_GROUP[p.positions[0]]}`;
    const list = groups.get(key) ?? [];
    list.push({ id: p.id, avg: st.ratingSum / st.apps });
    groups.set(key, list);
  }
  const hot = new Set<string>();
  for (const list of groups.values()) {
    list.sort((a, b) => b.avg - a.avg);
    for (const x of list.slice(0, Math.max(1, Math.round(list.length * t.hotShare)))) hot.add(x.id);
  }
  return hot;
}

/** Is the player one of the club's first-team regulars? */
export function isFirstTeam(p: Player, squad: Player[]): boolean {
  return squadRank(p, squad) <= POLICY_TUNING.firstTeamRank || isStarter(p, squad);
}

/**
 * Has he played at least half his club's league minutes this season? Until a few games are
 * played (the summer window), last season's minutes for the club count instead.
 */
export function isRegular(world: GameWorld, p: Player, ctx: MarketContext): boolean {
  if (!p.clubId) return false;
  const games = ctx.played.get(p.clubId) ?? 0;
  const share = POLICY_TUNING.regularShare;
  if (games >= 5) {
    const league = world.clubs[p.clubId].leagueId;
    const st = p.stats.find((x) => x.season === world.meta.season && x.clubId === p.clubId && x.competitionId === league);
    return (st?.minutes ?? 0) >= share * 90 * games;
  }
  const last = world.history[world.history.length - 1];
  if (!last) return false;
  for (const [leagueId, table] of Object.entries(last.tables)) {
    const row = table.find((r) => r.clubId === p.clubId);
    if (!row) continue;
    const st = p.stats.find((x) => x.season === last.season && x.clubId === p.clubId && x.competitionId === leagueId);
    return (st?.minutes ?? 0) >= share * 90 * row.played;
  }
  return false;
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

/** The selling club's answer: a reason it won't deal, or the premium on its asking price. */
export interface SellerTerms {
  block: string | null;
  /** Multiplies the asking price: 1 normally, more when the buyer isn't big enough to ask. */
  premium: number;
}

const OPEN: SellerTerms = { block: null, premium: 1 };

/**
 * Whether the selling club will deal, and at what premium. `squad` is the seller's current
 * squad. Clubs are compared by transfer pull (legacy.ts): reputation blended with prestige.
 */
export function sellerTerms(world: GameWorld, p: Player, squad: Player[], seller: Club, buyer: Club, ctx: MarketContext): SellerTerms {
  const t = POLICY_TUNING;
  const no = (block: string): SellerTerms => ({ block, premium: 1 });
  if (p.loanFrom) return no(`${p.name} is on loan at ${seller.shortName}.`);
  const firstTeam = isFirstTeam(p, squad) || isRegular(world, p, ctx);
  const notable = firstTeam || isNotable(p);
  const days = (Date.parse(ctx.date) - Date.parse(p.joined)) / 86_400_000;
  // A new signing stays a year, unless he asked to leave or, in January, has been outstanding
  // for his new club and a bigger one comes in (Piątek at Genoa, Drăgușin at Genoa).
  const breakout = ctx.window === "winter" && !!ctx.hot?.has(p.id);
  const user = buyer.id === world.meta.userClubId;
  // The user can still pay over the odds for a notable player signed over half a year ago.
  let recent = 1;
  if (p.transferStatus !== "requested" && !breakout && days < (notable ? t.settleDays : t.settleDaysFringe)) {
    if (!user || days < t.settleDaysFringe) return no(`${p.name} only joined ${seller.shortName} recently.`);
    recent = t.userRecentPremium;
  }
  // Ordinary players outside the first team can go anywhere: the club is happy to move them on.
  // What clubs ask the user depends on the save's difficulty (difficulty.ts).
  const level = user ? difficultyOf(world).prices : 1;
  if (!notable) return level === 1 ? OPEN : { block: null, premium: level };
  const terms = rules();
  const out = terms.block || recent === 1 ? terms : { block: null, premium: Math.max(terms.premium, recent) };
  return out.block || level === 1 ? out : { ...out, premium: out.premium * level };

  function rules(): SellerTerms {
    if (isAthletic(seller)) {
      // Athletic can't replace a first-team player from the open market, so it doesn't sell one.
      // A player who wants a much bigger club can leave by having his release clause paid.
      const wants = p.personality.ambition >= t.athleticAmbition || p.transferStatus === "requested";
      if (ctx.window === "summer" && wants && pull(buyer) - pull(seller) >= t.athleticGap && seasonRoll(world, p, "clause") < t.athleticChance) {
        return { block: null, premium: t.releaseClause };
      }
      return no(`${seller.shortName} don't sell first-team players; only a bigger club paying his release clause could take ${p.name}.`);
    }

    const tier = rivalryTier(seller.id, buyer.id);
    if (tier && !rivalSaleOpen(world, p, tier)) return no(`${seller.shortName} won't sell ${p.name} to their rivals ${buyer.shortName}.`);
    const status = p.transferStatus;
    if (status === "requested" || status === "listed") return OPEN;
    // A good squad player goes if the club wants to move him on or he's unhappy about his minutes.
    if (!firstTeam) {
      if (status === "loanListed" || status === "unsettled") return OPEN;
      if (user) return { block: null, premium: t.userSquadPremium };
      return no(`${seller.shortName} are happy to keep ${p.name} as a squad player.`);
    }

    const sellerPull = pull(seller);
    const gap = pull(buyer) - sellerPull;
    const best = squadRank(p, squad) <= 3;
    const european = ctx.european.has(seller.id);
    const winter = ctx.window === "winter";
    if (winter) {
      // Six months left and no new deal: sell now rather than lose him for nothing.
      const expiring = p.contract.expires <= Number(ctx.date.slice(0, 4));
      // (A side chasing the title keeps him for the run-in.)
      if (expiring && !ctx.top4.has(seller.id) && gap >= 0 && seasonRoll(world, p, "expiring") < t.expiringSaleChance) return OPEN;
      // A top-four side doesn't weaken itself mid-season; only the elite can prise a star away.
      const roll = seasonRoll(world, p, "winter");
      if (user) return userWinter(roll);
      if (ctx.top4.has(seller.id)) {
        if (!best) {
          // Real top-four January sales are squad regulars to similar or bigger clubs (Weigl, Demme, Trippier).
          if (gap < 0 || roll >= t.winterTop4Chance) return no(`${seller.shortName} are in the top four and won't weaken the squad in January.`);
        } else if (pull(buyer) < t.eliteRep || gap < t.europeanBestGap || p.personality.ambition < t.starAmbition || roll >= t.januaryStarChance) {
          return no(`${seller.shortName} won't sell ${p.name} in the middle of a top-four season.`);
        }
      } else if (roll >= (ctx.zone.has(seller.id) ? t.winterZoneChance : t.winterOpenChance)) {
        return no(`${seller.shortName} won't sell ${p.name} in the middle of the season.`);
      }
      // Mid-season there's no haggling: the buyer must be clearly bigger.
      const need = best ? (european ? t.europeanBestGap : t.bestGap) : (european ? t.winterEuropeanStarterGap : t.winterStarterGap);
      if (gap < need) return no(`${seller.shortName} won't sell ${p.name} in the middle of the season.`);
      return OPEN;
    }
    // A prime star at one of the great clubs (by pull, so even in a bad season) stays unless a
    // clearly bigger club wants him and he wants to go. Stars at clubs without that standing,
    // even ones that just finished high (Dortmund, Napoli, Leverkusen), are the ones that move.
    const age = ageOn(p.birthDate, ctx.date);
    if (best && sellerPull >= t.elitePull && age <= t.primeAge && (gap < t.europeanBestGap || p.personality.ambition < t.starAmbition)) {
      return no(`${seller.shortName} won't sell ${p.name}, one of their stars.`);
    }
    // A happy star at a European club isn't pushing to leave for a club that's no bigger.
    if (best && european && status !== "unsettled" && p.personality.ambition < t.starAmbition && gap < t.bestGap) {
      return no(`${p.name} is happy at ${seller.shortName} and isn't pushing for a move.`);
    }
    let need = p.academy && isStarter(p, squad)
      ? t.academyGap
      : best ? (european ? t.europeanBestGap : t.bestGap) : (european ? t.europeanStarterGap : t.starterGap);
    // A second-division club sells a young player on to any bigger club: that is its business.
    const sellerTier = world.leagues.find((l) => l.id === seller.leagueId)?.tier ?? 1;
    if (sellerTier >= 2 && age <= t.youngSaleAge) need = Math.min(need, t.starterGap);
    const short = need - gap;
    if (short <= 0) return OPEN;
    // A buyer that isn't big enough can still get him with an offer the club respects: the
    // further short it falls, the more it pays, up to a limit.
    // Whether the club will listen to a computer club at all is a fixed roll per player per
    // season (half the time it simply says no), so the answer doesn't change from day to day.
    // The user, bidding in talks, is always heard, and from further short.
    const limit = user ? (best ? t.userBestShortLimit : t.userStarterShortLimit) : best ? t.bestShortLimit : t.starterShortLimit;
    if (short > limit || (!user && seasonRoll(world, p, "premium") >= t.premiumOpenChance)) return no(best
      ? `${seller.shortName} consider ${p.name} a key player and won't sell to ${buyer.shortName}.`
      : `${seller.shortName} won't sell a first-team player to ${buyer.shortName}.`);
    return { block: null, premium: 1 + t.premiumPerPoint * short };
  }

  /**
   * The user's own January bid for a first-team player. Computer clubs keep the calibrated
   * January rules above; the user, who is playing a game, gets a dearer way in instead of a flat
   * no: a club that wouldn't discuss him mid-season will for a reluctance premium, and a buyer
   * that isn't big enough pays more for each point short, up to the summer limits. A top-four
   * side's three best players still stay, bar the rare sale to the elite.
   */
  function userWinter(roll: number): SellerTerms {
    const sellerPull = pull(seller);
    const gap = pull(buyer) - sellerPull;
    const best = squadRank(p, squad) <= 3;
    const european = ctx.european.has(seller.id);
    const top4 = ctx.top4.has(seller.id);
    if (top4 && best && (pull(buyer) < t.eliteRep || gap < t.europeanBestGap || p.personality.ambition < t.starAmbition || roll >= t.januaryStarChance)) {
      return no(`${seller.shortName} won't sell ${p.name} in the middle of a top-four season.`);
    }
    const open = roll < (top4 ? t.winterTop4Chance : ctx.zone.has(seller.id) ? t.winterZoneChance : t.winterOpenChance);
    const reluctance = open ? 1 : top4 ? t.userWinterTop4Premium : t.userWinterPremium;
    const need = best ? (european ? t.europeanBestGap : t.bestGap) : (european ? t.winterEuropeanStarterGap : t.winterStarterGap);
    const short = Math.max(0, need - gap);
    if (short > (best ? t.userBestShortLimit : t.userStarterShortLimit)) {
      return no(best
        ? `${seller.shortName} consider ${p.name} a key player and won't sell to ${buyer.shortName} mid-season.`
        : `${seller.shortName} won't sell ${p.name} to ${buyer.shortName} in the middle of the season.`);
    }
    return { block: null, premium: reluctance * (1 + t.premiumPerPoint * short) };
  }
}

/** Whether the selling club will deal at all. Returns the reason it won't, or null. */
export function sellerBlock(world: GameWorld, p: Player, squad: Player[], seller: Club, buyer: Club, ctx: MarketContext): string | null {
  return sellerTerms(world, p, squad, seller, buyer, ctx).block;
}

/**
 * The rumour mill: transfer talk the game writes itself, the way the papers do.
 *
 * Every Tuesday and Friday the papers print a few rumours, more in a transfer window:
 *
 * - **Links:** club X wants player Y. A reliable reporter is usually right: the club has a
 *   place he would start in, can afford him, and he would go. The tabloids mostly make them
 *   up, often putting a star with one of the biggest clubs. A true link is remembered, and
 *   that club favours him when it next shops (ai.ts), so reliable rumours tend to come true.
 * - **Exits:** his club would sell, or his future is in doubt. True when he is listed,
 *   unhappy, out of the team or in the last year of his deal.
 * - **Contracts:** his club wants to tie him down (true when his deal ends within two years
 *   and he plays). About one of your players: his camp want talks about a new deal.
 *
 * What a rumour does to the player depends on who he is and who says it:
 *
 *   linked with a bigger club   ambitious: morale down, and a reliable report can turn his head
 *                               middling ambition: flattered, morale up a little
 *                               loyal or very professional (not a reliable report): no effect
 *   linked with a similar club  no effect, unless he wants out already (then a little lift)
 *   told he could be sold       morale down (more for a loyal player), unless he is already listed
 *   new contract talk           morale up (a computer club's player); yours: no effect
 *
 * Rumours go on the News page (Rumours section). Stories about your players say how he took it.
 */
import { weekday } from "./calendar";
import { pull } from "./legacy";
import { postNews } from "./news";
import { ageOn, overall } from "./ratings";
import { createRng, hashSeed, next, pick, weightedIndex, type Rng } from "./rng";
import { seasonEndYear } from "./transfers/market";
import { askingPrice, refusesToJoin, startersByGroup } from "./transfers/pricing";
import { POSITION_GROUP, type Club, type Player, type PositionGroup } from "./types";
import type { GameWorld } from "./world";
import { newId } from "./world";
import { playedLeagues } from "./world";

export type RumourKind = "link" | "exit" | "contract";
export type RumourTier = 1 | 2 | 3;

export interface Rumour {
  id: string;
  date: string;
  kind: RumourKind;
  playerId: string;
  /** The player's club when the rumour ran. */
  clubId: string;
  /** Links: the club said to want him. */
  toClubId?: string;
  /** 1 a well-connected reporter, 2 the national press, 3 the tabloids or social media. */
  tier: RumourTier;
  /** Whether there was anything in it. The player and the user can't see this. */
  real: boolean;
}

export type RumourEffect = "unsettled" | "down" | "flattered" | "lifted" | "none";

export const RUMOUR_TUNING = {
  /** Days the papers run rumours: Tuesday and Friday. */
  days: [2, 5],
  /** Rumours per run: in a window (January, June to August), the month before one (December,
   *  May), and the rest of the season. */
  perRun: { window: 4, build: 2, quiet: 1 },
  /** Chance per run of a story about one of the user's players. */
  userChance: { window: 0.5, build: 0.35, quiet: 0.2 },
  /** Share of rumours from each source tier, and how often each is right. */
  tierShare: [0.25, 0.4, 0.35],
  truth: [0.85, 0.5, 0.2],
  kindShare: [0.7, 0.15, 0.15],
  /** Players the papers write about: at least this good (any club in the user's league), or stars anywhere. */
  minOverall: 72,
  starOverall: 84,
  /** A true link is remembered this long; the club then adds this to his score when it shops. */
  memoryDays: 120,
  linkedBonus: 2,
  /** A bigger club: at least this much more pull (legacy.ts) than his own. */
  bigger: 3,
  /** Morale moves by source tier 1, 2, 3. */
  morale: { link: [6, 4, 2], flattered: [3, 2, 1], exit: [6, 4, 2], contract: [4, 3, 1] },
  /** Chance a link to a bigger club unsettles an ambitious player, by tier. */
  unsettleChance: [0.6, 0.3, 0],
  unsettledMorale: 38,
  ambitious: 13,
  middling: 8,
  loyal: 16,
  unflappable: 17,
  /** Rumours kept in the save. */
  keep: 300,
};

/** Who says it, with the verb that goes with them. */
const SOURCE: Record<RumourTier, string[]> = {
  1: ["A well-connected reporter says", "A reporter close to the clubs says"],
  2: ["The national press reports", "The papers report"],
  3: ["The tabloids claim", "Social media talk suggests"],
};

type Phase = "window" | "build" | "quiet";

function phaseOf(date: string): Phase {
  const m = Number(date.slice(5, 7));
  if (m === 1 || (m >= 6 && m <= 8)) return "window";
  return m === 12 || m === 5 ? "build" : "quiet";
}

interface Desk {
  world: GameWorld;
  date: string;
  rng: Rng;
  ovr: Map<string, number>;
  squads: Map<string, Player[]>;
  /** Per club: ratings by position group, best first, and its first-team players. */
  shape: Map<string, { groups: Record<PositionGroup, number[]>; first: Set<string> }>;
  /** Players the papers write about. */
  newsworthy: Player[];
  /** Clubs that may be linked with a player: top flights and the user's league. */
  buyers: Club[];
  userLeague: string;
}

/** Ratings barely move during a season, so they are worked out once a month per save. */
const RATED = new WeakMap<GameWorld, { month: string; ovr: Map<string, number> }>();

function desk(world: GameWorld, date: string, rng: Rng): Desk {
  const user = world.meta.userClubId;
  const userLeague = world.clubs[user]?.leagueId ?? "";
  const top = new Set(playedLeagues(world).filter((l) => l.tier === 1 || l.id === userLeague).map((l) => l.id));
  let rated = RATED.get(world);
  if (!rated || rated.month !== date.slice(0, 7)) RATED.set(world, (rated = { month: date.slice(0, 7), ovr: new Map() }));
  const ovr = rated.ovr;
  const squads = new Map<string, Player[]>();
  const newsworthy: Player[] = [];
  for (const p of Object.values(world.players)) {
    if (p.retired || !p.clubId) continue;
    const club = world.clubs[p.clubId];
    if (!club) continue;
    (squads.get(p.clubId) ?? squads.set(p.clubId, []).get(p.clubId)!).push(p);
    if (!top.has(club.leagueId) && p.clubId !== user) continue;
    let o = ovr.get(p.id);
    if (o === undefined) ovr.set(p.id, (o = overall(p)));
    if (p.clubId === user || o >= RUMOUR_TUNING.starOverall || (club.leagueId === userLeague && o >= RUMOUR_TUNING.minOverall)) newsworthy.push(p);
  }
  const buyers = Object.values(world.clubs).filter((c) => c.id !== user && top.has(c.leagueId));
  return { world, date, rng, ovr, squads, shape: new Map(), newsworthy, buyers, userLeague };
}

function ovrOf(d: Desk, p: Player): number {
  let o = d.ovr.get(p.id);
  if (o === undefined) d.ovr.set(p.id, (o = overall(p)));
  return o;
}

/** A club's ratings by group and its first team (the best 11, and the best in each group for its formation). */
function shapeOf(d: Desk, club: Club) {
  let s = d.shape.get(club.id);
  if (s) return s;
  const squad = [...(d.squads.get(club.id) ?? [])].sort((a, b) => ovrOf(d, b) - ovrOf(d, a));
  const groups: Record<PositionGroup, number[]> = { GK: [], DEF: [], MID: [], ATT: [] };
  const first = new Set(squad.slice(0, 11).map((p) => p.id));
  const starters = startersByGroup(club.tactics.formation);
  for (const p of squad) {
    const g = POSITION_GROUP[p.positions[0]];
    if (groups[g].length < starters[g]) first.add(p.id);
    groups[g].push(ovrOf(d, p));
  }
  d.shape.set(club.id, (s = { groups, first }));
  return s;
}

function firstTeam(d: Desk, p: Player): boolean {
  const club = p.clubId ? d.world.clubs[p.clubId] : undefined;
  return !!club && shapeOf(d, club).first.has(p.id);
}

/** A club that really would go for him: he'd start there, it can afford him, and he'd go. */
function realBuyer(d: Desk, p: Player): Club | null {
  const { world, date } = d;
  const from = p.clubId ? world.clubs[p.clubId] : null;
  if (!from || ageOn(p.birthDate, date) > 31) return null;
  const o = ovrOf(d, p);
  const group = POSITION_GROUP[p.positions[0]];
  const price = askingPrice(p, d.squads.get(from.id) ?? [], seasonEndYear(world), from.finances.ownerWealth);
  const fits = d.buyers.filter((c) => {
    if (c.id === from.id || price > c.finances.transferBudget * 1.2) return false;
    const bar = shapeOf(d, c).groups[group][startersByGroup(c.tactics.formation)[group] - 1] ?? 0;
    return o > bar && o <= bar + 8 && !refusesToJoin(p, c, from, date);
  });
  return fits.length ? pick(d.rng, fits) : null;
}

/** The tabloids' favourite: one of the biggest clubs, bigger than his own. */
function bigClub(d: Desk, p: Player): Club | null {
  const from = p.clubId ? d.world.clubs[p.clubId] : null;
  const floor = from ? pull(from) : 0;
  const list = d.buyers.filter((c) => c.id !== from?.id && pull(c) > floor).sort((a, b) => pull(b) - pull(a)).slice(0, 25);
  if (!list.length) return null;
  return list[weightedIndex(d.rng, list.map((c) => pull(c) ** 2))];
}

function expiring(world: GameWorld, p: Player, years: number): boolean {
  return p.contract.expires > 0 && p.contract.expires <= seasonEndYear(world) + years - 1;
}

/** Players a true exit story could be about. */
function onTheWay(d: Desk, p: Player): boolean {
  const s = p.transferStatus;
  return s === "listed" || s === "requested" || s === "unsettled" || expiring(d.world, p, 1) || !firstTeam(d, p);
}

function pickPlayer(d: Desk, pool: Player[]): Player | null {
  if (!pool.length) return null;
  return pool[weightedIndex(d.rng, pool.map((p) => Math.max(1, ovrOf(d, p) - 65) ** 2))];
}

/** One rumour about a player (chosen here unless given). */
function invent(d: Desk, kind: RumourKind, tier: RumourTier, forPlayer?: Player): Omit<Rumour, "id"> | null {
  const real = next(d.rng) < RUMOUR_TUNING.truth[tier - 1];
  const userLeague = (p: Player) => d.world.clubs[p.clubId!]?.leagueId === d.userLeague;
  let p = forPlayer ?? null;
  let to: Club | null = null;
  if (kind === "link") {
    if (real) {
      // Try a few players: not every one has a club that would really go for him.
      for (let i = 0; i < 6 && !to; i++) {
        const q = forPlayer ?? pickPlayer(d, d.newsworthy);
        if (!q) break;
        to = realBuyer(d, q);
        if (to) p = q;
      }
    } else {
      p ??= pickPlayer(d, d.newsworthy);
      to = p ? bigClub(d, p) : null;
    }
    if (!p || !to) return null;
  } else if (kind === "exit") {
    const pool = real ? d.newsworthy.filter((q) => onTheWay(d, q)) : d.newsworthy;
    if (forPlayer && real && !onTheWay(d, forPlayer)) return null;
    p ??= pickPlayer(d, pool.filter(userLeague).length ? pool.filter(userLeague) : pool);
  } else {
    const pool = real ? d.newsworthy.filter((q) => expiring(d.world, q, 2) && firstTeam(d, q)) : d.newsworthy;
    // His camp only talk about a new deal with two years or less to run.
    if (forPlayer && !expiring(d.world, forPlayer, 2)) return null;
    p ??= pickPlayer(d, pool);
  }
  if (!p?.clubId) return null;
  return { date: d.date, kind, playerId: p.id, clubId: p.clubId, toClubId: to?.id, tier, real };
}

/** What the rumour does to the player. */
export function rumourEffect(world: GameWorld, r: Pick<Rumour, "kind" | "playerId" | "clubId" | "toClubId" | "tier">, rng: Rng): RumourEffect {
  const t = RUMOUR_TUNING;
  const p = world.players[r.playerId];
  if (!p) return "none";
  const { ambition, loyalty, professionalism } = p.personality;
  const i = r.tier - 1;
  const ours = p.clubId === world.meta.userClubId;
  const wantsOut = p.transferStatus === "listed" || p.transferStatus === "requested" || p.transferStatus === "unsettled";
  const move = (n: number) => { p.morale = Math.max(0, Math.min(100, Math.round((p.morale + n) * 10) / 10)); };
  if (r.kind === "link") {
    const from = world.clubs[r.clubId];
    const to = r.toClubId ? world.clubs[r.toClubId] : undefined;
    if (!from || !to) return "none";
    if (pull(to) - pull(from) >= t.bigger && !wantsOut) {
      if (loyalty >= t.loyal || (professionalism >= t.unflappable && r.tier > 1)) return "none";
      if (ambition >= t.ambitious) {
        move(-t.morale.link[i]);
        if (p.transferStatus === "none" && next(rng) < t.unsettleChance[i]) {
          p.transferStatus = "unsettled";
          p.statusReason = `His head has been turned by talk of ${to.shortName}`;
          p.morale = Math.min(p.morale, t.unsettledMorale);
          return "unsettled";
        }
        return "down";
      }
      if (ambition >= t.middling) {
        move(t.morale.flattered[i]);
        return "flattered";
      }
      return "none";
    }
    if (wantsOut) {
      move(t.morale.flattered[i]);
      return "lifted";
    }
    return "none";
  }
  if (r.kind === "exit") {
    if (p.transferStatus === "listed" || p.transferStatus === "requested") return "none";
    move(-t.morale.exit[i] * (loyalty >= t.loyal ? 1.5 : 1));
    return "down";
  }
  // Contract talk: a computer club's player is pleased; for yours it's his camp talking.
  if (ours) return "none";
  move(t.morale.contract[i]);
  return "lifted";
}

/** [headline, story] wording for a link. */
const LINK_VERBS: Record<RumourTier, [string, string][]> = {
  1: [["make enquiry about", "have made an enquiry about"], ["prepare bid for", "are preparing a bid for"], ["open talks over", "have opened talks over"]],
  2: [["keen on", "are keen on"], ["monitoring", "are monitoring"], ["scout", "have scouted"]],
  3: [["plot shock move for", "are plotting a shock move for"], ["ready to splash out on", "are ready to splash out on"], ["spotted watching", "have been spotted watching"]],
};

const HOW_HE_TOOK_IT: Record<RumourEffect, (name: string) => string> = {
  unsettled: (n) => `Your staff say the talk has turned ${n}'s head: he's unsettled.`,
  down: (n) => `Your staff say ${n} has been knocked by the talk.`,
  flattered: (n) => `Your staff say ${n} is flattered by the interest.`,
  lifted: (n) => `Your staff say ${n} is in better spirits for it.`,
  none: (n) => `Your staff say ${n} has shrugged it off.`,
};

function story(world: GameWorld, r: Rumour, effect: RumourEffect, rng: Rng): void {
  const p = world.players[r.playerId];
  const from = world.clubs[r.clubId];
  const to = r.toClubId ? world.clubs[r.toClubId] : undefined;
  const source = pick(rng, SOURCE[r.tier]);
  const ours = r.clubId === world.meta.userClubId;
  let headline: string;
  let body: string;
  if (r.kind === "link" && to) {
    const [short, long] = pick(rng, LINK_VERBS[r.tier]);
    headline = `${to.shortName} ${short} ${p.name}`;
    body = `${source} that ${to.name} ${long} ${from.shortName}'s ${p.name}.`;
  } else if (r.kind === "exit") {
    headline = r.tier === 3 ? `${from.shortName} ready to cash in on ${p.name}` : `${p.name}'s future at ${from.shortName} in doubt`;
    body = ours ? `${source} that you would listen to offers for ${p.name}.` : `${source} that ${from.name} would listen to offers for ${p.name}.`;
  } else if (ours) {
    headline = `${p.name}'s camp want talks on a new deal`;
    body = `${source} that ${p.name}'s representatives want to discuss a new contract (his runs to June ${p.contract.expires}).`;
  } else {
    headline = `${from.shortName} want to tie down ${p.name}`;
    body = `${source} that ${from.name} want ${p.name} on a new contract.`;
  }
  if (r.tier === 3) body += " Treat it with caution.";
  if (ours) body += ` ${HOW_HE_TOOK_IT[effect](p.name)}`;
  postNews(world, {
    date: world.meta.date,
    category: "rumours",
    headline,
    body,
    clubIds: [r.clubId, ...(to ? [to.id] : [])],
    playerIds: [p.id],
    importance: ours ? (effect === "unsettled" ? 3 : 2) : 1,
  });
}

function run(d: Desk, r: Omit<Rumour, "id">): void {
  const { world } = d;
  const rumour: Rumour = { id: newId(world, "r"), ...r };
  const effect = rumourEffect(world, rumour, d.rng);
  story(world, rumour, effect, d.rng);
  (world.rumours ??= []).push(rumour);
  if (world.rumours.length > RUMOUR_TUNING.keep) world.rumours.splice(0, world.rumours.length - RUMOUR_TUNING.keep);
}

const KINDS: RumourKind[] = ["link", "exit", "contract"];

/** The day's rumours (Tuesdays and Fridays). */
export function rumourDay(world: GameWorld, date: string): number {
  const t = RUMOUR_TUNING;
  if (!t.days.includes(weekday(date))) return 0;
  const rng = createRng(hashSeed(world.meta.seed, "rumours", date));
  const phase = phaseOf(date);
  const d = desk(world, date, rng);
  const tierOf = () => (weightedIndex(rng, t.tierShare) + 1) as RumourTier;
  let n = 0;
  const used = new Set<string>();
  for (let i = 0; i < t.perRun[phase]; i++) {
    const r = invent(d, KINDS[weightedIndex(rng, t.kindShare)], tierOf());
    if (!r || used.has(r.playerId) || r.clubId === world.meta.userClubId) continue;
    used.add(r.playerId);
    run(d, r);
    n++;
  }
  // One of yours: the better he is, the more he's talked about.
  if (next(rng) < t.userChance[phase]) {
    const mine = d.newsworthy.filter((p) => p.clubId === world.meta.userClubId && !p.loanFrom && !used.has(p.id));
    const p = pickPlayer(d, mine);
    // Every kind is tried in turn: a contract story needs a contract ending, a true exit a reason.
    const first = weightedIndex(rng, t.kindShare);
    for (let k = 0; p && k < KINDS.length; k++) {
      const r = invent(d, KINDS[(first + k) % KINDS.length], tierOf(), p);
      if (r) {
        run(d, r);
        n++;
        break;
      }
    }
  }
  return n;
}

/** "club|player" for every true link still remembered: those clubs favour him when they shop. */
export function rumouredTargets(world: GameWorld, date: string): Set<string> {
  const out = new Set<string>();
  const from = new Date(Date.parse(date) - RUMOUR_TUNING.memoryDays * 86_400_000).toISOString().slice(0, 10);
  for (const r of world.rumours ?? []) {
    if (r.kind === "link" && r.real && r.toClubId && r.date >= from) out.add(`${r.toClubId}|${r.playerId}`);
  }
  return out;
}


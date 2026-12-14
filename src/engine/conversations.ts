/**
 * Talking to your players: one-to-one chats and squad meetings.
 *
 * Morale already moves with results, playing time, rumours and promises. These talks are the
 * manager's own lever on it. A player reacts to what is true: praise lands when he has been
 * playing well, criticism when he hasn't (and best with a professional), a promise of football
 * buys calm until it is judged (promises.ts), and talking round an unsettled player works best
 * with a loyal one at a club he is proud of. A chat a fortnight per player and a meeting a week:
 * talk too often and it stops meaning anything.
 */
import { addDays, daysBetween } from "./calendar";
import { overall } from "./ratings";
import { createRng, hashSeed, next } from "./rng";
import type { Player } from "./types";
import type { GameWorld } from "./world";
import { PROMISE_TUNING } from "./transfers/promises";

export type PlayerTalk = "praise" | "criticise" | "promise-starter" | "promise-rotation" | "reassure";
export type TeamTalk = "rally" | "praise" | "demand";

export const TALK_TUNING = {
  /** Days between chats with the same player, and between squad meetings. */
  playerEvery: 14,
  teamEvery: 7,
  /** His average match rating in his last three games: good form from, poor form under. */
  goodForm: 7.0,
  poorForm: 6.5,
  /** Praise: deserved, half-deserved, hollow. */
  praise: [6, 3, 1] as const,
  /** Criticism: a professional (from this) takes it on board; anyone else sulks; unfair if he's playing well. */
  professional: 13,
  criticiseTaken: 2,
  criticiseSulk: -6,
  criticiseUnfair: -10,
  /** A promise of football: morale for a player left out lately, and for anyone else. */
  promiseLeftOut: 10,
  promiseOther: 4,
  /** A squad believes this many starting-place promises at once, and no more. */
  maxStarterPromises: 11,
  /** Talking round: base chance for an unsettled player and one who has asked to leave; per point
   *  of loyalty and of ambition away from 10; per point of club reputation away from 70; less
   *  after a broken promise. */
  reassureUnsettled: 0.55,
  reassureRequested: 0.3,
  perLoyalty: 0.03,
  perAmbition: 0.03,
  perReputation: 0.005,
  brokenPromise: 0.25,
  reassureWin: 8,
  reassureFail: -3,
  /** Squad meetings: the best this many players hear it; morale changes. */
  squad: 18,
  meetingFits: 4,
  meetingMisses: -1,
  demandProfessional: 2,
  demandOthers: -3,
  demandUnfair: -4,
};

/** What happened in a talk, kept for the dressing room. */
export interface TalkRecord {
  date: string;
  playerId: string | null;
  talk: PlayerTalk | TeamTalk;
  text: string;
  /** Morale change (for a meeting, the average). */
  delta: number;
}

const clampMorale = (x: number) => Math.max(0, Math.min(100, Math.round(x * 10) / 10));

/** His average rating in his last three games, if he has played in the last four weeks. */
export function recentForm(p: Player, date: string): number | null {
  const last = p.medical?.lastMatch;
  if (!last || daysBetween(last, date) > 28) return null;
  const r = (p.lastRatings ?? []).slice(-3);
  return r.length ? Math.round((r.reduce((a, b) => a + b, 0) / r.length) * 100) / 100 : null;
}

/** Called after each of the user's matches: keep his last five ratings. */
export function noteRating(p: Player, rating: number): void {
  const r = (p.lastRatings ??= []);
  r.push(Math.round(rating * 10) / 10);
  if (r.length > 5) r.shift();
}

/** Has he been left out while fit: his club has played in the last two weeks, and he hasn't? */
export function leftOut(world: GameWorld, p: Player, date = world.meta.date): boolean {
  if (p.injury || !p.clubId) return false;
  const from = addDays(date, -14);
  const clubPlayed = world.fixtures.some((f) => f.result && f.date > from && f.date <= date && (f.homeId === p.clubId || f.awayId === p.clubId));
  const last = p.medical?.lastMatch;
  return clubPlayed && (!last || last <= from);
}

function activePromise(world: GameWorld, p: Player): boolean {
  return !!p.promise && p.promise.season === world.meta.season && p.promise.clubId === p.clubId && !p.promise.broken;
}

/** When he will next talk to you about something new. */
export function nextTalk(p: Player): string | null {
  return p.talkedOn ? addDays(p.talkedOn, TALK_TUNING.playerEvery) : null;
}

/** The chance he is talked round (unsettled or wanting out), and the reasons. */
export function reassureChance(world: GameWorld, p: Player): number {
  const t = TALK_TUNING;
  const club = p.clubId ? world.clubs[p.clubId] : null;
  let chance = p.transferStatus === "requested" ? t.reassureRequested : t.reassureUnsettled;
  chance += (p.personality.loyalty - 10) * t.perLoyalty - (p.personality.ambition - 10) * t.perAmbition;
  chance += ((club?.reputation ?? 70) - 70) * t.perReputation;
  if (p.promise?.broken && p.promise.clubId === p.clubId) chance -= t.brokenPromise;
  return Math.max(0.05, Math.min(0.9, chance));
}

export function chanceWord(c: number): string {
  return c >= 0.6 ? "Likely" : c >= 0.35 ? "Possible" : "Unlikely";
}

/** Which talks make sense with him now, with a hint of how each will land. */
export function talkOptions(world: GameWorld, p: Player): { talk: PlayerTalk; label: string; hint: string; ok: boolean }[] {
  const form = recentForm(p, world.meta.date);
  const formLine = form === null ? "He hasn't played lately." : `${form.toFixed(1)} average in his last ${Math.min(3, p.lastRatings!.length)} games.`;
  const promised = activePromise(world, p);
  const starters = starterPromises(world, p.clubId);
  const unhappy = p.transferStatus === "unsettled" || p.transferStatus === "requested";
  return [
    { talk: "praise", label: "Praise his form", hint: formLine, ok: form !== null },
    { talk: "criticise", label: "Demand more from him", hint: `${formLine} ${p.personality.professionalism >= TALK_TUNING.professional ? "A professional: he can take it." : "He may not take it well."}`, ok: form !== null },
    { talk: "promise-starter", label: "Promise him a starting place", hint: promised ? "He already has a promise this season." : starters >= TALK_TUNING.maxStarterPromises ? `You've promised ${starters} players a place: nobody would believe another.` : `He'll expect to start half the league games he's fit for, judged after ${PROMISE_TUNING.judgeAfter}.`, ok: !promised && starters < TALK_TUNING.maxStarterPromises },
    { talk: "promise-rotation", label: "Promise him regular football", hint: promised ? "He already has a promise this season." : `He'll expect to play in a third of the league games he's fit for.`, ok: !promised },
    { talk: "reassure", label: p.transferStatus === "requested" ? "Talk him out of leaving" : "Reassure him about his future", hint: unhappy ? `${chanceWord(reassureChance(world, p))} to work.` : "He's settled.", ok: unhappy },
  ];
}

function starterPromises(world: GameWorld, clubId: string | null): number {
  if (!clubId) return 0;
  return Object.values(world.players).filter((q) => q.clubId === clubId && q.promise?.role === "starter" && activePromise(world, q)).length;
}

function remember(world: GameWorld, rec: TalkRecord): void {
  const log = (world.talks ??= []);
  log.unshift(rec);
  if (log.length > 40) log.length = 40;
}

/** A chat with one of the user's players. Returns what he said. */
export function talkToPlayer(world: GameWorld, playerId: string, talk: PlayerTalk): { ok: boolean; text: string } {
  const t = TALK_TUNING;
  const p = world.players[playerId];
  const date = world.meta.date;
  if (!p || p.clubId !== world.meta.userClubId || p.retired) return { ok: false, text: "Not your player." };
  if (p.loanFrom) return { ok: false, text: `${p.name} is on loan here: his own club manages him.` };
  if (p.talkedOn && addDays(p.talkedOn, t.playerEvery) > date) return { ok: false, text: `You spoke to ${p.name} recently. Give it until ${addDays(p.talkedOn, t.playerEvery)}.` };
  const option = talkOptions(world, p).find((o) => o.talk === talk);
  if (!option?.ok) return { ok: false, text: option?.hint ?? "That doesn't make sense now." };
  const form = recentForm(p, world.meta.date);
  const before = p.morale;
  let text = "";
  if (talk === "praise") {
    const [deserved, half, hollow] = t.praise;
    const gain = form! >= t.goodForm ? deserved : form! >= t.poorForm ? half : hollow;
    p.morale = clampMorale(p.morale + gain);
    text = gain === deserved ? `${p.name} is delighted: he knows he's been playing well.` : gain === half ? `${p.name} appreciates it.` : `${p.name} thanks you, but he knows he hasn't been at his best.`;
  } else if (talk === "criticise") {
    const professional = p.personality.professionalism >= t.professional;
    const delta = form! >= t.goodForm ? t.criticiseUnfair : professional ? t.criticiseTaken : t.criticiseSulk;
    p.morale = clampMorale(p.morale + delta);
    text = delta === t.criticiseUnfair ? `${p.name} thinks that's unfair: he's been one of your best.` : delta > 0 ? `${p.name} takes it on board and wants to prove you right.` : `${p.name} doesn't take it well.`;
    if (delta === t.criticiseUnfair && p.morale <= 35 && p.personality.ambition >= 12 && p.transferStatus === "none") {
      p.transferStatus = "unsettled";
      p.statusReason = "Criticised when playing well";
    }
  } else if (talk === "promise-starter" || talk === "promise-rotation") {
    const role = talk === "promise-starter" ? "starter" : "rotation";
    const wanted = leftOut(world, p, date) || p.statusReason?.includes("football") || p.transferStatus === "unsettled";
    p.promise = { role, clubId: p.clubId!, season: world.meta.season, from: date };
    p.morale = clampMorale(p.morale + (wanted ? t.promiseLeftOut : t.promiseOther));
    if (p.transferStatus === "unsettled") {
      p.transferStatus = "none";
      p.statusReason = undefined;
    }
    text = `${p.name} is ${wanted ? "relieved" : "pleased"}: he'll hold you to ${role === "starter" ? "a starting place" : "regular football"}.`;
  } else {
    const chance = reassureChance(world, p);
    const won = next(createRng(hashSeed(world.meta.seed, "reassure", p.id, date))) < chance;
    if (won) {
      const wasRequest = p.transferStatus === "requested";
      p.transferStatus = "none";
      p.statusReason = undefined;
      p.morale = clampMorale(p.morale + t.reassureWin);
      text = wasRequest ? `${p.name} withdraws his transfer request: he's staying.` : `${p.name} is settled again: he's committed to the club.`;
    } else {
      p.morale = clampMorale(p.morale + t.reassureFail);
      text = `${p.name} isn't convinced. ${p.transferStatus === "requested" ? "He still wants to leave." : "He's still unsettled."}`;
    }
  }
  p.talkedOn = date;
  remember(world, { date, playerId: p.id, talk, text, delta: Math.round((p.morale - before) * 10) / 10 });
  return { ok: true, text };
}

/** The user's first team, as the squad meeting hears it: the best `squad` players. */
function firstTeam(world: GameWorld): Player[] {
  return Object.values(world.players).filter((p) => p.clubId === world.meta.userClubId && !p.retired && !p.loanFrom)
    .sort((a, b) => overall(b) - overall(a)).slice(0, TALK_TUNING.squad);
}

/** The user's last three results in any competition: wins and defeats. */
export function recentResults(world: GameWorld): { wins: number; losses: number; games: number } {
  const id = world.meta.userClubId;
  const played = world.fixtures.filter((f) => f.result && (f.homeId === id || f.awayId === id)).slice(-3);
  let wins = 0, losses = 0;
  for (const f of played) {
    const us = f.homeId === id ? f.result!.homeGoals : f.result!.awayGoals;
    const them = f.homeId === id ? f.result!.awayGoals : f.result!.homeGoals;
    if (us > them) wins++;
    else if (us < them) losses++;
  }
  return { wins, losses, games: played.length };
}

export function teamTalkReady(world: GameWorld): string | null {
  return world.teamTalkOn && addDays(world.teamTalkOn, TALK_TUNING.teamEvery) > world.meta.date ? addDays(world.teamTalkOn, TALK_TUNING.teamEvery) : null;
}

/** A squad meeting. Rally after bad results, praise after good ones, demand more when it's deserved. */
export function teamTalk(world: GameWorld, talk: TeamTalk): { ok: boolean; text: string } {
  const t = TALK_TUNING;
  const wait = teamTalkReady(world);
  if (wait) return { ok: false, text: `You held a meeting this week. The next one from ${wait}.` };
  const squad = firstTeam(world);
  if (!squad.length) return { ok: false, text: "You have no players." };
  const r = recentResults(world);
  const bad = r.games > 0 && r.losses >= 2;
  const good = r.games > 0 && r.wins >= 2;
  let total = 0;
  for (const p of squad) {
    let delta: number;
    if (talk === "rally") delta = bad ? t.meetingFits : t.meetingMisses + 1;
    else if (talk === "praise") delta = good ? t.meetingFits : t.meetingMisses;
    else delta = good ? t.demandUnfair : p.personality.professionalism >= t.professional ? t.demandProfessional : t.demandOthers;
    const before = p.morale;
    p.morale = clampMorale(p.morale + delta);
    total += p.morale - before;
  }
  const average = Math.round((total / squad.length) * 10) / 10;
  const text = talk === "rally"
    ? (bad ? "The squad responds: they're ready to turn it round." : "The players listen, but they didn't think anything needed turning round.")
    : talk === "praise"
      ? (good ? "The squad is buoyant after your praise." : "The praise rings hollow after these results.")
      : (good ? "The players think that's unfair after the results they've had." : "The professionals take it on board; some of the others sulk.");
  world.teamTalkOn = world.meta.date;
  remember(world, { date: world.meta.date, playerId: null, talk, text, delta: average });
  return { ok: true, text };
}

/**
 * The user's career: the job market while he is in work.
 *
 * Open jobs are the clubs with a caretaker in charge. For each one the game works out the user's
 * chances the way a board picks its manager (managers.ts, appoint): a club scores every manager
 * it could get by ability, name and knowing the country, and takes the best. The user's
 * "ability" is where he started (the average, or the real man's own when he plays as him) moved
 * by his track record: his last two league finishes against his boards' targets, and the
 * trophies he won. His chances are his score against the best free agent or poachable manager
 * the club could get instead. A two-season run at a mid-table club makes the clubs a step up take
 * notice; the giants still look for the biggest names.
 *
 * Applying: the board answers within a few days and holds the job for him while he decides.
 * Approaches: when a bigger club's vacancy is due to be filled and the user is its best option,
 * it asks him first (in the summer, or a quarter of the time during the season, as with
 * poaching). Saying no costs nothing. Taking a job moves him there at once; his old club puts a
 * caretaker in and appoints its own man.
 */
import { addDays, daysBetween } from "./calendar";
import { payCompensation } from "./finance";
import { postInbox } from "./inbox";
import {
  MANAGER_TUNING, boardRisk, candidateBase, closeSpell, logMove, managerOf, moveUserTo, poachFee, suits, userManager, vacancyFill,
  type Manager,
} from "./managers";
import { tableFor } from "./news";
import { createRng, hashSeed, next } from "./rng";
import type { Club } from "./types";
import type { GameWorld } from "./world";
import { playedLeagues } from "./world";
import { gamesIn } from "./formats";

export const CAREER_TUNING = {
  /** Track record: ability points per unit of finish above target (places / league size): 4th and
   *  3rd in a 20-club league with an 8th-place squad is about +16, a coach among the best. */
  perfPerGap: 70,
  perfCap: 22,
  /** Weight of the season before last against the last one; the season in progress counts
   *  this much at full length, from `partialFrom` league games. */
  olderSeason: 0.6,
  currentSeason: 0.5,
  partialFrom: 8,
  /** Ability points per league title and per cup or European trophy in the last two seasons, capped. */
  title: 4,
  cup: 3,
  trophyCap: 8,
  /** Chance from the score margin over the best rival: logistic with this scale. */
  marginScale: 2.5,
  /** Days the board takes to answer an application; days an offer stays open. */
  answerDays: 2,
  offerDays: 3,
  /** A club approaches only for a step up: at least this much more reputation than the user's club. */
  approachStep: 2,
  /** Vacancy notices: only clubs at most this much smaller than the user's club. */
  noticeBelow: 2,
  /** Jobs that may open soon: the board's chance of the sack per league game at least this
   *  (about a 1 in 4 chance of going within two months of such games). */
  shakyRisk: 0.04,
};

export type JobLabel = "Strong candidate" | "In the running" | "Outside chance" | "No chance";

export interface Candidacy {
  chance: number;
  label: JobLabel;
  reason: string;
  /** The best manager the club could get instead. */
  rival: Manager | null;
  /** The two things the board weighs, for the user and for that rival: ability (the user's is his
   *  track record) and reputation; and the reputation the club won't go below. */
  you: { ability: number; reputation: number };
  needs: number;
}

export interface JobLead {
  clubId: string;
  /** He applied, or the club came to him. */
  kind: "applied" | "approach";
  date: string;
  /** Applications: the board answers on this day. */
  decideOn?: string;
  status: "pending" | "offered" | "rejected" | "declined" | "expired" | "taken";
  /** Offers: the last day to accept. */
  expires?: string;
}

export interface Job {
  clubId: string;
  candidacy: Candidacy;
  lead: JobLead | null;
}

function label(chance: number): JobLabel {
  return chance >= 0.65 ? "Strong candidate" : chance >= 0.35 ? "In the running" : chance >= 0.12 ? "Outside chance" : "No chance";
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/** Trophies a club won in a season: its league title, cups and European trophies. */
function trophies(world: GameWorld, season: string, clubId: string): { titles: number; cups: number } {
  const rec = world.history.find((h) => h.season === season);
  if (!rec) return { titles: 0, cups: 0 };
  return {
    titles: Object.values(rec.champions).filter((c) => c === clubId).length,
    cups: Object.values(rec.cups ?? {}).filter((c) => c === clubId).length,
  };
}

/** The user's track record as ability points over the game's average, and a line describing it. */
export function trackRecord(world: GameWorld): { points: number; line: string | null } {
  const t = CAREER_TUNING;
  const m = userManager(world);
  if (!m) return { points: 0, line: null };
  const last = (m.seasons ?? []).slice(-2);
  const parts: { gap: number; w: number }[] = last.map((s, i) => ({ gap: (s.expected - s.pos) / s.n, w: i === last.length - 1 ? 1 : t.olderSeason }));
  // The season in progress, at his current club.
  const club = m.clubId ? world.clubs[m.clubId] : null;
  if (club?.board?.expected) {
    const table = tableFor(world, club.leagueId);
    const i = table.findIndex((r) => r.clubId === club.id);
    const games = gamesIn(world, club.leagueId, table.length);
    if (i >= 0 && table[i].played >= t.partialFrom && games > 0) {
      parts.push({ gap: (club.board.expected - (i + 1)) / table.length, w: t.currentSeason * Math.min(1, table[i].played / games) });
    }
  }
  const w = parts.reduce((s, p) => s + p.w, 0);
  const perf = w > 0 ? Math.max(-t.perfCap, Math.min(t.perfCap, t.perfPerGap * parts.reduce((s, p) => s + p.gap * p.w, 0) / w)) : 0;
  let won = 0;
  for (const s of last) {
    const tr = trophies(world, s.season, s.clubId);
    won += tr.titles * t.title + tr.cups * t.cup;
  }
  won = Math.min(t.trophyCap, won);
  const line = last.length
    ? last.map((s) => `${ordinal(s.pos)} with ${world.clubs[s.clubId]?.shortName ?? "a club"} (target ${ordinal(s.expected)})`).join(", then ")
    : null;
  return { points: perf + won, line };
}

/** The managers a club could hire instead of the user: free agents who suit it, and managers of
 *  clubs well below it. */
function rivals(world: GameWorld, club: Club): { m: Manager; score: number }[] {
  const t = MANAGER_TUNING;
  const date = world.meta.date;
  return Object.values(world.managers ?? {})
    .filter((m) => !m.retired && !m.user && suits(m, club, date) && (!m.clubId
      || (m.clubId !== club.id && world.clubs[m.clubId] && world.clubs[m.clubId].reputation + t.poachGap <= club.reputation)))
    .map((m) => ({ m, score: candidateBase(world, m, club) - (m.clubId ? 2 : 0) }))
    .sort((a, b) => b.score - a.score);
}

/** How the user's chances look at a club, and why. */
export function candidacy(world: GameWorld, clubId: string): Candidacy {
  const t = CAREER_TUNING;
  const club = world.clubs[clubId];
  const m = userManager(world);
  const floor = club ? club.reputation - MANAGER_TUNING.clubReach : 0;
  if (!m || !club) return { chance: 0, label: "No chance", reason: "", rival: null, you: { ability: MANAGER_TUNING.abilityMean, reputation: 0 }, needs: floor };
  const record = trackRecord(world);
  const you = { ability: Math.round(userAbilityRaw(m, record.points)), reputation: m.reputation };
  const mine = candidateBase(world, m, club, userAbilityRaw(m, record.points));
  const best = rivals(world, club)[0] ?? null;
  if (m.reputation < floor) {
    return { chance: 0.02, label: "No chance", reason: `They want a bigger name: your reputation is ${m.reputation}, they look for ${floor} or more.`, rival: best?.m ?? null, you, needs: floor };
  }
  const margin = best ? mine - best.score : 6;
  const chance = 1 / (1 + Math.exp(-margin / t.marginScale));
  let reason: string;
  if (best && margin < -4) reason = `${best.m.name} (reputation ${best.m.reputation}) is available and the stronger candidate.`;
  else if (record.points >= 4 && record.line) reason = `Your results make you a serious option: ${record.line}.`;
  else if (record.points <= -4 && record.line) reason = `Your recent results count against you: ${record.line}.`;
  else if (best && margin < 0) reason = `Close: ${best.m.name} is slightly ahead of you.`;
  else reason = best ? `You're ahead of the other names available, such as ${best.m.name}.` : "There's no one better available.";
  return { chance, label: label(chance), reason, rival: best?.m ?? null, you, needs: floor };
}

/** The user's ability as boards see it: where he started (the game's average for a manager he
 *  made up, the real man's own when he plays as him) plus his track record. */
export function userAbility(world: GameWorld): number {
  const m = userManager(world);
  return Math.round(m ? userAbilityRaw(m, trackRecord(world).points) : MANAGER_TUNING.abilityMean);
}

function userAbilityRaw(m: Manager, points: number): number {
  return Math.max(30, Math.min(99, (m.ability ?? MANAGER_TUNING.abilityMean) + points));
}

/** The open jobs (caretakers in charge), best chances first, and the jobs that may open soon. */
export function jobMarket(world: GameWorld): { open: Job[]; shaky: Job[] } {
  const me = userManager(world);
  if (!me || world.meta.sacked) return { open: [], shaky: [] };
  const leads = world.jobLeads ?? [];
  const leadOf = (id: string) => [...leads].reverse().find((l) => l.clubId === id) ?? null;
  const open: Job[] = [];
  const shaky: Job[] = [];
  for (const league of playedLeagues(world)) {
    const table = tableFor(world, league.id);
    table.forEach((row) => {
      const club = world.clubs[row.clubId];
      if (!club || club.id === world.meta.userClubId) return;
      if (club.vacancy && !club.managerId) {
        open.push({ clubId: club.id, candidacy: candidacy(world, club.id), lead: leadOf(club.id) });
      } else if (club.managerId && row.played >= MANAGER_TUNING.minPlayed && row.played < gamesIn(world, league.id, table.length)) {
        const m = managerOf(world, club.id);
        const risk = m ? boardRisk(world, club, m, world.meta.date, undefined, { quick: true }).hazard : 0;
        if (risk >= CAREER_TUNING.shakyRisk) shaky.push({ clubId: club.id, candidacy: candidacy(world, club.id), lead: null });
      }
    });
  }
  const order = (a: Job, b: Job) => world.clubs[b.clubId].reputation - world.clubs[a.clubId].reputation;
  return { open: open.sort(order), shaky: shaky.sort(order).slice(0, 8) };
}

/** Offers open to the user right now (from applications or approaches). */
export function jobOffersOpen(world: GameWorld): JobLead[] {
  return (world.jobLeads ?? []).filter((l) => l.status === "offered" && (!l.expires || l.expires >= world.meta.date));
}

/** The user applies for a vacancy. */
export function applyForJob(world: GameWorld, clubId: string): { ok: boolean; text: string } {
  const club = world.clubs[clubId];
  const date = world.meta.date;
  if (!userManager(world) || world.meta.sacked) return { ok: false, text: "You can't apply for jobs right now." };
  if (!club || clubId === world.meta.userClubId) return { ok: false, text: "That isn't a job you can apply for." };
  if (!club.vacancy || club.managerId) return { ok: false, text: `${club.name} have a manager.` };
  const leads = (world.jobLeads ??= []);
  if (leads.some((l) => l.clubId === clubId && l.date >= club.vacancy!.since && l.status !== "expired")) {
    return { ok: false, text: `You've already been in touch with ${club.name} about this job.` };
  }
  const decideOn = addDays(date, CAREER_TUNING.answerDays);
  leads.push({ clubId, kind: "applied", date, decideOn, status: "pending" });
  // The board holds the job open for its interviews.
  if (club.vacancy.fillOn <= decideOn) club.vacancy.fillOn = addDays(decideOn, 1);
  trimLeads(world);
  return { ok: true, text: `You've applied to ${club.name}. The board will answer by ${decideOn}.` };
}

/** The user accepts or turns down an offer. */
export function answerJob(world: GameWorld, clubId: string, accept: boolean): { ok: boolean; text: string } {
  const lead = jobOffersOpen(world).find((l) => l.clubId === clubId);
  const club = world.clubs[clubId];
  if (!lead || !club) return { ok: false, text: "That offer is no longer open." };
  const date = world.meta.date;
  if (!accept) {
    lead.status = "declined";
    // The club moves on to its next choice.
    if (club.vacancy) club.vacancy.fillOn = addDays(date, 1);
    return { ok: true, text: `You've turned down ${club.name}.` };
  }
  const m = userManager(world)!;
  const old = world.clubs[world.meta.userClubId];
  // Your new club buys out your contract.
  payCompensation(club, old, poachFee(m, date));
  closeSpell(m, old.id, date, "poached");
  old.managerId = null;
  old.managerName = null;
  delete old.managerPull;
  const rng = createRng(hashSeed(world.meta.seed, "left", old.id, date));
  old.vacancy = { since: date, fillOn: vacancyFill(rng, date, false), approached: true };
  logMove(world, { date, season: world.meta.season, clubId: old.id, outId: m.id, inId: null, how: "poached" });
  moveUserTo(world, club, old, date);
  lead.status = "taken";
  for (const l of world.jobLeads ?? []) if (l !== lead && (l.status === "pending" || l.status === "offered")) l.status = "expired";
  return { ok: true, text: `You are the new manager of ${club.name}.` };
}

function trimLeads(world: GameWorld): void {
  const leads = world.jobLeads ?? [];
  if (leads.length > 40) leads.splice(0, leads.length - 40);
}

/**
 * Every day, before the boards act: applications answered, offers running out, clubs about to
 * appoint asking the user first, and notices of new vacancies worth a look. Returns how many
 * offers reached the user today (the game stops for them).
 */
export function careersDay(world: GameWorld, date: string): number {
  const me = userManager(world);
  const leads = world.jobLeads ?? [];
  if (!me) return 0;
  if (world.meta.sacked) {
    for (const l of leads) if (l.status === "pending" || l.status === "offered") l.status = "expired";
    return 0;
  }
  const t = CAREER_TUNING;
  let offers = 0;
  for (const l of leads) {
    const club = world.clubs[l.clubId];
    if (l.status === "pending" && l.decideOn && l.decideOn <= date) {
      if (!club || club.managerId || !club.vacancy) {
        l.status = "expired";
        continue;
      }
      const c = candidacy(world, l.clubId);
      if (next(createRng(hashSeed(world.meta.seed, "apply", l.clubId, date))) < c.chance) {
        l.status = "offered";
        l.expires = addDays(date, t.offerDays);
        club.vacancy.fillOn = addDays(l.expires, 1);
        offers++;
        postInbox(world, {
          key: `job-offer-${l.clubId}-${date}`, date, kind: "club",
          title: `${club.name} offer you the job`,
          body: `${club.name}'s board want you as their manager. The offer is open until ${l.expires}.`,
          playerIds: [], clubIds: [club.id], link: { to: "/jobs", label: "Answer them" },
        });
      } else {
        l.status = "rejected";
        postInbox(world, {
          key: `job-no-${l.clubId}-${date}`, date, kind: "club",
          title: `${club.name} turn you down`,
          body: `${club.name}'s board thanked you for your interest but are going another way. ${c.reason}`,
          playerIds: [], clubIds: [club.id], link: { to: "/jobs", label: "Other jobs" },
        });
      }
    } else if (l.status === "offered" && l.expires && l.expires < date) {
      l.status = "expired";
    }
  }

  const userClub = world.clubs[world.meta.userClubId];
  const summer = !world.fixtures.some((f) => f.result) || world.fixtures.every((f) => f.result);
  for (const club of Object.values(world.clubs)) {
    const v = club.vacancy;
    if (!v || club.managerId || club.id === userClub?.id) continue;
    // New vacancy: a notice when it's a job worth a look and still open after today (most boards
    // have their man lined up within a day or two).
    if (daysBetween(v.since, date) <= 1 && v.fillOn > date && club.reputation >= (userClub?.reputation ?? 0) - t.noticeBelow) {
      const c = candidacy(world, club.id);
      if (c.label === "Strong candidate" || c.label === "In the running") {
        postInbox(world, {
          key: `job-open-${club.id}-${v.since}`, date, kind: "club",
          title: `${club.name} are looking for a manager`,
          body: `${club.name} have a caretaker in charge. You're ${c.label === "Strong candidate" ? "a strong candidate" : "in the running"}: ${c.reason}`,
          playerIds: [], clubIds: [club.id], link: { to: "/jobs", label: "See the job" },
        });
      }
    }
    // About to appoint: a bigger club asks the user first if he's its best option.
    if (v.fillOn <= date && !v.approached && userClub && club.reputation >= userClub.reputation + t.approachStep) {
      v.approached = true;
      const rng = createRng(hashSeed(world.meta.seed, "approach", club.id, date));
      if (!summer && next(rng) >= MANAGER_TUNING.poachMidSeason) continue;
      const c = candidacy(world, club.id);
      if (c.chance < 0.5 || leads.some((l) => l.clubId === club.id && l.date >= v.since)) continue;
      const expires = addDays(date, t.offerDays);
      (world.jobLeads ??= []).push({ clubId: club.id, kind: "approach", date, status: "offered", expires });
      v.fillOn = addDays(expires, 1);
      offers++;
      postInbox(world, {
        key: `job-approach-${club.id}-${date}`, date, kind: "club",
        title: `${club.name} want you as their manager`,
        body: `${club.name} have asked for permission to speak to you. ${c.reason} The offer is open until ${expires}.`,
        playerIds: [], clubIds: [club.id], link: { to: "/jobs", label: "Answer them" },
      });
    }
  }
  trimLeads(world);
  return offers;
}

/** The manager in charge of a club now (for the jobs screen). */
export function inCharge(world: GameWorld, clubId: string): Manager | null {
  return managerOf(world, clubId);
}

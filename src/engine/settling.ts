/**
 * Surprise seasons: how well a club's signings settle, and the mood around a club.
 *
 * Real tables don't follow the money. From 2012/13 to 2025/26, a top-five-league club
 * finished 8 or more places above its squad-value rank in 4.6% of seasons and 8 or more
 * below it in 5.1% (Leicester 2015/16 and Sunderland 2025/26 one way; Monaco 2018/19,
 * Tottenham and Manchester United 2024/25 the other). See docs/January Transfers and
 * Surprise Seasons Report.md.
 *
 * Two hidden things make that happen here:
 *
 * - **Settling in.** Every signing gets a hidden fit at his new club for the rest of the
 *   season: a hit plays above his rating, a flop below it. Part of the fit is shared by the
 *   whole window (the club's recruitment that summer was sharp or poor), so a window can
 *   go well or badly as a whole. That is what lifts a promoted side to Europe or drags a
 *   big club into a relegation fight.
 * - **Spirit.** A smaller club-wide swing per season: the manager, the dressing room, luck.
 * - **Recruitment quality.** A hidden, slowly changing trait per club that tilts every
 *   window and its spirit. It starts from the club's real track record (Brighton and
 *   Brentford get more from their money than Chelsea or Manchester United) and drifts each
 *   season, as staff and owners change. Real over-performance carries over only weakly
 *   (correlation 0.15 from one season to the next), so the tilt is a nudge, not a fate.
 *   The user's club has none: the user makes its signings.
 *
 * Both are fixed rolls from the save's seed, so a save always plays out the same way, and
 * both stay hidden: the player page only says how a signing is settling once he has
 * played a few matches.
 */
import { ordinal, postNews, tableFor } from "./news";
import { managerForm } from "./managers";
import { RECRUITMENT_RECORD } from "./recruitment-record";
import { createRng, hashSeed, normal } from "./rng";
import type { Club, Player } from "./types";
import type { GameWorld } from "./world";
import { playedLeagues } from "./world";

export const SETTLE_TUNING = {
  /** Spread of one signing's fit, as a share of his ability in matches (0.07 = 7%). Tuned so
   * tables stray from squad value about as often as real ones (see the report). */
  signingSd: 0.07,
  /** Share of a signing's fit that comes from the club's whole window (0 to 1). */
  windowShare: 0.5,
  /** Spread of a club's spirit for a season. It was 0.02 before managers: the manager's ability
   *  (managers.ts) now carries part of it, so the total stays the same. */
  spiritSd: 0.015,
  /** Neither effect goes beyond this. */
  maxFit: 0.12,
  maxSpirit: 0.04,
  /** How much of a window's quality, and of a club's spirit, comes from its recruitment trait. */
  recruitmentWeight: 0.6,
  spiritWeight: 0.4,
  /** The trait at the start: the real track record (places a season) divided by this, plus noise. */
  recordScale: 3.8,
  recordMax: 1.5,
  recordNoise: 0.6,
  /** Share of the trait kept from one season to the next (the rest is new). */
  recruitmentMemory: 0.7,
  /** League appearances before the player page says how a signing is settling. */
  revealApps: 5,
  /** Places above or below its squad-value rank that make a club's season a story. */
  storyGap: 7,
  /** Days the stories are written (month-day): after the autumn and the winter. */
  storyDays: ["11-20", "02-20"],
};

function seededNormal(...parts: (string | number)[]): number {
  return normal(createRng(hashSeed(...parts)));
}

const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));

/** Which window a date falls in, as a label: "2026-summer" or "2027-winter". */
function windowLabel(date: string): string {
  const m = Number(date.slice(5, 7));
  return m <= 5 ? `${date.slice(0, 4)}-winter` : `${date.slice(0, 4)}-summer`;
}

/** The club's recruitment trait (0 for the user's club, whose signings are the user's own). */
export function recruitmentOf(world: GameWorld, clubId: string): number {
  if (clubId === world.meta.userClubId) return 0;
  return world.clubs[clubId]?.recruitment ?? 0;
}

/** Give every club its starting recruitment trait, from its real record. */
export function initRecruitment(world: GameWorld): void {
  const t = SETTLE_TUNING;
  for (const club of Object.values(world.clubs)) {
    const record = RECRUITMENT_RECORD[club.id];
    const prior = record === undefined ? 0 : Math.max(-t.recordMax, Math.min(t.recordMax, record / t.recordScale));
    const noise = record === undefined ? 1 : t.recordNoise;
    club.recruitment = prior + noise * seededNormal(world.meta.seed, "recruitment", club.id);
  }
}

/** Season end: the trait drifts (new staff, new owners). */
export function driftRecruitment(world: GameWorld): void {
  const m = SETTLE_TUNING.recruitmentMemory;
  for (const club of Object.values(world.clubs)) {
    const r = club.recruitment ?? 0;
    club.recruitment = m * r + Math.sqrt(1 - m * m) * seededNormal(world.meta.seed, "drift", club.id, world.meta.season);
  }
}

/** How sharp a club's recruitment was in one window: its trait plus a hidden roll. */
export function windowQuality(world: GameWorld, clubId: string, date: string): number {
  const a = SETTLE_TUNING.recruitmentWeight;
  return a * recruitmentOf(world, clubId) + Math.sqrt(1 - a * a) * seededNormal(world.meta.seed, "window", clubId, windowLabel(date));
}

/** Give a new arrival his hidden fit at the club, for the rest of the season. */
export function settleSigning(world: GameWorld, p: Player, club: Club, until: string): void {
  const t = SETTLE_TUNING;
  const shared = windowQuality(world, club.id, world.meta.date);
  const own = seededNormal(world.meta.seed, "settle", p.id, club.id, world.meta.date);
  const z = Math.sqrt(t.windowShare) * shared + Math.sqrt(1 - t.windowShare) * own;
  p.settle = { clubId: club.id, fit: clamp(t.signingSd * z, t.maxFit), until };
}

/** The club's spirit this season, as a share of ability (e.g. +0.01). */
export function clubSpirit(world: GameWorld, clubId: string): number {
  const b = SETTLE_TUNING.spiritWeight;
  const z = b * recruitmentOf(world, clubId) + Math.sqrt(1 - b * b) * seededNormal(world.meta.seed, "spirit", clubId, world.meta.season);
  return clamp(SETTLE_TUNING.spiritSd * z, SETTLE_TUNING.maxSpirit);
}

/** A signing's fit, while it still applies (same club, before it runs out). */
export function signingFit(p: Player, date: string): number {
  const s = p.settle;
  return s && s.clubId === p.clubId && date <= s.until ? s.fit : 0;
}

/** Multiplier on a player's attributes in a match: 1 + fit + spirit + the manager (ability and
 *  system fit), less any sharpness still missing after a long injury. */
export function matchForm(world: GameWorld, p: Player, date: string): number {
  return (p.seasonForm ?? 1) + signingFit(p, date) + (p.clubId ? clubSpirit(world, p.clubId) : 0) + managerForm(world, p)
    - (100 - (p.sharpness ?? 100)) / 100;
}

/** What the player page says about a recent signing, once he has played enough. */
export function settlingNote(p: Player, date: string, leagueApps: number): string | null {
  const fit = signingFit(p, date);
  if (!p.settle || p.settle.clubId !== p.clubId || date > p.settle.until || leagueApps < SETTLE_TUNING.revealApps) return null;
  if (fit >= 0.05) return "Has hit the ground running since joining.";
  if (fit >= 0.015) return "Has settled in well.";
  if (fit > -0.015) return "Settling in as expected.";
  if (fit > -0.05) return "Taking time to settle.";
  return "Struggling to adapt to his new club.";
}

/** "the Premier League", "the Bundesliga", but plain "LaLiga", "Serie A", "Ligue 1". */
function leagueName(name: string): string {
  return /League|Bundesliga|Championship/.test(name) ? `the ${name}` : name;
}

/**
 * Mid-season stories about the season's surprises: clubs far above or below where their
 * squad's value says they should be, and the signings behind it. Every big surprise in
 * the user's league gets a story (at most three); elsewhere only the biggest one.
 */
export function surpriseStories(world: GameWorld, date: string): void {
  if (!SETTLE_TUNING.storyDays.includes(date.slice(5))) return;
  const user = world.clubs[world.meta.userClubId];
  for (const league of playedLeagues(world).filter((l) => l.tier === 1)) {
    const table = tableFor(world, league.id);
    if (!table.length || Math.min(...table.map((r) => r.played)) < 10) continue;
    const value = new Map<string, number>();
    const signings = new Map<string, Player[]>();
    for (const p of Object.values(world.players)) {
      if (!p.clubId || p.retired || !league.clubIds.includes(p.clubId)) continue;
      value.set(p.clubId, (value.get(p.clubId) ?? 0) + p.value);
      if (p.settle && p.settle.clubId === p.clubId && date <= p.settle.until) {
        const l = signings.get(p.clubId) ?? [];
        l.push(p);
        signings.set(p.clubId, l);
      }
    }
    const byValue = [...league.clubIds].sort((a, b) => (value.get(b) ?? 0) - (value.get(a) ?? 0));
    const n = table.length;
    const mine = league.id === user?.leagueId;
    const cases = table
      .map((row, i) => ({ row, pos: i + 1, rank: byValue.indexOf(row.clubId) + 1 }))
      .filter((c) => Math.abs(c.rank - c.pos) >= SETTLE_TUNING.storyGap || (c.row.clubId === user?.id && Math.abs(c.rank - c.pos) >= SETTLE_TUNING.storyGap - 2))
      .sort((a, b) => Math.abs(b.rank - b.pos) - Math.abs(a.rank - a.pos))
      .slice(0, mine ? 3 : 1);
    const where = leagueName(league.name);
    for (const { row, pos, rank } of cases) {
      const club = world.clubs[row.clubId];
      const sorted = [...(signings.get(club.id) ?? [])].sort((a, b) => signingFit(b, date) - signingFit(a, date));
      const importance = club.id === user?.id ? 3 : mine ? 2 : 1;
      if (rank > pos) {
        const star = sorted.find((p) => signingFit(p, date) >= 0.02);
        const aim = pos <= 4 ? "are pushing for the Champions League places" : pos <= 7 ? "are pushing for Europe" : "are well clear of trouble";
        postNews(world, {
          date, category: "club", importance,
          headline: star ? `${club.shortName}'s recruitment is paying off: ${ordinal(pos)} in ${where}` : `${club.shortName} punching above their weight in ${ordinal(pos)}`,
          body: `${club.name} have only the ${ordinal(rank)} most valuable squad in ${where}, yet sit ${ordinal(pos)} on ${row.points} points and ${aim}.` +
            (star ? ` ${star.name} has been a revelation since arriving.` : " The whole squad is playing above itself."),
          clubIds: [club.id], playerIds: star ? [star.id] : [],
        });
      } else {
        const flop = [...sorted].reverse().find((p) => signingFit(p, date) <= -0.02);
        const trouble = pos > n - (league.relegation.length || 3) ? "in the relegation places" : pos > n - 6 ? "in a relegation battle" : "stuck in the bottom half";
        postNews(world, {
          date, category: "club", importance,
          headline: flop ? `${club.shortName} ${trouble}: questions over the club's signings` : `${club.shortName} ${trouble} despite their spending power`,
          body: `With the ${ordinal(rank)} most valuable squad in ${where}, ${club.name} should be far higher than ${ordinal(pos)}.` +
            (flop ? ` ${flop.name} has struggled to settle, and the club's recruitment is under scrutiny.` : " Nothing is clicking for a squad this expensive."),
          clubIds: [club.id], playerIds: flop ? [flop.id] : [],
        });
      }
    }
  }
}

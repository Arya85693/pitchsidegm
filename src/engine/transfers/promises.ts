/**
 * Playing-time promises made in contract talks (negotiation.ts).
 *
 * A player promised a starting place expects to start at least half his club's league
 * matches that season; one promised regular football expects to play in a third of them.
 * Matches he missed injured don't count. Once eight matches can be judged, a promise not kept
 * is broken: his morale falls hard and he becomes unsettled. Promises last for the season
 * they were made in.
 */
import { postNews } from "../news";
import type { Player } from "../types";
import type { GameWorld } from "../world";

export const PROMISE_TUNING = {
  /** Share of the club's league matches he must start (starter) or play in (rotation). */
  starterShare: 0.5,
  rotationShare: 0.33,
  /** Matches before a promise is judged. */
  judgeAfter: 8,
  moraleHit: 20,
};

function injuredOn(p: Player, date: string): boolean {
  for (const r of p.medical?.log ?? []) {
    const until = new Date(Date.parse(r.from) + r.days * 86_400_000).toISOString().slice(0, 10);
    if (r.from <= date && date < until) return true;
  }
  return false;
}

/** How a promise is going: matches that count, and his starts and appearances in the league. */
export function promiseProgress(world: GameWorld, p: Player): { matches: number; starts: number; apps: number; needed: number } | null {
  const pr = p.promise;
  if (!pr || pr.season !== world.meta.season || p.clubId !== pr.clubId) return null;
  const league = world.clubs[pr.clubId]?.leagueId;
  let matches = 0;
  for (const f of world.fixtures) {
    if (!f.result || f.competitionId !== league || f.date < pr.from) continue;
    if (f.homeId !== pr.clubId && f.awayId !== pr.clubId) continue;
    if (!injuredOn(p, f.date)) matches++;
  }
  const st = p.stats.find((s) => s.season === world.meta.season && s.clubId === pr.clubId && s.competitionId === league);
  const share = pr.role === "starter" ? PROMISE_TUNING.starterShare : PROMISE_TUNING.rotationShare;
  return { matches, starts: st?.starts ?? 0, apps: st?.apps ?? 0, needed: Math.ceil(matches * share) };
}

/** Weekly: break promises that aren't being kept, and forget last season's. */
export function checkPromises(world: GameWorld, date = world.meta.date): void {
  const t = PROMISE_TUNING;
  for (const p of Object.values(world.players)) {
    const pr = p.promise;
    if (!pr) continue;
    if (pr.season !== world.meta.season || p.clubId !== pr.clubId || p.retired) {
      p.promise = null;
      continue;
    }
    if (pr.broken) continue;
    const g = promiseProgress(world, p);
    if (!g || g.matches < t.judgeAfter) continue;
    const got = pr.role === "starter" ? g.starts : g.apps;
    if (got >= g.needed) continue;
    pr.broken = true;
    p.morale = Math.max(0, p.morale - t.moraleHit);
    if (p.transferStatus === "none") {
      p.transferStatus = "unsettled";
      p.statusReason = pr.role === "starter" ? "Was promised a starting place" : "Was promised regular football";
    }
    if (pr.clubId === world.meta.userClubId) {
      postNews(world, {
        date, category: "club",
        headline: `${p.name} says you broke your promise`,
        body: `${p.name} was promised ${pr.role === "starter" ? "a starting place" : "regular football"} but has ${pr.role === "starter" ? `started ${g.starts}` : `played in ${g.apps}`} of ${g.matches} league matches he was fit for. He is unhappy.`,
        clubIds: [pr.clubId], playerIds: [p.id], importance: 3,
      });
    }
  }
}

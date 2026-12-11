/**
 * Morale from playing time (Phase 7).
 *
 * Results already move the morale of everyone who played (season.ts). This adds the
 * other half: players who expect to play and don't. A squad's best 13 fit players
 * expect minutes; when one of them sits out a whole match their morale drops, faster
 * for ambitious players. Everyone else drifts gently back towards content (60), so a
 * run of results moves morale for a while rather than for ever. When morale falls very low, an ambitious player becomes unsettled,
 * which Phase 9 turns into transfer requests.
 */
import { overall } from "./ratings";
import type { Player } from "./types";

export const MORALE_TUNING = {
  /** How many of the best fit players in a squad expect to feature each match. */
  expectedPlayers: 13,
  /** Morale lost by an expected player left out: base plus ambition (1 to 20) / 20. */
  benchedBase: 0.5,
  /** Morale moves this far towards `content` each match for everyone else. */
  drift: 1,
  content: 60,
  /** At or below this morale, a player with ambition at or above `unsettledAmbition` is unsettled. */
  unsettledBelow: 25,
  unsettledAmbition: 12,
  /** An unsettled player settles again once morale climbs back above this. */
  settledAbove: 45,
};

export function playingTimeMorale(squad: Player[], featured: Set<string>, available: (p: Player) => boolean): void {
  const t = MORALE_TUNING;
  const fit = squad.filter(available).sort((a, b) => overall(b) - overall(a));
  const expect = new Set(fit.slice(0, t.expectedPlayers).map((p) => p.id));
  for (const p of squad) {
    // A dual-registered teenager plays for the academy when left out, so he isn't upset.
    if (expect.has(p.id) && !featured.has(p.id) && !p.dual) {
      p.morale = Math.max(0, p.morale - (t.benchedBase + p.personality.ambition / 20));
    } else if (p.morale < t.content) {
      p.morale = Math.min(t.content, p.morale + t.drift);
    } else if (p.morale > t.content) {
      p.morale = Math.max(t.content, p.morale - t.drift);
    }
    p.morale = Math.round(p.morale * 10) / 10;
    if (p.transferStatus === "none" && p.morale <= t.unsettledBelow && p.personality.ambition >= t.unsettledAmbition) {
      p.transferStatus = "unsettled";
    } else if (p.transferStatus === "unsettled" && p.morale > t.settledAbove) {
      p.transferStatus = "none";
    }
  }
}

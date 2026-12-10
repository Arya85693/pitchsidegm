/**
 * Phase 9: the relegation exodus.
 *
 * When Juventus were sent down in 2006, the squad split. Buffon, Del Piero, Nedvěd and
 * Trezeguet stayed: club legends, loyal, settled. Cannavaro, Zambrotta, Thuram, Emerson
 * and Ibrahimović left for Real Madrid, Barcelona and Inter: ambitious players in their
 * prime who could walk into any top side.
 *
 * `relegationExodus` gives every player at a relegated club a chance of asking to
 * leave, built from the same ingredients:
 *
 *   + ability well above second-tier level (they have offers)
 *   + ambition
 *   + a recent arrival (no roots, and often a relegation release clause)
 *   + still in their prime
 *   − loyalty
 *   − academy graduate, long service, captaincy (the legends)
 *   − near the end of their career
 *
 * Leavers hand in transfer requests, so they become cheaper and computer clubs chase
 * them. Stayers are announced as pledging their future to the club.
 *
 * Relegation itself arrives with the lower divisions in Phase 12, which calls this.
 */
import { ageOn, overall } from "../ratings";
import { createRng, hashSeed, next } from "../rng";
import type { Player } from "../types";
import type { GameWorld } from "../world";
import { pushNews } from "./market";

export const EXODUS_TUNING = {
  base: 0.15,
  perOverallAbove70: 0.035,
  perAmbition: 0.03,
  perLoyalty: -0.035,
  recentSigning: 0.25, // joined within two years
  academy: -0.35,
  longService: -0.25,  // six years or more
  captain: -0.15,
  veteran: -0.2,       // 32 or older
  max: 0.95,
};

export function leaveChance(p: Player, onDate: string): number {
  const t = EXODUS_TUNING;
  const years = (Date.parse(onDate) - Date.parse(p.joined)) / (365.25 * 86_400_000);
  const age = ageOn(p.birthDate, onDate);
  let c = t.base;
  c += t.perOverallAbove70 * (overall(p) - 70);
  c += t.perAmbition * (p.personality.ambition - 10);
  c += t.perLoyalty * (p.personality.loyalty - 10);
  if (years < 2) c += t.recentSigning;
  if (p.academy) c += t.academy;
  if (years >= 6) c += t.longService;
  if (p.captain) c += t.captain;
  if (age >= 32) c += t.veteran;
  return Math.max(0, Math.min(t.max, c));
}

export interface ExodusReport {
  clubId: string;
  leaving: string[];
  staying: string[];
}

export function relegationExodus(world: GameWorld, clubId: string): ExodusReport {
  const club = world.clubs[clubId];
  const rng = createRng(hashSeed(world.meta.seed, "exodus", clubId, world.meta.season));
  const date = world.meta.date;
  const squad = Object.values(world.players).filter((p) => p.clubId === clubId && !p.retired && !p.loanFrom);
  const leaving: Player[] = [];
  const staying: Player[] = [];
  for (const p of squad) {
    if (next(rng) < leaveChance(p, date)) {
      p.transferStatus = "requested";
      p.statusReason = "Wants to leave after relegation";
      p.morale = Math.min(p.morale, 35);
      leaving.push(p);
    } else {
      staying.push(p);
    }
  }
  const byOvr = (a: Player, b: Player) => overall(b) - overall(a);
  leaving.sort(byOvr);
  // The stayers worth a headline: the best of those who could have gone.
  const loyal = staying.filter((p) => overall(p) >= 72).sort(byOvr);
  for (const p of loyal) p.morale = Math.min(100, p.morale + 5);

  if (leaving.length) {
    pushNews(world, {
      date,
      category: "transfers",
      headline: `Exodus at ${club.shortName} after relegation`,
      body: `${leaving.slice(0, 6).map((p) => p.name).join(", ")}${leaving.length > 6 ? ` and ${leaving.length - 6} more` : ""} have asked to leave following relegation.`,
      clubIds: [clubId],
      playerIds: leaving.map((p) => p.id),
      importance: clubId === world.meta.userClubId ? 3 : 2,
    });
  }
  if (loyal.length) {
    pushNews(world, {
      date,
      category: "club",
      headline: `${loyal[0].name} pledges future to ${club.shortName}`,
      body: `${loyal.slice(0, 5).map((p) => p.name).join(", ")} will stay and fight for promotion.`,
      clubIds: [clubId],
      playerIds: loyal.slice(0, 5).map((p) => p.id),
      importance: 2,
    });
  }
  return { clubId, leaving: leaving.map((p) => p.id), staying: staying.map((p) => p.id) };
}

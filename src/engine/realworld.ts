/**
 * Phase 11: real-world events applied to a save.
 *
 * pipeline/feed.py reads football RSS feeds and publishes events to
 * public/data/events.json. Every save reads that file and applies each event once,
 * when the save's date reaches the event's date:
 *
 *   hard events (two or more outlets) apply in full:
 *     points_deduction  → the club's points adjustment for the current season
 *     transfer_ban      → no signings for `windows` transfer windows
 *     fine              → the money leaves the club's bank balance
 *     takeover          → a richer owner: owner wealth +1 and a cash injection
 *     manager_sacked    → the manager's name is cleared
 *     manager_appointed → news only (the feed does not reliably carry the name)
 *   soft events (rumours) only nudge: the player's morale dips, and an ambitious
 *   player linked with a bigger club by a reliable outlet becomes unsettled.
 *
 * Events dated on or before the save's world snapshot are skipped: the snapshot
 * already contains them. So are events from an earlier season than the save's date: a
 * save that has moved on (or a feed refreshed later) doesn't pick up old real news.
 *
 * The user's club is never punished for what the real club did: a points deduction,
 * transfer ban or fine there is reported, but in the save the club answers only to the
 * game's own financial rules (fairplay.ts), which judge how the user ran it.
 */
import { pull } from "./legacy";
import { addDays } from "./calendar";
import { FINANCE_TUNING } from "./finance";
import { postNews } from "./news";
import type { NewsItem } from "./types";
import type { GameWorld } from "./world";

export type RealEventType =
  | "points_deduction" | "transfer_ban" | "fine" | "takeover"
  | "manager_sacked" | "manager_appointed" | "rumour";

export interface RealEventSource {
  name: string;
  url: string;
  tier: number;
  title: string;
  date: string;
}

export interface RealEvent {
  id: string;
  type: RealEventType;
  kind: "hard" | "soft";
  clubId: string;
  date: string;
  playerId?: string;
  toClubId?: string;
  points?: number;
  amount?: number;
  windows?: number;
  headline: string;
  summary: string;
  sources: RealEventSource[];
  /** Best tier among the outlets: 1 = most trusted. */
  reliability: number;
}

export interface EventFeed {
  version: string;
  generatedAt: string;
  worldVersion: string;
  events: RealEvent[];
}

export const REALWORLD_TUNING = {
  /** Hard events need this many different outlets (the pipeline checks too). */
  minOutlets: 2,
  /** Days a transfer ban lasts per window. */
  daysPerWindow: 183,
  /** Morale lost when linked with another club, by outlet tier 1, 2, 3. */
  rumourMorale: [6, 4, 2],
  /** A rumour unsettles a player with at least this ambition... */
  unsettleAmbition: 13,
  /** ...when the linked club's reputation is at least this much higher... */
  unsettleRepGap: 3,
  /** ...and the best outlet's tier is this or better. */
  unsettleTier: 2,
  /** Morale of a player the rumours unsettle, at most. */
  unsettledMorale: 38,
};

function outletCount(e: RealEvent): number {
  return new Set(e.sources.map((s) => s.name)).size;
}

function sourceLine(e: RealEvent): string {
  const names = [...new Set(e.sources.map((s) => s.name))];
  return `Reported by ${names.join(", ")}.`;
}

function money(n: number): string {
  return n >= 1e6 ? `€${(n / 1e6).toFixed(1)}M` : `€${Math.round(n / 1e3)}K`;
}

/** The football season (July to June) a date falls in, by the year it starts. */
function seasonOf(iso: string): number {
  const year = Number(iso.slice(0, 4));
  return Number(iso.slice(5, 7)) >= 7 ? year : year - 1;
}

/** The events this save should apply now. */
export function dueEvents(world: GameWorld, feed: EventFeed): RealEvent[] {
  const applied = new Set(world.appliedEvents ?? []);
  const season = seasonOf(world.meta.date);
  return feed.events
    .filter((e) =>
      !applied.has(e.id) &&
      e.date > world.meta.worldVersion &&
      e.date <= world.meta.date &&
      seasonOf(e.date) === season &&
      !!world.clubs[e.clubId] &&
      (e.kind !== "hard" || outletCount(e) >= REALWORLD_TUNING.minOutlets))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
}

/** Apply every due event once. Returns the events applied. */
export function applyRealEvents(world: GameWorld, feed: EventFeed | null | undefined): RealEvent[] {
  if (!feed) return [];
  world.appliedEvents ??= []; // saves made before Phase 11 don't have the list yet
  const due = dueEvents(world, feed);
  for (const e of due) {
    applyOne(world, e);
    world.appliedEvents.push(e.id);
  }
  return due;
}

function applyOne(world: GameWorld, e: RealEvent): void {
  const t = REALWORLD_TUNING;
  const club = world.clubs[e.clubId];
  const ours = club.id === world.meta.userClubId;
  const best = [...e.sources].sort((a, b) => a.tier - b.tier)[0];
  const news = (headline: string, effect: string, importance: NewsItem["importance"], playerIds: string[] = [], clubIds = [club.id]) =>
    postNews(world, {
      date: world.meta.date,
      category: "real-world",
      headline,
      body: [e.summary || e.headline, sourceLine(e), effect].filter(Boolean).join(" "),
      clubIds,
      playerIds,
      sourceUrl: best?.url,
      sourceName: best?.name,
      importance,
    });

  // The real club broke the rules, not the user: reported, but nothing changes in the save.
  if (ours && (e.type === "points_deduction" || e.type === "transfer_ban" || e.type === "fine")) {
    news(
      `Real world: ${club.name} sanctioned`,
      `This happened to the real club. In this save, ${club.shortName} answer only to the game's financial rules for how you run the club, so nothing changes.`,
      2,
    );
    return;
  }

  switch (e.type) {
    case "points_deduction": {
      const pts = e.points ?? 0;
      club.pointsAdjustment -= pts;
      news(`${club.name} deducted ${pts} points`, `In this save, ${club.shortName} lose ${pts} points from this season's table.`, 3);
      break;
    }
    case "transfer_ban": {
      const windows = e.windows ?? 1;
      const until = addDays(world.meta.date, windows * t.daysPerWindow);
      if (!club.transferBanUntil || club.transferBanUntil < until) club.transferBanUntil = until;
      news(
        `${club.name} handed a ${windows}-window transfer ban`,
        `In this save, ${club.shortName} cannot sign players until ${club.transferBanUntil}.`,
        ours ? 3 : 2,
      );
      break;
    }
    case "fine": {
      const amount = e.amount ?? 0;
      club.finances.balance -= amount;
      if (club.finances.ledger) club.finances.ledger.expenses.operating += amount;
      news(`${club.name} fined ${money(amount)}`, `In this save, the fine comes out of ${club.shortName}'s bank balance.`, ours ? 3 : 1);
      break;
    }
    case "takeover": {
      const f = club.finances;
      const wealth = Math.min(5, (f.ownerWealth ?? 2) + 1);
      f.ownerWealth = wealth;
      const injection = FINANCE_TUNING.ownerInvestment[wealth - 1];
      f.balance += injection;
      f.transferBudget += injection;
      if (f.ledger) f.ledger.income.owner += injection;
      news(
        `Takeover completed at ${club.name}`,
        injection > 0
          ? `In this save, the new owners put ${money(injection)} into the transfer budget straight away.`
          : `In this save, ${club.shortName}'s owners are now a little richer.`,
        ours ? 3 : 2,
      );
      break;
    }
    case "manager_sacked": {
      const old = club.managerName;
      // The user is the manager of their own club, whatever happens in real life.
      if (!ours) club.managerName = null;
      news(`${club.name} part company with ${old ?? "their manager"}`, ours ? "In this save, the real club's decision is reported but you stay in charge." : "", ours ? 3 : 2);
      break;
    }
    case "manager_appointed": {
      news(`${club.name} appoint a new manager`, ours ? "In this save, you stay in charge." : "", ours ? 2 : 1);
      break;
    }
    case "rumour": {
      const p = e.playerId ? world.players[e.playerId] : undefined;
      const to = e.toClubId ? world.clubs[e.toClubId] : undefined;
      if (!p || !to || p.retired || p.clubId === to.id) {
        // The player has moved on in this save, so the rumour means nothing here.
        break;
      }
      const tier = Math.min(3, Math.max(1, e.reliability));
      p.morale = Math.max(0, p.morale - t.rumourMorale[tier - 1]);
      const current = p.clubId ? world.clubs[p.clubId] : undefined;
      const unsettle =
        !!current &&
        p.transferStatus === "none" &&
        p.personality.ambition >= t.unsettleAmbition &&
        pull(to) >= pull(current) + t.unsettleRepGap &&
        tier <= t.unsettleTier;
      if (unsettle) {
        p.transferStatus = "unsettled";
        // Unsettled players are unhappy: low enough that the next good week doesn't
        // settle them again straight away (morale.ts settles a player above 45).
        p.morale = Math.min(p.morale, t.unsettledMorale);
      }
      const playerOurs = p.clubId === world.meta.userClubId;
      news(
        `Rumour: ${to.name} linked with ${p.name}`,
        unsettle
          ? `In this save, ${p.name} has been unsettled by the talk.`
          : `In this save, the talk has knocked ${p.name}'s morale a little.`,
        playerOurs ? 2 : 1,
        [p.id],
        [to.id, ...(p.clubId ? [p.clubId] : [])],
      );
      break;
    }
  }
}

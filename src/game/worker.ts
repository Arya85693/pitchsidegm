/**
 * The simulation worker: runs on a background thread so the page never freezes,
 * even while it simulates a whole season.
 */
/// <reference lib="webworker" />
import { deleteSave, writeWorld, loadWorld } from "../db/saves";
import { academyOverflow, dualRegister, initAcademies, promoteProspect, releaseProspect, sendToAcademy, setDual } from "../engine/academy";
import { engineSimulator } from "../engine/sim-adapter";
import { inboxDay, markRead } from "../engine/inbox";
import { initManagers, setManagerData, takeJob } from "../engine/managers";
import { recordStartingSquads } from "../engine/registration";
import { initInternational, setIntlData } from "../engine/international";
import { answerJob, applyForJob } from "../engine/careers";
import {
  newGame, playDay, seasonComplete, userMatchToday,
  type DayReport, type MatchSimulator, type SimulatedMatch,
} from "../engine/season";
import { exerciseOption } from "../engine/transfers/loans";
import { askBoard, moveBudget } from "../engine/budgets";
import { setIntensity, setPlan } from "../engine/training";
import { talkToPlayer, teamTalk } from "../engine/conversations";
import { answerPress } from "../engine/press";
import { bidFee, counterOffer, loanOffer, offerTerms, openLoanTalks, openTalks, walkAway } from "../engine/transfers/negotiation";
import { releasePlayer, renewContract, respondToOffer, setListed, userBid } from "../engine/transfers/market";
import { applyRealEvents, type EventFeed } from "../engine/realworld";
import { setNameData } from "../engine/names";
import type { WorldSnapshot } from "../engine/types";
import type { GameWorld } from "../engine/world";
import type { Envelope, Reply } from "./protocol";
import { trophiesWon } from "../engine/celebrations";

declare const self: DedicatedWorkerGlobalScope;

let world: GameWorld | null = null;
/** Results the user watched live, used instead of simulating those fixtures again. */
const watched = new Map<string, SimulatedMatch>();
const simulate: MatchSimulator = (ctx) => watched.get(ctx.fixture.id) ?? engineSimulator(ctx);

/** Real-world events (Phase 11), fetched from /data/events.json and refreshed every 30 minutes. */
let feed: EventFeed | null = null;
let feedFetchedAt = 0;
async function refreshFeed(): Promise<void> {
  if (Date.now() - feedFetchedAt < 30 * 60_000) return;
  feedFetchedAt = Date.now();
  try {
    const res = await fetch("/data/events.json", { cache: "no-cache" });
    if (res.ok) feed = (await res.json()) as EventFeed;
  } catch {
    // Offline or no feed yet: the game works without it.
  }
}
/** Name statistics for generated players (names.ts), fetched once. Without them, generated
 *  players take the names of real players of their nation. */
let namesLoaded = false;
async function loadNames(): Promise<void> {
  if (namesLoaded) return;
  namesLoaded = true;
  try {
    const res = await fetch("/data/names.json");
    if (res.ok) setNameData(await res.json());
  } catch {
    // Offline: generated players use real players' names.
  }
}
/** Real managers (managers.ts), fetched once. Without them every manager is made up. */
let managersLoaded = false;
async function loadManagers(): Promise<void> {
  if (managersLoaded) return;
  managersLoaded = true;
  try {
    const res = await fetch("/data/managers.json");
    if (res.ok) setManagerData(await res.json());
  } catch {
    // Offline: made-up managers.
  }
}
/** National teams and their fixtures (international.ts), fetched once. Without them there is no
 *  international football. */
let intlLoaded = false;
async function loadInternational(): Promise<void> {
  if (intlLoaded) return;
  intlLoaded = true;
  try {
    const res = await fetch("/data/international.json");
    if (res.ok) setIntlData(await res.json());
  } catch {
    // Offline: no international football.
  }
}
/** Wraps a stop condition so real events are applied at the start of every simulated day. */
const withEvents = (stop: (x: GameWorld) => boolean) => (x: GameWorld) => {
  applyRealEvents(x, feed);
  // Sacked: everything stops until the user picks his next job.
  return !!x.meta.sacked || stop(x);
};

/** Nothing is played while the user's academy is over its limit. */
function refuseAcademyOverflow(w: GameWorld): void {
  const over = academyOverflow(w);
  if (over) throw new Error(`Your academy has ${over.count} players and room for ${over.limit}: promote or release ${over.count - over.limit} before you play on.`);
}

function post(reply: Reply) {
  self.postMessage(reply);
}

/** Set by a "stop" command: a simulation in progress stops after the day it is playing. */
let stopRequested = false;
/** A simulation sends the screens the world so far at most this often (ms), and lets a "stop"
 *  in this often. Copying a big world to the page takes about half a second, so the gap is also
 *  at least six times the last copy: the updates cost the simulation about 15% at most. */
const SNAPSHOT_MIN = 2000;
const SNAPSHOT_COST = 6;
const YIELD_EVERY = 100;
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * `playUntil`, but the screens follow along: every few seconds the world so far goes to the
 * page (the table, fixtures and stats update as it plays), and the worker stops to read its
 * messages, so a "stop" ends the simulation after the current day.
 */
async function playLive(requestId: number, w: GameWorld, stop: (x: GameWorld) => boolean, maxDays: number, stopAfter: (r: DayReport) => boolean): Promise<void> {
  stopRequested = false;
  let snapped = Date.now();
  let gap = SNAPSHOT_MIN;
  let yielded = Date.now();
  for (let i = 0; i < maxDays; i++) {
    if (stopRequested || stop(w)) break;
    const report = playDay(w, simulate);
    if (report.seasonEnded || stopAfter(report)) break;
    if (Date.now() - yielded >= YIELD_EVERY) {
      if (Date.now() - snapped >= gap) {
        const t = Date.now();
        post({ type: "snapshot", requestId, world: w });
        snapped = Date.now();
        gap = Math.max(SNAPSHOT_MIN, SNAPSHOT_COST * (snapped - t));
      }
      await breathe();
      yielded = Date.now();
    }
  }
  stopRequested = false;
}

/** Commands run one at a time, even while a simulation is waiting for its messages. */
let queue: Promise<void> = Promise.resolve();

self.onmessage = (event: MessageEvent<Envelope>) => {
  // A stop can't wait in the queue: it is for the simulation now running.
  if (event.data.command.type === "stop") {
    stopRequested = true;
    return;
  }
  queue = queue.then(() => handle(event.data));
};

async function handle({ requestId, command }: Envelope): Promise<void> {
  try {
    if (command.type !== "close" && command.type !== "deleteOpen") await Promise.all([refreshFeed(), loadNames(), loadManagers(), loadInternational()]);
    switch (command.type) {
      case "new": {
        const res = await fetch(command.snapshotUrl);
        if (!res.ok) throw new Error(`Could not load the world data (${res.status}).`);
        const snapshot = (await res.json()) as WorldSnapshot;
        world = newGame(snapshot, { ...command.options, now: new Date().toISOString() });
        break;
      }
      case "load": {
        const loaded = await loadWorld(command.saveId);
        if (!loaded) throw new Error("That save could not be found.");
        world = loaded;
        initAcademies(world); // saves from before the academies get theirs now
        initManagers(world); // and before managers
        initInternational(world); // and before international football
        recordStartingSquads(world); // and before the starting squads were kept whole
        break;
      }
      case "loadWorld":
        world = command.world;
        initAcademies(world);
        initManagers(world);
        initInternational(world);
        recordStartingSquads(world);
        break;
      case "play": {
        const w = need();
        if (w.meta.sacked) throw new Error("You've been sacked: choose your next job first.");
        refuseAcademyOverflow(w);
        const progress = (x: GameWorld) => {
          post({ type: "progress", requestId, date: x.meta.date });
          return false;
        };
        // Multi-day modes also stop when a club bids for one of the user's players.
        // And when the summer intake takes the user's academy over its limit.
        // And when a club offers the user a job (the offer is only open a few days).
        // And on the day the user's club wins a trophy, so it is celebrated that day.
        const held = new Set(trophiesWon(w).map((t) => t.key));
        const inbox = (r: DayReport) => (r.offersToUser ?? 0) > 0 || (r.jobOffers ?? 0) > 0 || !!academyOverflow(w)
          || trophiesWon(w).some((t) => !held.has(t.key));
        w.notice = undefined;
        if (command.mode === "day") playDay(w, simulate);
        else if (command.mode === "toMatchday") {
          // Stop on the user's match day (before kick-off) or when the season is complete.
          await playLive(requestId, w, withEvents((x) => userMatchToday(x) || seasonComplete(x) || (x.meta.date.endsWith("1") && progress(x))), 400, inbox);
        } else if (command.mode === "week") {
          const stopDate = addDaysIso(w.meta.date, 7);
          await playLive(requestId, w, withEvents((x) => x.meta.date >= stopDate || userMatchToday(x) || seasonComplete(x)), 400, inbox);
        } else if (command.mode === "toWindow" || command.mode === "toDeadline") {
          // Matches on the way are simulated, as when simulating to the end of the season.
          const start = w.meta.date;
          const days = command.mode === "toWindow" ? ["06-01", "01-01"] : ["08-31", "01-31"];
          await playLive(requestId, w, withEvents((x) => (x.meta.date !== start && days.includes(x.meta.date.slice(5))) || seasonComplete(x) || (x.meta.date.endsWith("1") && progress(x))), 400, inbox);
        } else if (command.mode === "toDate" && command.until) {
          const until = command.until;
          await playLive(requestId, w, withEvents((x) => x.meta.date >= until || seasonComplete(x) || (x.meta.date.endsWith("1") && progress(x))), 400, inbox);
        } else if (command.mode === "toSeasonEnd") {
          await playLive(requestId, w, withEvents((x) => seasonComplete(x) || (x.meta.date.endsWith("1") && progress(x))), 420, inbox);
        }
        break;
      }
      case "playUserMatch": {
        const w = need();
        if (w.meta.sacked) throw new Error("You've been sacked: choose your next job first.");
        refuseAcademyOverflow(w);
        if (command.watched) watched.set(command.fixtureId, command.watched);
        playDay(w, simulate);
        watched.clear();
        break;
      }
      case "setLineup":
        need().userLineup = command.lineup;
        break;
      case "setTactics": {
        const w = need();
        w.clubs[w.meta.userClubId].tactics = command.tactics;
        break;
      }
      case "rename":
        need().meta.name = command.name;
        break;
      case "toggleShortlist": {
        const w = need();
        const list = new Set(w.shortlist ?? []);
        if (list.has(command.playerId)) list.delete(command.playerId);
        else list.add(command.playerId);
        w.shortlist = [...list];
        break;
      }
      case "bid": {
        const w = need();
        const offer = userBid(w, command.bid);
        w.notice = { ok: offer.status === "completed", text: offer.reason ?? offer.status, playerId: offer.playerId };
        break;
      }
      case "respondOffer": {
        const w = need();
        const offer = respondToOffer(w, command.offerId, command.accept);
        if (offer) {
          const name = w.players[offer.playerId].name;
          const done = offer.loan ? `${name} has gone out on loan to ${w.clubs[offer.buyerId].shortName}.` : `${name} has been sold.`;
          w.notice = { ok: offer.status === "completed", text: offer.status === "completed" ? done : offer.status === "rejected" ? "Offer rejected." : "The offer is no longer available.", playerId: offer.playerId };
        }
        break;
      }
      case "takeJob": {
        const w = need();
        const r = takeJob(w, command.clubId);
        if (!r.ok) throw new Error(r.text);
        break;
      }
      case "applyJob": {
        const w = need();
        const r = applyForJob(w, command.clubId);
        w.notice = { ok: r.ok, text: r.text };
        break;
      }
      case "answerJob": {
        const w = need();
        const r = answerJob(w, command.clubId, command.accept);
        if (!r.ok) throw new Error(r.text);
        w.notice = { ok: true, text: r.text };
        break;
      }
      case "renew": {
        const w = need();
        const r = renewContract(w, command.playerId, command.wage, command.years);
        w.notice = { ok: r.ok, text: r.reason, playerId: command.playerId };
        break;
      }
      case "release": {
        const w = need();
        const r = releasePlayer(w, command.playerId);
        w.notice = { ok: r.ok, text: r.reason, playerId: command.playerId };
        break;
      }
      case "dualRegister":
      case "sendToAcademy": {
        const w = need();
        const r = command.type === "dualRegister" ? dualRegister(w, command.playerId) : sendToAcademy(w, command.playerId);
        w.notice = { ok: r.ok, text: r.reason, playerId: command.playerId };
        break;
      }
      case "readInbox":
        markRead(need(), command.ids);
        break;
      case "setDual": {
        const w = need();
        const r = setDual(w, command.playerId, command.on);
        w.notice = { ok: r.ok, text: r.reason, playerId: command.playerId };
        break;
      }
      case "promoteProspect": {
        const w = need();
        const r = promoteProspect(w, command.playerId);
        w.notice = { ok: r.ok, text: r.reason, playerId: command.playerId };
        break;
      }
      case "releaseProspect": {
        const w = need();
        const r = releaseProspect(w, command.playerId);
        w.notice = { ok: r.ok, text: r.reason, playerId: command.playerId };
        break;
      }
      case "setListed":
        setListed(need(), command.playerId, command.listed, command.kind);
        break;
      case "openLoanTalks": {
        const w = need();
        const r = openLoanTalks(w, command.playerId);
        w.notice = r.error ? { ok: false, text: r.error, playerId: command.playerId, loan: true } : undefined;
        break;
      }
      case "loanOffer": {
        const w = need();
        const r = loanOffer(w, command.negId, command.offer);
        const neg = w.negotiations?.find((n) => n.id === command.negId);
        w.notice = { ok: r.ok, text: r.text, playerId: neg?.playerId, loan: true };
        break;
      }
      case "trainingIntensity":
        setIntensity(need(), command.intensity);
        break;
      case "talkPlayer": {
        const w = need();
        const r = talkToPlayer(w, command.playerId, command.talk);
        w.notice = { ok: r.ok, text: r.text, playerId: command.playerId };
        break;
      }
      case "answerPress": {
        const w = need();
        const r = answerPress(w, command.question, command.answer);
        w.notice = { ok: r.ok, text: r.text };
        break;
      }
      case "teamTalk": {
        const w = need();
        const r = teamTalk(w, command.talk);
        w.notice = { ok: r.ok, text: r.text };
        break;
      }
      case "trainingPlan": {
        const w = need();
        const why = setPlan(w, command.playerId, command.focus, command.learn);
        if (why) w.notice = { ok: false, text: why, playerId: command.playerId };
        break;
      }
      case "moveBudget": {
        const w = need();
        const r = moveBudget(w, command.weekly);
        w.notice = { ...r, budget: true };
        break;
      }
      case "askBoard": {
        const w = need();
        const r = askBoard(w, command.kind, command.amount);
        w.notice = { ...r, budget: true };
        break;
      }
      case "exerciseOption": {
        const w = need();
        const r = exerciseOption(w, command.playerId);
        w.notice = { ok: r.ok, text: r.reason, playerId: command.playerId };
        break;
      }
      case "openTalks": {
        const w = need();
        const r = openTalks(w, command.playerId);
        w.notice = r.error ? { ok: false, text: r.error, playerId: command.playerId } : undefined;
        break;
      }
      case "bidFee":
      case "offerTerms":
      case "walkAway": {
        const w = need();
        const r = command.type === "bidFee" ? bidFee(w, command.negId, command.pkg)
          : command.type === "offerTerms" ? offerTerms(w, command.negId, command.terms)
          : walkAway(w, command.negId);
        const neg = w.negotiations?.find((n) => n.id === command.negId);
        w.notice = { ok: r.ok, text: r.text, playerId: neg?.playerId };
        break;
      }
      case "counterOffer": {
        const w = need();
        const r = counterOffer(w, command.offerId, command.fee);
        const offer = w.offers?.find((o) => o.id === command.offerId);
        w.notice = { ok: r.ok, text: r.text, playerId: offer?.playerId };
        break;
      }
      case "save":
        break;
      case "close":
        world = null;
        post({ type: "world", requestId, world: null });
        return;
      case "deleteOpen": {
        // Dropped before deleting, so nothing can write the save back afterwards.
        const id = need().meta.id;
        world = null;
        await deleteSave(id);
        post({ type: "world", requestId, world: null });
        return;
      }
    }
    if (world) {
      // Anything dated up to today that the day-by-day check did not catch (a new save,
      // a loaded save, a single day played) is applied here.
      applyRealEvents(world, feed);
      // The user's own moves (a signing, a sale) reach the inbox straight away.
      inboxDay(world, world.meta.date);
      await writeWorld(world);
    }
    post({ type: "world", requestId, world });
  } catch (err) {
    post({ type: "error", requestId, message: err instanceof Error ? err.message : String(err) });
  }
}

function need(): GameWorld {
  if (!world) throw new Error("No save is open.");
  return world;
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

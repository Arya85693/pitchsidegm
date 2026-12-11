import { describe, expect, it } from "vitest";
import { addDays } from "./calendar";
import { applyRealEvents, dueEvents, type EventFeed, type RealEvent } from "./realworld";
import { leagueTable, newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";

function liveGame() {
  const snap = syntheticSnapshot(1, 10, 3);
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "live", seed: 3 });
}

const src = (name: string, tier = 1) => ({ name, url: `https://${name.replace(/ /g, "")}.example/x`, tier, title: "t", date: "2026-12-12" });

function event(over: Partial<RealEvent>): RealEvent {
  return {
    id: "e1", type: "points_deduction", kind: "hard", clubId: "", date: "2026-12-12",
    headline: "Club deducted points", summary: "", sources: [src("BBC Sport"), src("Sky Sports")], reliability: 1,
    ...over,
  };
}

function feedOf(events: RealEvent[]): EventFeed {
  return { version: "2026-12-12", generatedAt: "", worldVersion: "2026-12-10", events };
}

describe("real-world events", () => {
  it("applies a points deduction exactly once, on its date", () => {
    const w = liveGame();
    const club = w.leagues[0].clubIds[3];
    const feed = feedOf([event({ clubId: club, points: 10 })]);

    // Not yet: the save is still before the event's date.
    expect(w.meta.date < "2026-12-12").toBe(true);
    expect(applyRealEvents(w, feed)).toHaveLength(0);

    w.meta.date = "2026-12-12";
    const before = w.clubs[club].pointsAdjustment;
    const tablePoints = () => leagueTable(w, w.leagues[0].id).find((r) => r.clubId === club)!.points;
    const pointsBefore = tablePoints();
    expect(applyRealEvents(w, feed)).toHaveLength(1);
    expect(applyRealEvents(w, feed)).toHaveLength(0); // second time: nothing
    expect(w.clubs[club].pointsAdjustment).toBe(before - 10);
    expect(tablePoints()).toBe(pointsBefore - 10);
    expect(w.news[0].category).toBe("real-world");
    expect(w.news[0].sourceUrl).toContain("example");
    expect(w.appliedEvents).toEqual(["e1"]);
  });

  it("ignores hard events with one outlet and events from before the snapshot", () => {
    const w = liveGame();
    w.meta.date = "2026-12-20";
    const club = w.leagues[0].clubIds[2];
    const feed = feedOf([
      event({ id: "one-outlet", clubId: club, points: 5, sources: [src("BBC Sport"), src("BBC Sport")] }),
      event({ id: "old", clubId: club, points: 5, date: "2026-12-01" }),
      event({ id: "unknown-club", clubId: "c0", points: 5 }),
    ]);
    expect(dueEvents(w, feed)).toHaveLength(0);
  });

  it("applies bans, fines and takeovers", () => {
    const w = liveGame();
    w.meta.date = "2026-12-15";
    const [a, b, c] = w.leagues[0].clubIds.slice(4, 7);
    const balance = w.clubs[b].finances.balance;
    const budget = w.clubs[c].finances.transferBudget;
    w.clubs[c].finances.ownerWealth = 2;
    applyRealEvents(w, feedOf([
      event({ id: "ban", type: "transfer_ban", clubId: a, windows: 2 }),
      event({ id: "fine", type: "fine", clubId: b, amount: 2_340_000 }),
      event({ id: "takeover", type: "takeover", clubId: c }),
    ]));
    expect(w.clubs[a].transferBanUntil).toBe(addDays("2026-12-15", 366));
    expect(w.clubs[b].finances.balance).toBe(balance - 2_340_000);
    expect(w.clubs[c].finances.ownerWealth).toBe(3);
    expect(w.clubs[c].finances.transferBudget).toBe(budget + 5_000_000);
  });

  it("ignores rumours in the feed (the game writes its own)", () => {
    const w = liveGame();
    w.meta.date = "2026-12-15";
    const [small, big] = [w.leagues[0].clubIds[8], w.leagues[0].clubIds[0]];
    const p = Object.values(w.players).find((x) => x.clubId === small)!;
    const morale = p.morale;
    const feed = feedOf([event({ id: "r1", type: "rumour", kind: "soft", clubId: small, playerId: p.id, toClubId: big, sources: [src("Sky Sports")], reliability: 1 })]);
    expect(dueEvents(w, feed)).toHaveLength(0);
    applyRealEvents(w, feed);
    expect(p.morale).toBe(morale);
  });
});

describe("real-world events: older saves and the user's club", () => {
  it("works on a save made before Phase 11 (no appliedEvents list)", () => {
    const w = liveGame();
    w.meta.date = "2026-12-12";
    delete (w as Partial<typeof w>).appliedEvents;
    const club = w.leagues[0].clubIds[3];
    expect(applyRealEvents(w, feedOf([event({ clubId: club, points: 3 })]))).toHaveLength(1);
    expect(w.appliedEvents).toEqual(["e1"]);
  });

  it("never punishes the user's club for what the real club did", () => {
    const w = liveGame();
    w.meta.date = "2026-12-12";
    const user = w.clubs[w.meta.userClubId];
    const points = user.pointsAdjustment;
    const balance = user.finances.balance;
    const ban = user.transferBanUntil;
    const applied = applyRealEvents(w, feedOf([
      event({ id: "pts", clubId: user.id, points: 10 }),
      event({ id: "ban", type: "transfer_ban", clubId: user.id, windows: 2 }),
      event({ id: "fine", type: "fine", clubId: user.id, amount: 5_000_000 }),
    ]));
    expect(applied).toHaveLength(3); // reported once each…
    expect(user.pointsAdjustment).toBe(points); // …but nothing changes
    expect(user.transferBanUntil).toBe(ban);
    expect(user.finances.balance).toBe(balance);
    expect(w.news[0].body).toContain("nothing changes");
  });

  it("skips real events from an earlier season than the save", () => {
    const w = liveGame();
    const club = w.leagues[0].clubIds[3];
    w.meta.date = "2027-08-10"; // the save has moved on to 2027/28
    const feed = feedOf([
      event({ id: "last-season", clubId: club, points: 6, date: "2027-03-01" }),
      event({ id: "this-season", clubId: club, points: 4, date: "2027-08-01" }),
    ]);
    expect(dueEvents(w, feed).map((e) => e.id)).toEqual(["this-season"]);
  });

  it("keeps the user in charge when their real club sacks its manager", () => {
    const w = liveGame();
    w.meta.date = "2026-12-12";
    const user = w.clubs[w.meta.userClubId];
    user.managerName = "You";
    applyRealEvents(w, feedOf([event({ id: "s", type: "manager_sacked", clubId: user.id })]));
    expect(user.managerName).toBe("You");
  });
});

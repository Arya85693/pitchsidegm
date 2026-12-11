import { describe, expect, it } from "vitest";
import { addDays } from "./calendar";
import { inboxDay, markRead, postInbox, unreadCount } from "./inbox";
import { newGame, playUntil } from "./season";
import { fakeSimulator, syntheticSnapshot } from "./testing/synthetic";

function setup() {
  const w = newGame(syntheticSnapshot(1, 6, 5), { userClubId: "c11", startMode: "season-start", seed: 1 });
  w.meta.date = "2026-09-01";
  const mine = Object.values(w.players).filter((p) => p.clubId === "c11");
  return { w, mine };
}

describe("inbox", () => {
  it("flags each contract ending this summer with the scout's advice and a link to his page", () => {
    const { w, mine } = setup();
    mine[0].contract.expires = 2027;
    w.meta.date = "2027-01-03";
    inboxDay(w, w.meta.date);
    inboxDay(w, w.meta.date);
    const con = w.inbox!.filter((m) => m.kind === "contracts" && m.playerIds[0] === mine[0].id && m.playerIds.length === 1);
    expect(con).toHaveLength(1);
    expect(con[0].link?.to).toBe(`/player/${mine[0].id}`);
    expect(con[0].body).toContain("Scout:");
    expect(con[0].title).toContain("6 months");
    // Reminded at 3 months and at 1 month, and not after he signs.
    inboxDay(w, "2027-04-01");
    inboxDay(w, "2027-04-02");
    expect(w.inbox!.filter((m) => m.kind === "contracts" && m.title.includes("3 months"))).toHaveLength(1);
    mine[0].contract.expires = 2030;
    inboxDay(w, "2027-06-01");
    expect(w.inbox!.some((m) => m.title.startsWith("Last month"))).toBe(false);
  });

  it("reports an injury once, then the player being fit again", () => {
    const { w, mine } = setup();
    const p = mine[0];
    p.injury = { description: "Hamstring strain", since: w.meta.date, until: addDays(w.meta.date, 21) };
    inboxDay(w, w.meta.date);
    inboxDay(w, w.meta.date);
    const hurt = w.inbox!.filter((m) => m.kind === "injury");
    expect(hurt).toHaveLength(1);
    expect(hurt[0].title).toContain("about 3 weeks");
    expect(hurt[0].open).toBe(true);

    p.injury = null;
    inboxDay(w, addDays(w.meta.date, 21));
    expect(w.inbox!.filter((m) => m.kind === "fit")).toHaveLength(1);
    expect(hurt[0].open).toBe(false);
  });

  it("reports bids, loan requests, transfer requests and signings", () => {
    const { w, mine } = setup();
    const date = w.meta.date;
    w.offers = [
      { id: "o1", playerId: mine[1].id, buyerId: "c12", sellerId: "c11", fee: 12_000_000, wage: 50_000, years: 4, status: "pending", date },
      { id: "o2", playerId: mine[2].id, buyerId: "c13", sellerId: "c11", fee: 0, wage: 10_000, years: 0, status: "pending", date, loan: { wageShare: 0.6 } },
    ];
    mine[3].transferStatus = "requested";
    const other = Object.values(w.players).find((p) => p.clubId === "c12")!;
    other.clubId = "c11";
    w.transfers = [{ date, season: w.meta.season, playerId: other.id, fromClubId: "c12", toClubId: "c11", fee: 8_000_000, wage: 40_000, kind: "transfer" }];
    inboxDay(w, date);
    const kinds = w.inbox!.map((m) => m.kind);
    expect(kinds).toContain("offer");
    expect(kinds).toContain("loan-offer");
    expect(kinds).toContain("request");
    expect(kinds).toContain("arrival");
    expect(w.inbox!.find((m) => m.kind === "offer")!.title).toContain("€12M");
  });

  it("counts unread messages and marks them read", () => {
    const { w } = setup();
    postInbox(w, { key: "a", date: w.meta.date, kind: "club", title: "A", body: "", playerIds: [], clubIds: [] });
    postInbox(w, { key: "b", date: w.meta.date, kind: "club", title: "B", body: "", playerIds: [], clubIds: [] });
    expect(postInbox(w, { key: "a", date: w.meta.date, kind: "club", title: "A", body: "", playerIds: [], clubIds: [] })).toBeNull();
    expect(unreadCount(w)).toBe(2);
    markRead(w, [w.inbox![0].id]);
    expect(unreadCount(w)).toBe(1);
    markRead(w, "all");
    expect(unreadCount(w)).toBe(0);
  });

  it("reviews the season: every match, the record and the players", () => {
    const w = newGame(syntheticSnapshot(1, 6, 5), { userClubId: "c11", startMode: "season-start", seed: 1 });
    playUntil(w, fakeSimulator, () => false, 400);
    expect(w.reviews).toHaveLength(1);
    const r = w.reviews![0];
    expect(r.season).toBe("2026/2027");
    expect(r.matches.length).toBeGreaterThanOrEqual(10);
    expect(r.position).toBeGreaterThan(0);
    const w_ = r.matches.filter((m) => m.result === "W").length;
    const d = r.matches.filter((m) => m.result === "D").length;
    const l = r.matches.filter((m) => m.result === "L").length;
    expect(w_ + d + l).toBe(r.matches.length);
    expect(r.players.length).toBeGreaterThan(10);
    expect(r.players.every((p) => p.after !== undefined || p.apps > 0)).toBe(true);
    expect(w.inbox!.some((m) => m.kind === "season" && m.link?.to === "/review/2026-2027")).toBe(true);
  });
});

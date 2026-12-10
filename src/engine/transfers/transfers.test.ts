import { describe, expect, it } from "vitest";
import { overall } from "../ratings";
import { newGame, playDay } from "../season";
import { fakeSimulator, syntheticSnapshot } from "../testing/synthetic";
import type { Player } from "../types";
import { marketDay, squadNeed, startersByGroup } from "./ai";
import { leaveChance, relegationExodus } from "./exodus";
import { expireContracts, negotiationTerms, releasePlayer, renewContract, respondToOffer, userBid, windowOpen } from "./market";
import { askingPrice, contractYears, marketWage, notForSale, wageDemand } from "./pricing";

function world(seed = 1, clubs = 6) {
  const snap = syntheticSnapshot(1, clubs, seed);
  const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });
  return w;
}
const squad = (w: ReturnType<typeof world>, clubId: string) => Object.values(w.players).filter((p) => p.clubId === clubId && !p.retired);

describe("windows", () => {
  it("are open in summer and January only", () => {
    expect(windowOpen("2026-06-01")).toBe(true);
    expect(windowOpen("2026-08-31")).toBe(true);
    expect(windowOpen("2026-09-01")).toBe(false);
    expect(windowOpen("2027-01-15")).toBe(true);
    expect(windowOpen("2027-02-01")).toBe(false);
  });
});

describe("pricing", () => {
  it("pays better players and bigger clubs more", () => {
    const club = { reputation: 80, leagueId: "eng1" };
    expect(marketWage(85, 26, club)).toBeGreaterThan(marketWage(75, 26, club) * 1.8);
    expect(marketWage(80, 26, club)).toBeGreaterThan(marketWage(80, 26, { reputation: 80, leagueId: "fra1" }));
    expect(marketWage(80, 34, club)).toBeLessThanOrEqual(marketWage(80, 28, club));
  });

  it("asks more for key players and long contracts, less for listed players", () => {
    const w = world();
    const s = squad(w, w.leagues[0].clubIds[1]).sort((a, b) => overall(b) - overall(a));
    const star = s[0];
    const fringe = s[s.length - 1];
    star.value = fringe.value = 20_000_000;
    star.contract.expires = fringe.contract.expires = 2031;
    const starPrice = askingPrice(star, s, 2027);
    expect(starPrice).toBeGreaterThan(askingPrice(fringe, s, 2027));
    star.contract.expires = 2027; // final year
    expect(askingPrice(star, s, 2027)).toBeLessThan(starPrice * 0.5);
    fringe.transferStatus = "listed";
    expect(askingPrice(fringe, s, 2027)).toBeLessThan(20_000_000);
  });

  it("keeps a club's best players unless a bigger club comes", () => {
    const w = world();
    const [a, b] = w.leagues[0].clubIds.map((id) => w.clubs[id]);
    const s = squad(w, b.id).sort((x, y) => overall(y) - overall(x));
    a.reputation = b.reputation;
    expect(notForSale(s[0], s, b, a)).toMatch(/key player/);
    a.reputation = b.reputation + 20;
    expect(notForSale(s[0], s, b, a)).toBeNull();
    s[0].transferStatus = "requested";
    a.reputation = b.reputation;
    expect(notForSale(s[0], s, b, a)).toBeNull();
  });

  it("gives young players long deals and veterans short ones", () => {
    expect(contractYears(20)).toBe(5);
    expect(contractYears(34)).toBe(1);
  });
});

describe("the user's market actions", () => {
  function setup() {
    const w = world(5);
    w.meta.date = "2026-08-15";
    const me = w.clubs[w.meta.userClubId];
    me.reputation = 95;
    me.finances.transferBudget = 500_000_000;
    me.finances.wageBudget = 10_000_000;
    const target = squad(w, w.leagues[0].clubIds[3]).sort((a, b) => overall(a) - overall(b))[5];
    target.joined = "2020-07-01";
    return { w, me, target };
  }

  it("completes a bid at the asking price and wage", () => {
    const { w, me, target } = setup();
    const t = negotiationTerms(w, target.id, me.id);
    const offer = userBid(w, { playerId: target.id, fee: t.asking, wage: t.wage, years: 3 });
    expect(offer.status).toBe("completed");
    expect(target.clubId).toBe(me.id);
    expect(w.transfers?.at(-1)?.fee).toBe(t.asking);
    expect(me.finances.transferBudget).toBe(500_000_000 - t.asking);
  });

  it("gets a counter for a lowish bid, and a no for a silly one", () => {
    const { w, me, target } = setup();
    const t = negotiationTerms(w, target.id, me.id);
    expect(userBid(w, { playerId: target.id, fee: t.asking * 0.8, wage: t.wage, years: 3 }).status).toBe("countered");
    expect(userBid(w, { playerId: target.id, fee: t.asking * 0.3, wage: t.wage, years: 3 }).status).toBe("rejected");
  });

  it("is refused by a player offered too little", () => {
    const { w, me, target } = setup();
    const t = negotiationTerms(w, target.id, me.id);
    const o = userBid(w, { playerId: target.id, fee: t.asking, wage: t.wage * 0.5, years: 3 });
    expect(o.status).toBe("refused");
    expect(o.wageAsked).toBe(t.wage);
  });

  it("can't buy while the window is shut, but can sign free agents", () => {
    const { w, me, target } = setup();
    w.meta.date = "2026-10-10";
    const t = negotiationTerms(w, target.id, me.id);
    expect(userBid(w, { playerId: target.id, fee: t.asking, wage: t.wage, years: 3 }).status).toBe("rejected");
    target.clubId = null;
    const t2 = negotiationTerms(w, target.id, me.id);
    expect(userBid(w, { playerId: target.id, fee: 0, wage: t2.wage, years: 2 }).status).toBe("completed");
  });

  it("renews and releases the user's players", () => {
    const { w, me } = setup();
    const p = squad(w, me.id)[3];
    const demand = wageDemand(p, me, w.meta.date, me);
    expect(renewContract(w, p.id, demand - 1000, 3).ok).toBe(false);
    expect(renewContract(w, p.id, demand, 3).ok).toBe(true);
    expect(p.contract.expires).toBe(2030);
    const before = me.finances.balance;
    expect(releasePlayer(w, p.id).ok).toBe(true);
    expect(p.clubId).toBeNull();
    expect(me.finances.balance).toBeLessThan(before);
  });

  it("sells a player when the user accepts a bid", () => {
    const { w, me } = setup();
    const p = squad(w, me.id)[2];
    const buyer = w.leagues[0].clubIds[4];
    w.offers = [{ id: "o1", playerId: p.id, buyerId: buyer, sellerId: me.id, fee: 9_000_000, wage: 20_000, years: 3, status: "pending", date: w.meta.date }];
    respondToOffer(w, "o1", true);
    expect(p.clubId).toBe(buyer);
    expect(w.offers[0].status).toBe("completed");
  });
});

describe("computer clubs", () => {
  it("read formations into starters per group", () => {
    expect(startersByGroup("4-2-3-1")).toEqual({ GK: 1, DEF: 4, MID: 5, ATT: 1 });
    expect(startersByGroup("3-5-2")).toEqual({ GK: 1, DEF: 3, MID: 5, ATT: 2 });
  });

  it("see a missing keeper as the biggest need", () => {
    const w = world();
    const s = squad(w, w.leagues[0].clubIds[1]).filter((p) => p.positions[0] !== "GK");
    expect(squadNeed(s, "4-3-3", overall).group).toBe("GK");
  });

  it("trade over a summer window without breaking squads, and the same seed repeats", () => {
    const run = () => {
      const w = world(8, 10);
      for (const c of Object.values(w.clubs)) c.finances.transferBudget = 80_000_000;
      w.meta.date = "2026-08-01";
      for (let d = 1; d <= 31; d++) marketDay(w, `2026-08-${String(d).padStart(2, "0")}`);
      return w;
    };
    const a = run();
    const moves = (a.transfers ?? []).filter((t) => t.kind !== "release");
    expect(moves.length).toBeGreaterThan(3);
    for (const id of Object.keys(a.clubs)) expect(squad(a, id).length).toBeGreaterThanOrEqual(15);
    const twice = (a.transfers ?? []).map((t) => t.playerId);
    expect(new Set(twice.filter((id, i) => twice.indexOf(id) !== i)).size).toBe(0); // nobody moved twice
    expect(JSON.stringify(run().transfers)).toBe(JSON.stringify(a.transfers));
  });

  it("let expiring contracts go or renew them at season end", () => {
    const w = world(3);
    const userPlayer = squad(w, w.meta.userClubId)[0];
    userPlayer.contract.expires = 2027;
    const ai = squad(w, w.leagues[0].clubIds[2]);
    for (const p of ai) p.contract.expires = 2027;
    const { left, renewed } = expireContracts(w, 2027);
    expect(left).toContain(userPlayer.id);
    expect(userPlayer.clubId).toBeNull();
    expect(renewed.length).toBeGreaterThan(ai.length / 2);
    for (const id of renewed) expect(w.players[id].contract.expires).toBeGreaterThan(2027);
  });
});

describe("relegation exodus", () => {
  function player(over: Partial<Player>): Player {
    const w = world();
    return { ...structuredClone(Object.values(w.players)[0]), ...over };
  }

  it("lets the ambitious recent star go and keeps the loyal academy legend", () => {
    const date = "2027-06-01";
    const star = player({ joined: "2026-07-01", academy: false, personality: { loyalty: 5, ambition: 17, professionalism: 12 } });
    star.attrs = Object.fromEntries(Object.entries(star.attrs).map(([k, v]) => [k, Math.min(99, v + 15)])) as unknown as Player["attrs"];
    const legend = player({ joined: "2015-07-01", academy: true, captain: true, personality: { loyalty: 18, ambition: 9, professionalism: 15 } });
    expect(leaveChance(star, date)).toBeGreaterThan(0.6);
    expect(leaveChance(legend, date)).toBeLessThan(0.05);
  });

  it("turns leavers into transfer requests and reports both sides", () => {
    const w = world(6);
    const clubId = w.leagues[0].clubIds[1];
    const s = squad(w, clubId);
    for (const [i, p] of s.entries()) {
      p.joined = i % 2 ? "2026-07-01" : "2014-07-01";
      p.academy = i % 2 === 0;
      p.personality = i % 2 ? { loyalty: 4, ambition: 18, professionalism: 10 } : { loyalty: 18, ambition: 6, professionalism: 10 };
    }
    const r = relegationExodus(w, clubId);
    expect(r.leaving.length).toBeGreaterThan(0);
    for (const id of r.leaving) expect(w.players[id].transferStatus).toBe("requested");
    const loyalLeft = r.leaving.filter((id) => w.players[id].academy).length;
    expect(loyalLeft).toBeLessThan(r.leaving.length / 2);
    expect(w.news.some((n) => /Exodus/.test(n.headline))).toBe(true);
  });
});

describe("a full day loop", () => {
  it("runs the market inside playDay during a window", () => {
    const w = world(9, 8);
    for (const c of Object.values(w.clubs)) c.finances.transferBudget = 60_000_000;
    let days = 0;
    while (w.meta.date < "2026-09-01" && days++ < 40) playDay(w, fakeSimulator);
    expect((w.transfers ?? []).length).toBeGreaterThan(0);
  });
});

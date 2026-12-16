import { describe, expect, it } from "vitest";
import { overall } from "../ratings";
import { createRng } from "../rng";
import { newGame } from "../season";
import { syntheticSnapshot } from "../testing/synthetic";
import type { Fixture } from "../types";
import { gradeDeal, gradeOf, sellerGrade } from "./grade";
import { respondToOffer } from "./market";
import {
  NEGOTIATION_TUNING, activeTalks, agreedFee, bidEstimate, bidFee, buyerLimit, bidTension, counterOffer, openTalks, offerTerms, packageValue,
  scoutEstimate, sellerPosition, settlePayments, suggestedTerms, talksDay, walkAway,
} from "./negotiation";
import { checkPromises } from "./promises";
import { ageFeeFactor } from "./pricing";

function setup(seed = 5) {
  const snap = syntheticSnapshot(1, 6, seed);
  const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });
  w.meta.date = "2026-07-15";
  const me = w.clubs[w.meta.userClubId];
  me.reputation = 95;
  me.finances.transferBudget = 500_000_000;
  me.finances.wageBudget = 10_000_000;
  const sellerId = w.leagues[0].clubIds[3];
  const squad = Object.values(w.players).filter((p) => p.clubId === sellerId);
  const target = squad.sort((a, b) => overall(a) - overall(b))[5];
  target.joined = "2020-07-01";
  target.value = 20_000_000;
  return { w, me, target, seller: w.clubs[sellerId] };
}

describe("fees against real ones", () => {
  it("pays for youth and discounts veterans, as real fees do", () => {
    // The factor sits on top of value, contract and status (veterans are mostly in their last
    // years and listed), tuned so the fees clubs agree match the real medians by age.
    expect(ageFeeFactor(19)).toBeGreaterThan(ageFeeFactor(22));
    expect(ageFeeFactor(22)).toBeGreaterThan(ageFeeFactor(25));
    expect(ageFeeFactor(25)).toBeGreaterThan(ageFeeFactor(29));
  });

  it("settles computer deals between the seller's floor and its ask", () => {
    const rng = createRng(3);
    for (let i = 0; i < 50; i++) {
      const fee = agreedFee({ floor: 10_000_000, ask: 13_000_000, keen: i % 2 === 0 }, rng);
      expect(fee).toBeGreaterThanOrEqual(10_000_000);
      expect(fee).toBeLessThanOrEqual(13_000_000);
    }
  });
});

describe("talks with a selling club", () => {
  it("opens above the valuation with a floor below it, and the scout's range holds the floor", () => {
    const { w, target } = setup();
    const { neg } = openTalks(w, target.id);
    expect(neg).toBeDefined();
    expect(neg!.ask).toBeGreaterThan(neg!.valuation);
    expect(neg!.floor).toBeLessThan(neg!.valuation);
    const est = scoutEstimate(w, neg!);
    expect(est.low).toBeLessThanOrEqual(neg!.floor);
    expect(est.high).toBeGreaterThanOrEqual(neg!.floor);
    expect(openTalks(w, target.id).neg).toBe(neg); // the same talks continue
  });

  it("accepts the ask, then the player signs on his terms", () => {
    const { w, me, target } = setup();
    const { neg } = openTalks(w, target.id);
    const r = bidFee(w, neg!.id, { fee: neg!.ask, instalments: 1 });
    expect(r.ok).toBe(true);
    expect(neg!.stage).toBe("terms");
    const s = offerTerms(w, neg!.id, suggestedTerms(w, neg!));
    expect(s.ok).toBe(true);
    expect(target.clubId).toBe(me.id);
    expect(neg!.grade).toMatch(/^[A-F]/);
    expect(w.transfers!.at(-1)!.grade).toBe(neg!.grade);
  });

  it("counters a fair bid by meeting it part of the way, never below its floor", () => {
    const { w, target } = setup();
    const { neg } = openTalks(w, target.id);
    const before = neg!.ask;
    const bid = Math.round((neg!.floor + 0.2 * (neg!.ask - neg!.floor)) / 500_000) * 500_000;
    const r = bidFee(w, neg!.id, { fee: Math.max(neg!.floor, bid), instalments: 1 });
    if (!r.ok) {
      expect(neg!.ask).toBeLessThan(before);
      expect(neg!.ask).toBeGreaterThanOrEqual(neg!.floor);
    }
  });

  it("is offended by silly bids and ends talks for a while", () => {
    const { w, target } = setup();
    const { neg } = openTalks(w, target.id);
    const silly = Math.round(neg!.floor * 0.3);
    for (let i = 0; i < 4 && neg!.stage === "fee"; i++) bidFee(w, neg!.id, { fee: silly, instalments: 1 });
    expect(neg!.stage).toBe("off");
    expect(openTalks(w, target.id).error).toMatch(/won't talk again/);
    w.meta.date = "2026-08-10";
    expect(openTalks(w, target.id).neg).toBeDefined();
  });

  it("values instalments less than cash, and a sell-on more for a young player", () => {
    const { w, me, target } = setup();
    const cash = packageValue(w, target, me, { fee: 20_000_000, instalments: 1 });
    expect(packageValue(w, target, me, { fee: 20_000_000, instalments: 3 })).toBeLessThan(cash);
    target.birthDate = "2007-01-01";
    const young = packageValue(w, target, me, { fee: 20_000_000, instalments: 1, sellOn: 0.2 }) - cash;
    target.birthDate = "1995-01-01";
    const old = packageValue(w, target, me, { fee: 20_000_000, instalments: 1, sellOn: 0.2 }) - cash;
    expect(young).toBeGreaterThan(old);
  });

  it("pays instalments a year later and the sell-on when the player is sold on", () => {
    const { w, me, target, seller } = setup();
    const { neg } = openTalks(w, target.id);
    bidFee(w, neg!.id, { fee: Math.ceil(neg!.ask * 1.3 / 500_000) * 500_000, instalments: 2, sellOn: 0.1 });
    expect(neg!.stage).toBe("terms");
    const before = seller.finances.balance;
    offerTerms(w, neg!.id, suggestedTerms(w, neg!));
    expect(target.clubId).toBe(me.id);
    const later = (w.payments ?? []).filter((x) => x.playerId === target.id && x.kind === "instalment");
    expect(later).toHaveLength(1);
    const first = seller.finances.balance - before;
    settlePayments(w, "2027-07-20");
    expect(seller.finances.balance - before).toBeGreaterThan(first * 1.9);
    expect(target.sellOn?.clubId).toBe(seller.id);
  });

  it("can't refuse a release clause paid in one go", () => {
    const { w, me, target, seller } = setup();
    seller.leagueId = "esp1";
    target.contract.releaseClause = 30_000_000;
    target.joined = w.meta.date; // just signed: otherwise not for sale
    const { neg } = openTalks(w, target.id);
    expect(neg).toBeDefined();
    expect(bidFee(w, neg!.id, { fee: 30_000_000, instalments: 1 }).ok).toBe(true);
    expect(neg!.agreed!.fee).toBe(30_000_000);
    // Contracts at Spanish clubs need a clause.
    me.leagueId = "esp1";
    expect(offerTerms(w, neg!.id, { ...suggestedTerms(w, neg!), releaseClause: null }).ok).toBe(false);
  });

  it("loses the player to a rival who joins the race if the deal isn't closed in time", () => {
    const { w, target } = setup();
    w.clubs[w.leagues[0].clubIds[1]].reputation = 96;
    w.clubs[w.leagues[0].clubIds[1]].finances.transferBudget = 400_000_000;
    const { neg } = openTalks(w, target.id);
    const ask = neg!.ask;
    const old = NEGOTIATION_TUNING.rivalChance;
    NEGOTIATION_TUNING.rivalChance = 1;
    try {
      w.meta.date = "2026-07-16";
      talksDay(w);
      expect(neg!.rival).toBeTruthy();
      expect(neg!.ask).toBeGreaterThan(ask);
      w.meta.date = neg!.rival!.until;
      talksDay(w);
      expect(neg!.stage).toBe("off");
      expect(target.clubId).toBe(neg!.rival!.clubId);
    } finally {
      NEGOTIATION_TUNING.rivalChance = old;
    }
  });

  it("ends when the user walks away or the window shuts", () => {
    const { w, target } = setup();
    const { neg } = openTalks(w, target.id);
    walkAway(w, neg!.id);
    expect(activeTalks(w, target.id)).toBeUndefined();
    const again = openTalks(w, target.id).neg!;
    w.meta.date = "2026-09-01";
    talksDay(w);
    expect(again.stage).toBe("off");
  });
});

describe("personal terms and renewals", () => {
  it("lets a promise or a signing-on fee stand in for wages", () => {
    const { w, target } = setup();
    target.clubId = null; // a free agent
    const { neg } = openTalks(w, target.id);
    expect(neg!.kind).toBe("free");
    const base = suggestedTerms(w, neg!);
    const low = { ...base, wage: Math.round(neg!.wageFloor! * 0.95) };
    const r = offerTerms(w, neg!.id, { ...low, promise: "starter", signingFee: low.wage * 52 });
    expect(r.ok).toBe(true);
    expect(target.promise?.role).toBe("starter");
  });

  it("renews one of the user's players through the same talks", () => {
    const { w, me } = setup();
    const p = Object.values(w.players).find((q) => q.clubId === me.id)!;
    const { neg } = openTalks(w, p.id);
    expect(neg!.kind).toBe("renewal");
    expect(offerTerms(w, neg!.id, suggestedTerms(w, neg!)).ok).toBe(true);
    expect(p.contract.expires).toBeGreaterThan(2027);
  });

  it("breaks a promise that isn't kept: morale falls and he's unsettled", () => {
    const { w, me } = setup();
    const p = Object.values(w.players).find((q) => q.clubId === me.id)!;
    p.promise = { role: "starter", clubId: me.id, season: w.meta.season, from: "2026-07-01" };
    p.morale = 70;
    p.stats = [];
    const league = me.leagueId;
    for (let i = 0; i < 10; i++) {
      w.fixtures.push({ id: `fx${i}`, competitionId: league, date: `2026-09-${String(i + 10).padStart(2, "0")}`, homeId: me.id, awayId: w.leagues[0].clubIds[1], result: { homeGoals: 1, awayGoals: 0 } } as unknown as Fixture);
    }
    checkPromises(w, "2026-10-05");
    expect(p.promise.broken).toBe(true);
    expect(p.morale).toBeLessThan(60);
    expect(p.transferStatus).toBe("unsettled");
  });
});

describe("countering a computer club's bid", () => {
  function offer() {
    const { w, me } = setup();
    const p = Object.values(w.players).find((q) => q.clubId === me.id)!;
    const buyer = w.leagues[0].clubIds[4];
    w.offers = [{ id: "o1", playerId: p.id, buyerId: buyer, sellerId: me.id, fee: 10_000_000, wage: 20_000, years: 3, status: "pending", date: w.meta.date, maxFee: 13_000_000 }];
    return { w, o: w.offers[0] };
  }
  it("meets a price within its limit", () => {
    const { w, o } = offer();
    expect(counterOffer(w, "o1", 12_500_000).ok).toBe(true);
    expect(o.fee).toBe(12_500_000);
    expect(o.status).toBe("pending");
  });
  it("comes part of the way, then walks away from a price far too high", () => {
    const { w, o } = offer();
    counterOffer(w, "o1", 15_000_000);
    expect(o.fee).toBeGreaterThan(10_000_000);
    expect(o.status).toBe("pending");
    counterOffer(w, "o1", 30_000_000);
    expect(o.status).toBe("withdrawn");
  });
  it("gives a scout's range around the buyer's most, never below its bid", () => {
    const { w, o } = offer();
    const est = bidEstimate(w, o);
    const width = NEGOTIATION_TUNING.scoutWidth.league;
    expect(est.low).toBeGreaterThanOrEqual(o.fee);
    expect(est.low).toBeLessThanOrEqual(13_000_000);
    expect(est.high).toBeGreaterThanOrEqual(13_000_000);
    expect(est.high).toBeLessThanOrEqual(13_000_000 * (1 + 1.5 * width) + 100_000);
  });
  it("grows tense with each counter and reaches breaking point before it walks away", () => {
    const { w, o } = offer();
    expect(bidTension(o).label).toBe("Calm");
    counterOffer(w, "o1", 14_000_000);
    const first = bidTension(o);
    expect(first.level).toBeGreaterThan(20);
    expect(first.level).toBeLessThan(80);
    counterOffer(w, "o1", 14_000_000);
    expect(bidTension(o).label).toBe("Breaking point");
    expect(o.status).toBe("pending");
    counterOffer(w, "o1", 14_000_000);
    expect(o.status).toBe("withdrawn");
  });
  it("keeps the talks as a conversation: their bids and the user's asks", () => {
    const { w, o } = offer();
    counterOffer(w, "o1", 15_000_000);
    expect(o.history!.map((h) => h.by)).toEqual(["you", "them"]);
    expect(o.history![0].fee).toBe(15_000_000);
    expect(o.history![1].fee).toBe(o.fee);
  });
  it("tells the user when the buyer's budget is what holds it back", () => {
    const { w, o } = offer();
    expect(bidEstimate(w, o).budget).toBe(false);
    w.clubs[o.buyerId].finances.transferBudget = 13_000_000;
    expect(bidEstimate(w, o).budget).toBe(true);
  });
  it("stretches further for a key man than for a squad player", () => {
    const { w } = offer();
    const buyer = w.clubs[w.leagues[0].clubIds[4]];
    buyer.finances.transferBudget = 1e9;
    const plain = buyerLimit(10_000_000, 20_000_000, buyer, 7);
    const key = buyerLimit(10_000_000, 20_000_000, buyer, 7, true);
    expect(plain).toBeLessThanOrEqual(20_000_000 * NEGOTIATION_TUNING.buyerHeadroom[1]);
    expect(key).toBeGreaterThanOrEqual(20_000_000 * NEGOTIATION_TUNING.keyHeadroom[0]);
    expect(key).toBeGreaterThan(plain);
  });
  it("calls off every other bid for a player once he is sold", () => {
    const { w, o } = offer();
    const other = w.leagues[0].clubIds[5];
    w.offers!.push({ ...o, id: "o2", buyerId: other, fee: 11_000_000, history: [] });
    respondToOffer(w, "o2", true);
    expect(w.offers!.find((x) => x.id === "o2")!.status).toBe("completed");
    expect(o.status).toBe("withdrawn");
    const sale = w.transfers!.at(-1)!;
    expect(sale.sellGrade).toMatch(/^[A-F]/);
  });
});

describe("deal grades", () => {
  it("grades a sale from the seller's side: a fee over the usual price is good for him", () => {
    expect(sellerGrade({ paid: 20_000_000, reference: 20_000_000 })).toBe(gradeOf(1));
    expect(sellerGrade({ paid: 30_000_000, reference: 20_000_000 }).localeCompare(sellerGrade({ paid: 15_000_000, reference: 20_000_000 }))).toBeLessThan(0);
  });
  it("rewards bargains and marks down overpayments", () => {
    const { w, me, target } = setup();
    const cheap = gradeDeal(w, target, 5_000_000, 10_000, me);
    const dear = gradeDeal(w, target, 80_000_000, 10_000, me);
    expect(cheap.grade < dear.grade || cheap.grade.startsWith("A")).toBe(true);
    expect(dear.grade).toMatch(/[DF]/);
    expect(gradeDeal(w, target, 0, 10_000, me).grade).toBe("A+");
    expect(gradeOf(1)).toBe("B+");
  });

  it("keeps the seller's position the same through a window", () => {
    const { w, me, target, seller } = setup();
    const squad = Object.values(w.players).filter((p) => p.clubId === seller.id);
    const a = sellerPosition(w, target, me, squad);
    w.meta.date = "2026-07-20";
    const b = sellerPosition(w, target, me, squad);
    expect(b.ask).toBe(a.ask);
    expect(b.floor).toBe(a.floor);
  });
});

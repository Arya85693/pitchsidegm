import { describe, expect, it } from "vitest";
import { overall } from "../ratings";
import { newGame, playDay } from "../season";
import { fakeSimulator, syntheticSnapshot } from "../testing/synthetic";
import { POSITION_GROUP, type Attributes, type Player } from "../types";
import { marketDay, squadNeed, startersByGroup } from "./ai";
import { leaveChance, relegationExodus } from "./exodus";
import { expireContracts, negotiationTerms, releasePlayer, renewContract, respondToOffer, userBid, windowOpen } from "./market";
import { weeklyWageFor } from "../finance";
import { LOAN_TUNING, loanTerms } from "./loans";
import { NEGOTIATION_TUNING, loanOffer, openLoanTalks } from "./negotiation";
import { endLoans } from "./market";
import { POLICY_TUNING, sellerBlock, sellerTerms, type MarketContext } from "./policy";
import { askingPrice, contractYears, marketWage, wageDemand } from "./pricing";
import { RIVALRIES } from "./rivals";
import { emergencySignings, signFromAbroad } from "./ai";
import { createRng } from "../rng";

function world(seed = 1, clubs = 6) {
  const snap = syntheticSnapshot(1, clubs, seed);
  const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });
  return w;
}
const squad = (w: ReturnType<typeof world>, clubId: string) => Object.values(w.players).filter((p) => p.clubId === clubId && !p.retired);
const summer: MarketContext = { date: "2026-07-15", window: "summer", european: new Set(), doomed: new Set(), top4: new Set(), zone: new Set(), played: new Map() };
const january: MarketContext = { date: "2027-01-15", window: "winter", european: new Set(), doomed: new Set(), top4: new Set(), zone: new Set(), played: new Map() };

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
    w.meta.userClubId = w.leagues[0].clubIds[5]; // a computer club buying
    const s = squad(w, b.id).sort((x, y) => overall(y) - overall(x));
    a.reputation = b.reputation;
    expect(sellerBlock(w, s[0], s, b, a, summer)).toMatch(/key player/);
    a.reputation = b.reputation + 20;
    expect(sellerBlock(w, s[0], s, b, a, summer)).toBeNull();
    s[0].transferStatus = "requested";
    a.reputation = b.reputation;
    expect(sellerBlock(w, s[0], s, b, a, summer)).toBeNull();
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
    // (The user's club is an eighth of this market: clubs bidding for his players sign no one else that day.)
    expect(moves.length).toBeGreaterThanOrEqual(3);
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

describe("selling rules", () => {
  const setup = () => {
    const w = world();
    const [a, b] = w.leagues[0].clubIds.map((id) => w.clubs[id]);
    w.meta.userClubId = w.leagues[0].clubIds[5]; // a computer club buying (the user's bids: below)
    const s = squad(w, b.id).sort((x, y) => overall(y) - overall(x));
    return { w, buyer: a, seller: b, s, star: s[0], fringe: s[s.length - 1] };
  };

  it("lets fringe players go anywhere, any time, rivals included", () => {
    const { w, buyer, seller, s, fringe } = setup();
    buyer.reputation = seller.reputation - 30;
    RIVALRIES.push({ a: buyer.id, b: seller.id, tier: 1, names: "test", evidence: "test" });
    try {
      expect(sellerBlock(w, fringe, s, seller, buyer, january)).toBeNull();
    } finally {
      RIVALRIES.pop();
    }
  });

  it("sells a star in January only to a clearly bigger club", () => {
    const { w, buyer, seller, s, star } = setup();
    star.contract.expires = 2030;
    const keep = POLICY_TUNING.winterOpenChance;
    POLICY_TUNING.winterOpenChance = 1;
    buyer.reputation = seller.reputation - 2;
    expect(sellerBlock(w, star, s, seller, buyer, january)).not.toBeNull();
    buyer.reputation = seller.reputation + POLICY_TUNING.bestGap;
    expect(sellerBlock(w, star, s, seller, buyer, january)).toBeNull();
    POLICY_TUNING.winterOpenChance = 0;
    expect(sellerBlock(w, star, s, seller, buyer, january)).toMatch(/middle of the season/);
    POLICY_TUNING.winterOpenChance = keep;
  });

  it("keeps a top-four squad together in January, bar a rare star sale to the elite", () => {
    const { w, buyer, seller, s, star } = setup();
    for (const p of s) p.contract.expires = 2030;
    const top4 = { ...january, top4: new Set([seller.id]), european: new Set([seller.id]) };
    seller.reputation = 80;
    buyer.reputation = 86;
    const starter = s[5];
    expect(sellerBlock(w, starter, s, seller, buyer, top4)).toMatch(/top four/);
    expect(sellerBlock(w, star, s, seller, buyer, top4)).toMatch(/top-four season/);
    // Only the elite, and only in some seasons: across the best three, the rolls decide.
    buyer.reputation = 95;
    for (const p of s.slice(0, 3)) p.personality.ambition = 20;
    const open = s.slice(0, 3).filter((p) => sellerBlock(w, p, s, seller, buyer, top4) === null).length;
    expect(open).toBeLessThanOrEqual(3);
    star.transferStatus = "requested";
    expect(sellerBlock(w, star, s, seller, { ...buyer, reputation: 70 }, top4)).toBeNull();
  });

  it("hears the user's January bid for a regular, dearer, but keeps a top-four side's best three", () => {
    const { w, seller, s, star } = setup();
    const me = w.clubs[w.meta.userClubId];
    for (const p of s) p.contract.expires = 2030;
    const keep = POLICY_TUNING.winterOpenChance;
    POLICY_TUNING.winterOpenChance = 0;
    try {
      const starter = s[5];
      me.reputation = seller.reputation;
      const terms = sellerTerms(w, starter, s, seller, me, january);
      expect(terms.block).toBeNull();
      // Not open mid-season and short of the size wanted: both premiums.
      expect(terms.premium).toBeCloseTo(POLICY_TUNING.userWinterPremium * (1 + POLICY_TUNING.premiumPerPoint * POLICY_TUNING.winterStarterGap));
      // Far too small: still no.
      me.reputation = seller.reputation - 30;
      expect(sellerTerms(w, starter, s, seller, me, january).block).toMatch(/middle of the season/);
      // A top-four side's star stays.
      me.reputation = seller.reputation + 5;
      const top4 = { ...january, top4: new Set([seller.id]) };
      expect(sellerTerms(w, star, s, seller, me, top4).block).toMatch(/top-four season/);
    } finally {
      POLICY_TUNING.winterOpenChance = keep;
    }
  });

  it("sells a regular with six months left in January rather than lose him for nothing", () => {
    const { w, buyer, seller, s } = setup();
    const keep = POLICY_TUNING.expiringSaleChance;
    POLICY_TUNING.expiringSaleChance = 1;
    try {
      const starter = s[5];
      buyer.reputation = seller.reputation;
      starter.contract.expires = 2030;
      expect(sellerBlock(w, starter, s, seller, buyer, january)).not.toBeNull();
      starter.contract.expires = 2027;
      expect(sellerBlock(w, starter, s, seller, buyer, january)).toBeNull();
    } finally {
      POLICY_TUNING.expiringSaleChance = keep;
    }
  });

  it("asks a bigger buyer for the best players of a European side", () => {
    const { w, buyer, seller, s, star } = setup();
    buyer.reputation = seller.reputation + POLICY_TUNING.bestGap + 1;
    expect(sellerTerms(w, star, s, seller, buyer, summer)).toEqual({ block: null, premium: 1 });
    const european = { ...summer, european: new Set([seller.id]) };
    buyer.reputation = seller.reputation + POLICY_TUNING.europeanBestGap - POLICY_TUNING.bestShortLimit - 1;
    expect(sellerBlock(w, star, s, seller, buyer, european)).toMatch(/key player/);
    buyer.reputation = seller.reputation + POLICY_TUNING.europeanBestGap;
    expect(sellerTerms(w, star, s, seller, buyer, european)).toEqual({ block: null, premium: 1 });
  });

  it("sells a first-team player to a club that isn't big enough for an offer it respects", () => {
    const { w, buyer, seller, s } = setup();
    const keep = POLICY_TUNING.premiumOpenChance;
    const starter = s[5];
    starter.contract.expires = 2030;
    try {
      buyer.reputation = seller.reputation - 2; // 3 points short of the starter gap
      POLICY_TUNING.premiumOpenChance = 1;
      const terms = sellerTerms(w, starter, s, seller, buyer, summer);
      expect(terms.block).toBeNull();
      expect(terms.premium).toBeCloseTo(1 + 3 * POLICY_TUNING.premiumPerPoint);
      // Most seasons the club simply says no.
      POLICY_TUNING.premiumOpenChance = 0;
      expect(sellerBlock(w, starter, s, seller, buyer, summer)).toMatch(/won't sell a first-team player/);
      // Too far short, it never listens.
      POLICY_TUNING.premiumOpenChance = 1;
      buyer.reputation = seller.reputation - 10;
      expect(sellerBlock(w, starter, s, seller, buyer, summer)).toMatch(/won't sell a first-team player/);
    } finally {
      POLICY_TUNING.premiumOpenChance = keep;
    }
  });

  it("keeps a prime star at a great club unless a clearly bigger club wants him", () => {
    const { w, buyer, seller, s, star } = setup();
    star.birthDate = "2000-01-01";
    star.personality.ambition = 20;
    seller.reputation = POLICY_TUNING.elitePull - 10;
    buyer.reputation = seller.reputation + POLICY_TUNING.bestGap + 1;
    expect(sellerBlock(w, star, s, seller, buyer, summer)).toBeNull(); // a club without that standing sells
    seller.reputation = POLICY_TUNING.elitePull;
    buyer.reputation = seller.reputation + POLICY_TUNING.bestGap + 1;
    expect(sellerBlock(w, star, s, seller, buyer, summer)).toMatch(/one of their stars/);
    buyer.reputation = seller.reputation + POLICY_TUNING.europeanBestGap;
    expect(sellerBlock(w, star, s, seller, buyer, summer)).toBeNull();
    star.personality.ambition = 1; // happy where he is
    expect(sellerBlock(w, star, s, seller, buyer, summer)).toMatch(/one of their stars/);
  });

  it("lets a summer signing in outstanding form go in January to a clearly bigger club", () => {
    const { w, buyer, seller, s } = setup();
    const keep = POLICY_TUNING.winterOpenChance;
    POLICY_TUNING.winterOpenChance = 1;
    try {
      const signing = s[5];
      signing.joined = "2026-08-01";
      signing.contract.expires = 2030;
      buyer.reputation = seller.reputation + 10;
      expect(sellerBlock(w, signing, s, seller, buyer, january)).toMatch(/only joined/);
      const hot = { ...january, hot: new Set([signing.id]) };
      expect(sellerBlock(w, signing, s, seller, buyer, hot)).toBeNull();
      // Not in the summer, and not to a club that isn't bigger.
      expect(sellerBlock(w, signing, s, seller, buyer, { ...summer, hot: new Set([signing.id]) })).toMatch(/only joined/);
      buyer.reputation = seller.reputation;
      expect(sellerBlock(w, signing, s, seller, buyer, hot)).not.toBeNull();
    } finally {
      POLICY_TUNING.winterOpenChance = keep;
    }
  });

  it("compares clubs by pull: a fallen giant still out-draws a club with no history", () => {
    const { w, buyer, seller, s } = setup();
    const starter = s[5];
    starter.contract.expires = 2030;
    seller.reputation = 75;
    seller.prestige = 75;
    buyer.reputation = 72; // a worse season than the seller...
    buyer.prestige = 90; // ...but far more history
    expect(sellerTerms(w, starter, s, seller, buyer, summer)).toEqual({ block: null, premium: 1 });
    buyer.prestige = 60;
    expect(sellerBlock(w, starter, s, seller, buyer, summer)).toMatch(/won't sell a first-team player/);
  });

  it("almost never sells a first-team player to a fierce rival", () => {
    const { w, buyer, seller, s } = setup();
    buyer.reputation = seller.reputation + 30;
    RIVALRIES.push({ a: buyer.id, b: seller.id, tier: 1, names: "test", evidence: "test" });
    try {
      const firstTeam = s.slice(0, 11);
      const open = firstTeam.filter((p) => sellerBlock(w, p, s, seller, buyer, summer) === null).length;
      const blocked = firstTeam.filter((p) => /rivals/.test(sellerBlock(w, p, s, seller, buyer, summer) ?? "")).length;
      expect(blocked).toBeGreaterThanOrEqual(9);
      expect(open + blocked).toBe(firstTeam.length);
    } finally {
      RIVALRIES.pop();
    }
  });

  it("keeps a new signing for a year unless he asks to leave", () => {
    const { w, buyer, seller, s, star } = setup();
    buyer.reputation = seller.reputation + 30;
    star.joined = "2026-03-01";
    expect(sellerBlock(w, star, s, seller, buyer, summer)).toMatch(/recently/);
    star.transferStatus = "requested";
    expect(sellerBlock(w, star, s, seller, buyer, summer)).toBeNull();
  });
});

/** Every attribute set to one value. */
const flat = (a: Attributes, v: number): Attributes => Object.fromEntries(Object.keys(a).map((k) => [k, v])) as unknown as Attributes;

describe("the user's bids", () => {
  const setup = () => {
    const w = world();
    const [me, seller] = w.leagues[0].clubIds.map((id) => w.clubs[id]);
    const s = squad(w, seller.id).sort((x, y) => overall(y) - overall(x));
    for (const p of s) p.joined = "2020-07-01";
    return { w, me, seller, s };
  };

  it("are always heard when a little short, and from further short than a computer club's", () => {
    const { w, me, seller, s } = setup();
    const starter = s[5];
    starter.contract.expires = 2030;
    const keep = POLICY_TUNING.premiumOpenChance;
    try {
      POLICY_TUNING.premiumOpenChance = 0;
      me.reputation = seller.reputation - 8; // 9 points short of the starter gap
      const terms = sellerTerms(w, starter, s, seller, me, summer);
      expect(terms.block).toBeNull();
      expect(terms.premium).toBeGreaterThan(1.3);
      me.reputation = seller.reputation - 20;
      expect(sellerBlock(w, starter, s, seller, me, summer)).toMatch(/won't sell a first-team player/);
    } finally {
      POLICY_TUNING.premiumOpenChance = keep;
    }
  });

  it("prise away a good squad player, or one signed over six months ago, at a premium; not this summer's signing", () => {
    const { w, me, seller, s } = setup();
    me.reputation = seller.reputation + 20;
    const squadPlayer = s[s.length - 1];
    squadPlayer.value = 30_000_000;
    expect(sellerTerms(w, squadPlayer, s, seller, me, summer)).toEqual({ block: null, premium: POLICY_TUNING.userSquadPremium });
    const star = s[0];
    star.joined = "2026-01-02";
    expect(sellerTerms(w, star, s, seller, me, summer)).toEqual({ block: null, premium: POLICY_TUNING.userRecentPremium });
    star.joined = "2026-06-20";
    expect(sellerBlock(w, star, s, seller, me, summer)).toMatch(/only joined/);
  });
});

describe("loans", () => {
  const setup = () => {
    const w = world(3);
    w.meta.date = "2026-08-10";
    const me = w.clubs[w.meta.userClubId];
    const other = w.clubs[w.leagues[0].clubIds[1]];
    other.reputation = me.reputation + 10;
    me.finances.wageBudget = 10_000_000;
    // A young player at the other club who would start for the user.
    const mine = squad(w, me.id);
    const theirs = squad(w, other.id).sort((a, b) => overall(a) - overall(b));
    const p = theirs[2];
    p.birthDate = "2006-01-01";
    for (const q of mine) if (POSITION_GROUP[q.positions[0]] === POSITION_GROUP[p.positions[0]]) q.attrs = flat(q.attrs, 20);
    return { w, me, other, p };
  };

  /** Open loan talks; they must open. */
  const talks = (w: ReturnType<typeof world>, id: string) => {
    const r = openLoanTalks(w, id);
    expect(r.error).toBeUndefined();
    return r.neg!;
  };

  it("borrows a loan-listed youngster at the club's share, splits his wage, and sends him back in summer", () => {
    const { w, me, other, p } = setup();
    p.transferStatus = "loanListed";
    const neg = talks(w, p.id);
    const share = neg.loan!.shareAsk;
    const r = loanOffer(w, neg.id, { share });
    expect(r.ok).toBe(true);
    expect(neg.stage).toBe("done");
    expect(p.clubId).toBe(me.id);
    expect(p.loanFrom).toBe(other.id);
    expect(weeklyWageFor(p, me.id) + weeklyWageFor(p, other.id)).toBe(p.contract.wage);
    expect(weeklyWageFor(p, me.id)).toBe(Math.round(p.contract.wage * share));
    expect(w.transfers!.at(-1)!.kind).toBe("loan");
    endLoans(w);
    expect(p.clubId).toBe(other.id);
    expect(p.loanFrom).toBeNull();
  });

  it("haggles over the wage share: a low offer is countered and angers the club, and it comes down towards a fair one", () => {
    const { w, p } = setup();
    const neg = talks(w, p.id);
    const l = neg.loan!;
    expect(l.shareAsk).toBeGreaterThan(l.shareFloor); // not loan-listed: it wants most of his wage
    expect(l.shareFloor).toBeGreaterThanOrEqual(0.6);
    const ask = l.shareAsk;
    expect(loanOffer(w, neg.id, { share: l.shareFloor - 0.15 }).ok).toBe(false);
    expect(neg.anger).toBeGreaterThan(0);
    expect(l.shareAsk).toBeLessThanOrEqual(ask);
    // Meeting its lowest share gets a yes, or a counter close to it; its price never goes under it.
    let done = false;
    for (let i = 0; i < 6 && !done; i++) done = loanOffer(w, neg.id, { share: Math.max(l.shareFloor, l.shareAsk - (i < 2 ? 0.05 : 0)) }).ok;
    expect(done).toBe(true);
    expect(weeklyWageFor(p, w.meta.userClubId)).toBeGreaterThanOrEqual(Math.round(p.contract.wage * l.shareFloor));
  });

  it("ends talks after insulting offers, and won't reopen them for a while", () => {
    const { w, p } = setup();
    const neg = talks(w, p.id);
    for (let i = 0; i < 6 && neg.stage === "fee"; i++) loanOffer(w, neg.id, { share: 0.05 });
    expect(neg.stage).toBe("off");
    expect(neg.coolUntil! > w.meta.date).toBe(true);
    expect(openLoanTalks(w, p.id).error).toMatch(/won't talk/);
  });

  it("only offers an option or obligation to buy for a loan-listed player, haggled like a fee", () => {
    const { w, p } = setup();
    const neg = talks(w, p.id);
    expect(neg.loan!.buyBlocked).toMatch(/loan list/);
    expect(loanOffer(w, neg.id, { share: 1, buy: { fee: 50_000_000, obligation: true } }).text).toMatch(/loan list/);
    expect(p.loanFrom).toBeNull();

    const { w: w2, p: q } = setup();
    q.transferStatus = "loanListed";
    const n2 = talks(w2, q.id);
    expect(n2.loan!.buyBlocked).toBeNull();
    expect(n2.ask).toBeGreaterThan(n2.floor);
    // An option at the obligation's price is too little: the option costs more.
    const share = n2.loan!.shareAsk;
    expect(loanOffer(w2, n2.id, { share, buy: { fee: n2.floor * 0.95, obligation: false } }).ok).toBe(false);
    const want = Math.ceil(n2.ask * NEGOTIATION_TUNING.loan.optionPremium);
    const r = loanOffer(w2, n2.id, { share, buy: { fee: want, obligation: false } });
    expect(r.ok).toBe(true);
    expect(q.loan!.buy).toEqual({ fee: expect.any(Number), obligation: false });
  });

  it("won't open talks for a first-teamer, or for a player who wouldn't play", () => {
    const { w, me, other, p } = setup();
    const star = squad(w, other.id).sort((a, b) => overall(b) - overall(a))[0];
    expect(loanTerms(w, star.id, me.id).blocked).toMatch(/first-team/);
    expect(openLoanTalks(w, star.id).error).toMatch(/first-team/);
    p.transferStatus = "loanListed";
    for (const q of squad(w, me.id)) if (POSITION_GROUP[q.positions[0]] === POSITION_GROUP[p.positions[0]]) q.attrs = flat(q.attrs, 95);
    expect(openLoanTalks(w, p.id).error).toMatch(/regular football/);
  });

  it("from a smaller club: any first-teamer but its best three, for nearly all his wage; not from rivals", () => {
    const { w, me, other } = setup();
    other.reputation = other.prestige = me.reputation - 10;
    const theirs = squad(w, other.id).sort((a, b) => overall(b) - overall(a));
    expect(loanTerms(w, theirs[0].id, me.id).blocked).toMatch(/best players/);
    const regular = theirs[5];
    regular.birthDate = "1995-01-01";
    const terms = loanTerms(w, regular.id, me.id);
    expect(terms.blocked).toBeNull();
    expect(terms.minShare).toBe(LOAN_TUNING.minShareFirstTeam);
    RIVALRIES.push({ a: me.id, b: other.id, tier: 2, names: "test", evidence: "test" });
    try {
      expect(loanTerms(w, regular.id, me.id).blocked).toMatch(/first-team/);
    } finally {
      RIVALRIES.pop();
    }
  });
});

describe("imports from abroad", () => {
  it("doesn't bring in a keeper who wouldn't start", () => {
    const w = world();
    const club = w.clubs[w.leagues[0].clubIds[1]];
    club.finances.transferBudget = 500_000_000;
    const rng = createRng(1);
    expect(signFromAbroad(w, club, { group: "GK", target: 90, score: 1, weakest: 88, thin: false }, rng, "2026-07-10")).toBe(false);
    expect(signFromAbroad(w, club, { group: "GK", target: 70, score: 1, weakest: 68, thin: false }, rng, "2026-07-10")).toBe(true);
  });
});

describe("emergency signings outside the windows", () => {
  it("a computer club with its defence injured signs a free agent in October, but not twice in a month", () => {
    const w = world(4);
    w.meta.date = "2026-10-10";
    const clubId = w.leagues[0].clubIds[2];
    const defenders = squad(w, clubId).filter((p) => POSITION_GROUP[p.positions[0]] === "DEF");
    for (const p of defenders.slice(0, defenders.length - 2)) p.injury = { description: "Knee injury", until: "2026-12-01" };
    const spare = squad(w, w.leagues[0].clubIds[3]).find((p) => POSITION_GROUP[p.positions[0]] === "DEF")!;
    spare.clubId = null;
    spare.birthDate = "1996-01-01";
    expect(emergencySignings(w, w.meta.date)).toBeGreaterThanOrEqual(1);
    expect(spare.clubId).toBe(clubId);
    const another = squad(w, w.leagues[0].clubIds[4]).find((p) => POSITION_GROUP[p.positions[0]] === "DEF")!;
    another.clubId = null;
    w.meta.date = "2026-10-20";
    emergencySignings(w, w.meta.date);
    expect(another.clubId).not.toBe(clubId);
  });

  it("a club with a fit squad signs nobody outside the window", () => {
    const w = world(5);
    w.meta.date = "2026-10-10";
    const spare = squad(w, w.leagues[0].clubIds[3])[5];
    spare.clubId = null;
    expect(emergencySignings(w, w.meta.date)).toBe(0);
  });
});

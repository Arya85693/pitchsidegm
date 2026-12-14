import { describe, expect, it } from "vitest";
import { addDays } from "./calendar";
import type { Difficulty } from "./difficulty";
import { BOARD_TUNING, boardStanding, postBoardBriefing, boardRisk, userManager } from "./managers";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import { RIVALRIES } from "./transfers/rivals";
import { overall } from "./ratings";
import type { GameWorld } from "./world";

function save(difficulty?: Difficulty) {
  const w = newGame(syntheticSnapshot(2, 8, 3), {
    userClubId: "c11", startMode: "season-start", seed: 3, difficulty,
    manager: { name: "You", nationality: "ENG", birthDate: "1980-01-01", background: "pro", formation: "4-3-3", pressing: "medium", tempo: "normal", sackable: true },
  });
  const m = userManager(w)!;
  // Already in the job last season, with a name like the club's: no grace, no credit.
  m.since = addDays(w.meta.date, -400);
  m.reputation = w.clubs.c11.reputation;
  w.clubs.c11.board!.patience = 1;
  return w;
}

/** The user's first league games this season, in order: W for a 3-0 win, L for a 0-3 defeat. */
function results(w: GameWorld, run: string) {
  const league = w.clubs.c11.leagueId;
  const games = w.fixtures.filter((f) => f.competitionId === league && (f.homeId === "c11" || f.awayId === "c11")).sort((a, b) => a.date.localeCompare(b.date));
  [...run].forEach((r, i) => {
    const home = games[i].homeId === "c11";
    const [us, them] = r === "W" ? [3, 0] : [0, 3];
    games[i].result = home ? { homeGoals: us, awayGoals: them } : { homeGoals: them, awayGoals: us };
  });
  return games;
}

const risk = (w: GameWorld) => boardRisk(w, w.clubs.c11, userManager(w)!, w.meta.date);

describe("the user's board", () => {
  it("doesn't act before five league games, or on a bad week", () => {
    const w = save();
    results(w, "LLLL");
    expect(risk(w).judged).toBe(false);
    expect(risk(w).hazard).toBe(0);
    const v = save();
    results(v, "WWWWL");
    expect(risk(v).hazard).toBe(0);
  });

  it("acts on a bad run once it has lasted the difficulty's minimum", () => {
    const run = (d: Difficulty, r: string) => { const w = save(d); results(w, r); return risk(w); };
    // Three defeats after two wins: only Hard's board acts this soon.
    expect(run("hard", "WWLLL").hazard).toBeGreaterThan(0);
    expect(run("normal", "WWLLL").hazard).toBe(0);
    expect(run("normal", "WWLLL").slump.length).toBe(3);
    // Six defeats: Normal acts, Easy (eight games) not yet; Hard more than Normal.
    expect(run("normal", "LLLLLL").hazard).toBeGreaterThan(0.03);
    expect(run("easy", "LLLLLL").hazard).toBe(0);
    expect(run("easy", "LLLLLLLL").hazard).toBeGreaterThan(0);
    expect(run("hard", "LLLLLL").hazard).toBeGreaterThan(run("normal", "LLLLLL").hazard);
    // A run that has gone on past 12 games: the board has mostly decided to stick with him.
    expect(run("normal", "LLLLLLLLLLLLLL").hazard).toBeLessThan(run("normal", "LLLLLLLLLL").hazard);
    expect(run("normal", "LLLLLLLLLLLLLL").hazard).toBeGreaterThan(0);
  });

  it("leaves a club on course for its target alone, at every level", () => {
    const run = (d: Difficulty) => {
      const w = save(d);
      w.clubs.c11.board!.expected = 8;
      results(w, "WWWWWWWLLLLL");
      return risk(w);
    };
    expect(run("normal").onCourse).toBe(true);
    expect(run("normal").slump.length).toBe(5);
    expect(run("normal").hazard).toBe(0);
    expect(run("hard").hazard).toBe(0);
  });

  it("gives a mid-season takeover time to rebuild, and a first season time to build", () => {
    const w = save();
    results(w, "LLLLLLLL");
    const before = risk(w).hazard;
    const m = userManager(w)!;
    // He arrived after two of those games: the first six of his own judge the rebuild.
    const games = w.fixtures.filter((f) => f.result && (f.homeId === "c11" || f.awayId === "c11")).sort((a, b) => a.date.localeCompare(b.date));
    m.since = addDays(games[1].date, 1);
    const after = risk(w);
    expect(after.leeway.reasons.some((r) => /mid-season/.test(r))).toBe(true);
    expect(after.hazard).toBeLessThan(before);
  });

  it("counts a cup defeat by a lower-division side as a bad result, and no other cup defeat", () => {
    const knockedOut = (byId: string) => {
      const w = save();
      const games = results(w, "WLLLLL");
      // The other league is the second division here.
      w.leagues.find((l) => l.id === "L2")!.tier = 2;
      const date = addDays(games[3].date, 3);
      w.meta.date = addDays(games[5].date, 1);
      const home = { id: "cup-1", competitionId: "eng-cup", season: w.meta.season, round: 1, date, homeId: "c11", awayId: byId, result: { homeGoals: 0, awayGoals: 1 }, real: false };
      w.fixtures.push(home);
      w.fixtures.sort((a, b) => a.date.localeCompare(b.date));
      w.competitions = [...(w.competitions ?? []).filter((c) => c.kind !== "cup"), {
        id: "eng-cup", name: "FA Cup", shortName: "FA Cup", kind: "cup", country: "ENG", season: w.meta.season, clubIds: ["c11", byId],
        plan: [], rounds: [{ name: "Third round", dates: [date], ties: [{ id: "t1", aId: "c11", bId: byId, legs: ["cup-1"], winnerId: byId }] }], winnerId: null,
      }];
      return risk(w);
    };
    const base = save();
    results(base, "WLLLLL");
    const none = risk(base);
    const lower = knockedOut("c21");
    const same = knockedOut("c12");
    expect(lower.slump.depth).toBeCloseTo(none.slump.depth + BOARD_TUNING.cupUpset, 5);
    expect(lower.slump.upsets).toEqual(["Club 2-1"]);
    expect(lower.hazard).toBeGreaterThan(none.hazard);
    expect(same.slump.depth).toBeCloseTo(none.slump.depth, 5);
    expect(same.slump.upsets).toEqual([]);
  });

  it("counts a derby defeat for more than the points", () => {
    const plain = save();
    const games = results(plain, "WLLLLL");
    const rival = games[3].homeId === "c11" ? games[3].awayId : games[3].homeId;
    const before = risk(plain);
    RIVALRIES.push({ a: "c11", b: rival, tier: 1, names: "test", evidence: "test" });
    try {
      const derby = risk(plain);
      expect(derby.slump.depth).toBeCloseTo(before.slump.depth + BOARD_TUNING.derbyLoss[1], 5);
      expect(derby.slump.derbies).toEqual([plain.clubs[rival].name]);
      expect(derby.hazard).toBeGreaterThan(before.hazard);
      expect(boardStanding(plain)!.reasons.some((r) => /derby defeat/.test(r))).toBe(true);
    } finally {
      RIVALRIES.pop();
    }
  });

  it("is quicker with a split dressing room", () => {
    const w = save();
    results(w, "WLLLLL");
    const calm = risk(w).hazard;
    const best = Object.values(w.players).filter((p) => p.clubId === "c11").sort((a, b) => overall(b) - overall(a));
    best[0].transferStatus = "requested";
    best[1].transferStatus = "unsettled";
    expect(risk(w).room!.label).toBe("unrest");
    expect(risk(w).hazard).toBeCloseTo(calm * BOARD_TUNING.unrest, 6);
    best[2].transferStatus = "unsettled";
    expect(risk(w).room!.label).toBe("split");
    expect(risk(w).hazard).toBeCloseTo(calm * BOARD_TUNING.split, 6);
    expect(boardStanding(w)!.reasons.some((r) => /dressing room is split/.test(r))).toBe(true);
  });

  it("doesn't sack a user on or above his target in the summer, and a small chance stays small on Hard", () => {
    const summerAt = (d: Difficulty) => {
      const w = save(d);
      results(w, "LLLLLLLLLLLLLL");
      w.clubs.c11.board!.patience = 0.4;
      return boardStanding(w)!.summer;
    };
    expect(summerAt("hard")).toBeGreaterThan(0);
    const w = save("hard");
    results(w, "WWWWWWWWWWWWWW");
    expect(boardStanding(w)!.summer).toBe(0);
    // Below the floor the difficulty doesn't count.
    const small = (d: Difficulty) => {
      const v = save(d);
      results(v, "LWLWLWLWLWLWLW");
      v.clubs.c11.board!.expected = 1;
      v.clubs.c11.board!.patience = 0.1;
      return boardStanding(v)!.summer;
    };
    expect(small("normal")).toBeLessThan(BOARD_TUNING.summerFloor);
    expect(small("hard")).toBe(small("normal"));
  });
});

describe("the board's briefing", () => {
  it("welcomes a new manager instead of announcing an appointment", () => {
    const w = newGame(syntheticSnapshot(2, 8, 3), {
      userClubId: "c11", startMode: "season-start", seed: 3,
      manager: { name: "New Boss", nationality: "ENG", birthDate: "1980-01-01", background: "pro", formation: "4-3-3", pressing: "medium", tempo: "normal", sackable: true },
    });
    const real = w.clubs.c11.managerName;
    const msg = w.inbox!.find((m) => m.kind === "board")!;
    expect(msg.title).toMatch(/^Welcome to /);
    expect(msg.body).toMatch(/first season/);
    expect(w.news.some((n) => /appoint new manager/.test(n.headline))).toBe(false);
    expect(real).toBe("New Boss");
  });

  it("gives a manager who was already there the board's view of his season, with no grace", () => {
    const w = save();
    const games = results(w, "LLLLLL");
    w.meta.date = addDays(games[5].date, 1);
    postBoardBriefing(w, null);
    const msg = w.inbox!.find((m) => m.title === "The board's view of your season so far")!;
    expect(msg.body).toMatch(/no new-manager grace/);
    expect(msg.body).toMatch(/A bad run/);
    expect(msg.body).toMatch(/You have been in charge since/);
  });

  it("tells a mid-season arrival the board will judge the rebuild first", () => {
    const w = save();
    const games = results(w, "WLWL");
    w.meta.date = addDays(games[3].date, 1);
    userManager(w)!.since = w.meta.date;
    postBoardBriefing(w, "Old Boss");
    const msg = w.inbox!.find((m) => /^Welcome to/.test(m.title))!;
    expect(msg.body).toMatch(/You replace Old Boss/);
    expect(msg.body).toMatch(/mid-season/);
  });
});

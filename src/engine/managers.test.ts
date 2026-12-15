import { describe, expect, it } from "vitest";
import {
  BOARD_TUNING, MANAGER_TUNING, appoint, boardDay, boardStanding, setManagerData, startingJobs, boardConfidence, boardSummer, contractLeft, contractsSummer, jobOffers, managerWage, poachFee, sackUser, takeJob, userManager, freeAgents, managerBoost, managerOf, sack, boardRisk, vacancyFill, styleFromTactics, systemFit,
} from "./managers";
import { newGame, playUntil } from "./season";
import { userAbility } from "./careers";
import { addDays, daysBetween, weekday } from "./calendar";
import { createRng } from "./rng";
import { fakeSimulator, syntheticSnapshot } from "./testing/synthetic";

function setup(seed = 3) {
  return newGame(syntheticSnapshot(2, 8, seed), { userClubId: "c11", startMode: "season-start", seed });
}

describe("managers", () => {
  it("gives every computer club a manager, the user none, and fills the free-agent pool", () => {
    const w = setup();
    for (const club of Object.values(w.clubs)) {
      if (club.id === "c11") expect(club.managerId).toBeNull();
      else expect(managerOf(w, club.id)?.clubId).toBe(club.id);
    }
    expect(freeAgents(w).length).toBe(MANAGER_TUNING.freePool);
    expect(Object.values(w.clubs).every((c) => (c.board?.expected ?? 0) > 0)).toBe(true);
  });

  it("plays the manager's formation and rates players by how they suit his style", () => {
    const w = setup();
    const club = Object.values(w.clubs).find((c) => c.id !== "c11")!;
    const m = managerOf(w, club.id)!;
    expect(club.tactics.formation).toBe(m.style.formation);

    // A runner and a passer of the same level: the pressing side prefers the runner.
    const base = Object.values(w.players).find((p) => p.clubId === club.id && p.positions[0] === "CM")!;
    const runner = { ...base, id: "x1", attrs: { ...base.attrs, stamina: 90, pace: 85, tackling: 80, passing: 55, vision: 55, dribbling: 55 } };
    const passer = { ...base, id: "x1", attrs: { ...base.attrs, stamina: 55, pace: 55, tackling: 55, passing: 90, vision: 85, dribbling: 80 } };
    m.style = { ...m.style, pressing: 0.95, possession: 0.1, directness: 0.5 };
    expect(systemFit(w, runner)).toBeGreaterThan(systemFit(w, passer));
    m.style = { ...m.style, pressing: 0.1, possession: 0.95 };
    expect(systemFit(w, passer)).toBeGreaterThan(systemFit(w, runner));
  });

  it("follows the user's own tactics at his club", () => {
    const w = setup();
    const style = styleFromTactics({ ...w.clubs.c11.tactics, pressing: "high", tempo: "fast" });
    expect(style.pressing).toBeGreaterThan(0.6);
    expect(style.directness).toBeGreaterThan(0.6);
    expect(managerBoost(w, "c11")).toBe(0);
  });

  it("better managers lift their teams; a caretaker does not", () => {
    const w = setup();
    const club = Object.values(w.clubs).find((c) => c.id !== "c11")!;
    const m = managerOf(w, club.id)!;
    m.ability = 85;
    const good = managerBoost(w, club.id);
    m.ability = 50;
    expect(good).toBeGreaterThan(managerBoost(w, club.id));
    expect(good).toBeLessThanOrEqual(MANAGER_TUNING.maxBoost);
  });

  it("judges the game's own managers the way it judges the user: a bad run, not a bad place", () => {
    const run = (r: string) => {
      const w = setup();
      const club = Object.values(w.clubs).find((c) => c.id !== "c11")!;
      club.board = { expected: 2, patience: 1 };
      managerOf(w, club.id)!.since = "2025-07-01";
      const games = w.fixtures.filter((f) => f.competitionId === club.leagueId && (f.homeId === club.id || f.awayId === club.id)).sort((a, b) => a.date.localeCompare(b.date));
      [...r].forEach((x, i) => {
        const [us, them] = x === "W" ? [3, 0] : [0, 3];
        games[i].result = games[i].homeId === club.id ? { homeGoals: us, awayGoals: them } : { homeGoals: them, awayGoals: us };
      });
      return boardRisk(w, club, managerOf(w, club.id)!, addDays(games[r.length - 1].date, 1)).hazard;
    };
    expect(run("WWWWWWWW")).toBe(0);
    expect(run("LLLLLLLL")).toBeGreaterThan(0.02);
    // A short dip isn't a bad run yet (Normal's five games).
    expect(run("WWWWWLLL")).toBe(0);
  });

  it("fills most vacancies within days, as real clubs do", () => {
    const days = (summer: boolean) => Array.from({ length: 400 }, (_, i) => daysBetween("2026-10-05", vacancyFill(createRng(i + 1), "2026-10-05", summer))).sort((a, b) => a - b);
    const inSeason = days(false);
    const summer = days(true);
    expect(inSeason[200]).toBeLessThanOrEqual(2);
    expect(inSeason.filter((d) => d <= 7).length / 400).toBeGreaterThan(0.7);
    expect(summer[200]).toBeGreaterThan(inSeason[200]);
    expect(Math.max(...summer)).toBeLessThanOrEqual(60);
  });

  it("sacks, puts a caretaker in, then appoints and records it", () => {
    const w = setup();
    const club = Object.values(w.clubs).find((c) => c.id !== "c11")!;
    const old = managerOf(w, club.id)!;
    sack(w, club, "2026-10-05", 18, false);
    expect(club.managerId).toBeNull();
    expect(club.vacancy).toBeDefined();
    expect(old.clubId).toBeNull();
    expect(old.career.at(-1)!.left).toBe("sacked");
    const m = appoint(w, club, club.vacancy!.fillOn);
    expect(club.managerId).toBe(m.id);
    expect(m.id).not.toBe(old.id);
    expect(club.vacancy).toBeUndefined();
    expect(w.managerMoves!.map((x) => x.how)).toEqual(["sacked", "appointed"]);
    expect(w.news.some((n) => n.headline.includes("sack"))).toBe(true);
  });

  it("runs a season: managers keep records, every club ends with a manager or a caretaker", () => {
    const w = setup(9);
    playUntil(w, fakeSimulator, () => false, 420);
    for (const club of Object.values(w.clubs)) {
      if (club.id === "c11") continue;
      expect(!!club.managerId || !!club.vacancy).toBe(true);
    }
    const games = Object.values(w.managers!).flatMap((m) => m.career).reduce((n, s) => n + (s.p ?? 0), 0);
    expect(games).toBeGreaterThan(100);
  }, 30_000);

  it("lets the user be his own manager: his style, his board, the sack and a new job", () => {
    const w = newGame(syntheticSnapshot(2, 8, 3), {
      userClubId: "c11", startMode: "season-start", seed: 3,
      manager: { name: "Alex Tester", nationality: "ENG", birthDate: "1980-01-01", background: "unknown", formation: "3-5-2", pressing: "high", tempo: "fast", sackable: true },
    });
    const me = userManager(w)!;
    expect(me.name).toBe("Alex Tester");
    expect(me.reputation).toBe(MANAGER_TUNING.background.unknown);
    expect(w.clubs.c11.managerId).toBe(me.id);
    expect(w.clubs.c11.tactics.formation).toBe("3-5-2");
    expect(boardConfidence(w)?.label).toBe("Secure");
    // An unknown manager pulls players less than his club does.
    expect(w.clubs.c11.managerPull).toBeLessThan(0);

    sackUser(w, w.meta.date, 18, false);
    const s = w.meta.sacked!;
    expect(s.clubId).toBe("c11");
    expect(s.offers.length).toBeGreaterThanOrEqual(3);
    expect(s.offers).not.toContain("c11");
    expect(me.clubId).toBeNull();

    const next = s.offers[0];
    expect(takeJob(w, "c11").ok).toBe(false);
    expect(takeJob(w, next).ok).toBe(true);
    expect(w.meta.userClubId).toBe(next);
    expect(w.clubs[next].managerId).toBe(me.id);
    expect(w.meta.sacked).toBeNull();
    expect(me.career.map((x) => x.clubId)).toEqual(["c11", next]);
    // The old club appoints its own manager a couple of days later.
    playUntil(w, fakeSimulator, () => !!w.clubs.c11.managerId, 10);
    expect(managerOf(w, "c11")?.user).toBeFalsy();
    expect(managerOf(w, "c11")).not.toBeNull();
    expect(jobOffers(w, next).length).toBeGreaterThan(0);
  });

  it("lets the user play as his club's real manager, with the real man's record and ability", () => {
    setManagerData({
      version: "test",
      managers: [{
        id: "m-real", name: "Real Boss", birthDate: "1965-02-24", nationality: "GER", real: true, ability: 92, reputation: 97,
        style: { formation: "4-3-3", pressing: 0.86, possession: 0.98, directness: 0.17, youth: 0.9, rotation: 0.03, known: true },
        career: [
          { clubId: null, club: "Somewhere", from: "2019-11-03", to: "2021-06-30" },
          { clubId: "c11", club: "Club 11", from: "2024-05-29", to: null },
        ],
      }],
      jobs: { aug: { c11: "m-real" }, dec: { c11: "m-real" } },
    });
    try {
      const w = newGame(syntheticSnapshot(2, 8, 3), {
        userClubId: "c11", startMode: "season-start", seed: 3,
        manager: { name: "", nationality: "ENG", birthDate: "1986-01-01", background: "coach", formation: "4-3-3", pressing: "high", tempo: "slow", sackable: true, realId: "m-real" },
      });
      const me = userManager(w)!;
      expect(me).toMatchObject({ name: "Real Boss", nationality: "GER", birthDate: "1965-02-24", reputation: 97, real: true, user: true, since: "2024-05-29" });
      expect(me.ability).toBe(92);
      // Boards rate him as the real man, moved by his results from here.
      expect(userAbility(w)).toBe(92);
      // In matches it adds nothing: that part is up to the user.
      expect(managerBoost(w, "c11")).toBe(0);
      expect(me.career).toHaveLength(2);
      expect(w.clubs.c11.managerName).toBe("Real Boss");
      // He is no longer a free agent another club could hire.
      expect(w.managers!["m-real"]).toBeUndefined();
      expect(freeAgents(w).some((m) => m.name === "Real Boss")).toBe(false);
      // A famous manager pulls players more than his club does.
      expect(w.clubs.c11.managerPull).toBeGreaterThan(0);
    } finally {
      setManagerData(null);
    }
  });

  it("starts a Today save with the managers in charge this week, when the real world has changed since the records", () => {
    const style = { formation: "4-3-3", pressing: 0.5, possession: 0.5, directness: 0.5, youth: 0.5, rotation: 0.1, known: true } as const;
    const man = (id: string, name: string, club: string | null, fotmobId?: number) => ({
      id, name, birthDate: "1975-01-01", nationality: "ESP", real: true, ability: 70, reputation: 70, style, fotmobId,
      career: club ? [{ clubId: club, club, from: "2024-07-01", to: null }] : [{ clubId: null, club: "Elsewhere", from: "2020-07-01", to: "2024-06-30" }],
    });
    setManagerData({
      version: "test",
      managers: [man("m-a", "Alpha Coach", "c12", 101), man("m-b", "Beta Coach", "c13", 202), man("m-c", "Gamma Coach", null)],
      jobs: { aug: { c12: "m-a", c13: "m-b" }, dec: { c12: "m-a", c13: "m-b" } },
      fotmob: { c12: 101, c13: 202 },
    });
    try {
      const snap = syntheticSnapshot(2, 8, 3);
      const club = (id: string) => snap.clubs.find((c) => c.id === id)!;
      // This week: Beta has moved from c13 to c12, and c13 has hired Gamma, who was out of work.
      club("c12").source = { fotmobId: 1, managerFotmobId: 202 };
      club("c12").managerName = "Beta Coach";
      club("c13").source = { fotmobId: 2, managerFotmobId: 303 };
      club("c13").managerName = "Gamma Coach";
      club("c14").source = { fotmobId: 3, managerFotmobId: 404 };
      club("c14").managerName = "Someone New";

      const r = startingJobs({ version: "t", managers: [], jobs: { aug: {}, dec: {} } }, snap.clubs, true);
      expect(r.left).toEqual([]);

      const w = newGame(snap, { userClubId: "c11", startMode: "live", seed: 3 });
      expect(w.clubs.c12.managerName).toBe("Beta Coach");
      expect(w.clubs.c13.managerName).toBe("Gamma Coach");
      expect(w.managers!["m-a"].clubId).toBeNull();
      expect(freeAgents(w).some((m) => m.id === "m-a")).toBe(true);
      expect(w.managers!["m-b"].career.filter((s) => !s.to).map((s) => s.clubId)).toEqual(["c12"]);
      // A club with no job in the records keeps FotMob's name for its made-up manager.
      expect(w.clubs.c14.managerName).toBe("Someone New");

      // A Start of Season save keeps August's managers.
      const aug = newGame(snap, { userClubId: "c11", startMode: "season-start", seed: 3 });
      expect(aug.clubs.c12.managerName).toBe("Alpha Coach");
      expect(aug.clubs.c13.managerName).toBe("Beta Coach");
    } finally {
      setManagerData(null);
    }
  });

  it("never guesses a style: a club's own way for a manager the records don't have, a real coach's for a made-up one", () => {
    const measured = { formation: "4-3-3", pressing: 0.9, possession: 0.95, directness: 0.05, youth: 0.4, rotation: 0.02, known: true, basis: "manager" } as const;
    const clubWay = { formation: "3-5-2", pressing: 0.2, possession: 0.3, directness: 0.85, youth: 0.6, rotation: 0.04, known: true, basis: "club" } as const;
    setManagerData({
      version: "test",
      managers: [{ id: "m-real", name: "Real Boss", birthDate: "1970-01-01", nationality: "ESP", real: true, ability: 80, reputation: 80,
        style: measured, career: [{ clubId: "c12", club: "Club 12", from: "2024-07-01", to: null }] }],
      jobs: { aug: { c12: "m-real" }, dec: { c12: "m-real" } },
      clubStyles: { c14: clubWay },
    });
    try {
      const w = newGame(syntheticSnapshot(2, 8, 3), { userClubId: "c11", startMode: "season-start", seed: 3 });
      // c14 has no manager in the records: his side plays the club's own way.
      expect(managerOf(w, "c14")!.style).toMatchObject({ basis: "club", directness: 0.85, formation: "3-5-2" });
      expect(w.clubs.c14.tactics.formation).toBe("3-5-2");
      // Made-up coaches take a real coach's measured style, give or take a little.
      const made = Object.values(w.managers!).filter((m) => !m.real && !m.clubId);
      expect(made.length).toBeGreaterThan(0);
      for (const m of made) {
        expect(m.style).toMatchObject({ known: true, basis: "model" });
        expect(Math.abs(m.style.possession - 0.95)).toBeLessThan(0.2);
      }
      // A real manager with no games to measure takes over at c14: his side plays the club's way.
      const unmeasured = Object.values(w.managers!).find((m) => !m.clubId)!;
      unmeasured.style = { ...unmeasured.style, known: false, basis: undefined };
      unmeasured.reputation = w.clubs.c14.reputation;
      for (const m of Object.values(w.managers!)) if (m !== unmeasured && !m.clubId) m.retired = w.meta.date;
      // Nobody worth poaching from a bigger club.
      for (const c of Object.values(w.clubs)) if (c.id !== "c14") c.reputation = 100;
      const c14 = w.clubs.c14;
      Object.assign(w.managers![c14.managerId!], { clubId: null, retired: w.meta.date });
      c14.managerId = null;
      const hired = appoint(w, c14, w.meta.date);
      expect(hired.id).toBe(unmeasured.id);
      expect(hired.style).toMatchObject({ known: true, basis: "club", directness: 0.85 });
    } finally {
      setManagerData(null);
    }
  });

  it("gives every manager a contract, paid by his club, worth more at a bigger club", () => {
    const w = setup();
    for (const club of Object.values(w.clubs)) {
      const m = managerOf(w, club.id);
      if (!m) continue;
      expect(m.contract!.until >= "2027-06-30").toBe(true);
      expect(m.contract!.wage).toBeGreaterThanOrEqual(MANAGER_TUNING.minWage);
    }
    const club = w.clubs.c12;
    const small = managerWage({ ...club, finances: { ...club.finances, revenueBase: 40_000_000 } }, 60);
    const big = managerWage({ ...club, finances: { ...club.finances, revenueBase: 500_000_000 } }, 60);
    expect(big).toBeGreaterThan(5 * small);
  });

  it("pays off a sacked manager's contract and makes a poaching club pay his old one", () => {
    const w = setup();
    const club = w.clubs.c12;
    const m = managerOf(w, club.id)!;
    const owed = contractLeft(m, w.meta.date);
    expect(owed).toBeGreaterThan(0);
    const before = club.finances.balance;
    sack(w, club, w.meta.date, 15, false);
    expect(before - club.finances.balance).toBe(owed);
    expect(club.finances.ledger?.expenses.compensation).toBe(owed);
    expect(m.contract).toBeUndefined();

    // A much bigger club takes the manager of a small one, and pays for him.
    const big = w.clubs.c13;
    const small = w.clubs.c14;
    const target = managerOf(w, small.id)!;
    target.ability = 99;
    target.reputation = big.reputation;
    small.reputation = big.reputation - 20;
    for (const f of Object.values(w.managers!)) if (!f.clubId) f.reputation = 1;
    big.finances.balance = 500_000_000;
    const fee = poachFee(target, w.meta.date);
    const smallBefore = small.finances.balance;
    expect(appoint(w, big, w.meta.date).id).toBe(target.id);
    expect(small.finances.balance - smallBefore).toBe(fee);
    expect(small.finances.ledger?.income.compensation).toBe(fee);
    expect(target.contract!.until >= "2028-06-30").toBe(true);
  });

  it("renews contracts that run out when the club met its target, and lets them go when it fell well short", () => {
    const w = setup();
    const [good, bad] = [w.clubs.c12, w.clubs.c13];
    const mg = managerOf(w, good.id)!;
    const mb = managerOf(w, bad.id)!;
    w.meta.date = "2027-05-30";
    mg.contract!.until = mb.contract!.until = "2027-06-30";
    const league = w.leagues.find((l) => l.clubIds.includes(good.id))!;
    const order = [good.id, ...league.clubIds.filter((id) => id !== good.id && id !== bad.id), bad.id];
    good.board!.expected = 3;
    bad.board!.expected = 2;
    contractsSummer(w, { [league.id]: order.map((clubId) => ({ clubId })) });
    expect(mg.clubId).toBe(good.id);
    expect(mg.contract!.until).toBe("2029-06-30");
    expect(mb.clubId).toBeNull();
    expect(bad.vacancy).toBeDefined();
    expect(mb.career[mb.career.length - 1].left).toBe("contract");
  });

  it("never sacks a user who turned sackings off", () => {
    const w = newGame(syntheticSnapshot(2, 8, 3), {
      userClubId: "c11", startMode: "season-start", seed: 3,
      manager: { name: "Safe", nationality: "ESP", birthDate: "1975-01-01", background: "pro", formation: "4-3-3", pressing: "medium", tempo: "normal", sackable: false },
    });
    w.clubs.c11.board!.expected = 1;
    const tables = Object.fromEntries(w.leagues.map((l) => [l.id, l.clubIds.map((clubId) => ({ clubId })).reverse()]));
    boardSummer(w, tables, new Set(["c11"]));
    expect(w.meta.sacked ?? null).toBeNull();
    expect(userManager(w)!.clubId).toBe("c11");
    // And always renews his contract.
    userManager(w)!.contract!.until = "2027-06-30";
    w.meta.date = "2027-05-30";
    contractsSummer(w, tables);
    expect(w.meta.sacked ?? null).toBeNull();
    expect(userManager(w)!.contract!.until).toBe("2029-06-30");
  });

  it("shows where the user stands, warns him first, and only then sacks him", () => {
    const w = newGame(syntheticSnapshot(2, 8, 3), {
      userClubId: "c11", startMode: "season-start", seed: 3,
      manager: { name: "Warned", nationality: "ENG", birthDate: "1980-01-01", background: "pro", formation: "4-3-3", pressing: "medium", tempo: "normal", sackable: true },
    });
    const league = w.clubs.c11.leagueId;
    const played = () => w.fixtures.filter((f) => f.result && f.competitionId === league && (f.homeId === "c11" || f.awayId === "c11")).length;
    expect(boardStanding(w)!.judged).toBe(false);
    playUntil(w, fakeSimulator, () => played() >= 6, 200);
    // Six straight defeats, against a board that wants the title.
    const mineGames = () => w.fixtures.filter((f) => f.competitionId === league && (f.homeId === "c11" || f.awayId === "c11")).sort((a, b) => a.date.localeCompare(b.date));
    const lose = (f: (typeof w.fixtures)[number]) => { f.result = f.homeId === "c11" ? { homeGoals: 0, awayGoals: 3 } : { homeGoals: 3, awayGoals: 0 }; };
    mineGames().filter((f) => f.result).forEach(lose);
    const board = w.clubs.c11.board!;
    board.expected = 1;
    board.patience = 1;
    // Past his first season, with a name like the club's: no extra time.
    const you = userManager(w)!;
    you.since = addDays(w.meta.date, -400);
    you.reputation = w.clubs.c11.reputation;
    const st = boardStanding(w)!;
    expect(st.judged).toBe(true);
    expect(st.label).toBe("Your job is on the line");
    expect(st.confidence).toBeLessThan(30);
    expect(st.form.length).toBe(5);
    expect(st.reasons.some((r) => /A bad run: 6 league games/.test(r))).toBe(true);
    let monday = w.meta.date;
    while (weekday(monday) !== 1) monday = addDays(monday, 1);
    w.boardWatch = undefined;
    // The first bad Monday brings a warning, not the sack...
    boardDay(w, monday);
    expect(w.meta.sacked ?? null).toBeNull();
    expect(w.inbox!.some((m) => m.title === "Last warning from the board")).toBe(true);
    // ...after another defeat, the next one can (made certain here).
    const nextGame = mineGames().find((f) => !f.result)!;
    lose(nextGame);
    let after = addDays(nextGame.date, 1);
    while (weekday(after) !== 1) after = addDays(after, 1);
    const keep = { ...BOARD_TUNING };
    Object.assign(BOARD_TUNING, { base: 1, max: 1, cap: 1 });
    try {
      boardDay(w, after);
    } finally {
      Object.assign(BOARD_TUNING, keep);
    }
    expect(w.meta.sacked?.clubId).toBe("c11");
  });

  it("keeps a user who did well, and tells him so", () => {
    const w = newGame(syntheticSnapshot(2, 8, 3), {
      userClubId: "c11", startMode: "season-start", seed: 3,
      manager: { name: "Kept", nationality: "ENG", birthDate: "1980-01-01", background: "pro", formation: "4-3-3", pressing: "medium", tempo: "normal", sackable: true },
    });
    w.clubs.c11.board!.expected = 8;
    const tables = Object.fromEntries(w.leagues.map((l) => [l.id, [...l.clubIds].sort((a, b) => (b === "c11" ? 1 : 0) - (a === "c11" ? 1 : 0)).map((clubId) => ({ clubId }))]));
    boardSummer(w, tables, new Set());
    expect(w.meta.sacked ?? null).toBeNull();
    expect(w.inbox!.some((m) => m.title === "The board keeps faith in you")).toBe(true);
  });
});

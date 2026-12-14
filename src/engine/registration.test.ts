import { describe, expect, it } from "vitest";
import {
  countsAsNonEu, eligible, noticeSquadLimit, nonEuCount, settleStartingPassports, signingBlock, solidarityPayment, squadLimitBlock, updateRegistrations, userListNotices,
} from "./registration";
import { overall } from "./ratings";
import { newGame } from "./season";
import { meetPitchLimit, meetSheetMinimum } from "./sim-adapter";
import { buildTeamSheet, createMatch, makeSubstitution, simulateToEnd } from "./match";
import { syntheticSnapshot } from "./testing/synthetic";
import type { Club, Player } from "./types";
import type { GameWorld } from "./world";


function world(): GameWorld {
  const snap = syntheticSnapshot(2, 6, 5);
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 5 });
}

function squad(w: GameWorld, club: Club): Player[] {
  return Object.values(w.players).filter((p) => p.clubId === club.id);
}

/** Give a club exactly n players of a kind: others are moved out. */
function shape(w: GameWorld, club: Club, players: Partial<Player>[]): Player[] {
  const mine = squad(w, club);
  const others = Object.values(w.players).filter((p) => p.clubId && p.clubId !== club.id && p.clubId !== w.meta.userClubId);
  const all = [...mine, ...others];
  for (const p of mine.slice(players.length)) p.clubId = null;
  // Newcomers: none of them counts as part of the starting squad.
  return players.map((x, i) => Object.assign(all[i], { clubId: club.id, birthDate: "1996-03-01", passports: undefined, academy: false, trainedAt: null, trainedIn: null, loanFrom: null, startClubs: undefined, ...x }));
}

describe("registration", () => {
  it("won't let a signing break the list, and names the weakest players to move on", () => {
    const w = world();
    const club = w.clubs[w.meta.userClubId];
    club.leagueId = "eng1";
    club.country = "ENG";
    const ps = shape(w, club, [
      ...Array.from({ length: 17 }, () => ({ nationality: "BRA" })),
      ...Array.from({ length: 6 }, () => ({ nationality: "ENG", trainedIn: "ENG" })),
    ]);
    const target = Object.values(w.players).find((q) => q.clubId && q.clubId !== club.id)!;
    Object.assign(target, { nationality: "BRA", passports: undefined, birthDate: "1995-01-01", trainedAt: null, trainedIn: null, startClubs: undefined });
    const block = squadLimitBlock(w, club, target)!;
    expect(block).not.toBeNull();
    expect(block.makeRoom).toHaveLength(1);
    const weakest = ps.slice(0, 17).sort((a, b) => overall(a) - overall(b))[0];
    expect(block.makeRoom[0].id).toBe(weakest.id);
    expect(block.text).toContain(weakest.name);
    // An English-trained player still fits, and so does an under-21.
    expect(squadLimitBlock(w, club, { ...target, trainedIn: "ENG" })).toBeNull();
    expect(squadLimitBlock(w, club, { ...target, birthDate: "2008-01-01" })).toBeNull();
    // The user hears about it, with the way to his squad.
    noticeSquadLimit(w, target, block);
    expect(w.inbox?.[0]).toMatchObject({ title: `No room to register ${target.name}`, link: { to: "/squad" } });
    // Once the weakest goes, there is room.
    weakest.clubId = null;
    expect(squadLimitBlock(w, club, target)).toBeNull();
  });

  it("tells the user when one of his own players can't be registered", () => {
    const w = world();
    const club = w.clubs[w.meta.userClubId];
    club.leagueId = "eng1";
    club.country = "ENG";
    const ps = shape(w, club, Array.from({ length: 18 }, () => ({ nationality: "BRA" })));
    updateRegistrations(w, true);
    const out = w.registration![club.id].league!.out;
    expect(out).toHaveLength(1);
    userListNotices(w);
    const msg = w.inbox!.find((m) => m.title === `${w.players[out[0]].name} can't be registered`)!;
    expect(msg.body).toMatch(/sell, loan out or release/);
    expect(ps.length).toBe(18);
  });

  it("keeps the starting squad whole over a limit; newcomers must fit around it", () => {
    const w = world();
    const club = Object.values(w.clubs)[1];
    club.leagueId = "tur1";
    club.country = "TUR";
    const ps = shape(w, club, Array.from({ length: 17 }, () => ({ nationality: "BRA" })));
    for (const p of ps.slice(0, 16)) p.startClubs = [club.id];
    updateRegistrations(w, true);
    const reg = w.registration![club.id].league!;
    // All 16 from the start are listed (two over 14, six over the 10 older places); the newcomer isn't.
    expect(reg.listed.length).toBe(16);
    expect(reg.out).toEqual([ps[16].id]);
    // One of them is sold: he has to fit at his new club like anyone else.
    ps[0].startClubs = undefined;
    updateRegistrations(w, true);
    expect(w.registration![club.id].league!.out).toContain(ps[0].id);
  });

  it("Süper Lig: 14 foreign players, at most 10 born before 2004; Turks and Turkic nationals free", () => {
    const w = world();
    const club = Object.values(w.clubs)[1];
    club.leagueId = "tur1";
    club.country = "TUR";
    const ps = shape(w, club, [
      ...Array.from({ length: 13 }, () => ({ nationality: "BRA" })),
      ...Array.from({ length: 2 }, () => ({ nationality: "BRA", birthDate: "2005-02-01" })),
      ...Array.from({ length: 8 }, () => ({ nationality: "TUR" })),
      { nationality: "AZE" },
      { nationality: "BRA", passports: ["TUR"] },
    ]);
    updateRegistrations(w, true);
    const reg = w.registration![club.id].league!;
    expect(reg.listed.length).toBe(12);
    expect(reg.out.length).toBe(3);
    expect(reg.out.every((id) => w.players[id].birthDate < "2004-01-01")).toBe(true);
    for (const p of ps.slice(13)) expect(eligible(w, p, club.id, "tur1")).toBe(true);
  });

  it("Pro League: six players trained in Belgium on every team sheet", () => {
    const w = world();
    const club = Object.values(w.clubs)[1];
    club.leagueId = "bel1";
    club.country = "BEL";
    const ps = shape(w, club, [
      ...Array.from({ length: 18 }, () => ({ nationality: "FRA", trainedIn: "FRA" })),
      ...Array.from({ length: 8 }, () => ({ nationality: "BEL", trainedIn: "BEL" })),
    ]);
    // Make the Belgian-trained players the weakest, so the best eleven and bench hold none.
    for (const p of ps.slice(18)) for (const k of Object.keys(p.attrs) as (keyof Player["attrs"])[]) p.attrs[k] = 30;
    for (const p of ps.slice(18, 20)) p.positions = ["GK"];
    const sheet = buildTeamSheet(club.id, ps, club.tactics, { benchSize: 9 });
    const count = () => [...sheet.starters, ...sheet.bench].filter((x) => w.players[x.id].trainedIn === "BEL").length;
    expect(count()).toBeLessThan(6);
    const starters = sheet.starters.map((x) => x.id);
    meetSheetMinimum(sheet, ps, club, 6, w.meta.date, 9);
    expect(count()).toBe(6);
    expect(sheet.starters.map((x) => x.id)).toEqual(starters);
    expect(sheet.bench.length).toBe(9);
    expect(sheet.bench.some((x) => x.positions[0] === "GK")).toBe(true);
  });

  it("Premier League: at most 17 players not trained in England, under-21s free", () => {
    const w = world();
    const club = Object.values(w.clubs)[1];
    club.leagueId = "eng1";
    club.country = "ENG";
    const ps = shape(w, club, [
      ...Array.from({ length: 20 }, () => ({ nationality: "BRA" })),
      ...Array.from({ length: 5 }, () => ({ nationality: "ENG", trainedIn: "ENG" })),
      { nationality: "BRA", birthDate: "2007-05-01" },
    ]);
    updateRegistrations(w, true);
    const reg = w.registration![club.id].league!;
    expect(reg.out.length).toBe(3);
    expect(reg.listed.length).toBe(22);
    // The under-21 is on no list and plays.
    expect(eligible(w, ps[25], club.id, "eng1")).toBe(true);
    expect(ps.filter((p) => !eligible(w, p, club.id, "eng1")).every((p) => p.nationality === "BRA" && !p.trainedIn)).toBe(true);
  });

  it("Serie A: places for club- and Italy-trained players can't go to others", () => {
    const w = world();
    const club = Object.values(w.clubs)[1];
    club.leagueId = "ita1";
    club.country = "ITA";
    shape(w, club, [
      ...Array.from({ length: 22 }, () => ({ nationality: "ARG" })),
      ...Array.from({ length: 6 }, () => ({ nationality: "ARG", trainedIn: "ITA" })),
    ]);
    updateRegistrations(w, true);
    const reg = w.registration![club.id].league!;
    // 17 others, plus 4 Italy-trained in the reserved places (the other 2 count as others).
    expect(reg.listed.length).toBe(21);
    expect(reg.out.length).toBe(7);
  });

  it("LaLiga: three non-EU places; Samoa Agreement states and a second EU passport don't count", () => {
    const w = world();
    const club = Object.values(w.clubs)[1];
    club.leagueId = "esp1";
    club.country = "ESP";
    shape(w, club, [
      ...Array.from({ length: 4 }, () => ({ nationality: "BRA" })),
      { nationality: "SEN" },
      { nationality: "ARG", passports: ["ITA"] },
      ...Array.from({ length: 14 }, () => ({ nationality: "ESP" })),
    ]);
    const ps = squad(w, club);
    expect(countsAsNonEu(ps.find((p) => p.nationality === "SEN")!, "ESP")).toBe(false);
    expect(countsAsNonEu(ps.find((p) => p.nationality === "ARG")!, "ESP")).toBe(false);
    expect(countsAsNonEu(ps[0], "ENG")).toBe(false);
    updateRegistrations(w, true);
    expect(w.registration![club.id].league!.out.length).toBe(1);
    // A new non-EU signing is refused while the places are full.
    const target = Object.values(w.players).find((p) => p.clubId && p.clubId !== club.id)!;
    Object.assign(target, { nationality: "COL", passports: undefined, birthDate: "1998-01-01" });
    expect(signingBlock(w, club, target)).toMatch(/non-EU/);
    // At the start of a game the real club is assumed to comply: its longest-serving extra is given papers.
    settleStartingPassports(w);
    expect(nonEuCount(w, club)).toBe(3);
  });

  it("Ligue 1 counts players with Maghreb association agreements as free; Serie B signs no non-EU player from abroad", () => {
    const w = world();
    const [, fr, it_] = Object.values(w.clubs);
    Object.assign(fr, { leagueId: "fra1", country: "FRA" });
    Object.assign(it_, { leagueId: "ita2", country: "ITA" });
    shape(w, fr, [...Array.from({ length: 4 }, () => ({ nationality: "BRA" })), { nationality: "MAR" }, ...Array.from({ length: 15 }, () => ({ nationality: "FRA" }))]);
    expect(nonEuCount(w, fr)).toBe(4);
    const target = Object.values(w.players).find((p) => p.clubId && ![fr.id, it_.id].includes(p.clubId))!;
    Object.assign(target, { nationality: "URU", passports: undefined, birthDate: "1998-01-01" });
    expect(signingBlock(w, fr, target)).toMatch(/non-EU/);
    expect(signingBlock(w, it_, target)).toMatch(/Serie B/);
    target.passports = ["ITA"];
    expect(signingBlock(w, it_, target)).toBeNull();
  });

  it("FIFA Article 19: no move abroad under 18, except an EU national within the EU from 16", () => {
    const w = world();
    const [eng, esp, fra] = Object.values(w.clubs);
    Object.assign(eng, { country: "ENG", leagueId: "eng1" });
    Object.assign(esp, { country: "ESP", leagueId: "esp1" });
    Object.assign(fra, { country: "FRA", leagueId: "fra1" });
    const kid = squad(w, esp)[0];
    const y = Number(w.meta.date.slice(0, 4));
    Object.assign(kid, { birthDate: `${y - 17}-01-01`, nationality: "ESP", passports: undefined });
    expect(signingBlock(w, eng, kid)).toMatch(/FIFA/);
    expect(signingBlock(w, fra, kid)).toBeNull();
    kid.nationality = "ARG";
    expect(signingBlock(w, fra, kid)).toMatch(/FIFA/);
  });

  it("Athletic Club only signs Basque players", () => {
    const w = world();
    const [club, other] = Object.values(w.clubs);
    Object.assign(club, { name: "Athletic Club", shortName: "Athletic", country: "ESP", leagueId: "esp1" });
    const p = squad(w, other)[0];
    Object.assign(p, { basque: false, nationality: "ESP", birthDate: "1998-01-01" });
    expect(signingBlock(w, club, p)).toMatch(/Basque/);
    p.basque = true;
    expect(signingBlock(w, club, p)).toBeNull();
  });

  it("pays FIFA solidarity to the training club only on an international move", () => {
    const w = world();
    const [a, b, c] = Object.values(w.clubs);
    Object.assign(a, { country: "ENG" });
    Object.assign(b, { country: "ENG" });
    Object.assign(c, { country: "ESP" });
    const p = squad(w, b)[0];
    p.trainedAt = a.id;
    expect(solidarityPayment(w, p, c, b.id, 10_000_000)).toEqual({ clubId: a.id, amount: 250_000 });
    expect(solidarityPayment(w, p, Object.assign({}, c, { country: "ENG" }), b.id, 10_000_000)).toBeNull();
    p.trainedAt = c.id;
    // A foreign training club is paid on a domestic move too.
    const d = Object.values(w.clubs)[3];
    Object.assign(d, { country: "ENG" });
    expect(solidarityPayment(w, p, d, b.id, 10_000_000)?.clubId).toBe(c.id);
  });

  it("Switzerland: at most 5 foreigners on the pitch, in the XI and through substitutions", () => {
    const w = world();
    const club = Object.values(w.clubs)[1];
    club.leagueId = "sui1";
    club.country = "SUI";
    // 9 Brazilians (foreign), a Brazilian trained in Switzerland and an Englishman (not foreign), 9 Swiss.
    const ps = shape(w, club, [
      ...Array.from({ length: 9 }, () => ({ nationality: "BRA" })),
      { nationality: "BRA", trainedIn: "SUI" },
      { nationality: "ENG" },
      ...Array.from({ length: 9 }, () => ({ nationality: "SUI" })),
    ]);
    // Make the foreigners the best players, so the assistant would pick them all.
    for (const p of ps.slice(0, 9)) for (const k of Object.keys(p.attrs) as (keyof Player["attrs"])[]) p.attrs[k] = Math.min(99, p.attrs[k] + 15);
    const foreign = new Set(ps.slice(0, 9).map((p) => p.id));
    const sheet = buildTeamSheet(club.id, ps, club.tactics, { date: w.meta.date, benchSize: 9 });
    expect(sheet.starters.filter((x) => foreign.has(x.id)).length).toBeGreaterThan(5);
    meetPitchLimit(sheet, ps, club, "sui1", w.meta.date, 9);
    expect(sheet.starters.filter((x) => foreign.has(x.id)).length).toBe(5);
    expect(new Set(sheet.limit!.ids)).toEqual(foreign);
    // A foreigner can't come on for a Swiss player; he can for another foreigner.
    const other = buildTeamSheet(Object.values(w.clubs)[2].id, squad(w, Object.values(w.clubs)[2]), club.tactics, { date: w.meta.date, benchSize: 9 });
    const m = createMatch({ home: sheet, away: other, seed: 1, autoSubs: { home: false, away: false } });
    const bench = sheet.bench.find((x) => foreign.has(x.id) && x.positions[0] !== "GK")!;
    const swiss = sheet.starters.find((x, i) => i > 0 && !foreign.has(x.id))!;
    expect(makeSubstitution(m, "home", swiss.id, bench.id)).toEqual({ ok: false, reason: "Only 5 foreign players may be on the pitch at once" });
    const out = sheet.starters.find((x) => foreign.has(x.id))!;
    expect(makeSubstitution(m, "home", out.id, bench.id).ok).toBe(true);
    // The assistant's substitutions keep to it too.
    const auto = createMatch({ home: sheet, away: other, seed: 2 });
    simulateToEnd(auto);
    const onPitch = auto.home.pitch.filter((p) => foreign.has(p.id)).length;
    expect(onPitch).toBeLessThanOrEqual(5);
  });

  it("Czechia counts every player outside the EU who takes part; Ukrainians are free", () => {
    const w = world();
    const club = Object.values(w.clubs)[1];
    club.leagueId = "cze1";
    club.country = "CZE";
    const ps = shape(w, club, [
      ...Array.from({ length: 5 }, () => ({ nationality: "NGA" })),
      { nationality: "UKR" },
      ...Array.from({ length: 14 }, () => ({ nationality: "CZE" })),
    ]);
    const sheet = buildTeamSheet(club.id, ps, club.tactics, { date: w.meta.date, benchSize: 9 });
    meetPitchLimit(sheet, ps, club, "cze1", w.meta.date, 9);
    expect(sheet.limit).toMatchObject({ max: 5, appear: true });
    expect(sheet.limit!.ids.length).toBe(5);
    // In the cup there's no limit.
    const cup = buildTeamSheet(club.id, ps, club.tactics, { date: w.meta.date, benchSize: 9 });
    meetPitchLimit(cup, ps, club, "cze-cup", w.meta.date, 9);
    expect(cup.limit).toBeUndefined();
  });

  it("Norway: 16 of 25 places for players developed in Norway; a Norwegian with no record counts", () => {
    const w = world();
    const club = Object.values(w.clubs)[1];
    club.leagueId = "nor1";
    club.country = "NOR";
    shape(w, club, [
      ...Array.from({ length: 12 }, () => ({ nationality: "SWE" })),
      ...Array.from({ length: 14 }, () => ({ nationality: "NOR" })),
    ]);
    updateRegistrations(w, true);
    const reg = w.registration![club.id].league!;
    expect(reg.listed.length).toBe(23);
    expect(reg.out.length).toBe(3);
    expect(reg.out.every((id) => w.players[id].nationality === "SWE")).toBe(true);
  });
});

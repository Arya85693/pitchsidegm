import { describe, expect, it } from "vitest";
import { seasonName, seasonStartYear } from "../calendar";
import { newGame } from "../season";
import { syntheticSnapshot } from "../testing/synthetic";
import type { Player, SeasonStats } from "../types";
import { playingShare, recentSigning, type ShareContext } from "./listing";

function world(startMode: "season-start" | "live" = "season-start") {
  const snap = syntheticSnapshot(1, 6, 1);
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode, seed: 1 });
}

function line(season: string, clubId: string, competitionId: string, minutes: number): SeasonStats {
  return { season, clubId, competitionId, apps: 0, starts: 0, minutes, goals: 0, assists: 0, shots: 0, shotsOnTarget: 0, xg: 0, keyPasses: 0, tackles: 0, interceptions: 0, saves: 0, cleanSheets: 0, yellow: 0, red: 0, ratingSum: 0 };
}

describe("playing time", () => {
  const w = world();
  const league = w.leagues[0];
  const clubId = league.clubIds[1];
  const last = seasonName(seasonStartYear(w.meta.season) - 1);
  const date = `${seasonStartYear(w.meta.season)}-12-14`;
  const player = (stats: SeasonStats[], joined = "2020-07-01"): Player => ({ ...Object.values(w.players).find((p) => p.clubId === clubId)!, stats, joined, medical: undefined });
  const sc = (played: number, lastGames: number): ShareContext => ({ leagues: new Set([league.id]), played: new Map([[clubId, played]]), lastGames: new Map([[clubId, lastGames]]) });

  it("is this season's share once enough games are played", () => {
    expect(playingShare(w, player([line(w.meta.season, clubId, league.id, 450)]), date, sc(10, 34))).toBeCloseTo(0.5, 2);
  });

  it("leans on last season early on, and counts no minutes at the club as none", () => {
    const p = player([line(w.meta.season, clubId, league.id, 360)]);
    // 4 of 8 games: half this season's share (1.0), half last season's (0).
    expect(playingShare(w, p, date, sc(4, 34))).toBeCloseTo(0.5, 2);
    expect(playingShare(w, player([line(last, clubId, league.id, 1530)]), date, sc(0, 34))).toBeCloseTo(0.5, 2);
  });

  it("is unknown for a player who spent last season elsewhere or just arrived", () => {
    expect(playingShare(w, player([line(last, "elsewhere", league.id, 2000)]), date, sc(0, 34))).toBeNull();
    expect(playingShare(w, player([], `${seasonStartYear(w.meta.season)}-07-01`), date, sc(2, 34))).toBeNull();
    expect(recentSigning(player([], `${seasonStartYear(w.meta.season)}-09-01`), date)).toBe(true);
  });
});

describe("the opening review", () => {
  it("lists players at computer clubs from the first day, never the user's", () => {
    for (const mode of ["season-start", "live"] as const) {
      const w = world(mode);
      const listed = Object.values(w.players).filter((p) => p.transferStatus === "listed" || p.transferStatus === "loanListed");
      expect(listed.length).toBeGreaterThan(0);
      expect(listed.every((p) => p.clubId !== w.meta.userClubId || p.academy)).toBe(true);
      expect(listed.every((p) => p.statusReason)).toBe(true);
    }
  });
});

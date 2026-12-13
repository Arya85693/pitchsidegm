import { describe, expect, it } from "vitest";
import { trophiesWon } from "./celebrations";
import type { CompWorld } from "./competitions";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";

function world(): CompWorld {
  const snap = syntheticSnapshot(2, 20, 4);
  const w: CompWorld = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 });
  w.competitions = [];
  return w;
}

/** Plays the user's league: his club wins every match, the rest draw. */
function playLeague(w: CompWorld, leaveLast = false): void {
  const me = w.meta.userClubId;
  const league = w.fixtures.filter((f) => f.competitionId === w.clubs[me].leagueId);
  league.forEach((f, i) => {
    if (leaveLast && i === league.length - 1) return;
    f.result = f.homeId === me ? { homeGoals: 2, awayGoals: 0 } : f.awayId === me ? { homeGoals: 0, awayGoals: 2 } : { homeGoals: 1, awayGoals: 1 };
  });
}

describe("trophies to celebrate", () => {
  it("the league only on the final day, when every match is played", () => {
    const w = world();
    playLeague(w, true);
    expect(trophiesWon(w)).toEqual([]);
    playLeague(w);
    const [t] = trophiesWon(w);
    expect(t.kind).toBe("league");
    expect(t.key).toBe(`${w.meta.season}|${w.clubs[w.meta.userClubId].leagueId}`);
  });

  it("cups he won, but not a promotion play-off", () => {
    const w = world();
    const base = { country: "ENG", season: w.meta.season, clubIds: [], plan: [], rounds: [], winnerId: w.meta.userClubId };
    w.competitions = [
      { ...base, id: "cup", name: "The Cup", shortName: "Cup" },
      { ...base, id: "po", name: "Play-off", shortName: "PO", promotion: { fromLeagueId: "a", toLeagueId: "b" } },
      { ...base, id: "old", name: "Old Cup", shortName: "Old", season: "2020/2021" },
    ] as unknown as CompWorld["competitions"];
    expect(trophiesWon(w).map((t) => t.name)).toEqual(["The Cup"]);
  });
});

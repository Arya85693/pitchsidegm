import { describe, expect, it } from "vitest";
import { newGame } from "../season";
import { syntheticSnapshot } from "../testing/synthetic";
import { scout } from "./search";
import { bestAttributes, groupStats } from "./similarity";

describe("scout search by position", () => {
  it("counts a player's other positions after the main-position players, unless main only", () => {
    const snap = syntheticSnapshot(1, 6, 4);
    const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 });
    const p = Object.values(w.players).find((x) => x.positions[0] === "CB" && x.clubId !== w.meta.userClubId)!;
    p.positions = ["CB", "DM"];
    const rows = scout(w, { positions: ["DM"] }, 2000);
    const row = rows.find((r) => r.player.id === p.id);
    expect(row?.match).toBe("also");
    expect(typeof row?.posRating).toBe("number");
    const firstAlso = rows.findIndex((r) => r.match === "also");
    expect(rows.slice(firstAlso).every((r) => r.match === "also")).toBe(true);
    expect(scout(w, { positions: ["DM"], mainOnly: true }, 2000).every((r) => r.player.positions[0] === "DM")).toBe(true);
  });
});

describe("the scout's Best at", () => {
  it("names a winger's best attacking skills, not a defensive one that is merely rare for a winger", () => {
    const snap = syntheticSnapshot(1, 6, 4);
    const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 });
    const all = Object.values(w.players);
    const p = all.find((x) => x.positions[0] === "RW")!;
    // Like Yamal: a dribbler, and a tackler far better than wingers usually are.
    Object.assign(p.attrs, { dribbling: 96, pace: 88, crossing: 85, tackling: 77, stamina: 86 });
    const best = bestAttributes(p, groupStats(all).ATT, 2);
    expect(best[0]).toBe("dribbling");
    expect(best).not.toContain("tackling");
    // A keeper is best at keeping, whatever else stands out.
    const k = all.find((x) => x.positions[0] === "GK")!;
    expect(bestAttributes(k, groupStats(all).GK, 1)).toEqual(["goalkeeping"]);
  });
});

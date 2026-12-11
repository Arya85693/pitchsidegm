import { describe, expect, it } from "vitest";
import { depthIssues, isLastCover } from "./depth";
import { overall } from "./ratings";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import { expireContracts } from "./transfers/market";

function setup(seed = 4) {
  const snap = syntheticSnapshot(1, 6, seed);
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });
}
const squadOf = (w: ReturnType<typeof setup>, id: string) => Object.values(w.players).filter((p) => p.clubId === id && !p.retired);

describe("squad depth", () => {
  it("knows the last cover for a place and flags the gap", () => {
    const w = setup();
    const id = w.leagues[0].clubIds[2];
    const club = w.clubs[id];
    const keepers = squadOf(w, id).filter((p) => p.positions.includes("GK")).sort((a, b) => overall(b) - overall(a));
    for (const p of keepers.slice(2)) p.clubId = null;
    const squad = squadOf(w, id);
    expect(isLastCover(keepers[1], squad, club, w.meta.date)).toBe(true);
    keepers[1].clubId = null;
    const issues = depthIssues(club, squadOf(w, id), w.meta.date);
    expect(issues.some((i) => i.kind === "cover" && i.group === "GK")).toBe(true);
  });

  it("flags a backup far below the starter and a young squad with no old heads", () => {
    const w = setup();
    const id = w.leagues[0].clubIds[2];
    const club = w.clubs[id];
    const keepers = squadOf(w, id).filter((p) => p.positions.includes("GK")).sort((a, b) => overall(b) - overall(a));
    for (const p of keepers.slice(1)) for (const k of Object.keys(p.attrs) as (keyof typeof p.attrs)[]) p.attrs[k] = Math.max(1, p.attrs[k] - 30);
    for (const p of squadOf(w, id)) p.birthDate = "2004-06-01";
    const issues = depthIssues(club, squadOf(w, id), w.meta.date);
    expect(issues.some((i) => i.kind === "backup" && i.group === "GK")).toBe(true);
    expect(issues.some((i) => i.kind === "experience")).toBe(true);
  });

  it("keeps a club's only backup keeper when his contract ends", () => {
    const w = setup();
    const id = w.leagues[0].clubIds[2];
    const keepers = squadOf(w, id).filter((p) => p.positions.includes("GK")).sort((a, b) => overall(b) - overall(a));
    for (const p of keepers.slice(2)) p.clubId = null;
    const backup = keepers[1];
    backup.contract.expires = 2027;
    backup.birthDate = "1994-01-01";
    // Make him the worst player in the squad, so only cover can keep him.
    for (const k of Object.keys(backup.attrs) as (keyof typeof backup.attrs)[]) backup.attrs[k] = 20;
    expireContracts(w, 2027);
    expect(backup.clubId).toBe(id);
  });
});

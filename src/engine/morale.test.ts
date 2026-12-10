import { describe, expect, it } from "vitest";
import { playingTimeMorale } from "./morale";
import { overall } from "./ratings";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";

function squad() {
  const snap = syntheticSnapshot(1, 4, 2);
  const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 2 });
  return Object.values(w.players)
    .filter((p) => p.clubId === snap.leagues[0].clubIds[0])
    .sort((a, b) => overall(b) - overall(a));
}

describe("playing-time morale", () => {
  it("costs a benched regular morale, more if ambitious", () => {
    const s = squad();
    const [a, b] = s;
    a.morale = b.morale = 60;
    a.personality.ambition = 20;
    b.personality.ambition = 2;
    playingTimeMorale(s, new Set(), () => true);
    expect(a.morale).toBe(58.5);
    expect(b.morale).toBe(59.4);
  });

  it("drifts everyone else back towards content", () => {
    const s = squad();
    const fringe = s[s.length - 1];
    const starter = s[0];
    fringe.morale = 40;
    starter.morale = 90;
    playingTimeMorale(s, new Set([starter.id]), () => true);
    expect(fringe.morale).toBe(41);
    expect(starter.morale).toBe(89);
  });

  it("unsettles an unhappy ambitious player and settles them again", () => {
    const s = squad();
    const p = s[0];
    p.personality.ambition = 15;
    p.morale = 25.5;
    playingTimeMorale(s, new Set(), () => true);
    expect(p.transferStatus).toBe("unsettled");
    p.morale = 50;
    playingTimeMorale(s, new Set([p.id]), () => true);
    expect(p.transferStatus).toBe("none");
  });
});

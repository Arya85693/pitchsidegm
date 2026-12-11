import { describe, expect, it } from "vitest";
import { benchSize } from "./matchday";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";

describe("substitutes on the bench", () => {
  it("follows each competition's rule", () => {
    const snap = syntheticSnapshot(1, 6, 4);
    const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 });
    expect(benchSize(w, "eng1")).toBe(9);
    expect(benchSize(w, "ita1")).toBe(15);
    expect(benchSize(w, "esp2")).toBe(12);
    expect(benchSize(w, "fra2")).toBe(7);
    expect(benchSize(w, "nowhere")).toBe(9);
    const europe = w.competitions?.find((c) => c.kind === "europe");
    if (europe) expect(benchSize(w, europe.id)).toBe(12);
  });
});

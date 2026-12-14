import { describe, expect, it } from "vitest";
import type { League } from "../../engine/types";
import { targetLine, targetWords } from "../lib/board";
import { clubStars } from "./ClubPicker";

const top: League = { id: "x1", name: "X", shortName: "X", country: "ENG", tier: 1, clubIds: Array.from({ length: 20 }, (_, i) => `c${i}`),
  europe: { ucl: [1, 2, 3, 4], uel: [5], uecl: [6] }, relegation: [18, 19, 20] };

describe("club picker", () => {
  it("rates squads in half stars, five at 84 and up", () => {
    expect(clubStars(89)).toBe(5);
    expect(clubStars(84)).toBe(5);
    expect(clubStars(82)).toBe(4.5);
    expect(clubStars(70)).toBe(2.5);
    expect(clubStars(55)).toBe(1);
  });

  it("puts the board's target in words", () => {
    expect(targetWords(1, top)[0]).toBe("Win the title");
    expect(targetWords(4, top)[0]).toBe("Champions League places");
    expect(targetWords(6, top)[0]).toBe("Qualify for Europe");
    expect(targetWords(10, top)[0]).toBe("Top half");
    expect(targetWords(13, top)[0]).toBe("Mid-table");
    expect(targetWords(17, top)[0]).toBe("Avoid relegation");
    expect(targetWords(15, top)[0]).toBe("Avoid relegation");
    expect(targetLine(17, top)).toBe("Stay up: finish 17th or higher");
    expect(targetLine(8, top)).toBe("Finish 8th or higher");
    expect(targetLine(1, top)).toBe("Finish 1st");
    expect(targetWords(2, { ...top, tier: 2 })[0]).toBe("Win promotion");
  });
});

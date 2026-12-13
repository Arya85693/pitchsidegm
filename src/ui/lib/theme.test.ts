import { describe, expect, it } from "vitest";
import { clubAccent, inkOn, isNeutral, kits, luminance, NEUTRAL_ACCENT, themeVars } from "./theme";

describe("club theme", () => {
  it("lightens a dark club colour until it stands out on the dark background", () => {
    const navy = clubAccent({ primary: "#13294B", secondary: "#FFFFFF" });
    expect(luminance(navy)).toBeGreaterThanOrEqual(0.18);
    expect(inkOn(navy)).toBe("#FFFFFF");
  });

  it("keeps a bright colour bright, only toned down a little", () => {
    const yellow = clubAccent({ primary: "#FDE100", secondary: "#111111" });
    expect(yellow).not.toBe("#FDE100");
    expect(luminance(yellow)).toBeGreaterThan(0.6);
    expect(inkOn(yellow)).toBe("#111111");
  });

  it("takes the second colour when the main one is white or black, silver when both are", () => {
    expect(isNeutral(clubAccent({ primary: "#FFFFFF", secondary: "#D7141A" }))).toBe(false);
    expect(clubAccent({ primary: "#111111", secondary: "#FFFFFF" })).toBe(NEUTRAL_ACCENT);
  });

  it("gives the CSS variables for the accent and the text on it", () => {
    const v = themeVars({ primary: "#A50044", secondary: "#1F4FA3" }) as Record<string, string>;
    expect(v["--color-accent"]).toMatch(/^#[0-9A-F]{6}$/);
    expect(v["--color-on-accent"]).toBe(inkOn(v["--color-accent"]));
  });

  it("puts the away side in its second colour when the main ones clash", () => {
    const k = kits({ primary: "#D7141A", secondary: "#FFFFFF" }, { primary: "#C8102E", secondary: "#FDD000" });
    expect(k).toEqual({ home: "#D7141A", away: "#FDD000" });
  });
});

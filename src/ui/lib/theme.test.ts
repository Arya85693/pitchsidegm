import { describe, expect, it } from "vitest";
import { clubAccent, colourDistance, clubPalette, hexRgb, inkOn, isNeutral, kits, luminance, NEUTRAL_ACCENT, surfaceVars, themeVars } from "./theme";

describe("club theme", () => {
  it("Como: blue surfaces with a white accent", () => {
    const como = { primary: "#0047AB", secondary: "#FFFFFF" };
    expect(clubPalette(como)).toEqual({ tint: "#0047AB", accent: NEUTRAL_ACCENT });
    const [r, , b] = hexRgb(surfaceVars(como)["--color-bg"]);
    expect(b).toBeGreaterThan(r);
    expect(luminance(surfaceVars(como)["--color-bg"])).toBeLessThan(0.02);
  });

  it("Dortmund: black surfaces with a yellow accent", () => {
    const bvb = { primary: "#FDE100", secondary: "#111111" };
    expect(clubPalette(bvb).tint).toBeNull();
    const [r, g, b] = hexRgb(surfaceVars(bvb)["--color-bg"]);
    expect(r).toBe(g);
    expect(g).toBe(b);
  });

  it("lightens a dark accent until it stands out on the dark background", () => {
    const red = clubAccent({ primary: "#111111", secondary: "#7A0019" });
    expect(isNeutral(red)).toBe(false);
    expect(luminance(red)).toBeGreaterThanOrEqual(0.18);
  });

  it("keeps a bright colour bright, only toned down a little", () => {
    const yellow = clubAccent({ primary: "#FDE100", secondary: "#111111" });
    expect(yellow).not.toBe("#FDE100");
    expect(luminance(yellow)).toBeGreaterThan(0.6);
    expect(inkOn(yellow)).toBe("#111111");
  });

  it("a black-and-white club is charcoal with a silver-white accent", () => {
    expect(clubPalette({ primary: "#111111", secondary: "#FFFFFF" })).toEqual({ tint: null, accent: NEUTRAL_ACCENT });
  });

  it("gives the CSS variables for the accent and the text on it", () => {
    const v = themeVars({ primary: "#A50044", secondary: "#1F4FA3" }) as Record<string, string>;
    expect(v["--color-accent"]).toMatch(/^#[0-9A-F]{6}$/);
    expect(v["--color-on-accent"]).toBe(inkOn(v["--color-accent"]));
  });

  it("puts the away side in its second colour when the main ones clash", () => {
    const k = kits({ primary: "#D7141A", secondary: "#FFFFFF" }, { primary: "#C8102E", secondary: "#FDD000" });
    expect(k).toMatchObject({ home: "#D7141A", away: "#FDD000" });
  });

  it("gives the away side a change kit when its second is the home kit turned round", () => {
    // Manchester United at home to Arsenal: red with white shorts against white with red shorts.
    const k = kits({ primary: "#C70101", secondary: "#FFFFFF" }, { primary: "#BD0510", secondary: "#FFFFFF" });
    expect(k.home).toBe("#C70101");
    expect(k.homeShorts).toBe("#FFFFFF");
    expect(["#BD0510", "#FFFFFF"]).not.toContain(k.away);
    expect(colourDistance(k.away, "#C70101")).toBeGreaterThan(120);
    expect(colourDistance(k.away, "#FFFFFF")).toBeGreaterThan(120);
  });
});

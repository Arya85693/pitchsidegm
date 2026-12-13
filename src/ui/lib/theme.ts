/**
 * Club colours as a theme: the accent (buttons, the selected tab, highlights) in your club's
 * colour, and gradient bands and washes in a club's two colours. The accent is the club's
 * first real colour (not white, black or grey), lightened until it stands out on the dark
 * background (text on it is white or near-black, whichever reads better); a club in black and
 * white gets silver.
 */
import type { CSSProperties } from "react";
import type { ClubColors } from "../../engine/types";

type RGB = [number, number, number];

export function hexRgb(c: string): RGB {
  const m = c.replace("#", "");
  const v = m.length === 3 ? m.split("").map((x) => x + x).join("") : m.padEnd(6, "0");
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

const toHex = (rgb: RGB) => "#" + rgb.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, "0")).join("").toUpperCase();

export function rgba(c: string, alpha: number): string {
  const [r, g, b] = hexRgb(c);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Straight-line distance between two colours (0 to about 441). */
export function colourDistance(a: string, b: string): number {
  const pa = hexRgb(a);
  const pb = hexRgb(b);
  return Math.sqrt((pa[0] - pb[0]) ** 2 + (pa[1] - pb[1]) ** 2 + (pa[2] - pb[2]) ** 2);
}

/** Relative luminance (WCAG), 0 for black to 1 for white. */
export function luminance(c: string): number {
  const [r, g, b] = hexRgb(c).map((x) => {
    const s = x / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Near-black or white text, whichever has more contrast on the colour. */
export function inkOn(c: string): string {
  const l = luminance(c);
  return (l + 0.05) / 0.0556 >= 1.05 / (l + 0.05) ? "#111111" : "#FFFFFF";
}

function toHsl([r, g, b]: RGB): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, s, l];
}

function fromHsl(h: number, s: number, l: number): RGB {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

/** White, black or grey: no colour of its own to theme with. */
export function isNeutral(c: string): boolean {
  const [, s, l] = toHsl(hexRgb(c));
  return s < 0.18 || l > 0.92 || l < 0.1;
}

/** Silver: the accent of a club in black and white. */
export const NEUTRAL_ACCENT = "#C9D1D9";
/** Below this luminance the accent is lost on the dark background. */
const MIN_LUMINANCE = 0.18;

/** The club's accent colour on the game's dark background. */
export function clubAccent(colors: ClubColors): string {
  const pick = [colors.primary, colors.secondary].find((c) => !isNeutral(c));
  if (!pick) return NEUTRAL_ACCENT;
  const [h, s0, l0] = toHsl(hexRgb(pick));
  const s = Math.min(s0, 0.85); // neon shades toned down
  let l = l0;
  while (luminance(toHex(fromHsl(h, s, l))) < MIN_LUMINANCE && l < 0.9) l += 0.02;
  return toHex(fromHsl(h, s, l));
}

/** CSS variables that recolour the accent for everything inside the element. */
export function themeVars(colors: ClubColors): CSSProperties {
  const accent = clubAccent(colors);
  const [h, s, l] = toHsl(hexRgb(accent));
  return {
    "--color-accent": accent,
    "--color-accent-hover": toHex(fromHsl(h, s, Math.min(0.92, l + 0.08))),
    "--color-accent-soft": rgba(accent, 0.14),
    "--color-on-accent": inkOn(accent),
  } as CSSProperties;
}

/** A band in the club's two colours, the main one taking most of it. */
export function clubBand(colors: ClubColors): string {
  return `linear-gradient(90deg, ${colors.primary} 0%, ${colors.primary} 40%, ${colors.secondary} 100%)`;
}

/** A faint wash of the club's main colour from the left, for a header's background. */
export function clubWash(colors: ClubColors, strength = 0.22): string {
  return `linear-gradient(100deg, ${rgba(colors.primary, strength)} 0%, ${rgba(colors.secondary, strength * 0.45)} 45%, transparent 75%)`;
}

/** Home on the left, away on the right: each side's kit colour fading to the middle. */
export function matchWash(home: string, away: string, strength = 0.24): string {
  return `linear-gradient(90deg, ${rgba(home, strength)} 0%, transparent 38%, transparent 62%, ${rgba(away, strength)} 100%)`;
}

/** Kit colours: home in its main colour; away in its main one unless it clashes, then its second. */
export function kits(home: ClubColors, away: ClubColors): { home: string; away: string } {
  const h = home.primary;
  let a = away.primary;
  if (colourDistance(h, a) < 120) a = away.secondary;
  if (colourDistance(h, a) < 120) a = "#F2F2F2";
  return { home: h, away: a };
}

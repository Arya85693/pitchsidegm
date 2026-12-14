/** Display formatting used across screens. */
import type { Position } from "../../engine/types";

export const POSITION_NAME: Record<Position, string> = {
  GK: "Goalkeeper", RB: "Right-back", CB: "Centre-back", LB: "Left-back", RWB: "Right wing-back", LWB: "Left wing-back",
  DM: "Defensive midfielder", CM: "Central midfielder", AM: "Attacking midfielder", RM: "Right midfielder", LM: "Left midfielder",
  RW: "Right winger", LW: "Left winger", ST: "Striker",
};

/** €85.5M, €950K, €12K */
export function money(euros: number): string {
  const abs = Math.abs(euros);
  const sign = euros < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}€${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}€${trim(abs / 1_000_000)}M`;
  if (abs >= 1_000) return `${sign}€${Math.round(abs / 1_000)}K`;
  return `${sign}€${Math.round(abs)}`;
}

function trim(n: number): string {
  return n >= 100 ? n.toFixed(0) : n.toFixed(1).replace(/\.0$/, "");
}

export function wage(perWeek: number): string {
  return `${money(perWeek)}/wk`;
}

export function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

export function pct(n: number): string {
  return `${Math.round(n)}%`;
}

/** Colour class for a 1–99 rating. */
export function ratingTone(r: number): string {
  if (r >= 85) return "text-accent";
  if (r >= 78) return "text-pos";
  if (r >= 70) return "text-text";
  if (r >= 62) return "text-muted";
  return "text-dim";
}

/** Colour class for a 3–10 match rating. */
export function matchRatingTone(r: number): string {
  if (r >= 8) return "bg-pos text-bg";
  if (r >= 7) return "bg-pos/30 text-text";
  if (r >= 6) return "bg-raised text-text";
  return "bg-neg/30 text-text";
}

/** Short first initial + surname: "B. Saka". Single names stay as they are. */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return name;
  return `${parts[0][0]}. ${parts.slice(1).join(" ")}`;
}

/** Country names for the three-letter codes the leagues carry. */
export const COUNTRY_NAME: Record<string, string> = {
  ENG: "England", ESP: "Spain", GER: "Germany", ITA: "Italy", FRA: "France",
  NED: "Netherlands", POR: "Portugal", TUR: "Türkiye", BEL: "Belgium",
  SCO: "Scotland", AUT: "Austria", SUI: "Switzerland", GRE: "Greece", NOR: "Norway", CZE: "Czech Republic", DEN: "Denmark",
};

/** The countries the leagues are in, once each, in alphabetical order of their names. */
export function countriesOf(leagues: { country: string }[]): string[] {
  return [...new Set(leagues.map((l) => l.country))].sort((a, b) => (COUNTRY_NAME[a] ?? a).localeCompare(COUNTRY_NAME[b] ?? b));
}

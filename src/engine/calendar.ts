/**
 * Game calendar helpers. Dates are plain "YYYY-MM-DD" strings, handled in UTC so
 * a date never shifts with the player's time zone.
 */

export function toDate(iso: string): Date {
  return new Date(iso + "T00:00:00Z");
}

export function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIso(d);
}

/** Whole days from a to b (positive when b is later). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(iso: string): number {
  return toDate(iso).getUTCDay();
}

/** "2026/2027" → 2026 (the calendar year the season starts in). */
export function seasonStartYear(season: string): number {
  return Number(season.slice(0, 4));
}

/** 2027 → "2027/2028". */
export function seasonName(startYear: number): string {
  return `${startYear}/${startYear + 1}`;
}

/** "12 Dec 2026": a date with no weekday. */
export function formatDay(iso: string): string {
  return toDate(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "Sat 12 Dec 2026" */
export function formatDate(iso: string): string {
  const d = toDate(iso);
  return d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

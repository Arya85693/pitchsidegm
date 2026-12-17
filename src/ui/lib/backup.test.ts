import { describe, expect, it } from "vitest";
import { needsBackup } from "./backup";

describe("needsBackup", () => {
  it("doesn't ask before the first season ends", () => {
    expect(needsBackup(0, null, -1, false)).toBe(false);
  });

  it("asks after a season with no backup", () => {
    expect(needsBackup(1, null, -1, false)).toBe(true);
  });

  it("doesn't ask again once that season is backed up", () => {
    expect(needsBackup(1, { seasons: 1, date: "2027-06-01" }, -1, false)).toBe(false);
  });

  it("asks again when another season ends", () => {
    expect(needsBackup(2, { seasons: 1, date: "2027-06-01" }, -1, false)).toBe(true);
  });

  it("'Not now' waits for the next season", () => {
    expect(needsBackup(2, null, 2, false)).toBe(false);
    expect(needsBackup(3, null, 2, false)).toBe(true);
  });

  it("doesn't ask when the cloud keeps the save up to date", () => {
    expect(needsBackup(3, null, -1, true)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { FORMATION_BALANCE, FORMATION_CHARACTER, FORMATIONS } from "./formations";

describe("formation balance", () => {
  it("has a character and a measured correction for every shape", () => {
    for (const f of Object.keys(FORMATIONS)) {
      expect(FORMATION_CHARACTER[f as keyof typeof FORMATIONS]).toBeGreaterThanOrEqual(-1);
      const b = FORMATION_BALANCE[f as keyof typeof FORMATIONS];
      expect(b.attack).toBeGreaterThan(0.5);
      expect(b.attack).toBeLessThan(1.6);
      expect(b.defence).toBeGreaterThan(0.5);
      expect(b.defence).toBeLessThan(1.6);
    }
  });
});

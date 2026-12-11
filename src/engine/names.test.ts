import { describe, expect, it } from "vitest";
import { generatedName, hasNameData, nameGroups } from "./names";
import { createRng } from "./rng";

const pool = (first: string[], last: string[]) => ({ first, last, name: "Test" });
// Real players' names: plenty of them, all marked so the long tail can be counted.
const footballers = pool(Array.from({ length: 300 }, (_, i) => `Tailfirst${i}`), Array.from({ length: 600 }, (_, i) => `Tail${i}`));

function sample(nation: string, n: number, group?: string): string[] {
  const rng = createRng(7);
  const taken = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const name = generatedName(nation, footballers, taken, rng, group);
    taken.add(name);
    out.push(name);
  }
  return out;
}

const surnames = (names: string[]) => names.map((x) => x.split(" ").slice(1).join(" "));
const share = (names: string[], test: (s: string) => boolean) => names.filter(test).length / names.length;

describe("generated names", () => {
  it("has data for the big five and their neighbours", () => {
    for (const c of ["ENG", "ESP", "ITA", "FRA", "GER", "WAL", "SCO", "IRL", "POR", "NED", "BEL"]) expect(hasNameData(c), c).toBe(true);
  });

  it("is repeatable and never reuses a name", () => {
    expect(sample("ENG", 50)).toEqual(sample("ENG", 50));
    const names = sample("ITA", 2000);
    expect(new Set(names).size).toBe(names.length);
  });

  it("gives each nation its own common surnames", () => {
    const eng = surnames(sample("ENG", 3000));
    const esp = surnames(sample("ESP", 3000));
    const wal = surnames(sample("WAL", 3000));
    expect(share(eng, (s) => s === "Smith")).toBeGreaterThan(0.004);
    expect(share(esp, (s) => s === "Smith")).toBe(0);
    expect(share(esp, (s) => s === "García")).toBeGreaterThan(0.01);
    expect(share(eng, (s) => s === "García")).toBeLessThan(0.003);
    // Wales: Jones, Williams, Davies, Evans and Thomas are everywhere.
    expect(share(wal, (s) => ["Jones", "Williams", "Davies", "Evans", "Thomas"].includes(s))).toBeGreaterThan(0.1);
  });

  it("mixes in heritage groups and real players' names", () => {
    expect(nameGroups("ENG").length).toBeGreaterThan(1);
    expect(nameGroups("FRA").length).toBeGreaterThan(1);
    const fra = sample("FRA", 3000);
    // The long tail: 90% of the native group's surnames, and the native group is 46% of boys.
    const tail = share(surnames(fra), (s) => s.startsWith("Tail"));
    expect(tail).toBeGreaterThan(0.3);
    expect(tail).toBeLessThan(0.55);
  });

  it("draws Basque names for the Basque academies", () => {
    expect(nameGroups("ESP")).toContain("basque");
    const basqueFirst = ["Markel", "Jon", "Iker", "Oier", "Ander", "Unai", "Mikel", "Aimar", "Unax", "Julen", "Eneko", "Ibai", "Asier", "Xabier", "Beñat", "Aitor"];
    const firstOf = (names: string[]) => names.map((x) => x.split(" ")[0]);
    const basque = sample("ESP", 1000, "basque");
    const spanish = sample("ESP", 1000, "native");
    expect(share(firstOf(basque), (f) => basqueFirst.includes(f))).toBeGreaterThan(0.3);
    expect(share(firstOf(spanish), (f) => basqueFirst.includes(f))).toBeLessThan(0.05);
    expect(share(surnames(basque), (s) => ["Etxeberria", "Agirre", "Aguirre", "Garmendia", "Etxebarria", "Zabala"].includes(s))).toBeGreaterThan(0.02);
    expect(share(surnames(basque), (s) => s === "Smith")).toBe(0);
  });

  it("falls back to real players' names without data", () => {
    const rng = createRng(1);
    expect(generatedName("XYZ", pool(["Ana"], ["Lopa"]), new Set(), rng)).toBe("Ana Lopa");
  });
});

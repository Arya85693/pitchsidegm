import { readFileSync } from "node:fs";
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

/** Names from the data alone, with no real players' names mixed in. */
function pure(nation: string, n: number): string[] {
  const rng = createRng(11);
  const taken = new Set<string>();
  for (let i = 0; i < n; i++) taken.add(generatedName(nation, undefined, taken, rng));
  return [...taken];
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
    // The long tail: half the native group's surnames, and the native group is 46% of boys.
    const tail = share(surnames(fra), (s) => s.startsWith("Tail"));
    expect(tail).toBeGreaterThan(0.15);
    expect(tail).toBeLessThan(0.32);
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

  it("writes Dutch surname prefixes in lower case after the first name", () => {
    const ned = sample("NED", 2000).filter((n) => !n.includes("Tail"));
    const prefixed = ned.filter((n) => / (van|de|den|der|ter|ten) /i.test(n));
    expect(prefixed.length).toBeGreaterThan(100);
    expect(prefixed.every((n) => !/ (Van|De|Den|Ter|Ten) /.test(n))).toBe(true);
    // Belgians keep the capital: "Kevin De Bruyne".
    expect(sample("BEL", 2000).some((n) => / (De|Van) /.test(n))).toBe(true);
  });

  it("follows each country's naming customs", () => {
    // Korea: family name first, given names hyphenated.
    const kor = sample("KOR", 500);
    expect(share(kor, (n) => /^(Kim|Lee|Park|Choi|Jung|Kang|Cho|Yoon|Jang|Lim|Han|Oh|Seo|Shin|Kwon|Hwang|Ahn|Song|Hong|Jeon|Ko|Moon|Yang|Son|Bae|Baek|Heo|Yoo|Nam|Sim|Noh|Ha|Kwak|Sung|Cha|Joo|Woo|Koo|Min|Ryu|Na|Jin|Ji|Eom|Chae|Won|Cheon|Bang|Gong|Hyun|Ham|Byun|Yeom|Yang|Byeon|Do|Seok|Sun|Seol|Ma|Gil|Yeon|Wi|Pyo|Myung|Ki|Ban|Ra|Wang|Geum|Ok|Yook|In|Maeng|Je|Mo|Tak|Kook|Yeo|Jang|Bong|Pyeon|Yong|Ye|Kyung|Kye|Choo|Do|So)\b/.test(n))).toBeGreaterThan(0.9);
    expect(share(kor, (n) => /-/.test(n))).toBeGreaterThan(0.8);
    // Iceland: patronymics.
    expect(share(surnames(pure("ISL", 500)), (s) => /s?son$/.test(s))).toBeGreaterThan(0.8);
    // Brazil: an occasional Júnior, Neto or Filho, and a few one-word names.
    const bra = sample("BRA", 3000);
    expect(share(bra, (n) => / (Júnior|Neto|Filho|Sobrinho)$/.test(n))).toBeGreaterThan(0.01);
    expect(share(bra, (n) => !n.includes(" "))).toBeGreaterThan(0.01);
    // Saudi Arabia: tribal "Al-" family names.
    expect(share(pure("KSA", 500), (n) => / Al-/.test(n))).toBeGreaterThan(0.6);
    // Nobody is called "Ahmed Ahmed".
    expect(sample("EGY", 2000).some((n) => { const w = n.split(" "); return w.length === 2 && w[0] === w[1]; })).toBe(false);
  });

  it("covers every nationality in the game", () => {
    const world = JSON.parse(readFileSync(new URL("../../public/data/world.json", import.meta.url), "utf8")) as { players: { nationality: string }[] };
    const missing = [...new Set(world.players.map((p) => p.nationality))].filter((c) => !hasNameData(c));
    expect(missing).toEqual([]);
  });

  it("falls back to real players' names without data", () => {
    const rng = createRng(1);
    expect(generatedName("XYZ", pool(["Ana"], ["Lopa"]), new Set(), rng)).toBe("Ana Lopa");
  });
});

/**
 * Fits each league's money settings (src/engine/finance.ts) to the real accounts: the clubs'
 * own (pipeline/data/club_finances.json) and the league's total (pipeline/data/league_finances.json).
 *
 * 1. Where three or more clubs publish the split, the ticket price, commercialAt75 and the TV
 *    money are scaled by the median of real / formula for matchday, commercial (brand clubs left
 *    out) and domestic TV with merit (broadcast less UEFA prize money and parachute).
 * 2. Where under three-quarters of the clubs publish, the league's own split is used instead where
 *    it has one (each stream scaled to the league's total for it, UEFA money counted in TV), and
 *    then one scale c on all three so the clubs add up to the published total: c = (total - the
 *    published clubs' revenue - the rest's expected UEFA money) / the rest's fitted income. When
 *    that leaves next to nothing (Greece: the total is from an older season than the big clubs'
 *    accounts), c is instead the median of the published clubs' revenue over the fitted formula.
 *    It only moves the clubs without accounts; those with accounts are fitted one by one in the
 *    game (calibrateToReal).
 *
 * Prints the corrections and the settings to paste into finance.ts. Run again whenever the
 * accounts or the formulas change; the settings it prints are relative to the ones in the file.
 *
 *   npx tsx scripts/fit-finances.ts [world.json]
 */
import { readFileSync } from "node:fs";
import {
  BRAND_COMMERCIAL, FINANCE_TUNING, LEAGUE_ECONOMY, SECOND_TIER_TV, commercialFromReputation, europeFor, europeIncome,
  matchdayPerGame, meritPayment, tvShare,
} from "../src/engine/finance";
import type { Club, League, WorldSnapshot } from "../src/engine/types";

interface Acc {
  id: string; revenue: number | null; matchday: number | null; broadcast: number | null; commercial: number | null;
  uefa: number | null; parachute: number | null; europe: "ucl" | "uel" | "uecl" | null; setAside?: string;
}
interface Total { league: string; revenue: number | null; matchday: number | null; broadcast: number | null; commercial: number | null }
const snap = JSON.parse(readFileSync(process.argv[2] ?? "public/data/world.json", "utf8")) as WorldSnapshot;
const accounts = (JSON.parse(readFileSync("pipeline/data/club_finances.json", "utf8")).clubs as Acc[]).filter((a) => !a.setAside);
const byId = new Map(accounts.map((a) => [a.id, a]));
const totals = new Map((JSON.parse(readFileSync("pipeline/data/league_finances.json", "utf8")).leagues as Total[]).map((t) => [t.league, t]));
const M = 1e6;
const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length >= 3 ? s[Math.floor(s.length / 2)] : NaN; };
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "  - ");
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const round = (x: number, step: number) => Math.round(x / step) * step;

const out: string[] = [];
const com75: string[] = [];
const second: string[] = [];
console.log("league  clubs  acc split |   md   com    tv     c | formula vs real total (all clubs, after the fit)");
for (const league of snap.leagues as League[]) {
  const clubs = league.clubIds.map((id) => snap.clubs.find((c) => c.id === id)! as Club);
  const rankOf = new Map([...clubs].sort((a, b) => b.reputation - a.reputation).map((c, i) => [c.id, i + 1]));
  const bare = (c: Club) => ({ ...c, finances: { ...c.finances, tvExtra: undefined, matchdayFactor: undefined, commercial: undefined } }) as Club;
  const parts = (c: Club) => {
    const rank = rankOf.get(c.id)!;
    return {
      tv: tvShare(c, league) + meritPayment(rank, league),
      md: matchdayPerGame(c, league) * (league.clubIds.length - 1),
      com: BRAND_COMMERCIAL[c.id] ?? commercialFromReputation(c.reputation, league.id),
      uefa: europeIncome(europeFor(rank, league), c.reputation),
    };
  };
  const md: number[] = [], com: number[] = [], tv: number[] = [];
  let known = 0, n = 0, split = 0;
  for (const c of clubs.map(bare)) {
    const a = byId.get(c.id);
    if (!a?.revenue) continue;
    n++;
    known += a.revenue;
    if (a.matchday == null || a.broadcast == null || a.commercial == null) continue;
    split++;
    const p = parts(c);
    const uefa = a.uefa ?? europeIncome(a.europe, c.reputation);
    md.push(a.matchday / p.md);
    if (!BRAND_COMMERCIAL[c.id]) com.push(a.commercial / p.com);
    tv.push((a.broadcast - uefa - (a.parachute ?? 0)) / p.tv);
  }
  let mMd = Number.isFinite(med(md)) ? med(md) : 1;
  let mCom = Number.isFinite(med(com)) ? med(com) : 1;
  let mTv = Number.isFinite(med(tv)) ? med(tv) : 1;
  const T = totals.get(league.id);
  const thin = !!T?.revenue && n < 0.75 * clubs.length;
  const sum = (f: (p: ReturnType<typeof parts>, c: Club) => number, only?: (c: Club) => boolean) =>
    clubs.map(bare).filter((c) => !only || only(c)).reduce((s, c) => s + f(parts(c), c), 0);
  if (thin && T!.matchday && T!.broadcast && T!.commercial) {
    mMd = T!.matchday / sum((p) => p.md);
    mCom = (T!.commercial - sum((p, c) => (BRAND_COMMERCIAL[c.id] ? p.com : 0))) / sum((p, c) => (BRAND_COMMERCIAL[c.id] ? 0 : p.com));
    mTv = (T!.broadcast - sum((p) => p.uefa)) / sum((p) => p.tv);
  }
  const fitted = (p: ReturnType<typeof parts>, c: Club) => p.tv * mTv + p.md * mMd + p.com * (BRAND_COMMERCIAL[c.id] ? 1 : mCom);
  const unpublished = (c: Club) => !byId.get(c.id)?.revenue;
  const restUefa = sum((p) => p.uefa, unpublished);
  const restFitted = sum(fitted, unpublished);
  let k = 1;
  if (thin && restFitted > 0) {
    // What is left of the total for the unpublished clubs; but when the total is from an older
    // season than the clubs' accounts it can leave next to nothing (Greece), so then the whole
    // league's formula is scaled to the total instead.
    const left = (T!.revenue! - known - restUefa) / restFitted;
    // The published clubs' own revenue against the fitted formula, UEFA money and parachutes taken off.
    const own = med(clubs.map(bare).filter((c) => byId.get(c.id)?.revenue && !BRAND_COMMERCIAL[c.id]).map((c) => {
      const a = byId.get(c.id)!, p = parts(c);
      return (a.revenue! - (a.uefa ?? europeIncome(a.europe, c.reputation)) - (a.parachute ?? 0)) / fitted(p, c);
    }));
    k = clamp(left > 0.25 ? left : Number.isFinite(own) ? own : 1, 0.3, 4);
    console.log(`  ${league.id}: left-over scale ${left.toFixed(2)}, published clubs' median ${f2(own)}`);
  }
  [mMd, mCom, mTv] = [clamp(mMd * k, 0.2, 10), clamp(mCom * k, 0.2, 10), clamp(mTv * k, 0.2, 10)];
  const all = known + restUefa + sum(fitted, unpublished);
  console.log(`${league.id.padEnd(6)} ${String(clubs.length).padStart(5)} ${String(n).padStart(4)} ${String(split).padStart(5)} | ${f2(mMd)} ${f2(mCom)} ${f2(mTv)} ${f2(k)} | ${(all / M).toFixed(0).padStart(6)}M vs ${T?.revenue ? (T.revenue / M).toFixed(0) + "M" : "-"}`);

  const e = LEAGUE_ECONOMY[league.id];
  const ticket = Math.max(5, Math.round((e?.ticket ?? 20) * mMd));
  com75.push(`${league.id}: ${round((FINANCE_TUNING.commercialAt75[league.id] ?? 10 * M) * mCom / M, 0.5)} * M`);
  if (league.tier > 1) {
    second.push(`${league.country}: ${round((SECOND_TIER_TV[league.country] ?? 5 * M) * mTv / M, 0.5)} * M`);
    out.push(`  ${league.id}: { tvBase: 0, tvPerPlace: 0, tvPopularity: 0, ticket: ${ticket} },`);
  } else {
    const s = mTv;
    out.push(`  ${league.id}: { tvBase: ${round(e.tvBase * s / M, 0.1).toFixed(1)} * M, tvPerPlace: ${round(e.tvPerPlace * s / M, 0.05).toFixed(2)} * M, tvPopularity: ${round(e.tvPopularity * s / M, 0.5)} * M, ticket: ${ticket} },`);
  }
}
console.log("\nLEAGUE_ECONOMY:\n" + out.join("\n"));
console.log("\ncommercialAt75: { " + com75.join(", ") + " }");
console.log("\nSECOND_TIER_TV: { " + second.join(", ") + " }");

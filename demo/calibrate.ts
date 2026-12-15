// Fits each starter's small factors in the demo sim so his numbers come out like his real ones:
// shots and take-ons per match at his real per-90 rates, and his share of his side's passes and
// tackles at his real share (team totals of passes and tackles are left to the style and possession fit).
//   npx tsx demo/calibrate.ts [rounds=6] [matches=8]
// Writes demo/calibration.json, rebuilds the pages, prints real against simulated for every player.
import { chromium } from "playwright-core";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const rounds = Number(process.argv[2] ?? 6), per = Number(process.argv[3] ?? 8);
const MATCHES = ["united-vs-city", "real-madrid-vs-barcelona"];
const calPath = join(here, "calibration.json");
const calib: Record<string, Record<string, any>> = existsSync(calPath) ? JSON.parse(readFileSync(calPath, "utf8")) : {};
const build = () => execFileSync("python", ["-I", join(here, "build.py")], { stdio: "ignore" });
build();

const browser = await chromium.launch({ channel: "msedge", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
for (const name of MATCHES) {
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(String(e)));
  await page.addInitScript("window.__name = (f) => f");  // tsx names functions with a helper the page lacks
  await page.goto("file:///" + join(here, name + ".html").replace(/\\/g, "/"));
  await page.click("#play");
  const report = await page.evaluate(({ rounds, per }) => {
    const w = window as any, teams = w.simTeams(), DATA = w.simData;
    const real = (p: any) => {
      const r = p.raw ?? {};
      // passes: attempts per 90 (accurate passes over his success rate); acc: his real pass success
      const att = r.passVolume && r.passSafe ? r.passVolume / (r.passSafe / 100) : r.passVolume ?? 0;
      return { sh: r.shoot ?? 0, dr: r.dribble ?? 0, ps: att, acc: r.passSafe ? r.passSafe / 100 : null, tk: r.tackle ?? 0, ch: r.create ?? 0 };
    };
    const xi = (T: number) => teams[T].map((p: any, i: number) => ({ p, r: real(DATA.teams[T].xi[i]) }));
    const step = (target: number, sim: number) => Math.min(1.4, Math.max(0.7, Math.pow((target + 0.3) / (sim + 0.3), 0.4)));
    let last: any = null;
    for (let round = 0; round <= rounds; round++) {
      for (const tm of teams) for (const p of tm) p.st = { sh: 0, dr: 0, ps: 0, pc: 0, tk: 0, ch: 0 };
      const start = (w.results || []).length;
      w.simFast(per);
      const res = w.results.slice(start);
      last = { ident: DATA.teams.map((t: any) => t.identity), tcal: [...w.simTCal], tdef: [...w.simTDef], xgWant: [0, 1].map(T => (DATA.teams[T].identity.xgFor + DATA.teams[1 - T].identity.xgAgainst) / 2), target: 0.5 + (DATA.teams[0].identity.possession - DATA.teams[1].identity.possession) / 200, ids: DATA.teams.map((t: any) => t.id), res, teams: [0, 1].map(T => xi(T).map(({ p, r }: any) => ({ id: p.id, name: p.name, slot: p.slot, cal: { ...p.cal }, sim: Object.fromEntries(Object.entries(p.st).map(([k, v]: any) => [k, v / per])), real: r }))) };
      if (round === rounds) break;
      // Possession: each side at its real level against the other (home share = .5 + the gap / 2).
      const P = (T: number) => res.reduce((a: number, r: any) => a + r.stats[T].passes, 0);  // possession = share of passes
      const simShare = P(0) / (P(0) + P(1)), target = 0.5 + (DATA.teams[0].identity.possession - DATA.teams[1].identity.possession) / 200;
      // Chances: the xG a side gives up at its real level against this opponent, the average of what the
      // opponent makes and what this side concedes, per match.
      const td = w.simTDef, I = (T: number) => DATA.teams[T].identity;
      for (const T of [0, 1]) {
        const want = (I(1 - T).xgFor + I(T).xgAgainst) / 2, got = res.reduce((a: number, r: any) => a + r.stats[1 - T].xg, 0) / per;
        td[T] = Math.min(3, Math.max(0.2, td[T] * Math.min(1.4, Math.max(0.7, Math.pow(want / Math.max(got, 0.05), 0.7)))));
      }
      const tc = w.simTCal;
      tc[0] = Math.min(5, Math.max(0.1, tc[0] * Math.min(1.4, Math.max(0.7, Math.pow(target / simShare, 4)))));
      tc[1] = Math.min(5, Math.max(0.1, tc[1] * Math.min(1.4, Math.max(0.7, Math.pow((1 - target) / (1 - simShare), 4)))));
      for (const T of [0, 1]) {
        const rows = xi(T);
        const sum = (f: (x: any) => number) => rows.reduce((a: number, x: any) => a + f(x), 0);
        const simPs = sum(x => x.p.st.ps) / per, realPs = sum(x => x.r.ps), simTk = sum(x => x.p.st.tk) / per, realTk = sum(x => x.r.tk);
        for (const { p, r } of rows) {
          // Pass accuracy, keepers included: his share of failed passes against his real one.
          if (r.acc != null && p.st.ps >= 5) {
            const fs = 1 - p.st.pc / p.st.ps, fr = 1 - r.acc;
            p.cal.acc = Math.min(4, Math.max(0.2, p.cal.acc * Math.min(1.4, Math.max(0.7, Math.pow((fr + 0.02) / (fs + 0.02), 0.6)))));
          }
          if (p.idx === 0) continue;
          const c = p.cal, s = p.st;
          c.shoot = Math.min(8, Math.max(0.15, c.shoot * step(r.sh, s.sh / per)));
          c.drib = Math.min(8, Math.max(0.05, c.drib * step(r.dr, s.dr / per)));
          c.pull = Math.min(4, Math.max(0.25, c.pull * step(realPs ? (r.ps / realPs) * simPs : 0, s.ps / per)));
          c.bite = Math.min(4, Math.max(0.25, c.bite * step(realTk ? (r.tk / realTk) * simTk : 0, s.tk / per)));
        }
        // Pull and bite only share the passes and tackles out within the side: average 1, so they don't
        // change how much a side passes or tackles overall (possession is fitted at team level).
        for (const k of ["pull", "bite"]) {
          const out = rows.filter((x: any) => x.p.idx !== 0), g = Math.exp(out.reduce((a: number, x: any) => a + Math.log(x.p.cal[k]), 0) / out.length);
          for (const x of out) x.p.cal[k] /= g;
        }
      }
    }
    return last;
  }, { rounds, per });
  calib[name] = { _teams: { [report.ids[0]]: +report.tcal[0].toFixed(3), [report.ids[1]]: +report.tcal[1].toFixed(3) },
    _cover: { [report.ids[0]]: +report.tdef[0].toFixed(3), [report.ids[1]]: +report.tdef[1].toFixed(3) } };
  for (const t of report.teams) for (const p of t) calib[name][p.id] = Object.fromEntries(Object.entries(p.cal).map(([k, v]: any) => [k, +v.toFixed(3)]));
  // The final round, before the last update: real against simulated.
  console.log(`\n${name}: ${per} matches, scores ${report.res.map((r: any) => r.score.join("-")).join(" ")}`);
  const tot = (T: number, k: string) => report.res.reduce((a: number, r: any) => a + r.stats[T][k], 0) / per;
  const poss = tot(0, "passes") / (tot(0, "passes") + tot(1, "passes"));
  console.log(`possession ${(poss * 100).toFixed(1)}% (real level ${(report.target * 100).toFixed(1)}%) - ${(100 - poss * 100).toFixed(1)}%   shots ${tot(0, "shots").toFixed(1)} - ${tot(1, "shots").toFixed(1)}   goals ${tot(0, "goals").toFixed(1)} - ${tot(1, "goals").toFixed(1)}   xG ${tot(0, "xg").toFixed(2)} - ${tot(1, "xg").toFixed(2)} (real level ${report.xgWant.map((v: number) => v.toFixed(2)).join(" - ")})   throw-ins ${tot(0, "throws").toFixed(1)} - ${tot(1, "throws").toFixed(1)}   corners ${tot(0, "corners").toFixed(1)} - ${tot(1, "corners").toFixed(1)}`);
  const DATA_ID = report.ident;
  for (const t of report.teams) {
    const sPs = t.reduce((a: number, p: any) => a + p.sim.ps, 0), rPs = t.reduce((a: number, p: any) => a + p.real.ps, 0);
    const sTk = t.reduce((a: number, p: any) => a + p.sim.tk, 0), rTk = t.reduce((a: number, p: any) => a + p.real.tk, 0);
    const sSh = t.reduce((a: number, p: any) => a + p.sim.sh, 0), rSh = t.reduce((a: number, p: any) => a + p.real.sh, 0);
    const T = report.teams.indexOf(t), I = DATA_ID[T];
    console.log(`  passes a game: real ${I.passAttempts?.toFixed(0)} at ${(I.passAcc * 100).toFixed(1)}%, sim ${tot(T, "passes").toFixed(0)} at ${(tot(T, "passOk") / tot(T, "passes") * 100).toFixed(1)}%`);
    console.log("  player        shots real/sim   take-ons real/sim   pass share real/sim   pass acc real/sim   tackle share real/sim   shot share real/sim");
    for (const p of t) {
      const f = (x: number) => x.toFixed(1).padStart(4), pc = (x: number) => (x * 100).toFixed(0).padStart(3) + "%";
      console.log(`  ${(p.slot + " " + p.name).padEnd(16)} ${f(p.real.sh)} /${f(p.sim.sh)}        ${f(p.real.dr)} /${f(p.sim.dr)}          ${pc(p.real.ps / rPs)} /${pc(sPs ? p.sim.ps / sPs : 0)}            ${p.real.acc != null ? pc(p.real.acc) : "   -"} /${pc(p.sim.ps ? p.sim.pc / p.sim.ps : 0)}         ${pc(rTk ? p.real.tk / rTk : 0)} /${pc(sTk ? p.sim.tk / sTk : 0)}           ${pc(rSh ? p.real.sh / rSh : 0)} /${pc(sSh ? p.sim.sh / sSh : 0)}`);
    }
  }
  if (errors.length) console.log("page errors:", errors);
  await page.close();
}
await browser.close();
writeFileSync(calPath, JSON.stringify(calib, null, 1));
build();
console.log("\nwrote demo/calibration.json and rebuilt the pages");

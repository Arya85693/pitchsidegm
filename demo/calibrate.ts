// Fits each player's small factors in the demo sim so his numbers come out like his real ones, per 90
// minutes he plays (substitutes included): shots and take-ons at his real rates, his share of his side's
// passes and tackles at his real share. Each side's possession, the chances it gives up (with home
// advantage: the home side makes about a fifth more than the away side, as in real leagues) and its fouls
// are fitted at team level.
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
    // Real home sides make about 9% more than their average and away sides about 9% less (a ratio near 1.2).
    const w = window as any, DATA = w.simData, roster = w.simRoster(), HOME = 0.09;
    const real = (p: any) => {
      const r = p.raw ?? {};
      // passes: attempts per 90 (accurate passes over his success rate); acc: his real pass success
      const att = r.passVolume && r.passSafe ? r.passVolume / (r.passSafe / 100) : r.passVolume ?? 0;
      return { sh: r.shoot ?? 0, dr: r.dribble ?? 0, ps: att, acc: r.passSafe ? r.passSafe / 100 : null, tk: r.tackle ?? 0, ch: r.create ?? 0 };
    };
    const zero = () => ({ sh: 0, dr: 0, ps: 0, pc: 0, tk: 0, ch: 0, min: 0 });
    // Everyone who can play (the elevens and the benches), with his running numbers over the round.
    const rows = (T: number) => roster.filter((x: any) => x.T === T).map((x: any) => {
      x.s._st ??= zero(); x.s._cal ??= Object.assign({ shoot: 1, drib: 1, pull: 1, bite: 1, acc: 1 }, x.s.calib || {});
      return { s: x.s, gk: x.gk, bench: x.bench, st: x.s._st, cal: x.s._cal, r: real(x.s) };
    });
    const xgWant = (A: number) => (DATA.teams[A].identity.xgFor + DATA.teams[1 - A].identity.xgAgainst) / 2 * (A === 0 ? 1 + HOME : 1 - HOME);
    const step = (target: number, sim: number) => Math.min(1.4, Math.max(0.7, Math.pow((target + 0.3) / (sim + 0.3), 0.4)));
    let last: any = null;
    for (let round = 0; round <= rounds; round++) {
      for (const T of [0, 1]) for (const x of rows(T)) Object.assign(x.st, zero());
      const start = (w.results || []).length;
      w.simFast(per);
      const res = w.results.slice(start);
      last = { ident: DATA.teams.map((t: any) => t.identity), tcal: [...w.simTCal], tdef: [...w.simTDef], tfoul: [...w.simTFoul], xgWant: [0, 1].map(xgWant), target: 0.5 + (DATA.teams[0].identity.possession - DATA.teams[1].identity.possession) / 200, ids: DATA.teams.map((t: any) => t.id), res,
        teams: [0, 1].map(T => rows(T).map(({ s, st, cal, r, bench }: any) => ({ id: s.id, name: s.short, slot: s.slot || (s.positions || ["-"])[0], bench, cal: { ...cal }, min: st.min / per,
          sim: Object.fromEntries(Object.entries(st).map(([k, v]: any) => [k, st.min ? (v as number) / (st.min / 90) : 0])), real: r }))) };
      if (round === rounds) break;
      // Possession: each side at its real level against the other (home share = .5 + the gap / 2).
      const P = (T: number) => res.reduce((a: number, r: any) => a + r.stats[T].passes, 0);  // possession = share of passes
      const simShare = P(0) / (P(0) + P(1)), target = 0.5 + (DATA.teams[0].identity.possession - DATA.teams[1].identity.possession) / 200;
      // Chances: the xG a side gives up at its real level against this opponent, the average of what the
      // opponent makes and what this side concedes, per match.
      const td = w.simTDef, I = (T: number) => DATA.teams[T].identity;
      for (const T of [0, 1]) {
        const want = xgWant(1 - T), got = res.reduce((a: number, r: any) => a + r.stats[1 - T].xg, 0) / per;
        td[T] = Math.min(6, Math.max(0.1, td[T] * Math.min(1.4, Math.max(0.7, Math.pow(want / Math.max(got, 0.05), 0.7)))));
      }
      // Fouls: each side's fouls a match at its real number.
      const tf = w.simTFoul;
      for (const T of [0, 1]) {
        const got = res.reduce((a: number, r: any) => a + r.stats[T].fouls, 0) / per;
        tf[T] = Math.min(5, Math.max(0.2, tf[T] * Math.min(1.4, Math.max(0.7, Math.pow(I(T).fouls / Math.max(got, 0.3), 0.7)))));
      }
      const tc = w.simTCal;
      tc[0] = Math.min(12, Math.max(0.05, tc[0] * Math.min(1.4, Math.max(0.7, Math.pow(target / simShare, 4)))));
      tc[1] = Math.min(12, Math.max(0.05, tc[1] * Math.min(1.4, Math.max(0.7, Math.pow((1 - target) / (1 - simShare), 4)))));
      for (const T of [0, 1]) {
        // Only men who played at least a match's worth of minutes over the round are fitted.
        const rs = rows(T).filter((x: any) => x.st.min >= 90);
        const sum = (f: (x: any) => number) => rs.reduce((a: number, x: any) => a + f(x), 0);
        // Team totals of passes and tackles, real ones weighted by the minutes each man played here.
        const simPs = sum(x => x.st.ps), realPs = sum(x => x.r.ps * x.st.min / 90), simTk = sum(x => x.st.tk), realTk = sum(x => x.r.tk * x.st.min / 90);
        for (const { st: s, cal: c, r, gk } of rs) {
          const n90 = s.min / 90;
          // Pass accuracy, keepers included: his share of failed passes against his real one.
          if (r.acc != null && s.ps >= 5) {
            const fs = 1 - s.pc / s.ps, fr = 1 - r.acc;
            c.acc = Math.min(4, Math.max(0.2, c.acc * Math.min(1.4, Math.max(0.7, Math.pow((fr + 0.02) / (fs + 0.02), 0.6)))));
          }
          if (gk) continue;
          c.shoot = Math.min(8, Math.max(0.15, c.shoot * step(r.sh, s.sh / n90)));
          c.drib = Math.min(8, Math.max(0.05, c.drib * step(r.dr, s.dr / n90)));
          c.pull = Math.min(4, Math.max(0.25, c.pull * step(realPs ? r.ps * simPs / realPs : 0, s.ps / n90)));
          c.bite = Math.min(4, Math.max(0.25, c.bite * step(realTk ? r.tk * simTk / realTk : 0, s.tk / n90)));
        }
        // Pull and bite only share the passes and tackles out within the side: average 1 (by minutes), so
        // they don't change how much a side passes or tackles overall (possession is fitted at team level).
        for (const k of ["pull", "bite"]) {
          const out = rs.filter((x: any) => !x.gk), m = out.reduce((a: number, x: any) => a + x.st.min, 0);
          if (!m) continue;
          const g = Math.exp(out.reduce((a: number, x: any) => a + Math.log(x.cal[k]) * x.st.min, 0) / m);
          for (const x of out) x.cal[k] /= g;
        }
      }
    }
    return last;
  }, { rounds, per });
  calib[name] = { _teams: { [report.ids[0]]: +report.tcal[0].toFixed(3), [report.ids[1]]: +report.tcal[1].toFixed(3) },
    _cover: { [report.ids[0]]: +report.tdef[0].toFixed(3), [report.ids[1]]: +report.tdef[1].toFixed(3) },
    _fouls: { [report.ids[0]]: +report.tfoul[0].toFixed(3), [report.ids[1]]: +report.tfoul[1].toFixed(3) } };
  for (const t of report.teams) for (const p of t) calib[name][p.id] = Object.fromEntries(Object.entries(p.cal).map(([k, v]: any) => [k, +v.toFixed(3)]));
  // The final round, before the last update: real against simulated.
  console.log(`\n${name}: ${per} matches, scores ${report.res.map((r: any) => r.score.join("-")).join(" ")}`);
  const tot = (T: number, k: string) => report.res.reduce((a: number, r: any) => a + r.stats[T][k], 0) / per;
  const poss = tot(0, "passes") / (tot(0, "passes") + tot(1, "passes"));
  console.log(`possession ${(poss * 100).toFixed(1)}% (real level ${(report.target * 100).toFixed(1)}%) - ${(100 - poss * 100).toFixed(1)}%   shots ${tot(0, "shots").toFixed(1)} - ${tot(1, "shots").toFixed(1)}   goals ${tot(0, "goals").toFixed(1)} - ${tot(1, "goals").toFixed(1)}   xG ${tot(0, "xg").toFixed(2)} - ${tot(1, "xg").toFixed(2)} (real level ${report.xgWant.map((v: number) => v.toFixed(2)).join(" - ")})   throw-ins ${tot(0, "throws").toFixed(1)} - ${tot(1, "throws").toFixed(1)}   corners ${tot(0, "corners").toFixed(1)} - ${tot(1, "corners").toFixed(1)}`);
  const I = (T: number) => report.ident[T], per2 = (T: number, k: string) => `${tot(T, k).toFixed(1)}`;
  console.log(`fouls ${per2(0, "fouls")} - ${per2(1, "fouls")} (real ${I(0).fouls.toFixed(1)} - ${I(1).fouls.toFixed(1)})   yellow cards ${per2(0, "yellow")} - ${per2(1, "yellow")} (real ${I(0).yellows.toFixed(1)} - ${I(1).yellows.toFixed(1)})   red cards ${(tot(0, "red") + tot(1, "red")).toFixed(2)} a match (real ${(I(0).reds + I(1).reds).toFixed(2)})`);
  const all = (k: string) => tot(0, k) + tot(1, k);
  console.log(`subs ${per2(0, "subs")} - ${per2(1, "subs")}   injuries ${all("injuries").toFixed(2)} a match   saves ${per2(0, "saves")} - ${per2(1, "saves")}   woodwork ${all("woodwork").toFixed(2)} a match   headed shots ${(all("headers") / all("shots") * 100).toFixed(0)}% of shots, headed goals ${(all("headGoals") / Math.max(1, all("goals")) * 100).toFixed(0)}% of goals (real about 15%)`);
  const firstSub = report.res.flatMap((r: any) => r.events.filter((e: any) => e.kind === "sub").slice(0, 1).map((e: any) => parseInt(e.m))).filter((x: number) => x > 0);
  if (firstSub.length) console.log(`  first substitution on average at ${(firstSub.reduce((a: number, b: number) => a + b, 0) / firstSub.length).toFixed(0)}'`);
  const DATA_ID = report.ident;
  for (const t of report.teams) {
    const on = t.filter((p: any) => p.min > 0);
    const sPs = on.reduce((a: number, p: any) => a + p.sim.ps, 0), rPs = on.reduce((a: number, p: any) => a + p.real.ps, 0);
    const sTk = on.reduce((a: number, p: any) => a + p.sim.tk, 0), rTk = on.reduce((a: number, p: any) => a + p.real.tk, 0);
    const sSh = on.reduce((a: number, p: any) => a + p.sim.sh, 0), rSh = on.reduce((a: number, p: any) => a + p.real.sh, 0);
    const T = report.teams.indexOf(t), I = DATA_ID[T];
    console.log(`  passes a game: real ${I.passAttempts?.toFixed(0)} at ${(I.passAcc * 100).toFixed(1)}%, sim ${tot(T, "passes").toFixed(0)} at ${(tot(T, "passOk") / tot(T, "passes") * 100).toFixed(1)}%`);
    console.log("  player (per 90, minutes a match)  shots real/sim   take-ons real/sim   pass share real/sim   pass acc real/sim   tackle share real/sim   shot share real/sim");
    for (const p of on) {
      const f = (x: number) => x.toFixed(1).padStart(4), pc = (x: number) => (x * 100).toFixed(0).padStart(3) + "%";
      console.log(`  ${((p.bench ? "sub " : "") + p.slot + " " + p.name).padEnd(20)} ${p.min.toFixed(0).padStart(3)}' ${f(p.real.sh)} /${f(p.sim.sh)}        ${f(p.real.dr)} /${f(p.sim.dr)}          ${pc(p.real.ps / rPs)} /${pc(sPs ? p.sim.ps / sPs : 0)}            ${p.real.acc != null ? pc(p.real.acc) : "   -"} /${pc(p.sim.ps ? p.sim.pc / p.sim.ps : 0)}         ${pc(rTk ? p.real.tk / rTk : 0)} /${pc(sTk ? p.sim.tk / sTk : 0)}           ${pc(rSh ? p.real.sh / rSh : 0)} /${pc(sSh ? p.sim.sh / sSh : 0)}`);
    }
  }
  if (errors.length) console.log("page errors:", errors);
  await page.close();
}
await browser.close();
writeFileSync(calPath, JSON.stringify(calib, null, 1));
build();
console.log("\nwrote demo/calibration.json and rebuilt the pages");

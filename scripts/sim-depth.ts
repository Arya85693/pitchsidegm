/**
 * Squad depth check: for each club, how many players can play each position of the team (cover),
 * and how many are 30 or older, at the start and after each simulated season. Real squads have
 * two or more players for nearly every position, and about five players aged 30+.
 *   npx tsx scripts/sim-depth.ts [seasons]
 */
import { readFileSync, existsSync } from "node:fs";
import { setManagerData } from "../src/engine/managers";
import { ageOn } from "../src/engine/ratings";
import { newGame, playUntil, seasonComplete, playDay } from "../src/engine/season";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import type { Position, WorldSnapshot } from "../src/engine/types";
import type { GameWorld } from "../src/engine/world";

const seasons = Number(process.argv[2] ?? 2);
if (existsSync("public/data/managers.json")) setManagerData(JSON.parse(readFileSync("public/data/managers.json", "utf8")));
const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 5 });

const SIDES: Record<string, Position[]> = { RB: ["RB", "RWB"], LB: ["LB", "LWB"], CB: ["CB"], CM: ["DM", "CM"], AM: ["AM"], RW: ["RW", "RM"], LW: ["LW", "LM"], ST: ["ST"], GK: ["GK"] };

function report(w: GameWorld, label: string) {
  const squads = new Map<string, typeof w.players[string][]>();
  for (const p of Object.values(w.players)) if (p.clubId && !p.retired) (squads.get(p.clubId) ?? squads.set(p.clubId, []).get(p.clubId)!).push(p);
  const short: Record<string, number> = {};
  const vets: number[] = [];
  let sizes = 0;
  const examples: string[] = [];
  for (const [id, sq] of squads) {
    sizes += sq.length;
    for (const [k, ps] of Object.entries(SIDES)) {
      const n = sq.filter((p) => p.positions.some((x) => ps.includes(x))).length;
      if (n < 2) {
        short[k] = (short[k] ?? 0) + 1;
        if (examples.length < 6) examples.push(`${w.clubs[id].shortName} ${k}`);
      }
    }
    vets.push(sq.filter((p) => ageOn(p.birthDate, w.meta.date) >= 30).length);
  }
  vets.sort((a, b) => a - b);
  const n = squads.size;
  console.log(`${label}: clubs ${n}, squad ${(sizes / n).toFixed(1)} · positions with fewer than 2 players: ${JSON.stringify(short)} · 30+ p10 ${vets[Math.floor(n * 0.1)]} median ${vets[Math.floor(n / 2)]} · e.g. ${examples.join(", ")}`);
}

report(world, "start");
for (let s = 0; s < seasons; s++) {
  playUntil(world, fakeSimulator, (w) => w.meta.date >= `${2027 + s}-01-31`, 420);
  report(world, `${world.meta.season} January`);
  playUntil(world, fakeSimulator, seasonComplete, 420);
  playDay(world, fakeSimulator);
  playUntil(world, fakeSimulator, (w) => w.meta.date >= `${2027 + s}-09-01`, 420);
  report(world, `${world.meta.season} September`);
}

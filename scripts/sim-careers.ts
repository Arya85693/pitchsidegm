/**
 * Phase 7 check: run many seasons on the real data and watch the population.
 * A healthy world keeps roughly the same number of players, the same spread of
 * overall ratings and the same age profile year after year.
 *
 *   npx tsx scripts/sim-careers.ts [seasons=10] [engine|fake]
 */
import { readFileSync } from "node:fs";
import { ageOn, overall } from "../src/engine/ratings";
import { newGame, playDay, playUntil, seasonComplete } from "../src/engine/season";
import { engineSimulator } from "../src/engine/sim-adapter";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import type { WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 10);
const sim = process.argv[3] === "engine" ? engineSimulator : fakeSimulator;
const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 7 });
const watch = ["Lamine Yamal", "Erling Haaland", "Kylian Mbappé", "Mohamed Salah", "Harry Kane", "Florian Wirtz"]
  .map((n) => Object.values(world.players).find((p) => p.name === n))
  .filter((p) => p !== undefined);

function census(label: string) {
  const active = Object.values(world.players).filter((p) => !p.retired && p.clubId);
  const ovr = active.map(overall).sort((a, b) => b - a);
  const ages = active.map((p) => ageOn(p.birthDate, world.meta.date));
  const pct = (q: number) => ovr[Math.floor(q * (ovr.length - 1))];
  const top = [...active].sort((a, b) => overall(b) - overall(a)).slice(0, 5);
  console.log(
    `${label.padEnd(10)} players ${active.length} · ovr best ${ovr[0]} top10% ${pct(0.1)} median ${pct(0.5)} bottom10% ${pct(0.9)} · 80+ ${ovr.filter((o) => o >= 80).length} · ` +
      `age mean ${(ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1)} · u21 ${ages.filter((a) => a <= 21).length} · 33+ ${ages.filter((a) => a >= 33).length}`,
  );
  console.log(`           best: ${top.map((p) => `${p.name} ${overall(p)}`).join(", ")}`);
  console.log(`           watch: ${watch.map((p) => `${p.name.split(" ").at(-1)} ${p.retired ? "ret" : `${overall(p)}/${p.potential} €${(p.value / 1e6).toFixed(0)}M`}`).join(" · ")}`);
}

census(world.meta.season);
for (let s = 0; s < seasons; s++) {
  const t0 = performance.now();
  playUntil(world, sim, seasonComplete, 420);
  playDay(world, sim); // rolls the season over: development, retirements, youth intake
  const retired = Object.values(world.players).filter((p) => p.retired === world.history.at(-1)?.season).length;
  const youth = Object.values(world.players).filter((p) => p.generated).length;
  const free = Object.values(world.players).filter((p) => !p.retired && !p.clubId).length;
  census(`${world.meta.season}`);
  console.log(`           retired ${retired} · free agents ${free} · generated so far ${youth} · ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}

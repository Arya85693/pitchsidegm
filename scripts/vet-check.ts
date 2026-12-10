/** Diagnostic: what happens to players aged 31+ over one season and summer. npx tsx scripts/vet-check.ts */
import { readFileSync } from "node:fs";
import { ageOn, overall } from "../src/engine/ratings";
import { newGame, playDay, playUntil, seasonComplete } from "../src/engine/season";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import type { WorldSnapshot } from "../src/engine/types";
const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 7 });
const vets = Object.values(w.players).filter((p) => ageOn(p.birthDate, "2027-07-01") >= 32);
console.log("vets", vets.length, "contracts expiring 2027:", vets.filter((p) => p.contract.expires <= 2027).length);
playUntil(w, fakeSimulator, seasonComplete, 420);
playDay(w, fakeSimulator);
const tally: Record<string, number> = {};
for (const p of vets) {
  const k = p.retired ? `left:${p.leftFor}` : p.clubId ? "at club" : "free agent";
  tally[k] = (tally[k] ?? 0) + 1;
}
console.log("right after the summer rollover", tally);
for (let i = 0; i < 100; i++) playDay(w, fakeSimulator);
const t2: Record<string, number> = {};
for (const p of vets) { const k = p.retired ? `left:${p.leftFor}` : p.clubId ? "at club" : "free agent"; t2[k] = (t2[k] ?? 0) + 1; }
console.log("after the summer window", t2, w.meta.date);
console.log("ovr of vets now free:", vets.filter((p) => !p.clubId && !p.retired).map(overall).sort((a, b) => b - a).slice(0, 20).join(","));

/**
 * Phase 11 end-to-end check: take an events.json made by pipeline/feed.py, start a save
 * from world.json, move the save to the event date, and apply the feed twice. The event
 * must be applied exactly once.
 *
 *   python pipeline/feed.py --from-dir pipeline/tests/fixtures/feeds --out <dir>/events.json --today 2023-11-20
 *   npx tsx scripts/realworld-e2e.ts <dir>/events.json
 *
 * The fixture is a real event from November 2023, so the save pretends it was started
 * from a snapshot taken before then.
 */
import { readFileSync } from "node:fs";
import { applyRealEvents, type EventFeed } from "../src/engine/realworld";
import { leagueTable, newGame } from "../src/engine/season";
import type { WorldSnapshot } from "../src/engine/types";

const [eventsPath] = process.argv.slice(2);
const feed = JSON.parse(readFileSync(eventsPath, "utf8")) as EventFeed;
const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: "c9825", startMode: "live", seed: 1 });

console.log(`feed: ${feed.events.length} event(s)`);
for (const e of feed.events) console.log(`  ${e.date} ${e.type} ${e.clubId} points=${e.points ?? "-"} outlets=${new Set(e.sources.map((s) => s.name)).size}`);

const first = feed.events[0];
if (!first) throw new Error("No events in the feed.");
world.meta.worldVersion = "2023-01-01";
world.meta.date = first.date;
const club = world.clubs[first.clubId];
const pts = () => leagueTable(world, club.leagueId).find((r) => r.clubId === club.id)!.points;
const before = pts();
const run1 = applyRealEvents(world, feed).length;
const run2 = applyRealEvents(world, feed).length;
console.log(`${club.name}: ${before} → ${pts()} points · applied on first pass: ${run1}, second pass: ${run2}`);
console.log(`news: ${world.news[0].headline} — ${world.news[0].sourceName} ${world.news[0].sourceUrl}`);
if (run1 !== feed.events.length || run2 !== 0) process.exit(1);

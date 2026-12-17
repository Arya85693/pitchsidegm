# Phase 3: Season Loop Report

**Date:** 10 December 2026
**Result:** Done. A full season of all five leagues (1,752 matches) plays day by day, with correct tables, player stats, condition, injuries, cards and bans, and rolls over into the next season with new fixtures. With the fast stand-in simulator, the whole season runs in **5.5 seconds** on the real data. Every club plays every other club home and away, and the tables are internally consistent. The season tests pass (10 of 10).

**Changed since:** injuries come from real records ([Phase 15](Phase%2015%20-%20Ratings%2C%20Youth%2C%20Injuries%20and%20Transfer%20Realism%20Report.md)); international football, a Calendar tab, match sharpness after long injuries and a ten-season stability check were added ([Phase 18](Phase%2018%20-%20A%20Bigger%20World%20Report.md)).

Phase 2 can play one match. A game needs much more: a calendar that moves one day at a time, fixtures on the right dates, teams picked for each match, a league table, stats that add up across a season, tired and injured players who recover, suspensions, and a handover from one season to the next. This phase builds that loop.

The loop is the backbone of the game. Development (Phase 7), finances (Phase 8), the transfer market (Phase 9) and the news (Phase 10) all run from inside `playDay` and `endSeason`. This report describes the loop as it stands now, including where those phases connect.

---

## 1. What was built

| File | What it is |
|---|---|
| `src/engine/calendar.ts` | Date helpers on plain `"YYYY-MM-DD"` strings |
| `src/engine/schedule.ts` | Fixtures for later seasons: `roundRobin` (the circle method), `generateLeagueFixtures`, `standardCalendar` |
| `src/engine/table.ts` | League tables from results, with goal-difference or head-to-head tie-breaks; `form()` |
| `src/engine/world.ts` | `GameWorld`, the one object that holds a save; `MatchSummary`, `SeasonRecord`, `UserLineup`; `newId` |
| `src/engine/season.ts` | The loop: `newGame`, `playDay`, `playUntil`, `matchContext`, `applyMatch`, `leagueTable`, `endSeason`, `SEASON_TUNING` |
| `src/engine/sim-adapter.ts` | Connects the loop to the Phase 2 engine: team sheets and `engineSimulator` |
| `src/engine/testing/synthetic.ts` | A small made-up world and a fake match simulator, for tests |
| `src/engine/season.test.ts` | 10 tests: round robin, tables, the season loop |
| `scripts/sim-season.ts` | Plays real seasons with the real engine and prints tables, scoring rates and timing |

---

## 2. The big idea: the loop doesn't know how a match is played

```ts
export interface MatchContext {
  fixture: Fixture;
  home: Club;
  away: Club;
  homeSquad: Player[];   // available: at the club, not injured, not suspended
  awaySquad: Player[];
  userLineup: { side: "home" | "away"; lineup: UserLineup } | null;
  seed: number;
  date: string;
}

export interface SimulatedMatch {
  result: MatchResult;
  lineups: { home: string[]; away: string[] };
  conditions?: { playerId: string; condition: number }[];
}

export type MatchSimulator = (ctx: MatchContext) => SimulatedMatch;
```

A `MatchSimulator` is **any function** that takes a fixture's context and returns a result. The loop is handed one and calls it for every fixture. It never imports the match engine.

| Simulator | Where | Used for |
|---|---|---|
| `engineSimulator` | `src/engine/sim-adapter.ts` | The real game: builds both team sheets and plays the Phase 2 engine |
| `fakeSimulator` | `src/engine/testing/synthetic.ts` | Tests and fast scripts: a few lines of maths, no engine |
| The worker's wrapper | `src/game/worker.ts` | Returns the match you watched live for your fixture, and the engine for the rest (Phase 5) |

### Why a pluggable simulator?
1. **Fast, stable tests.** A real match takes about 9 ms, and its results change whenever the engine is retuned. The fake one takes microseconds and never changes, so the 10 season tests run in about **1 second**.
2. **Testing the loop, not the engine.** A season test should fail when the *loop* is wrong (a ban not served, a table that doesn't add up), not because the engine's goal rate moved. With the fake simulator a test knows exactly what will happen: the second home starter is booked in every home match, so a test can count to five yellows and check the ban.
3. **Building in parallel.** The loop was finished and tested while the match engine was still being calibrated.
4. **New uses for free.** The live viewer hands in a match the user watched by passing a wrapper simulator. `playDay` needed no changes.

### The fake simulator, exactly
- **Teams:** the first 11 available players in each squad list, in list order, whatever their positions.
- **Strength:** the average **passing** of those 11; the home side gets +2.
- **Goals:** drawn from a Poisson distribution with mean `λ = max(0.2, 1.35 + (own − opponent) / 25)`.
- **Players:** every starter plays 90 minutes; the 11th player scores all the side's goals; the second home player is booked in every home match.
- **Injuries:** in about one match in ten (`hashSeed(seed) % 10 === 0`), the sixth home player gets a 10-day "Knock".
- **No condition:** it returns none, so the loop's own fatigue formula is used (section 7.4).

*Worked example:* two sides with passing 70. The home side's 72 against 70 gives `λ = 1.35 + 2/25 = 1.43`, and the away side gets `1.35 − 0.08 = 1.27`: about 2.7 goals a match. A strong home side (82 with the bonus) against a weak one (65) gets `2.03` against `0.67`.

The fake simulator is crude on purpose. It exercises the loop and says nothing about realism.

---

## 3. The calendar (`calendar.ts`)

Dates are plain `"YYYY-MM-DD"` strings (a Phase 0 decision), and all date maths happens in **UTC**:

```ts
export function toDate(iso: string): Date {
  return new Date(iso + "T00:00:00Z");
}
```

A `Date` built in local time can shift by a day in some time zones, especially around daylight-saving changes. Pinning everything to midnight UTC means `addDays("2027-03-27", 1)` is `"2027-03-28"` for every player in the world. Strings also sort correctly as text, so "is this fixture before today?" is just `f.date < today`.

| Helper | Example |
|---|---|
| `addDays("2026-08-12", 3)` | `"2026-08-15"` |
| `daysBetween("2026-12-10", "2027-01-07")` | `28` |
| `weekday("2027-08-14")` | `6` (Saturday; 0 is Sunday) |
| `seasonName(2027)` | `"2027/2028"` |
| `formatDate("2027-08-14")` | `"Sat 14 Aug 2027"` |

---

## 4. Fixtures (`schedule.ts`)

The **first season uses the real fixture list** from the snapshot. Later seasons need their own.

### The circle method (`roundRobin`)
1. Fix one club in place and put the others in a circle.
2. Each round, pair the first club in the order with the last, the second with the second-to-last, and so on.
3. Rotate the circle one place. After *n − 1* rounds every pair has met once.
4. The second half of the season repeats the first with home and away swapped.

*Worked example with four clubs* (A fixed; home and away alternate by `(round + i) % 2`):

| Round | Order | Matches |
|---|---|---|
| 1 | A B C D | A v D, C v B |
| 2 | A D B C | C v A, D v B |
| 3 | A C D B | A v B, D v C |
| 4–6 | (mirror) | D v A, B v C · A v C, B v D · B v A, C v D |

The clubs are **shuffled first** with a seed of `hashSeed(save seed, competition, season)`, so the order of clubs in the data never decides the opening day, and every league and season gets different fixtures. Odd-sized leagues get a dummy `"BYE"` club. Alternating home and away stops long runs of home or away games.

### Putting rounds on dates
`standardCalendar(startYear, rounds)` describes a typical European season:

| Rule | Value |
|---|---|
| First matchday | First Saturday on or after 8 August |
| International breaks | 1st Saturday of September, 2nd of October, 3rd of November, 4th of March |
| Midweek rounds | Rounds 15, 20, 30 for 38-round leagues; none for 34 rounds |
| Weekend split | First 60% of a round's matches on Saturday, the rest on Sunday |
| Midweek date | The Tuesday after the previous weekend |

*Worked example: a 20-club league in 2027/28* (actual output):
- Round 1 is Sat 14 Aug (6 matches) and Sun 15 Aug (4), since `ceil(10 × 0.6) = 6`.
- Saturday 4 September is a break, so round 4 is on 11–12 Sept.
- The midweek rounds are Tue 7 Dec 2027 (round 15), Tue 4 Jan 2028 (round 20) and Tue 7 Mar 2028 (round 30).
- Round 38 ends Sun 7 May 2028. An 18-club league ends Sun 30 April.

**Why midweek rounds?** 38 weekends plus 4 breaks don't fit between mid-August and May, so three midweek rounds bring a 20-club league in on time.

Generated fixture ids are readable, for example `eng1-2027-r1-c9825-c8456` (competition, season, round, home, away), which helps debugging.

---

## 5. League tables (`table.ts`)

### The table is never stored
`buildTable()` recalculates it from the fixtures whenever it is needed:

```ts
for (const f of fixtures) {
  if (!f.result) continue;
  addResult(home, f.result.homeGoals, f.result.awayGoals);
  addResult(away, f.result.awayGoals, f.result.homeGoals);
}
for (const row of rows.values()) row.points += adj[row.clubId] ?? 0;
```

A stored table could fall out of step with the results if a result changes, a bug double-counts a match, or a save is edited. A rebuilt table can't. Rebuilding 380 fixtures takes well under a millisecond. Points adjustments (sanctions) are added after the results: a club that won twice and was deducted 10 points shows −4.

### Tie-breaks: goal difference against head-to-head

| Rule | Leagues | After points |
|---|---|---|
| `"gd"` | Premier League, Bundesliga, Ligue 1 | Goal difference, then goals scored |
| `"h2h"` | La Liga, Serie A | Head-to-head among the tied clubs, then overall goal difference, then goals scored |

`tiebreakFor(league)` in `season.ts` gives `"h2h"` to countries `"ESP"` and `"ITA"`. For head-to-head, `sortTable` finds each group of clubs level on points, builds a **mini-table** from only the matches between them (`buildMini`), and ranks the group by mini-table points, then mini-table goal difference, then the overall figures. If three clubs are level, the mini-table covers all three, as in Spain and Italy.

When everything is equal, clubs are ordered by id. Real leagues would use a play-off or fair-play points, but the game needs the same results to always give the same order.

### Worked example (from `season.test.ts`)
Results: A 0–1 B, A 5–0 C, B 0–0 C, A 0–0 D.

| Club | W-D-L | Goals | GD | Points |
|---|---|---|---|---|
| A | 1-1-1 | 5–1 | +4 | 4 |
| B | 1-1-0 | 1–0 | +1 | 4 |
| C | 0-1-1 | 0–5 | −5 | 1 |
| D | 0-1-0 | 0–0 | 0 | 1 |

- **Premier League rule:** A's +4 beats B's +1. **A is top.**
- **La Liga rule:** only A v B counts, and B won it. **B is top.**

---

## 6. The game world (`world.ts`)

A save is **one object**, `GameWorld`:

| Field | What it holds |
|---|---|
| `meta` | Save id and name, your club, start mode, season, date, seed, snapshot version |
| `leagues`, `clubs`, `players` | The world; clubs and players keyed by id |
| `fixtures` | This season's fixtures, all leagues, sorted by date |
| `results` | A `MatchSummary` for each match played this season |
| `news`, `history` | News items; one `SeasonRecord` per finished season (tables, champions, top 10 scorers, your finish) |
| `userLineup` | Your XI and bench, or `null` to let the assistant pick |
| `nextId` | Counter for new ids |
| Later-phase fields | `appliedEvents`, `shortlist`, `offers`, `transfers`, `notice` |

One object makes saving one write, exporting one `JSON.stringify`, and testing easy: build a world, run a function, inspect it.

### `newId`
```ts
export function newId(world: GameWorld, prefix: string): string {
  world.nextId += 1;
  return `${prefix}${world.nextId}`;
}
```
News items get `n…`, generated youth players `g…`, transfer offers `o…`. **Why a counter, not random ids?** Random ids would make two runs of the same save differ, breaking the rule that a save replays exactly from its seed. A counter stored in the world is reproducible and survives saving and loading.

### `MatchSummary`
Each match keeps a compact summary:
- score and team stats;
- **key events** only: goals, own goals, penalties scored and missed, cards, substitutions, injuries;
- match ratings for everyone who featured;
- both starting XIs.

The full event stream (every shot and save) isn't kept, which keeps saves small. Summaries are cleared when the next season starts; tables and top scorers live on in `history`.

---

## 7. The season loop (`season.ts`)

### 7.1 Starting a save: `newGame`

`newGame(snapshot, options)` clones the pipeline's `WorldSnapshot` (`structuredClone`, so one snapshot can start many saves) and builds a `GameWorld`. There are two start modes:

| | Start of Season | Live (point in time) |
|---|---|---|
| Start date | 3 days before the first matchday | The snapshot date |
| Real results so far | All cleared | Kept, marked `real: true` |
| Real 2026/27 player stats | Dropped | Kept |
| 2025/26 stats | Kept | Kept |
| Real injuries | Kept, shifted to count from the start date | Kept as they are |
| Points adjustments | Applied | Applied |
| Matches postponed in real life | n/a | Moved to the next Wednesday |

With today's snapshot (10 December 2026):
- **Start of Season** begins on **12 August 2026**, three days before the first matchday on 15 August, with all 1,752 fixtures unplayed. The real 2026/27 stats of 2,197 players are dropped.
- **Live** begins on **10 December 2026**, with 657 real results already in the tables and 1,095 fixtures left.

**Why drop this season's stats in Start of Season?** Otherwise a striker would start August with 12 goals from real matches the save is about to replay, and the scoring charts would be nonsense. Last season's stats stay as history.

**Why shift injuries?** The snapshot is from December, but the save starts in August. Copying the real return dates would turn a four-week injury into a five-month one. The *time left* is kept instead:

```ts
const daysLeft = Math.max(1, daysBetween(snapshotDate, injury.until));
return { ...injury, until: addDays(startDate, daysLeft) };
```

*Worked example:* Martín Zubimendi is injured until **7 January 2027**, 28 days after the snapshot. In a Live save he returns on 7 January. In a Start of Season save he misses the first 28 days and returns on **9 September 2026**. All 381 injured players in the snapshot are treated this way.

The rest of `newGame`:
- sets default morale (65) and condition (100), and clears suspensions and yellows;
- sorts the fixtures by date (then by id, so the order is stable);
- builds `meta`, with a save id of `save-<hash of seed, club and creation time>`;
- posts the first news item, "*Club* appoint new manager";
- sets up club finances (`initFinances`, Phase 8).

The real-world time is passed in as `now` rather than read inside, so tests produce identical worlds.

### 7.2 Playing a day: `playDay`

| Step | Function | What happens |
|---|---|---|
| 0 | `seasonComplete` → `endSeason` | If every fixture is played, roll over (section 7.5) and stop |
| 1 | `weeklyRoundups` | On Mondays, the league and transfer round-ups for the previous week (Phase 10) |
| 2 | Matches | For each fixture today: build the context, simulate, apply the result, write a report or story, post injury news |
| 3 | `financeDay` | Matchday income for today's home sides; monthly money on the 1st (Phase 8) |
| 4 | `marketDay` | Offers expire; in a window, computer-run clubs buy and sell and may bid for your players (Phase 9) |
| 5 | `recoverOvernight` | Finished injuries are cleared; everyone regains condition |
| 6 | Date | `meta.date` moves on one day |

**Why this order?**
- **Round-ups first:** Monday's round-up covers the week up to Sunday, before today's events.
- **Matches before finances:** gate money is paid for games actually played.
- **Matches before the market:** clubs see today's injuries and form before they bid.
- **Recovery last:** it stands for the night. A player who finishes a match on 70% has recovered some of it by morning.
- **The date moves last**, so every step sees the same "today".

`playDay` builds the players-by-club map **once per day** and reuses it for every fixture. It returns a `DayReport`: the date, fixtures played, your fixture if any, whether the season ended, and how many bids for your players arrived.

### 7.3 Playing many days: `playUntil`

```ts
playUntil(world, simulate, stop, maxDays = 400, stopAfter?)
```

It plays days until one of these happens:
- `stop(world)` is true, checked **before** each day;
- the season ends;
- `stopAfter(report)` is true for the day just played (used in Phase 9 to stop when a bid arrives);
- `maxDays` days have passed, as a safety net.

Each button in the web app is `playUntil` with a different `stop`. The key one is `userMatchToday`. Because it is checked before the day is played, the loop stops on the **morning** of your match, and the interface can let you pick a team and choose to watch or simulate.

### 7.4 Applying a result: `applyMatch`

#### Context, seed and line-ups
`matchContext()` gives the simulator:
- the two clubs;
- each club's **available** players (`isAvailable`: not injured today, not suspended);
- your line-up, if it's your match;
- the seed `hashSeed(world.meta.seed, fixture.id)`.

**Why seed each fixture from its id?** The match's randomness then depends only on the save and the fixture, not on how many matches were played before it, or in what order. The live viewer calls the same `matchContext()`, so a watched match starts from exactly the same squads and seed as a simulated one.

`matchInput(ctx)` in `sim-adapter.ts` builds the team sheets:
- **Computer-run clubs, and yours when you haven't picked a team:** the engine's `buildTeamSheet`. Every (player, formation slot) pair is scored `rating in that position × (0.8 + 0.2 × condition/100)`. Pairs are taken best first, skipping players and slots already used, and the bench is the best 9 of the rest, with one spare keeper.
- **Your club when you have picked a team:** `sheetFromUserLineup`. A slot whose player can't play (injured, suspended or sold since) is filled with the best available player for that position, and the bench is topped up to 9. A stale line-up never stops a match.

#### What `applyMatch` updates
1. **Score** on the fixture.
2. **Bans served.** Every suspended player at either club loses one match from his ban. This happens *before* today's cards are counted, so a player sent off today doesn't serve his ban in the same match.
3. **Season stats** for each player who featured, in the row for (season, club, competition): appearances, starts, minutes, goals, assists, shots, shots on target, xG, key passes, tackles, interceptions, saves, and a running sum of match ratings for the average. A goalkeeper who played 60+ minutes of a match in which his team conceded nothing gets a clean sheet.
4. **Condition.** If the simulator tracked fatigue (the real engine does), the player keeps his final-whistle condition. Otherwise `loss = (26 − stamina / 8) × minutes / 90`. Never below 30.
5. **Morale from the result** for everyone who featured: +3 win, 0 draw, −3 loss, +2 more for a rating of 8 or above, kept within 0–100.
6. **Morale from playing time** (Phase 7's `playingTimeMorale`): regulars left out lose morale, everyone else drifts back towards content.
7. **Cards.** A yellow (without a red in the same match) adds to the season count, and every 5th one brings a one-match ban. A red card, including two yellows, brings a one-match ban.
8. **Injuries** start on the match date. A new injury only replaces an existing one if it lasts longer.
9. **The summary** is stored in `world.results`.

*Worked example: condition.* With the fallback formula, a stamina-80 midfielder playing 90 minutes loses `26 − 80/8 = 16` points, from 100 to 84.

*Worked example: a ban.* A centre-back gets his 5th yellow on matchday 12, so `suspendedMatches` becomes 1. On matchday 13, `isAvailable` leaves him out of the squad the simulator sees, and applying that match takes his ban back to 0. He is available for matchday 14. A test plays exactly this and checks the club played one match during the ban.

#### Overnight recovery
`recoverOvernight` runs at the end of every day:
- An injury whose end date has arrived is cleared. The player is already available on that day.
- Condition below 100 rises by
  `gain = max(4, 9 + (stamina − 50) / 20 − 0.4 × years over 30)`.

| Player | Daily gain | 70% to full |
|---|---|---|
| Age 25, stamina 80 | 10.5 | 3 nights |
| Age 25, stamina 50 | 9 | 4 nights |
| Age 34, stamina 60 | 7.9 | 4 nights |
| Age 38, stamina 40 | 5.3 | 6 nights |

With one match a week, almost everyone is back to full fitness. In a Saturday–Tuesday–Saturday week, older and less fit players start the Tuesday match below 100, and rotation starts to matter.

### 7.5 The end of the season: `endSeason`

The season rolls over **the day after its last match**, so the final tables can be seen (and celebrated) before the next fixtures replace them.

| Step | What happens |
|---|---|
| 1. Record | Final table, champion and top 10 scorers per league, and your finish, pushed onto `world.history` |
| 2. News | "*Club* crowned *League* champions" for each league |
| 3. Development | `developWorld`: growth, decline, retirements, squad trimming, youth intake (Phase 7) |
| 4. Contracts | `expireContracts`: computer-run clubs renew who they want, the rest leave (Phase 9) |
| 5. Finances | `closeSeasonFinances`: merit money, reputation, next season's budgets (Phase 8) |
| 6. Hooks | `endOfSeasonHooks`, an empty list kept for Phase 12's promotion and relegation |
| 7. Reset | Season yellows, suspensions and points adjustments back to 0 |
| 8. Next season | `startNextSeason`: new fixtures for every league, results cleared, season name moved on, everyone's condition 100 |

**Why this order?**
- The record comes first, so history captures the season exactly as it finished, before anyone ages or moves.
- Development comes before contracts, so clubs decide renewals on next year's ratings.
- Finances come after both, so the wage bill reflects the squads that remain.
- The reset and the new fixtures come last, because every step before them reads this season's data.

**The summer is played, not skipped.** `startNextSeason` doesn't move the date. The calendar carries on day by day from the end of May to the first matchday in August, because things happen in the summer:
- the transfer window is open from 1 June to 31 August;
- wages are paid on the 1st of each month;
- news keeps coming.

On today's data the summer is **75 days** (31 May to 14 August 2027).

### 7.6 `SEASON_TUNING`

| Constant | Value | Meaning |
|---|---|---|
| `conditionLossBase` | 26 | Condition lost over 90 minutes = 26 − stamina / 8, when the simulator doesn't track fatigue |
| `conditionLossStaminaDivisor` | 8 | |
| `recoveryPerDay` | 9 | Condition regained per night, before stamina and age |
| `yellowsPerBan` | 5 | Every 5th yellow brings a one-match ban |
| `redCardBan` | 1 | Matches banned for a red card |
| `moraleWin` / `moraleDraw` / `moraleLoss` | +3 / 0 / −3 | Morale change for players who featured |
| `preseasonDays` | 3 | Days before the first matchday that a Start of Season save begins |

Values written directly in the code:

| Value | Where | Meaning |
|---|---|---|
| 30 | `applyMatch` | Lowest condition after a match |
| +2 | `applyMatch` | Morale bonus for a match rating of 8+ |
| 60 min | `applyMatch` | Minimum for a goalkeeper's clean sheet |
| 4, (stamina − 50)/20, 0.4 per year over 30 | `recoverOvernight` | Minimum gain, stamina effect, age effect |
| 400 days | `playUntil` | Default safety limit (the scripts use 420) |

These were chosen to give sensible behaviour, not fitted to data. Five yellows for a ban matches the Premier League rule; other leagues count yellows slightly differently. A one-match ban for any red is a simplification: a straight red often costs three matches.

---

## 8. Tests (`season.test.ts`)

`npx vitest run src/engine/season.test.ts`: **10 passed**, in about 1 second.

| Test | What it proves |
|---|---|
| Round robin, 20 clubs | 38 rounds of 10; every (home, away) pair exactly once; nobody plays twice in a round |
| Points and deductions | Two wins, 5–0 on goals, −10 points: shows −4 and finishes bottom |
| Head-to-head against goal difference | The worked example in section 5, under both rules |
| A full consistent season | Every club played 10; goals for = goals against; player goals = table goals |
| Rollover | One history record, season 2027/2028, 30 new unplayed fixtures, a "champions" story |
| Deterministic | The same seed twice gives the same final table |
| Live against Start of Season | Live keeps 3 rounds of real results and a −6 deduction; Start of Season clears all results |
| Injuries shifted | A 40-day injury is still 40 days from the save's start |
| Stops on your match day | `playUntil(…, userMatchToday)` stops that morning; the next `playDay` plays it |
| Bans | The 5th yellow gives a ban of 1, served by missing exactly one match |

`syntheticSnapshot(leagues, clubsPerLeague, seed)` builds the test world:
- club strength is 62–80, every club has a 20-player squad of the same shape, and attributes are the club level ± 10;
- the first league is English and the second Spanish, so both tie-break rules run;
- its fixtures come from the same `generateLeagueFixtures` and `standardCalendar` as real later seasons, so the scheduler is exercised too.

---

## 9. Results on the real data

### With the fake simulator (the loop check)
These come from the logic of `scripts/sim-season.ts` (seed 2026, Start of Season, user club Arsenal), with `fakeSimulator` instead of the real engine. `sim-season.ts` itself only runs the real engine: its second argument is the start mode, not a simulator. So the fake run used the same code with the simulator swapped.

| Check | Result |
|---|---|
| Matches | **1,752** across 5 leagues |
| Days played | 292 (12 Aug 2026 to the day after the last match, 30 May 2027) |
| Time | **5.5 s** for the season (4.3 s of it on match days) |
| Every club played every other home and away | Yes: 38 matches each in 20-club leagues, 34 in 18-club leagues |
| Goals for = goals against | Yes in every league (Premier League 950, La Liga 971, Bundesliga 841, Serie A 1,024, Ligue 1 826) |
| Goals in player stats = goals in the table | Yes, all five leagues |
| Points = 3 × decisive matches + 2 × drawn matches | Yes (Premier League: 3 × 283 + 194 = 1,043) |
| Goals per match; home / draw / away | 2.63; 41.0% / 25.6% / 33.4% |
| Rollover | 0.3 s; 1,752 new fixtures from 14 Aug 2027 to 7 May 2028 |
| Summer | 75 days, about 5.5 s, almost all of it in the transfer market |
| Save size | 2.9 MB of JSON at the start, 4.1 MB after a season and summer |

Champions: Manchester City, Barcelona, Bayern München, Inter, Paris Saint-Germain. Arsenal finished 5th.

These numbers prove the **loop** is right. They say nothing about football realism, because the fake simulator picks the first 11 in list order, rates teams on passing, and gives every goal to the 11th player. That is why the "top scorers" are defenders with 50+ goals, such as Luka Vušković with 58.

### Real-engine season (filled in after Phase 2 recalibration)

The same season with the real match engine (`npx tsx scripts/sim-season.ts 1`, seed 2026, transfer market and finances active) after the Phase 2 recalibration:

| Measure | Result | Real-world target |
|---|---|---|
| Matches simulated | 1,752 in 29.4 s (16.8 ms each, all leagues, all systems) | — |
| Goals per match | 2.63 | 2.6–2.9 |
| Home / draw / away | 46.0% / 22.9% / 31.1% | 43–46 / 23–27 / 29–33% |
| Champions' points (PL / LaLiga / BL / Serie A / L1) | 82 / 93 / 80 / 101 / 84 | 80–95 |
| Last place's points | 26 / 24 / 26 / 17 / 14 | 15–30 |
| Golden boot | 32 / 30 / 38 / 30 / 24 | 25–38 |

One season is one sample: Juventus reached 101 points in this run. Averaged over four seasons (`scripts/real-calibration.ts 4`), champions average 84.5 points, last place 22.5 and the golden boot 31.4 (see the Phase 2 report). The loop itself is about 2 ms of each 16.8 ms. The rest is the match engine, which is why the game simulates in a background worker.

---

## 10. Limitations

- **`sim-season.ts` had no fake mode (fixed).** It now takes a third argument like the other scripts: `npx tsx scripts/sim-season.ts 1 season-start fake`.
- **Start of Season isn't truly August.** Results, stats and injury timing are rewound, but squads, ratings, values and contracts are as of the December snapshot.
- **Points adjustments apply in both modes.** A deduction given in November would count from August. There are none in today's snapshot.
- **Bans are simplified.** Every red is one match. Every 5th yellow is a ban in every league. Yellow counts and bans are wiped each summer, so a ban never carries over.
- **Head-to-head applies all season.** Real La Liga rules only use it once both meetings have been played.
- **Generated calendars are simple.** There is no winter break. A round can fall on Christmas Day. Seasons end in early May. All five leagues use the same dates.
- **Postponed matches in a Live start all go to the same Wednesday.**
- **Computer-run clubs' tactics are fixed.** They pick their best XI each match but always use the formation and style stored on the club.
- **Two slightly different team pickers.** The engine's `pickLineup` weighs condition as `0.8 + 0.2 × condition`, the squad screen's "Auto pick" (Phase 4) as `0.85 + 0.15 × condition`.
- **Earlier seasons' match reports aren't kept**, only their tables and top scorers.
- **Clean sheets count the whole match**, not only the keeper's own minutes.
- **Leftover code.** `financeSkippedDays` in `finance.ts` was written for when the calendar jumped over the summer and is no longer called.
- **The summer costs as much time as the season**, because the transfer market runs every day of the window.

---

## 11. How to run the checks yourself

```powershell
npx vitest run src/engine/season.test.ts     # the 10 season tests (about 1 s)
npx tsx scripts/sim-season.ts                # one real-engine season, Start of Season
npx tsx scripts/sim-season.ts 1 live         # the same from a Live start
npx tsx scripts/sim-season.ts 3              # three seasons, two rollovers
```

---

## 12. How to explain this phase in an interview

- "The season loop takes the **match simulator as a parameter**. In the game it's the real engine; in tests it's a five-line fake. That kept tests fast and stable, let me build the loop while the engine was being tuned, and later let me plug in a match the user watched live without touching the loop."
- "I **never store the league table**. It's rebuilt from results every time, so it can't drift out of sync. Spain and Italy break ties with **head-to-head mini-tables**; the others use goal difference."
- "**Each fixture's seed comes from the save seed and the fixture id**, so results don't depend on the order of play and a save replays exactly."
- "The game moves **one day at a time** in a fixed order: news round-ups, matches, finances, transfer market, overnight recovery. Even the summer is played day by day, because that's when the transfer window is open."
- "There are **two start modes from one snapshot**. Live keeps the real table; Start of Season clears results, drops this season's real stats and shifts every injury so the time left counts from the save's start."

# Phase 12: Lower Divisions, Cups and Europe Report

**Date:** 10 December 2026
**Result:** Done. The world now has ten leagues: the top five plus each country's second tier (198 clubs, 5,456 players). Every season has five domestic cups, a 20-club Champions League with a league phase, and promotion and relegation with each country's real play-off format. A full ten-league season (about 4,070 matches) simulates in about 65 seconds and every competition finishes with a winner. Clubs move up and down, relegated clubs get parachute money and lose players in the relegation exodus, and the next season starts with new cups and a new Champions League drawn from the final tables. All tests pass (112 engine and UI tests, 65 pipeline tests).

**Changed since:** the European cups use the real 36-club format, the game has 21 leagues, and international football was added ([Phase 18](Phase%2018%20-%20A%20Bigger%20World%20Report.md)).

Before this phase a save was five separate leagues that ended in May and started again in August. Nothing connected them and nothing was at stake at the bottom. Phase 12 adds the parts of a football season that sit *around* the league:

- **Second tiers**: Championship, LaLiga2, 2. Bundesliga, Serie B, Ligue 2.
- **Domestic cups**: FA Cup, Copa del Rey, DFB-Pokal, Coppa Italia, Coupe de France. Each covers both divisions of its country, with byes for the big clubs and home advantage for the smaller side.
- **Europe**: one Champions League in the new 2024 style, with a league phase followed by knockouts.
- **The pyramid**: automatic promotion and relegation, plus play-offs that follow the real rules (England, Spain and Italy play off 3rd to 6th; Germany and France play a two-legged tie between the top tier's 16th and the second tier's 3rd).

---

## 1. What was built

| File | What it is |
|---|---|
| `pipeline/fetch.py`, `parse.py`, `ratings.py`, `build_world.py` | `--second-tier` / `--with-second-tier`: fetch, parse, rate and build the five second divisions (see the Phase 1 report, section 11) |
| `pipeline/tests/test_pipeline.py`, `tests/fixtures/leagues/`, `stats/` | Offline tests for the second-tier data |
| `public/data/world.json` | The ten-league world: 6.8 MB, 198 clubs, 5,456 players, 3,758 real fixtures |
| `src/engine/competitions.ts` | Cups, the Champions League and play-offs: dates, draws, ties, penalties, news |
| `src/engine/pyramid.ts` | Each country's promotion rules, starting play-offs, moving clubs |
| `src/engine/season.ts` | Wires both in: competitions at the start of a season, advanced every day, promotion at the end; `europeQualifiers`; `setLeagueTactics` |
| `src/engine/schedule.ts` | `midweekRoundsFor`: long leagues (42 and 46 rounds) get enough Tuesday rounds to finish in May |
| `src/engine/finance.ts`, `types.ts` | Budgets that follow a club into its new division; parachute payments that start the right season |
| `src/engine/world.ts` | `GameWorld.competitions`; `SeasonRecord.cups` and `.moves` |
| `src/engine/competitions.test.ts` | 5 tests: the league phase draw, dates against league fixtures, a full run to winners, a tie on penalties, knockout date order |
| `src/engine/pyramid.test.ts` | 3 tests: the English play-off and moves, a reserve side skipped, the German cross play-off |
| `src/engine/season.test.ts` | New test for league-relative tactics; the rollover test counts league fixtures only |
| `src/ui/screens/Competitions.tsx` | The **Cups** page: winners, league-phase table, each round's ties with aggregates and penalties |
| `src/ui/lib/select.ts` | `fixtureLabel`: "FA Cup · Quarter-finals", "Champions League · League phase, matchday 3" |
| `Dashboard.tsx`, `Match.tsx`, `Fixtures.tsx` | Use `fixtureLabel`, so cup and European matches are named everywhere |
| `Table.tsx` | Promotion, promotion play-off and relegation play-off zones, with a legend that depends on the division |
| `App.tsx`, `GameShell.tsx` | The `/competitions` routes and the **Cups** item in the top menu |
| `scripts/sim-season.ts` | Now prints goals per league, every competition's winner and final, the last day played, and every move |
| `src/engine/news.ts` | The user's match reports name the competition and round for cup and European games |
| `scripts/ui-competitions.ts` | Browser check: plays a season as Arsenal and screenshots the cups, the Champions League, the Championship table and the news |

---

## 2. The big picture

```
 newGame / startNextSeason
   │  league fixtures (real ones for the first season, generated after that)
   │  setLeagueTactics ─ each AI club's mentality from its rank in its own league
   └─ createSeasonCompetitions ─ picks dates, draws the Champions League league phase
                                 and each cup's first round
 playDay (every match day)
   │  plays every fixture of the day: league, cup, European, play-off
   ├─ advanceCompetitions ─ settles finished ties, draws the next round, crowns winners
   └─ startPlayoffs ─ when a second tier (or both tiers in GER/FRA) has finished
 seasonComplete = every fixture played AND every competition has a winner
 endSeason
   │  record.cups = winners
   ├─ promoteAndRelegate ─ moves clubs, parachutes, relegation exodus, news
   ├─ closeSeasonFinances ─ budgets for the division each club will play in
   └─ startNextSeason ─ new fixtures, tactics, competitions (qualifiers from the final tables)
```

**The key design idea:** a knockout round is drawn only when the round before it has finished. The fixture list therefore never holds a match whose teams aren't known yet. Every cup, the Champions League and every play-off share one simple loop: *settle the ties, draw the next round, repeat until there is a winner*.

---

## 3. The data: five second tiers

The pipeline gained a `--second-tier` switch (details in the Phase 1 report, section 11). The world now has:

| League | id | Clubs | Rounds |
|---|---|---|---|
| Championship | `eng2` | 24 | 46 |
| LaLiga2 | `esp2` | 22 | 42 |
| 2. Bundesliga | `ger2` | 18 | 34 |
| Serie B | `ita2` | 20 | 38 |
| Ligue 2 | `fra2` | 18 | 34 |

They are `tier: 2` and have `relegation: []`. The game has no third tier, so nobody goes down from them. The ratings use the same method as the top flights, so a second-tier club really is weaker. The average starting player's attributes are about 68.6 in the Premier League, 61–64 in the other top flights and 52–58 in the second tiers.

---

## 4. Dates: fitting a season around the leagues

Cups and Europe are played on **Wednesdays**. `freeWednesdays(world, from, to, competitionIds)` returns every Wednesday between two dates with no league match on the Tuesday, Wednesday or Thursday, so a cup night is never two days from a league game. The `competitionIds` argument says which leagues count, and that matters:

- **Europe** only checks the **top flights**. Only top-flight clubs are in it, and the Championship's Tuesday games shouldn't block a Champions League night.
- **Each country's cup** checks **only its own two leagues**, and also avoids the European dates (the big clubs play in both). Different countries' cups can share a Wednesday, because no club is in two countries' cups.

*An earlier version used one shared pool of Wednesdays checked against all ten leagues. Second tiers play midweek, so few Wednesdays were free. Europe took fourteen of them, and the FA Cup and Copa del Rey found too few dates and were silently skipped. The per-country calendar fixed that.*

`spread(dates, n)` picks `n` dates evenly from a sorted list. That puts the FA Cup's rounds in September, January, March, March and May rather than five weeks in a row.

### The Champions League calendar

`createSeasonCompetitions` picks, in order:

1. **League phase**: 8 Wednesdays before 1 February.
2. **Knockout play-offs**: 2 Wednesdays after the league phase, before 1 March.
3. **Quarter-finals**: 2 Wednesdays after the play-offs, before 12 April.
4. **Semi-finals**: 2 Wednesdays after the quarters, before 16 May.
5. **Final**: the Saturday a week after the later of the last league match and the second semi-final.

Each round is taken with `take(after, before, n)`: dates strictly after the previous round and before a deadline. *An earlier version picked from the whole pool, so the knockout play-off once landed before the league phase ended. Its first leg was never played, the season never finished, and the simulation ran into October.* If the dates can't all be found, the competition is not created. That is a safe failure, because nothing half-made is ever scheduled.

### Domestic cups

All clubs of both divisions enter: 44 in England, 42 in Spain, 36 in Germany, 40 in Italy, 36 in France. `size` is the largest power of two that fits (32). A first round cuts the field down to it: the weakest `(clubs − size) × 2` clubs play, and the rest get **byes**. For the FA Cup that means 24 clubs play 12 first-round ties and 20 go straight to the round of 32. "Strength" for the byes is `(3 − tier) × 100 + reputation`, so every top-flight club ranks above every second-tier club.

The final is the first Saturday after the later of the country's last league match and its last cup round. Cup finals land in late May or June, after the league season.

### The long-league calendar fix

Seasons after the first use generated fixtures (`generateLeagueFixtures` with `standardCalendar`). The calendar used to give every league of 38+ rounds the same three midweek rounds, which only suits 38-round leagues. The Championship's 46 rounds ran to late June and its play-off final into **mid-July**. `midweekRoundsFor(rounds)` now gives every round beyond 35 (the free weekends from mid-August to mid-May) a Tuesday slot. They are spread evenly and never placed in consecutive rounds, because two midweek rounds in a row would land on the same Tuesday:

| Rounds | Midweek rounds | Last matchday (2027/28) |
|---|---|---|
| 34 | none | 30 April |
| 38 | 15, 20, 30 (as before) | 7 May |
| 42 | 4, 10, 16, 22, 27, 33, 39 | 7 May |
| 46 | 4, 8, 12, 16, 20, 24, 27, 31, 35, 39, 43 | 7 May |

---

## 5. The Champions League

`europeQualifiers(world, record)` lists the qualified clubs, best first. It takes each top flight's Champions League positions (`league.europe.ucl`, for example 1st to 4th in England) from the final table. For a brand-new save with no table yet, it ranks by reputation instead. The lists are **interleaved**: every league's 1st, then every league's 2nd, and so on, so the strongest seeds come first. The first 20 are taken, made even if needed.

### The league phase draw (`leaguePhaseFixtures`)

Twenty clubs and eight matchdays. Each club meets eight **different** opponents, never one from its own country if that can be avoided. For each matchday the clubs are shuffled with a seeded RNG, and each unpaired club takes the first unpaired club it hasn't met, preferring another country. If the greedy pairing gets stuck, it tries again with a new shuffle (up to 200 attempts).

**Home and away balance** uses graph theory. Every club should have exactly **4 home and 4 away** games. Flipping fixtures one by one kept leaving a club with 5 home games. The fix (`balanceHomeAway`) treats the fixtures as a graph: clubs are nodes and fixtures are edges. Every club has 8 edges, an even number, so the graph has an **Euler circuit**: a walk that uses every edge once (Hierholzer's algorithm). Walk it and make the club you leave from the home side. Every time the walk arrives at a club it also leaves it, so each club is the home side exactly as often as the away side: 4 and 4. A test checks this for every club.

### After the league phase

`leaguePhaseTable` ranks the clubs by points, then goal difference (`tiebreak: "gd"`). Then:

- **1st to 4th** go straight to the quarter-finals (`comp.direct`).
- **5th to 12th** play the two-legged **knockout play-offs**, seeded: 5th v 12th, 6th v 11th, 7th v 10th, 8th v 9th.
- **13th to 20th** are out.

The quarter-final draw follows a bracket: **1st plays the winner of 8th v 9th**, 2nd the winner of 7th v 10th, and so on. The semi-finals pair winners in order (QF1 v QF2, QF3 v QF4). Both are two-legged, and the final is one match. A news story announces the league phase result and the final.

---

## 6. Ties, legs and penalties

A **tie** (`Tie`) is `aId` v `bId` with one or two `legs` (fixture ids). `aId` is at home in a single match and in the first leg; the second leg swaps the sides. `bId: null` is a **bye**.

`resolveTie` adds up each side's goals over the legs. Away goals don't count extra, as in UEFA's rules since 2021. A level aggregate goes to a **penalty shootout** (`shootout`): five kicks each, then sudden death. Each kick goes in with probability `penaltyConversion` = 0.76 (roughly the real rate), plus or minus `shootoutEdgePerRep` × the reputation gap, so a much bigger club has a small edge. The shootout is seeded by the tie id, so the same save always gets the same result.

**There is no extra time** in this version: a level tie goes straight to penalties.

In cups, `drawRound` puts the **lower-division club at home** when two divisions meet, a real FA Cup and Copa del Rey tradition.

Fixture ids carry the round: league-phase matchdays are rounds 1–8, knockout rounds 101, 102, ... (so nothing clashes with league rounds), and second legs end in `-l2`.

---

## 7. The pyramid: promotion, relegation and play-offs

`PYRAMID` in `pyramid.ts` holds each country's rules:

| Country | Down automatically | Up automatically | Play-off |
|---|---|---|---|
| England | 18th–20th | 1st–2nd | Championship 3rd–6th: two-legged semis (3 v 6, 4 v 5), one-match final |
| Spain | 18th–20th | 1st–2nd | LaLiga2 3rd–6th, same format |
| Italy | 18th–20th | 1st–2nd | Serie B 3rd–6th, same format (really 3rd–8th) |
| Germany | 17th–18th | 1st–2nd | Bundesliga 16th v 2. Bundesliga 3rd, two legs |
| France | 17th–18th | 1st–2nd | Ligue 1 16th v Ligue 2 3rd, two legs (the "barrage"; Ligue 2 really plays a small play-off first) |

`startPlayoffs` runs after every match day. When a country's second tier has finished (in Germany and France both tiers, since the top tier's 16th is involved), it creates the play-off with `createPlayoff`. The semi-finals are on the next Wednesday and the following Saturday, and the final ten days after the Wednesday. It also posts a news story. Play-offs are ordinary competitions (`kind: "playoff"`), so they appear on the Cups page and the season can't end until they're done.

**Reserve sides can't go up.** Real Sociedad B plays in LaLiga2, but a club's B team may not play in the same division as its first team. `canGoUp` rejects any club whose name ends in " B" or " II", and `promotionOrder` takes the second-tier table without them. If Real Sociedad B finishes 2nd, the 3rd-placed club goes up automatically and the play-off takes 4th to 7th. *The first ten-league simulation had Real Sociedad B in the Segunda play-off; this rule came from that.*

### Moving clubs (`promoteAndRelegate`)

At the end of the season, with the final tables in the season record:

1. Down: the top tier's `relegation` positions, plus the losing top-tier club of a cross play-off.
2. Up: the first two eligible second-tier clubs, plus the play-off winner (in Germany and France, only if the second-tier club won).
3. `moveClub` updates both leagues' `clubIds` and the club's `leagueId`.
4. Every relegated club gets **parachute payments** (`startParachute`, Phase 8) and the **relegation exodus** (`relegationExodus`, Phase 9). Ambitious players who joined recently ask to leave, while long-serving players and academy products stay: the Juventus 2006 pattern from the overview.
5. A news story, "X, Y, Z up; A, B, C down", for the user's country or whenever the user's club moved.

Each move is stored in `record.moves` with how it happened (`relegated`, `promoted` or `play-off`). Divisions keep their sizes, because the same number of clubs go each way.

---

## 8. Budgets in a new division (`finance.ts`)

The Phase 8 season-end step (`closeSeasonFinances`) had to change, because it now runs **after** clubs have moved:

- **The finishing-position reputations** (`repByRank`) come from the clubs in the final table, not the league's current members. The league now holds next season's clubs.
- **Next season's plan uses the club's new league.** A promoted club's TV money, ticket prices and merit payment follow the top flight. The board expects a promoted club to finish **third from bottom** and a relegated club to finish **3rd**, a promotion challenge. A club that changed division gets no European income in its plan.
- **The parachute starts in the right season.** `startParachute` marks a new parachute `fresh`. The season-end step had been using up one year of a parachute that had only just started. Now it only clears the flag the first time, and counts down from the next summer.

---

## 9. AI tactics follow the league (`setLeagueTactics`)

The first ten-league run scored only **2.16 goals a match**. Top flights were fine, but the second tiers scored 1.4–2.1, while real ones score about 2.3–2.6.

The investigation ruled things out one at a time:

1. **Lower attributes overall?** A test lifted every player in a weak match by the same amount (keeping the gap between the sides). Goals didn't move: 1.53 v 1.54 in Serie B. The engine already works on *differences*, so the overall level isn't the cause.
2. **Keepers too good for the strikers?** Finishing minus goalkeeping is about −1 to +1 in every league. Not the cause either.
3. **Shot volume.** Premier League matches had 29 shots, Serie B matches 18. Something made lower-league teams shoot less.
4. **Tactics.** The pipeline gave clubs a mentality from their **absolute** reputation: attacking at 80+, defensive below 52. Almost every second-tier club was set to **defensive** (20 of 22 in LaLiga2), and 12 of 20 Premier League clubs to **attacking**. In the engine a defensive side shoots about 15% less, keeps more players back and makes fewer forward runs.

**The fix:** mentality depends on a club's **rank inside its own league**. Of the clubs ranked by reputation, the top quarter (`attackingShare` 0.25) are attacking with high pressing, the bottom tenth (`defensiveShare` 0.1) defensive, and the rest balanced with medium pressing. A big club in the Championship plays to win the league; a small club in the Premier League sits deep. It runs in `newGame` and again at every season start. That way promoted and relegated clubs adjust, and AI clubs adapt as their reputation changes. The user's club keeps whatever the user chose.

The result: second tiers score **2.3–2.6 goals a match** and the top five **2.4–2.7**, against an overall 2.16 before.

---

## 10. The season loop changes (`season.ts`)

- `newGame`: Start of Season saves call `createSeasonCompetitions`. **Live saves join cups and Europe from the next season**: a Live save starts mid-season and its cups are already half played in real life.
- `playDay`: after the day's matches, `advanceCompetitions` then `startPlayoffs`.
- `seasonComplete`: every fixture played **and** every competition of the season won.
- `endSeason`: records cup winners (`record.cups`, play-offs excluded because the moves record them), then promotion and relegation, then finances.
- `startNextSeason`: new league fixtures for every division's **new** members. Past competitions are dropped except the season just finished (so the Cups page still shows it). Then tactics, and new competitions with Champions League qualifiers from the final tables.

---

## 11. The UI

**Cups page** (`/competitions`, `/competitions/:compId`; **Cups** in the top menu):

- A tab for every competition of the season, with a dot on those the user's club is in.
- A **winners card** with the badge once a competition is won.
- The **league-phase table** for the Champions League, with zones: green for 1st–4th (quarter-finals), amber for 5th–12th (knockout play-offs).
- Every **round** newest first, with dates. Each tie shows both clubs (the winner in bold), the score or **aggregate** ("3-1 agg") and any **penalties** ("pens 4-3"). Byes are listed as "BYE". The user's ties are highlighted.
- A **"Still to come"** list of rounds not yet drawn.

**Labels everywhere:** `fixtureLabel` names every fixture, so the dashboard's next match, the match page and the fixtures list say "FA Cup · Quarter-finals" or "Champions League · Knockout play-offs, leg 2" instead of "Round 103".

**News:** competitions post their own stories: the league phase result, "final set", the winner (with the shootout score), play-offs starting, and "X, Y, Z up; A, B, C down". The user's match reports name the competition and round for anything that isn't a league game, for example "Champions League final: Arsenal and Bayern München draw 1-1". League names get "the" only where English reports use it ("the Premier League", "the 2. Bundesliga", but "LaLiga", "Serie A", "Ligue 1").

**League tables** (`Table.tsx`) gained second-tier zones: green **Promotion** (1st–2nd) and purple **Promotion play-off** (3rd–6th in England, Spain and Italy, 3rd in Germany and France). The top tier's 16th in Germany and France is purple **Relegation play-off**. The legend below the table only lists the zones that division has.

---

## 12. Tuning constants

| Constant | Value | Meaning |
|---|---|---|
| `COMPETITION_TUNING.europeClubs` | 20 | Clubs in the Champions League |
| `leaguePhaseMatchdays` | 8 | League-phase games per club |
| `directToQuarters` | 4 | League-phase places straight into the quarter-finals |
| `playoffTo` | 12 | Last place that reaches the knockout play-offs |
| `penaltyConversion` | 0.76 | Chance a shootout kick is scored |
| `shootoutEdgePerRep` | 0.004 | Shootout edge per reputation point of difference |
| `SEASON_TUNING.attackingShare` | 0.25 | Share of each league's clubs (by reputation) that attack |
| `SEASON_TUNING.defensiveShare` | 0.1 | Share that sit deep |
| `PYRAMID[...]` | see section 7 | Promotion places and play-off format per country |
| `midweekRoundsFor` | 35 weekends | Rounds past 35 are played on Tuesdays |

---

## 13. Verification

**Tests.** `npx vitest run`: 112 passed (8 of them for competitions and the pyramid, 1 for league tactics). `npx tsc --noEmit`: clean. `python -m pytest pipeline/tests`: 65 passed.

**Two full seasons with the real engine** (`npx tsx scripts/sim-season.ts 2`, a Start of Season save, seed 2026):

| | 2026/27 | 2027/28 |
|---|---|---|
| Matches | 4,071 in 61 s | 4,071 in 70 s |
| Goals per match (all) | 2.55 | 2.57 |
| Home / draw / away | 42.5% / 24.8% / 32.7% | 45.5% / 22.7% / 31.8% |
| Top flights, goals per match | 2.39–2.67 | 2.42–2.76 |
| Second tiers, goals per match | 2.44–2.65 | 2.38–2.60 |
| Champions League | Liverpool 2-0 Chelsea | Tottenham 5-4 Arsenal |
| FA Cup | Chelsea (on penalties v Newcastle) | Chelsea 3-0 v Preston |
| Copa del Rey | Villarreal 3-0 Atlético | Málaga 2-1 Real Madrid |
| DFB-Pokal | Bayern 2-0 v Energie Cottbus | Hoffenheim (on penalties v Leipzig) |
| Coppa Italia | Roma (on penalties v Milan) | Juventus 1-0 v Venezia |
| Coupe de France | PSG 4-1 v Nice | Reims 2-0 Paris FC |
| Play-off winners | Swansea, Castellón, Mantova; Wolfsburg up, Saint-Étienne up | Southampton, Leganés, Lecce; Paderborn up, Nantes up |
| Last day played | 20 June 2027 | 21 May 2028 |

Every season moved three clubs each way in England, Spain and Italy and two plus the play-off in Germany and France. Promoted clubs played the next season in their new division with new fixtures, a new budget and new tactics. Real Sociedad B finished 4th in LaLiga2 both seasons and was correctly left out of the play-off. The first season ends in June because it keeps the real 2026/27 calendar; the second, generated, season ends in May.

**In the browser** (`scripts/ui-competitions.ts` against the production build): a new Arsenal save simulated to the end of the season with no page errors. The screenshots show:

- **The FA Cup page:** every round from the first round (with 20 byes) to the final, penalty scores under level ties, and Arsenal's ties highlighted.
- **The Champions League page:** the 20-club league-phase table with its zones, the knockout play-offs and quarter-finals with aggregates, and a final won on penalties.
- **The Championship table:** 46 games played, with green promotion rows and purple play-off rows.
- **The news:** cup and promotion stories.

---

## 14. How to explain this phase in an interview

- "Every knockout competition is the same loop: **settle finished ties, draw the next round, repeat**. A round is only drawn when the one before it has finished, so the fixture list never contains a match with unknown teams, and cups, Europe and promotion play-offs all share the code."
- "The Champions League league phase needs every club to have 4 home and 4 away games. Greedy flipping didn't work, so I treated the fixtures as a graph, walked an **Euler circuit**, and made the club we leave from the home side. That balances every club exactly."
- "Dates are per-country: Europe only avoids top-flight fixtures, and each cup only avoids its own country's leagues and the European nights. One shared pool ran out and two cups silently disappeared."
- "Goals in the second tiers were too low. I tested a level lift (no effect) and the keeper-versus-striker balance (not it), measured shot volume, and found the cause in **tactics**. Mentality came from absolute reputation, so nearly every lower-league club played defensive. Making it relative to the club's own league fixed scoring everywhere."
- "Promotion follows each country's real format, including Germany's and France's cross play-off between divisions, and reserve sides can't go up."

---

## 15. What's next

Phase 13 is cloud saves and accounts. Phase 14 is launch polish: mobile layout, performance and deployment. A bigger world makes performance matter more. A ten-league season takes about 65 seconds to simulate in Node, so the web worker's "simulate to end of season" is now noticeably longer than with five leagues.

---

## 16. Limitations

- **No extra time.** Level knockout ties go straight to penalties.
- **One European competition.** There is no Europa League or Conference League. Clubs that "qualify" for them still get the Phase 8 income estimate in their budget, but play no matches.
- **Cup and European money isn't tied to results.** Cup home games pay no gate money (`financeDay` only pays for league matches), and European income is the season-start estimate, not prize money per round.
- **Live saves join cups and Europe from the next season.**
- **Second tiers are closed at the bottom.** There is no third tier, so no club is relegated from them.
- **Simplified play-offs:** Serie B uses 3rd–6th instead of 3rd–8th, and Ligue 2's preliminary play-off is skipped.
- **Reserve sides are found by name** (" B", " II"). The only one in the data is Real Sociedad B. The table colours zones by position, so if a B team finished in a promotion place, the table would still colour that row.
- **Second-tier champions run away with it.** Relegated clubs keep parachutes and most of their squad, so they often win the second tier with 100+ points (the real record is 106). Two things would narrow it: a stronger relegation exodus, and promoted clubs spending their bigger budgets in the summer. Promoted clubs often finish bottom of the top flight with 9–20 points. That looks harsh, but it matches this season's real data: on the snapshot date the real bottom clubs were on course for 13–22 points (Crystal Palace 8 from 14 games, Málaga 5 from 15, Le Havre 5 from 13).
- **The first season keeps the real calendar.** Real 2026/27 second-tier fixtures run to late May, so the first season's European final and cup finals fall in mid-to-late June. Generated seasons finish their leagues by early May.
- **Issues found and fixed during this phase:**
  - *Unbalanced home and away games in the league phase*: fixed with the Euler-circuit orientation.
  - *A cup final dated before an earlier round*: the final now comes after the last round and the league season.
  - *A knockout round dated before the league phase ended*, which stopped the season finishing: rounds are now taken strictly in order, and `futureDates` moves any leg whose date has already passed.
  - *Two domestic cups missing* in the ten-league world: one shared pool of Wednesdays ran out, fixed with a calendar per country.
  - *Low scoring in the second tiers*: fixed with league-relative tactics (section 9).
  - *A reserve side in a promotion play-off*: reserve sides are now skipped.
  - *46-round seasons ending in July*: the midweek-round count now scales with league length.
  - *Parachutes losing their first year* and *budgets planned for the old division*: see section 8.

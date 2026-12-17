# Phase 18: A Bigger World Report

**Date:** 11 to 16 December 2026
**Result:** Done. The world grew from 10 leagues to 21 (364 clubs, about 10,300 players). The single 20-club Champions League from Phase 12 became three European competitions in UEFA's real 36-club format, plus the Super Cup, with real clubs from the rest of Europe filling the places the game's leagues don't. International football arrived: 216 national teams, the Nations League, Euros, Copa América, Africa Cup of Nations and World Cup, with call-ups that take players away from their clubs. Club money now starts from published accounts (210 clubs) and real home crowds (348 clubs). A ten-season check found two slow drifts (clubs piling up cash, champions on 100 points year after year) and fixed them. Smaller additions: a Calendar tab, match sharpness after long injuries, and an academy limit. The weekly data refresh was rebuilt so it can download all 21 leagues inside GitHub's time limits. A bug that left new browser saves with no European competitions at all was found and fixed on 16 December. The 48 tests in the five engine test files this phase touched pass.

**Changed since:**
- Clubs briefly started with their published cash and bank debt (14 December, `18dbe638`). An hour later (`d8585f19`) every club went back to 15% of revenue in cash and no debt. The real figures stay saved in `pipeline/data/club_balance.json` (section 6).
- The match engine's `spread` was cut from 0.72 to 0.69 here (section 7). On 16 December (`9fdbdc0c`, a later phase) it went back up to 0.72 so the better side wins more often.
- When the seven smaller leagues were added, most of the "guest" clubs (Celtic, Salzburg, Slavia, Olympiacos...) became league clubs. The guests went from 51 clubs and 1,572 players to 28 clubs and 881 players.

Phase 12 gave the game second tiers, cups and one small Champions League. Phase 13 added a weekly job that rebuilds the data. This phase makes the world wider: more countries, the real European format, national teams, and real money. Most of it is driven by public data (FotMob, ClubElo, eloratings.net, Wikipedia, club accounts), so a lot of the work is in the Python pipeline as well as the TypeScript engine.

---

## 1. What was built

| File | What it is |
|---|---|
| `src/engine/europe.ts` | The three European competitions: who qualifies (`europeEntrants`), the guest clubs (`addGuestClubs`, `fillGuestSquad`), the European weeks (`europeCalendar`), the league-phase draw (`drawOpponents`, `scheduleMatchdays`) |
| `src/engine/competitions.ts` | Creates and plays them (`createEurope`, `createSuperCup`, the fixed knockout bracket `bracketOrder`) |
| `pipeline/europe.py` | Reads the saved FotMob pages of the three competitions: the 36 clubs, the real draw, dates, results, and each guest club's ClubElo rating |
| `src/engine/formats.ts` | League formats: splits, Greece's halved points, Czechia's middle group, Norway's calendar-year season, `moveAroundEurope` |
| `src/engine/registration.ts` | New squad and foreigner rules (Norway, Denmark, Greece; `PITCH_LIMITS` for Switzerland, Greece, Czechia) |
| `src/engine/international.ts`, `pipeline/international.py` | National teams, their competitions and call-ups; the data from eloratings.net and Wikipedia (`public/data/international.json`) |
| `src/ui/screens/International.tsx` | Tables, knockout rounds, your internationals, world rankings, past winners |
| `pipeline/club_finances.py` | Merges the researched club accounts into `pipeline/data/club_finances.json`; `balance` writes cash, debt and owners to `club_balance.json` |
| `pipeline/data/league_finances.json` | Each league's published total revenue and staff costs |
| `scripts/fit-finances.ts` | Fits each league's TV, ticket and commercial settings to the published figures |
| `src/engine/finance.ts` | `calibrateToReal`, `crowd`, `DEBT`, facilities investment, `AUSTRIAN_POT` |
| `src/engine/transfers/ai.ts` | Selling clubs list their best young players each summer |
| `scripts/sim-decade.ts` | The ten-season check |
| `src/ui/screens/Calendar.tsx` | The Calendar tab; the worker's new `toDate` play mode |
| `src/engine/injuries.ts` | `sharpnessLoss`, `regainSharpness` |
| `src/engine/academy.ts` | `academyLimit`, `academyOverflow` |
| `.github/workflows/world-refresh.yml`, `.github/actions/raw-start`, `raw-pack` | The weekly refresh, split into six jobs |
| `pipeline/injury_history.py`, `pipeline/data/injuries_kaggle.json` | Injury history that the refresh can build without downloading the Kaggle table |

---

## 2. The timeline

| Date | Commit | What changed |
|---|---|---|
| 11 Dec | `0b7f0e08` | Calendar tab |
| 11 Dec | `847f08e1` | European competitions in the 36-club format, Super Cup, Eredivisie, Liga Portugal, Süper Lig, Pro League, 51 guest clubs, academy limit |
| 11 Dec | `8ddb1b46` | Match sharpness after long injuries |
| 12 Dec | `c4e27260` | International football |
| 12 Dec | `e91386ae` | Ten-season check, facilities investment, a less lopsided engine |
| 12 Dec | `b3ecb8cb` | `mwparserfromhell` added to the pipeline requirements |
| 12 Dec | `480e448e` | Weekly refresh covers every league, Europe and international football |
| 12 Dec | `a48a4d10` | Automatic "Update real-world events" commit from the feed |
| 14 Dec | `08c5209b` | Seven more top flights; club money from real accounts |
| 14 Dec | `18dbe638` | Real crowds, cash, bank debt, owners, selling clubs |
| 14 Dec | `d8585f19` | One cash rule for every club (15% of revenue, no debt) |
| 14 Dec | `628c03c7` | Club colours test fixed, so both scheduled workflows run again |
| 14 Dec | `87536da6` | Weekly refresh split into jobs |
| 16 Dec | `51d64c23` | European competitions back in new saves |

---

## 3. The European competitions

### The format

UEFA changed its competitions in 2024. Instead of groups of four there is one **league phase**: a single table of 36 clubs, where each club plays only some of the others. The game copies it:

- **Champions League and Europa League:** 8 games each. **Conference League:** 6.
- After the league phase, 1st to 8th go straight into the round of 16. 9th to 24th play two-legged **knockout play-offs** (9th v 24th, 10th v 23rd...). 25th to 36th are out.
- From then on the **bracket is fixed**. 1st meets the winner of 16th v 17th, and 1st and 2nd can only meet in the final. `bracketOrder(n)` builds this order. For 8 seeds it returns 1, 8, 4, 5, 2, 7, 3, 6.
- Ties are two legs up to the semi-finals. The final is one match. A level tie goes to penalties: there is still no extra time in club football (Phase 12's rule).
- Champions League nights are Tuesday and Wednesday (`splitNights` moves half of each matchday to the Tuesday). The other two play on Thursday.
- The **Super Cup** is last season's Champions League winners against the Europa League winners, one match in August. In 2026 it is PSG v Aston Villa.

The first season uses the real draw and UEFA's real dates, read by `pipeline/europe.py`. A Start of Season save plays it from the first matchday. A Live save picks up the real league phase with the real results so far.

### Who qualifies

`EUROPE_TUNING.allocation` lists each country's places. England, Spain, Italy and Germany get four Champions League places, one Europa League and one Conference League place. France has three, then one and one. The Netherlands and Portugal two, one, one; Belgium and Turkey one, one, one. The domestic cup winner takes a Europa League place, and if he is already in, it goes down the table.

The holders come first in `europeEntrants`: the Champions League and Europa League winners enter next season's Champions League, and the Conference League winners the Europa League.

The seven smaller countries (added on 14 December) mostly enter **qualifying rounds**, which the game does not play. It settles them by strength instead:

- Each qualifier gets a score: its **pull** (reputation blended with prestige, from `legacy.ts`) plus a random "season's form" (normal, spread 3) plus a head start for the round it enters: +4 for the play-off round, +2 for the third qualifying round, 0 for the second, −2 for the first.
- The qualifiers and the guest clubs are ranked together for the Champions League places left. Whoever misses out stays in the race for the Europa League, then the Conference League, as losers of real qualifying rounds drop down.
- At most two clubs from one country in a competition (`guestPerCountry`).

**Worked example.** A Greek champion enters at the play-off round (+4). A Scottish champion enters at the second qualifying round (+0). If both have pull 70 and the same form roll, the Greek club scores 74 and the Scottish club 70 for the Champions League. If the Scottish club misses the cut, it is ranked again for the Europa League without the head start (that bonus only counts in the competition it was entered for).

### Why guest clubs?

A real Champions League has Celtic, Dinamo Zagreb and Ferencváros in it, but the game cannot model every league in Europe. So the other places go to **guest clubs**: real clubs from the real draw, put in a league that is never played (`GUEST_LEAGUE`, id `eur`, `external: true`). They have their real squads, rated by the same pipeline as everyone else. They don't buy players and they play no league, but their players can be signed. Each summer a squad that has dropped below 22 players is filled back up with new players at the club's level (`refreshGuests`).

Shakhtar and Sabah's FotMob squad pages list nobody, so their squads are built from their players in this season's European stats.

### Why ClubElo for the guests' strength?

The guests' player ratings come partly from FotMob match ratings in their own leagues, and those leagues are weak. A 7.5 in the Croatian league is not a 7.5 in the Premier League. **ClubElo** (clubelo.com) is a public rating of every European club, built from results, where beating a strong side earns more points than beating a weak one. That makes it comparable across countries.

`place_guests` in `pipeline/build_world.py` does this:

1. For the game's own top-flight clubs, fit a straight line from ClubElo rating to squad level (the average overall of the best 14 players).
2. For each guest country, measure how far its clubs sit off that line on average.
3. Shift all that country's players by the same amount, so the country lands on the line. Four rounds, each moving a share of the gap.

One shift per country means a country's clubs keep their differences: Dinamo Zagreb stays better than the other Croatian guest. Match ratings from the guests' leagues also count for less (`LEAGUE_PERF_TRUST` 0.45 for `eur`), because their dominant clubs win most games easily and rate high.

The same idea set the four new top flights (Netherlands, Portugal, Turkey, Belgium): each got a league bonus (`LEAGUE_PERF_BONUS`: `ned1` −2.0, `por1` −4.0, `tur1` −2.0, `bel1` 0.0) fitted so its clubs sit on the ClubElo line and its best players' spread (1st, 5th... 200th best) matches FIFA 23's against Ligue 1's.

### The European weeks (`europeCalendar`)

European nights must not clash with league rounds or international windows. The function:

1. Lists **free Wednesdays** from the first Wednesday on or after 8 September to 14 May.
2. Spreads the rounds over them: 8 league-phase weeks before 1 February, then two weeks each for the play-offs (before 1 March), round of 16 (before 1 April), quarter-finals (before 24 April) and semi-finals (before 14 May). `between()` picks evenly spaced weeks from the free ones.
3. Puts the Champions League final on the Saturday at least a week after both the last league game and the second semi-final; the Europa League final 10 days before it, the Conference League's 3 days before.
4. Puts the Super Cup on the first Wednesday on or after 8 August.

The first season keeps UEFA's real knockout dates where those weeks are free (`withRealDates`). The smaller leagues then move their midweek games out of the European weeks (`moveAroundEurope`). If there are not enough free weeks, the function returns `null` and no European competition is created. That is what went wrong in section 11.

### The draw (`drawOpponents`)

From the second season the game makes its own draw. Rules: 36 clubs in pots by standing; each club meets the same number from every pot (Champions League and Europa League: 4 pots of 9, two opponents from each; Conference League: 6 pots of 6, one from each); never a club from its own country; at most two from any one country.

Drawing pairs one by one, like a TV draw, often gets stuck at the end. So the game splits the problem in two:

1. **The pattern is fixed.** Inside each pot the places form a ring (place 1 meets 2, 2 meets 3...). Between two pots, place *i* meets place *i + shift* (a random shift). This alone guarantees each place has the right number of opponents from each pot.
2. **The draw is who sits in which place.** Clubs are shuffled within their pot. Then a **local search** swaps two clubs in the same pot and keeps the swap if the number of rule breaks does not go up (a same-country meeting counts 2; each opponent beyond two from one country counts 1). Now and then (0.2% of the time) a worse swap is kept, so the search can escape a dead end. This is the core idea of **simulated annealing**. Up to 20,000 swaps per attempt, 10 attempts.

Then `scheduleMatchdays` gives each pair a matchday so every club plays once per matchday. It is a **backtracking search**: for each matchday it picks the club with the fewest possible opponents left first (the "most constrained first" rule), tries each, and undoes the choice if it leads to a dead end. Finally Phase 12's `balanceHomeAway` (the Euler-circuit trick) gives every club 4 home and 4 away games (3 and 3 in the Conference League).

### The academy limit (same commit)

When the summer intake takes your academy over its limit (`academyLimit`), an urgent inbox message says how many to promote or release, and the worker refuses to play on until you have (`academyOverflow`). Computer clubs still release their least promising prospects automatically.

---

## 4. Twenty-one leagues

### The first four (11 December)

The Eredivisie, Liga Portugal, Süper Lig and Pro League (18 clubs each) came with their cups, finances, academies, history and honours. There is no promotion or relegation in single top flights. `fetch.py all --other-top` downloads them. Their wages got their own levels (`WAGE_AT_72`: `ned1` €9,000, `por1` €8,000, `tur1` €14,000, `bel1` €7,000 a week for a 72-rated regular), and Turkish market values are marked down (`LEAGUE_VALUE_DEFLATOR` 1.3) because they run high for the quality.

### The seven smaller ones (14 December)

Scotland, Austria, Switzerland (12 clubs each), Greece (14), Norway, Czechia (16 each) and Denmark (12), via `fetch.py all --more-top`. These clubs were guests until this commit. They are rated the same way (one ClubElo shift per league, trust 0.45).

What makes them different is their **formats**, in `src/engine/formats.ts`:

- **Leagues that split.** After a regular phase the table is cut into groups, each plays its own round robin, and nobody finishes above a club in a higher group. Scotland and Switzerland: 33 rounds, then top six and bottom six once each (38 games). Austria and Denmark: 22 rounds, then two groups of six home and away (32). Greece: 26 rounds, then 1st–4th, 5th–8th and 9th–14th. Czechia: 30 rounds, then 1st–6th and 11th–16th once each, while 7th–10th keep their places.
- **Greece's 5th–8th start the split with half their points, rounded up.** Austria stopped halving points from 2026-27.
- **Norway plays the calendar year**, March to December, with its own transfer windows.
- **Squad rules**: Norway's 25-man list with 16 places for players developed in Norway; Denmark's 8 home-grown; Greece's 7 non-EU players over 23. **On-the-pitch limits** (`PITCH_LIMITS`): at most 5 foreigners at once in Switzerland, 5 non-EU in Greece, and 5 players from outside the EU (and EU candidates) in a whole Czech match.
- **Austria's Österreicher-Topf** (`AUSTRIAN_POT`): €3.4M of media money shared by the minutes Austrian players play. Salzburg, Sturm, Rapid and LASK opt out.
- **Boards** use researched change rates (Greece quick, Norway patient). The board model is still calibrated on the first fourteen leagues (`FITTED_ON`), so adding a league does not move the others.

`pipeline/check_world.py` now expects all 21 leagues with their sizes, and knows each split league's fixture shape.

---

## 5. International football (12 December)

### The nations

216 national teams, each starting at its **Elo** rating from eloratings.net. Elo is a rating where a win over a strong team gains more than a win over a weak one; the gain is scaled by a factor called **K**. Russia is suspended. A team's rating then moves with:

- **Its squad** (`drift`): the best XI the nation can pick from the game's players now, against the XI it had when the save started. 20 Elo points per point of average overall, measured against the average nation's change (as stars age, every squad thins a little), at most ±150. Nations with fewer than 14 players in the game keep their Elo.
- **Its results** (`form`): Elo-style, with K 60 at the World Cup, 50 at the Euros, Copa América and AFCON, 40 in the Nations League and qualifiers. Form is multiplied by 0.998 each day, so about half of it is gone after a year.

### Why not use the match engine?

A national match needs 22 players the game knows. A nation like Haiti or Fiji has almost none in the game's leagues. So the result is worked out from the two ratings (`playMatch`):

- rating gap `dr` = home rating + home advantage (100, also for hosts at their own tournament) − away rating;
- goal supremacy `s` = `dr` / 225, capped at ±3.5;
- total goals = 2.45 + 0.3 × |s|;
- expected goals: home (total + s) / 2, away (total − s) / 2, at least 0.15 each;
- each side's goals are drawn from a **Poisson distribution** with that mean (the standard model for counts of rare events, like goals).

**Worked example.** Home team 1,900, away team 1,800, not neutral. `dr` = 1,900 + 100 − 1,800 = 200. `s` = 0.89. Total = 2.45 + 0.27 = 2.72. Home expects (2.72 + 0.89) / 2 = 1.80 goals, away (2.72 − 0.89) / 2 = 0.91.

Knockouts get extra time (a third of the expected goals again) and penalties, unlike club football in the game. Goals are credited to the game's players by position and finishing, some to players outside the game.

### The competitions

- **2026/27 is real**, from Wikipedia: the Nations League's four leagues, Euro 2028 qualifying (with the Nations League quarter-finalists placed once those are played), and AFCON 2027 qualifying.
- **After that the game runs the cycle**: Nations League every even year with promotion and relegation; Euro qualifying and the 24-team Euros; the Copa América with six CONCACAF guests; AFCON qualifying and finals (every two years, an assumption); World Cup qualifying in every confederation with the intercontinental play-off; and the 48-team World Cup with its hosts. The full table is in [How the World Works](How%20the%20World%20Works.md), section 12.

### Players

- **Call-ups**: 23 for a window, 26 for a tournament: three keepers and the best of the rest, with enough of each position; injured players stay home.
- Players join on the Monday of the window, ten days before a tournament, and miss their clubs' games until the day after their last match. After a summer tournament they take three weeks' holiday.
- They tire, add match load and can get hurt (injuries on duty appear in the news). Caps, goals, debuts and honours show on the player page.
- **Cups and European nights are kept out of the windows**: `europeCalendar` and the cup calendar both read `windowDays`.

---

## 6. Real club money (14 December)

### Revenue from real accounts

Before this, every club's income came from a formula (TV + matchday + commercial) fitted to a handful of clubs. Now:

- **210 of the 364 clubs** start on their latest published accounts (mostly 2024/25), revenue without player sales. Sources include the clubs' reports, Deloitte, Swiss Ramble and UEFA's club finance report; each figure keeps its source URLs in `club_finances.json`.
- **Set aside:** accounts from a season the club spent in another division (69 clubs, the promoted and relegated ones), and undated estimates. Owner money booked as income (Lugano, Servette, FC Zürich) is taken out, because the game's owners put money in separately.
- **`calibrateToReal`** runs once when a save starts. With the full split published, commercial is set to the real figure, the matchday formula is scaled to the real matchday income (`matchdayFactor`), and domestic TV is topped up or trimmed (`tvExtra`). With only the total, matchday and commercial are scaled together to fill what TV and Europe leave.
- **Clubs without accounts** follow their league's formula, fitted by `scripts/fit-finances.ts`. It scales each stream by the **median** (the middle value) of real over formula among the published clubs. Where under three-quarters of a league's clubs publish, it also scales the formula so the league adds up to its published total. Greece's total is from an older season than its big clubs' accounts, so there the median is used instead.

### Wages from real staff costs

236 clubs have real staff costs. `fit_wages_to_accounts` scales each club's modelled player wages so its first-team bill matches 78% of its staff costs (`PLAYER_SHARE_OF_STAFF`, the rest being coaches, staff and academy). Clubs without accounts share what is left of their league's published total where more than a third don't publish (Turkey, Greece: the giants publish, the small clubs pay far less), otherwise they take the published clubs' median factor.

### Real crowds

Matchday income now starts from each club's real **average home league crowd** from FotMob (348 clubs; the other 16 are estimated from stadium and reputation). `crowd()` grows it 1.5% per reputation point gained since (`CROWD_PER_REP`), moves it with the fans' mood, and caps it at 99% of the stadium.

**Worked example.** A club averages 30,000 in a 32,000 stadium and gains 5 reputation points. Demand = 30,000 × e^(0.015 × 5) = 32,337. The cap is 0.99 × 32,000 = 31,680, so 31,680 come.

### Cash, debt and owners

- `18dbe638` started clubs on their **published cash** (171 clubs) and **bank debt** (121; Tottenham, Manchester United, Atlético and Everton the largest). Debt is repaid like a 25-year mortgage at 4% (`DEBT`), shown as "Loan repayments". For €100M that is €6.4M a year.
- **Why it was reverted** (`d8585f19`): published cash and debt exist for only some clubs, so a club with real debt was punished while a neighbour with unpublished debt started clean. Now every club starts on 15% of revenue in cash and no debt, and the financial rules keep spending fair. The engine can still carry debt if every club's figures are ever gathered.
- **Owners** for all 364 clubs, with how much they can and will put in (1 to 5): state-backed Manchester City, PSG and Newcastle at 5; troubled owners at 1. These were kept.
- **Selling clubs**: when a computer club's wages and running costs exceed its income without sales by more than 5%, it lists up to two of its most valuable players aged 26 or under each summer, enough to close the gap (Benfica, Salzburg, Brugge are the model).
- Clubs relegated in the two seasons before the save start part-way through their **parachute payments**.

---

## 7. The ten-season check (12 December)

`scripts/sim-decade.ts` plays ten seasons with the real match engine and prints, each season, the things that should stay steady: goals, home wins, champions' and last places' points, title winners, how many players are rated 80+ and 85+, fees, wages and club cash. A drift too small to see in one season shows up here. It was run on two seeds.

It found two problems:

**1. Computer clubs piled up cash.** Median top-flight cash reached €147M after ten seasons. Real clubs spend spare money. Now each summer a computer club keeps 30% of next season's revenue plus its transfer budget, and puts half of anything above that into its stadium, training ground and academy (`facilitiesReserve` 0.3, `facilitiesShare` 0.5). It shows as "Facilities investment" on the Finances screen, and the financial rules leave it out, as UEFA does. Median cash after ten seasons: about €50M. Your own club decides for itself.

*Example:* revenue €200M, transfer budget €30M, cash €120M. Kept back: €60M + €30M = €90M. Spare: €30M. Invested: €15M. Cash after: €105M.

**2. Champions ran up 100-point seasons.** Two changes:
- The engine passes a little less of the attribute gap between players into the dice (`spread` 0.72 to 0.69). *Later changed back to 0.72 (16 December).*
- A manager's ability counts half as much (`boostPerSd` 0.013 to 0.0065, cap 0.032 to 0.016, so at most 1.6%). **Why:** the best managers already sit at the best clubs, whose squads already carry part of their effect, so it was counted twice.

Result: top-five champions averaged about 91 points with no drift over the decade, 100-point seasons 6–7 in ten years instead of 10, last places about 18 points. Morale's weight became a tuning value (`moraleWeight` 0.06), unchanged in effect.

---

## 8. The Calendar tab (11 December)

A month at a time, Monday first. It shows every match of yours in every competition with results, shades the transfer windows, and marks deadline days (31 August and 31 January). Pick a later day and "Play to" it. The screen says how many of your matches on the way will be quick-simmed. This is the worker's new `toDate` mode: play day by day until the date, the end of the season, or something that needs you (a bid for one of your players stops it early). The Continue button still works as before.

---

## 9. Match sharpness after a long injury (11 December)

A player back from a long injury is not quite at his best. `sharpnessLoss(days)` gives the loss when he returns:

| Days out | Sharpness |
|---|---|
| under 28 | no loss |
| 28 to 59 | 98% |
| 60 to 89 | 97% |
| 90 or more | 96% |

It comes back 1 point per full match (substitutes' minutes count pro rata) and 0.1 a day when not injured. Pre-season clears it. It only lowers **match form**: the match multiplier in `settling.ts` loses (100 − sharpness) / 100. Ratings, attributes and value don't change. It shows on the player page and in team selection.

**Worked example** (from the test). A cruciate tear, 200 days out: back at 96%. 30 minutes as a substitute: 96.33%. Four full matches: back to 100%. Without playing, 40 days of training does the same. So "about four games or six weeks".

---

## 10. The weekly world refresh and the real-world feed

Phase 13 built a Monday job that rebuilds `world.json`, the snapshot new saves start from (the data behind a "Live: today's table" save). This phase had to make it work for a world twice the size.

**Two broken tests stopped both scheduled workflows.** The Phase 11 feed and the weekly refresh both run the pipeline tests first.
- `b3ecb8cb`: `pipeline/managers.py` uses `mwparserfromhell` to read Wikipedia tables, and `build_world.py` (which a test imports) imports it, but it was not in `requirements.txt`. Added.
- `628c03c7`: the club colours test could not import `club_colours` on GitHub. It now adds the pipeline folder to Python's path like the other tests. Both workflows had been failing since 12 December.

`a48a4d10` is an automatic commit by the feed (`pitchsidegm-feed`). It changed only the date fields of `public/data/events.json` (2026-12-10 to 2026-12-12): no new events matched.

**`480e448e`: every source in the job.** The refresh now also downloads the other top flights, the European competitions and guest clubs, today's ClubElo ratings and FIFA codes (`managers.py weekly`), the Zenodo injury table and the international results, and rebuilds `international.json` with the world. Before this, the build would have stopped on the missing ClubElo page. Two details:
- The Kaggle injury table cannot be downloaded on GitHub, so its rows for players in the game are kept in `pipeline/data/injuries_kaggle.json` (`injury_history.py pack-kaggle`). A build from it gives the same players as one from the full table.
- The smoke gate no longer fails on guest clubs, which have no budget plan by design.
It was rehearsed locally with only the files the job would have; the world came out identical to a full build and passed both gates.

**`87536da6`: jobs inside GitHub's limit.** The download is about 11,000 FotMob requests at one every two seconds, about 6 hours. GitHub stops a job after 6 hours. So the workflow now has six jobs that run one after another (`needs:`):

| Job | Downloads | Limit |
|---|---|---|
| `tests` | runs the pipeline tests | 20 min |
| `top` | five top flights and their second tiers (~2,550 player pages) | 300 min |
| `other-top` | Netherlands, Portugal, Türkiye, Belgium (~2,050) | 300 min |
| `more-top` | the seven smaller top flights (~2,800) | 300 min |
| `europe` | Europe, guest clubs, ClubElo, FIFA codes, injuries, international | 300 min |
| `build` | builds, runs both gates, publishes if changed | 120 min |

Each job starts empty, so files must be handed on. Two small **composite actions** (reusable groups of steps) do it. `raw-start` installs Python, restores past seasons' stat files from the **cache** (stored between runs, since they never change), drops the current season's so it downloads fresh, and touches a time-mark file. `raw-pack` finds every file newer than the mark, packs them into one compressed file, and uploads it as an **artifact** (a file passed between jobs, kept for a day). The `europe` job also unpacks the league pages from the three earlier jobs, because a guest club is any European club outside every league. The `build` job unpacks all four.

**Why one job at a time and not in parallel?** FotMob should still see one request every two seconds. Parallel jobs would multiply that.

---

## 11. The European competitions come back (16 December)

**The bug.** In saves started in the browser, the European competitions were never created. `europeCalendar` blocked a whole week if *any* top-flight game fell from Tuesday to Thursday, or an international window was a day away. A single rescheduled midweek game blocked a week just as a full round did. Together with the international windows, that left only 5 free Wednesdays before February. The league phase needs 8, so the function returned `null`.

**The fix.**
- A week is blocked only when some top flight plays a **full round** there: 5 or more games from Tuesday to Thursday (`EUROPE_ROUND_GAMES`), or an international window is a day away.
- An odd rescheduled top-flight game in a European week moves out of the way (`moveAroundEurope` now also moves tier-1 games, not just the smaller leagues').
- A new test builds the real world **with the international data loaded**, as the browser does, and checks that all three competitions exist and no club plays twice on one day.
- Two browser checks were fixed on the way: the cups test dismisses trophy celebrations, and the transfers test picks a player who is open to talks.

---

## 12. How it was tested

- `src/engine/europe.test.ts`: guest clubs added with full squads in an unplayed league; a real guest squad kept as it is; three league phases of 36 drawn by UEFA's rules; every competition played to a winner through the round-of-16 bracket; holders in next season's Champions League and the Super Cup; a strong small-country champion qualifies and a weak one drops out; the real world's European season (above).
- `src/engine/international.test.ts`: windows sit around the club calendar's free weekends and keep cups and Europe out; three keepers and a balanced squad; called-up players miss club games, win caps and come back; a host goes through; a tournament draws groups, takes the best thirds and crowns a winner.
- `src/engine/formats.test.ts`: one test for each of Scotland, Austria, Greece, Czechia, generated seasons with a winter break, and Norway's calendar year.
- `src/engine/finance.test.ts`: facilities investment (not for your club), mortgage repayment and the monthly "Loan repayments" line, crowds (real average, reputation, never over the stadium), parachutes already running, the real split, total-only scaling, a club's TV deal tied to its league.
- `src/engine/injuries.test.ts`: sharpness lost only after four weeks, at most 4%, back after about four full games.
- `pipeline/tests/test_pipeline.py`: the seven leagues complete; wages fit staff costs with the league median filling gaps; clubs without accounts share the rest of the league total; accounts from another division set aside.
- `scripts/sim-decade.ts` on two seeds (section 7); `scripts/smoke-world.ts` and `check_world.py` as the refresh gates.

On 17 December those five engine test files ran 48 tests, all passing.

---

## 13. Limitations

- **Qualifying rounds are not played.** The smaller countries' clubs qualify on a strength score with a random form roll.
- **National matches skip the match engine**: they are worked out from ratings, so you can't watch them.
- **Club ties still have no extra time** (a level tie goes straight to penalties); international knockouts do have it.
- **Real cash and debt are not used.** Every club starts on 15% of revenue, debt-free, so heavily indebted clubs start healthier than they are.
- **Some places are simplified**: Austria's and Denmark's Conference League play-offs and Czechia's 7th–10th knockout are not in the game; places go to finishing positions.
- **Guest clubs** don't buy and play no league, so their squads only change by losing players and summer top-ups.
- **AFCON every two years** after 2027 is an assumption; CAF's plans are unsettled.
- **Accounts age.** Most are 2024/25. Greece's league total is from an older season than its big clubs' accounts.
- **The split weekly refresh has not yet published a world.** As of 17 December no "Weekly world refresh" commit appears in the history; the full chain was rehearsed locally, not end to end on GitHub.

---

## 14. How to check this yourself

```
npx vitest run src/engine/europe.test.ts src/engine/international.test.ts src/engine/formats.test.ts src/engine/finance.test.ts src/engine/injuries.test.ts
python -m pytest pipeline/tests -q
python pipeline/check_world.py public/data/world.json
npx tsx scripts/sim-decade.ts 10 engine 2026 > decade.txt
npx tsx scripts/fit-finances.ts
```

- In a new Start of Season save, open Table or Cups and pick the Champions League from the Competition dropdown: 36 clubs, the real draw. The Calendar tab shows your European nights.
- Open the International screen in September for the Nations League, and a player's page for his caps.
- On the Finances screen: your owners, the matchday line built on your real crowd, and any bank debt (none at the start, see section 6).
- On GitHub, Actions → "Weekly world refresh" → "Run workflow" starts the six jobs by hand; each job's log says how many files it downloaded.

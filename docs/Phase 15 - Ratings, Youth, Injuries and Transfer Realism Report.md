# Phase 15: Ratings, Youth, Injuries and Transfer Realism Report

**Date:** 10–11 December 2026 (keeper and aerial rating fixes on 12 and 15 December)
**Result:** Done. The first wave of work after launch rebuilt the parts of the world that decide who is good, who is available and who moves. Player ratings now come from measured data and are checked against EA FC 27 and the 2026 Ballon d'Or. Every club has a youth academy rated from real records, with real youth players. Injuries come from each player's real record. Transfers follow rules fitted on real moves: clubs need a reason to sell, great clubs keep their stars, January works like real Januaries, and loans exist. Signings can settle well or badly, so tables can surprise. Every club's books are checked against its country's real financial rules. Each area was checked by simulating seasons and comparing with real football. The tests passed after every step (191 engine tests and 99 pipeline tests at the real-academies commit on 11 December).

**Changed since:** a signing's fit carries into his next summer's rating at 20 points per unit of fit, not 40 (11 December, the negotiations update); club spirit's spread is 1.5%, not 2%, because the manager now carries part of it; 72% of minor knocks are played through and a player back from a long injury is a little rusty on match days; loans follow FIFA's limit of six loanees over 21 and can carry options to buy (14 December). See [How the World Works](How%20the%20World%20Works.md).

Phase 14 launched a game that played well but had soft spots. Harry Kane had 83 pace. Grimaldo was the best defender in the world. Clubs sold whoever a buyer wanted. In a test run, Barcelona sold Joan García to Real Madrid. Academy graduates started at about 50–62, too weak to replace the players who aged out, so the world got older every season.

This phase fixed those with one method, used in every area:

1. **Measure real football first.** Before changing a rule, find the real figure: how many injuries a club has a season, how often a top-four club sells a star in January, how many players leave the ten leagues each year.
2. **Fit league-wide settings, never single players.** A setting such as "Premier League prices are 2.43 times the base" is fitted on thousands of players. No player's rating is typed in by hand.
3. **Simulate and compare.** Scripts play several seasons with the real squads and print the same measures as the real record, so the game can be checked against it.

The areas fit together like this:
- **Ratings** decide how good a player is, which drives his **value**, his wage and who wants him.
- **Youth supply** replaces players who retire or leave, so the world's age structure and **rating scale** stay steady over many seasons.
- **Injuries** decide who is available, which drives **rotation**, emergency signings and some careers.
- **Transfer rules** and **club pull** decide who moves where. The **signing fit** decides whether a move works, which makes **surprise seasons**, which feed **club cycles** and **money**, which the **financial rules** police.

Each area has its own detailed report. This one gives the big picture, the key numbers and the links.

---

## 1. What was built

| File | What it is |
|---|---|
| `pipeline/ratings.py`, `pipeline/build_world.py` | Attribute recipes, the level blend, the league and age settings, the two rating sets |
| `pipeline/data/top_speeds.csv` | 2,841 measured top speeds with their sources |
| `src/engine/value.ts` | The value formula with a price level per league |
| `src/engine/development.ts` | Aging by position, longevity, the season he had, moves abroad, retirement, the rating-scale correction |
| `pipeline/academy.py`, `pipeline/youth.py`, `pipeline/data/youth_news.json` | Academy ratings from real graduates; real youth players from records and the press |
| `src/engine/academy.ts`, `src/ui/screens/Academy.tsx` | Intake, promotion, release, poaching; the Academy screen |
| `src/engine/registration.ts` | Squad lists, homegrown and non-EU rules, FIFA rules on minors, Athletic's Basque policy |
| `pipeline/injury_history.py`, `pipeline/rotation.py`, `pipeline/data/injuries_news.json` | Each player's injury record; each club's real rotation habit |
| `src/engine/injuries.ts`, `src/ui/screens/Injuries.tsx` | The injury model and catalogue; the injury report page |
| `src/engine/transfers/policy.ts`, `rivals.ts`, `loans.ts` | When a club sells (`sellerBlock`, later `sellerTerms`); 54 rivalries; loans |
| `src/engine/transfers/ai.ts`, `market.ts`, `pricing.ts` | Squad reviews, what clubs buy, loans in the market, what players accept |
| `pipeline/legacy.py`, `src/engine/legacy.ts`, `pipeline/data/honours.json`, `finishes.json` | Club legacy, prestige and pull |
| `src/engine/settling.ts`, `src/engine/recruitment-record.ts` | Signing fit, window quality, club spirit, each club's recruitment trait |
| `src/engine/fairplay.ts`, `fairplay-books.ts`, `src/ui/screens/Finances.tsx` | The financial rules, the rules' books and the Financial rules panel |
| `scripts/sim-aging.ts`, `sim-injuries.ts`, `sim-prospects.ts`, `sim-transfers.ts`, `sim-scorers.ts` | Many-season checks against the real record |
| `scripts/ui-injuries.ts`, `ui-loans.ts`, `ui-settling.ts`, `ui-fairplay.ts`, `ui-academy.ts`, `ui-match-extras.ts` | Browser checks of the new screens |
| `src/ui/components/GoalList.tsx`, `CompetitionPicker.tsx` | Scorers under the score; a competition dropdown |

---

## 2. Terms used in this report

- **Percentile:** where a player sits in a group, from 0 to 1. A tackling percentile of 0.9 means he makes more tackles than 90% of players at his position.
- **Standard deviation (SD):** the typical distance from the average. If match ratings average 6.9 with an SD of 0.3, most players sit between 6.6 and 7.2.
- **Spearman rank correlation:** how well two lists agree on order, from −1 to 1. 1 means the same order exactly.
- **Regression:** fitting a line (or curve) through data, to see how one number moves with another.
- **Half-life:** the time for something to lose half its weight. With a 3-year half-life, a finish 3 years ago counts half, 6 years ago a quarter.
- **Log-likelihood:** a score for how well a model predicts what really happened. Higher is better.
- **Amortisation:** spreading a transfer fee over the contract. A €50M signing on five years costs €10M a year on the books.
- **Seed:** the number that fixes a simulation's random rolls, so a run can be repeated exactly.

---

## 3. Player ratings

Full detail: [Player Ratings Report](Player%20Ratings%20Report.md). Commits `3ecd8e9f`, `fed61aba`, `669d2731`, `9eb4d14a`, `2a923493`, `5ab95431`, then `3db2bc1f`, `b1cf6622`, `373f3e86`, `e2fe456f`, `3662273f`.

### 3.1 Attributes from measured data

Each of the 13 attributes has a recipe of per-90 statistics, turned into percentiles against the player's position.
- **Pace** is half measured top speed and half quickness (take-ons, sprints, age). Top speed is on one scale: 33 km/h = 70 pace, each km/h worth 8 points. About 2,800 top speeds come from league, UEFA and World Cup tracking. Kane went from 83 to 69 (32.2 km/h, measured twice).
- **Shooting ignores penalties.** FotMob counts a penalty as 0.76 xG (expected goals: the chance a shot is scored). Without removing them, a penalty taker looked like an elite finisher.
- **Defending and passing counts are adjusted for possession.** A defender at a 65%-possession side has fewer chances to tackle, so his counts are scaled up.
- **Strength, stamina and aerial ability no longer rise with a player's level.** They are anchored only 30%, 40% and 50% to it. Top speed rises just 0.015 km/h per rating point, so pace has no link to level.
- **Stamina counts European minutes** against the league's own season length (34 or 38 rounds, 46 in the Championship). PSG rotate in the league to save players for Europe; before, that read as low fitness (Vitinha's stamina percentile 0.74 → 0.86).

### 3.2 How good a player is: the level

The **level** is what the overall is fitted to. It blends two signals:
- **Market value, with league inflation taken out.** At the same match rating, age and position, Premier League values run about three times LaLiga's. Each league's values are divided by a **deflator** (a number that removes inflation): Premier League 2.03, LaLiga 0.95. The market's view of age is undone too (−10 at 16, +9.4 from 33), and keepers are read three years younger.
- **FotMob match ratings, corrected** for team strength, position and spread. Champions League (+5), World Cup (+3), Europa League (+1) and Conference League (−2) ratings count alongside league ones, and a European minute counts as two league minutes.

The rating becomes a level on a gentle curve: **level = 72 + 15 × tanh(rating − 6.75)**. tanh is an S-shaped function that flattens at both ends, so one hot run can't push a player far above every other signal.

**Worked example.** A 7.3 average: 72 + 15 × tanh(0.55) = 72 + 15 × 0.50 = **79.5**. A 6.75 average gives exactly 72. Each league then adds its own bonus.

Match ratings get up to 60% of the weight, less with few minutes and less for positions where ratings say little. Up to 23, match ratings count twice as much, because a young player's price is mostly a bet on his future.

### 3.3 Why fit to a benchmark?

A rating needs an outside check. EA FC 27's launch ratings (3,172 players) are used to fit only league-wide settings: ten league offsets, the age table, the curve slope, the top-end spread and the defender spread. No player is copied. The 2026 Ballon d'Or then chooses between settings that fit EA about equally well.
- Rank agreement with EA rose from 0.868 to 0.887 (Start of Season) and 0.876 (Live).
- Agreement with the Ballon d'Or top 30 rose from 0.48 to 0.63 (Start of Season) and 0.69 (Live).
- **Defenders** were low because FotMob bunches their ratings (the top tenth of centre-backs sit 0.27 above a typical one, strikers 0.38). Each position's spread is moved half way to a common spread, and defenders get no team correction, because FotMob already scores them lower at dominant sides.

### 3.4 Two rating sets, league prices and aging

- **Start of Season vs Live.** A Start of Season save uses ratings as they stood on 1 August 2026 (2025/26 form, values and ages then). A Live save uses what is known today. Saka is 86 at season start and 88 Live.
- **Prices by league.** Ratings are league-neutral; prices are not. `value.ts` has a price level per league, fitted on 5,059 valued players (94% of log value explained): Premier League ×2.43, LaLiga ×1.12, 2. Bundesliga ×0.48. A Premier League 80 costs about twice a LaLiga 80, and a move between leagues re-prices the player.
- **Aging** follows published research. The age curve shifts by position (keepers 3 years later, wingers 1 year earlier). Dribbling and pace fade first; passing, vision and positioning barely move. Every player has a hidden **longevity** trait, read from his record for real players: a regular at 41 is a slow ager (Modrić +5.8 years).

### 3.5 The season he had (3db2bc1f)

Before, a summer's change used a flat form bonus: +0.5 for an average of 7.0 or more, −0.5 under 6.3. So a 30-year-old with a superb season still declined.
- Now `seasonPerformance()` fits, within each position pool, average match rating against overall. A player's distance from that line, divided by the pool's SD, is his **form**.
- Each SD adds 1.3 points (from −1.5 to +2.5), in full from 25 games, in part from 10, and half for players 23 and under, whose minutes already count.
- It is added after the brakes that slow growth near a player's ceiling, so it counts at any age and any level. From 29, a rise is capped at +2.

**Why against his rating and position?** Match ratings run higher for some positions, and better players get higher ratings. A 7.2 is a great season for a 75-rated centre-back and an ordinary one for an 88-rated winger.

**Worked example.** A 30-year-old is due to lose 1.3. He plays 30 games, 1.5 SD above the norm: 1.5 × 1.3 = +1.95, so he ends about +0.65 before luck, instead of −1.3. In a simulated season, 29- to 32-year-olds with a standout season went from losing 0.7 on average to gaining about 1.

The same commit stopped the scout suggesting players who are a Poor or Bad fit for your system.

### 3.6 Later fixes (12 and 15 December)

- **Keepers rated on how they play** (`b1cf6622`). A keeper's match ratings now count as much as a striker's (trust 0.3 → 1.0). At 0.3 his price carried 85% of his level, and the two best performers, Raya and Joan García, sat 7th and 13th behind veterans. A young keeper's youth markdown is capped at 1 point. 640 keepers changed, no outfield player.
- **Only young starters escape the markdown** (`373f3e86`). The cap applies only with about a season and a half of minutes (4,000, European minutes double). Lifting young backups too had lowered rank agreement with EA over 246 keepers from 0.736 to 0.714; it is now 0.741.
- **Skills capped at 99 before the fit** (`e2fe456f`). The overall is fitted by shifting skills together. García's goalkeeping started at 108, so a shift down changed nothing and left him 5 points over his level (91 on 86). Now 16 players change at season start. Top keepers: García 87, Courtois 86, Raya 84 Live; Courtois 87, García 86, Raya 85 at season start; Oblak 83.
- **Aerial follows headers won** (`3662273f`). Aerial is now 50% aerials-won percentile, 35% height, 15% clearances (was 55% height, 30% aerials). João Neves 61 → 66; Rüdiger 80 → 75, Haaland 86 → 83. League seasons were unchanged (2.03 goals a game against 2.02).

---

## 4. Youth and academies

Full detail: [Youth and Academies Report](Youth%20and%20Academies%20Report.md) and [Real Academies Report](Real%20Academies%20Report.md). Commits `080c08ad`, `2fcbdaa3`, `b47d3dca`.

### 4.1 The problem

Over a few seasons the world aged. Too few players aged 21–27 remained, too many aged 28–33. Part of an earlier alarm (under-23 minutes falling to 5%) was a bug in the check itself: `sim-aging.ts` played the first 11 players on each squad list, so newcomers never played. With the best XI picked, the real fall was to about 16%, still too low against a real 28.8%.

### 4.2 Academies rated from real records

`pipeline/academy.py` credits every top-flight player to his academy: the last youth club he joined by 18, or his first senior club if he joined it by 19. Each graduate adds his overall above 65. The rating is 25 + 15 × ln(1 + (total + 10) / 8): 37 for no graduates, 83 for the best.
- Real Madrid 83; Manchester City, Chelsea and Barcelona 82.
- Ligue 1 has the strongest academies on average (62), Serie B the weakest (41).

### 4.3 Real academy players and squad rules (b47d3dca)

- A save starts with real youth: 1,544 found in player records and press reports (535 prospects named in the press), 924 placed. Generated prospects fill the rest.
- Academies keep 16 to 20 prospects aged 15 to 19 (to 20 in LaLiga, where real clubs promote later). Potential is 36 + 0.48 × the academy rating (spread 8), with a 2% chance of a gem (+16), never above 96. This replaced the first version (2 to 5 prospects a year, potential 46 + 0.36 × rating).
- Strong academies poach the best 16- and 17-year-olds, paying FIFA training compensation, within FIFA's rules on minors.
- **Registration rules** from each league's own texts: the Premier League's 25 with at most 17 non-homegrown, Serie A's club-trained and Italy-trained places, LaLiga's non-EU limits, Ligue 1's non-EU limits, UEFA's List A and B. A player left off a list can't play in that competition.
- **Athletic Club** fields only Basque-born or Basque-trained players (125 in the game qualify).

### 4.4 Players leaving, and veterans

- Real football loses about 520 players a year from the ten leagues; the game lost about 135. Now computer-club players may **move abroad** each summer: 1% at 17, 8% at 29, 10% at 31. A player above his league's median goes less often.
- Retirement chances were lowered (4% at 32 up to 75% at 38). Clubs renew veterans among their best 18 and sign free agents up to 36.

### 4.5 Rating creep and the scale correction (2fcbdaa3)

After the academies, the average overall rose about 0.5 a year, and players rated 85+ went from 110 to 138 in three seasons. **Why that is bad:** the real spread barely changes (about 110–120 players at 85+ every year), values and wages follow overall, and fixed thresholds lose their meaning.
- **The cause** was the low end: weak players released and never replaced. Real top-flight 17- and 18-year-olds average about 57; in the game, prospects only got in near squad level.
- **The fixes:** computer clubs fill squads to 26 from their academies; signings from abroad are capped at one per club per season unless a position is short; and each summer the game compares the 10th, 25th, 50th … 4,000th best players with where they stood when the save began, and moves everyone back by the drift at his level (at most 2 points a year, the same on every attribute). Who is better than whom never changes.
- **Result over 8 seasons:** the yearly change in the average is −0.15 to +0.22 with no trend; 85+ players stay at 118–141; under-23s get 26–30% of top-flight minutes.

---

## 5. Injuries

Full detail: [Injury Report](Injury%20Report.md). Commits `78c4cd37` (the page) and `42395d98` (the model).

### 5.1 Each player's record

An open research dataset of 168,290 absences, plus a second table and news searches for 107 missing key players, gives 4,927 of 5,456 real players (90%) a record. From it each player gets a **fragility**: how often he is injured compared with similar players (1 = typical, range 0.4 to 4). Recent seasons count more (halving every 3 years), and players are compared within their division and value band, because famous players' records are fuller. Examples: Bruno Fernandes 0.62, Saka 1.54, Nico Williams 2.94.

**Recent injuries** add risk (+30% per 100 days over the last two years, up to +90%) and fade as he stays fit.

### 5.2 The model

Injuries happen in matches (contact from tackles and fouls; non-contact every minute, more as a player tires), in training, and as illness. Each injury is one of 80 diagnoses in 16 kinds, with shares and lengths from about 100,000 recorded injuries since 2018.

The non-contact risk multiplies: fragility × recent injuries × tiredness × age. Tiredness is the larger of fixture congestion (2 days after the last match +40%, 3 days +35%) and workload, because they are the same tiredness seen two ways. After a muscle injury the risk is up to doubled for 60 days. Contact risk is the square root of fragility.

**Worked example.** A player with Saka's fragility (1.54) and, say, 100 recent injury days plays 3 days after his last match at 25. His non-contact risk is 1.54 × 1.3 × 1.35 = **2.7 times** typical. His contact risk is √1.54 = 1.24 times.

**Calibration:** 45.6 injuries per top-flight club-season (UEFA: 44.6), 7.8–8.4 hamstrings (about 8), 11.7% of the squad out on an average day (about 11%).

### 5.3 Rotation, crises and careers

- **Rotation** comes from three seasons of real league minutes: of the games each of his best eleven was fit for, how many he played. A rested player counts 1% to 8% less at selection. PSG, Atlético and Bayern rotate most among big clubs.
- **Emergency signings:** a computer club with fewer than 16 fit players, no fit keeper or a starter out 150+ days may sign a free agent outside the windows.
- **Careers:** after a 120+ day injury most players return as before; some lose a little pace; 3% at 26 (up to 12%) are "never the same". Time out costs a young player growth. Each summer 7% slump and 5% fly for the coming season.
- **The injury report page** (`Injuries.tsx`) shows each injury, its severity (Minor up to 14 days, Moderate to 42, Serious beyond), when and where it happened, the return date, recovery so far and the matches he misses.

---

## 6. Transfers: reasons to sell, and loans

Full detail: [Transfer Realism and Loans Report](Transfer%20Realism%20and%20Loans%20Report.md). Commit `66fc7aae`.

**The problem.** In a two-season audit, 87% of players sold were neither listed nor unhappy. Manchester City bought four backup keepers.

**When a club will sell** (`sellerBlock` in `policy.ts`) is a list of rules checked in order; the first that applies decides:
- a loanee can't be sold; a recent signing stays a year (six months if ordinary);
- an **ordinary** player (under 80 and under €20M) can move anywhere;
- a **notable** player is almost never sold to a rival (tier 1, such as Real Madrid–Barcelona: 3% a season);
- one of a club's **three best** goes only to a clearly bigger club (4 points bigger, 7 if the seller is in a European place).

**Why each status has a reason.** Squads are reviewed once a window. Transfer listed, loan listed, wants out and unsettled are separate statuses, each with a reason on the player page ("Surplus at the back", "Needs first-team football").

**Loans** work in both directions. The borrower pays 50%, 75% or 100% of the wage; for a loan-listed player the parent accepts 50%, otherwise at least 75%. The player refuses if he wouldn't play. Loans end on 30 June. The first three windows had 16, 30 and 56 loans.

---

## 7. Club prestige and transfer pull

Full detail: [Transfer Pull Report](Transfer%20Pull%20Report.md). Commit `0bbb3f1f`.

**Why?** Manchester United in a bad spell still sign players a club having a better season cannot. History matters in the market.
- **Legacy** = ln(1 + honours) + 0.2 × standing. Honours (a league title 1, a European Cup 3) fade with a 60-year half-life; standing (each season's finish) fades with a 3-year half-life. Both were fitted on real summer moves 2013–2025 by log-likelihood.
- **Prestige** ranks legacy onto the reputation scale. **Pull = 60% reputation + 40% prestige**, and every "is the buyer bigger?" question uses pull.
- **An offer a club respects:** a buyer up to 3 points short (best three) or 4 (starters) can still buy at 6% more per point short, in half of seasons.
- **Great clubs keep prime stars:** at pull 82 or more, a best-three player aged 29 or under goes only to a club 7 or more bigger, if ambitious. Haaland can only go to Real Madrid.
- **Result:** regulars sold to bigger squads went from 46% to 62% (real 75%).

---

## 8. January and surprise seasons

Full detail: [January Transfers and Surprise Seasons Report](January%20Transfers%20and%20Surprise%20Seasons%20Report.md). Commit `25c71712`.

**January.** Real Januaries 2003–2026 show top-four clubs almost never sell a star mid-season (3 times in 14 seasons, each to the elite), while relegation-zone clubs sell the most. The flat "no first-team sales in January" rule was replaced by settings fitted to that: top-four clubs sell a regular only to an equal or bigger club in 30% of cases, and a star only to the elite in 10% of seasons; others are willing in 30% of cases, 70% in the relegation zone. The game makes about 64 paid January sales a season (real recent Januaries: 74).

**Surprise seasons.** Real tables stray from squad value: a club finished 8+ places above its value rank in 4.6% of seasons. A squad's ratings can't produce that alone, so every signing gets a hidden **fit**:
- In matches his attributes are multiplied by (1 + fit). The spread is 7%, capped at ±12%.
- **Half of it is shared by the club's whole window**, so a window as a whole can be sharp or poor. That is how a promoted side reaches Europe or a big club sinks.
- A smaller club-wide **spirit** swing covers the manager, the dressing room and luck.
- After five league games the player page says how he is settling ("Has hit the ground running" … "Struggling to adapt").

**Result over 6 seasons:** clubs with a good window (top 20%) finished 8+ above their value rank 8.1% of the time and never 8+ below; poor windows finished 8+ below 7.3% of the time.

---

## 9. Club cycles and financial rules

Full detail: [Club Cycles and Financial Rules Report](Club%20Cycles%20and%20Financial%20Rules%20Report.md). Commit `492f82ca`.

**Club cycles.** Real booms usually fizzle: of 49 clubs reaching the top six for the first time in five years, 45% were back in the bottom six or relegated within three seasons.
- A hidden, slowly drifting **recruitment trait** for each computer club starts from its real record against squad value (2021/22–2025/26); 70% carries over each year.
- **Good signings become better players:** a settled signing is rated up the next summer (fit × 40 at first, × 20 since 11 December), so a sharp window leaves a better squad behind.
- **Owners who gamble** borrow 15–45% of revenue to spend (4% a summer, much likelier at 15 clubs with a real record of it), and wages stay high when results drop.
- **Result:** position correlation three seasons later fell from 0.68 to 0.63 (real 0.56).

**Financial rules.** Each summer a club's closed season goes on "the rules' books": football revenue plus profit on sales, minus wages, amortisation and most running costs. Each country's real rule keeps its shape but is measured in euros or as a share of the club's own revenue, because the game's Italian and French revenues run below the real ones.
- Premier League squad cost ratio, Championship PSR, administration, UEFA's two rules, LaLiga's squad cost limit, Italy's saldo zero, the DFL licence and France's DNCG are all in.
- **Worked example (Championship PSR).** The limit is €15M of loss per Championship season, €45M over three. A club that lost €75M is €30M over: 3 + ⌊30 / 7.5⌋ = **7 points**.
- **Why measure it this way?** Applied directly, the real percentage limits would catch almost every Italian and French club on day one.
- Fines and restrictions come often and points rarely, as in real football. The Finances screen gained a Financial rules panel.

---

## 10. Smaller additions

- **Scorers under the score** in the live match and the match report, with the minute and the assist (`GoalList.tsx`).
- **Find players by name**, ignoring accents (`query.ts`).
- **Delete the open save** on the Save tab. The worker closes it first so the autosave can't write it back.
- **A competition dropdown** on the Competitions and Table screens (`CompetitionPicker.tsx`).
- **Academy player pages**, a Registration panel on the Squad screen, and two Continue options: "To next transfer window" and "To transfer deadline day".

---

## 11. How it was tested

- **Unit tests** at each step: game tests 127 → 134 → 145 → 148 → 157 → 160 → 191, pipeline tests 83 → 85 → 99. New suites include `fairplay.test.ts` (11 tests), `settling.test.ts`, `academy.test.ts`, `registration.test.ts`, `injuries.test.ts`, `legacy.test.ts`, and pipeline tests for injury records, youth, legacy and each ratings fix (for example, an overall landing on its level when a skill starts far above 99).
- **Simulations against the real record:**

| Script | What it checks |
|---|---|
| `sim-aging.ts` | Age structure, flows in and out, minutes by age, where the average rating goes each year |
| `sim-injuries.ts` | Injury counts, kinds, lengths, recurrences, squad share out |
| `sim-prospects.ts` | Prospects who make it, injured careers, slumps |
| `sim-transfers.ts` | Sales by direction and seller's finish, fees, January breakouts |
| `real-calibration.ts` | Goals per match, home/draw/away, champion and last-place points |

Audits for January, surprises and the old market (`jan-audit.ts`, `surprise-audit.ts`, `transfer-audit.ts`) were kept outside the repo.
- **Browser checks** of the injury page, loans, settling notes, the Financial rules panel, the Academy screen, scorers, name search and delete save.

---

## 12. Limitations

- **Pace in most second tiers is estimated.** No tracking is published there. Strength and crossing have no direct data anywhere.
- **Keepers sit below EA on purpose**, and single players can still be a few points off when one signal is unusual.
- **Veterans still fade a little early** (over-33s got 5.2% of minutes against 8% real at the youth update).
- **Relegated big clubs sell too much**: stars to smaller squads 23% against a real 8%.
- **Relegation-zone clubs sell their very best player less often** in January than real ones (6.7 per 100 against 18.2).
- **Small squads reach the top 7 a little too often** (9.5% against 5.8%), and a surprise club staying near the top is rarer than real (11% against 22%).
- **Points deductions are rarer than real**, mainly in the Championship.
- **The public injury records miss most short knocks**, so short injuries follow UEFA's lengths rather than each player's record.

---

## 13. How to check this yourself

```powershell
npm test                                                     # all game tests
python -m pytest pipeline/tests                              # pipeline tests
$env:WORLD='public/data/world.json'; npx tsx scripts/sim-aging.ts 8      # age structure and rating scale
npx tsx scripts/sim-injuries.ts 1 7                          # one season of injuries, seed 7
$env:WORLD='public/data/world.json'; npx tsx scripts/sim-transfers.ts 3  # sales against the real record
python pipeline/build_world.py --with-second-tier            # rebuild ratings after changing a setting
```

In the game: start a save, open **Squad → Academy**, open a player who joined in the summer after five league games to see his settling note, open **Squad → Injuries** (or "Injury report" on the dashboard), and look for the Financial rules panel on **Finances**.

# Player Ratings Report

**Changed since:** keepers' match ratings now count fully (trust 1.0, was 0.3), so Joan García (87), Courtois (86) and Raya (84) lead the Live ratings and Oblak is 83; a young starting keeper with 4,000+ weighted minutes is marked down at most 1 point; skills are capped at 99 before the fit; aerial is 50% aerials won, 35% height and 15% clearances. See [Phase 15](Phase%2015%20-%20Ratings%2C%20Youth%2C%20Injuries%20and%20Transfer%20Realism%20Report.md).

**Your questions:**
- Some ratings looked wrong, for example Harry Kane with 83 pace. You asked for every attribute to be checked, not just pace.
- Then: why was Grimaldo the best defender in the world? Why is Lamine Yamal only 89, and why are keepers rated so high?
- Should Premier League players be dearer without being rated higher?
- Should a rating at the start of a season differ from one today?
- How do players age, and how should the few who defy it (Modrić, Ronaldo, Zlatan) be handled?

**Short answer:** all 13 attributes and the overall were rebuilt from measured data and checked against an outside benchmark.

1. **Pace is measured wherever it is published.** About 2,800 top-speed figures from league, Champions League, Europa League, Nations League, Euro and World Cup tracking. Pace is half top speed and half quickness.
2. **Strength, stamina and aerial ability no longer rise with a player's level.**
3. **Shooting ignores penalties.** Long shots no longer reward box strikers.
4. **Defending and passing numbers are adjusted for possession.**
5. **Match ratings are corrected for team strength and position, and include big games.** A defender at a dominant side no longer looks great just because his team is. Champions League, Europa League, Conference League and World Cup ratings count alongside league ratings.
6. **League price inflation is taken out of the ratings but kept in the prices.** An 80 means the same in every league, but a Premier League 80 costs about twice a LaLiga 80.
7. **League and age settings were fitted to the EA FC 27 launch ratings.** Only league-wide settings are fitted; no player is copied. Keepers are deliberately not fitted to EA, and the very top is checked against the 2026 Ballon d'Or.
8. **Two rating sets.** A Start of Season save uses ratings as they stood on 1 August 2026. A Live save uses what is known today.
9. **Aging follows published research.** Each position declines on its own timetable, abilities fade in the order studies find, and every player has a longevity trait read from his own record.

---

## 1. Where each attribute comes from

| Attribute | Data (per 90 minutes unless stated) | Coverage |
|---|---|---|
| Pace | Half top speed (km/h), half quickness (take-ons, sprints, age) | See section 2 |
| Finishing | Non-penalty goals, non-penalty xG, goals above xG, shot quality on target (xGOT vs xG) | All ten leagues |
| Long shots | Shots from poor positions (low xG per shot), how well they are struck, shot volume | All ten leagues |
| Passing | Completed passes (possession-adjusted), pass accuracy, long balls | All ten leagues |
| Vision | Chances created, xA, big chances created, line-breaking passes (possession-adjusted) | All ten leagues |
| Crossing | xA, chances created, long balls | All ten leagues (no crossing data exists) |
| Dribbling | Take-ons won, chances created | All ten leagues |
| Tackling | Tackles, ball wins in the final third, recoveries (possession-adjusted) | All ten leagues |
| Positioning | Interceptions, blocks, clearances, defensive actions (possession-adjusted) | All ten leagues |
| Aerial | Height, aerial duels won, clearances | All ten leagues |
| Strength | Height, aerial duels won, age (peaks around 28) | Proxy only: no strength data exists |
| Stamina | Distance covered, share of minutes played (league and Europe), recoveries, age | Distance is Premier League only |
| Goalkeeping | Save %, goals prevented, match rating | All ten leagues |

**Possession.** Each team's share of the ball is estimated from its players' pass volume against its league average.
- A defender at a 65%-possession side has his defensive counts scaled up.
- A passer at that side has his pass counts scaled down.

**Penalties.**
- FotMob counts a penalty as 0.76 xG, and about 78% are scored.
- Penalty goals, penalty xG and penalty shots are taken out before finishing and long shots are rated.
- Without this, a penalty taker looks like a close-range-only shooter, with finishing boosted by volume alone. Kane had 10 penalty goals last season.

## 2. Pace

**Pace = half top speed + half quickness.**
- **Top speed** is on one scale for every position: 33 km/h (a typical outfield player) = 70 pace, and each km/h is worth 8 points.
- **Quickness** is take-ons (50%), sprints (25%) and age (25%). It is ranked against players of the same position type, so centre-backs are not called slow for never dribbling.
- The blend is centred on the position's real average top speed.
- Keepers keep top speed only.

**Measured top speeds used** (outfield players with a figure, live ratings):

| League | Premier League tracking | Published lists | Share of outfield players |
|---|---|---|---|
| Premier League | 452 | 4 | 95% |
| Bundesliga | 10 | 341 | 88% |
| 2. Bundesliga | 1 | 296 | 61% |
| Serie A | 20 | 227 | 46% |
| LaLiga | 16 | 186 | 44% |
| Ligue 1 | 10 | 165 | 44% |
| Championship | 54 | 4 | 10% |
| Ligue 2 | 0 | 8 | 2% |
| LaLiga 2 | 0 | 4 | 1% |
| Serie B | 0 | 1 | 0% |

Premier League tracking also covers players who have since moved to other leagues.

**Sources.** Every figure and its link is in `pipeline/data/top_speeds.csv` (2,841 rows).
- **League tracking (trusted most).**
  - Bundesliga and 2. Bundesliga, whole leagues, from DFL tracking via sportschau.de.
  - Ligue 1 and Ligue 2 lists from ligue1.com.
  - LaLiga lists from Marca and Kognia/BeSoccerPro.
- **UEFA tracking.**
  - Champions League, Europa League and Nations League, 2024/25 to 2026/27.
  - World Cup 2026 European qualifiers and Euro 2024.
- **FIFA tracking.** World Cup 2026 match reports.

**How the figures are combined.**
- **A full league season is used as is.** The Bundesliga full season sits on the Premier League scale: median 33.4 km/h and 90th percentile 35.1 in both.
- **A part season is raised 0.7 km/h.** The same player reads 0.7 lower over 13 matchdays, across 178 players listed in both seasons.
- **Cup and international figures are raised 0.8 km/h.** They come from a handful of games, and for players measured both ways they read 0.5–1 km/h below a league season. Spells under 180 minutes, or under 15 km covered at the World Cup, are left out.
- **The highest figure counts within the most trusted kind of source.** Each figure is the fastest sprint over some run of games.
- **Left out:**
  - Sky Sport Italia's Serie A list, which reads 4–5 km/h below every other source.
  - Conference League figures.
  - Readings that look like tracking glitches (39.6 km/h).
  - Uncertain identities.

**Everyone else gets an estimate** from position, age, height and dribbling.
- It was fitted on 398 Premier League players.
- It explains about a fifth of the spread.
- The height-and-dribbling part is widened 2× so estimates don't all bunch at average.
- Pedri's pace (74) is an estimate. An earlier version of this report wrongly listed it as measured.

| Player | Pace | Why |
|---|---|---|
| Kylian Mbappé | 96 | 36.4 km/h, plus elite take-ons |
| Alphonso Davies | 94 | 36.7 km/h, fastest in the Bundesliga |
| Vinícius Júnior | 91 | 36.2 km/h |
| Erling Haaland | 82 | 35.9 km/h top speed, but few take-ons |
| Harry Kane | 69 | 32.2 km/h, measured twice |
| Virgil van Dijk | 67 | Measured |
| Luka Modrić | 57 | Estimate, age 41 |

## 3. Strength, stamina and aerial ability

**Before:** these sat on the player's level like every skill, so every 90-rated player was strong and tireless.

**Now:**
- Top speed barely rises with level: +0.015 km/h per rating point across 408 Premier League players.
- So pace has no link to level.
- Strength, stamina and aerial ability are anchored only 30%, 40% and 50% to level. The rest is a typical top-flight player.

**The strength leaders are tall, aerially dominant centre-backs.** **The stamina leaders are high-running midfielders.**

**Rotation is not read as low stamina.**
- The share of minutes played counts Champions League, Europa League and Conference League minutes too. It is measured against the league's own season: 34 rounds in Ligue 1 and the Bundesliga, 38 in the other top flights, 46 in the Championship. Before, it was league minutes out of a fixed 3,000.
- PSG rotate in the league to save players for Europe. Their 11 most-used players averaged 1,900 league minutes in 2025/26, against 2,600 at Arsenal and 2,650 at Manchester City, and among the most European minutes.
- So PSG's regulars read as unfit before. Stamina percentiles now: Dembélé 0.44 → 0.59, Marquinhos 0.42 → 0.62, Nuno Mendes 0.58 → 0.80, Vitinha 0.74 → 0.86.
- Rotation did not cost them level. Their European ratings already count double, and with 40% more league minutes their levels would have come out 0.1–0.7 lower, because their league ratings sit below their Champions League form.

## 4. Skills and the overall

- **Skills sit around the player's level and are shaped by his stats.** They are then shifted together so the position-weighted overall matches the level.
- **The shift only moves skills.** Physical attributes are measured or estimated on their own scale.
- **The shift is capped at +6 / −14.** A slow elite striker therefore ends a point or two below his level, instead of every skill being pushed to 99.
- **Striker weights:** finishing 0.45, dribbling 0.11, pace 0.09, aerial 0.08, vision 0.07, passing 0.07, strength 0.07, long shots 0.06.
- **Striker dribbling starts 6 below the level.** Elite strikers dribble well below their overall (Kane 83 at 89 and Haaland 80 at 91 in FC 26).

## 5. How good a player is: the level

A player's level blends two signals: his market value and his FotMob match ratings.

**Market value, with league inflation taken out.**
- At the same FotMob rating, age and position, Premier League values run about ×3 those in LaLiga. That gap is mostly money, not quality.
- Each league's values are divided by a deflator before conversion: Premier League 2.03, Serie A 1.25, Bundesliga 1.22, Ligue 1 1.19, LaLiga 0.95.
- Second tiers get points added instead (Championship +2.1 up to LaLiga 2 +4.9). Their values are depressed by low visibility.
- **Age.** The market marks young players up for growth and old players down for resale. That is undone: −10 at 16, −2.4 at 23, +0.9 at 26–28, +5.2 at 30, +9.4 from 33.
  - This is not a rating for age. It removes the market's view of age, so a 33-year-old valued at €5m is read as the player he is now.
- **Keepers.**
  - Keepers age about three years later, so the market's age discount for a keeper is read three years younger. Oblak at 33 is corrected like a 30-year-old (+5.2, not +9.4).
  - Their values run low for their quality, so they get +1.2.

**FotMob match ratings, corrected.**
- **Team strength.** A player's rating rises with his teammates'. Measured: +0.06 per +0.1 of team average for outfield players, +0.04 for keepers. Half of that lift is taken out (0.30 and 0.20 of the team's distance from the league average).
  - Not for defenders. Behind a dominant side they face fewer duels, so FotMob already scores them lower. Taking the team out again counted it twice.
- **Position.** FotMob rates attacking midfielders about 0.15 higher than strikers on average. Each position's average is set equal.
- **Spread by position.** FotMob spreads forwards' ratings wider than defenders'. Among top-flight regulars the spread (standard deviation) is 0.32 for strikers, 0.27 for wingers, 0.25 for midfielders, 0.22 for full-backs and 0.20 for centre-backs. So the top tenth of centre-backs sit only 0.27 above a typical one, against 0.38 for strikers.
  - Each position's ratings are moved half way to the common spread. Centre-backs' are widened by about 15%, strikers' narrowed by about 10%. Keepers keep their own scale.
  - Half way was fitted against EA and the Ballon d'Or. Going all the way also shrank strikers' real gaps.
- **Trust by position.** Ratings track quality best for strikers (correlation with value .55) and worst for keepers (.15). The weight on match ratings is scaled to match: strikers 1.0, wingers 0.86, midfielders 0.83, defenders 0.53, keepers 0.3.
- **Young players.** A young player's value is mostly a bet on his future, so it says less about how good he is now. Up to 23, match ratings count twice as much, up to full weight.
- **The youth discount has a ceiling.**
  - The market marks young players up for growth, and the model undoes that (−6.7 points at 19). But nobody grows past the top of the scale.
  - So the discount is scaled by the room a player has left: (90 − his performance level) ÷ the typical growth still to come at his age. 90 is the level that stretches to the top of the scale.
  - A typical 19-year-old prospect keeps the full discount. Yamal, already performing near the top, keeps little of it.
  - This barely changes the fit with EA, because it only matters for young players already near the top. It moves Yamal from 11th to 3rd at season start, where the Ballon d'Or put him.
- **Big games.**
  - Champions League, Europa League, Conference League and 2026 World Cup ratings count alongside league ratings (931 players have some).
  - Each competition's rating becomes a level with its own strength bonus: Champions League +5, World Cup +3, Europa League +1, Conference League −2. The bonuses were picked from a grid tested against EA and the Ballon d'Or.
  - A European minute counts as two league minutes. These are the games against the strongest opponents, and they are where rotated stars play. PSG's players are the clearest case.
  - The World Cup counts with the 2025/26 season it closed, so a Start of Season save may use it.
- **A gentler curve.** Rating → level is now 72 + 15 × tanh(rating − 6.75). A 7.8 average is worth 83.6 before the league bonus, not 89. With the old, steeper curve, a run of high FotMob scores could lift a player above where every other signal put him.

**The blend.** Match ratings get up to 60% of the weight, less with few minutes and less for low-trust positions. The result is then spread out above 70 so the count of players at each level matches EA FC 27.

| Rank | Ours | EA FC 27 |
|---|---|---|
| 1st | 91.8 | 91 |
| 10th | 89.9 | 90 |
| 91st | 85.5 | 85 |
| 413th | 79.6 | 80 |
| 800th | 76.3 | 77 |

### The benchmark

EA FC 27's launch ratings (3,172 players, all ten leagues) are used as a check and to fit the league-wide settings above. They are never copied onto a player.
- The comparison regresses our ratings on EA's, not the other way round. EA's list stops at 75 in top flights and 65 in second tiers, and regressing the other way would read that cut-off as bias.
- Start of Season ratings are the fair comparison: FC 27 launched in September.

| | Before this work | Now |
|---|---|---|
| Rank agreement (Spearman) | 0.868 | 0.887 (Start of Season), 0.876 (Live) |
| Largest league bias | 1.7 points (2. Bundesliga) | 0.33 |
| Keepers | −1.7 | −2.9, on purpose (below) |
| Age 22–25 vs 29–30 | +1.3 / −1.1 | +0.3 / −0.2 |

- **Keepers are about 3 points below EA, on purpose.**
  - EA puts 13 keepers at 85+, and six of them sat in our top 15.
  - The market prices them far lower: Oblak and Courtois are worth about €12M each.
  - No keeper is in the 2026 Ballon d'Or top 30.
  - So keepers are not fitted to EA. The fit would add +2.9 to undo the aging correction.
  - Courtois is now the best keeper at 88 (26th overall), then Oblak 86 and Kobel 85.
  - Without the keepers, rank agreement is about 0.89.
- **Other positions.** Centre-backs run +0.75 against EA and strikers and attacking midfielders +0.5. Everyone else is within 0.15.

**Top 100 by league:**

| | LaLiga | Premier League | Bundesliga | Serie A | Ligue 1 |
|---|---|---|---|---|---|
| Ours (Live) | 36 | 26 | 16 | 12 | 10 |
| EA FC 27 | 27 | 31 | 16 | 15 | 11 |

**Best players (Live):** Mbappé 91.8, Yamal 91.6, Kane 91.0, Raphinha 90.5, Rodri 90.5, Olise 90.4, Dembélé 90.4, Valverde 90.3, Kimmich 90.0, Vitinha 89.9, Bellingham 89.6, Vinícius 89.6.

### Check against the 2026 Ballon d'Or

The Ballon d'Or (October 2026) is the consensus on who is best. It judged 2025/26 and the World Cup, so the Start of Season set is the fair comparison. It was used to choose between settings that fit EA about equally well; no player is set from it.

| Ballon d'Or | Start of Season rank | Live rank | Before this round |
|---|---|---|---|
| 1. Kane | 1 | 3 | 2 |
| 2. Mbappé | 3 | 1 | 1 |
| 3. Yamal | 2 | 2 | 12 |
| 4. Rodri | 5 | 5 | 5 |
| 5. Kvaratskhelia | 16 | 20 | 55 |
| 6. Dembélé | 6 | 7 | 11 |
| 7. Haaland | 20 | 21 | 17 |
| 8. Olise | 8 | 6 | 4 |
| 12. Hakimi | 12 | 16 | 22 |
| 13. Vitinha | 13 | 10 | about 21 |
| 17. João Neves | 47 | 76 | 189 |
| 23. Marquinhos | 14 | 114 | 135 |

- Agreement with the Ballon d'Or order rose from 0.48 to 0.63 at Start of Season and to 0.69 Live (Spearman, top 30).
- **Live ratings move with this season.** Marquinhos drops to 114th Live because his 2026/27 so far is weaker.

### Why elite defenders were low

Pacho, Cubarsí, Gabriel and Saliba sat 2–4 points under EA, and far under their Ballon d'Or places. Against EA, elite centre-backs (EA 85+) ran 1.3 points below elite forwards. Two causes:
- **FotMob bunches defenders' ratings.** The top tenth of centre-backs average 0.27 above a typical centre-back; the top tenth of strikers, 0.38. With only each position's average corrected, the best defenders looked barely above the rest.
- **The team correction hit them twice.** PSG's and Arsenal's defenders face few duels, so FotMob already scores them lower. The model then took out part of the team's strength again.

**What changed:** the spread by position and no team correction for defenders (section 5). The gap to elite forwards is now 0.6 points at Start of Season and 0.9 Live, about half what it was. The overall fit with EA is unchanged (Spearman 0.887 and 0.876).

| Player | EA FC 27 | Before | Now (Start of Season) | Now (Live) | Ballon d'Or |
|---|---|---|---|---|---|
| Cubarsí | 86 | 85 (101st) | 87 (57th) | 88 (36th) | 12th |
| Pacho | 89 | 85 (85th) | 86 (79th) | 86 (66th) | 20th |
| Gabriel | 89 | 86 (80th) | 86 (81st) | 87 (53rd) | 21st |
| Saliba | 88 | 86 (67th) | 86 (64th) | 87 (60th) | 29th |
| Nuno Mendes | 89 | 87 (50th) | 87 (48th) | 87 (44th) | 23rd |
| Upamecano | 87 | 88 (25th) | 88 (22nd) | 88 (23rd) | 26th |

**What is still missing.** Nothing in the data marks Pacho or Gabriel out from other good starting centre-backs:
- Pacho's league rating is 7.02, about the middle of top-flight starters. His Champions League ratings are similar.
- Tested and found to say nothing about the gap: tackles, interceptions, clearances, recoveries, aerials, duels won %, dribbled past, team expected goals against, club reputation and Champions League minutes.
- EA and the Ballon d'Or rate them on what they see in matches and on trophies. Lifting them further would mean adding points to defenders at big clubs that the data does not support, and it worsens the EA fit.

## 6. Two rating sets: Live and Start of Season

| | Live save | Start of Season save |
|---|---|---|
| Match ratings | 2026/27 so far (weight 1.0) + 2025/26 (0.7) | 2025/26 (1.0) + 2024/25 (0.7) |
| Market value | Today's | On 1 August 2026, from the value history |
| Age | Today's | On 1 August 2026 |

- A Start of Season save does not know this season's form in advance.
- Across all players, Live is 0.25 higher on average (sd 1.7), and 428 players differ by 3 or more.
  - Mostly these are keepers and players whose form or club changed: Flekken 81 → 71 and Castellanos 78 → 68, while some second-choice keepers who became starters rose about 10.
  - For example Saka is 86 at season start and 88 live, Rice 88 → 89, Palmer 86 → 85.
- 2024/25 stats were fetched for all ten leagues for this.

## 7. Prices by league (in the game)

Ratings are league-neutral; prices are not. The game's value formula (`src/engine/value.ts`) has a price level per league. It was fitted on the 5,059 valued players and explains 94% of log value (91% before).

| League | Price level |
|---|---|
| Premier League | ×2.43 |
| Serie A | ×1.56 |
| Ligue 1 | ×1.38 |
| Bundesliga | ×1.37 |
| Championship | ×1.17 |
| LaLiga | ×1.12 |
| Ligue 2 | ×0.65 |
| Serie B | ×0.60 |
| LaLiga 2 | ×0.52 |
| 2. Bundesliga | ×0.48 |

- **The price level never fades.** The part of a real player's value the formula can't explain (fame, shirt sales) halves each summer as before.
- **A transfer between leagues re-prices the player.** A move into the Premier League roughly doubles his value against LaLiga; a move out halves it.
- **Academy graduates and players signed from abroad** are priced at their club's league level.

## 8. Aging

**What the research says.**
- **Main sources:**
  - Dendir, *Journal of Sports Analytics* 2016 (peak ages by position).
  - Oterhals, *Frontiers in Psychology* 2021.
  - Rey, *J Sci Med Sport* 2022 and *JSCR* 2023 (within-player physical decline).
  - García-Calvo, *Biology of Sport* 2023.
  - Jones, *KSSTA* 2025 (retirement ages).
  - Koch 2021.
- **Survival and minutes figures** were computed from the public transfermarkt-datasets (big-5 appearances, 2012/13–2025/26).

**Peak ages.**
- The overall peak is 25–27.
- By position, earliest to latest: wingers and attacking midfielders (dribbling peaks around 20–21), then full-backs, then central midfielders and strikers, then centre-backs (about 27, decline from 31–32), then keepers (about 29–31).

**Which abilities go first.**
1. Dribbling.
2. Top speed and explosive actions (lower from about 28–30).
3. Repeated sprints (−1.4% to −1.8% a year).
4. Endurance (total distance only −0.5% a year).

Passing, vision and decision-making hold or improve into the early thirties.

**Keepers.**
- They peak 2–4 years later and decline about half as fast.
- They retire at 33.3 against 30.5 for outfield players in English football.
- 41% of big-5 keeper minutes go to keepers aged 30+.

**Spread.** Individual peak ages vary by an SD of 3–4 years.

| Big-5 regulars at 29 still regulars at | 31 | 33 | 35 | 37 |
|---|---|---|---|---|
| All | 58% | 32% | 14% | 5% |
| Keepers | 58% | 44% | 28% | 15% |
| Centre-backs | 58% | 39% | 14% | 9% |
| Full-backs | 63% | 26% | 8% | 1% |

**What the game now does** (`src/engine/development.ts`):
- **Position timing.** The age curve shifts by position: keepers +3 years, centre-backs +1, full-backs −0.5, wingers and attacking midfielders −1.
- **Decline order.** When a player declines, dribbling (×1.5) and pace (×1.7) fall fastest, stamina at the average rate (×1.0), and passing (×0.2), vision (×0.1) and positioning (×0.2) barely move.
- **Decline speed.** −0.8 a year at 29, −1.9 at 31, −3.1 at 33, −4.3 at 35, −5.7 at 37 and older.
- **Retirement.** Keepers retire about three years later. Longevity counts half.

**Longevity: the players who defy aging.** Every player has a hidden longevity trait: the number of years his decline comes later (+) or earlier (−) than usual.
- A player with +3 plateaus for three extra years after 27, then declines at the usual rate.
- **Nobody is set by hand.** For real players it comes from the evidence there is: still being a regular late in a career.
- Only 14% of 29-year-old regulars are still regulars at 35, so a 35-year-old regular comes from the slow-aging end of the spread. Treating survival as "longevity above a threshold", the expected trait of a survivor follows from the survival table.
- Age is measured from the position's own timetable, so a 36-year-old keeper is less unusual than a 36-year-old winger.
- **Results:** Modrić (41) +5.8, Giroud +5.5, Matić +4.7, Vardy +4.6, Aubameyang +4.4.
- **Everyone else draws from the usual spread**, an SD of 2 years. This includes young players, academy graduates and veterans who no longer play much.

**Checked by simulation** (`scripts/sim-aging.ts`, 10 seasons):

| | Simulated | Real |
|---|---|---|
| Regulars at 29 still regulars at 35 | 16% | 14% |
| Regulars at 29 still regulars at 37 | 2% | 5% |
| Share of top-flight minutes to players 35+ | 2.9% | 2.3–3.6% |
| Keeper minutes to keepers 35+ | 7.9% | 8.8% |
| Regulars at 29 still regulars at 31 / 33 | 67% / 48% | 58% / 32% |
| Share of minutes to players 30+ (after 3 seasons) | 43% | 22–25% |

**The end of careers matches.** The middle does not, and the cause is not aging.
- Under-23s get 27% of top-flight minutes in the first season, about the real share. That falls to 11% after three seasons and 5% after six.
- The same happens in the game before this work: 27.6% → 11.7% after three seasons.
- **The cause is youth supply.** Academy graduates start too weak (about 50–62), and players signed from abroad are aged 20–28 at random. So the real 21–23-year-olds age out and nobody replaces them. The number in top flights falls from 578 to 356 in three seasons.
- With no young players pushing them out, 29–33-year-olds keep their places too long.
- **Fixing youth supply is the first item of the careers update** (academy strength from real records, prospects). The aging curve will be checked again after it.

> **Correction (youth and academies update).** Most of the fall in under-23 minutes above came from the check, not the game. The quick test simulator in `sim-aging.ts` played the first 11 players on each squad list, so nobody who joined after the start of the save ever played. With each club's best XI picked first, as the real match engine does, under-23s fell from 19% to about 16% over six seasons, not to 5%. The age-structure problems were real. See the [Youth and Academies Report](Youth%20and%20Academies%20Report.md).

## 9. Checks

| Check | Before this work | Now | Real target |
|---|---|---|---|
| Goals per match | 2.17 | 2.13 | 2.6–2.9 (low before this work too) |
| Home / draw / away % | 42.0 / 28.2 / 29.8 | 41.9 / 28.0 / 30.1 | 43–46 / 23–27 / 29–33 |
| Better side wins at a 12+ strength gap | 77–83% | 77.8% | — |
| Average champion points (all ten leagues) | 83.6 | 83.3 (highest single season 98) | 80–95 |
| Average last-place points | — | 25.9 | 15–30 |

- These runs use 3 simulated seasons with the real squads, 11,274 matches.
- Pipeline tests: 83 pass. Game tests: 148 pass. The type check, the build and the world-file check pass.

## 10. Honest limits

- **Pace in LaLiga 2, Serie B, Ligue 2 and most of the Championship is estimated.** No tracking is published there.
- **A fast player missing from every list will read close to average.**
- **Strength and crossing have no direct data anywhere.** Strength comes from height, aerial duels and age. Crossing comes from chance creation.
- **Distance covered is Premier League only.** Stamina elsewhere uses minutes played, recoveries and age. Domestic cup minutes are not counted (not published per player).
- **The benchmark is one outside opinion.** EA's ratings lean on reputation, so matching them exactly is not the goal. Only ten league offsets, a keeper offset, an age table, the rating-curve slope, the top-end spread and the defender rating spread were fitted.
- **Single players can still be a few points off** when one signal is unusual, as with Grimaldo.
- **The world gets older over many seasons** (see section 8). This is a youth-supply problem, to be fixed in the careers update.

## 11. Adding more leagues

The pipeline takes any league FotMob covers. Each one added needs:
1. Its FotMob league id.
2. Its published top speeds, if any.
3. A league performance bonus and value deflator, fitted against the EA benchmark the same way as the ten here.
4. A calibration run.

That is best done after the careers update, so new leagues arrive with the finished aging and youth systems.

Rebuild after changing speeds or settings: `python pipeline/build_world.py --with-second-tier`.

# Player Ratings Report

**Your question:** some ratings looked wrong, for example Harry Kane with 83 pace. You asked for every attribute to be checked, not just pace.

**Short answer:** all 13 attributes were audited against real data, and seven problems were fixed.

1. **Pace was a guess.** It came from position and age, and from how good the player was. It now comes from measured top speed wherever that is published.
2. **Strength, stamina and aerial ability rose with a player's level.** So every elite player was strong and tireless. They are now only loosely tied to level.
3. **Long shots rewarded box strikers.** Shot volume made Haaland and Kane the best long-range shooters.
4. **Penalties distorted the shooting numbers.**
5. **Dribbling had an age bonus.**
6. **Defending and passing numbers ignored possession.** Defenders at dominant teams have little to defend, and their passers pile up passes.
7. **The striker overall over-weighted pace and strength.** Fixing pace exposed this.

---

## 1. Where each attribute comes from now

| Attribute | Data (per 90 minutes unless stated) | Coverage |
|---|---|---|
| Pace | Measured top speed (km/h), blended with an estimate | See section 2 |
| Finishing | Non-penalty goals, non-penalty xG, goals above xG, shot quality on target (xGOT vs xG) | All five leagues |
| Long shots | Shots from poor positions (low xG per shot), how well they are struck, shot volume | All five leagues |
| Passing | Completed passes (possession-adjusted), pass accuracy, long balls | All five leagues |
| Vision | Chances created, xA, big chances created, line-breaking passes (possession-adjusted) | All five leagues |
| Crossing | xA, chances created, long balls | All five leagues (no crossing data exists) |
| Dribbling | Take-ons won, chances created | All five leagues |
| Tackling | Tackles, ball wins in the final third, recoveries (possession-adjusted) | All five leagues |
| Positioning | Interceptions, blocks, clearances, defensive actions (possession-adjusted) | All five leagues |
| Aerial | Height, aerial duels won, clearances | All five leagues |
| Strength | Height, aerial duels won, age (peaks around 28) | Proxy only: no strength data exists |
| Stamina | Distance covered, share of minutes played, recoveries, age (peaks at 25, falls faster after 30) | Distance is Premier League only |
| Goalkeeping | Save %, goals prevented, match rating | All five leagues |

**Possession.** Each team's share of the ball is estimated from its players' pass volume against its league average.
- A defender at a 65%-possession side has his defensive counts scaled up.
- A passer at that side has his pass counts scaled down.

**Penalties.**
- FotMob counts a penalty as 0.76 xG, and about 78% are scored.
- Penalty goals, penalty xG and penalty shots are now taken out before finishing and long shots are rated.
- Before this, a penalty taker looked like a close-range-only shooter, and his finishing was boosted by volume alone. Kane had 10 penalty goals last season.

## 2. Pace

**One scale for every position.**
- 33 km/h (a typical outfield player) = 70 pace.
- Each km/h is worth 8 points.
- So Haaland at about 35.9 km/h is about 91, and Kane at 32.2 km/h is 65.

**Measured top speeds used:**

| League | Source | Players |
|---|---|---|
| Premier League | FotMob tracking (season maximum) | 486 of 543 top-flight players |
| Bundesliga | DFL tracking via sportschau.de, whole league, 2025/26 and 2026/27 to matchday 13 | 328 matched |
| LaLiga | Marca top 10, Kognia/BeSoccerPro, UEFA and CIES Champions League lists | 17 |
| Ligue 1 | ligue1.com season and part-season lists, Champions League lists | 13 |
| Serie A | Champions League lists only | 12 |

- **The Bundesliga full season sits on the same scale as the Premier League.** Median 33.4 km/h and 90th percentile 35.1 in both, so it is used as is.
- **Part seasons are raised 0.7 km/h.** The same player reads 0.7 lower over 13 matchdays, across 178 players listed in both seasons.
- **Where several press or Champions League lists have a player, the highest figure counts.** Each figure is the fastest sprint over some run of games.
- **One Serie A list was left out.** Sky Sport Italia's list reads 4–5 km/h below every other source, and its measure is never defined.
- **All sources are saved** with their links in `pipeline/data/top_speeds.csv`.

**Everyone else gets an estimate.**
- The estimate comes from position, age, height and dribbling.
- It was fitted on 398 Premier League players and explains about a fifth of the spread.
- The height-and-dribbling part is widened 2× so estimates don't all bunch at average. That costs under 2% more error.

**Results.**

| Player | Before | After | Why |
|---|---|---|---|
| Alphonso Davies | 89 | 99 | 36.7 km/h, fastest in the Bundesliga |
| Kylian Mbappé | 97 | 93 | 36.4 km/h in the Champions League |
| Achraf Hakimi | 89 | 92 | 36.4 km/h |
| Vinícius Júnior | 94 | 92 | 36.2 km/h |
| Virgil van Dijk | 67 | 77 | Measured |
| Erling Haaland | 99 | 91 | Measured |
| Harry Kane | 83 | 65 | 32.2 km/h, measured twice |
| Pedri | 91 | 70 | Measured |
| Rodri | 77 | 64 | Measured |
| Luka Modrić | 49 | 41 | Estimate, age 41 |

**The fastest players are now Bundesliga and Ligue 1 wingers and full-backs** (Davies, Burke, Baldé), as the tracking data says. The Premier League has 9 players at 90+ pace instead of 43.

## 3. Strength, stamina and aerial ability

**Before:** these sat on the player's level like every skill, so every 90-rated player was strong and tireless.

**Now:**
- Top speed barely rises with level: +0.015 km/h per rating point across 408 Premier League players.
- So pace has no link to level.
- Strength, stamina and aerial ability are anchored only 30%, 40% and 50% to level. The rest is a typical top-flight player.

Haaland's strength is 89 (was 99), and Pedri's is 55 (was 70).

**The strength leaders are now tall, aerially dominant centre-backs:** Ajer, Chabot, Konaté, Gabriel.

**The stamina leaders are high-running midfielders:** Pedri, Wirtz, Bellingham, Koné, Stiller.

## 4. Skills and the overall

- **Skills still sit around the player's level and are shaped by his stats.**
- **They are then shifted together so the position-weighted overall matches the level.**
- **The shift now only moves skills.** Physical attributes are measured or estimated on their own scale.
- **The shift is capped at +6 / −14.** A slow elite striker therefore ends a point or two below his level, instead of every skill being pushed to 99.
- **Striker weights:** finishing 0.40, dribbling 0.12, pace 0.10, vision 0.08, passing 0.08, aerial 0.08, long shots 0.07, strength 0.07. Before: finishing 0.30, pace 0.13, aerial 0.11, strength 0.10.
- **Striker dribbling starts 6 below the level.** Elite strikers dribble well below their overall in FC26 (Kane 83 at 89, Haaland 80 at 91). Without this, Kane's dribbling went to 97 to make up for his pace.

| Player | Overall | Pace | Finishing | Passing | Dribbling | Strength | Stamina |
|---|---|---|---|---|---|---|---|
| Harry Kane | 92 → 90 | 83 → 65 | 99 | 85 → 91 | 88 → 92 | 89 → 77 | 91 → 81 |
| Erling Haaland | 91 → 89 | 99 → 91 | 99 | 62 → 65 | 81 → 77 | 99 → 89 | 82 → 73 |
| Kylian Mbappé | 92 → 91 | 97 → 93 | 97 → 99 | 90 → 93 | 99 | 81 → 70 | 95 → 83 |
| Lamine Yamal | 91 | 97 → 90 | 89 → 90 | 84 | 97 → 99 | 65 → 50 | 88 → 85 |
| Pedri | 90 | 91 → 70 | 67 | 99 | 97 → 99 | 70 → 55 | 99 → 97 |
| Virgil van Dijk | 87 → 88 | 67 → 77 | 66 → 68 | 98 → 99 | 61 → 60 | 92 → 84 | 78 → 69 |

**Across all 5,456 players:**
- Overalls moved by −0.3 on average (sd 1.0).
- 258 moved by more than 2.

**Long-shot leaders are now:** Bruno Fernandes, Rabiot, Vitinha, Rieder, Julián Álvarez, Dimarco.

## 5. Checks

| Check | Before | After | Real target |
|---|---|---|---|
| Goals per match | 2.14 | 2.17 | 2.6–2.9 (low before this change too) |
| Home / draw / away % | 42.5 / 27.8 / 29.7 | 42.0 / 28.2 / 29.8 | 43–46 / 23–27 / 29–33 |
| Better side wins at a 12+ strength gap | 83% | 77–83% across runs | — |
| Average champion points (all ten leagues) | 81.8 | 83.6 | 80–95 |

- These runs use 3 simulated seasons with the real squads, about 11,000 matches.
- Champion points vary by 3–5 between runs of the same world.
- Pipeline tests: 77 pass. Game tests: 145 pass. The build and the world-file check pass.

## 6. Honest limits

- **Pace outside the Premier League and Bundesliga is mostly estimated.**
  - LaLiga, Ligue 1 and Serie A publish only their fastest players, and second divisions publish nothing.
  - So pace there is closer to average: Serie A has 4 players at 90+ pace, the Bundesliga 18.
  - A fast player missing from every list, such as Dembélé (78), will read slow.
- **Strength and crossing have no direct data anywhere.** Strength comes from height, aerial duels and age. Crossing comes from chance creation.
- **Distance covered is Premier League only.** Stamina elsewhere uses minutes played, recoveries and age.
- **Many more skills reach 99:** 48 before, 152 now, out of about 44,000 skill ratings. Elite players' overalls are now carried by their skills rather than their pace and strength, so their best skills hit the cap. Physical 99s fell from 18 to 4.
- **Elite overalls can sit 1–3 below their level** when the data says they are slow, as with Kane at 90 and Lautaro at 87.

The speed lists can be extended by adding rows to `pipeline/data/top_speeds.csv` and rebuilding the world: `python pipeline/build_world.py --with-second-tier`.

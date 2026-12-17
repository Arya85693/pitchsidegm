# Phase 1 — Real Data and Ratings Report

**Status:** complete · **Snapshot date:** 2026-12-10 · **Season:** 2026/2027

**Changed since:** ratings are rebuilt from measured data, fitted to a benchmark, with keepers judged on how they play and aerial ability on headers really won ([Phase 15](Phase%2015%20-%20Ratings%2C%20Youth%2C%20Injuries%20and%20Transfer%20Realism%20Report.md)); seven more top flights and every club's real accounts, crowds and owners were added ([Phase 18](Phase%2018%20-%20A%20Bigger%20World%20Report.md)). There are now 16 formations, not 7.

## 1. What this phase does, in one paragraph

PitchsideGM starts every save from the real world: real clubs, real squads, real injuries, real contracts, the real fixture list and (for a "Live" start) the real league table. Phase 1 is the pipeline that builds that starting world. It downloads public pages from FotMob, saves them untouched, parses them into plain data, turns real statistics and market values into the game's 13 attributes using **our own rating model**, and writes everything to one file, `public/data/world.json`, which the game loads when you create a save. No rating is copied from EA Sports FC, SoFIFA or any other game: every number is computed from real performance data by code in this repository.

## 2. What was built

| File | Job |
|---|---|
| `pipeline/fetch.py` | Downloads league pages, squad pages, player pages and season stat files into `pipeline/data/raw/` (one request every 2 s, resumable) |
| `pipeline/parse.py` | Reads the saved files and returns plain Python dicts: leagues, tables, fixtures, clubs, squads, player details, stat rows |
| `pipeline/ratings.py` | The rating model: level, shape, attributes, potential, personality, wages, club reputation |
| `pipeline/build_world.py` | Runs parse + ratings for everything, prints sanity checks, writes `public/data/world.json` |
| `pipeline/tests/test_pipeline.py` | 44 offline tests (parsing + rating functions) using tiny saved pages in `pipeline/tests/fixtures/` |
| `pipeline/requirements.txt` | `requests`, `pytest` |

## 3. Data sources

Everything comes from **FotMob**, which serves its pages with the data embedded as JSON (a `<script id="__NEXT_DATA__">` block that the website itself uses to render). We read those public pages, not FotMob's private API. When we started, FotMob's `/api/` endpoints returned **401 (authentication required)**, Transfermarkt returned a bot-check page, and Sofascore returned 403, so all three were ruled out. Respecting those blocks was a deliberate choice: we don't try to get around authentication.

| Source | URL pattern | Requests | Fields we use |
|---|---|---|---|
| League page | `www.fotmob.com/leagues/{id}/overview/{slug}` | 5 | League name; **real table** (played, W/D/L, goals, points, any deduction); **all 380 (or 306) fixtures** with real kick-off dates and scores for matches already played; the table legend (Champions League / Europa League / Conference League / relegation places); links to the season stat files |
| Squad page | `www.fotmob.com/teams/{id}/squad/x` | 96 | Club name, short name, colours, stadium, capacity, coach, last-used formation, **captain** (the starter marked `isCaptain` in the last line-up; the player pages' own captain flag is always false); per player: id, name, shirt number, nationality, positions (`positionIdsDesc`), height, date of birth, age, **current injury and expected return**, FotMob season rating, **market value** (`transferValue`) |
| Player page | `www.fotmob.com/players/{id}/x` | 2,549 | **Contract end date**, preferred foot, main and secondary positions, **career history** (when he joined the current club, youth spells, appearances for the club), injury description, FotMob "traits" percentiles (e.g. aerials won vs other players in his position) |
| Season stat files | `data.fotmob.com/stats/{league}/season/{season}/{stat}.json` | ~370 | Per-player season stats for 2026/27 **and** 2025/26: minutes, goals, assists, xG, xGOT, xA, shots, chances created, big chances, accurate passes + pass %, long balls, line-breaking passes, successful dribbles, tackles, interceptions, clearances, blocks, recoveries, possession won in final third, defensive actions, saves, save %, goals prevented, clean sheets, cards, FotMob average rating; Premier League only: **top speed, sprints per 90, distance per 90** (physical tracking data); per club: **squad value** |
| Badges | `images.fotmob.com/image_resources/logo/teamlogo/{id}.png` | 0 (linked, not downloaded) | Club badge image URL stored on each club |

**Leagues (FotMob ids):** Premier League 47, LaLiga 87, Bundesliga 54, Serie A 55, Ligue 1 53.

### Rules we follow when collecting data

- **One request every ~2 seconds.** The whole download takes about 1.5 hours, almost all of it player pages.
- **Raw first, parse later.** Every response is saved under `pipeline/data/raw/` exactly as received, and parsing reads only those files, so a parser fix never means re-downloading. That folder is in `.gitignore`: raw pages are never committed or redistributed.
- **Resumable.** A file that already exists is skipped, so an interrupted download continues where it stopped.
- **Missing stays missing.** A player not in a stat list gets no value for it (not zero), and the model falls back to a neutral prior.

## 4. The flow, end to end

```
fetch.py                    parse.py                      ratings.py                 build_world.py
─────────                   ─────────                     ──────────                 ──────────────
league pages  ──► raw/ ──►  parse_league  (table, fixtures, europe/relegation)  ─┐
squad pages   ──► raw/ ──►  parse_team    (club + squad members)                 ├─► rate every player ─► world.json
player pages  ──► raw/ ──►  parse_player  (contract, career, traits)             │    (level, shape,
stat files    ──► raw/ ──►  load_stat_files (stat → player → value)             ─┘     attributes, ...)
```

Each player's `stats` array holds his **real league totals** for 2025/26 and for 2026/27 so far (apps, minutes, goals, assists, xG, shots, tackles, saves, average rating). The game keeps them as career history. A **Start of Season** save should drop the 2026/27 entry, because that season gets replayed; a **Live** save keeps it. The `tables` hold the real standings on the snapshot date, and `fixtures` carry real results for the 657 matches already played, with `real: true`.

`world.json` matches the `WorldSnapshot` type in `src/engine/types.ts` exactly: `leagues`, `clubs`, `players`, `fixtures`, `tables`, `adjustments`, plus the season dates and a version (the snapshot date).

## 5. The rating model

The game's match engine reads **13 attributes** (1–99): pace, finishing, long shots, passing, vision, crossing, dribbling, tackling, positioning, aerial, strength, stamina, goalkeeping. A player's **overall** is never stored. The game computes it from the attributes with position weights in `src/engine/position-weights.json`, for example a striker is `0.30·finishing + 0.13·pace + 0.12·dribbling + 0.11·aerial + 0.10·strength + 0.08·longShots + 0.08·vision + 0.08·passing`. The Python model reads **the same file**, so the pipeline and the game can never disagree about what "overall" means.

The model works in three steps.

### Step 1 — Level: how good is he overall?

Two independent signals, blended.

**(a) Value level.** The transfer market is a crowd estimate of ability (plus age and contract effects).

```
value_level = 63 + 11 · log10(value / €1m) + age adjustment
```

- Every 10× in value adds 11 points: €1m → 63, €10m → 74, €50m → 81.7, €100m → 85, €200m → 88.3.
- **Premier League values are divided by 1.25 first**, because the same player costs more in England.
- **Age adjustment:** young players' prices include future growth, so 16-year-olds lose 9 points, 19-year-olds 5.5, 21-year-olds 3, 23-year-olds 1. Older players' prices are depressed (short resale window), so from 29 on they gain 2 points per year over 28, up to +9.

**(b) Performance level.** FotMob's average match rating, weighted by minutes over this season and last season (last season counts 0.7× as much).

```
perf_level = 72 + 22 · tanh(rating − 6.75) + league bonus
```

- `tanh` makes the curve S-shaped: 6.0 → 58, 6.3 → 63, 6.75 → 72, 7.3 → 83, 7.8 → 89, 8.3 → 92. Without it, a few players with very high ratings over small samples ran past 100 in the first test build.
- **League bonus** (a 7.0 in England is harder than a 7.0 in France): Premier League +2.5, LaLiga +1.5, Bundesliga +0.5, Serie A +0.5, Ligue 1 −1.0.

**(c) Blend.** The more minutes, the more we trust performance:

```
w     = 0.6 · minutes / (minutes + 900)      # 0 at 0 min, 0.45 at 2,700 min (a full season)
level = (1 − w) · value_level + w · perf_level
```

A player with no minutes is rated purely on value; an ever-present starter is about 45% performance, 55% market.

**(d) Stretch the top.** The first calibration run showed the top of the scale was too compressed: when the Phase 2 match engine played the real squads, title favourites sat only about 4 points above mid-table, and the Premier League champions finished on about 73 points (real champions get 85–90). So the level goes through one last step:

```
if level <= 73:  unchanged                      # the median player doesn't move
else:            s = level + 0.36 · (level − 73)  # each point above the median counts 1.36
                 if s > 88: s = 88 + (s − 88)/2   # halve the stretch again at the very top
                 level = min(s, 94)
```

So 78 → 79.8, 84 → 88.0, 86 → 89.3, 90 → 92.1. The median (73) doesn't move, but elite squads pull clear of mid-table, and mid-table pulls clear of the relegation places.

### Step 2 — Shape: what is he good at?

For every attribute there is a **recipe**: a weighted list of stats that describe it.

| Attribute | Recipe (stat → weight) |
|---|---|
| pace | top speed 0.45, sprints/90 0.25, dribbles/90 0.15, youth 0.15 |
| finishing | goals/90 0.35, xG/90 0.25, goals above xG 0.25, xGOT above xG 0.15 |
| longShots | shots/90 0.45, xGOT above xG 0.25, goals/90 0.30 |
| passing | accurate passes/90 0.40, pass % 0.35, accurate long balls/90 0.25 |
| vision | chances created/90 0.35, xA/90 0.30, big chances created/90 0.15, line-breaking passes/90 0.20 |
| crossing | xA/90 0.45, chances created/90 0.40, long balls 0.15 |
| dribbling | successful dribbles/90 0.75, chances created 0.10, youth 0.15 |
| tackling | tackles/90 0.55, possession won in final third 0.20, recoveries 0.25 |
| positioning | interceptions 0.35, blocks 0.15, clearances 0.20, defensive actions 0.30 |
| aerial | height 0.55, aerials-won percentile 0.30, clearances 0.15 |
| strength | height 0.50, aerials-won percentile 0.20, closeness to age 28 0.30 |
| stamina | distance/90 0.55, share of possible minutes played 0.30, youth 0.15 |
| goalkeeping | save % 0.35, goals prevented/90 0.40, FotMob rating 0.25 |

Each stat is turned into a **percentile inside the player's position group** (goalkeepers, defenders, midfielders, attackers) across all five leagues. A centre-back's tackles are compared with other defenders, not with strikers. Only players with at least 450 minutes go into the comparison pools. Height and age are compared across everyone.

The recipe's percentiles are averaged (skipping any stat the player has no value for), then **shrunk towards 0.5** for low minutes:

```
percentile' = 0.5 + (percentile − 0.5) · minutes / (minutes + 900)
```

So 200 minutes of brilliance moves an attribute only a little, while a full season moves it nearly all the way. Height- and age-based recipes are not shrunk (a player's height doesn't need minutes to be known).

### Step 3 — Combine

```
attribute = level + group baseline + position adjustment + 22 · 2 · (percentile' − 0.5) + small jitter
```

- **Group baseline:** what an average player of the group is like relative to his level. For example attackers get finishing +0 and tackling −30, defenders get finishing −30 and tackling +2.
- **Position adjustment:** finer than the group, for example a CB gets crossing −14, a full-back crossing +4 and aerial −8, a DM tackling +8.
- **Shape:** a 100th-percentile stat profile adds +22, a 0th-percentile profile subtracts 22.
- **Jitter:** a deterministic ±2.5 per player per attribute (a hash of the player id), so two similar players don't get identical cards. Same input, same output, every time.

Then **all attributes that count towards the player's position are shifted by the same amount** so that `overall(position) = level`. That is the key trick: the shape decides *what* a player is good at, while the level decides *how good* he is overall. Outfield players' goalkeeping is set to 4–12 regardless.

Two final touches: **pace** gets a position nudge (wingers and wing-backs +4, full-backs +2, centre-backs and DMs −3) and loses 1.5 points per year over 30.

### Potential

```
potential = overall + typical growth left at this age + market upside + small jitter
growth:  16 → +16, 18 → +13, 20 → +9, 21 → +7, 22 → +5, 23 → +3.5, 24 → +2.5, 25 → +1.5, 26 → +0.5, 27+ → 0
market upside = max(0, value_level − overall) × 0.6 (age ≤ 23) or × 0.2 (older)
```

If the market values a young player above what he does on the pitch, the market sees upside, and so do we. Potential is capped at 96 and is never below overall.

### Personality (1–20)

| Trait | Formula | Used for |
|---|---|---|
| Loyalty | 7 + 0.9 × years at club (max 8) + 5 if academy product + 3 if captain + 2 if 200+ apps for the club ± 2.5 | Staying after relegation, refusing moves (the "Buffon and Del Piero stay" rule) |
| Ambition | 10 + (overall − club level) / 2.5 + 2 if age ≤ 25 − 3 if age ≥ 32 ± 3 | Wanting a bigger club (the "Cannavaro leaves" rule) |
| Professionalism | 10 ± 6 + 1.5 if age ≥ 30 + (overall − 70) / 5 if positive | Development speed and decline (Phase 7) |

"Academy product" means FotMob lists a youth spell at the current club, or the current club is the only senior club he has played for. Youth teams have their own ids ("Arsenal U18"), so they are matched by the senior club's name. Result: 336 of 2,549 players (13%) are academy products, including Saka, Foden and Yamal. "Club level" maps reputation onto the rating scale (`0.42 × reputation + 42`).

### Wages (estimated)

Real wages aren't public, so wages are a **model**. Its parameters were **fitted by grid search** (minimising squared log error) against three kinds of target:
- 19 reported club wage bills (Real Madrid ~€400M, Man City ~€480M, Arsenal ~€350M, Bayern ~€350M, PSG ~€600M, Inter ~€200M, down to Lecce ~€25M and Le Havre ~€30M a year),
- 9 reported star wages (Haaland, Mbappé, Kane, Saka, van Dijk, Raya, ...),
- the target wage of a 72-rated regular at a typical club in each league: PL €45–60K, LaLiga and Bundesliga €20–30K, Serie A €18–25K, Ligue 1 €12–20K a week.

```
e      = clamp((reputation − 70) / 18, 0, 1)                    # 0 for ordinary clubs, 1 for the elite
base   = league_72^(1−e) × 80,000^e                             # geometric blend towards the elite pay scale
         league_72: PL 36,000 · LaLiga 25,000 · Bundesliga 25,000 · Serie A 21,000 · Ligue 1 16,000
curve  = e^(0.05 × (overall − 72)) below 72,  e^(0.07 × (overall − 72)) above 72
club   = 1 + 0.02 × (reputation − 60) above 60,  1 − 0.004 × (60 − reputation) below
age    = ×0.55 at 20 or younger, ×0.8 at 21–22, then +5% per year over 29
wage   = base × curve × club × age × (0.55 for goalkeepers) × personal factor (deterministic, ±10%)
floor: PL €15K, Bundesliga €9K, LaLiga €8K, Serie A €7K, Ligue 1 €7K · cap €650K · rounded to €500
```

Why each piece is there:
- **The elite blend** is there because the richest clubs pay similar money whichever league they're in. PSG and Real Madrid pay like Manchester City, while Le Havre pays like Ligue 1. Without it, Ligue 1's low base made PSG's wage bill a quarter of the real one.
- **The flatter slope below 72** lifts squad depth. An earlier version paid 65–70-rated LaLiga players €6–12K a week, and total wage bills were only ~30% of revenue.
- **Overall drives wages, not market value**, because a 34-year-old star's value collapses while his contract doesn't.

### Clubs

- **Reputation** (1–100) = `60 + 28 × log10(squad value / €100m)`, with Premier League squad values divided by 1.25 first (the same deflator as player values). Without that, mid-table English clubs looked as big as Bayern. €100m squad → 60, €300m → 73, €1.2bn → 90.
- **Revenue** (yearly) = TV + commercial + matchday:
  - **TV:** a league pot × (reputation / 75)². Pots: PL €80M, LaLiga €35M, Bundesliga €30M, Serie A €27.5M, Ligue 1 €17.5M. Squaring makes big clubs earn far more, through merit, coverage and Europe.
  - **Commercial:** €6M × e^((reputation − 60)/6.5). Sponsorship grows exponentially with fame: reputation 60 → €6M, 75 → €60M, 90 → €600M.
  - **Matchday:** capacity × average ticket × (reputation/80) × 25 home matches, with an average ticket of €60 in England and €40 elsewhere.
  - These constants were fitted to 14 reported club revenues, plus a target of a ~58% median wage-to-revenue ratio (real clubs run 55–70%).
  - **Guard:** revenue is never less than the wage bill / 0.85, so no club starts the save insolvent.
- **Finances (first version; Phase 8 adds prize money, Europe and the board):**
  - balance = 15% of revenue
  - transfer budget = 10% of squad value (minimum €2m)
  - **wage budget = 1.05 × the club's wage bill**
- **Tactics:** the formation FotMob shows in the club's last line-up (mapped onto the 7 formations the engine supports), mentality and pressing from reputation.
- **Contract expiry:** the year of the contract-end date (a contract ending by August counts as that summer). If FotMob has no date, a deterministic guess of 1–4 years (1 for players 32 and over).
- **Injuries:** players injured right now start the save injured. FotMob's "Early/Mid/Late January 2027" becomes 5/15/25 January; unknown text means 4 weeks.

## 6. Worked example

We follow **Bukayo Saka** (Arsenal, right wing, age 25) through every step. Run `python pipeline/build_world.py --explain "Bukayo Saka"` to print these numbers yourself.

**Inputs**

| Input | Value | Source |
|---|---|---|
| Market value | €96,771,342 | squad page |
| Minutes (2026/27 × 1.0 + 2025/26 × 0.7) | 2,156 weighted minutes | stat files |
| FotMob average rating (minute-weighted over both seasons) | 7.59 | stat files |
| Height | 178 cm | squad page |
| Per-90 profile (selection) | 0.33 goals, 0.37 xG, 2.8 shots, 2.2 chances created, 0.26 xA, 1.78 dribbles, 1.7 tackles, 4.4 recoveries, top speed 33.4 km/h, 11.6 sprints, 10.5 km per 90 | stat files |

**Step 1 — Level**

| | Calculation | Result |
|---|---|---|
| Value level | 63 + 11·log10(96.77 / 1.25) = 63 + 11·1.889 (PL deflator applied; age 25 → no age adjustment) | **83.78** |
| Performance level | 72 + 22·tanh(7.59 − 6.75) + 2.5 (PL bonus) = 72 + 22·0.686 + 2.5 | **89.59** |
| Performance weight | 0.6 × 2156 / (2156 + 900) | **0.423** |
| Blend | 0.577 × 83.78 + 0.423 × 89.59 | **86.24** |
| Stretch | 86.24 + 0.36 × 13.24 = 91.01 → above 88, so 88 + 3.01/2 | **89.50** |

**Step 2 — Shape** (percentile inside attackers, already shrunk by 2156/3056 = 0.71 towards 0.5)

| Attribute | Percentile | What drives it |
|---|---|---|
| vision | 0.77 | 2.2 chances created and 0.26 xA per 90 are high for a forward |
| crossing | 0.75 | same creative numbers |
| tackling | 0.75 | 1.7 tackles and 4.4 recoveries are very high for a winger |
| dribbling | 0.68 | 1.78 successful dribbles per 90 |
| finishing | 0.51 | 0.33 goals per 90 but slightly below his xG (−10%) |
| pace | 0.43 | 33.4 km/h top speed is mid-pack among attackers |
| aerial | 0.41 | 178 cm |

**Step 3 — Combine.** Before shifting, `level + baselines + shape`: dribbling 97.5, crossing 96.7, vision 95.4, finishing 89.9, pace 88.3, passing 85.2, tackling 70.3. The RW overall of those numbers is 91.6, which is 2.1 above the target level of 89.5, so every RW-weighted attribute moves down about 2. Then the winger pace nudge adds +4.

**Result in `world.json`**

| pace | fin | long | pass | vis | cross | drib | tack | pos | aer | str | sta | gk |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 88 | 89 | 82 | 82 | 93 | 93 | 97 | 69 | 63 | 74 | 78 | 85 | 11 |

Overall as a right winger: **90.1**.

| Other field | Calculation | Result |
|---|---|---|
| Potential | 90.1 + growth at 25 (1.5) + market upside (value level 83.8 is below overall, so 0) | **92** |
| Loyalty | 7 + 0.9 × 8 (8.4 years at Arsenal, capped at 8) + 5 (academy: Arsenal U18) + 2 (200+ apps) ± noise, capped | **20** |
| Ambition | 10 + (90.1 − club level 79.8)/2.5 + 2 (age ≤ 25) ± noise | **14** |
| Wage | elite base €80,000 (Arsenal reputation 90 → e = 1) × curve e^(0.07 × 18.1) = 3.55 × club 1.6 × personal 0.986 | **€448,000 / week** |
| Contract | FotMob contract end 2030-06-30 | **expires 2030** |

The model reads Saka as an elite creator and dribbler who also works hard without the ball: a fair description of the real player, produced only from his numbers.

## 7. Calibration results

Final build: **5 leagues, 96 clubs, 2,549 players, 1,752 fixtures (657 already played), `world.json` 3.32 MB.**

**Coverage**

| Field | Players with real data | Fallback for the rest |
|---|---|---|
| Player page fetched | 2,549 / 2,549 (0 failures) | — |
| Contract end date | 2,278 (89%) | deterministic 1–4 years |
| Date joined current club | 2,525 (99%) | 1 July last year |
| Preferred foot | 2,519 | not used yet |
| Current injury | 381 injured at the snapshot (383 with a description) | — |
| Captain | 96 (one per club, from the last line-up) | — |
| Academy product | 336 | — |

**Overall distribution (all 2,549 players)**

| Band | 40–49 | 50–59 | 60–64 | 65–69 | 70–74 | 75–79 | 80–84 | 85–89 | 90+ |
|---|---|---|---|---|---|---|---|---|---|
| Players | 75 | 117 | 216 | 474 | 649 | 544 | 323 | 137 | 14 |

Median 73, 10th percentile 62, 90th percentile 83, maximum 92.5 (Olise). The low tail is mostly third-choice goalkeepers and teenagers with no minutes.

**Top 5 per league**

| Premier League | LaLiga | Bundesliga | Serie A | Ligue 1 |
|---|---|---|---|---|
| 91.0 Haaland (MCI) | 91.6 Mbappé (RMA) | 92.5 Olise (BAY) | 89.4 Lautaro (INT) | 89.2 Vitinha (PSG) |
| 90.9 B. Fernandes (MUN) | 91.4 Lamine Yamal (BAR) | 91.7 Kane (BAY) | 89.2 Dimarco (INT) | 89.2 Dembélé (PSG) |
| 90.1 Saka (ARS) | 90.8 Raphinha (BAR) | 91.1 L. Díaz (BAY) | 89.0 Malen (ROM) | 88.6 Kvaratskhelia (PSG) |
| 90.0 Rice (ARS) | 90.5 Bellingham (RMA) | 90.4 Kimmich (BAY) | 88.6 M. Thuram (INT) | 88.4 Nuno Mendes (PSG) |
| 89.7 Szoboszlai (LIV) | 90.3 Vinícius (RMA) | 88.4 Upamecano (BAY) | 88.5 Nico Paz (COM) | 88.0 Hakimi (PSG) |

Highest potentials: Lamine Yamal 96, Yan Diomande 96, Kenan Yıldız 96, Olise 95, Désiré Doué 94.

**Team strength** (average of each club's best 11 overalls)

| League | Strongest | Median club | Weakest |
|---|---|---|---|
| Premier League | 88.3 Man City | 82.4 | 76.4 Coventry |
| LaLiga | 88.5 Real Madrid | 75.9 | 69.1 Málaga |
| Bundesliga | 88.8 Bayern | 76.7 | 70.4 Paderborn |
| Serie A | 86.5 Inter | 76.3 | 71.4 Lecce |
| Ligue 1 | 87.0 PSG | 75.9 | 68.7 Troyes |

Before the stretch (section 5, step 1d) the strongest sides were only 84–85, and the match engine's season sims gave champions about 73 points. The stretch spreads the top while the median player stays at 73.

**Wages** (median weekly wage, € thousands, by overall band)

| League | 60–64 | 65–69 | 70–74 | 75–79 | 80–84 | 85–89 |
|---|---|---|---|---|---|---|
| Premier League | 38 | 46 | 64 | 106 | 176 | 346 |
| LaLiga | 14 | 21 | 28 | 45 | 114 | 336 |
| Bundesliga | 16 | 22 | 28 | 52 | 120 | 256 |
| Serie A | 13 | 18 | 26 | 72 | 131 | 197 |
| Ligue 1 | 10 | 13 | 19 | 30 | 52 | 348 |

**Club wage bills and revenue** (yearly, model vs reported)

| Club | Wage bill (model) | Reported wages | Revenue (model) | Wages / revenue |
|---|---|---|---|---|
| Real Madrid | €387M | ~€400M | €853M | 45% |
| Man City | €354M | ~€480M | €825M | 43% |
| Arsenal | €357M | ~€350M | €824M | 43% |
| Bayern | €358M | ~€350M | €569M | 63% |
| PSG | €319M | ~€600M | €685M | 47% |
| Inter | €236M | ~€200M | €355M | 67% |
| Coventry | €77M | ~€70M | €156M | 50% |
| Lecce | €24M | ~€25M | €45M | 54% |
| Le Havre | €16M | ~€30M | €30M | 53% |
| **All 96 clubs** | | | | **median 54%, range 28–85%** |

The two biggest misses are PSG, whose real wage bill is an outlier that no reputation-based model reaches, and the smallest Ligue 1 clubs.

**Personality averages:** loyalty 9.6, ambition 10.9, professionalism 11.2 (on a 1–20 scale). Average potential gain by age: 18 → +12.8, 20 → +9.2, 22 → +5.1, 25 → +1.6, 28+ → about 0.

## 8. Known limitations (honest list)

| Limitation | Why | Effect | Fix later |
|---|---|---|---|
| **Pace outside the Premier League is estimated** | FotMob publishes physical tracking (top speed, sprints, distance) only for the Premier League | For LaLiga, Bundesliga, Serie A and Ligue 1, pace comes from dribbles, age, position and a small jitter. A genuinely fast defender who rarely dribbles may be under-rated | Phase 13 data refresh: add another source with speed data if one becomes freely available |
| **Stamina outside England is partly estimated** | Same reason (no distance data) | Stamina leans on share of minutes played and age | Same |
| **Wages and revenue are models** | Real wages and revenues aren't all published | Fitted to ~20 reported clubs; most land within 20%, PSG's wage bill is about half the real one | Phase 8 adds prize money and Europe, and can use more reported figures |
| **Some contract dates are guessed** | Not every FotMob player page lists a contract end | Those players get a deterministic 1–4 year contract | Counted in section 7 |
| **Crossing has no direct stat** | FotMob's player lists have no crosses stat (only a club-level one) | Crossing is inferred from expected assists and chances created, so a creative central midfielder can look like a good crosser | Use FotMob traits percentiles where a crossing trait exists |
| **Players with almost no minutes rely on market value** | Nothing else to go on | Fine for established players, rougher for teenagers | By design: potential carries the upside |
| **One snapshot** | The world is frozen at the snapshot date | New saves start from that date's squads | Phase 13 schedules a weekly refresh |
| **Positions come from FotMob's labels** | Some players are listed in positions they rarely play | Small overall differences, since overall is computed for the first-listed position | The game lets you play anyone anywhere, with a penalty for unfamiliar positions |

## 9. How to rerun

```powershell
pip install -r pipeline/requirements.txt
python pipeline/fetch.py all              # ~1.5 hours the first time; skips anything already saved
python pipeline/build_world.py            # seconds; writes public/data/world.json and prints checks
python pipeline/build_world.py --explain "Haaland"   # prints every intermediate number for one player
python -m pytest pipeline/tests -q        # 44 offline tests
```

To refresh the world for a new snapshot, delete `pipeline/data/raw/` (or just the parts you want refreshed) and run the two commands again.

## 10. How to explain this in an interview

- **"Where do the ratings come from?"** From our own model, not from a video game. Every player's level blends two independent signals, market value and on-pitch performance, and trusts performance more the more minutes there are. His strengths come from percentiles of real per-90 stats inside his position group.
- **"Why two signals?"** Each fails differently. Market value overrates young players and Premier League players and underrates veterans. Match ratings are noisy in small samples. Blending by minutes uses each where it's reliable.
- **"How do you stop small samples from producing nonsense?"** Shrinkage: every stat percentile is pulled towards the middle by `minutes / (minutes + 900)`, and the rating-to-level curve is S-shaped (tanh), so an 8.5 average over three games can't produce a 99.
- **"How do the game and the pipeline agree on 'overall'?"** One shared JSON of position weights, read by both Python and TypeScript. The pipeline shifts attributes until the game's own formula returns the intended level.
- **"Why save raw pages?"** Extract once, transform many times. Parsing bugs are fixed and re-run in seconds without hitting the site again, and the download is resumable and rate-limited.
- **"What's estimated rather than measured?"** Pace outside the Premier League, wages, and contract dates FotMob doesn't list. Each is flagged in the code and in this report.
- **"How is it tested?"** 44 offline tests on small saved pages: position mapping, injury dates, contract, academy and captain parsing, and rating properties (monotonic, bounded, overall lands on level, weights sum to 1, deterministic, wage targets met).
- **"How did you calibrate wages and revenue?"** I collected reported wage bills, star wages and revenues for about 20 clubs and ran a small grid search over the model's constants, minimising squared log error. Log error, so being 20% off for Lecce counts the same as 20% off for Real Madrid. The fit is honest about its misses (PSG).
- **"Why did you stretch the ratings?"** Because the downstream test (simulated seasons) showed title races that were too close. The fix keeps the median player where he was and widens only the top. Calibrating against the results the ratings produce, not just the ratings themselves, is the important habit.

## 11. Second tiers (added for Phase 12)

`python pipeline/build_world.py --with-second-tier --out public/data/world-next.json` builds a second snapshot with all 10 leagues. `world.json` is not touched. Fetch the second tiers first with `python pipeline/fetch.py all --second-tier` (102 squad pages + 339 stat files, ~15 minutes, 0 failures).

| League | FotMob id | Game id | Clubs | Fixtures (played) |
|---|---|---|---|---|
| Championship | 48 | eng2 | 24 | 552 (240) |
| LaLiga 2 | 140 | esp2 | 22 | 462 (187) |
| 2. Bundesliga | 146 | ger2 | 18 | 306 (126) |
| Serie B | 86 | ita2 | 20 | 380 (160) |
| Ligue 2 | 110 | fra2 | 18 | 306 (126) |

**What's the same:** the top five leagues come out **identical** to `world.json`. This was checked object by object: leagues, clubs, players, fixtures and tables. Second-tier stat files are kept apart, and the percentile comparison pools are built from top-tier players only, so adding 2,907 second-tier players changes nobody in the top flight. Second-tier players go through the same rating model and the same stretch. Their per-90 stats are compared against the top-flight pools, and each season's stats come from whichever league gave them more minutes (so a relegated player keeps his Premier League numbers from last season).

**What's different:**
- **No player pages** for the second tiers, to save ~1.5 hours of downloading. Consequences:
  - Every second-tier contract end is the deterministic 1–4-year estimate (1 year at 32+).
  - The joining date is a deterministic 0–4 years ago.
  - Nobody is flagged as an academy product.
  - Injury descriptions say "Injury" (the return date is still real).
  - There are no FotMob traits, so aerial ability leans on height.
- **League metadata:** `tier: 2`, `europe` empty, `relegation: []`. The legend's promotion colours are ignored; Phase 12 engine code owns promotion.
- **Points deductions:** Southampton −4 and Juve Stabia −4 are in `adjustments` (FotMob's table points already include them).
- **Captains:** 66 of 102 found in the last line-up; FotMob doesn't flag one for the rest.
- **Size:** `source` (optional, and fully duplicated by `id` and `stats`) is left out for second-tier players.

**Calibration constants (tier 2 only):**

| | eng2 | esp2 | ger2 | ita2 | fra2 |
|---|---|---|---|---|---|
| Performance bonus (pts) | −6.5 | −9.5 | −9.5 | −9.5 | −9.5 |
| Value bonus (pts; second-tier values are depressed relative to ability) | +2.7 | +2.5 | +1.5 | +2.5 | +3.3 |
| Wage of a 72-rated player (€/week) | 18,000 | 7,000 | 9,000 | 7,000 | 6,000 |
| TV pot (€M) | 25 | 18 | 14 | 16 | 16 |
| Ticket price (€) | 30 | 15 | 20 | 15 | 12 |

Commercial income is halved for second-tier clubs. Championship clubs that played in the Premier League last season (West Ham, Wolves, Burnley) get a **€45M parachute payment**.

**Top 5 per second tier**

| Championship | LaLiga 2 | 2. Bundesliga | Serie B | Ligue 2 |
|---|---|---|---|---|
| 83.7 Bowen (West Ham) | 82.1 S. Arribas (Almería) | 78.7 Zoma (Nürnberg) | 75.9 Pohjanpalo (Palermo) | 77.6 Davitashvili (St-Étienne) |
| 81.2 Engels (West Ham) | 76.7 Asprilla (Girona) | 78.1 Eriksen (Wolfsburg) | 75.7 Vavassori (Palermo) | 77.1 Boakye (St-Étienne) |
| 80.4 Fer López (Wolves) | 74.2 Carracedo (Córdoba) | 78.0 Reese (Wolfsburg) | 75.2 Strefezza (Palermo) | 76.8 P. M. Fall (Metz) |
| 80.3 E. Álvarez (West Ham) | 73.2 Escandell (Oviedo) | 75.8 Markhiev (Nürnberg) | 74.8 Tørset Johnsen (Palermo) | 75.8 Y. Fofana (Reims) |
| 80.1 Azaz (Southampton) | 72.7 Javi Muñoz (Almería) | 75.7 Żukowski (Magdeburg) | 74.6 Bani (Palermo) | 75.7 Breum (St-Étienne) |

**Team strength** (average of each club's best 11 overalls)

| League | Strongest | Median | Weakest |
|---|---|---|---|
| Championship | 77.8 West Ham | 71.2 | 67.2 Lincoln |
| LaLiga 2 | 71.9 Almería | 66.5 | 62.7 Eldense |
| 2. Bundesliga | 72.9 Wolfsburg | 66.4 | 63.9 Osnabrück |
| Serie B | 73.5 Palermo | 66.5 | 63.9 Empoli |
| Ligue 2 | 72.5 Saint-Étienne | 65.5 | 63.6 Sochaux |

For comparison, the weakest top-flight sides are 76.4 (Coventry), 69.1 (Málaga), 70.4 (Paderborn), 71.4 (Lecce) and 68.7 (Troyes). The best second-tier sides overlap them a little, which suits promotion races.

**Money** (yearly revenue, €M: min / median / max; median wage-to-revenue ratio)

| League | Revenue | Wages / revenue |
|---|---|---|
| Championship | 18 / 29 / 122 (West Ham, with parachute) | 65% |
| LaLiga 2 | 5 / 9 / 16 | 59% |
| 2. Bundesliga | 8 / 12 / 27 | 64% |
| Serie B | 6 / 10 / 16 | 66% |
| Ligue 2 | 5 / 6 / 19 | 80% |

**File:** `public/data/world-next.json` is **6.82 MB**: 10 leagues, 198 clubs, 5,456 players, 3,758 fixtures (1,496 played). Because the second tiers start and end at different times, `seasonStart` moves to 2026-08-07 (2. Bundesliga) and `seasonEnd` to 2027-06-06 (LaLiga 2).

**Tests:** 6 new tests cover second-tier metadata, the empty `europe`/`relegation` lists, points deductions, club-level stat files keyed by club (they were previously all collapsing onto id 0), the tier-2 level ordering, and the revenue ranges including parachutes.

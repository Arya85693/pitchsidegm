# Phase 7: Development and Personalities Report

**Date:** 10 December 2026
**Result:** Done. Players grow, peak, decline, retire and are replaced by academy graduates. Over 20 simulated seasons the world keeps a realistic shape. Morale now reacts to playing time, and unhappy ambitious players become "unsettled", which Phase 9 will turn into transfer requests. All tests pass.

**Changed since:** youth academies are rated from real records and real academy players are in the game ([Phase 15](Phase%2015%20-%20Ratings%2C%20Youth%2C%20Injuries%20and%20Transfer%20Realism%20Report.md)); training intensity and a development focus per player were added ([Phase 16](Phase%2016%20-%20Managers%2C%20Boards%20and%20the%20Dressing%20Room%20Report.md)).

Until this phase, a save was frozen in time: every player kept the ratings from the real-data snapshot forever. A GM game needs time to matter. Young players should get better, stars should fade, and the squad you build in year one should look different by year five. This phase adds that, and keeps it under control so the world doesn't drift into nonsense.

---

## 1. What was built

| File | What it is |
|---|---|
| `src/engine/development.ts` | The summer between seasons: growth and decline, potential, value, retirements, squad trimming, youth intake, pre-season news |
| `src/engine/value.ts` | The market value formula, fitted to the real values in the snapshot |
| `src/engine/morale.ts` | Morale from playing time, and the "unsettled" status |
| `src/engine/development.test.ts` | 12 tests: age curve, growth rules, attribute changes, value model, a full summer, reproducibility |
| `src/engine/morale.test.ts` | 3 tests: benched regulars, drift back to content, unsettling and settling |
| `src/engine/types.ts` | `Player` gained `history` (overall, potential and value per season), `retired` and `leftFor` |
| `src/engine/season.ts` | `endSeason` now runs the summer; renewed contracts for players 31+ are one year, not two; every match updates playing-time morale |
| `src/ui/screens/Player.tsx` | Career progression chart and table, personality tags, retired/moved-abroad status |
| `src/game/GameContext.tsx` | Bug fix: the worker now starts on first use (see section 9) |
| `scripts/sim-careers.ts` | Runs many seasons and prints a census of the player population each summer |
| `scripts/make-test-save.ts` | Builds a `.pitchside` save that is already N seasons in, for testing |
| `scripts/ui-career.ts` | Imports that save into the real app in Edge and screenshots the career screens |
| `scripts/morale-check.ts` | Plays one real season and prints the morale spread and the unsettled players |
| `public/favicon.svg` | Tab icon (it was the last 404 in the UI tests) |

---

## 2. When development happens

Football careers move in steps between seasons, not every day, so development runs **once a year, in the summer**. `endSeason()` (in `season.ts`) records the final tables and champions and then calls `developWorld()`. The summer runs in this order:

1. **Record history.** Every active player gets a row in `player.history`: season, club, overall, potential and value at the end of that season. The career chart is drawn from these rows.
2. **Departures.** Old players may retire, or move to a league the game doesn't cover (section 5).
3. **Development.** Everyone else's attributes move (section 3), then their potential and value are recalculated.
4. **Squad trimming.** Computer-run clubs with more than 28 players release the ones they least want (section 6).
5. **Youth intake.** Every club promotes one or two academy graduates, more if the squad is short (section 7).
6. **News.** A pre-season report for your club, an academy item, and retirement stories (section 8).

All randomness comes from one generator seeded with `hashSeed(save seed, "summer", season)`. The same save always develops the same way, and a test checks this.

Ages are measured on **1 July** after the season ends (`summerDate()`), which is when football treats a player as a year older.

---

## 3. How a player develops

### The age curve
The core is a table of how much a typical player's overall changes in one year at each age (`DEVELOPMENT_TUNING.ageCurve`):

| Age | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 | 26 | 27 | 28 | 29 | 30 | 31 | 32 | 33 | 34 | 35 | 36 | 37+ |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Change | +6 | +5.5 | +4.8 | +4.2 | +3.5 | +2.8 | +2.1 | +1.5 | +1.0 | +0.5 | +0.2 | 0 | −0.3 | −0.7 | −1.1 | −1.6 | −2.1 | −2.7 | −3.3 | −4.0 | −4.7 | −5.5 |

This is the common shape in football research: fast growth in the late teens, a peak around 27, and a decline that speeds up after 30.

**Goalkeepers age differently.** They mature later and last longer, so `curveAge()` reads the curve about three years younger for keepers aged 24 and over. A 33-year-old keeper develops like a 30-year-old outfielder.

### What changes the expected amount (`plannedChange`)
Starting from the curve value:

- **Professionalism** (1–20): each point above or below 10 adds or removes 0.12 a year. A model professional (18) gains about 1 point a year more than an average player; a lazy one (3) loses about 0.8.
- **Minutes**, for players aged 23 and under: playing at least half the league minutes adds 1.0. Players aged 20–23 who play under 10% lose 0.8. (Teenagers aren't punished, because in real life they develop in academy and youth matches.)
- **Form** (as first built: an average match rating of 7.0 or more added 0.5, under 6.3 took 0.5 away). Later replaced by the season he had, measured against players of his position and rating and added after the brakes below, so it counts at any age; see "The season he had" in [How the World Works](How%20the%20World%20Works.md).

If the total is positive, two brakes apply:

- **Room to grow.** Growth runs at full speed while the player is 4 or more points below their potential, then slows in proportion. A player who has reached their potential stops growing.
- **The elite brake** (`eliteFactor`). Growth runs at full speed up to 76 overall, half speed at 87 and a tenth of normal speed in the 90s. Without this, the best teenagers in the real data (Lamine Yamal starts at 89) reached 99 within three seasons and stayed there. Real football has only a handful of players at that level at any time.

Declines are never braked: a 34-year-old declines whatever their potential says.

Finally, **luck** is added: a random amount with a spread of 1.8 points for players aged 23 or under (young careers are unpredictable) and 1.0 for older players.

### Turning one number into 13 attributes (`applyChange`)
The planned change is for overall, but players are made of attributes. Each attribute moves by `change × shape + a little noise`. The shape differs between growing and declining (`ATTR_SHAPE`):

| Attribute | When growing | When declining |
|---|---|---|
| Pace | 1.1 | **1.7** (goes first) |
| Stamina | 1.1 | 1.4 |
| Strength | 1.3 (young players fill out) | 0.8 |
| Dribbling | 1.0 | 1.2 |
| Vision | 1.0 | **0.4** (ages well) |
| Positioning | 1.0 | **0.4** (reading the game improves with experience) |
| Passing | 1.0 | 0.5 |

That is why an ageing winger loses value faster than an ageing playmaker: his game depends on pace. After the shaped change, one final nudge to all attributes puts the overall on target, so the shape decides *which* attributes move, not *how much* the overall moves.

Outfield players' goalkeeping never improves. It would be meaningless and would inflate their rating in goal.

### Potential (`reestimatePotential`)
Potential is the scouts' estimate of a ceiling, so it mostly holds from year to year, with a little noise (more for players 21 and under):

- **From 24** it is pulled towards the current overall: 20% of the gap at 24, 40% at 25, 60% at 26, 80% at 27. From 28 it simply equals overall.
- **Breakouts.** A player 23 or under who has already reached their ceiling gets it raised by part of the growth still typical for their age.
- It is never below overall.

An earlier version blended the old potential with "what the age suggests" every year. That pulled ceilings down so fast that good 23-year-olds stopped growing: Florian Wirtz went 84 → 82 between 23 and 26. The current rule fixed that.

---

## 4. Market value (`value.ts`)

Values have to change when ratings change, so the game needs its own formula. It was **fitted to the real market values of the 2,452 valued players in the snapshot** (least squares on the logarithm of value):

```
ln(value) = 2.615
          + 0.1760 × overall
          + 0.0173 × (age − 27)²
          − 0.4769 × max(0, age − 29)
          + 0.0315 × (potential − overall)
```

It explains about **91% (R² = 0.910)** of the variation in log value. These are the final coefficients, refitted with `scripts/fit-values.ts` after Phase 1 stretched the top of the rating scale; the first fit (0.814 + 0.2027 × overall …, R² 0.917) belonged to the unstretched ratings. In plain words:

- Every 5 overall points multiply value by about 2.4.
- Youth carries a premium (the squared age term).
- After 29, value falls by about 37% a year on top of any rating decline.
- Room to grow adds a little.

Examples from the final formula: Lamine Yamal (91, age 19, real value €209M) comes out at about €250M before the cap, and Kylian Mbappé (92, age 27, €121M) at about €200M, so their real values pull them down through the premium rule below.

Values are **softly capped** near €250M with `tanh`, so nobody reaches absurd figures, and are rounded to believable steps (€50K under €1M, €0.5M above).

**Keeping some of the real value.** Real players are often worth more or less than their rating suggests, because of fame, league or shirt sales. `revalue()` keeps the square root of each player's "premium" (real value ÷ formula value) each summer. A player worth twice the formula keeps about 1.41× after one year, 1.19× after two, and so on. Real-world fame fades and the game's own judgement takes over.

The stored value ignores contract length. Phase 9's asking prices will apply `contractFactor()` on top: 1.0 with 2 or more years left, 0.75 with one year, 0.45 when the contract is about to run out.

---

## 5. Retirement and moving abroad

`leaves()` decides whether a player leaves the game this summer, and why (`player.leftFor` is `"retirement"` or `"abroad"`):

- **Old players.** From 32, a player whose contract is up (or who has no club) may stop: 5% at 32, 10% at 33, 20% at 34, 35% at 35, 50% at 36, 70% at 37, 85% at 38+ (softened in Phase 9 from 10/20/35/50/65/80/90%, because once transfers arrived the game kept too few players over 33). From 35 they may also stop with a year still left on their deal (at half the chance). Stars (82+) are half as likely to stop; weak players (under 65) more likely.
- **Still good, not yet 35.** Most real players in their early thirties don't retire; they move to MLS, Saudi Arabia, Turkey and so on. So when a player rated 70+ aged 34 or under leaves, it is "abroad" three times out of four.
- **Unsigned free agents.** A player who spent a whole season without a club leaves with a 60% chance each summer: retirement if 33+, otherwise abroad.

Departed players are **not deleted**. They keep their stats and history, so their player pages still work, showing "Retired in 2027/2028" or "Moved abroad in …". They are left out of scouting. Contracts for players aged 31+ are now renewed for one year instead of two (until Phase 9 adds real negotiations), so veterans come up for a retirement decision more often.

---

## 6. Squad trimming

Without transfers (Phase 9), squads would only grow: graduates come in every year and only retirements go out. So **computer-run clubs with more than 28 players release the ones they least want** until they are back to 28. They are released to free agency, so you can sign them.

"Least wanted" uses `keepScore`: overall, plus 35% of the remaining growth for players aged 21 and under, minus 1.5 per year over 31 (softened in Phase 9 from 2 per year over 30, for the same reason). A promising 19-year-old is kept over a declining 33-year-old of the same rating.

**Your squad is never trimmed.** Who leaves your club is your decision.

---

## 7. The youth intake

Every club promotes **one or two academy graduates each summer**, more if the squad would otherwise be under 24 players (at most 32). Each graduate is built from the world's own data, so no extra data files are needed:

- **Position.** The intake fills the squad's biggest gap against a target of 3 keepers, 8 defenders, 8 midfielders and 5 attackers.
- **Attributes.** For each position, the game measures how real players at that position differ from their overall on each attribute (`positionProfiles`). Real strikers' finishing is well above their overall, and their tackling well below. A graduate gets a target overall plus that profile plus noise, then a correction so the overall lands exactly on target.
- **Ability.** Better clubs run better academies. Club reputation 40–100 maps to a starting overall of about 50–62.
- **Potential.**
  - 7% are top prospects (potential around 88).
  - 20% are good (around 82).
  - 35% are solid (around 76).
  - The rest are squad players (around 69).
  - Reputation adds up to 5 more, and potential is always at least 8 above the current overall.
- **Name and nationality.** 72% come from the club's own country; the rest match the mix of nationalities in its league. Names are built from first names and surnames of real players of that nationality in the world, and a check avoids duplicates.
- **The rest.**
  - Ages are 17 or 18 and heights are realistic for the position.
  - Graduates are slightly more loyal than average (they grew up at the club).
  - Each gets a three-year contract on a youth wage, a free shirt number from 30 up, and `academy: true`, `generated: true`.

The academy flag matters later: in Phase 9's relegation exodus, academy products are the players most likely to stay.

---

## 8. Personality and morale

### Personality
Every player has three hidden traits from 1 to 20: **loyalty**, **ambition** and **professionalism**. This phase uses professionalism (development) and ambition (morale). The player page doesn't show the numbers. It shows what a coach would say: "Model professional" (16+), "Lax in training" (5 or less), "Fiercely loyal", "Mercenary streak", "Hungry for trophies", "Content where they are", or "Steady character" if nothing stands out.

### Morale from playing time (`morale.ts`)
Results already moved the morale of players who played (+3 win, −3 loss, +2 for a rating of 8+). This phase adds the other half, after every match, for both squads:

- The **13 best fit players** in a squad expect to play. If one of them doesn't feature at all, morale drops by 0.5 + ambition/20 (0.55 to 1.5 a match).
- Everyone else **drifts one point back towards 60** (content) each match. A good or bad run moves morale for a while, not forever.
- A player whose morale is **25 or lower with ambition 12+ becomes "unsettled"**. They settle again once morale climbs above 45.

**Tuning.** The first version had no drift for players who featured. After one real season, 199 players were below 20 morale and 159 were unsettled, which is far too many. Morale was effectively a random walk that only went down at struggling clubs. With the drift and a halved bench penalty, one real season ends with 25 unsettled players (about 1% of the world). They are mostly good players stuck behind better ones, such as Ezri Konsa at Arsenal or Takefusa Kubo at Real Sociedad. That is the population Phase 9 will turn into transfer requests.

---

## 9. A bug found on the way: opening a page directly after a refresh

The UI test for this phase imports a two-season save and then opens player pages by URL. Opening `/player/p209405` directly sent the browser back to the title screen.

**Cause.** The game engine runs in a Web Worker created by `GameProvider` inside a React effect. React runs **child effects before parent effects**, so on a fresh page load the `RequireSave` guard (a child) asked to load the last save before the provider (the parent) had created the worker. The request failed with "The game engine is still starting". The guard treated that as "no save" and redirected home.

**Fix.** The worker is now created on first use (`getWorker()` inside `run`), so whichever component asks first starts it. It is never terminated by hand, because the provider lives as long as the page. That also avoids React's development double-mount killing a worker mid-request.

---

## 10. Results

### Does the world stay realistic over 20 seasons?
`npx tsx scripts/sim-careers.ts 20` plays 20 seasons on the real data with the fast stand-in simulator; development depends on minutes and ratings, not exact scores. These are the **final numbers**: they include everything later phases added (transfers, signings from abroad, finances, cups). Census of clubbed players each summer:

| Season | Players | Best | Top 10% | Median | 80+ | Mean age | U21 | 33+ |
|---|---|---|---|---|---|---|---|---|
| 2026/27 (real start) | 2,549 | 92 | 83 | 73 | 528 | 25.4 | 536 | 199 |
| 2028/29 | 2,411 | 95 | 84 | 74 | 602 | 25.1 | 528 | 102 |
| 2031/32 | 2,378 | 97 | 84 | 73 | 584 | 25.0 | 728 | 108 |
| 2036/37 | 2,444 | 96 | 83 | 74 | 529 | 25.0 | 721 | 176 |
| 2041/42 | 2,508 | 94 | 83 | 74 | 587 | 24.6 | 770 | 112 |
| 2046/47 | 2,521 | 95 | 84 | 75 | 675 | 24.9 | 711 | 136 |

**What the numbers show:**
- **The population is steady.** The number of players stays between about 2,370 and 2,550, and the median between 73 and 75.
- **The top end is realistic.** The best player is 92–97, never a crowd of 99s, and the top 10% holds at 83–84 for 20 years.
- **Not perfect:**
  - The 80+ group creeps up slowly (528 at the start, 675 after 20 years): about 1% a year of rating inflation.
  - The under-21 group settles higher than in real squads (about 700–770, against 536 at the start), because graduates stay on.
  - The 33+ group swings between about 76 and 191 (199 at the start). Real top leagues have about 175, so the game runs a little young.

(An earlier version of this table, made before Phase 1 stretched the ratings and before Phase 9, had a median of 70–73 and 300–405 players rated 80+.)

### Watching real players
The same run follows some famous players:
- Lamine Yamal: 91 at 19, 92 at 21, 90–92 through his twenties, then 85 at 35 and 81 at 36; retired at about 37. Valued at €135–218M at his peak.
- Erling Haaland: 91 at 26, 90 at 30, 77 at 36, then gone.
- Kylian Mbappé: 92 at 27, 93 at 28, 88 at 31, 87 at 32, then gone.
- Harry Kane: 92 at 33, 90 at 34, 84 at 36, then retired.
- Florian Wirtz: 88 at 23, 89 at 24, holding in the high 80s, 82 at 33, then gone.

That is a believable set of careers. Exact numbers differ between saves because of luck.

### Tests
`npx vitest run`: **53 passed** across ratings, season, scouting, development and morale. (The full suite now shows 64, because the Phase 2 match-engine tests have arrived.) The development tests check:
- The age curve's shape and the elite brake.
- No growth without room; professionalism and minutes help; veterans always decline.
- `applyChange` lands within 1 point of the requested overall.
- Outfielders' goalkeeping never improves, and potential is never below overall (and equals it from 28).
- The value model rises with overall, falls after the prime and respects the cap.
- A full summer on a test world records history, retires only veterans or free agents, creates valid graduates and leaves every squad with at least 24 players.
- The same seed gives the same summer.

### In the app
`scripts/make-test-save.ts` built a save two seasons in, using the real match engine (about 20 seconds a season in Node). `scripts/ui-career.ts` imported it into the production build in Edge, with no page errors:
- **David Raya:** the progression panel shows 83 → 82 → 80 with potential and value, and the value falls from €25.9M to €8.5M as he ages.
- **Virgil van Dijk:** marked "Retired in 2027/2028", with a "Fiercely loyal" tag.
- **News:** the pre-season report lists who improved and who slipped at your club, academy graduates are announced, and notable retirements and moves abroad get their own stories.

---

## 11. Decisions and trade-offs

- **Yearly, not daily, development.** It is simpler to reason about and test, and it matches how football talks about progress ("he kicked on this season"). A mid-season boost for young players getting big minutes could be added later.
- **Data-driven youth.** Graduates are built from the world's own position profiles and name pools instead of hand-made lists. They look like real players of their position and country, and no extra data needs maintaining.
- **Fame fades.** Real values carry information the ratings don't. Keeping it in full forever would make, say, an ageing star with a big name cost too much in year 10; dropping it on day one would throw away real information.
- **The user's squad is never touched.** Trimming, and in later phases selling, only happens at computer-run clubs.
- **Retired players are kept.** It costs some save size (a few hundred KB after many seasons), but their pages, records and history stay intact.

---

## 12. How to run the checks yourself

```
npx vitest run                                    # all tests
npx tsx scripts/sim-careers.ts 20                 # 20-season population census (about 30 s)
npx tsx scripts/sim-careers.ts 3 engine           # same with the real match engine (slower)
npx tsx scripts/morale-check.ts                   # morale spread after one real season
npx tsx scripts/make-test-save.ts out.pitchside 2 # a save two seasons in; import it from the title screen
```

## 13. What's next

Phase 8 (finances) gives clubs income and costs, so budgets depend on where they finish. Phase 9 (transfers) builds on this phase:
- Unsettled players hand in transfer requests.
- Ambition and loyalty decide who leaves after a relegation.
- Released players get signed by other clubs.
- Asking prices use the value model plus the contract factor.

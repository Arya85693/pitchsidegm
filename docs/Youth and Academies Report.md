# Youth and Academies Report

**Your request:** start the careers update with youth supply and real youth academies.

**Short answer:**
- Every club now has an academy: a youth squad of 15- to 20-year-olds outside the first team.
- Each academy is rated from real records: how many of today's top-flight players came through the club, and how good they are.
- You run your own academy from a new Academy screen. Computer clubs run theirs.
- Players now also leave the ten leagues during their careers, mostly to leagues abroad, at real rates by age. Veterans are kept, released and re-signed more like real ones.
- Over eight simulated seasons, the world keeps a steady supply of young players. Under-23s get 23–28% of top-flight minutes, against 28.8% in real football.

**A correction first.** The [Player Ratings Report](Player%20Ratings%20Report.md) said under-23 minutes fell from 27% to 5% over six seasons. Most of that came from the check, not the game.
- The quick test simulator used by `scripts/sim-aging.ts` played the first 11 players on each squad list. Anyone who joined after the start of the save was at the end of the list, so he never played.
- The check now picks each club's best XI first, as the real match engine does.
- With the fixed check, the game before this update gives under-23s 19% in the first season and about 16% after six, not 5%.
- The age-structure problems were real: too few players aged 21–27 after a few seasons, too many aged 28–33, and too few over 34.

---

## 1. What real football looks like

Sources:
- FotMob career histories of the players in the game: youth clubs, first senior clubs and dates;
- squads and minutes of the ten leagues, 2025/26.

| Measure | Real figure |
|---|---|
| Top-flight squad places held by the club's own academy products | 13.2% |
| Age when players first join one of the ten leagues' clubs | 16: 7%, 17: 17%, 18: 23%, 19: 17%, 20: 10%, 21: 7%, 22: 6%, 23: 5%, 24+: 10% |
| Joined by 19 / by 23 | 63% / 90% |
| Top-flight players by age, both tiers | 18: 182, 20: 344, 23: 466, 25: 433, 28: 353, 30: 215, 32: 153, 34: 98, 36: 49 |
| Average overall of top-flight players (top tenth) | 18: 57 (70), 19: 63 (76), 20: 66.5 (77), 21: 68.8 (79), 23: 71.5 (80) |
| Share of top-flight minutes, under-23s / 30+ / 33+ / 35+ | 28.8% / 23.5% / 8% / 3% |
| Players leaving the ten leagues each year | about 10%, about 520 players |

From the counts by age, the share of players still in the ten leagues a year later:

| Age | Still there a year later |
|---|---|
| 24–27 | 94% |
| 28–30 | 82% |
| 31–33 | 80% |
| 34–35 | 70% |
| 36+ | 51% |

These rates can't be read from the counts for younger players, because many more of them join each year than leave.

## 2. Academy ratings from real records

`pipeline/academy.py` credits every top-flight player to the club whose academy produced him:
- the last youth club he joined by 18;
- otherwise his first senior club, if he joined it by 19.

Some details:
- Club names in FotMob youth histories don't match the game's names ("Man Utd U18", "Real Madrid Castilla"). Names are matched using aliases learned from the same players' senior careers, taking the longest match.
- Reserve sides count as their parent club.
- A player who joined at 20 or later is not anyone's academy product.

Each graduate adds his overall above 65. The rating is 25 + 15 × ln(1 + (total + 10) / 8), which gives 37 for a club with no graduates and 83 for the best.

| Club | Rating | Graduates in the game, for example |
|---|---|---|
| Real Madrid | 83 | Valverde, Hakimi, Llorente, Nico Paz |
| Manchester City | 82 | Foden, Eric García, Aleix García, Nmecha |
| Chelsea | 82 | Guéhi, Reece James, Chalobah, Ampadu |
| Barcelona | 82 | Yamal, Cubarsí, Fermín López, Grimaldo |
| Liverpool | 76 | Alexander-Arnold, Quansah, Kelleher |
| Bayern München | 76 | Musiala, Pavlović, Stanišić |
| Lyon | 76 | Cherki, Barcola, Tolisso, Kalulu |
| Rennes | 76 | Dembélé, Doué |
| Arsenal | 75 | Saka, Gnabry, Emiliano Martínez |
| Manchester United | 75 | McTominay, Carreras, Rashford, Mainoo |
| Paris Saint-Germain | 75 | Rabiot, Nkunku, Zaïre-Emery, Maignan |
| Athletic Club | 74 | Unai Simón, Laporte, Sancet |

Average ratings by league:

| League | Average | Best |
|---|---|---|
| Ligue 1 | 62 | 76 |
| Premier League | 60 | 82 |
| Bundesliga | 60 | 76 |
| LaLiga | 58 | 83 |
| Serie A | 55 | 74 |
| Ligue 2 | 49 | 68 |
| Championship | 48 | 60 |
| 2. Bundesliga | 46 | 65 |
| LaLiga2 | 43 | 70 |
| Serie B | 41 | 57 |

Ligue 1 has the strongest academies on average, as in real football. Serie A and Serie B are the weakest, matching how few Italian clubs develop their own players.

1,435 top-flight players are credited to a club in the game. The rest came from academies outside the ten leagues.

## 3. How an academy works in the game

**Intake.** Every summer 2 to 5 prospects join at 15: 2 at an academy rated 35, one more for every 17 points.
- **Potential:** 46 + 0.36 × the academy rating, with a spread of 6. That is about 59 at the weakest academy and 77 at the best.
- Across the game about 4 prospects a year have a potential of 85 or more, and about 22 have 80 or more. The real game world has 116 players rated 85+, and about 14 players a year aged 21 or under with potential 85+, counting those signed from abroad.
- At 15 a prospect is about 30 points below his potential. Positions follow the shape of a squad, with fewer keepers.

**Development.** Prospects grow on the same age curve as first-team players. A better academy adds a little each year: +0.35 a year at a rating of 85.

**Computer-run academies, every summer:**
- **Promotion.** From 17 a prospect is promoted if he is within 2 of the club's 22nd-best player. From 19, also if he is within 6 and his potential is at least 4 above that line. At most 3 promotions a year, and no more than 3 keepers in a squad.
- **Release.** From 17 a prospect whose potential is 5 or more below the squad line is let go.
- **At 21** a prospect joins the first team if he is within 6 of the line. Otherwise he leaves.
- **Where released prospects go.** Those rated 55 or more become free agents, so smaller clubs can pick up big academies' cast-offs. The rest leave the game for lower divisions.
- **Size.** A youth squad holds at most 20. The least promising go first.
- **Promoted prospects** get a three-year contract and a shirt number.

**Your academy:**
- The new **Academy** screen lists your prospects with position, age, overall and a potential range. The range narrows as a prospect gets older.
- **Promote** moves a prospect into the first team, if the squad has room (32).
- **Release** lets him go: as a free agent if he is good enough for a second-tier squad, otherwise to the lower divisions.
- Only your 21-year-olds are decided for you: they join the squad if good enough, otherwise they leave. The news tells you.
- Each summer the news reports your new intake and names the one the coaches rate highest.

**Club pages** show each club's academy rating, a label and its real graduates in the game:

| Label | Rating |
|---|---|
| Elite | 78+ |
| Excellent | 68–77 |
| Good | 56–67 |
| Average | 46–55 |
| Basic | below 46 |

**New saves** start with full academies. Each age from 15 to 20 is filled as if it had come through the yearly intake and cut. Saves made before this update get academies when loaded, rated from club reputation, since older saves don't carry the real ratings.

## 4. Leaving the ten leagues

**Before this update** only about 135 players a year left the game: retirements and unsigned free agents. Real football loses about 520.

**Moves abroad.** Every summer a player at a computer club may move to a league outside the game.

| Age | Yearly chance, for a player at his league's median |
|---|---|
| 17 | 1% |
| 21 | 2.5% |
| 24 | 3.5% |
| 27 | 5% |
| 29 | 8% |
| 31 | 10% |
| 33 | 8% |
| 35 | 5% |

- Each point above the league median lowers the chance by 8%. Each point below raises it, up to three times as likely: a weak player drops to a lower division, a strong one stays.
- The age used is the retirement age: keepers three years younger, longevity counts half.
- The user's players never move this way. Neither do players on loan or players who joined in the last year.
- With time left on his contract, the selling club gets 50–80% of his value.
- The move shows in Done deals as a transfer "Abroad".

**Players signed from abroad** now come at real ages: 20 most often, rarely over 27. They used to be any age from 20 to 28. They come in at about the club's own level (−2 to +2 of the level it is looking for, up to 83), not slightly above it.

**Veterans:**
- **Retirement** for players out of contract: 4% at 32, 8% at 33, 15% at 34, 25% at 35, 38% at 36, 55% at 37 and 75% at 38. These were 5%, 10%, 20%, 35%, 50%, 70% and 85%.
- **Renewals.** Clubs renew a veteran who is one of their best 18 players, whatever his age. Players up to 34 still need to be in the best 20. Keepers and slow agers count as younger. Before, over-36s were never renewed.
- **Free agents.** Clubs now sign free agents up to 36, keepers and slow agers older. The limit was 34.
- **Squad trims** use the same retirement age.

## 5. Checks

`scripts/sim-aging.ts`, 8 seasons with the real squads. Each club's best XI plays.

**Flows each season**

| Season | Academy promotions | Signed from abroad (average age) | Left the game | Under-23 share of minutes |
|---|---|---|---|---|
| 1 | 494 | 102 (22.7) | 294 | 19.8% |
| 2 | 306 | 127 (22.7) | 321 | 25.2% |
| 3 | 320 | 181 (22.9) | 326 | 28.4% |
| 4 | 381 | 225 (22.6) | 338 | 27.9% |
| 5 | 459 | 249 (22.7) | 320 | 26.5% |
| 6 | 365 | 245 (23.0) | 308 | 25.3% |
| 7 | 380 | 271 (22.8) | 313 | 24.2% |
| 8 | 377 | 261 (23.2) | 302 | 22.6% |

"Left the game" counts players at a club at the start of the season. Free agents who leave are not in it.

**Still at a club a year later, by age**

| Age | Sim | Real | Retired / abroad / unattached in the sim |
|---|---|---|---|
| 17–20 | 97% | — | 0% / 1% / 2% |
| 21–23 | 95% | — | 0% / 2% / 3% |
| 24–27 | 91% | 94% | 0% / 4% / 5% |
| 28–30 | 87% | 82% | 0% / 7% / 6% |
| 31–33 | 76% | 80% | 2% / 11% / 11% |
| 34–35 | 60% | 70% | 11% / 11% / 18% |
| 36+ | 44% | 51% | 31% / 7% / 17% |

Before this work the 34–35 and 36+ rates were 55% and 21%.

**Players at clubs by age, top flight**

| Age | Start: count, average (top tenth) | After 8 seasons |
|---|---|---|
| 17–18 | 116, 55 (69) | 105, 60 (71) |
| 19–20 | 255, 64 (76) | 317, 67 (79) |
| 21–23 | 578, 70 (79) | 698, 71 (82) |
| 24–27 | 813, 74 (83) | 770, 76 (86) |
| 28–30 | 424, 74 (83) | 342, 76 (86) |
| 31–33 | 242, 73 (82) | 171, 74 (83) |
| 34+ | 121, 71 (79) | 36, 73 (80) |

Before this update, after six seasons: 21–23: 349, 24–27: 603, 28–30: 526, 31–33: 292, 34+: 50. The young and prime-age groups no longer shrink, and the 28–33 groups no longer swell.

**Minutes, seasons 4–8**

| Share of top-flight minutes | Sim | Real |
|---|---|---|
| Under-23s | 23–28% | 28.8% |
| 30+ | 20.0% | 23.5% |
| 33+ | 5.2% | 8% |
| 35+ | 1.6% | 3% |
| Keepers 30+ | 25.1% | 41.2% |
| Keepers 35+ | 4.3% | 8.8% |
| Regulars at 29 still regulars at 31 / 33 / 35 | 49% / 21% / 9% | 58% / 32% / 14% |

**What is still off:**
- **Ratings creep up.** The top tenth of 24–30-year-olds rises from 83 to 86 in eight seasons. Second-tier averages rise 4–6 points. The game before this update did the same: second-tier 24–27-year-olds went from 65 to 69 in six seasons.
  - **It is not the aging curve.** Each player's yearly change is about right: +5.1 at 18, +3.0 at 20, +1.1 at 23, +0.4 at 24, −0.2 at 26, −0.6 at 28, −1.2 at 30, −2.1 at 33, −3.1 at 36. Prime-age players hold level, as they should.
  - **It comes from who leaves and who arrives.** The average overall at clubs still rises about 0.4 a year. The players who leave are mostly the weaker ones: released, unsigned, or dropping to a lower division. Clubs replace them at the level they are looking for.
  - Fixing this is the next item of the careers update.
- **Veterans still fade a little early.** Over-33s get 5.2% of minutes, against 8% real. Too many 31–35-year-olds are released and not re-signed, because the players around them keep getting better (the point above). Keepers are better than before (25% of keeper minutes at 30+, from 22%) but still well short of the real 41%.
- **Signings from abroad climb** from about 100 to about 260 a season. Squads also settle about 2 players smaller than the real ones at the start, so clubs have more places to fill. This should be watched once the rating creep is fixed.

**Save size:** about 2,200 prospects add 1.5 MB to a save (0.15 MB compressed).

**Tests:**
- Pipeline tests: 85 pass, including credit rules and ratings for academies.
- Game tests: 157 pass, including academies, prospects, promotions, releases, the user's actions and moves abroad.
- The type check and the build pass.
- A browser check (`scripts/ui-academy.ts`) passes: the Academy screen, promote and release, the club page panel, and Barcelona's elite academy with Yamal.

## 6. Files

| File | What changed |
|---|---|
| `pipeline/academy.py` | New: credits each player to his academy, rates academies. |
| `pipeline/parse.py`, `pipeline/build_world.py` | Youth and senior career histories kept; academy ratings and graduates written to each club. |
| `src/engine/academy.ts` | New: intake, development, promotion, release, new-save academies, the user's actions. |
| `src/engine/development.ts` | Moves abroad, retirement chances, squad top-ups from the academy. |
| `src/engine/transfers/ai.ts`, `market.ts` | Import ages and level, free agents up to 36, veteran renewals. |
| `src/ui/screens/Academy.tsx` | New: the Academy screen and the club-page academy panel. |
| `scripts/sim-aging.ts` | Best XI plays; flows, age structure, and who leaves at each age. |

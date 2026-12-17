# January Transfers and Surprise Seasons Report

**Date:** 10 December 2026

**Result:** Done.

**Changed since:** the January table in section 3 now describes computer clubs only; your own January bids pay a premium instead of getting a flat no ([Phase 17](Phase%2017%20-%20Transfers%2C%20Scouting%20and%20Squad%20Rules%20Report.md)). The club spirit swing is about ±1.5% (was 2%, `spiritSd`), because the manager carries part of it ([Phase 16](Phase%2016%20-%20Managers%2C%20Boards%20and%20the%20Dressing%20Room%20Report.md)).
- January sales now follow real windows from 2003 to 2026: who sells, how often, and to whom.
- Transfer windows can now go well or badly in ways a squad's ratings don't show. Each signing settles in better or worse than his rating, and part of that is shared by the club's whole window. That lets a well-recruited side climb towards Europe, and a badly-recruited big club slide into a relegation fight.

- In 6 simulated seasons, tables now stray from squad value about as often as real ones, and the surprises follow the windows:
  - clubs with a good window (top 20%) finished 8+ places above their squad-value rank 8.1% of the time, and never 8+ below it;
  - clubs with a poor window (bottom 20%) finished 8+ places below it 7.3% of the time.
- Results include Man United finishing 18th with the 5th-most valuable squad, Chelsea 15th with the 3rd after a poor window, and Racing Santander 3rd with the 14th after a good one.
- All 134 tests pass, and the type check is clean.

---

## 1. Data used

| Source | What it gave | Years |
|---|---|---|
| Transfermarkt export (`transfermarkt-datasets`) | Every recorded transfer with its date, fee and value; every league match with both clubs' positions that day; every appearance with minutes; player values over time | 2012/13 – 2025/26 |
| Transfermarkt scrape (`ewenme/transfers`) | Transfers by window with fees | 2002/03 – 2022/23 |
| football-data.co.uk | Every top-five-league result, used to rebuild the table on any date | 2002/03 – 2025/26 |

**Definitions:**
- A **regular** has played at least half of his club's possible league minutes so far that season.
- A **top-3 player** is one of the three most valuable players in his club's squad.
- A **bigger buyer** has a squad worth at least 25% more than the seller's.

**Limits:**
- Deals with undisclosed fees are missing from the 2012–2026 data, so the real counts are slightly low.
- Fees and volumes have grown, so the game is compared with the modern market (Januaries 2023–2026).

The analysis scripts stayed outside the repo, in the session scratchpad: `jan/analyse.py`, `jan/older.py`, `jan/surprises.py`, `jan-audit.ts` and `surprise-audit.ts`.

---

## 2. January: what really happens

Paid January sales by top-five-league clubs, grouped by the seller's league position on the day:

| Position | Regulars sold per 100 clubs (2013–26 / 2023–26) | Top-3 players sold per 100 clubs (2013–26 / 2023–26) | Buyer clearly bigger |
|---|---|---|---|
| 1st–4th | 3.6 / 3.8 | 1.1 / 2.5 | 7 of 10 |
| 5th–7th | 14.3 / 16.7 | 6.7 / 6.7 | 17 of 28 |
| Mid-table | 11.4 / 16.2 | 5.9 / 6.9 | 38 of 50 |
| 4th–6th from bottom | 11.4 / 20.0 | 5.2 / 8.3 | 14 of 20 |
| Bottom 3 | 15.6 / 43.1 | 7.1 / 18.2 | 25 of 31 |

- **Share of the year's deals:** January holds about 12% of the year's €10M+ sales. Recent Januaries had 74 paid sales out of top-five-league clubs (2025 and 2026), 23–26 of them for €10M+.
- **Top-four clubs almost never sell a star mid-season.** In 14 seasons across five leagues it happened 3 times, each time to the elite: Coutinho to Barcelona (€135M), Kvaratskhelia to PSG (€80M), Marmoush to Man City (€75M). Their other January sales were squad players (Weigl, Demme, Trippier). 2003–2012 shows the same pattern (Robbie Keane, Wayne Bridge, Sissoko).
- **Everyone else sells regulars to clearly bigger clubs:** Jorginho, Cuadrado, Aubameyang, Van Dijk.
- **Expiring contracts are a real reason** to sell in January: Eriksen and Alexis Sánchez were both sold with six months left.
- **Relegation-zone clubs sell the most**, often their best player: Anthony Gordon, En-Nesyri, Strand Larsen.
- **No January premium:** the typical fee is about 1.0× value, and about 1.1× for a club's top-3 players.

## 3. January: what the game does now

The old rule ("no first-team player is sold in January") was replaced in `policy.ts`:

| Rule | Setting |
|---|---|
| First team now includes anyone who has played half the league minutes | `regularShare` 0.5 |
| Clubs outside the top four: willing to discuss a first-team player mid-season | `winterOpenChance` 0.3 per player per season |
| ...a club in the relegation places | `winterZoneChance` 0.7 |
| Buyer needs a bigger reputation for a starter in January (European clubs) | `winterStarterGap` 3 (`winterEuropeanStarterGap` 5) |
| Top-four clubs: a squad regular only to an equal or bigger club, in 30% of cases | `winterTop4Chance` 0.3 |
| Top-four clubs: a top-3 star only to the elite (reputation 87+), if ambitious, in 10% of seasons | `eliteRep`, `januaryStarChance` 0.1 |
| Outside the top four: a regular with six months left can go to an equal or bigger club | `expiringSaleChance` 0.35 |
| Doomed clubs (6+ points from safety after 17 games): good players ask to leave | unchanged |

Measured over 8 simulated Januaries with the final code (`jan-audit.ts`, seeds 5–12), compared with real Januaries 2023–2026:

| Position | Regulars per 100 clubs (real / game) | Top-3 per 100 clubs (real / game) |
|---|---|---|
| 1st–4th | 3.8 / 4.4 | 2.5 / 1.2 |
| 5th–7th | 16.7 / 15.0 | 6.7 / 6.7 |
| Mid-table | 16.2 / 13.3 | 6.9 / 4.0 |
| 4th–6th from bottom | 20.0 / 13.3 | 8.3 / 4.2 |
| Bottom 3 | 43.1 / 35.0 | 18.2 / 6.7 |

- **Volume:** about 64 paid January sales per season, 17 of them for €10M+. Real recent Januaries had 74, with 23–26 for €10M+; the 2013–2026 average was 35 and 11.
- **Buyers:** 77% of regulars go to a clearly bigger club (real: 73% over 2013–26, 80% over 2023–26). Top-four clubs' stars went only to the elite.
- **Still short:** relegation-zone clubs selling their very best player (6.7 per 100 against 18.2). Doomed clubs' transfer requests cover part of that; it could be raised later.

---

## 4. Surprise seasons: what really happens

Two measures, both over the top five leagues.

**Year to year (2003/04 – 2025/26, 1,916 club seasons of clubs that stayed up):**
- A club moved 8 or more places up in 3.9% of seasons and 8 or more down in 7.1%.
- 28 clubs fell from the top 6 to the bottom 5 within a year (4.1% of top-6 finishes): Newcastle 2012/13 (5th → 16th), Schalke 2018/19 (2nd → 14th), Monaco 2018/19 (2nd → 17th), Tottenham 2024/25 (5th → 17th), Girona 2024/25 (3rd → 17th).
- 40 clubs rose from the bottom 7 to the top 6: Montpellier 2011/12 (14th → champions), Leicester 2015/16 (14th → champions), Stuttgart 2023/24 (16th → 2nd), Brest 2023/24 (14th → 3rd), Man United 2025/26 (15th → 3rd).
- Promoted clubs (330):
  - 5.5% finished in the top 7 (Sunderland 2025/26 7th, Wolves 2018/19 7th, RB Leipzig 2016/17 2nd);
  - 17% finished in the top half;
  - 38% went straight back down.

**Against squad value (2012/13 – 2025/26, 1,337 club seasons):** each club's squad-value rank on 1 September against its final position.

| | Real |
|---|---|
| Spread (standard deviation) of value rank − finish | 4.28 places |
| 8+ places above / below value rank | 4.6% / 5.1% |
| 10+ places above / below | 2.2% / 1.4% |
| Top-6 squad by value finishing in the bottom 5 | 2.2% |
| Bottom-7 squad by value finishing in the top 7 | 5.8% |

- **Biggest overachievers:**
  - Leicester 2015/16 (19th most valuable → champions);
  - Brighton 2022/23 (19th → 6th);
  - Brest 2023/24 (15th → 3rd);
  - Sunderland 2025/26 (19th → 7th, with 73% of their league minutes played by summer signings).
- **Biggest underachievers:**
  - Monaco 2018/19 (2nd → 17th);
  - Wolfsburg 2016/17 (4th → 16th);
  - Man United 2024/25 (4th → 15th);
  - Tottenham 2024/25 (5th → 17th).
- **Recruitment matters:** clubs whose summer signings played the most (37% of minutes on average) beat their value rank by 8+ places in 6.7% of seasons, against 3.6% for clubs that barely changed (7%). They fell 8+ below it less often (4.0% against 6.1%).

A squad's value is not the whole story. How well a window's signings work out is a large part of what's missing.

## 5. Surprise seasons: what the game does now

**Before:** tables followed squad value too closely.
- The spread was 3.56 places.
- Big squads rarely collapsed (1.1% of top-6 squads finished in the bottom 5).
- 8+ place shocks happened about half as often as in reality.
- A transfer window could only change a team through its players' visible ratings.

**Now** (`settling.ts`):

1. **Every signing gets a hidden fit** at his new club for the rest of the season: transfers, free agents, imports, loans, and the real 2026 summer signings when a save starts. In matches, his attributes are multiplied by (1 + fit).
   - The fit has a spread of 7% (`signingSd`), capped at ±12%. A flop plays like a player about 5 points worse; a hit, 5 points better.
   - **Half of the fit is shared by the club's whole window** (`windowShare` 0.5). A club's recruitment in one window is sharp or poor as a whole, which is how a promoted side reaches Europe or a big club sinks.
2. **Club spirit:** a smaller club-wide swing per season, with a 2% spread (`spiritSd`). This covers the manager, the dressing room and luck, as with Leicester's 14% turnover title.
3. **Both are hidden.** After five league games the player page says how a signing is settling: "Has hit the ground running", "Has settled in well", "Settling in as expected", "Taking time to settle" or "Struggling to adapt".
4. **News:** on 20 November and 20 February the news centre reports surprises 7+ places off their squad-value rank, naming the signing behind it. Examples from a test save:
   - *"Ipswich's recruitment is paying off: 4th in the Premier League"*
   - *"Man United in a relegation battle: questions over the club's signings"*

   Your league gets up to three stories; each other league gets only its biggest surprise.

**Measured over 6 simulated seasons (`surprise-audit.ts`, seeds 1–6):**

| | Real | Game before | Game now |
|---|---|---|---|
| Spread of value rank − finish | 4.28 | 3.56 | 3.93 |
| 8+ above / below value rank | 4.6% / 5.1% | 2.6% / 2.8% | 3.6% / 4.0% |
| 10+ above / below | 2.2% / 1.4% | 1.0% / 0.9% | 1.4% / 1.4% |
| Top-6 squad finishing in the bottom 5 | 2.2% | 1.1% | 2.8% |
| Bottom-7 squad finishing in the top 7 | 5.8% | 3.8% | 9.5% |

The game's spread stays a little below the real one on purpose. A real squad's value is only a rough guide to how good it is, which adds spread the game doesn't have.

Small squads now reach the top 7 a little too often (9.5% against 5.8%). It is worth watching over longer saves.

**The window decides it.** Clubs grouped by their hidden window quality, in the same 6 seasons:

| Window | Clubs | Average places vs value rank | 8+ above | 8+ below |
|---|---|---|---|---|
| Good (top 20%) | 124 | +1.6 | 8.1% | 0% |
| Average | 342 | −0.2 | 2.6% | 4.4% |
| Poor (bottom 20%) | 110 | −1.4 | 1.8% | 7.3% |

Your own club's signings get the same hidden fit, so your windows can go either way too.

---

## 6. Files

| File | Change |
|---|---|
| `src/engine/transfers/policy.ts` | January rules; `MarketContext` gained `top4`, `zone` and `played`; `isRegular` |
| `src/engine/settling.ts` | **New.** Signing fit, window quality, club spirit, `matchForm`, the player-page note and the mid-season surprise stories |
| `src/engine/types.ts` | `Player.settle` |
| `src/engine/season.ts` | Match contexts carry each player's hidden form; this summer's real signings get a fit at game start; surprise stories run daily |
| `src/engine/match/*`, `src/engine/sim-adapter.ts` | `form` multiplies a player's attributes in a match (1 = as rated) |
| `src/engine/transfers/market.ts` | Every transfer, free signing, import and loan gets a fit |
| `src/ui/screens/Player.tsx` | "Has settled in well", "Struggling to adapt…" after five league games |
| `src/engine/settling.test.ts`, `src/engine/transfers/transfers.test.ts` | Tests for both |

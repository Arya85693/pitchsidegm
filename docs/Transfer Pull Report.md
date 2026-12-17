# Transfer Pull Report

**Changed since:** the rules in section 4 now apply to computer clubs only. Your own bids are always heard, from up to 6 points short (best three) or 10 (other starters) at 6% per point, and in January you pay 25% more (40% for a top-four side's regular) instead of a flat no. See [Phase 17](Phase%2017%20-%20Transfers%2C%20Scouting%20and%20Squad%20Rules%20Report.md).

How clubs draw and keep players: club prestige, transfer pull, offers a club respects, the great clubs keeping their prime stars, and January sales of summer signings in form. Every rule is fitted on real transfers. None is set player by player.

## 1. The questions

- Does a club's history matter in the market? Manchester United in a bad spell still sign players that a club having a better season cannot.
- Can clubs sell first-team players to clubs that aren't bigger, if the offer is right? Examples: Bernardo Silva, Adeyemi, Morgan Rogers from Villa to Chelsea.
- Do stars in their prime leave the great clubs? Yamal and Mbappé rarely do, unless the club is mid-table or has no real standing.
- How does a club's stature change over the years? Examples: Chelsea before and after Abramovich, Atlético under Simeone, Leeds, Milan.
- Can a summer signing who is flying be sold in January? Gruda-style.

## 2. The real record

**Source.** Transfermarkt's public data export (transfers, appearances, market values), summers 2013 to 2025. It covers moves between clubs in the five top flights.
- A **regular** played half or more of his club's league minutes the season before.
- A **star** is a regular among his squad's three most valuable players.
- **Direction** compares squad values: bigger or smaller by more than 15%. A buyer just promoted counts as smaller.

**Per summer:**

| | Real |
|---|---|
| Paid moves between top-flight clubs | 162 |
| Regulars sold | 68 |
| Stars sold | 40 |

**Where regulars and stars go:**

| | To a bigger squad | Similar | Smaller |
|---|---|---|---|
| Regulars | 75% | 8% | 17% |
| Stars | 87% | 5% | 8% |

**By the seller's finish.** Regulars sold, among moves where both squad values are known:

| Seller finished | To a bigger squad | Similar | Smaller |
|---|---|---|---|
| Top 4 | 63% | 13% | 23% |
| 5th to 7th | 82% | 8% | 10% |
| Mid-table | 87% | 8% | 6% |
| Bottom 3 | 84% | 10% | 6% |

**Per club-season, by the seller's finish:**

| Seller finished | Stars sold | Regulars sold |
|---|---|---|
| Top 4 | 0.30 | 0.63 |
| 5th to 7th | 0.46 | 0.71 |
| Mid-table | 0.42 | 0.66 |
| Bottom 3 | 0.47 | 0.87 |

**Fees.** Fees run at about the market value:
- to a bigger club: 1.07 times value;
- to a similar or smaller one: 0.92.

There is no big "premium" in the record. A club that doesn't want to sell mostly just says no.

**What decides direction.** Last season's finish alone points the right way for 73% of regulars and 79% of stars. Adding the club's history raises that to 80% and 87%. Squad value, which already holds money and stature, reaches 86% and 95%.

## 3. Club legacy, fitted

A club's legacy has two parts. The weights and half-lives are the best fit on the moves above, with each club's legacy as it stood that summer.

**Honours.**
- **Points:** league titles 1; European Cups 3; UEFA Cups and Europa Leagues 1; Cup Winners' Cups 0.8; Fairs Cups 0.7; Conference Leagues 0.3.
- **Fade:** each halves every 60 years since it was won.
- **Source:** Wikipedia's lists of champions and European finals (`pipeline/data/honours.json`).

**Standing.**
- **Points:** each top-flight finish since 2002/03 adds the share of the table below the club, plus 0.5 for the top four and 0.5 more for the title. A Champions League win adds 1, a Europa League win a third.
- **Fade:** halves every 3 years.
- **Source:** football-data.co.uk final tables (`pipeline/data/finishes.json`).

**Legacy** = ln(1 + honours) + 0.2 × standing.

**Prestige** puts legacy on the reputation scale: the club with the n-th highest legacy gets the n-th highest reputation.

**Pull** = 60% reputation + 40% prestige. Every "is the buyer bigger?" question uses pull.

**How sure the fit is** (log-likelihood; higher is better, 0 would be perfect):
- **Honours half-life:** 40 to 100+ years fit about equally well (−674 to −676). 30 years is clearly worse (−683).
- **Standing half-life:** 2 to 5 years fit about equally well. Longer is worse.
- **Slower fade in a slump?** Letting standing fade more slowly in bad seasons than it builds in good ones fits worse the slower it gets:

  | Slump half-life | Fit |
  |---|---|
  | 3 years (same as rising) | −674 |
  | 4 years | −680 |
  | 6 years | −686 |
  | 12 years | −703 |

- **Faster-fading honours outside the top flight?** Also worse: −674 at 60 years, −688 at 6. Returning fallen giants (Leeds, Forest, Sunderland, Hamburg) still pulled players on their history.
- **Recent European wins in standing:** neutral up to 1 point (−674.3 → −674.5), so they count. This lets a club winning now, like PSG, gain pull straight away.

**Legacy goes down more slowly than it goes up, through the trophies.**
- Rising comes from standing (fast) and trophies (lasting).
- Falling only loses standing; the trophies stay.
- Milan has 7 European Cups. Leeds has 3 titles and few European trophies.

**What happened to real clubs' stature** (Deloitte Money League rank and UEFA club coefficient rank; sources in section 8):

| Club | What happened |
|---|---|
| Chelsea | Already 4th to 10th in revenue before Abramovich. Coefficient rank went from 25th (2003) to 1st (2008) in five years. |
| Manchester City | 21st in revenue in 2007/08. Top 10 within three seasons of the 2008 takeover, first in 2020/21. Coefficient rank went from 86th to 1st. |
| PSG | Outside the top 30 in revenue before the 2011 takeover. 10th that season, 4th by 2014/15. |
| Atlético Madrid | 25th in revenue when Simeone arrived (2011/12), 13th from 2015/16, never top 10. Coefficient rank went from 67th (2008) to 11th (2013) to 2nd (2018). |
| Leeds | 5th in revenue in 2000/01, off the top-20 list within three seasons. Back in the top 30 only 17 years later. |
| Milan | 3rd in revenue in 2002 to 2005, 22nd by 2016/17. Twelve years to fall, carried by its European Cups. |
| Schalke and Hamburg | Steady top-20 clubs that fell off the list once their results went. |

Rises come fast, with money and trophies. Falls are slow for clubs with great honours and fast for clubs without.

## 4. What the game does now

**Prestige at the start** (the full 198-club world):
- **Top 8:** Real Madrid 92, Bayern 91, Barcelona 88, PSG 86, Inter 85, Juventus 85, Liverpool 84, Manchester City 82.
- **Pull:** Real Madrid 92, Barcelona 90, Bayern 88, PSG 87, then Manchester City, Atlético, Inter, Liverpool, Arsenal and Juventus around 82 to 84. Chelsea 81, Manchester United 80.
- **Big history, low reputation:** Saint-Étienne 74 (reputation 56), Hamburg 74 (62), Schalke 71 (54), Sampdoria 66 (44).
- **No history, high reputation:** Como 58 (reputation 79), Paris FC 52, Coventry 41.

**Each season** (`src/engine/legacy.ts`):
- Old honours and standing fade.
- Every top-flight club adds its finish; the champions add a title; the Champions League winner adds 3 honours and 1 standing.
- Prestige is ranked again.

Traced over eight seasons, others held level (on the top flights alone):

| Club and path | Prestige |
|---|---|
| Como, 4th every season | about +7 |
| Como, winning two titles and a Champions League | about +17 within five seasons, into the top 16 |
| Manchester United, relegated and gone for eight years | about −2 |

Manchester United's prestige barely moves, but its reputation falls about 4 points a year in the second tier. Its pull goes from about 80 to about 70 in four years. That is still more than a second-tier club with no history (about 61).

**Selling rules** (`src/engine/transfers/policy.ts`, `sellerTerms`):
- **Bigger means more pull.** For first-team players the gaps are unchanged: 4 for the best three, 1 for starters; 7 and 3 when the seller is European; 10 for an academy starter.
- **An offer the club respects.**
  - A buyer short of that gap by up to 3 points (best three) or 4 (other starters) can still buy, at 6% more per point short.
  - The club listens to such offers in half of seasons, rolled once per player per season. Real clubs mostly just say no, so the AI can't buy through it every summer.
  - In January there is no haggling: the buyer must be clearly bigger.
- **The great clubs keep their prime stars.** At a club with pull 82 or more (about the ten biggest), one of its best three aged 29 or under goes only to a club 7 or more bigger, and only if he's ambitious (10+). Manchester City's Haaland can only go to Real Madrid. Stars at clubs without that standing are the ones that move: Dortmund, Napoli, Leverkusen, Villa, even after a top-four finish.
- **A regular is judged by last season.** In the summer, a player who played half of last season's league minutes counts as first team. Before, only this season's minutes counted, and in summer there are none.
- **January breakout sales.** A summer signing in outstanding form (top 5% of his league and position group by average match rating, 10+ league games for the club) can be sold in January, under the usual January rules. Real: 0.8% of summer signings to top-five clubs were sold the next January (37 of 4,726, 2013 to 2025). About a third were breakouts: Piątek, Drăgușin, Petagna, Daniel Maldini. Game: 0.7%.

**What players accept** (`src/engine/transfers/pricing.ts`):
- Clubs are compared by pull.
- An ambitious player (ambition 11+) under 29 won't drop more than 5 points of pull.
- A player who asked to leave (relegation, unhappiness) wants a step up, unless he's 32 or older or not ambitious (under 8).
- Wage demands for a step down use pull too.

**Rumours** unsettle a player when the linked club has 3+ more pull than his own.

## 5. Results

`scripts/sim-transfers.ts`: four seeds, three summers each, the full world, against the real record.

**Per summer and direction:**

| Measure | Before (one seed) | Now (four seeds) | Real |
|---|---|---|---|
| Regulars sold | 63 | 73 | 68 |
| Stars sold | 28 | 35 | 40 |
| Regulars to bigger / similar / smaller squads | 46 / 11 / 43% | 62 / 10 / 28% | 75 / 8 / 17% |
| Stars to bigger / similar / smaller squads | 67 / 7 / 26% | 71 / 6 / 23% | 87 / 5 / 8% |
| Regulars to a just-promoted club | n/a | 10% | 8% |
| Fee ÷ value, before the move | n/a | 0.89 | about 1.05 |
| Summer signings sold the next January | n/a | 0.6 to 0.7% | 0.8% |

**Per club-season, by the seller's finish:**

| Seller finished | Stars sold, before | Stars sold, now | Stars sold, real | Regulars sold, before | Regulars sold, now | Regulars sold, real |
|---|---|---|---|---|---|---|
| Top 4 | 0.15 | 0.19 | 0.30 | 0.40 | 0.47 | 0.63 |
| 5th to 7th | 0.29 | 0.35 | 0.46 | 0.62 | 0.75 | 0.71 |
| Mid-table | 0.28 | 0.34 | 0.42 | 0.59 | 0.71 | 0.66 |
| Bottom 3 | 0.53 | 0.70 | 0.47 | 1.24 | 1.27 | 0.87 |

**What improved:**
- Regulars moving up went from 46% to 62%.
- Star and regular sales are near the real numbers for every seller except the bottom three.
- Odd sales from the old runs are gone. Before, Olise went from Bayern to PSG, Szoboszlai from Liverpool to PSG, and Yıldız from Juventus to Newcastle. Now the great clubs keep their prime stars, and a Haaland goes only to Real Madrid.

**What is still off:**
- **Relegated clubs sell too much.** In the game, relegated clubs include big squads: Manchester United and Manchester City have gone down in test runs. Their players then join "smaller" squads. Real relegated sides are poor squads whose players can only go up. This is mostly about which clubs go down, not about transfer rules.
- **Stars to smaller squads: 23%, real 8%.** Most come from those relegated sides. Some are listed or requesting players, whom a club sells to anyone.
- **Top-four clubs sell somewhat fewer stars than real ones** (0.19 against 0.30).
- **January breakout sales are possible but rare.** AI clubs act on few January days and only to fill a need, and in-form players count 3 points better when they choose. In six simulated Januaries, one move looked like a form-driven sale (Dean Henderson, Inter to Bayern).
- **Fees run at about 0.9 times the pre-move value** (real about 1.05).

## 6. Breakout seasons (the Thierno Barry question)

Real top-five scorers, 2013/14 to 2025/26:
- 38% of 325 were valued outside their league's top 50 before the season, 24% outside the top 100, 11% outside the top 200.
- A third of those outside the top 100 had just moved.
- Examples: Chris Wood 2024/25 (valued 412th), Vardy 2015/16, Kane 2014/15, Füllkrug, Igor Thiago 2025/26.

Game, two seasons with the real match engine:
- 46% / 20% / 14% on the same measures. Thierno Barry scored 23 Premier League goals in 2027/28 from 153rd.
- Breakouts come mostly from new signings, through the signing fit (a hidden ±12% fit at a new club).
- Career years for players who stay are rarer than in real football.

## 7. Files

| File | What it holds |
|---|---|
| `pipeline/legacy.py` | Honours and standing from the record, name matching, prestige at build time |
| `pipeline/data/honours.json`, `finishes.json` | The record |
| `src/engine/legacy.ts` | Pull, the yearly update, prestige ranking |
| `src/engine/transfers/policy.ts` | `sellerTerms`: blocks, premiums, prime stars, January breakouts |
| `src/engine/transfers/pricing.ts` | Willingness and wage step by pull |
| `src/engine/transfers/ai.ts`, `market.ts` | The premium applied to AI and user fees |
| `scripts/sim-transfers.ts` | The check against the real record |
| Tests | `src/engine/legacy.test.ts`, `pipeline/tests/test_legacy.py`, new cases in `src/engine/transfers/transfers.test.ts` |

## 8. Sources

- Transfermarkt public data export (transfers, appearances, valuations).
- football-data.co.uk final tables.
- Wikipedia lists of league champions and European finals.
- Deloitte Football Money League (Wikipedia).
- UEFA club coefficients (kassiesa.net).
- Club histories on Wikipedia: Chelsea, Manchester City, PSG, Atlético Madrid, Leeds, Milan, Valencia, Schalke, Hamburg.

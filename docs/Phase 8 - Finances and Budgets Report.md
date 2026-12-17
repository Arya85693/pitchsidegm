# Phase 8: Finances and Budgets Report

**Date:** 10 December 2026
**Result:** Done, with one part waiting on Phase 12. Every club now earns TV, prize, European, matchday and commercial money, pays wages and running costs, and gets a transfer and wage budget from its board each summer. Over two simulated seasons the books look believable. The "cut costs" path works and is tested, but no club is actually relegated until Phase 12 adds the lower divisions, so parachute payments are written and tested but not yet called. All 7 finance tests pass.

**Changed since:** club cycles and financial rules ([Phase 15](Phase%2015%20-%20Ratings%2C%20Youth%2C%20Injuries%20and%20Transfer%20Realism%20Report.md)); clubs start on their real published accounts, crowds and owners ([Phase 18](Phase%2018%20-%20A%20Bigger%20World%20Report.md)); you can move money between budgets and ask the board for more ([Phase 16](Phase%2016%20-%20Managers%2C%20Boards%20and%20the%20Dressing%20Room%20Report.md)). The share of a sale you can spend again depends on the club: 50 to 100% by the owner's wealth, 10 points more for a cash-rich club, at most 35% in the red.

Before this phase, a club's money was four numbers copied from the real-data snapshot (cash, transfer budget, wage budget, revenue) and they never changed. A GM game needs money to be the main limit on what you can do: finish higher and you earn more, overspend on wages and the board steps in. This phase makes money move through the season the way it does at a real club, and makes next year's budgets depend on this year's results.

---

## 1. What was built

| File | What it is |
|---|---|
| `src/engine/finance.ts` | The whole money model: league economies, revenue streams, the ledger, daily and monthly payments, transfer bookings, the end-of-season board, parachute payments |
| `src/engine/finance.test.ts` | 7 tests: merit money, matchday size, Europe places, second-tier income and parachutes, ledger balancing, season close, cost cutting |
| `src/engine/types.ts` | `ClubFinances` gained `ownerWealth`, `commercial`, `tier`, `costShare`, `wageShare`, `plan`, `ledger` and `parachute`; `Club` gained `financeHistory` |
| `src/engine/season.ts` | `newGame` calls `initFinances`; `playDay` calls `financeDay` every day; `endSeason` calls `closeSeasonFinances` after development and contract expiry |
| `src/ui/screens/Finances.tsx` | The Finances screen: cash, budgets, wage bill, this season's books, the board's forecast, past seasons, and a league "money table" |
| `scripts/sim-finances.ts` | Plays several seasons and prints the books of nine sample clubs each summer |

---

## 2. When money moves

Real clubs don't get paid once a year. Gate money arrives on match days, TV and sponsors pay in instalments, wages go out monthly, and prize money arrives when the league is decided. The game copies that rhythm:

| When | What happens | Function |
|---|---|---|
| Every home league match | Matchday income (tickets, hospitality) | `financeDay` |
| 1st of every month | Wages (one twelfth of the yearly bill) and running costs (one twelfth) go out | `monthStart` |
| 1st of each month, **August to May** | TV, commercial, European and parachute money come in, one tenth each time | `monthStart` |
| Any transfer | The buyer pays the fee; the seller banks it | `bookTransfer` |
| End of season | Merit (prize) money, the books are closed, reputation moves, the board sets budgets | `closeSeasonFinances` |

TV and sponsor money follows the football season (ten instalments), but wages are paid all twelve months. That mismatch makes the summer the tightest time for cash, as it is in reality.

### The ledger
Every club keeps a `Ledger` for the current season (`finance.ts`, `interface Ledger`):

```ts
income:   { tv, merit, europe, matchday, commercial, parachute, transfers, owner }
expenses: { wages, operating, transfers }
```

Every euro that changes `balance` is also written into one of these boxes, and a test checks that the change in balance always equals `ledgerTotals(ledger).profit`. That catches any payment that forgets to record itself. At the end of the season the ledger moves into `club.financeHistory` (the last 10 are kept) and a fresh one opens.

---

## 3. League economies (`LEAGUE_ECONOMY`)

The five leagues share their TV money very differently, so each has its own settings:

| League | `tvBase` (every club) | `tvPerPlace` (merit, per place above last) | `tvPopularity` (extra for famous clubs) | `ticket` (average price, €) |
|---|---|---|---|---|
| Premier League (`eng1`) | €120M | €3.5M | €0 | 75 |
| LaLiga (`esp1`) | €45M | €2.0M | €70M | 60 |
| Bundesliga (`ger1`) | €28M | €2.2M | €30M | 40 |
| Serie A (`ita1`) | €25M | €1.5M | €30M | 45 |
| Ligue 1 (`fra1`) | €12M | €1.0M | €15M | 30 |

These are rounded approximations of recent published figures. What matters is the shape. The Premier League shares most equally: every club gets €120M, so Brentford earn more TV money than Inter. Spain, Germany and Italy share a `tvPopularity` pot by reputation. Ligue 1's deal is far smaller.

### TV money (`tvShare`)

```ts
tv = tvBase + tvPopularity × popularity(reputation)
popularity(rep) = clamp((rep − 50) / 45, 0, 1)²
```

Popularity is zero for a club with reputation 50 or less and reaches 1 at 95. It is squared, so the money is concentrated at the very top, as it is in Spain.

**Worked example.** Real Madrid start with reputation 91. `(91 − 50) / 45 = 0.911`, squared is `0.830`. TV = €45M + €70M × 0.830 = **€103.1M**. PSG (reputation 90) get €12M + €15M × 0.790 = **€23.9M**. Arsenal get the flat Premier League **€120M**.

### Merit money (`meritPayment`)
`tvPerPlace × (clubs in league − position)`. The champion of a 20-club Premier League gets €3.5M × 19 = **€66.5M**; last place gets nothing. A test checks both ends. Merit is paid in one go at the end of the season, because it depends on where you finish.

---

## 4. The revenue plan

At the start of each season the board writes down what it expects to earn, by source. This is the `RevenuePlan` built by `revenuePlan(club, league, europe)`:

| Source | How it's worked out |
|---|---|
| `tv` | `tvShare` above |
| `europe` | Expected European income for the competition the club qualified for (`europeIncome`) |
| `matchday` | `matchdayPerGame × home games` (19 in a 20-club league) |
| `commercial` | The club's stored commercial income |
| `parachute` | This season's parachute payment, if the club was relegated |

The plan drives the monthly instalments and the running costs. Merit is added separately when the board sets budgets, because it is only known at the end.

### Europe (`europeIncome`, `europeFor`)
`europeFor(position, league)` reads the league's European places (for example the Premier League's top four go to the Champions League). Each competition then pays a base plus an amount for every reputation point above 70 (a stand-in for going further and earning more):

| Competition | Base | Per reputation point over 70 |
|---|---|---|
| Champions League (`ucl`) | €45M | €1.5M |
| Europa League (`uel`) | €15M | €0.4M |
| Conference League (`uecl`) | €8M | €0.2M |

Arsenal (reputation 90) in the Champions League: €45M + 20 × €1.5M = **€75M**. Inter (84): €45M + 14 × €1.5M = **€66M**.

### Matchday (`matchdayPerGame`)

```ts
occupancy = min(0.98, 0.7 + reputation / 300)
price     = ticket × max(0.5, 0.6 + 0.8 × (reputation − 50) / 45)
per game  = capacity × occupancy × price
```

Bigger clubs fill more of their stadium and charge more. **Worked example, Arsenal:** capacity 60,704, reputation 90. Occupancy = min(0.98, 0.7 + 0.30) = 0.98. Price = €75 × (0.6 + 0.8 × 40/45) = €75 × 1.311 = €98.3. Per game = 60,704 × 0.98 × €98.3 = **€5.85M**, so **€111.1M** over 19 home games. **Le Havre** (capacity 25,178, reputation 55, Ligue 1's €30 ticket): occupancy 0.883, price €20.7, about **€0.46M a game** and **€7.8M** a season. A test checks that a full 60,000 stadium at reputation 94 earns between €4M and €8M a game.

### Commercial (`BRAND_COMMERCIAL`, `commercialFromReputation`)
Commercial income (sponsors, shirts, tours) is where the giants pull away, and a reputation number can't explain it. So the 15 most famous brands get a fixed starting figure, rounded from published club accounts:

| Club | Commercial | Club | Commercial |
|---|---|---|---|
| Real Madrid | €480M | Arsenal | €250M |
| Bayern München | €400M | Chelsea | €230M |
| Paris Saint-Germain | €400M | Tottenham Hotspur | €230M |
| Barcelona | €380M | Juventus | €200M |
| Manchester City | €350M | Milan | €170M |
| Manchester United | €330M | Inter | €150M |
| Liverpool | €300M | Borussia Dortmund | €150M |
| | | Atlético Madrid | €130M |

Every other club's commercial income comes from its reputation and league:

```ts
commercial = commercialAt75[league] × e^(0.05 × (reputation − 75))
```

| League | `commercialAt75` (a reputation-75 club) |
|---|---|
| Premier League | €45M |
| Bundesliga | €40M |
| LaLiga | €25M |
| Serie A | €22M |
| Ligue 1 | €15M |

`commercialPerRep` is 0.05, so every 10 reputation points multiply commercial income by e^0.5 ≈ **1.65**. Sunderland (reputation 77) earn €45M × e^0.1 = **€49.7M**. A reputation-65 Premier League club earns €27.3M; a reputation-85 one, €74.2M.

### What the plans look like at the start of a save

| Club | Rep | TV | Europe | Matchday | Commercial | Plan total |
|---|---|---|---|---|---|---|
| Real Madrid | 91 | €103.1M | €76.5M | €123.5M | €480.0M | €783.1M |
| Manchester City | 90 | €120.0M | €75.0M | €112.5M | €350.0M | €657.5M |
| Bayern München | 88 | €49.4M | €72.0M | €63.8M | €400.0M | €585.2M |
| Arsenal | 90 | €120.0M | €75.0M | €111.1M | €250.0M | €556.1M |
| Paris Saint-Germain | 90 | €23.9M | €75.0M | €31.4M | €400.0M | €530.3M |
| Inter | 84 | €42.1M | €66.0M | €76.5M | €150.0M | €334.6M |
| Sunderland | 77 | €120.0M | €0 | €72.1M | €49.7M | €241.9M |
| Brentford | 81 | €120.0M | €0 | €27.4M | €60.7M | €208.2M |
| Le Havre | 55 | €12.2M | €0 | €7.8M | €5.5M | €25.5M |

Merit money comes on top. Le Havre's plan is a twentieth of PSG's, in the same league.

---

## 5. Owners (`OWNER_WEALTH`)

Some clubs can spend more than they earn because their owners pay in. Each club has an owner-wealth level from 1 (no money) to 5 (state-backed). The default is 2. The exceptions:

| Level | Clubs |
|---|---|
| 5 | Manchester City, Paris Saint-Germain, Newcastle United |
| 4 | Chelsea, Aston Villa, Como, Paris FC |
| 3 | Nottingham Forest, RB Leipzig, Manchester United, Arsenal, Strasbourg |

Wealth does three things:

1. **Owner investment each summer** (`ownerInvestment`, by level 1–5): €0, €0, €5M, €20M, €60M. It arrives as real cash in the ledger's `owner` box, so the budget is backed by actual money, not just permission to spend.
2. **A bigger wage allowance:** +3 percentage points of revenue for each level above 2 (`wageSharePerWealth`).
3. **Pricier players:** in Phase 9, a seller with wealth 4+ asks 10% more, because it doesn't need the money.

---

## 6. Starting a save: `initFinances`

This is the most important function in the phase, and the one that took the most tuning.

### The problem
Each club's wages are real (from the snapshot), but its revenue comes from the formulas above. With one cost rule for everyone ("wages plus a fixed share for everything else"), a club's first season depends on how well the formulas happen to fit it. Early versions did exactly that, and most clubs made absurd profits.

### The fix: calibrate each club once
When a save starts, `initFinances` works out, for each club, the cost structure that makes its first season roughly break even with the real squad and the real starting budget:

```ts
revenue   = planTotal(plan, meritPayment(rank, league))
costShare = clamp((revenue − wages − 0.8 × transferBudget) / revenue, 0.15, 0.65)
wageShare = clamp((wages × 1.05) / revenue, 0.30, 0.75)
```

In words:

- **`costShare`** is "everything else" (staff, academy, travel, bonuses, instalments on past transfers) as a share of revenue. It's whatever is left after paying the real wage bill and setting aside 80% of the starting transfer budget. A club whose formulas give it lots of spare revenue gets high running costs, which soaks up the excess.
- **`wageShare`** is the wage-to-revenue ratio the board accepts. It's the club's current ratio plus 5% headroom.
- **`rank`** is where the club sits in its league by reputation. Before any football is played, the board assumes the best-known clubs will finish highest and go into Europe.

Both shares are then **fixed for the whole save**, because a club's cost structure is part of its identity.

### Worked example: Arsenal
- Plan total €556.1M, plus merit for 1st by reputation (€66.5M) = **€622.6M** revenue.
- Real wage bill: **€356.5M** a year. Starting transfer budget: **€141.6M**.
- `costShare = (622.6 − 356.5 − 0.8 × 141.6) / 622.6 = 152.8 / 622.6 =` **0.245**.
- `wageShare = 356.5 × 1.05 / 622.6 =` **0.601**.

### Worked example: Brentford (hitting the limit)
Revenue €239.8M with merit, real wages €167.4M, budget €71.2M. The raw `costShare` is negative (wages plus budget exceed revenue), so it is clamped to the minimum of **0.15**. `wageShare` is 167.4 × 1.05 / 239.8 = **0.733**, just under the 0.75 cap. Brentford's real wages are high for their income, and the game keeps that true: they start the save squeezed.

### Why the limits
- **`costShareMax` 0.65.** Without a cap, a club whose formula revenue far exceeded its real wages would end up with, say, 80% running costs, and the model would be hiding a revenue error inside a made-up cost. The cap keeps running costs plausible. A club that hits it simply starts richer than its real budget suggests.
- **`costShareMin` 0.15.** No club can run with no staff, academy or travel costs.
- **`wageShareMin`/`Max` 0.30/0.75.** These are roughly the outer limits of real wage-to-revenue ratios in the big five leagues.

| Club | `costShare` | `wageShare` | Owner wealth |
|---|---|---|---|
| Arsenal | 0.245 | 0.601 | 3 |
| Manchester City | 0.338 | 0.516 | 5 |
| Real Madrid | 0.400 | 0.495 | 2 |
| Bayern München | 0.291 | 0.604 | 2 |
| Paris Saint-Germain | 0.242 | 0.612 | 5 |
| Inter | 0.189 | 0.683 | 2 |
| Brentford | 0.150 | 0.733 | 2 |
| Sunderland | 0.376 | 0.483 | 2 |
| Le Havre | 0.268 | 0.574 | 2 |

`initFinances` also fills in `ownerWealth`, `commercial` (the brand figure or the formula), `tier` and an empty `ledger`. The snapshot's transfer and wage budgets are kept for season one, so a new save starts with the real figures.

---

## 7. Day by day: `financeDay`

`playDay` calls `financeDay(world, date, todays)` after the day's matches. It does two things.

**Matchday income.** For each fixture played today, the home club gets `matchdayPerGame`, added to `ledger.income.matchday` and to `balance`.

**Month start.** If the date ends in `-01`, `monthStart` runs for every club:

```ts
monthlyWages = yearly wage bill / 12        // from the squad as it is today
operating    = costShare × planTotal(plan) / 12
if August..May: tv, commercial, europe, parachute each += plan / 10
```

The wage bill is recalculated from the current squad every month (`wageBills`), so a signing in January raises February's wages straight away, and a sale lowers them.

**Worked example: Arsenal on 1 September** (season-one plan):

| Item | Amount |
|---|---|
| Wages: €356.5M / 12 | −€29.7M |
| Running costs: 0.245 × €556.1M / 12 | −€11.4M |
| TV: €120M / 10 | +€12.0M |
| Commercial: €250M / 10 | +€25.0M |
| Europe: €75M / 10 | +€7.5M |
| **Net on the 1st** | **+€3.4M** |

Add about €5.8M for each home match that month. Then on 1 June and 1 July only the wages and running costs go out, about €41M a month with nothing coming in. That's the summer squeeze.

### The summer gap, and how it was fixed
Originally the calendar jumped from the last match in May straight to August, so June and July had no 1st of the month and **two months of wages were never paid**. The first fix was `financeSkippedDays(world, from, to)`: when the calendar jumped, it found every 1st between the two dates and ran `monthStart` for each. Later the summer was made into real days, because the transfer window (Phase 9) needs to run day by day in June, July and August. `startNextSeason` now leaves the date where it is and the game plays through the summer. Every 1st of the month is reached naturally, so `financeSkippedDays` is no longer called anywhere. It is still in `finance.ts`, unused.

---

## 8. Transfers in the books: `bookTransfer`

```ts
buyer:  expenses.transfers += fee; balance −= fee; transferBudget = max(0, transferBudget − fee)
seller: income.transfers   += fee; balance += fee; transferBudget += 0.5 × fee
```

The seller banks the whole fee, and the board lets the manager **reinvest half straight away** (`reinvestShare` 0.5). "Sell before you buy" works, but not one-for-one. The other half feeds next summer's budget through the balance. Fees are booked in full on the day; there is no amortisation (see Limitations).

---

## 9. End of season: `closeSeasonFinances`

`endSeason` runs this after development (Phase 7) and contract expiry (Phase 9), so the wage bill it sees already reflects retirements, releases and renewals. For each league, it goes through the final table, club by club:

### 1. Merit money and closing the books
`meritPayment(finish)` goes into the ledger and the balance. The ledger is then copied into `financeHistory` (last 10 kept).

### 2. Reputation moves towards the finishing position
The league's reputations are sorted from highest to lowest (`repByRank`). The club finishing *i*th "deserves" the *i*th highest reputation. Reputation moves 20% of the way there (`reputationPull` 0.2), and the champion gets +2 (`championBonus`).

*Example:* a reputation-70 club finishes 3rd in a league where the third-best reputation is 88. New reputation = 70 + 0.2 × (88 − 70) = 73.6, rounded to **74**. Over a few good seasons, a club climbs; one lucky season only nudges it.

Commercial income follows reputation: `commercial × e^(0.05 × change)`, so each reputation point is worth about 5% of commercial income. In the two-season run, Bayern won the league twice (reputation 88 → 90 → 92) and their commercial income rose from €400M to €442M.

### 3. Parachute used up
If the club has a parachute, one season is used and the next amount from its schedule is loaded (section 10).

### 4. The board's plan and budgets
```ts
europe   = europeFor(finish)
plan     = revenuePlan(club, league, europe)
revenue  = planTotal(plan, merit for the same finish)
surplus  = revenue − costShare × revenue − wagesNow
cuts     = balance < 0

transferBudget = cuts
  ? 0.5 × ownerInvestment
  : 0.85 × max(0, surplus) + 0.1 × max(0, balance − 0.1 × revenue) + ownerInvestment
wageBudget = revenue × (wageShare + 0.03 × (wealth − 2)) / 52
if cuts: wageBudget = min(wageBudget, 0.9 × wagesNow / 52)
```

In plain words:

- The board **expects to finish in the same place again** and plans revenue on that basis.
- It releases **85% of the expected surplus** (`fromSurplus`) for transfers. It keeps 15% back as a safety margin.
- It adds **10% of the cash above a reserve** (`fromBalance` 0.1, reserve = 10% of revenue). A rich club can dip into its savings, but only slowly, so years of banked profit can't all be spent in one summer.
- It adds the **owner's investment**, which is also paid in as cash.
- Budgets are rounded to the nearest €0.5M.

**Worked example: Arsenal after 2026/27** (2nd place, from the fake-simulator run):

| Step | Amount |
|---|---|
| Revenue: TV 120 + Europe 75 + matchday 111.1 + commercial 250 + merit for 2nd 63 | €619.1M |
| Running costs: 0.245 × 619.1 | −€151.7M |
| Wages now | −€356.5M |
| **Surplus** | **€110.9M** |
| 85% of surplus | €94.3M |
| 10% of (cash €328.7M − reserve €61.9M) | €26.7M |
| Owner investment (wealth 3) | €5.0M |
| **Transfer budget** | **€126.0M** |
| Wage budget: 619.1 × (0.601 + 0.03) / 52 | **€7.51M a week** |

That matches the run's output exactly.

### 5. When the club is in the red
If the balance is below zero, `cuts` is true:

- The transfer budget drops to **half the owner's investment**. For a wealth-2 club that's nothing.
- The wage budget is capped at **90% of the current wage bill**. The squad must lose 10% of its wages before anyone new can be signed on big money.
- No owner cash is paid in.

A test sets a club's balance to −€50M and checks both rules. This is the path a relegated club will take once Phase 12 relegates clubs.

### 6. Board news
For the user's club only, `boardNews` posts a story. From the two-season run:

> **Board sets 2027/2028 budgets: €126M for transfers**
> After finishing 2nd, Champions League football, the board expects revenue of about €619M in 2027/2028. Transfer budget: €126M. Wage budget: €7.5M a week.

If wages are over the new budget, the story says they "need trimming". If the club is in the red, the headline becomes "Board orders cost cutting at …".

---

## 10. Parachute payments: `startParachute`

When a club is relegated, its TV money collapses: from €120M in the Premier League to the Championship's €9M (`SECOND_TIER_TV`). Real leagues soften this with parachute payments, as shares of the top division's base TV money, for a number of seasons:

| Country | Shares by season after relegation | Premier League amounts |
|---|---|---|
| England | 55%, 45%, 20% | €66M, €54M, €24M |
| Spain | 40%, 20% | |
| Germany | 30% | |
| Italy | 40%, 20% | |
| France | 40% | |

`startParachute(club, fromLeague)` stores `{ seasonsLeft, amount, schedule }`. The plan's `parachute` line pays it in ten instalments like TV money. Each summer, `closeSeasonFinances` counts a season off and loads the next amount (`schedule[schedule.length − left]`).

A test checks a reputation-80 club relegated from the Premier League: with the parachute it earns more than without, but still under 80% of its top-flight revenue, and the schedule is exactly `[66M, 54M, 24M]`. Relegation hurts but doesn't destroy the club. Phase 12 will call `startParachute` when it moves a club down.

---

## 11. All the tuning constants (`FINANCE_TUNING`)

| Constant | Value | What it does |
|---|---|---|
| `commercialAt75` | eng1 €45M, ger1 €40M, esp1 €25M, ita1 €22M, fra1 €15M | Commercial income of a reputation-75 club, per league |
| `commercialPerRep` | 0.05 | Commercial grows ×1.65 per 10 reputation points |
| `europe.ucl` | €45M + €1.5M per rep over 70 | Expected Champions League income |
| `europe.uel` | €15M + €0.4M per rep over 70 | Expected Europa League income |
| `europe.uecl` | €8M + €0.2M per rep over 70 | Expected Conference League income |
| `costShareMin` / `Max` | 0.15 / 0.65 | Limits on running costs as a share of revenue |
| `wageShareMin` / `Max` | 0.30 / 0.75 | Limits on the accepted wages-to-revenue ratio |
| `wageSharePerWealth` | 0.03 | Extra wage allowance per owner-wealth level above 2 |
| `ownerInvestment` | €0, €0, €5M, €20M, €60M | Owner cash each summer, by wealth 1–5 |
| `fromSurplus` | 0.85 | Share of expected surplus released for transfers |
| `fromBalance` | 0.1 | Share of cash above the reserve released for transfers |
| `reserveShare` | 0.1 | Cash reserve the board keeps, as a share of revenue |
| `reinvestShare` | 0.5 | Share of a sale fee added to the seller's budget at once |
| `reputationPull` | 0.2 | How far reputation moves towards the finishing position's level |
| `championBonus` | 2 | Extra reputation for winning the league |

---

## 12. The tuning story

**1. Absurd profits.** The first version gave every club the same structure: wages plus a fixed share of revenue for other costs. The formulas earn some clubs much more than their real wage bills, so those clubs made absurd profits in season one, and the board's budget rule turned those profits into giant budgets the next summer. The fix was the per-club calibration in section 6. Each club's `costShare` and `wageShare` are set once, at the start, from its own real wages and budget. The **0.65 cap** stops the calibration from loading a club with unrealistic running costs, and **`fromBalance` 0.1** stops banked cash from flooding into the budget in a single summer.

**2. Commercial income too high in mid-table.** Mid-reputation Premier League clubs were earning far more from sponsors than their real accounts show, because reputation alone set the figure. Commercial income is now **league-relative**: `commercialAt75` sets the level for each league (€45M in England, €15M in France), and the world's 15 biggest brands use published figures instead (`BRAND_COMMERCIAL`).

**3. Unpaid summers.** When the calendar jumped from May to August, June and July's wages were never paid, so every club got two free months. The first patch was `financeSkippedDays`, which paid the missed months during the jump. When Phase 9 needed the summer transfer window to run day by day, the game started playing every summer day, and the patch became unnecessary (section 7).

---

## 13. Results

### Two seasons of books
`npx tsx scripts/sim-finances.ts 2 fake` plays two seasons with the fast stand-in simulator. Results don't need the real match engine to test money, and the real engine was being recalibrated at the time. Figures are in € millions; "budget" is the new transfer budget and "wage/wk" the new weekly wage budget.

**After 2026/2027**

| Club | Fin | Rep | TV | Merit | Europe | Match | Comm | Wages | Opex | Profit | Balance | Budget | Wage/wk |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Arsenal | 2 | 90 | 108 | 63 | 68 | 111 | 225 | 267 | 102 | 205 | 334 | 126 | 7,513K |
| Manchester City | 3 | 90 | 108 | 60 | 68 | 113 | 315 | 273 | 167 | 195 | 379 | 192 | 8,356K |
| Real Madrid | 2 | 91 | 93 | 36 | 69 | 124 | 432 | 277 | 235 | 160 | 288 | 120 | 7,797K |
| Bayern München | 1 | 90 | 44 | 37 | 65 | 64 | 360 | 258 | 128 | 222 | 307 | 145 | 7,802K |
| Paris Saint-Germain | 1 | 92 | 21 | 17 | 68 | 31 | 360 | 243 | 96 | 87 | 250 | 175 | 8,024K |
| Inter | 1 | 86 | 38 | 29 | 59 | 77 | 135 | 161 | 47 | 308 | 361 | 137 | 5,073K |
| Brentford | 19 | 80 | 108 | 4 | 0 | 27 | 55 | 136 | 23 | −7 | 33 | 11 | 2,935K |
| Le Havre | 18 | 53 | 11 | 0 | 0 | 8 | 5 | 12 | 5 | 7 | 11 | 4 | 269K |
| Sunderland | 14 | 77 | 108 | 21 | 0 | 72 | 45 | 88 | 68 | 89 | 125 | 55 | 2,442K |

*Clubs in the red: 0 · median profit €36M · total budgets €3,504M*

**After 2027/2028**

| Club | Fin | Rep | TV | Merit | Europe | Match | Comm | Wages | Opex | Profit | Balance | Budget | Wage/wk |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Arsenal | 2 | 90 | 120 | 63 | 75 | 111 | 250 | 357 | 136 | 131 | 465 | 253 | 7,513K |
| Manchester City | 4 | 89 | 120 | 56 | 75 | 113 | 350 | 382 | 222 | 40 | 419 | 154 | 8,081K |
| Real Madrid | 1 | 93 | 103 | 38 | 77 | 124 | 480 | 391 | 313 | 5 | 293 | 173 | 8,412K |
| Bayern München | 1 | 92 | 52 | 37 | 75 | 66 | 442 | 315 | 185 | 79 | 386 | 199 | 8,426K |
| Paris Saint-Germain | 1 | 94 | 25 | 17 | 78 | 32 | 442 | 314 | 140 | 53 | 303 | 225 | 8,721K |
| Inter | 2 | 85 | 44 | 27 | 69 | 79 | 166 | 172 | 68 | 57 | 419 | 149 | 4,899K |
| Brentford | 20 | 79 | 120 | 0 | 0 | 27 | 58 | 159 | 31 | 37 | 70 | 15 | 2,839K |
| Le Havre | 16 | 53 | 12 | 2 | 0 | 7 | 5 | 15 | 7 | 4 | 15 | 7 | 292K |
| Sunderland | 12 | 77 | 120 | 28 | 0 | 72 | 50 | 114 | 91 | 61 | 186 | 81 | 2,507K |

*Clubs in the red: 1 · median profit €15M · total budgets €3,932M*

(Profit also includes transfer fees and owner money, which aren't shown as columns.)

### What the numbers show

- **Season one is a short year.** The save starts on 12 August, so the 2026/27 books cover September to May: nine months of wages and nine of the ten instalments. Arsenal's TV is €108M (9 × €12M) and their wages €267M (9/12 of €356.5M). From 2027/28 the books cover a full June-to-May year, and TV is the full €120M.
- **The second season is the realistic one.** Real Madrid nearly break even (€5M profit) on more than €800M of football and commercial income (after a busy transfer window), close to the small profits the real club reports. Manchester City make €40M. The median club makes €15M.
- **Success pays.** Bayern and PSG won their leagues twice, gained reputation (88 → 92, 90 → 94), and their commercial income grew from €400M to €442M.
- **The squeeze at Brentford.** They finished 19th, then 20th. Their wage budget (€2.94M a week) is now below their wage bill (about €3.2M a week), so the board message tells the user to trim wages. Their transfer budget fell from €71M to €11M, then €15M.
- **Le Havre stay small.** About €25M of revenue and a €4–7M budget: a realistic Ligue 1 survival club.
- **Balances keep growing.** This is the main imperfection. Total transfer budgets rose from €3.5bn to €3.9bn, and Arsenal's cash went from €124M to €465M in two years. The calibration assumes each club spends about 80% of its starting budget on transfers each year (the `0.8 × transferBudget` in `costShare`). Computer clubs in Phase 9 only buy when they have a squad gap and a suitable target, so most of them don't spend that much. The unspent money stays in the bank and, through `fromBalance`, slowly raises later budgets. (Arsenal is the user's club in this script, and the script makes no signings for it, which makes its growth the most extreme.)

### Tests
`npx vitest run src/engine/finance.test.ts`: **7 passed**.

| Test | What it checks |
|---|---|
| Merit money by place | 1st in a 20-club Premier League = 19 × €3.5M; last = 0; second tier pays no merit |
| Believable matchday | A 60,000 stadium at reputation 94 earns €4–8M a game; a small 25,000 ground at reputation 55 earns under a third of that |
| Europe places | 1st → Champions League, 5th → Europa League, 6th → nothing |
| Second tier and parachute | Championship TV is under a fifth of Premier League TV; the parachute raises income but keeps it under 80% of the top-flight level; England's schedule is [66, 54, 24]M |
| Ledger matches balance | After a month-start and an ordinary day, the change in balance equals the ledger's profit |
| Season close | After a season, every club has one archived ledger, a new ledger for the new season, a non-negative transfer budget, a positive wage budget, and the user gets a board story |
| Cost cutting | A club at −€50M is flagged `cuts`, and its wage budget is at most 90% of its wage bill |

---

## 14. The Finances screen (`Finances.tsx`)

The screen only displays what the worker sends back. It has six parts:

- **Headline numbers:** cash (red if negative), transfer budget, wage budget, and expected revenue.
- **Wage bill:** a bar of budget used (green, orange above 92%, red above 100% with "Over the board's limit…"), and the highest earner.
- **This season so far:** each income and expense line as a bar, and the running profit.
- **Board forecast:** the plan by source, owner support in words ("None" to "Lavish") and reputation.
- **Past seasons:** income, wages, net transfers, profit and closing cash per archived ledger.
- **The money league:** every club in your league by expected revenue, with budgets and cash.

---

## 15. Decisions and trade-offs

- **Calibrate each club once instead of hand-tuning 96 clubs.** The real wages and budget already describe each club's finances, so solving for the cost share uses that information and needs no extra data.
- **The board assumes you'll finish where you just finished.** It's simple, and a great season is rewarded the next summer.
- **Money arrives in instalments**, so cash flow matters: the summer is tight, and a January signing costs real wages in February.
- **Owner money is real cash.** The owner's investment is paid into the balance as well as added to the budget ("so the budget is backed by real funds", as the code comment puts it). If it only raised the budget, a club could spend money it never had, go into the red and trigger cuts the following summer.
- **Reputation drives commercial income, not results directly.** Sponsors pay for fame, and fame follows results slowly. A 20% pull per season gives that lag.

---

## 16. How to run the checks yourself

```
npx vitest run src/engine/finance.test.ts     # the 7 finance tests
npx tsx scripts/sim-finances.ts 2 fake        # two seasons of books, fast simulator (about 10 s)
npx tsx scripts/sim-finances.ts 3 engine      # three seasons with the real match engine (slower)
npm run dev                                   # then open Finances in a save
```

---

## 17. How to explain this phase in an interview

- "Money follows the real calendar: gate money on match days, wages monthly, TV and sponsors in ten instalments, prize money at the end. Every payment goes through a ledger, and a test checks it always matches the cash."
- "Instead of hand-tuning 96 clubs, I **calibrate each club's cost structure once** from its real wage bill and budget, so season one roughly balances. That fixed a version where most clubs made absurd profits."
- "The board sets budgets from the expected surplus, a slow share of savings and owner money. In the red, the transfer budget goes and wages must fall 10%."
- "The economy still drifts upwards because computer clubs don't spend their whole budget. The next fix is to calibrate on what clubs actually spend, or make them spend more."

---

## 18. Limitations

1. **Balances drift upwards.** The cost calibration assumes 80% of the starting budget is spent every year, but computer clubs spend less. Total budgets rose by about 12% in one season (€3.5bn → €3.9bn). Over many seasons the richest clubs will build up large cash piles.
2. **Relegation can't happen yet.** The "relegated club cuts costs" requirement is met by the `cuts` rule and tested by forcing a negative balance. No club drops a division until Phase 12. When Phase 12 calls `startParachute`, the parachute needs to be in place before `closeSeasonFinances` builds the next season's plan, or the plan must be rebuilt afterwards. Otherwise the first season's parachute won't be counted.
3. **Season one is short.** A save that starts in August misses that August's instalment and June–August wages in its first ledger, so season one's profits are overstated.
4. **Season-one "Expected revenue" (fixed after review).** `initFinances` used to leave `revenueBase` at the snapshot's figure (€824M for Arsenal) until the first summer, so the Finances screen showed a number the game itself did not expect. It now sets `revenueBase` to the game's own plan total when the save starts.
5. **No amortisation.** Transfer fees are paid in full on the day. Real accounts spread them over the contract. This makes big signings look more painful in the books than they really are.
6. **Europe is a flat expectation.** European income depends on the competition and reputation, not on results, because there are no European matches until Phase 12. There is no cup prize money yet either.
7. **Fixed shares.** `costShare` and `wageShare` never change after the start, so a club that transforms itself keeps its original cost structure.
8. **No financial rules.** There's no Financial Fair Play or profit-and-sustainability limit, debt, interest, stadium building or ticket-price choice. Owner wealth never changes. Takeovers will come with Phase 11's real-world events.
9. **Approximate figures.** League TV, ticket prices, brand commercial income and parachute shares are rounded from published figures and will date as real deals change.
10. **Dead code.** `financeSkippedDays` is no longer called and could be removed.

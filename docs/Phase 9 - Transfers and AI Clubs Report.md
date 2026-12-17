# Phase 9: Transfers and AI Clubs Report

**Date:** 10 December 2026
**Result:** Done, apart from loans (not built yet) and the relegation exodus (built and tested, but not yet called). The transfer market works in both directions. You can bid for players, handle counter-offers and wage demands, renew, list and release your own players, and answer bids from other clubs. The 95 computer-run clubs find gaps in their squads and buy within their budgets, sign players from abroad, renew or release expiring contracts, and come after your players. Over a simulated season, fees sit at about 1.0× market value and squads stay between 20 and 31 players. The relegation exodus is written and tested, and Phase 12 will call it when relegation exists. All 18 transfer tests pass.

**Changed since:** transfers and loans were made realistic ([Phase 15](Phase%2015%20-%20Ratings%2C%20Youth%2C%20Injuries%20and%20Transfer%20Realism%20Report.md)); negotiations are calibrated on real fees, loans are negotiated like transfers, clubs have transfer lists and real loans from the first day, and selling works like buying ([Phase 17](Phase%2017%20-%20Transfers%2C%20Scouting%20and%20Squad%20Rules%20Report.md)).

Until now squads only changed through retirements and youth graduates. This phase adds the market, and brings the world's 95 other clubs to life in it.

---

## 1. What was built

| File | What it is |
|---|---|
| `src/engine/transfers/pricing.ts` | The wage model, asking prices, the "won't sell" rules, wage demands, refusals and contract lengths |
| `src/engine/transfers/market.ts` | Windows, completing a move, the user's bids, selling, renewing, listing and releasing, and contract expiry at season end |
| `src/engine/transfers/ai.ts` | The computer clubs: squad needs, choosing targets, signing from abroad, transfer requests, bids for the user's players, surplus listing and releases |
| `src/engine/transfers/exodus.ts` | The relegation exodus (`leaveChance`, `relegationExodus`) |
| `src/engine/transfers/transfers.test.ts` | 18 tests across windows, pricing, the user's actions, computer clubs, the exodus and the daily loop |
| `src/engine/value.ts` | The market value model, refitted on the current data by `scripts/fit-values.ts` |
| `src/engine/season.ts` | `playDay` runs `marketDay` every day; `DayReport` gained `offersToUser`; `playUntil` gained a `stopAfter` check; `endSeason` runs `expireContracts` |
| `src/game/protocol.ts`, `src/game/worker.ts` | Five new worker commands: `bid`, `respondOffer`, `renew`, `release`, `setListed` |
| `src/ui/components/TransferPanel.tsx` | The panel on a player's page: make an offer, or manage your own player's contract |
| `src/ui/screens/Transfers.tsx` | The Transfers screen: offers inbox, available players, done deals |
| `scripts/fit-values.ts`, `scripts/fit-wages.ts` | Least-squares fits of the value and wage formulas to the real data |
| `scripts/sim-market.ts` | Plays a season and summarises every transfer window |
| `scripts/ui-transfers.ts` | Drives the real app in Edge: bids for a player, visits every Transfers tab, plays a week |

---

## 2. Transfer windows

`windowOpen(date)` in `market.ts`: the **summer window runs from 1 June to 31 August** and the **winter window is January**. Fees can only be agreed while a window is open, but **free agents can be signed at any time**, as in real football. `windowStatus` gives the label the UI shows: "Summer window open until 31 August", or "Window closed · reopens 1 January 2027".

Because the summer is now played day by day (see the Phase 8 report), the summer window is 92 real game days in which the computer clubs act.

---

## 3. What a player is worth: the value model (`value.ts`)

Every price in this phase starts from `player.value`. Phase 7 introduced a formula for it. This phase refitted it on the current data with `scripts/fit-values.ts`, which solves the least-squares equations on the logarithm of value for **2,452 real market values**. The fit explains **R² = 0.910** of the variation. The constants in `VALUE_MODEL`:

```
ln(value) = 2.61507
          + 0.17602 × overall
          + 0.0173  × (age − 27)²
          − 0.47694 × max(0, age − 29)
          + 0.03153 × max(0, potential − overall)
```

| Term | What it means |
|---|---|
| `perOverall` 0.176 | Every 5 overall points multiply value by e^0.88 ≈ **2.4** |
| `agePrimeSquared` 0.0173 | Value is lowest at 27 and rises for younger players (the youth premium) |
| `perYearOver29` −0.477 | After 29, value falls by about **38% a year** on top of any rating decline |
| `perGrowthPoint` 0.0315 | Each point of room to grow adds about 3% |
| `softCap` €250M | `250M × tanh(raw / 250M)`: normal at low values, flattening near the cap |
| `floor` €50K | Nobody is worth less |

Examples, from `modelValue` and then rounded by `roundMoney`:

| Player | Value |
|---|---|
| 24 years old, overall 80, potential 84 | €23.5M |
| 20 years old, overall 75, potential 85 | €23.5M |
| 28 years old, overall 85 | €43.5M |
| 32 years old, overall 80 | €6.5M |
| 25 years old, overall 90, potential 92 | €110.0M |

The 20-year-old rated 75 is worth as much as the 24-year-old rated 80, because of youth and growth room. That matches how the real market prices prospects.

*A note on the file:* the comment at the top of `value.ts` listed the old Phase 7 coefficients until this report pointed it out. It now shows the refitted numbers above.

---

## 4. What a player earns: the wage model (`pricing.ts`)

Wage demands need a "market wage" for any player at any club. `scripts/fit-wages.ts` fits one to the **2,549 real wages** in the snapshot, by least squares on log(weekly wage). It gives **R² = 0.910**:

```
ln(weekly wage) = 2.8354
                + 0.0677 × overall
                + 0.0432 × club reputation
                + league offset
                (+ 0.0305 × max(0, age − 30) in the fit; the game uses 0)
```

| League | Offset | Effect versus England |
|---|---|---|
| Premier League | 0 | — |
| LaLiga | −0.1776 | −16% |
| Bundesliga | −0.2279 | −20% |
| Serie A | −0.4133 | −34% |
| Ligue 1 | −0.5606 | −43% |

In plain words, every 10 overall points roughly **double** a wage (e^0.677 = 1.97), every 10 reputation points multiply it by **1.54**, and English clubs pay the most for the same player. Wages have a minimum of €1,500 a week and are rounded to €250, €1,000 or €5,000 steps depending on size (`roundWage`).

**Why the age term is zero.** The fit finds that players over 30 earn about 3% more per year of age. That's real, but it describes veterans still on big contracts they signed at their peak. If the game used it, a 33-year-old would *ask for a raise* every summer as he declined, which is backwards. So `WAGE_MODEL.perYearOver30` is 0, with a comment explaining why. A test checks that a 34-year-old's market wage is never above a 28-year-old's.

| Player, club | `marketWage` |
|---|---|
| Overall 75, Premier League club of reputation 80 | €87K a week |
| Overall 80, same club | €120K |
| Overall 85, same club | €170K |
| Overall 85, reputation-90 Premier League club | €260K |
| Overall 85, reputation-90 Ligue 1 club | €150K |
| Overall 70, reputation-60 Ligue 1 club | €15K |

---

## 5. The asking price

```ts
askingPrice = value × contractFactor(yearsLeft) × importance × statusDiscount × (seller wealth ≥ 4 ? 1.1 : 1)
```

**Contract** (`contractFactor` in `value.ts`): 1.0 with 2+ years left after this season, 0.75 with one, **0.45** in the final year. A club about to lose a player for nothing will take much less.

**Importance** (`importance`), how much the selling club needs him:

| Player's place in the squad | Multiplier |
|---|---|
| One of the club's 3 best players (`squadRank` ≤ 3) | 1.6 |
| A starter in his group (1 keeper, 4 defenders, 3 midfielders, 3 attackers) | 1.35 |
| In the best 16 | 1.05 |
| Fringe player | 0.9 |

**Status** (`STATUS_DISCOUNT`): a player who wants out is cheaper.

| `transferStatus` | Multiplier |
|---|---|
| `none` | 1.00 |
| `unsettled` | 0.92 |
| `requested` (asked to leave) | 0.82 |
| `listed` (club wants to sell) | 0.80 |

**Rich sellers** (owner wealth 4 or 5, such as Chelsea, Manchester City and PSG) add 10%, because they don't need the money.

**Worked example: Caoimhín Kelleher at Brentford.** Overall 83, age 27, value €37.4M, contract to 2030. In 2026/27 that's 3 years past the season's end, so the contract factor is 1.0. He's Brentford's 4th-best player, so not top 3, but he's their best keeper, so he's a starter: 1.35. Status `none`: 1.0. Brentford's owner wealth is 2: 1.0. So €37.4M × 1.35 = **€50.5M**.

**Second example.** A top-3 player valued €60M at a wealth-4 club, in the final year of his contract: €60M × 0.45 × 1.6 × 1.1 = **€47.5M**. Even a star gets cheap when his deal is running down.

---

## 6. When a club won't sell (`notForSale`)

Checked in this order. The first rule that applies gives the reason the UI shows:

1. **Asked to leave or listed:** always available.
2. **Joined less than 182 days ago:** "*X only joined Y recently.*" (This rule applies even to unsettled players.)
3. **Unsettled:** available.
4. **One of the club's 3 best players**, and the buyer's reputation is less than 8 above the seller's: "*…consider X a key player and won't sell.*"
5. **An academy graduate who starts**, and the buyer is less than 10 above: "*…won't sell an academy graduate who starts for them.*"
6. **A starter**, and the buyer is less than 3 above: "*…won't sell a starter to a club that isn't bigger.*"

This is how football works: Brentford will sell Kelleher to Arsenal (reputation 90 against 81, a gap of 9), but Arsenal won't sell their best players to Brentford for any price. A test checks that a club's best player is "key" to an equal club, available to a club 20 points bigger, and always available once he has asked to leave.

---

## 7. Wage demands and refusals

### Wage demand (`wageDemand`)
| Situation | Demand |
|---|---|
| Free agent | 0.9 × market wage at the buying club |
| Moving club | max(market wage at the buyer, current wage × (1.1 + 0.1 × reputation drop ÷ 10)) |
| Renewing at the same club | max(market wage, current wage) × mood |

Mood for renewals: **1.2** if morale is under 40 or the player is unsettled, has asked to leave or is listed; **0.97** if morale is over 75 (happy players give a small discount); **1.05** otherwise.

So a player wants at least a 10% raise to move, at least 1.3× his wage to drop 20 reputation points, and the going rate at a bigger club. Kelleher earns €101K a week at Brentford, but the market wage for an 83-rated player at reputation-90 Arsenal is e^(2.8354 + 0.0677×83 + 0.0432×90) ≈ €230K, so that's his demand.

### Refusing to join (`refusesToJoin`)
- **Devotion:** loyalty 17+ and 5+ years at the club (and not unhappy): "*…is devoted to X and won't leave.*"
- **Big step down:** the buyer is 25+ reputation below his club, ambition 8+ and age under 31.
- **Ambitious and young:** the buyer is 12+ below, ambition 15+ and age under 30.

Veterans will drop down a level; young, ambitious players won't.

### Contract length (`contractYears`)
5 years up to age 23, 4 up to 27, 3 up to 30, 2 up to 32, then 1.

---

## 8. Buying: `userBid`

When you submit an offer, `userBid` checks things **in this order** and stops at the first failure:

| # | Check | Result |
|---|---|---|
| 1 | Player retired | rejected |
| 2 | Already your player | rejected |
| 3 | You are under a transfer ban | rejected |
| 4 | He has a club and the window is shut | rejected: "Free agents can still be signed" |
| 5 | Fee above your transfer budget | rejected: the board won't sanction it |
| 6 | Wage bill + his wage above 102% of your wage budget | rejected: "Sell or release players first" |
| 7 | `notForSale` | rejected with the club's reason |
| 8 | Fee under **70%** of the asking price (`counterFrom`) | rejected: "They'd consider about €X" |
| 9 | Fee under the asking price | **countered** at the asking price |
| 10 | `refusesToJoin` | refused by the player |
| 11 | Wage under his demand | refused: "X wants €YK a week" (stored as `wageAsked`) |
| 12 | Otherwise | **completed** at once |

The order is deliberate: the **board** first, then the **selling club**, then the **player**. That's the real sequence (agree a fee, then personal terms), and it means the reason you see is always the first real obstacle.

### Counter-offers
A bid between 70% and 100% of the asking price gets a counter at exactly the asking price. `TransferPanel` then shows a **"Meet their price: €X"** button. If the player turned down the wage, an **"Agree to €YK"** button re-submits with his demand. The form opens pre-filled with terms that would succeed, because the page runs `negotiationTerms` (the same pricing functions) on its own copy of the world.

### Completing a move (`completeTransfer`)
The fee goes through Phase 8's `bookTransfer`. The player gets the new contract (to 30 June, N seasons from now), a reset `joined` date (starting the 182-day no-resale clock), cleared academy and captain flags, morale of at least 70 and a free shirt number. Pending offers for him become void. A `TransferRecord` is stored, and a news story is posted if the move involves you, costs €30M+ or the player is rated 82+.

**In the app:** `scripts/ui-transfers.ts` started a new save as Arsenal, opened Kelleher's page and submitted the pre-filled offer. He signed for **€50.5M**, the transfer budget fell from **€142M to €91.1M**, every Transfers tab rendered, and a week of play ran with **no page errors**.

---

## 9. Selling, renewing, listing and releasing

| Action | Function | Rules |
|---|---|---|
| Answer a bid | `respondToOffer` | Accepting completes the deal if the player is still yours and the window is open, otherwise the offer expires. Rejecting a player who had asked to leave (or was unsettled) costs him 15 morale. |
| Transfer list | `setListed` | Status `listed`: 20% cheaper, always for sale, and computer clubs score him higher |
| Renew | `renewContract` | Refused if he has asked to leave; refused if it would take the wage bill over 102% of budget; refused below his demand (the demand is returned). On success: new contract, +5 morale, `unsettled` cleared |
| Release | `releasePlayer` | Costs **50% of the wages left** on the contract (`severanceShare`), booked as a transfer expense. A €50K-a-week player with two years left costs about €2.6M |

---

## 10. Contracts at the end of the season: `expireContracts`

`endSeason` calls this for every contract that ends this summer.

**The user's players** whose contracts run out simply leave as free agents, and you get a news story. Renewing is your job during the season, and the contract panel warns "Contract ends this summer. Renew or lose them for nothing."

**Computer clubs** rank their squad by overall and keep a player if he is wanted:

```ts
wanted = (rank ≤ 20 && age ≤ 34)          // a regular, veterans included
      || (rank ≤ 14 && age ≤ 36)          // a good player, even if old
      || (age ≤ 23 && potential ≥ overall + 5)   // a prospect
stays  = wanted && not "requested"
      && !(ambition ≥ 16 && club reputation < 70 && overall ≥ 78)   // ambitious star at a small club leaves
```

A player who stays gets a new contract at his renewal wage demand, for `contractYears(age)`. Everyone else is released to free agency, where other clubs (including you) can sign him.

---

## 11. The computer clubs: `marketDay`

`playDay` calls `marketDay(world, date)` every day. It first expires old offers (pending bids older than 4 days). If no window is open, it stops there. Otherwise it uses a random generator seeded with `hashSeed(seed, "market", date)`, so the same save always has the same market. A test checks this.

### Step 1: transfer requests
Any player whose Phase 7 status is `unsettled` with morale at or below 20 has an **8% chance each day** (`requestChance`) of becoming `requested`. If he's yours, you get a news story: "X hands in a transfer request". That makes him 18% cheaper, always for sale, and more attractive to buyers.

### Step 2: which clubs act today
The 95 computer clubs are shuffled. Each has a **7% chance** of looking at the market on a summer day and **5%** on a winter day (`actChance`), so on a typical summer day about 6–7 clubs are active. Over the 92-day summer window each club acts about 6 times. A club skips its turn if it:

- is under a transfer ban;
- has more than 29 players (`sellAbove`): instead it **lists its two least wanted players** (by Phase 7's `keepScore`);
- has already made 4 signings this summer or 2 this winter (`maxSignings`).

### Step 3: finding the biggest gap (`squadNeed`)
The club's formation gives the number of starters per group. `startersByGroup("4-2-3-1")` is 1 GK, 4 DEF, 5 MID, 1 ATT. From that, `groupShape` measures:

- **level:** the average overall of the club's best XI;
- **weakest:** for each group, the overall of the weakest player who would start;
- **counts:** players per group.

Then, for each group:

```ts
expected = level + norms.offset[group]
thin     = max(0, minGroup[group] − count) × 1.5      // minGroup: GK 2, DEF 7, MID 7, ATT 4
lag      = (expected − weakest[group]) / norms.spread[group]
score    = thin + lag
```

The group with the highest score is the need, and the **target** overall is `max(weakest + 3, expected)`.

**Why the norms?** Across all clubs, the weakest starter in each group usually sits at a different distance from the team's level, and that distance varies by different amounts. `groupNorms` measures both across every computer club, on every market day. On the real data at the start:

| Group | Usual offset from team level | Spread (standard deviation) |
|---|---|---|
| GK | −0.21 | 3.16 |
| DEF | −2.23 | 1.78 |
| MID | −3.90 | 4.35 |
| ATT | +0.32 | 5.65 |

Each gap is judged against what is normal for its group, in units of that group's spread. Without this, one group's natural gap dominates: on the real data, **52 of 95** clubs would name midfield as their biggest need. With the norms the needs spread out: 21 GK, 20 DEF, 31 MID, 24 ATT.

**Worked example: Brentford (4-2-3-1).** Level 81.5. Their weakest starting midfielder is 75; expected is 81.5 − 3.90 = 77.6; lag = (77.6 − 75) / 4.35 = **0.60**. Keepers: expected 81.3, weakest 83, lag −0.54. Defence: −0.39. Attack: −0.57. No group is thin. **Need: a midfielder, target 78.**

### Step 4: choosing a target (`tryToSign`)
If the wage bill is already above 110% of the wage budget (`wageTolerance`), the club does nothing. Otherwise every active player is filtered:

1. not already at the club, and in the needed group;
2. overall between target − 1 and target + 8;
3. age 31 or under if he has a club (no fees for over-31s), or **34 or under for a free agent**;
4. asking price within the transfer budget, and wage demand within the wage room;
5. not `notForSale`;
6. the seller keeps at least 22 players (`minSquadToSell`), unless the player has asked to leave;
7. the player doesn't refuse;
8. if he's one of *your* happy players, only a 25% chance of being considered (`poachUserChance`).

Each survivor is scored:

```ts
score = overall
      + (age ≤ 23 ? 0.3 × (potential − overall) : 0)   // youth upside
      + (transferStatus ≠ "none" ? 1.5 : 0)             // available and keen
      − 3 × fee / budget                                // value for money
      + noise (normal, spread 1)
```

and the club picks at random among the **top three**, so two similar clubs don't always chase the same player.

*Example:* a club with €40M to spend. Player A is 80 overall, aged 27, for €30M: score 80 − 2.25 = **77.75**. Player B is 78, aged 21 with potential 86, for €12M: 78 + 2.4 − 0.9 = **79.5**. The cheaper prospect usually wins.

The AI pays **exactly the asking price**. If the chosen player is yours, it doesn't buy him. It makes you an offer instead (step 6).

### Step 5: signing from abroad (`signFromAbroad`)
Real clubs buy from Portugal, the Netherlands, Brazil and elsewhere every window. Without that flow, talent would only leave the five leagues (Phase 7 sends good veterans "abroad"). Clubs below reputation 82 look abroad *first* 20% of the time, and any club with no domestic target looks abroad 35% of the time.

The import is generated: a position in the needed group, age 20–28, overall target −1 to +3 **capped at 83**, attributes built from the world's real position profiles, and a name from one of 29 nationalities (`abroadNations`). His fee is `modelValue × 0.55–0.85`, because clubs outside the big five sell for less. The buyer pays, and nobody inside the game receives it.

### Step 6: bids for your players
If a computer club's choice is your player, it creates a **pending offer**: the asking price × 0.88–1.02, his wage, and contract years. The offer expires after 4 days (`offerDays`), and a news story tells you to answer it in Transfers. Only one pending offer per player is allowed at a time.

### Step 7: end of window
On 31 August and 31 January, any computer club with more than 31 players (`releaseAbove`) releases its least wanted players (by `keepScore`) until it has 31.

### `AI_TUNING` at a glance

| Constant | Value | Purpose |
|---|---|---|
| `actChance` | summer 0.07, winter 0.05 | Daily chance a club looks at the market |
| `maxSignings` | summer 4, winter 2 | Signings per club per window |
| `abroadChance` | 0.35 | Look abroad when nobody at home fits |
| `abroadFirstChance` / `abroadFirstBelowRep` | 0.2 / 82 | Smaller clubs scout abroad first |
| `abroadMaxOverall` | 83 | Ceiling for players bought from abroad |
| `sellAbove` | 29 | Above this, list surplus instead of buying |
| `minSquadToSell` | 22 | A club this small won't sell (unless the player asked to go) |
| `wageTolerance` | 1.1 | Computer clubs may run wages to 110% of budget |
| `releaseAbove` | 31 | Released down to this on the window's last day |
| `minGroup` | GK 2, DEF 7, MID 7, ATT 4 | Below this a group counts as thin |
| `requestChance` | 0.08 | Daily chance an unhappy player asks to leave |
| `poachUserChance` | 0.25 | Chance a club bids for one of your happy players |

---

## 12. The relegation exodus (`exodus.ts`)

When Juventus were relegated in 2006 after Calciopoli, the squad split in a telling way. **Buffon, Del Piero, Nedvěd and Trezeguet stayed**: club legends, settled, and in Del Piero's case the captain. **Cannavaro, Zambrotta, Thuram, Emerson and Ibrahimović left** for Real Madrid, Barcelona and Inter: ambitious players in their prime who could walk into any top side, several of them recent arrivals.

`leaveChance(player, date)` builds the chance that a player at a relegated club asks to leave from exactly those ingredients (`EXODUS_TUNING`):

```
chance = 0.15                                   base
       + 0.035 × (overall − 70)                 good enough to have offers
       + 0.03  × (ambition − 10)
       − 0.035 × (loyalty − 10)
       + 0.25  if he joined less than 2 years ago   no roots
       − 0.35  if academy graduate
       − 0.25  if 6+ years at the club
       − 0.15  if captain
       − 0.20  if 32 or older
clamped to 0 … 0.95
```

### Worked examples

**1. The recent star (the Ibrahimović type).** Overall 84, ambition 17, loyalty 5, joined a year ago, aged 27:
0.15 + 0.49 + 0.21 + 0.175 + 0.25 = 1.275, capped at **95%**.

**2. The academy captain (the Del Piero type).** Overall 80, ambition 9, loyalty 18, academy graduate, 8 years at the club, captain, aged 30:
0.15 + 0.35 − 0.03 − 0.28 − 0.35 − 0.25 − 0.15 = −0.56, clamped to **0%**.

**3. An ordinary squad player.** Overall 72, ambition 10, loyalty 10, 3 years at the club, aged 26:
0.15 + 0.07 = **22%**.

**4. The good veteran (the Nedvěd type).** Overall 82, ambition 12, loyalty 12, 4 years at the club, aged 33:
0.15 + 0.42 + 0.06 − 0.07 − 0.20 = **36%**.

`relegationExodus(world, clubId)` rolls for each player, with a generator seeded by save, club and season:

- **Leavers** become `requested` with morale capped at 35. That makes them 18% cheaper and always for sale, so computer clubs will pick them off in the next window.
- **Stayers rated 72+** get +5 morale.
- Two news stories follow: "*Exodus at X after relegation*" (naming the leavers) and "*Y pledges future to X*" (naming the best stayers).

**Not wired in yet.** No club is relegated until Phase 12 adds the second divisions. Phase 12 will call `relegationExodus` (and Phase 8's `startParachute`) for each relegated club. The tests check the pattern directly: a recent, ambitious, disloyal star has over 60% chance, an academy captain under 5%, and in a mixed squad fewer than half the leavers are academy products.

---

## 13. The page and the worker

The engine runs in a Web Worker. The page sends commands defined in `src/game/protocol.ts`. Phase 9 added five:

| Command | Worker calls | Notice shown |
|---|---|---|
| `{ type: "bid", bid }` | `userBid` | The offer's reason ("X signs for Arsenal", "They want €52.0M", …) |
| `{ type: "respondOffer", offerId, accept }` | `respondToOffer` | "X has been sold", "Offer rejected", or "no longer available" |
| `{ type: "renew", playerId, wage, years }` | `renewContract` | The outcome and reason |
| `{ type: "release", playerId }` | `releasePlayer` | "X is released. Settlement: €YM." |
| `{ type: "setListed", playerId, listed }` | `setListed` | — |

After every command the worker saves the world to IndexedDB (`writeWorld`) and sends it back. The result message travels in `world.notice`, which `TransferPanel` shows under the form.

**Multi-day play stops for offers.** `playDay` now returns `offersToUser`, and `playUntil` takes a `stopAfter(report)` check. For the "to next match", "week" and "to season end" modes, the worker passes `(r) => r.offersToUser > 0`. So if a club bids for one of your players, the simulation stops on that day, and you can answer before the 4-day expiry instead of finding out after the bid has lapsed.

### The screens
- **Player page (`TransferPanel`).** For another club's player: asking price (or "Not for sale" and why), wage demand, your budget, the window, and the offer form. For your own: pending bids with Accept/Reject, a renewal form showing his demand, a Transfer list toggle, and a two-step Release button showing the settlement.
- **Transfers screen.** **Offers** (bids for your players, and your last 15 bids with outcomes), **Available** (top 60 listed, unhappy or free players, by position group), and **Done deals** (your league, all five, or your club).

---

## 14. The tuning story

Each of these problems showed up in `sim-market.ts` runs, and each fix is still visible in the code.

| Problem | Fix |
|---|---|
| **Ping-pong transfers:** one keeper moved 6 times | `notForSale` refuses any sale within **182 days** of joining, so a player who has just moved can't be flipped again. A test checks nobody moves twice in a window |
| **Starters sold too easily** | Tighter `notForSale`: top-3 players only go to clubs 8+ reputation bigger, academy starters to clubs 10+ bigger, other starters to clubs 3+ bigger |
| **Keepers were 26% of all moves** (a keeper is only about one squad place in nine) | Three changes together: `groupNorms` judges each group's gap in units of its own spread; `minGroup.GK` is 2, so a club with two keepers isn't "thin"; starters (first-choice keepers included) are only sold to bigger clubs. Now **about 15–17%** |
| **Squads thinned to 16 players** | `minSquadToSell` 22: a club with 22 or fewer players won't sell unless the player asked to go |
| **Too few players aged 33+** | AI clubs renew more veterans (rank ≤ 20 up to 34, rank ≤ 14 up to 36); free agents up to 34 can be signed; free-agent wages at 0.9× market; `wageTolerance` 1.1; softer retirement in `development.ts` (now 5% at 32, 10% at 33, 20% at 34, 35% at 35, 50% at 36, 70% at 37, 85% at 38+, down from the 10/20/35/50/65/80/90% in the Phase 7 report) |
| **Players from abroad cost over €100M** | Their overall is capped at **83**, and they're priced at **0.55–0.85×** model value |

On the veterans: a four-season census (`npx tsx scripts/sim-careers.ts 4`, seed 7) gives **199 → 138 → 102 → 76 → 99** players aged 33+. It usually settles around 80–125, against about 175 in the real leagues. That's better, but still short (see Limitations).

---

## 15. Results

### One season of the market
`npx tsx scripts/sim-market.ts 1 fake` plays a season from the real data with the fast stand-in simulator (match results don't affect the market directly, and the real engine was being recalibrated). The script plays as the first Premier League club (Arsenal) and makes no signings for it. It took 7.1 s.

| Window | Moves | Transfers | Free | Abroad | Releases | Total fees | Median fee | Max fee | Median fee/value |
|---|---|---|---|---|---|---|---|---|---|
| Summer 2026 (12 Aug → 1 Sep, the save starts mid-window) | 80 | 58 | 0 | 22 | 17 | €1,283.3M | €11.5M | €91.0M | 1.00 |
| Winter 2027 | 52 | 40 | 0 | 12 | 0 | €862.0M | €12.0M | €84.0M | 1.00 |
| Summer 2027 (full window) | 204 | 145 | 16 | 43 | 0 | €3,794.6M | €13.0M | €204.0M | 0.98 |

**Biggest deals:**
- Summer 2026: Lamine Camara (86) Monaco → Real Madrid €91.0M; Nicolò Barella (88) Inter → Man City €70.5M; Giuliano Simeone (85) Atlético → Liverpool €56.0M.
- Winter: Donyell Malen (89) Roma → Barcelona €84.0M; Duje Sučić (83) from abroad → Inter €52.0M.
- Summer 2027: Arda Güler (93) Real Madrid → PSG €204.0M; Florian Wirtz (91) Liverpool → Real Madrid €149.5M; Jérémy Doku (89) Man City → Inter €103.5M; Luis Díaz (92) Bayern → Barcelona €90.0M; Jude Bellingham (89) Real Madrid → Man City €89.5M.

**Squad sizes** after each window: min 20 / median 26 / max 31, then 20 / 27 / 31, then 22 / 26 / 30. **Free agents:** 17, 17, then 168 after the second summer (the end-of-season contract expiries).

**Moves by position group** over the whole run (336 moves): **MID 111 (33%), DEF 97 (29%), ATT 76 (23%), GK 52 (15%)**.

**Bids for the user's players:** 2, both Atlético Madrid €27.0M for Jurriën Timber (the script declines them).

### What the numbers show
- **Fees match values.** The median fee is 0.98–1.00× the player's value in every window. That is the "Done when" condition. It is almost by construction, since the AI pays the asking price, and the asking price starts from value (see Limitations).
- **Squads stay balanced.** No squad falls below 20 or rises above 31, and the position mix of moves is sensible, with keepers at 15% instead of the earlier 26%.
- **Big names move, mostly to believable places.** Most top deals go to clubs at least as big as the seller, and smaller clubs fill gaps from abroad. A few are surprising: Rodrygo went from Real Madrid to Leeds (€32M), and Lautaro Martínez from Inter to Nottingham Forest (€81M). The rules allow such moves when the player isn't one of the seller's ranked starters, or has asked to leave.
- **The full summer window is busy**: 204 moves, about 2 per club. Real windows also include many loans, which the game doesn't have yet.

### Tests
`npx vitest run src/engine/transfers/transfers.test.ts`: **18 passed**.

| Area | Tests |
|---|---|
| Windows | Open 1 Jun–31 Aug and in January only |
| Pricing | Better players and bigger clubs pay more, and older players never more; key players and long contracts cost more, a final-year contract under half, listed players less; the best player is kept unless a bigger club comes or he asks to go; contract lengths |
| The user's actions | A bid at the asking price and wage completes and charges the budget; 80% gets a counter, 30% a no; a low wage is refused with the demand recorded; no fee deals while the window is shut, but free agents can be signed; renew below and at demand, then release (costs cash); accepting a bid sells the player |
| Computer clubs | Formations to starters per group; a club with no keeper needs one; a full August of trading keeps every squad at 15+, nobody moves twice, and the same seed repeats exactly; expiring contracts: the user's player leaves, most AI players renew to a later year |
| Exodus | Recent ambitious star over 60%, academy captain under 5%; in a mixed squad leavers become `requested`, fewer than half are academy products, and the "Exodus" story is posted |
| Daily loop | `playDay` through August runs the market and produces transfers |

---

## 16. Decisions and trade-offs

- **Fitted formulas, not hand-made tables.** Prices stay in line with the real market, and refitting after a data update is one script run. The one deliberate departure is the zero wage age term: a pattern in the data (old players on old contracts) isn't a rule for what a player should ask.
- **The AI uses the same rules as you.** Computer clubs call the same `askingPrice`, `notForSale`, `wageDemand` and `refusesToJoin`. Nobody gets a discount you can't get.
- **Gaps judged against what's normal** for each position group. That was the change that stopped the keeper merry-go-round.
- **Talent flows in from abroad** through generated imports, without needing data for other leagues.
- **Your squad is yours.** Computer clubs never take your players directly. They make offers that stop the simulation and wait for your answer.

---

## 17. How to run the checks yourself

```
npx vitest run src/engine/transfers                 # the 18 transfer tests
npx tsx scripts/sim-market.ts 1 fake                # a season of windows, fast simulator (about 10 s)
npx tsx scripts/fit-values.ts                       # refit the value model (n=2452, R2=0.910)
npx tsx scripts/fit-wages.ts                        # refit the wage model (n=2549, R2=0.910)
npm run build && npm run preview                    # then, in another terminal:
npx tsx scripts/ui-transfers.ts http://localhost:4173 test-results/ui-transfers p776689
```

---

## 18. How to explain this phase in an interview

- "Prices come from **regression models fitted to real data** (R² 0.91 for both value and wages). I set the wage age term to zero on purpose, so declining veterans don't ask for raises."
- "A bid goes through the board, then the selling club, then the player, so the user always sees the first real obstacle."
- "Computer clubs find their weakest group **relative to what's normal for that group**, then score affordable candidates on quality, youth upside and value for money. That fixed keepers being a quarter of all transfers."
- "The relegation exodus models Juventus 2006: ambition, ability and being a recent signing push players out; loyalty, academy roots, long service and the captaincy keep them."

---

## 19. Limitations

1. **No loans.** The Phase 9 spec lists loans, and `Player.loanFrom` exists, but no loan deals are made yet.
2. **The exodus isn't called yet.** It waits for Phase 12's relegation. Until then the Juventus pattern is shown by the tests, not by a real relegation in a save.
3. **The AI always pays the asking price.** There's no haggling, no bidding wars and no counter-offers between computer clubs. That's why the fee/value ratio is so close to 1.00: the check confirms the prices are sensible, not that negotiation is realistic.
4. **Counter-offers are one step.** A lowish bid is countered at the full asking price. There's no meeting in the middle, and the club never accepts a bid just under its price.
5. **Too few veterans.** Players aged 33+ settle around 80–125, against about 175 in reality.
6. **The free-agent pool grows.** It goes from 181 to 356 over four seasons in the census. Many released players are never signed and eventually leave the game.
7. **Imports are a one-way money sink.** Fees for players from abroad leave the game, and the five leagues never sell abroad for a fee (Phase 7's "moved abroad" players leave for free).
8. **The sim script's offer handling (comment fixed).** `sim-market.ts` turns down bids for the user's players on purpose, so the user's squad stays as it is. Its comment wrongly said it accepted them; that is now corrected. It means the script never tests the user selling a player; the unit tests cover that.
9. **Fee/value uses today's value.** The script divides each fee by the player's value *at the end of the run*. For the first summer's deals that value has been revised once by the summer's development, which adds a little noise to the ratio.
10. **Mid-window starts.** A save starting on 12 August gets only 20 days of its first summer window.
11. **Generous move wages.** A player's demand is the market wage at the *buying* club, so moving up can double his pay (Kelleher: €101K → €230K a week). That's realistic for big moves, but it makes signing from smaller clubs expensive in wages.
12. **Occasional odd moves down.** Non-starters and unhappy players can be sold to much smaller clubs, which produces deals like Rodrygo to Leeds. A rule weighing the player's fame, not just his squad rank, would make these rarer.
13. **Small inconsistencies in comments.** The header of `value.ts` lists the old coefficients. The comment in `ai.ts` says clubs "list" players who ask to leave, but the code only marks them `requested`, which has the same effect on price and availability.

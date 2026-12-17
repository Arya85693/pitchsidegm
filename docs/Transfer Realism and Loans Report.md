# Transfer Realism and Loans Report

**Date:** 10 December 2026

**Result:** Done.

**Changed since:** selling rules 8 to 10 measure gaps in transfer pull, not reputation (an ambitious player under 29 won't drop more than 5 points of pull) ([Phase 15](Phase%2015%20-%20Ratings%2C%20Youth%2C%20Injuries%20and%20Transfer%20Realism%20Report.md)). Loans: at most 6 loanees over 21 at a club (players 21 and under don't count; computer clubs take 9 at most), a loan can end on its agreed date, the wage share is negotiated in talks with a tension bar, and a smaller club lends a bigger one any player but its best three ([Phase 17](Phase%2017%20-%20Transfers%2C%20Scouting%20and%20Squad%20Rules%20Report.md)).
- Clubs now need a reason to sell, and players need a reason to move.
- Top clubs keep their best players and only lose them in summer, to a clearly bigger club.
- Rivals almost never sell to each other. Ordinary players can still move anywhere.
- Each squad's status is now visible and separate: transfer listed, loan listed, wants out, unsettled.
- Loans exist in both directions. The borrower and the parent club split the wage.
- All 127 tests pass, and the type check is clean. The new browser check (`scripts/ui-loans.ts`) passes all 10 checks with no page errors.

---

## 1. The problem

A two-season simulation (seed 9) of the old market showed:
- 87% of players sold were not listed and not unhappy. Clubs sold whoever a buyer wanted, as long as the fee was right.
- Barcelona sold Joan García to Real Madrid.
- Big clubs sold first-team players in January.
- Manchester City bought four backup goalkeepers.
- Players were sold on again a few months after joining.

---

## 2. What was built

| File | What it is |
|---|---|
| `src/engine/transfers/policy.ts` | **New.** When a club will sell: windows, European places, doomed clubs, first-team and notable players, the selling rules (`sellerBlock`) |
| `src/engine/transfers/rivals.ts` | **New.** 54 researched rivalries in three tiers, with the real transfer history behind each |
| `src/engine/transfers/loans.ts` | **New.** Loan terms and the user's loan requests (`loanTerms`, `userLoanBid`) |
| `src/engine/transfers/ai.ts` | Squad reviews once per window. Clubs only buy players who would start; they loan players in and out |
| `src/engine/transfers/market.ts` | `startLoan`, `endLoans`, loan offers in the inbox, the loan list |
| `src/engine/transfers/pricing.ts` | `notForSale` replaced by `sellerBlock`. Players in their prime refuse big steps down |
| `src/engine/finance.ts` | `weeklyWageFor` / `weeklyWageBill`: the wage split for loanees |
| `src/engine/types.ts` | `Player.loanFrom`, `Player.loan`, `statusReason`, and the new `loanListed` status |
| `src/engine/season.ts` | Loans end at the close of the season, before players develop |
| `src/game/protocol.ts`, `src/game/worker.ts` | New `loanBid` command. `setListed` takes a `kind` (transfer or loan list) |
| `src/ui/components/bits.tsx` | `StatusTag`: the shared chip ("Transfer listed", "Loan listed", "Wants out", "Unsettled", "On loan") |
| `src/ui/components/TransferPanel.tsx` | Loan list button, "Ask about a loan", the on-loan panel, loan offers |
| `src/ui/screens/Transfers.tsx` | Filters by status, a Loans panel (out on loan / on loan with you), "Loan" in done deals |
| `src/ui/screens/Squad.tsx`, `Player.tsx` | Status chips; the player page shows the reason and the loan's end date |
| `scripts/ui-loans.ts` | Browser check: filters, a loan request, loan-listing your own player, done deals |

---

## 3. When a club will sell (`sellerBlock`)

The rules are checked in this order. The first one that applies decides.

1. **On loan:** can't be sold. He belongs to another club.
2. **Recent signing:** not sold within a year of joining if he is notable, or within six months otherwise. The exception is a player who asks to leave.
3. **Ordinary player:** free to move between any clubs. A player is **notable** if his overall is at least 80 or his value is at least €20M; everyone else is ordinary.
4. **Rivals:** a notable player is almost never sold to a rival. Each player gets one dice roll per season, so it is either possible all season or not at all. The chance depends on the rivalry tier:
   - tier 1: 3% (e.g. Real Madrid–Barcelona, Roma–Lazio, Dortmund–Schalke);
   - tier 2: 12%;
   - tier 3: 35% (pairs that have traded before, such as Arsenal–Manchester United after van Persie).
5. **Listed or asked to leave:** the club will sell.
6. **Notable squad player** (not in the first team): kept as cover, unless he is loan-listed or unsettled.
7. **January:** no first-team player is sold. *(Replaced later by rules fitted to real January windows: see the January Transfers and Surprise Seasons report.)*
8. **One of the club's three best players:** sold only to a clearly bigger club, at least 4 reputation points bigger, or 7 if the seller is in a European place. A European club's star must also be ambitious enough to want the move.
9. **Academy graduate who starts:** needs a buyer at least 10 reputation points bigger.
10. **Any other starter:** needs a bigger club, at least 1 point bigger, or 3 for a European club.

"European place" comes from the current table once eight matches have been played. Before then it comes from last season's table.

The rivalries were researched. Some famous rivals do sell to each other, so they were left out on purpose: Bayern–Dortmund, Arsenal–Chelsea, Arsenal–Man City, Liverpool–Chelsea, Milan–Juventus, Barcelona–Atlético. Each pair in `rivals.ts` carries a note on the history behind its tier.

---

## 4. Why players become available

Once per window, every computer club reviews its squad (`reviewSquads`). Each status comes with a reason, shown on the player's page.

| Status | When | Reason shown |
|---|---|---|
| Transfer listed | Too many players in an area (more than 3 keepers, 9 defenders, 13 midfielders and forwards) | "Surplus at keeper / at the back / at his position" (a prospect is loan-listed instead) |
| Transfer listed | Squad over the size limit | "Squad too big" |
| Transfer listed | A new signing takes his place | "Pushed down the pecking order by …" |
| Transfer listed | Out for 100+ days, 28 or older, outside the top 3 (35% chance) | "Long-term injury" |
| Transfer listed | 33 or older and out of the first team (35% chance) | "Winding down his career" |
| Transfer listed | The club is in money trouble: its two most valuable players | "Club needs to raise money" |
| Transfer listed | January at a doomed club, contract ending | "Contract running out" |
| Loan listed | 21 or under and behind the starters, or 23 or under with room to grow | "Needs first-team football" |
| Wants out | Ambitious and not getting minutes | "Wants regular football" |
| Wants out | January at a doomed club: good, ambitious players | "Wants to avoid relegation" |
| Wants out | After relegation | "Wants to leave after relegation" |
| Unsettled | Unhappy with playing time | — |
| Transfer / loan listed by you | Your choice on the player's page | "Listed by the manager" / "The manager wants him playing elsewhere" |

A **doomed club** is in the relegation places after at least 17 games and at least 6 points from safety. The January relegation rule applies to your club as well.

---

## 5. What clubs buy

- A club only buys a player who would **start**. Two exceptions: a prospect (21 or under, with potential above the starter), or a cheap squad player.
- Goalkeepers:
  - clubs keep their number one;
  - a club buys a backup keeper only when it is short of keepers;
  - the backup is cheap (€5M at most).
- Signings from abroad follow the same rule: only players who would start, unless the squad is thin.
- Players in their prime turn down big steps down:
  - a drop of more than 25 reputation points is refused unless the player has almost no ambition;
  - a drop of more than 15 points is refused by ambitious players under 30.

---

## 6. Loans

- **Who can go on loan:**
  - any player on the **loan list**;
  - a young player (23 or under) outside the first team.
  - A club won't lend a first-team player unless he is loan-listed.
- **The player must agree.** He refuses if he wouldn't play at the borrowing club: he must be inside its best eleven plus one at his position.
- **Wages are split:**
  - The borrower pays a share: 50%, 75% or 100%.
  - The parent club pays the rest.
  - For a loan-listed player, the parent accepts as little as 50%. For anyone else it wants at least 75%.
  - The wage bill and the board's wage limit count only the borrower's share.
- **Length:** until 30 June. At the end of the season every loanee goes back to his club.
- **Limits:**
  - at most 3 players on loan at one club;
  - loans can only be agreed while a window is open;
  - a loanee can't be sold, released or given a new contract by the borrower.
- **Computer clubs:**
  - borrow loan-listed players who would start for them, from clubs no more than 3 reputation points smaller;
  - lend their own young fringe players;
  - can ask to borrow yours, which arrives in your Offers inbox.

### In the game

- **Your own player:** use "Transfer list" or "Loan list" on his page.
- **Another club's player:** the Loan box shows the minimum wage share his club wants. Pick a share, then "Ask about a loan".
- **Transfers screen:**
  - **Offers** has a Loans panel: players out on loan and players on loan with you, with the wage share and return date.
  - **Available** filters: Everyone available, Transfer listed, Loan listed, Wants out, Free agents.
  - **Done deals** shows "Loan" in the fee column.

---

## 7. Results

Audit of two seasons on seed 9 (`transfer-audit.ts`, kept outside the repo):

| | Before | After |
|---|---|---|
| Rival sales | Barcelona sold Joan García to Real Madrid | 1 in two seasons (Grimaldo, 31, Atlético → Real Madrid, tier 2) |
| First-team sales in January | Several big ones | None by European or top clubs |
| Backup keepers bought by top clubs | 4 at Man City alone | 1 across all clubs |
| A European club sells a top-3 player | Common, to anyone | 11, all to clearly bigger clubs (e.g. Gueye, Villarreal → Brighton) |
| Loans | None | 16 / 30 / 56 in the first three windows |

**Summer 2027:** 443 moves.

| Kind of move | Count |
|---|---|
| For a fee | 239 |
| Free | 51 |
| From abroad | 97 |
| Loans | 56 |

The most common reasons behind moves:

| Reason | Moves |
|---|---|
| Needs first-team football | 126 |
| Wants to leave after relegation | 39 |
| Wants regular football | 25 |

What is left:
- About 25 players were sold on within a year. They are ordinary players, which the rules allow after six months.
- 14 squad players at big clubs stepped down for minutes, e.g. Lunin (Real Madrid → Lens) and Chevalier (PSG → Brighton). That is how such moves happen in real football.
- Ordinary players still move without a listing, which is by design.

---

## 8. Tests

`transfers.test.ts` gained suites for:
- the selling rules (fringe, January, European, rival, recent signing);
- loans (wage split and return, the wage-share counter, the first-team block, refusal);
- signings from abroad (no non-starting keeper).

Full suite: 13 files, 127 tests, all passing.

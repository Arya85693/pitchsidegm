# Phase 17: Transfers, Scouting and Squad Rules Report

**Date:** 11 to 16 December 2026
**Result:** Done. The transfer market now works the way real clubs deal. A chief scout reads your squad and names players you can afford who suit your system. Buying is a negotiation against a hidden walk-away price, with fees calibrated on 7,604 real transfers. The club gets angrier the further below its price you bid. You can offer instalments, add-ons, sell-on clauses or a player in part-exchange. Selling and loans use the same kind of talks. Saves start with the season's real loans (about 780) and with transfer and loan lists picked from real playing time. Squad lists follow each league's own rules, the bench follows each competition's rules, and generated players get believable names from 201 nations. The game writes its own transfer rumours. Real-world sanctions no longer hit your club. The 136 tests for these parts pass.

Phase 9 built a working market: bids, counter-offers, wage demands and computer clubs that buy. Phase 15 made it realistic: clubs need a reason to sell, and rivals rarely deal. This phase is about **the decisions you make in the market**: whom to sign, what to pay, how to haggle, whom to sell and whom you can register. It came out of 22 commits over six days.

One idea runs through it. **Every number the club uses is hidden, and the scout gives you an estimate.** You never see the selling club's walk-away price or a buyer's limit. You see a range, narrower for leagues the scout knows. That is what makes it a negotiation and not a price list.

---

## 1. What was built

| File | What it is |
|---|---|
| `src/engine/transfers/recommend.ts` | The chief scout's recommendations: squad needs unit by unit, then affordable targets for each |
| `src/engine/transfers/negotiation.ts` | All talks: transfer bids, personal terms, renewals, loan talks, computer clubs' bids for your players, rivals, deadline day, payments |
| `src/engine/transfers/pricing.ts` | `FEE_MODEL`: how a selling club values a player (age, contract, importance, big-fee damping) |
| `src/engine/transfers/policy.ts` | `sellerTerms`: whether a club sells, and the premium it asks (your summer and January routes) |
| `src/engine/transfers/advice.ts` | The scout's advice on what to pay, now including system fit |
| `src/engine/transfers/grade.ts` | Deal grades A+ to F against what similar players cost; sales graded from the seller's side |
| `src/engine/transfers/promises.ts` | Playing-time promises and what breaking one costs |
| `src/engine/transfers/listing.ts` | Who computer clubs transfer-list or loan-list, from playing time |
| `src/engine/transfers/loans.ts` | Loan rules: wage shares, smaller clubs lending to bigger ones, the 6-loanee limit, options on real loans |
| `src/engine/transfers/owners.ts` | Clubs with the same owner (City Football Group, BlueCo, Red Bull and others) |
| `src/engine/transfers/ai.ts` | Computer clubs: bids for your players, opening lists, January recalls, taking up options |
| `src/engine/registration.ts` | League lists: Süper Lig foreign list, team-sheet minimums, starting squads kept, signings that must fit |
| `src/engine/matchday.ts` | `BENCH_SIZES`: substitutes a club may name in each competition |
| `src/engine/match/engine.ts` | The 3-stoppage limit for your side; players out of position play below themselves |
| `src/engine/names.ts`, `pipeline/names.py`, `pipeline/data/names/*.json` | Names for generated players, from 201 nations' name lists |
| `src/engine/rumours.ts` | The game's own transfer rumours and what they do to a player |
| `src/engine/realworld.ts` | Real sanctions reported but not applied to your club; old-season news skipped |
| `src/engine/scouting/similarity.ts` | `bestAttributes`: the scout's "Best at" |
| `pipeline/build_world.py`, `pipeline/parse.py` | Real loans read from FotMob, with parent club, end date and wage split |
| `src/ui/components/Talks.tsx`, `NegotiationDesk.tsx`, `TransferPanel.tsx` | The talks screens, the tension meter and the Negotiations tabs |
| `src/ui/components/SubPlanner.tsx` | The team screen for live substitutions |
| `src/ui/screens/Transfers.tsx`, `Scout.tsx`, `Squad.tsx`, `News.tsx` | Recommended tab, fit in the scout search, list status on the squad screen, Rumours section |
| `scripts/sim-fees.ts` | Fees over simulated seasons against the real record |

Two words are used throughout:
- **Pull:** how strongly a club attracts players. It is 60% this season's reputation and 40% prestige (its history). It is explained in the Transfer Pull Report.
- **System fit:** how well a player suits your manager's tactics, from −1 to +1 (`systemFit` in `managers.ts`). It is shown in steps: Ideal (0.4 or more), Good (0.15), OK, Poor (below −0.15) and Bad (below −0.4).

---

## 2. The chief scout's recommendations (`recommend.ts`)

Transfers → Recommended. `recommendSignings(world)` reads your squad against your formation in seven **units**: keepers, centre-backs, full-backs, central midfield, attacking midfield, wingers and strikers. For each unit it collects reasons, each with a weight:

| Reason | When | Weight |
|---|---|---|
| Depth | Fewer fit players than places plus cover (three keepers). Out six weeks or more doesn't count | 1.2 per player short |
| Quality | The weakest starter sits below the team's level by more than is normal for that unit at all clubs (more than 0.6 standard deviations) | the size of the gap |
| Results | Goals conceded or scored in the worst 40% of the league (after 5 games) | 0.8 |
| Form | An outfield starter averages 0.4 or more below the team's match rating (5+ games) | 0.6 |
| What's coming | Starter aged 31+ (keepers 34+), contract ending, on loan, listed or asked to leave | 0.4 to 0.7 (more for older starters) |

A unit becomes a need when its weights add up to 0.9 or more, and urgent from 2.2. The scout shows up to four needs. Depth problems place by place (`depth.ts`: a position only one player can fill, a backup far weaker than the starter, no old heads) are added as needs too.

### Why back a young starter instead of replacing him?
A 21-year-old keeper rated 74 looks like the weakest link. But if he is still improving, signing a 78 over him would block his growth. So a starter who is 23 or under, has 3+ points of growth left, and gained at least a point last summer is **backed**: the scout says "back him rather than replace him", and goals conceded behind a young keeper count against the defenders in front of him. Once his progress stalls he counts like anyone else (`stillImproving`).

### Choosing targets
For each need the scout looks at every player outside your club:
1. A quick cut on rating, age (33 or under) and market value. **System fit counts from this first cut** (17a5eded), as 1.5 rating points for a perfect fit, so a player made for your system isn't dropped before he is looked at. Nobody Poor or Bad for your system is ever suggested.
2. The best 25 get a full check: the club's real asking price, his wage demand, the registration rules and whether he'd come.
3. They are scored on what he adds to the unit, growth if he is 23 or under, age (30+ costs points), his injury record, and the fee and wage against your budgets.

Up to four **targets** must fit your transfer budget and wage room. If nobody fits, the scout still names someone (1cc1ed03):
- **Worth stretching for:** players who would help but cost up to four times your budget (or the budget plus €25M), with how far over: "€6.5M over your budget: sell first, or offer instalments."
- **To watch:** players not for sale now whose contracts end within a year: cheaper next window, free after.

### The scout's fee advice and system fit
The scout's advice on what to pay (`advice.ts`) also counts fit since 17a5eded: a perfect fit makes a player worth up to 15% more to you, so the "poor value above" line moves up for him and down for a bad fit. The text says so: "He is made for your system: worth paying a little more for."

### "Best at" (866e7823)
Each scout result gives a player's two best skills. It used to pick the attributes most unusual for his position group, so Yamal was "best at tackling (77)" and Courtois at "finishing (29)". Now `bestAttributes` only looks at attributes that count towards his position's rating (weight 0.06 or more), takes the highest, and adds a small nudge (up to ±4 points) for ones that stand out in his group. Yamal is now best at dribbling and crossing, Haaland at finishing and strength, Courtois at goalkeeping. The similar-players search still compares the full profile.

The player search was also reordered on 16 December (841a7dba): fit first (in its steps), then rating, potential and value. A position search lists main-position players first, then those who also play there ("Also plays here": listed there, or within 2 of their best rating in their own group).

---

## 3. What a player costs (`pricing.ts`)

Fees were calibrated on **7,604 real fees with a market value**, for transfers involving top-five-league clubs, 2013 to 2025 (a Transfermarkt export). The commit title says "since 2000", but the docs and `scripts/sim-fees.ts` use 2013 to 2025.

The selling club's **valuation** is:

```
market value × age factor × contract factor × importance × status × rich owner
```

- **Contract:** 1 with two or more years left, 0.75 with one, 0.45 in the final year.
- **Importance:** 1.25 for the club's best three, 1.12 for a starter, 1 for the top 16, 0.95 for the rest.
- **Status:** listed 0.8, asked to leave 0.82, loan-listed 0.85, unsettled 0.92.
- **Rich owner:** 1.05.
- **Age factor** (`FEE_MODEL.ageFactor`): tuned so that the fees computer clubs end up agreeing have the real median fee ÷ value by age:

| Age | Real median fee ÷ value | Game |
|---|---|---|
| 20 or under | 1.69 | 1.50 |
| 21–23 | 1.17 | 1.09 |
| 24–27 | 1.00 | 1.00 |
| 28–30 | 0.78 | 0.82 |
| 31+ | 0.67 | 0.73 |

### Why damp big fees?
Multiplying factors works for a €10M player but overprices stars: a 79-rated teenager worth €70M would cost like a superstar. In reality, players worth €60M+ go for close to their value (median 0.99). So `dampBigFee` shrinks the premium over value above €15M of value, down to 20% of itself at €60M. Real seasons since 2017/18 have about 16 fees of €50M+ and about 2 of €100M+. Three simulated seasons give about 15 and 1.3.

---

## 4. Negotiating a transfer (`negotiation.ts`)

### The club's two prices
When talks open, `stance()` sets two numbers from the valuation. Both are fixed for this player, this buyer and this window, so reopening talks doesn't reroll them:
- **Asking price:** 8–25% above the valuation.
- **Walk-away price (the "floor"):** about 90% of it (±7%). It is 3% lower if the club wants him gone, 7% lower if the club is in debt.
- **Deadline day** (the last three days of a window): the floor drops 8% for players the club wants gone and rises 6% for ones it would have to replace.

You never see the floor. The scout gives a range around it: ±5% for a club in your league, ±9% in your country, ±14% elsewhere, 2 points narrower for a shortlisted player. The floor sits somewhere inside the range, not always in the middle.

### How the club answers a bid (`bidFee`)
- At or above the ask: accepted.
- Above the floor: accepted if within the last 25% of the gap between floor and ask. Otherwise a counter that comes 35–60% of the way down towards your bid.
- Below the floor: rejected, and the ask drops only 15% of the way. "They want €42M." The price in the reply was added on 15 December (2477413f).
- Under 70% of the floor: "insulting", and the ask doesn't move.

### Anger instead of rounds (07874019)
The first version gave each club three rounds of patience (four if it wanted to sell, two for a key player). That punished a fair bid just under the price as much as a silly one. Since 11 December the club has an **anger** level from 0 to 100:

| Bid against the floor | Anger added |
|---|---|
| At or above it | 0 |
| Just under | 5 |
| 5% under | 11 |
| 15% under | 23 |
| Under 70% (insulting) | 45 (the first insult is a warning: 30) |

The formula is `5 + 120 × share missing`. A raise of 5% of the ask or more halves it; a token raise (under 2%) adds 10. A key player's club angers 1.4 times as fast, one keen to sell 0.7 times, and everyone 1.2 times in the last three days. Each day without a bid takes 8 off. From 75 the club takes any bid above its floor. At 100 talks end and it won't talk for 10 days.

The **tension meter** shows the anger, plus 15 when a rival is in the race: Calm under 20, Businesslike, Tense from 45, Breaking point from 75.

### A bid is a package
`packageValue` turns a package into what it is worth to the seller as cash now:
- **Instalments:** up to four yearly payments; each year's delay is worth 7% less.
- **Add-on:** paid after 25 appearances or a league title, counted at its chance (a likely starter 75%, a title 40% for the league's biggest club down to 1%), times 0.85, and at most half the fee.
- **Sell-on:** up to 30% of his next fee, worth more on a young player.
- **Part-exchange:** one of your players at 85% of his age-adjusted value, if he would make their best 18, is 31 or under and would go.

The board lets instalments and add-ons still owed reach your transfer budget. A **release clause** (every contract at a Spanish club has one: 3× value, 4× at reputation 75+, 6× at 85+) paid in one go can't be refused, though the player's terms still need agreeing. A rival club may join talks for a player worth €8M+ (5% a day); the price rises 8% and you have three days to close.

### Worked example
A 25-year-old starter worth €30M, three years left, at a club in your league.
- Valuation: 30 × 1.24 × 1 × 1.12 = €41.5M. Damped (value €30M is a third of the way from €15M to €60M): €38.4M.
- Say the floor share is 0.90 and the markup 1.15: floor €34.5M, ask €44M. The scout says €33M–€36M.
- **Bid €30M.** 13% under the floor: anger 5 + 120 × 0.13 = 21, times 1.4 for a starter = 29 (Businesslike). The ask drops 15% of the way: "They want €42M."
- **Bid €36M.** Above the floor, but the gap to the ask is 80% of floor-to-ask. They come down, say half way: €39M.
- **Bid €38M.** Now within 22% of that gap: accepted.
- The same €38M **in four instalments** is worth only 9.5 × (1 + 0.93 + 0.86 + 0.80) = €34.2M to them, under their floor. It would be rejected and add anger.

### Personal terms and promises
Then the player's agent: he opens 4–14% above what the player expects and would sign for 90–98% of it. Low offers anger him the same way (insulting under 85%), each fair counter adds 15. A signing-on fee counts as wages over the contract. A promise of a starting place is worth up to 10% of his wage (regular football up to 4.5%), more to an ambitious player. A broken promise (judged after eight matches) costs 20 morale and unsettles him. Renewals use the same talks.

### Deal grades
Every transfer is graded A+ to F: what was paid against what similar players cost in the game (same group, rating and age within 2, last three seasons), blended with his adjusted value. Paid ÷ usual of 1.00 or under is B+ or better; above 2.10 is F. Since 841a7dba your sales are graded from your side: a fee above the usual is good for you.

---

## 5. Easier for your club, but realistic (837e253c, 6cf04ee8)

The selling rules in `policy.ts` are fitted on real moves, and they made it hard to buy any good player. So **your** bids go further, while computer clubs keep the calibrated rules so the market isn't disturbed.

**Summer:**
- A first-team player normally goes only to a bigger club (by pull). A computer buyer up to 3 points short (4 for non-best-three starters) can still buy, at 6% more per point short, in half of seasons. You are **always heard**, from up to 6 points short for the best three and 10 for other starters.
- A good squad player the club would rather keep: you can buy him at a 20% premium.
- A good player signed over six months ago: 30% premium.
- Still strict for you: this summer's signings, prime stars at the great clubs (pull 82+), and rivals.

On a new Como save this raised the players rated 70+ at other top-flight clubs who can be bought from 752 to 1,217 of 2,157.

**January:** computer clubs keep the rules matched to real January sales, 2012 to 2026 (a club discusses only about 30% of its first-team players). For you, a club that won't discuss a player mid-season still hears an offer, for 25% more (40% more for a top-four side's regular), plus 6% per point short up to the summer limits. A top-four side's three best players still stay, bar the rare sale to an elite club.

The save's difficulty (Easy, Normal, Hard, added on 13 December) multiplies what clubs ask you on top of these premiums.

### Why make it easier only for the user?
The game is meant to be played, and the user makes one deal at a time with full attention. Computer clubs make thousands of deals, and their rules are what keep the market's numbers (fees, January volumes) close to reality. Changing theirs would move every calibration.

---

## 6. Selling: bids for your players

**Who bids** (dc96947f, 841a7dba): a club that wants one of your players bids 60% of the time (always if he's listed or asked to leave), **whether or not he is listed**. The selling rules don't stop it, because you decide whom to sell. A bid those rules would have turned away (a smaller club, mid-season, one of your stars) is a **long shot** and opens low, at 80–92% of your floor.

**What they open at and how far they go:**
- **Key men** (first-team players you aren't selling) start from their full worth to you and open at 95–106% of it. The buyer's most is 110–130% of your valuation, within its budget, as real clubs stretch to prise a starter away.
- Others start from your walk-away price; the buyer's most is 98–120% of your valuation.
- One bid in five opens low (72–86%).
- A second club may join only by topping the best bid by 3–10% (45% of the time, if it can afford it). A sale calls off the other bids.

**Countering** (`counterOffer`): ask for a fee. Within their limit, they agree. Up to 25% above it, they improve by 60% of the way to their limit, at most twice. Further, or a third time, they walk away.

**What you see** (d02183ed): the scout's range for their limit (±5% in your league, ±9% in your country, ±14% abroad, never below the bid), a note when their budget is what holds them back, and a tension meter: 40 per counter plus up to 20 for how far your last ask was over their limit. Breaking point comes after two counters.

**Example.** A key man worth €40M to you. A club opens at €40M; its hidden most is €48M. You ask €50M (4% over): they improve to €45M, tension 43 (Businesslike). You ask €48M: agreed.

---

## 7. Loans

### Loan talks like transfer talks (9750d968)
Loans used to be a fixed share you picked from a box. Now:
- The lending club asks for a share of his wage above a hidden lowest share: about half for a loan-listed player, three quarters otherwise (±10%), higher when the club is in debt, lower for a listed player in the last days of a window. "Barcelona want you to pay 90% of his wages."
- You offer in steps of 5%. The scout gives a range for the lowest share (±10%).
- The same anger and tension bar as transfers; at 100 talks end for 10 days.
- **A buy clause** only for a loan-listed player whose club would sell him: the fee comes from the club's valuation and is haggled in the same offers. An option costs 10% more than an obligation.

### Smaller clubs lend to bigger ones (837e253c)
A club with less pull lends a bigger one any player but its best three, at any age, for about 90% of a first-team player's wage, wherever it sits in its league. Rivals don't. On the Como save, players at smaller clubs who could come on loan rose from 9 to 263.

### Real loans at the start (9615cf88, edc9b215)
- First version (14 December): a player whose FotMob page says he's on loan gets his parent club and the loan's end date. That gave 495 loans (Araujo at Liverpool from Barcelona, Nwaneri at Dortmund from Arsenal). Only top-flight players have FotMob pages, so loans into second divisions were missing.
- Same day, replaced: loans now come from **each club's FotMob transfers**, second divisions included, with a player's page filling gaps. About 780 loans.
- His contract stays with the parent club. The borrower pays half if the parent is bigger, three quarters otherwise; each club's accounts count its share.
- Loans to or from clubs outside the game's 21 leagues are left out: the player is just his club's.

### Rules that came with them (edc9b215)
- **Limit:** at most 6 players over 21 in on loan, as FIFA's rule (six from July 2024). Computer clubs take no more than 9 in all, the most a real squad had in 2026.
- Loans end on their agreed date as well as at the season's end.
- **Options to buy are estimated** (clubs don't publish them). CIES found only 30% of players loaned to the big five leagues went back. So 15% of loanees aged 20 or under get one, 40% at 21–23, 60% at 24+, at value plus up to 30%. Some are obligations: 40% in Italy, 15% elsewhere.
- A computer club takes up an option for a loanee aged 31 or under who played half its league minutes, if the fee fits its budget.
- **January recalls:** a loanee 23 or under who has played under 15% of the minutes after 8 games is recalled 70% of the time and loan-listed (about 50 a season). Never your loans.
- **Same owner:** clubs like Chelsea and Strasbourg, or Manchester City, Girona, Palermo, Troyes and Lommel, lend to each other whatever their size (`owners.ts`, owners as of 2025).

---

## 8. Transfer and loan lists from day one (`listing.ts`, 4285cfdf)

Before this, clubs listed players only when a window opened in the save. Now computer clubs list from the first day, mainly on **playing share**: his share of the league minutes his club played while he was fit.
- In a Live save, this season's minutes; at the start of a season, last season's at the same club, until 8 games are played.
- **Fringe:** under 30% of the minutes and behind the first cover, or under 12% whatever his rating. Regulars (half or more) are never listed for squad reasons; injured players aren't judged.
- **Loan or sale:** 21 or under (or a 23-or-under prospect) goes on the loan list; older and under 30 with a year or more left, loan list; otherwise transfer list. Up to 6 for loan and 4 for sale a club in summer, 3 and 3 in January.
- **Contracts running out:** a non-regular is listed 45% of the time in his last year in summer, 55% with six months left in January.

### How it was checked
The rules were run on the parent clubs of 478 real summer 2026 loanees. They list 56% of them; most of the rest were regulars, moved for reasons minutes can't show.

---

## 9. Squad registration rules (`registration.ts`)

A **registration list** is the set of players a club tells its league it will use; a player left off can't play in that competition. The big leagues' lists came earlier (see the Real Academies Report). This phase added:

**Süper Lig foreign list** (90b05b56): at most 14 foreign players, and from 2026/27 at most 10 of them born before 2004 (the cut-off moves a year each season). Turks and players from Azerbaijan, Kazakhstan, Kyrgyzstan, Uzbekistan and Turkmenistan need no place. Computer clubs sell or loan a foreigner left off, and don't sign one who wouldn't make the list.

**Team-sheet minimums:** 6 players trained in Belgium on every Pro League sheet, 7 trained in England or Wales in the Championship (`SHEET_MINIMUM`). The weakest outsiders on the bench make way for the best trained players left out. The starting eleven never changes and a substitute keeper stays. A national with no known training club counts as trained there.

**The real squads stand as they are** (41758d6c). Real Fenerbahçe has 15 foreigners, one over the limit. Throwing one off on day one would break the real squad. So `recordStartingSquads` notes every player in a squad (or out on loan from it) when the save begins. They keep their place, even over a limit, until sold or released. Newcomers must fit around them, so the rules take hold as the starting players leave.

**Your signings must fit first** (84307225). You can agree a fee, but not offer a contract or loan that would leave him, or anyone else, off your league list. `squadLimitBlock` finds the fewest, weakest players holding the kind of place he needs, and an inbox message names them: "No room for X on your Süper Lig foreign-player list: its 10 places for foreign players born before 2004 are taken. Sell, loan out or release Y first." The same message comes once a season when one of your own players can't be registered.

---

## 10. Match day: the bench and substitutions

**Substitutes by competition** (e1a291b0, `matchday.ts`): 9 in the Premier League, Championship, both Bundesligas and Ligue 1; 12 in LaLiga, LaLiga2, Serie B and UEFA competitions; 15 in Serie A; 7 in Ligue 2. Leagues added later got their own (Eredivisie and Liga Portugal 12, Süper Lig 10, Pro League 9; the seven smaller top flights 9). A domestic cup uses its country's top division.

**Three stoppages:** every competition allows 5 substitutions in at most 3 stoppages, half-time not counted. The computer always kept to it; now your side does too: "All 3 stoppages for substitutions used: you can still make changes at half-time."

**The team screen** (07874019, `SubPlanner.tsx`): live substitutions are made on a pitch, where players swap places and each spot shows his rating there. **Out of position** players now play below themselves: half of the drop in his rating there reaches his play (`positionFit`). Suggestions pop up without stopping the match.

---

## 11. Names for generated players (d188e18f)

Youth graduates and generated players need names. Earlier the same day, 14 countries got name lists from official statistics; every other nation reused its real players' first and last names at random. Now `pipeline/data/names/` has one file per nation (201; Lebanon was added later, 202 now), built into `public/data/names.json`. Each holds:
- **Heritage groups** with shares. England, for example: native 74%, South Asian Muslim 7%, West African 5%, Caribbean 3.5%, Indian 3.4% and smaller groups.
- **First names and surnames weighted by how common they are**, from official statistics where they exist (England's from the ONS birth and surname tables).
- **Naming customs:** family name first for Korea, China, Vietnam and others; Dutch prefixes in lower case ("Daan de Jong"); Brazilian "Júnior", "Neto" and "Filho", and one-word nicknames.

`generatedName` picks a group, then names by weight. The lists hold only the most common names, so part of the time a native name comes from the nation's real players instead, for the long tail of rarer names (at most 20% of first names and 50% of surnames). It never repeats a name in use and redraws "Ahmed Ahmed".

---

## 12. The game's own transfer rumours (`rumours.ts`, dc96947f)

Phase 11 read rumours from RSS headlines. Few passed its checks, and a real rumour often made no sense in a save that had moved on. So the feed no longer reads them; the game writes its own.
- **When:** every Tuesday and Friday: 4 a run in a window, 2 in December and May, 1 otherwise. About 245 a year, 30 about your players.
- **Kinds:** links (70%), exits (15%) and contract talk (15%).
- **Sources:** a well-connected reporter (25% of rumours, set to be right 85% of the time), the national press (40%, half), tabloids or social media (35%, 20%). A true link means the club really has a place he'd start in, can afford him and he'd go. The club remembers it for 120 days and favours him when it shops, so reliable rumours tend to come true. False links usually put a star with one of the biggest clubs.
- **Effect by personality:** an ambitious player (13+) linked with a bigger club loses 6/4/2 morale by source, and a reliable report can unsettle him (60%; 30% from the national press). Middling ambition is flattered (+3/2/1). A loyal player (16+) shrugs it off; so does a very professional one (17+), unless the report is reliable. "His club would sell" costs morale unless he's listed.

da9bcd82 made it fast: ratings are worked out once a month and each squad once a run, so whole-season simulations stay quick.

---

## 13. The real world never punishes your club (2009b3b6)

The real-world feed (Phase 11) applies real points deductions, transfer bans and fines. If you manage that club, it is unfair: you didn't break the rules. Now such an event at **your** club is reported ("This happened to the real club...") but nothing changes. Your club answers only to the game's own financial rules, which judge how you ran it. Also, an event from an earlier football season than the save's date is skipped, so a save that has moved on doesn't pick up old news.

---

## 14. How it was tested

| Test file | Tests | What it checks |
|---|---|---|
| `transfers/negotiation.test.ts` | 25 | Youth premium and veteran discount; floor under ask; counters never below the floor; insults end talks; instalments and sell-ons valued; release clauses; rivals; promises; bids for your players (limit, range, tension, budget note, key-man headroom, rival bids called off, seller grades) |
| `transfers/transfers.test.ts` | 41 | Selling rules, your premiums, your January route, loans from smaller clubs, loan talks |
| `transfers/recommend.test.ts` | 8 | Never a poor fit; affordable targets; nothing it can't pay for; backs a young starter until he stalls; always names someone |
| `transfers/advice.test.ts` | 7 | Fee advice, including system fit |
| `transfers/listing.test.ts` | 4 | Playing share this season and last; lists from the first day, never yours |
| `transfers/real-loans.test.ts` | 6 | End dates, estimated options, options taken up, under-21s outside the limit, recalls, same owners |
| `registration.test.ts` | 15 | Süper Lig list, Pro League sheets, starting squads kept, signings that must fit, the inbox message |
| `rumours.test.ts` | 5 | Each personality effect; runs on Tuesdays and Fridays; only true links remembered |
| `names.test.ts` | 9 | Repeatable, never reused, own surnames, heritage groups, Basque academies, Dutch prefixes, customs, every nationality |
| `realworld.test.ts`, `matchday.test.ts`, `match/reshape.test.ts`, `scouting/search.test.ts` | 8, 1, 5, 2 | Sanctions not applied to you; bench sizes; stoppages; out-of-position play; "Best at" |

`scripts/sim-fees.ts` checks fees over three simulated seasons against the real record (section 3). `scripts/ui-transfers.ts` drives the search and the sale talks in a headless browser. Pipeline tests cover finding a loanee's parent and splitting his wage.

---

## 15. Limitations

- **€100M fees stay a little rarer** than in reality (1.3 a season against about 2).
- **Options to buy on real loans are estimated**, not real: clubs don't publish them.
- **The listing rules miss some real loans:** they list 56% of real summer 2026 loanees; most of the rest were regulars moved for reasons minutes can't show.
- **The user gets easier deals than computer clubs** on purpose (section 5).
- **Work permits** for non-UK players in England and Scotland aren't in the game. The Bundesliga's minimums are shown, not enforced.
- **Rumours are the game's own**, not real gossip. Name lists hold only the most common names; nations without a list use their real players' names.
- **A club over a limit at the start stays over it** until its starting players leave (section 9).

---

## 16. How to check this yourself

- `npx vitest run src/engine/transfers src/engine/registration.test.ts src/engine/rumours.test.ts src/engine/names.test.ts`: the tests above.
- `npx tsx scripts/sim-fees.ts 3`: fees by age, €50M+ and €100M+ fees per season against the real record.
- `npm run dev`, start a save, then:
  - Transfers → Recommended: needs with reasons, targets with "Made for your system" or "Suits your system".
  - Buy a player: bid well under the scout's range and watch the tension meter; then bid inside it.
  - Loan a player: the club names its wage share; offer less in 5% steps.
  - Negotiations → Transfers: answer a bid for one of your players with a counter.
  - News → Rumours, twice a week.
  - In a Süper Lig save, try to sign a foreigner born before 2004 when the 10 places are full: the talks and your inbox name who to move on.

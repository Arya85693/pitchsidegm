# Real Academies Report

This update covers four areas:
- every academy starts with its real youth players;
- generated prospects fill the rest of each academy;
- the rules on who a club may register, sign and field, taken from each league's own texts;
- smaller additions: academy player pages, and two new Continue options.

Code:
- engine: `src/engine/academy.ts` and `src/engine/registration.ts`;
- data: `pipeline/youth.py` and `pipeline/data/youth_news.json`;
- tests: `src/engine/registration.test.ts`, `src/engine/academy.test.ts` and `pipeline/tests/test_youth.py`.

## 1. Real academy players

**Where they come from:**
- **Player records** (the Zenodo football profiles): players aged 15 to 19 whose current club is a youth or reserve side of a game club, such as "Arsenal U18", "Bilbao Athletic", "Juventus Next Gen" or "Real Madrid C".
- **Press reports:** 535 named prospects found in news coverage of each league's academies.
  - 11 are rated wonderkids, 174 highly rated and 350 prospects.
  - The press level raises the player's potential floor.
  - A press-only player's birth date comes from the records where they match. Otherwise his year is used, or his age is estimated and flagged.

**What a save starts with:**
- 1,544 real youth players are found and 924 are placed (17.4 prospects per club, 3,446 in all). Generated players fill the remaining places, and every place after that.
- Coverage by league, real youth per club:

| League | Real youth per club | Clubs with none |
|---|---|---|
| Serie A | 28.1 | 1 |
| Premier League | 10.9 | 0 |
| Serie B | 12.4 | 4 |
| Championship | 7.5 | 1 |
| LaLiga | 4.8 | 4 |
| Ligue 1 | 4.7 | 1 |
| Bundesliga | 3.8 | 2 |
| Ligue 2 | 2.8 | 6 |
| 2. Bundesliga | 1.1 | 7 |
| LaLiga2 | 0.8 | 12 |

- **Gaps in the press search:** the shared search budget ran out before it reached Monza, Lecce, Venezia, Sassuolo, Udinese, Parma and more of LaLiga2.

**Ratings at the start:**
- A prospect's current rating is held 2 points below his club's squad line, so no 18-year-old starts as a star.
- Potential is drawn from the academy's rating (section 2), then raised for players the press rates highly.

## 2. How academies work

**Ages** (measured on academy graduates now playing in the ten leagues):

| League | Promoted by 19 | Loaned out first, then came back |
|---|---|---|
| Premier League | 96% | 64% |
| Championship | 98% | 56% |
| LaLiga | 81% (19% at 20+) | 40% |
| LaLiga2 | 96% | 17% |
| Bundesliga | 94% | 38% |
| 2. Bundesliga | 98% | 22% |
| Serie A | 98% | 47% |
| Serie B | 100% | 17% |
| Ligue 1 | 97% | 30% |
| Ligue 2 | 96% | 30% |

- Prospects stay until 19, or 20 in LaLiga. Second-division clubs promote earlier and sell sooner: tier-two academies had sold 52% of their graduates by 20, against 32% for top-flight ones.
- At the last academy age a prospect is promoted, promoted and loan-listed, or released. Positions the first team is thin in are filled first.
- Loan-out rates follow the league's real rate (from 64% in England down to about 20% in the second divisions).

**Size and intake:**
- 16 to 20 prospects per academy, by rating.
- A year group joins at 15. Places left by early promotions are filled with 16-year-olds.

**Quality** (real top players produced per club per year group, aged 22 to 29 now):

| Academy rating | Players rated 80+ | Players rated 85+ |
|---|---|---|
| 78+ | 0.69 | 0.31 |
| 68–77 | 0.27 | 0.07 |
| 56–67 | 0.08 | 0.02 |
| 46–55 | 0.02 | 0.005 |

- Potential is 36 + 0.48 × the academy rating on average (spread 8), with a 2% chance of a gem (+16). This was fitted so the table above comes out when 70% of prospects reach their potential.
- Potential is capped at 96, the game's highest (Lamine Yamal).
- Scouts show a range that narrows each year until the last academy year.
- The academy rating drifts with the players the academy actually produces.

**Other realism:**
- **Birth months:** generated prospects are born in each quarter of the selection year 36 / 27 / 21 / 16% of the time. The selection year starts in January, or September in England. Real youth sides run 37 / 26 / 21 / 17%. Late-born players who make it develop slightly better.
- **Nationality and names:** each academy's mix comes from its real youth and the graduates it produced. Generated players avoid the surnames of famous players.
- **Poaching:** strong academies sign the best 16- and 17-year-olds from weaker ones (3–7% of real graduates joined at 13–17). They pay FIFA training compensation: €90k, €60k, €30k or €10k a year by category, with ages 12–15 always at €10k. Cross-border poaching is rare and follows FIFA's rules on minors.

## 3. The rules, and how they were checked

Every rule below was read in an official text, except where marked.

| Rule | In the game | Source |
|---|---|---|
| Premier League: 25, at most 17 non-homegrown, under-21s free | Enforced | Premier League squad list rules |
| Championship: 25, at least 8 homegrown, under-21s free (not loanees) | Enforced | EFL Regulations 2025/26, Reg. 44.9 |
| Championship: 7 homegrown on every team sheet | Not enforced at selection (squads keep 8 or more on the list) | EFL Regs 34.8 |
| Homegrown: 3 seasons or 36 months at English or Welsh clubs before 21 | Used for both English leagues | EFL Reg. 34.9; Premier League |
| Serie A: 25, 4 club-trained, 4 Italy-trained, at most 17 others, under-23s free | Enforced | FIGC C.U. 245/A (2026/27) |
| Serie B: 18 over, 2 bandiera (4 seasons at the club), under-23s free; under-21s from 2027/28 | Enforced | **Press only**, five outlets agree; Lega B's own news (18 Feb 2026) confirms the structure. The circular isn't public. |
| Italy: non-EU signings from abroad, 2 a season (3 if none held), plus one British and one Albanian; none in Serie B | Enforced; the call-up condition is left out | FIGC C.U. 240/A |
| LaLiga / LaLiga2: 25 licences, at most 3 / 2 non-EU, treaty countries free | Enforced; academy players under 23 are taken to be on B-team licences | RFEF NRBC 2026/27, Art. 22 and 24 |
| LaLiga: homegrown quota | **None exists.** Claims online copy UEFA's rule | RFEF NRBC 2026/27 |
| Ligue 1 / Ligue 2: at most 4 / 2 non-EU under contract; loans count at both clubs after the first; relegated clubs keep contracts | Enforced (no new signings over the limit) | LFP Charte, Art. 551–557 |
| France: Maghreb association agreements and Samoa (ACP) states not counted | Enforced | Charte Art. 552 |
| Bundesliga: 12 Germans, 8 locally trained, 4 club-trained | Shown on the squad screen, not enforced | DFL |
| Champions League: List A 25, 8 locally trained (at most 4 association-trained); List B under-21 with 2 years at the club | Enforced | UEFA 2026/27 |
| FIFA Art. 19: no international move under 18; EU nationals within the EU from 16; England out since 2021 | Enforced for every move and for poaching | FIFA RSTP |
| FIFA solidarity: 5% of the fee split over ages 12–23, international moves only | 2.5% to the club the player spent his teens at | FIFA RSTP Annex 5 |
| Spain: nationality after 2 years for Ibero-American nationals | 50% a summer after 2 years at a Spanish club | Civil Code Art. 22 |

**How it plays:**
- Lists are drawn best player first while a window is open, then fixed until the next one. A free agent signed in between is added if he fits.
- A player left off a list can't play in that competition. Computer clubs list him for sale (or loan if he's 23 or younger).
- Computer clubs don't sign players who would miss their list or break a quota. The user gets the reason when a bid is blocked.
- Second passports come from the real records (1,622 players), so a player like Declan Rice (who also holds an Irish passport) counts as EU.
- Real clubs over a limit at the start are assumed to comply: their longest-serving extra players get papers (26 players, e.g. Lunin at Real Madrid).

**Not modelled:**
- Ligue 1 has a 13-contract minimum.
- English EPPP domestic compensation amounts aren't used; the current figures are unconfirmed.
- Managers' youth trust is left for the managers update.

## 4. Athletic Club

- **The policy:** Athletic fields only players born or trained in the Basque Country: Biscay, Gipuzkoa, Álava, Navarre and the French Basque Country. Laporte qualified through Bayonne.
  - It is an unwritten tradition, not a league rule.
  - 125 players in the game qualify: by birthplace (from the records), by training at a Basque club, or by already being at Athletic.
- **For computer clubs:** Athletic never signs from abroad. Its squad fills and intake are Basque.
- **For the user:** a bid or loan for a non-Basque player is refused with the reason.
- **Losing players:** Athletic can still lose players to release clauses, as with Kepa, Laporte and Herrera. Only in summer, only to a club much bigger (6 more pull), only an ambitious player or one who asked to go, at 1.5 times his price.
- **Is it unique?** Among the 198 clubs, Athletic is the only one with such a rule today.
  - Real Sociedad had a Basque-only policy from 1962 and dropped it in 1989.
  - Outside the game's leagues, Chivas Guadalajara (Mexico) is Mexican-only. Malavan (Iran) is local-only.

## 5. Checks (real world, seed 7, three seasons)

- **Lists:**
  - 0.2–1.2 players per club are left off a league list in the top flights.
  - 0.6–2.9 in the second divisions, mostly weak players, who are then listed for sale.
  - 3–17 players across the Champions League are left off List A each season.
- **Non-EU limits:** almost no club ends over a limit; the ones that do were relegated or promoted with players they may keep.
- **Academies:** about 17 players each season (minimum 11–14, maximum 20–21).
- **Promotion ages:** mostly at 19 and 20. LaLiga's are a year later.
- **Speed:** a season takes 90–110 s with the quick test engine. Loading a game takes 2.1 s, compared with 2.5 s before.
- **Tests:** all 191 engine tests pass, as do all 99 pipeline tests.

## 6. Smaller additions

- **Academy player pages:** each prospect has a player page with attributes, best positions, a scouts' potential range and a development chart, season by season. Youth matches aren't simulated, so there are no youth match stats.
- **Academy screen:** names link to player pages, and real youth are marked "Real". Other clubs' pages list their best prospects.
- **Squad screen:** a Registration panel shows list places, who is left off, and non-EU and German or locally trained counts.
- **Continue menu:** "To next transfer window" (1 June or 1 January) and "To transfer deadline day" (31 August or 31 January).

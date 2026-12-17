# Phase 16: Managers, Boards and the Dressing Room Report

**Date:** 11–15 December 2026
**Result:** Done. Every club has its real manager, rated from how much his clubs gained in Elo while he was in charge, and playing a style measured from his real games. You can play as your club's real manager or make your own. Managers have contracts and wages. Every board, yours and the computer clubs', judges its manager the same way: by a bad run against what the squad should take, fitted to 1,802 real in-season sackings. Two simulated seasons give 0.37 in-season manager changes per club-season against the real 0.42, and the Premier League 0.25 against 0.25. Around the board sit a Board page, the fans' mood, talks with players, squad meetings, press conferences, difficulty levels, training, budgets you can move and ask for, an inbox and a Jobs screen. All 77 tests in the related engine files pass, and the 5 pipeline tests for manager ratings pass.

The overview's Phase 16 asked for: real managers with ability from an Elo rating of their results; your own manager and contracts; boards fitted to real sackings; a Board page, targets and the fans' mood; talks with players, squad meetings and press conferences; budgets you can move and ask for. **Done when:** sackings happen at the real rate, at every club.

| Part | Status |
|---|---|
| Real managers, ability and style | Done: 1,608 managers in the file; 315 of the 363 in charge play their own measured style, 48 their club's, none guessed |
| Your own manager, contracts, Jobs screen | Done |
| Boards fitted to real sackings | Done: the user's board and every computer board use one model |
| Board page, targets, fans | Done |
| Talks, meetings, press conferences | Done, set by design (no real data to fit) |
| Difficulty, training, budgets, inbox | Done |

Phases 3 and 8 gave clubs a season and money. A club still had no person in charge, and nothing could happen to you if you did badly. This phase adds the people around a club: the manager, the board that hires and sacks him, the fans and the players he talks to.

The phase was built in 25 commits. Several early versions were later replaced; each section says what changed.

---

## 1. What was built

| File | What it is |
|---|---|
| `pipeline/managers.py` | Builds the real-manager dataset: careers from Wikipedia, managerial changes since 2010/11, club Elo rebuilt from results |
| `pipeline/manager_ratings.py` | Turns that dataset into ability, standing, style, league sacking rates and each board's patience; writes `public/data/managers.json` |
| `src/engine/managers.ts` | The heart of the phase: managers, system fit, boards, the run model, sackings, appointments, contracts, your own manager, the board standing and its checklist |
| `src/engine/expectations.ts` | The board's league target |
| `src/engine/careers.ts` | Your career while in work: the job market, applications, approaches |
| `src/engine/difficulty.ts` | Easy, Normal and Hard |
| `src/engine/fans.ts` | The fans' mood at every club |
| `src/engine/conversations.ts` | Chats with one player and squad meetings |
| `src/engine/press.ts` | Press conferences |
| `src/engine/budgets.ts` | Moving money between budgets, asking the board for more |
| `src/engine/training.ts` | Training intensity, a focus per player, learning positions |
| `src/engine/inbox.ts` | The inbox and the end-of-season review |
| `src/engine/legacy.ts`, `finance.ts` | European runs in reputation and prestige; manager wages, payoffs, reinvesting sale fees |
| `src/ui/screens/Board.tsx` | The Board page |
| `src/ui/screens/Managers.tsx` | The Managers screen, each manager's profile and the Jobs screen (`JobOffersScreen`) |
| `src/ui/screens/Inbox.tsx`, `SeasonReview.tsx`, `Training.tsx` | Inbox, season review, training |
| `src/ui/components/Press.tsx`, `BudgetPanel.tsx`, `TalkTiles.tsx` | Press panel, budgets panel, talks and the dressing room (`Talk.tsx` at first; replaced in the later redesign) |
| `src/ui/lib/board.ts` | The wording of targets ("Stay up: finish 17th or higher") |
| `scripts/sim-managers.ts`, `scripts/style-check.ts` | Checks: sackings over simulated seasons; does each club play its real way |

---

## 2. Who is in charge

**The data.** `pipeline/managers.py` reads English Wikipedia: each league's season articles since 2010/11 (their "Managerial changes" tables) and each manager's biography. Wikidata adds birth dates and nationality. The first commit (`c68031bf`) had 884 managers; with more leagues the file now holds 1,608.

**On the start date.** Every computer club has the manager who was really in charge in August or December 2026. Unless you play as him, your club's real manager becomes a free agent. About 25 free agents start out of work: real managers whose last job ended within four years, then former players taking up coaching.

**Today saves (`d3b98810`).** The weekly data names each club's manager as FotMob has him. If that differs from the Wikipedia records, the club has changed manager since. The game finds the new man by FotMob id, else by name, else creates him under his real name; the man who left becomes a free agent. Ids are used instead of names because seven managers are spelled differently on the two sites (Hansi / Hans-Dieter Flick). At the time 264 of 270 clubs had an id.

**Appointments.** A club looks at free agents within its reach, then may poach from a club at least 10 reputation points smaller (in season only a quarter of the time). It scores each candidate `0.7 × ability + 0.3 × reputation`, plus 3 if he knows the country, plus some luck (`candidateBase` in `managers.ts`). The gap before an appointment follows 2,377 real in-season and 1,269 summer changes: in season a third are named the same day and half within a day. The first version used 4–16 days in season; `74e3fa34` replaced it. Since `a0aabf3e`, a club doesn't re-hire a manager it sacked in the last two years.

---

## 3. Manager ability from Elo

**Elo** is a rating system: each club has a number, and after every match points move from the loser to the winner. How many depends on how surprising the result was. ClubElo publishes such ratings for European clubs.

The plan was to download ClubElo's monthly snapshots. Its API did not answer, so the pipeline rebuilds them (`build_elo_snapshots` in `managers.py`):
- every league result since 1999/2000 from football-data.co.uk, first for ten divisions (`e5789397`), then fourteen (`96d8456a` added the Eredivisie, Liga Portugal, Süper Lig and Pro League);
- one pool per country for both tiers, so promoted and relegated clubs keep their rating;
- k = 20 (how fast ratings move), home advantage 65 points, and more for bigger wins (2 goals × 1.5, 3 or more × (11 + n) / 8);
- then one shift per country and tier so today's ratings line up with ClubElo's current ones.

### Worked example: one Elo update
Two clubs on 1600. The home side's expected score is `1 / (1 + 10^((1600 − 1600 − 65) / 400)) = 0.59`. It wins 2–0, a real score of 1. The change is `20 × 1.5 × (1 − 0.59) ≈ +12`, and the away side loses the same 12.

### From club Elo to manager ability (`ability_and_standing` in `manager_ratings.py`)
1. **Spells.** Each job he held for at least 4 months, not as caretaker or with a national team. Gain per year = (Elo at the end − Elo at the start) / years.
2. **Mean reversion.** Strong clubs tend to drift back down towards their league and weak ones up, whoever the manager is. A weighted straight-line fit (a **regression**) predicts each spell's gain from how far the club started above its league. Ability counts only the gain *beyond* that prediction (the **residual**).
3. **Fixes from `92ab562c`:**
   - a rise in a second division counts half;
   - no spell counts above the 90th percentile of gains, so one big-money project (Como's) doesn't make a career;
   - spells that were someone else's job don't count. From 2010/11, a spell that mostly overlaps another manager's at the same club is his only if the changes tables name him there. 88 such spells were found, such as Hofland's at PSV (87.5 before, 61 now).
4. **Shrinkage.** Skill = total residual gain / (years + 5). Five years count as much as the average (three before `92ab562c`), so a short, lucky career is pulled towards the middle.
5. **Level.** Big clubs hire on evidence, so the level of clubs he led counts 45%, the measured skill 55%. The mix is put on a scale with mean 65 and spread 8, held between 35 and 95.

*Illustration of shrinkage:* a manager with 2 years at +40 a year scores 80 / 7 ≈ 11.4; one with 10 years at +20 a year scores 200 / 15 ≈ 13.3. The long record wins.

Top after `92ab562c`: Flick 95, Guardiola 95, Conte 93, Arteta 93, Klopp 92, Amorim 90, Jorge Jesus 89, Xabi Alonso 88. Fàbregas went from 95 to 86, Pablo Hernández from 87 to 74.

**Standing** (his reputation): the strongest club he led in the last six years, turned into the club reputation scale by a straight line fitted on current clubs, plus 0.35 per ability point above 65, plus 3 for a national-team job, held between 20 and 97.

**In matches** (`managerBoost`): each spread of 8 ability points makes his team play 0.65% better, at most 1.6%; a caretaker 0.4% worse. Your club gets nothing from it: your results are up to you.

### Why is the match effect so small?
The best managers already work at the best clubs, whose player ratings already carry part of their work. A big effect would count it twice.

---

## 4. Styles measured from real games

Each manager has a formation, a press, a share of the ball, how direct his team is, and how much he trusts youth. They come from FotMob team numbers: possession, balls won in the final third, long passes against all passes, minutes for players aged 21 or under.

**Taking squad strength out.** Rich clubs keep the ball because their players are better. `_residual_pct` fits each stat against squad strength and keeps what is left over, as a percentile among all club seasons. So a possession coach is one whose sides keep the ball *more than their players explain*.

**No guessed styles (`a1cb3d57`).** Before, 219 managers in charge were measured and the rest had random numbers.
- His own games: every club season since 2024/25 (this one so far) where he had at least 35% of the games and 6 games, weighted by games. 315 managers.
- His club's way: a manager too new (Pochettino at United since November) plays the club's own recent seasons, this one counting most. 48 managers.
- A made-up coach copies a real coach's measured style, give or take a little.

`scripts/style-check.ts` plays every fixture and compares each club with its real numbers. The match between the engine and real clubs rose: possession 0.52 → 0.67, long passes 0.42 → 0.55, pressing 0.24 → 0.52.

**System fit** (how well a player's attributes suit the style, `systemFit`) came in the same first commit; the scouting side of it is in the Phase 17 report. `cf0781f5` cut its match effect from 4% to 1.5%: the giants' possession styles suited their technical squads, so they got about 3% on top. The same commit made the side in front play 3% below itself and the side behind 3% above. Draws per season went from 21% to 25% (real about 25%), and champions from 94.9 to 92.2 points per 38 games (real about 90).

---

## 5. Your own manager

**New game** (`e5789397`, `96d8456a`): **Play as** the real manager, or **Create your own**.
- The real manager brings his name, age, career, reputation and usual formation, press and tempo. At first (`96d8456a`) you got the game's average ability. Since `08ea2835` you start with his own (Flick 95, Arteta 90 at the time), so boards rate you as him.
- Your own: name, nationality, age, a background and how you like to play. The background sets your starting reputation: former international 70, former pro 56, coaching badges 42, complete unknown 28.

**Your reputation** moves each summer towards `club reputation + 20 × (places above target / league size)`, 30% of the way (`managersSummer`). Players weigh it against your club's: 1 point of pull per 6 points of difference, at most 3 either way, so an unknown at a big club draws fewer stars.

**Your ability for the job market** = where you started (65, or the real man's) plus your **track record** (`trackRecord` in `careers.ts`): your last two finishes against target (the older one weighted 0.6) and the season in progress, 70 ability points per unit of gap, at most ±22; plus 4 per title and 3 per cup, at most 8. Held between 30 and 99. Example: 4th then 3rd in a 20-club league with an 8th-place target: gaps 0.20 and 0.25, weighted (0.6 × 0.20 + 0.25) / 1.6 = 0.23, times 70 ≈ +16.

---

## 6. Contracts and wages (`6cff0f03`)

- **Wage:** €2.5M × (revenue / €100M)^0.85 × (0.6 + 0.8 × reputation / 100), rounded, at least €150K (`managerWage`). Example: a club with €200M revenue and a manager of reputation 80: 2.5 × 1.80 × 1.24 ≈ €5.6M a year. About €4M at a mid-table Premier League club, under €1M in most second divisions. It is booked as its own line in running costs and counts in the squad-cost rule.
- **Length:** new contracts run two or three seasons; managers in their jobs at the start have one to three left.
- **Sacked:** the club pays the rest at once.
- **Poached:** the new club pays the old one twice what is left (at least half a year's wages), and only if it can afford it. When you move, your new club pays your old one.
- **Summer:** a contract ending is renewed for two seasons unless the club finished more than a tenth of the league below target. One with a season left is extended by two after beating the target by a tenth. A wage never goes down.

---

## 7. The board's target (`expectations.ts`)

**Before a ball is kicked** the target is the squad's rank: the average overall of each club's best 14 players, ranked in the league.

**Once games are played** (`4a57a7f9`) the target is where the club should finish *from here*: its points plus what it should take from the games left, for every club, then ranked (`boardTargets`). A squad of rank r in a league of n usually takes `2.1 − 1.2 × (r − 1) / (n − 1)` points a game: 2.1 for the best, 0.9 for the worst.

**Following form (`a0aabf3e`).** That rate now moves towards the club's own rate this season: weight `played / (played + 12)`, so after 12 games both count the same (`projectedPpg`).

### Worked example: Manchester United, December
United were 19th with 11 points after 14 games, with the 4th-best squad. In `4a57a7f9` the target was 10th instead of the top four. After `a0aabf3e` it is 15th: a strong squad in a slump is asked to climb clear, not reach Europe. In six simulated seasons from there, Pochettino kept his job five times.

**Other rules:**
- No board asks for a relegation place (`deb84fec`, `lowestTarget`): the lowest target is the last safe place, "Stay up: finish 17th or higher". Crystal Palace, 20th that week, are asked for 17th instead of 18th.
- Targets read as the least the board accepts, with a meaning beside them (Win the title, Champions League places, Qualify for Europe, Top half, Mid-table, Avoid relegation).
- With a target set mid-season the board expects a steady climb (`boardPar`), not to be there at once.
- You are judged from your fifth league game in charge, not the club's.

---

## 8. How a board decides to sack

### The first model, and why it went
In `c68031bf` each board had a weekly risk from a formula: places below target, the relegation zone, the last five results, a 90-day grace for new men, and the manager's reputation. It gave 97 in-season sackings a season across the leagues against a real 88–117. `12b2809e` made reputation count against the other managers in the league, not a fixed mark, because every Premier League manager is well known; that brought the Premier League to 4–6 a season against a real 5. But a model built on league *position* sacks the wrong people, so it was replaced.

### The run model (`4cd4990d`, `clubSlump` and `boardRisk`)
The new model was measured on 1,802 real in-season sackings in the game's 14 leagues since 2010/11, matched to every league result and its closing betting odds. What the data showed:
- boards react to a **run** below what the squad should take, not a bad week or the league place;
- the typical sacking comes about 8 league games into such a run, some 5 points short;
- a run under 3 points short almost never costs a job;
- established managers last about twice as long.

**Par for one game:** what a squad of its rank usually takes, +0.15 at home (−0.15 away), less against a stronger side. Like betting odds, par follows how the team has actually played: after k games it moves k / (k + 12) of the way towards the team's real rate.

**The run:** the games since his points against par were last at their best, and how many points short he has fallen since.

**The hazard rate** is the chance of the sack per league game. Nothing until the run is 3 points short and has lasted the difficulty's minimum (Normal: 5 games). Then 1.5% at 3 points short, +0.75% per extra point, at most 5%; times 0.6 once the run passes 12 games.

### Why three quarters of the measured chance?
`ab51082f` replayed the rules over the 7,000 real club-seasons since 2010/11. At the measured rate they sacked about a third too often (37% against the real 22% for a season just short of expectation). At three quarters (it was 2%, +1% a point, at most 6.5%) the replay gives 50% / 45% / 36% / 30% against the real 55% / 40% / 33% / 22% for seasons 15+, 10–15, 5–10 and 0–5 points below expectation.

### What multiplies the hazard
- **League speed:** real sackings against what the model gives (Turkey 1.36, Serie A 1.25, Premier League 0.85, Eredivisie 0.53).
- **The club's patience,** from its real record: `(its sackings + 6 × league rate) / ((seasons + 6) × league rate)`, so a club with few seasons on record is pulled towards average. Held between 0.7 and 1.5 in the game.
- **Leeway** (`boardLeeway`): taking over mid-season, first 10 games × 0.5; first season × 0.6 (not on Hard); last season's target beaten × 0.6, missed × 1.25, missed twice × 1.5, a season on target wipes the slate; each recent trophy × 0.6 (down to 0.35); over two years in the job × 0.8; his name against the club's, 0.75 to 1.15.
- **Cup upsets (`531e5aa5`).** Every Champions League campaign 2011/12–2025/26 and the English and German cups from 2018/19 were checked. European exits and cup exits to a side at the same level made no measurable difference. Losing to a lower-division side brought a sacking within two weeks about a quarter more often, so it takes 1 point off the run.
- **Derbies (`74e3fa34`).** From 643 real derby defeats: sacked within two weeks 4.7% of the time against 3.4% predicted. A derby defeat takes 1.5 extra points off the run in the fiercest rivalries, 0.5 in others.
- **Dressing room:** two of the best 16 players unsettled or asking to leave is unrest (× 1.15), three or more a split (× 1.3). Set by design.
- **Fans:** angry × 1.1, protesting × 1.25, euphoric × 0.9 (section 10).
- **On course:** no sacking at all while the club's points, plus what its squad usually takes from the games left, would still reach the target.

### Worked example
Normal difficulty, Premier League, no credit either way. A 6-game run, 5 points short: `0.015 + 2 × 0.0075 = 3%` per game, × 0.85 for the league = 2.55%. That is "On thin ice". Over four more such games: `1 − (1 − 0.0255)^4 ≈ 10%`.

### Computer clubs (`74e3fa34`)
The old formula was deleted; every board uses `boardRisk`. Computer boards act as on Normal, need no warning, and use × 2.5. Why? The real rates already include managers in a first season or on course, and the game gives those their own credit on top: without the factor, computer clubs sacked 0.15 per club-season against the real 0.35. Their league speed is the real rate of *all* in-season changes, because in the game every departure is a sacking.

### The summer verdict (`boardSummer`)
A chance of `0.12 × e^(4 × gap)`, gap = places below target / league size; 55% when relegated. Times patience, the league's summer rate, fans and leeway. For you: safe on or above target; a chance under 10% is no chance at any level; above that, Easy × 0.6, Hard × 1.25.

---

## 9. Warnings, confidence and the Board page

**Your standing** (`0f26b360`, `boardStanding`): by this week's hazard, Secure (under 1%), Under pressure (under 2%), On thin ice (under 3.5%), Your job is on the line. **Confidence** = `100 / (1 + hazard / 0.0175)`: 100 with no risk, 50 at 1.75%, 25 at 5.25%. The thresholds were 2.5% / 5% in `4cd4990d` and moved to today's in `ab51082f`.

**Never sacked out of the blue.** Every Monday `watchBoard` writes when you get worse: "The board is concerned", an ultimatum, a last warning; and "The board is reassured" when you recover from thin ice. In season the board only sacks you after a warning sent in an earlier week. With three league games left it gives its view of the season; if kept in the summer, you are told.

**The first message** (`4cd4990d`): on a new save or job the board writes to you (what it thinks of you, whom you replace, the target, how long you have) instead of announcing an appointment.

**The Board page** (`4bcfe1b4`, then `345fffcf`):
- a checklist, one line per thing it judges: league finish (with a strip of the table), recent results, cups, derbies, fans, dressing room, each with now, wanted and a verdict;
- the season's chart of confidence and fans' mood on one 0–100 axis, logged every Monday (`logBoard`);
- "Time on your side": what makes the board quicker or slower.

### Why does the engine build the checklist?
`boardChecks` uses the same values as the board's own notes. The page and the board can never disagree.

The header shows your job and transfer budget left on every page. The Table has a Target column; Fixtures marks derbies; the club page shows the board, fans and rivals.

---

## 10. The fans (`94ce3090`, `fans.ts`)

A mood from 0 to 100 (50 content) at every club, updated every Monday:
- **Recent results:** league points over nine weeks against par, 3 mood points per point, at most ±25.
- **The season:** against the board's target, at most ±5.
- **Events,** fading by half every 8 weeks: derby win +8 / +5 / +4 and defeat −8 / −5 / −4 by rivalry tier; cup upset −6; a cup +15; the league +20; promotion +15; relegation −15; a favourite sold −8 (another −8 if to the rivals); a star signing +8.

Labels: Euphoric from 85, Happy 65, Content 45, Restless 30, Unhappy 20, Angry 10, then Protesting. Attendance moves up to 10% of the usual share of seats.

### Why can't results alone make fans angry?
The board already judges results. If bad results also made fans angry, the board would count them twice. So results can push fans to Unhappy at worst; anger needs a derby defeat or a favourite sold on top.

---

## 11. Talking to players and squad meetings (`94ce3090`, `conversations.ts`)

A chat with each player once a fortnight; a squad meeting once a week. Each reacts to what is true:

| Talk | What happens |
|---|---|
| Praise his form | +6 if his last three ratings average 7.0 or more, +3 from 6.5, +1 otherwise |
| Demand more | +2 if professional (13+), −6 otherwise, −10 if he is playing well (may unsettle him) |
| Promise a starting place / regular football | +10 if left out lately, +4 otherwise; judged like transfer promises; at most 11 starting-place promises are believed |
| Reassure / talk him out of leaving | Chance 55% (unsettled) or 30% (asked to leave), ±3% per point of loyalty and ambition from 10, ±0.5% per club reputation point from 70, −25% after a broken promise; +8 if it works, −3 if not |

Squad meetings reach the best 18. A rally after two defeats in the last three games, or praise after two wins, gives +4 each; a mismatched one gives 0 or −1. The Dressing room tab on Squad shows each player's morale and what is on his mind.

---

## 12. Press conferences (`9f098c39`, `press.ts`)

The morning of a big game (a derby, a league game against a top-four side after four games, a cup or European knockout tie) the press are waiting; again after it, and after any defeat by three or more. Two questions at most: the game, then one player (out of form, wanting to leave, or in great form), or your job when confidence is below 50.

Answers move first-team morale (up to 4), one player's morale (up to 6) and the fans' mood (up to 3). Bold claims are judged later: "We're going to win it" is +3 now, then +4 with the fans if you win and −6 if you don't; "He's going nowhere" costs 6 if you sell him this season. A conference not faced lapses at kick-off, or after three days. Set by design.

---

## 13. Difficulty and training (`aa433592`)

| | Easy | Normal | Hard |
|---|---|---|---|
| Transfer budget | +35% (owners put it in as cash) | real | −25% |
| Wage budget | +10% | real | −5% |
| Bad run counts from | 8 games (× 0.5) | 5 games | 3 games (× 1.3) |
| First-season grace | yes | yes | no |
| Credit for past success | full | full | counts less (credit to the power 0.6) |
| Summer verdict | × 0.6 | × 1 | × 1.25 |
| Selling clubs ask | −10% | – | +10% |

The board numbers are from `4cd4990d`: Normal is the typical board in the 1,802 sackings, Easy the most patient quarter, Hard the quickest. Only your club changes. The first version (`aa433592`) had Easy "40% less likely" and Hard "50% more likely" to sack.

**Training** (your club only, `training.ts`):
- **Intensity:** hard training adds up to 15% growth for players of 23 and under (most for the professional ones), training injuries × 1.3, slower recovery, faster decline after 30; light does the opposite.
- **Focus** (Attacking, Creative, Defending, Physical, Goalkeeping): focused attributes take 1.8× of a summer's growth and fall half as fast later. It shapes the player, not how much he grows.
- **New positions:** about 120 training days within a line, 1.6× to the next line, 2.5× across the pitch; paused while injured and in June.

---

## 14. Budgets and asking the board (`b1fe262d`, `budgets.ts`)

- **Move money:** €52 of transfer budget buys €1 a week of wages (a year of wages), and back. Moving €10,000 a week into wages costs €520,000. The wage budget can't drop below the wages already paid.
- **Ask the board,** once every 90 days. It can commit half the cash above its reserve, plus an owner top-up if the owners are rich. All of it when the board is happy (hazard under 1%), half under pressure (under 5%), nothing when your job is at risk or the club is in the red (unless rich owners). A request beyond its means gets the part it can find, or a no if that is under a quarter.
  - Example: €40M spare, no rich owners, a happy board: it can find €20M. Ask €30M, get €20M. Ask €100M: €20M is under a quarter, so no.
- **Reinvesting sales:** no longer a flat half. By owner wealth 50% to 100%, 10 points more for a cash-rich club, at most 35% in the red; under a financial-rule restriction, what the rule allows. Computer clubs follow it too.
- Neither works while a financial rule restricts the club's market.

---

## 15. The inbox, the Jobs screen and reputation

**Inbox** (`c24844d9`): messages for your club only, from one daily scan (`inboxDay`), each with a key so it is posted once: injuries and how long, fit again, bids, loan requests, transfer requests, unhappy players, signings, departures, contracts ending (reminders 6, 3 and 1 months ahead), the board, fans, press. The end-of-season review covers every match, the players and the summer rating changes.

**Jobs screen** (`96d8456a`, `careers.ts`). Every vacancy with your chance, from your score against the best manager the club could get instead. The chance uses a **logistic curve** (an S-shaped curve from 0 to 1): `1 / (1 + e^(−margin / 2.5))`. Level scores give 50%; 2.5 points ahead gives 73%. Labels: Strong candidate (65%+), In the running (35%+), Outside chance (12%+), No chance. A club well above your name won't look at you. The board answers in two days and holds the job three more. A bigger club about to appoint asks you first (always in summer, a quarter of the time in season); turning it down costs nothing. If sacked, three or four clubs offer you a job.

**Club reputation (`029eb6ba`).** It now moves at least one point a season while it is a point or more away (a Villa finishing 4th every year used to stick at 79). Champions League runs raise the level it moves towards (+1 last 16 up to +5 for winning; 0.4 of that in the Europa League, 0.2 in the Conference League). A club whose prestige is above its reputation falls 40% slower. Over eight seasons: Villa 4th every year 76 → 79, United 12th every year 79 → 76.

**Smaller changes.** Simulating now sends the world to the screen every few seconds (at most about 15% slower) and has a Stop button (`0f26b360`). Veterans decide on retirement between 1 March and 15 May and announce it (`74e3fa34`).

---

## 16. How it was tested

- **Unit tests** (run 17 December 2026): `board.test.ts` (11), `managers.test.ts` (18), `expectations.test.ts` (7), `careers.test.ts` (3), `budgets.test.ts` (8), `fans.test.ts` (3), `press.test.ts` (5), `conversations.test.ts` (5), `difficulty.test.ts` (4), `training.test.ts` (5), `inbox.test.ts` (5), `reputation.test.ts` (3): 77 passed. They check, for example, that the board doesn't act on a bad week, leaves a club on course alone, warns before sacking, and counts a lower-division cup defeat but no other.
- **Pipeline tests:** `test_manager_ratings.py`, 5 passed (an assistant listed like a head coach is not rated on the head coach's years; a head coach from before the tables is not overruled; styles count this season's games, weighted by games; a manager with no games plays his club's way; Norway's calendar-year season).
- **Simulated seasons** (two seasons of all 14 leagues on two seeds), manager changes per club-season:

| | Game | Real |
|---|---|---|
| In season, all leagues | 0.37 | 0.42 |
| Premier League / Championship | 0.25 / 0.52 | 0.25 / 0.42 |
| Serie B / Süper Lig / Eredivisie | 0.59 / 0.60 / 0.19 | 0.75 / 0.85 / 0.16 |
| Summer | 0.08 | 0.11 |
| Days to appointment, in season (median / 9 in 10) | 1 / 15 | 1 / 17 |

- **Style check:** see section 4.

---

## 17. Limitations

- **The sacking research is not in the repo.** The fits on 1,802 sackings, 7,000 club-seasons, 643 derbies and the cup checks were done outside the codebase; only their results are kept, in the comments of `BOARD_TUNING` and in the docs.
- **The busiest leagues sack too little.** Turkey and Serie B hit the 5% cap per game.
- **Set by design, not fitted:** the dressing room, talks, meetings and press conferences have no real data behind them.
- **The seven newest leagues** (Scotland, Austria, Switzerland, Greece, Norway, Czechia, Denmark) have no rebuilt Elo, so most of their managers have the default ability of 61.
- **Some managers have no recent games here** (Klopp, Xavi, Tuchel): if hired, his side plays the club's way.
- **Training and talks are for your club only;** computer clubs develop as before.

---

## 18. How to check this yourself

1. **Tests:** `npx vitest run src/engine/board.test.ts src/engine/managers.test.ts src/engine/expectations.test.ts` and `python -m pytest pipeline/tests/test_manager_ratings.py`.
2. **Sacking rates:** `npx tsx scripts/sim-managers.ts 2` prints in-season and summer sackings per league (add `engine` for the full match engine).
3. **Styles:** `npx tsx scripts/style-check.ts`.
4. **In the game:** start a Normal save at a mid-table club, open Home → Board, and simulate. Lose a few in a row: the checklist marks a bad run, the inbox warns you, and the confidence chart drops. Try Easy and Hard on the same club and compare how soon the warnings come.
5. **Ratings:** open Club → Managers and sort by ability; open a manager's profile to see his career, style source and contract.

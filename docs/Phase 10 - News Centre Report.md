# Phase 10: News Centre Report

**Date:** 10 December 2026
**Result:** Done. The News page is now laid out like a sports news site, called *Pitchside Sport*. It has a lead story, a scrolling "Latest" ticker, section tabs, match reports with real headlines, injury stories and Monday round-ups. A month played as Arsenal produced a front page led by "Kai Havertz hat-trick sinks Chelsea", with transfer deals, top-of-the-table clashes and injuries around it. All tests pass, and the headless browser check finished with no page errors.

**Changed since:** an inbox for your club, press conferences ([Phase 16](Phase%2016%20-%20Managers%2C%20Boards%20and%20the%20Dressing%20Room%20Report.md)) and the game's own transfer rumours ([Phase 17](Phase%2017%20-%20Transfers%2C%20Scouting%20and%20Squad%20Rules%20Report.md)) were added.

Before this phase, news was a plain list of notices written from a few places in the engine. A GM game feels alive when the world reports on itself: your hat-trick hero gets a headline, a rival's shock defeat makes the back pages, and Monday brings a round-up. This phase does two things:

- **The engine** gets a news desk (`src/engine/news.ts`). It reads each match for the story in it and writes headlines to match.
- **The interface** gets a front page that chooses what to lead with.

---

## 1. What was built

| File | What it is |
|---|---|
| `src/engine/news.ts` | The news desk: `postNews`, `readMatch`, `userMatchReport`, `leagueMatchStory`, `injuryNews`, `weeklyRoundups`, `tableFor`, and the `NEWS_TUNING` constants |
| `src/engine/news.test.ts` | 5 tests: the 600-item cap, hat-trick/comeback/late-winner detection, a thrashing headline, the Monday round-up, and a varied front page over part of a season |
| `src/engine/season.ts` | `playDay` calls the new generators; `addNews` now just calls `postNews` |
| `src/engine/transfers/market.ts` | `pushNews` now just calls `postNews` |
| `src/engine/development.ts` | Its private `pushNews` now just calls `postNews` |
| `src/ui/screens/News.tsx` | Rewritten: masthead, section tabs, "Only <club> stories" switch, ticker, front page, section pages and article view |
| `src/styles.css` | The `.news-marquee` animation at the end of the file |
| `scripts/ui-news.ts` | Drives the real app in headless Edge and screenshots the news centre |

---

## 2. One door for all news: `postNews`

Every story in the game is a `NewsItem` (`src/engine/types.ts`):

```ts
interface NewsItem {
  id: string; date: string; category: NewsCategory;
  headline: string; body: string;
  clubIds: string[]; playerIds: string[];
  sourceUrl?: string; sourceName?: string;   // for real-world items (Phase 11)
  importance: 1 | 2 | 3;                     // 3 = lead story
}
```

The categories are `results`, `transfers`, `club`, `injuries`, `board` and `real-world`.

Before this phase, three different files wrote to `world.news` themselves. Now there is **one function that writes news**:

```ts
export function postNews(world: GameWorld, item: Omit<NewsItem, "id">): NewsItem {
  const full: NewsItem = { id: newId(world, "n"), ...item };
  world.news.unshift(full);
  if (world.news.length > NEWS_TUNING.maxItems) world.news.length = NEWS_TUNING.maxItems;
  return full;
}
```

- **Newest first.** `unshift` puts each story at the front, so the list is always in date order and the UI never has to sort it.
- **A cap of 600.** Once there are more than `NEWS_TUNING.maxItems` stories, the oldest fall off the end. News is part of the save, and saves are stored in IndexedDB and exported as files. Without a cap, the list would grow forever. 600 covers more than a season of the stories that matter.
- **Ids from the save's own counter** (`newId(world, "n")`), so they are stable and the same save always produces the same ids.

The older helpers stay, so their callers didn't need rewriting. Each is now a one-line wrapper:

- `season.addNews` (used for the new-manager story and champions),
- `transfers/market.pushNews` (used by `market.ts`, `ai.ts` and `exodus.ts`),
- the private `pushNews` in `development.ts`.

All of them call `postNews`.

### The importance scale

| Importance | Meaning | Examples |
|---|---|---|
| 3 | Lead-story material | A thrashing or hat-trick in your match; a long injury to one of your key players; a bid for one of your players; any transfer involving your club; a €60M+ deal; board budgets |
| 2 | A normal story about your club, or a round-up | A routine win or defeat; a shock result elsewhere; the Monday league round-up; a pre-season report |
| 1 | Background from elsewhere | A hat-trick or a 6-goal game between other clubs; a star's injury at another club; the transfer round-up |

The front page uses importance as the starting point for choosing its lead (section 9).

---

## 3. The tuning constants (`NEWS_TUNING`)

| Constant | Value | What it controls |
|---|---|---|
| `maxItems` | 600 | Stories kept in the save |
| `userInjuryDays` | 7 | Your players out this many days or more get a story |
| `starOverall` | 84 | Players at other clubs this good… |
| `starInjuryDays` | 21 | …out this long, get a story too |
| `thrashingMargin` | 3 | A win by this many goals is a thrashing |
| `lateMinute` | 85 | A deciding goal from this minute is a late winner |
| `upsetGap` | 12 | Another match is a shock when the loser's reputation is this much higher |
| `bigClashTop` | 4 | …or a "top-four clash" when both sides start the day in the top 4 |
| `goalFest` | 6 | …or a thriller when this many goals go in |

They live in one exported object, so they are easy to find, and the tests read the cap from it.

---

## 4. Reading a match: `readMatch`

A match report needs to know **what kind of match it was**. `readMatch(world, result)` looks at the match events and returns a `MatchStory`: the winner, the margin, any hat-trick, any late winner, whether it was a comeback, the player of the match, and the scorers for each side.

**Own goals count for the other side.** A goal event has a `side`, the team of the player involved. For an own goal, `goalSide()` flips it: a home player's own goal is an away goal. Own goals are also left out of the hat-trick count, and can't be a "late winner".

**Hat-trick.** Count non-own-goal goals per player. Anyone with three or more has a hat-trick.

**Comeback and late winner: replay the score.** The function walks through the goals in order, keeping a running score `h`–`a`:

- If the eventual winner is ever **behind** at any point, it is a comeback (`winnerTrailed`).
- A goal is **decisive** if the match was won by one goal, the goal was scored by the winning side, and it took the winner to their final total. In other words, it broke the last tie. A decisive goal from the 85th minute on (`lateMinute`), scored by a named player and not an own goal, is the **late winner**.

The test in `news.test.ts` feeds in five goals. Here they are in time order:

| Minute | Scorer | Running score | What the replay notes |
|---|---|---|---|
| 10' | B (away) | 0-1 | The eventual winner (home) is behind → comeback |
| 30' | A (home) | 1-1 | |
| 55' | B (away) | 1-2 | |
| 60' | A (home) | 2-2 | |
| 89' | A (home) | 3-2 | Takes home to their final 3 in a one-goal win, at 89' ≥ 85 → late winner |

Result: home win, a hat-trick for A, a comeback, and a late winner by A. The test checks all four.

**Player of the match** is the player with the highest match rating among those who played (`minutes > 0`). **Scorers** are listed per side as "Name 65'", with "(pen)" or "(og)" added where needed, and added time written as "90+2'".

---

## 5. The report on your match: `userMatchReport`

Every match your club plays gets a story in `results`. The headline is chosen by the **first** rule that fits:

| # | Rule | Headline pattern | Importance |
|---|---|---|---|
| 1 | Someone on the winning side scored a hat-trick | "{scorer} hat-trick sinks {losers}" | 3 |
| 2 | You won by 3 or more | "{us} thrash {them} {score}" | 3 |
| 3 | You lost by 3 or more | "{them} hammer sorry {us} {score}" | 3 |
| 4 | There was a late winner | "Late {scorer} winner gives {winners} victory over {losers}" | 2 |
| 5 | The winner came from behind | "{winners} come from behind to beat {losers} {score}" | 2 |
| 6 | You won | "{us} beat {them} {score}" | 2 |
| 7 | You lost | "{us} fall to {score} defeat against {them}" | 2 |
| 8 | Goalless draw | "{us} and {them} share a goalless draw" | 2 |
| 9 | Score draw | "{us} and {them} draw {x}-{y}" | 2 |

The score is always written winner-first ("4-1"), the way headlines do it. The hat-trick rule checks that the scorer's current club is the winning club, so a hat-trick in a losing cause never produces "sinks".

The **body** is built from sentences:

1. The full score line.
2. The scorers.
3. The player of the match with their rating.
4. Shots, shots on target, possession and xG.
5. For league matches, where you now stand ("Arsenal are 5th in the Premier League on 6 points"), using `tableFor()`.

`clubIds` holds both clubs and `playerIds` holds everyone named in an event, which feeds the article's "In this story" box (section 10).

**A real example** from the month played for this report:

> **Kai Havertz hat-trick sinks Chelsea**
> Arsenal 4-1 Chelsea. Scorers — Arsenal: Bruno Guimarães 24', Kai Havertz 65', Kai Havertz 73', Kai Havertz 83'; Chelsea: João Pedro 41' (pen). Player of the match: Gabriel (9.3). Shots 16-21 (8-5 on target), possession 52%-48%, xG 2.1-3.4. Arsenal are 5th in the Premier League on 6 points.

This was also a 3-goal win, but rule 1 comes first, so the hat-trick wins the headline. A week earlier, "Aston Villa come from behind to beat Arsenal 2-1" used rule 5:

- Jurriën Timber scored in the 43rd minute.
- Leon Goretzka scored in the 78th and 81st minutes.
- The winning goal came before the 85th minute, so it was not a late winner.

---

## 6. Other matches in your league: `leagueMatchStory`

Most matches elsewhere are not news. `leagueMatchStory` writes a story only if one of these rules fits, again taking the first:

| # | Rule | Headline pattern | Importance |
|---|---|---|---|
| 1 | **Upset:** the loser's reputation is at least 12 (`upsetGap`) above the winner's | "Shock as {winner} stun {loser} {score}" | 2 |
| 2 | A hat-trick | "{scorer} hat-trick in {home} v {away}" | 1 |
| 3 | **Top-four clash:** both clubs were in the top 4 (`bigClashTop`) at the start of the day, and the season has begun | "{winner} win top-of-the-table clash with {loser}", or "… cancel each other out in top-four clash" for a draw | 1 |
| 4 | **Goal-fest:** 6 or more goals (`goalFest`) | "{n}-goal thriller: {score line}" | 1 |

The body is the score line and the scorers.

"Top four" uses `tableBefore`, the table taken **once at the start of the day, before any of the day's matches**. So two sides meeting as 2nd and 3rd are judged on where they stood going in, not on a table already changed by their own result.

From the real month: "Shock as Fulham stun Chelsea 3-1", "Fulham win top-of-the-table clash with Crystal Palace", "6-goal thriller: Liverpool 5-1 Nottingham Forest" and "Cody Gakpo hat-trick in Ipswich v Liverpool".

---

## 7. Injury news: `injuryNews`

After every match, each injury in the result is checked:

- **Your players:** a story if they are out for at least 7 days (`userInjuryDays`).
- **Players at other clubs:** a story only if they are rated 84+ (`starOverall`) **and** out for at least 21 days (`starInjuryDays`).

The headline depends on how long the player is out:

- **42 days or more:** "{club} blow as {player} faces {time} out".
- **Less:** "{player} out for {time} with {injury}".

`weeksText()` writes the time naturally: under 14 days in days ("10 days"), then in weeks ("4 weeks"), and from 8 weeks in months ("around 7 months").

The body gives the expected return date. If the player is one of the club's three best (by overall), it adds "As one of {club}'s most important players, it is a big loss."

**Importance:**

| Who is injured | Importance |
|---|---|
| One of your three best players, out 42+ days | 3 |
| Any other player of yours | 2 |
| A player at another club | 1 |

Examples from the month: "PSG blow as Vitinha faces around 7 months out" and "Amine Gouiri out for 4 weeks with thigh strain".

---

## 8. Monday round-ups: `weeklyRoundups`

On Mondays (`weekday(date) === 1`) the desk looks back over the previous seven days (from `date − 7` up to, but not including, today) and writes up to two round-ups for **your** league.

### The league round-up (`leagueRoundup`)
It only runs if your league played that week. It compares the table at the start of the week (`tableFor(world, leagueId, from)`) with the table now. The headline is chosen in this order:

| Situation | Headline |
|---|---|
| A different club was top a week ago | "Round-up: {leader} go top of the {league}" |
| The leader is 5+ points clear | "Round-up: {leader} stretch lead to {gap} points" |
| First and second are level on points | "Round-up: Nothing between them: {leader} top only on goal difference" (or "head-to-head" in Spain and Italy, which use that tie-break) |
| Otherwise | "Round-up: {leader} stay top as the {league} race goes on" |

The body lists:

- the top four with points,
- the bottom places (as many as the league relegates, 3 by default),
- the league's top scorer so far this season,
- the **player of the week**: the best single match rating in any of the week's league matches.

Importance is 2.

### The transfer round-up (`transferRoundup`)
If **3 or more deals** involving clubs in your league were done in the week (not counting releases), it posts a `transfers` story at importance 1:

- The headline names the biggest fee, for example "Transfer round-up: Nico O'Reilly's €89.5M move to Manchester United leads a busy week".
- The body gives the number of deals and the total spent by clubs in your league: "6 deals involving Premier League clubs in the last seven days, with €229.0M spent on fees."

---

## 9. Where it all runs: `playDay` in `season.ts`

`playDay` is the function that moves the game forward one day. The news calls sit inside it like this:

```ts
weeklyRoundups(world, date);                       // 1. Mondays only: look back at the week

if (todays.length > 0) {
  const tableBefore = /* user's league table at the start of the day, if it plays today */;
  for (const fixture of todays) {
    const sim = simulate(ctx);
    applyMatch(world, fixture, sim, byClub);
    if (ours) userMatchReport(world, fixture, sim.result);                     // 2. your match
    else if (fixture.competitionId === userLeague)
      leagueMatchStory(world, fixture, sim.result, tableBefore);               // 3. your league
    injuryNews(world, fixture, sim.result);                                    // 4. every match
  }
}
financeDay(world, date, todays);
const market = marketDay(world, date);                                          // transfer news
```

1. **Round-ups come first**, before Monday's own matches, so a round-up covers exactly the seven days before it.
2. **Your match report** is written straight after your match is applied, so the result, the stats and the table position already include it.
3. **Other matches in your league** are checked against `tableBefore`.
4. **Injury news** runs for every match played that day.

Matches you watch live go through the same path. The worker passes the watched result in, and `playDay` uses it instead of simulating again, so a watched match gets the same report.

### Every other source of news in the engine
A search for `addNews`, `pushNews` and `postNews` finds these, all of which now end in `postNews`:

| Where | Function | Story | Category | Importance |
|---|---|---|---|---|
| `season.ts` | `newGame` | "{club} appoint new manager" | board | 3 |
| `season.ts` | `endSeason` | "{club} crowned {league} champions" (every league) | results | 3 in your league, else 2 |
| `transfers/market.ts` | `transferNews` (from `completeTransfer`) | "Done deal: {player} joins {to} from {from}", "{club} sign {player} from abroad", "{club} sign free agent {player}". Only if your club is involved, or the fee is €30M+, or the player is rated 82+ | transfers | 3 if yours or €60M+, else 2 |
| `transfers/market.ts` | `expireContracts` | "{player} leaves as their contract ends" (your club) | transfers | 2 |
| `transfers/ai.ts` | `transferRequests` | "{player} hands in a transfer request" (your club) | transfers | 3 |
| `transfers/ai.ts` | `tryToSign` | "{club} bid €{x}M for {player}" (a bid for your player) | transfers | 3 |
| `transfers/exodus.ts` | `relegationExodus` | "Exodus at {club} after relegation" | transfers | 3 if yours, else 2 |
| `transfers/exodus.ts` | `relegationExodus` | "{player} pledges future to {club}" | club | 2 |
| `development.ts` | `summerNews` | "Pre-season report: who kicked on over the summer"; academy graduates | club | 2 |
| `development.ts` | `summerNews` | "{player} announces retirement" / "{player} leaves for a club abroad" (up to 8 notable players) | club / transfers | 3 if they ever played for you, else 1 |

The **board budget story** in `finance.ts` (`boardNews`: "Board sets {season} budgets: …" or "Board orders cost cutting at {club}", board, importance 3, your club only) also goes through `postNews`. It wrote to `world.news` directly with its own 400 cap until this report found it.

---

## 10. The News page (`News.tsx`)

### The masthead and sections
- The page opens with the date and season, then **"Pitchside *Sport*"** in large type (the second word in the orange accent).
- Under it is a row of **section tabs**: Top stories, Results, Transfers, Club, Injuries, Boardroom and Real world.
- On the right is an **"Only {club} stories"** checkbox. It filters the list to stories whose `clubIds` include your club, and the ticker, front page and section pages all use that filtered list.

### The "Latest" ticker
An orange "Latest" label, then the ten newest headlines scrolling sideways, each with "Today", "Yesterday" or a date. Clicking a headline opens it. The animation is plain CSS at the end of `styles.css`:

```css
@keyframes news-marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
.news-marquee { display: inline-flex; animation: news-marquee 60s linear infinite; }
.news-marquee:hover { animation-play-state: paused; }
@media (prefers-reduced-motion: reduce) { .news-marquee { animation: none; } }
```

- **Looping without a gap.** The list is drawn **twice**, and the strip moves by exactly half its width (−50%), so the end of the first copy lines up with the start of the second and the loop is seamless.
- **Hover pauses it**, so you can click a headline.
- **Reduced motion.** Anyone with the operating system's "reduce motion" setting sees a still strip.
- **Keyboard.** Only the first copy can be reached with the Tab key (`tabIndex` −1 on the duplicates), so keyboard users don't tab through every headline twice.

### The front page
**Choosing the lead.** Every story gets a weight:

```
weight = importance + 0.5 (if it involves your club) − (age in days ÷ 7)
```

So a story loses one point for each week of age. Fresh news about your club leads, and big stories from a fortnight ago slide down. The lead and the two **second stories** are the three highest weights among stories from the **last 14 days**, as long as there are at least three; otherwise from all stories.

The real front page on Monday 7 September 2026:

| Story | Date | Importance | Your club | Weight |
|---|---|---|---|---|
| Kai Havertz hat-trick sinks Chelsea | Sun 6 Sept | 3 | +0.5 | 3 + 0.5 − 1/7 = **3.36** → lead |
| Real Betis bid €2.5M for Kepa Arrizabalaga | Thu 27 Aug | 3 | +0.5 | 3 + 0.5 − 11/7 = **1.93** → second |
| Done deal: Mile Svilar joins Bayern München from Roma (€63M) | Sun 30 Aug | 3 | | 3 − 8/7 = **1.86** → second |
| Done deal: Nico O'Reilly joins Man United (€90M) | Fri 28 Aug | 3 | | 3 − 10/7 = 1.57 |
| Aston Villa come from behind to beat Arsenal 2-1 | Mon 31 Aug | 2 | +0.5 | 2 + 0.5 − 1 = 1.50 |
| Round-up: Crystal Palace go top of the Premier League | Mon 31 Aug | 2 | | 2 − 1 = 1.00 |

The rest of the page:

- **Latest:** the 14 newest stories not already used above, each with its section and date.
- **Section strips:** a card for each section that has stories, with its four newest headlines and a "More" link to the section page.
- **Sidebar, mini table:** your league's top six, plus your own row if you are lower. Your club is in orange, and there is a "Full table" link.
- **Sidebar, Big stories:** up to five stories of importance 2 or more from the last 30 days, not already used, ranked by the same weight and numbered 1–5. On 7 September these were O'Reilly (1.57), the Villa comeback (1.50), the Palace round-up (1.00), Abdukodir Khusanov's €72M move to Aston Villa and Caoimhín Kelleher's move to Tottenham.

### Section pages
Every story in one category, as two columns of cards: section and date, club badges, headline and the start of the body. "Real world" is empty for now and says "No real world stories yet."

### The article view
Clicking any headline opens the story **in the same page**, with `?story=<id>` in the URL:

- **The article:** a "← Back to the news" link, the section and date, the headline in large type, and the body. Bodies are stored as one run of sentences, so the page splits them into short paragraphs at each full stop followed by a capital letter.
- **Source link:** if the story has a `sourceUrl`, a "Source:" link appears. Nothing uses it yet; it is ready for Phase 11.
- **"In this story":** the clubs and up to 12 players named in the story, each linked to their page.
- **"Related":** the six newest other stories that share a club with this one.

On the Havertz report, "Related" listed the Villa defeat, the Kepa bid, "Shock as Fulham stun Chelsea 3-1" (linked through Chelsea), the Coventry win and "Arsenal appoint new manager".

### Why the page's state lives in the URL
The section, the open story and the "only my club" switch are stored as URL search parameters (`?section=transfers`, `?story=n123`, `?mine=1`), not in React state. One helper, `set()`, merges changes into the current parameters, removes any set to `null`, and scrolls back to the top. This gives three things for free:

- **The back button works.** Opening an article and pressing Back returns to the front page or section you came from, just like a real news site.
- **Links can be shared and bookmarked.** A URL opens exactly that story or section (within the same save).
- **A refresh keeps your place**, because nothing is lost from memory.

---

## 11. Verification

### Tests
`npx vitest run src/engine/news.test.ts`: **5 passed** (the full suite is 94 tests, all passing).

1. **The cap.** Posting 610 stories leaves exactly 600, and the newest is first.
2. **Reading a match.** The five-goal match in section 4 gives a home win, a hat-trick, a comeback and a late winner.
3. **A thrashing.** A 4-0 home win for the user's club gets a "thrash" headline at importance 3, and the body contains "Scorers".
4. **Monday round-ups.** After 10 results on a synthetic world, the next Monday gets exactly one "Round-up:" story if there were matches that week, and running the round-ups again on Tuesday adds nothing.
5. **Variety.** After 60 results, the news includes the `results` category and more than two round-ups, and every headline has real text.

### In the browser
`scripts/ui-news.ts` drives the production build in **headless Microsoft Edge** using Playwright:

1. It starts a new save as **Arsenal**.
2. It plays about a month: eight steps of "Quick sim" when a match is next, otherwise "Next week".
3. It takes full-page screenshots of the **front page**, the **Transfers section**, an **article** (the lead story) and the **my-club view**.
4. It records every page error and console error. The run reported **no page errors**.

The screenshots are in `test-results/ui-news/` (`01-front-page.png`, `02-transfers-section.png`, `03-article.png`, `04-my-club.png`).

### What a real month produced
The save reached Monday 7 September 2026 after three Premier League rounds, with Arsenal 5th on 6 points.

**The front page**
- It led with the Havertz hat-trick, with both club badges, the full body and Arsenal's league position.
- The two second stories were Real Betis's €2.5M bid for Kepa (a bid for one of your players, so importance 3) and Mile Svilar's €63M move to Bayern.
- The Latest list mixed three more hat-tricks (Damsgaard, Gakpo, Kroupi), two "top-of-the-table clash" stories, a 6-goal thriller, the 31 August round-ups, done deals and Vitinha's seven-month injury at PSG.
- The sidebar showed Newcastle top on 9 points.

**The Transfers section**
- 23 done deals and one bid, from Serge Gnabry to Newcastle (€11M) to Nico Paz to Real Madrid (€84M).
- Three weekly transfer round-ups (17, 24 and 31 August). The busiest was "9 deals … €234.0M spent".

**The article**
- The Havertz report split into five short paragraphs.
- "In this story" listed Arsenal, Chelsea and 12 players.
- Five related stories.

**The my-club view**
- Only Arsenal stories: the Havertz lead, the Kepa bid, the Villa defeat, the Coventry comeback win and the new-manager story.
- Its "Big stories" box held the two oldest of these.

It reads like a sports site: a clear lead, a mix of results, transfers and injuries, and round-ups that summarise the week.

---

## 12. Decisions and trade-offs

- **One writer for news.** A single `postNews` means one cap, one id scheme and one place to add things later (Phase 11's real-world items will go through it too).
- **Stories are worked out from events, not tagged during the match.** The match engine doesn't need to know what a "comeback" is. `readMatch` works it out afterwards by replaying the goals, so the engine and the news desk stay separate.
- **Most matches are not news.** Only your matches always get a report. Other matches need a reason (an upset, a hat-trick, a clash or a goal-fest), so the page isn't flooded with routine results.
- **Lead by weight, not just by date or importance.** Newest-first would lead with a minor transfer posted this morning. Importance-only would lead with a three-week-old thrashing. The weight balances both and gives your club a small edge.
- **Template headlines.** Every headline is a fixed pattern filled with names and scores. They are cheap, instant, reproducible and always factually correct.

---

## 13. How to run the checks yourself

```
npx vitest run src/engine/news.test.ts    # the 5 news tests
npx vitest run                            # the whole suite
npm run build && npm run preview          # serve the production build on port 4173
npx tsx scripts/ui-news.ts                # then, in another terminal: screenshots to test-results/ui-news/
```

---

## 14. How to explain this phase in an interview

- "All news goes through **one function**, `postNews`, which adds an id, puts the story first and keeps the newest 600. The older helpers in other files now just call it."
- "Match reports come from **replaying the goals in order**. That tells me whether the winner was ever behind (a comeback) and whether the goal that broke the last tie came after the 85th minute (a late winner). Own goals count for the other side."
- "The front page picks its lead with a **weight**: importance, plus half a point for my club, minus a point per week of age."
- "The page's state lives in **URL search parameters**, so the back button, refresh and shared links all work without extra code."

---

## 15. What's next

Phase 11 adds the **live real-world feed**:

- A scheduled job reads football RSS feeds and detects real events: points deductions, transfer bans, takeovers, sackings and rumours.
- Each event is applied to saves as a story in the **Real world** section, with `sourceUrl` and `sourceName` filled in.
- The article view already shows the "Source:" link, and the kicker already uses a different colour for that section, so those stories will fit straight in.

---

## 16. Limitations

- **Fixed after review.** Writing this report turned up four problems, now fixed in the code:
  - `boardNews` in `finance.ts` wrote to `world.news` directly with its own 400 cap. It now calls `postNews`.
  - `injuryNews` covered all five leagues (Vitinha at PSG appeared in an Arsenal save). It now skips players outside the user's league, as its comment said.
  - Your match report quoted your league position before the rest of that day's games. `playDay` now writes your report after every match of the day.
  - "Top-of-the-table clash" fired after one round. It now needs every club to have played at least `clashMinPlayed` (5) league games.
- **Headlines repeat.** Each rule has a single template, so a season of "{us} beat {them} {score}" gets samey. A few alternatives per rule, chosen with the save's seeded random numbers, would help.
- **Player of the match is just the top rating.** Gabriel (9.3) was player of the match in the game Havertz won with a hat-trick. That is correct by the rule, but a reader would expect Havertz.
- **Round-ups cover your league only**, and only appear once Monday has been **played**. Looking at the news on a Monday morning, as in the screenshots, you still see the previous Monday's round-up.
- **Many hat-tricks.** The month produced at least four Premier League hat-tricks in 30 matches, which is more than real football. That is a match-engine calibration question, but it makes hat-trick headlines less special.
- **No grouping of related stories.** A deal appears both as a "Done deal" and inside the weekly transfer round-up, and two stories about the same match are separate items.
- **"Related" is only by shared club.** Your club is in most of your stories, so "Related" on your match reports is mostly "other Arsenal news" rather than truly connected stories.
- **Some duplicated code.** `tableFor` in `news.ts` repeats the logic of `leagueTable` in `season.ts`, adding only the "before this date" option. One function would be easier to maintain.
- **No read/unread state or notifications.** Nothing marks which stories you have seen.
- **Simple paragraph splitting.** The article splits bodies at ". " followed by a capital letter, so a sentence that starts with a number or a lowercase name stays joined to the one before it.

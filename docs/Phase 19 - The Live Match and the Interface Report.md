# Phase 19: The Live Match and the Interface Report

**Date:** 10 to 16 December 2026
**Result:** Done. Watching a match now feels like a broadcast. It plays at a watchable pace (about 5 minutes at 1×), an assistant suggests substitutions and tactics with a reason for each, you can change formation mid-match, the scoreboard stays in view, the referee's whistle sounds, and a short intro plays before kick-off. Around the match, the whole game wears your club's two colours, picking a club is a club select screen, the menus are grouped into sections, Transfers has its own search, shortlist and deal screens, and every screen was redesigned in one look inspired by Football Manager and EA FC. New players get a guided tour, a How to play page and first-visit tips. A new save on a slow phone opens in 14 s instead of 28. Some things were built and then taken out again (the unveiling press conference, the crest grid on the club select screen); this report says so where it happens.

Phase 5 built the live 2D match and Phase 14 made the site work on a phone. This phase is mostly about how the game looks and feels. Very little of it changes match results. The exceptions are listed in section 12.

The 3D match view is not covered here. This report only mentions that a 2D/3D switch exists. See "Phase 20 - The 3D Match and Learned Models Report".

---

## 1. What was built

| File | What it is |
|---|---|
| `src/engine/match/advice.ts` | The assistant: up to three suggestions for your side, each with a reason, read from the match state only |
| `src/ui/screens/LiveMatch.tsx` | The match screen: pace, pop-up suggestions, sticky scoreboard, whistles, full screen, stats, feed and line-ups |
| `src/ui/components/SubPlanner.tsx` | The team screen: your formation on a pitch, the bench, swaps, subs and formation changes |
| `src/ui/components/GoalList.tsx` | Scorers under the score, with minute and assist |
| `src/ui/lib/sound.ts` | Whistle, applause, crowd roar, kick and whoosh, all made with the Web Audio API |
| `src/ui/components/FullTime.tsx` | The full-time whistle and score, shown before the match report opens |
| `src/ui/components/KickIntro.tsx`, `src/ui/assets/kick-volley.json` | The Watch match intro: a player in your kit volleys the ball at the screen |
| `src/engine/celebrations.ts`, `src/ui/components/Celebration.tsx` | Which trophies you won; confetti in your colours |
| `src/ui/components/Unveiling.tsx` | The signed contract shown for a new job or a new signing |
| `pipeline/club_colours.py`, `pipeline/data/club_colours.json` | Each club's second colour, from Wikidata, Wikipedia navigation boxes or by hand |
| `src/ui/lib/theme.ts` | Turns a club's two colours into the game's background, accent, bands and kits |
| `src/ui/components/ClubPicker.tsx`, `src/engine/world-index-start.ts` | The club select screen and the board targets it shows |
| `src/ui/screens/GameShell.tsx` | The top bar: colour band, grouped sections, sound button, tour |
| `src/ui/components/PlayerSearch.tsx`, `src/ui/lib/playerSearch.ts` | Transfers › Search players: eight filter tiles and a results list |
| `src/ui/components/Stepper.tsx` | Arrows to step through a list, typing to jump (used instead of dropdowns) |
| `src/ui/components/QuickView.tsx`, `PlayerCard.tsx`, `src/ui/screens/Deal.tsx` | The quick view of a player, and the Buy, Loan and Renew screens |
| `src/ui/components/kit.tsx`, `KitShirt.tsx`, `SquadKit.tsx`, `ClubTiles.tsx`, `NegotiationDesk.tsx` | The redesign's shared pieces |
| `src/ui/components/Tour.tsx`, `Tip.tsx`, `src/ui/screens/HowToPlay.tsx` | Guided tour, first-visit tips, How to play |
| `tools/ratings/` | The ratings explorer, a separate local site (`npm run ratings`) |
| `vite.config.ts` | React and the router in their own "vendor" file |
| `scripts/ui-match-extras.ts`, `ui-tutorial.ts`, `ui-match3d.ts`, `ui-mobile.ts`, `scripts/lib/nav.ts` | Browser checks for the new screens |

---

## 2. The assistant in live matches

### What it does
While you watch your own match, an assistant suggests changes. There are at most three suggestions (`maxItems: 3`), each with a title, a reason and an urgency: 3 means act now (an injury), 2 means soon, 1 means worth a thought. Most come with the change ready to make.

It looks for these, in this order (the numbered comments in `matchAdvice()`):

| Suggestion | Rule (from `ADVICE_TUNING` in `advice.ts`) |
|---|---|
| 1. Injury | An injured player plays at 85%, so he is replaced first; a keeper only by a keeper |
| 2. Booked player | From the 55th minute, if he is rating below 6.0 or has 4 or more fouls |
| 3. Chasing the game | From the 65th minute when behind: attacking mentality and a forward for a defender |
| 4. Tired player | Second half only: fitness below 72, or below 80 from the 75th minute; worst first |
| 5. Losing his duels | From the 30th minute: dribbled past at least 4 times, at a rate of 7 or more per 90, and more often than he wins the ball |
| 6. Struggling | Live rating 5.7 or lower from the 55th minute, when the bench has someone at least as good |
| 7. Protecting a lead | From the 80th minute, one goal up |
| 8. Easing the press | A high press with 4 or more tired players |

A player who is quiet going forward but winning his duels (at least 3 balls won, 8 or more per 90, and twice as many as the times he was beaten) is doing his job, so he is not suggested.

### Live ratings
Every player has a rating "so far", from `liveRating()` in `src/engine/match/engine.ts`. It starts at 5.78 and adds or takes off small amounts for what he has done: +1.0 a goal (+1.2 for a defender), +0.6 an assist, +0.12 a tackle, −0.3 a yellow card, and so on. It is clamped between 3 and 10 and rounded to one decimal.

### How you see it
- Once a match minute, new suggestions **pop up over the pitch without stopping the match**. At most two show at once, each for 10 match minutes (`TOASTS = { max: 2, minutes: 10 }`). Each one shows only once.
- "Substitute" pauses and opens the team screen with the players marked. The change is yours to make or not.
- If one of your players is **injured, the match pauses** by itself and opens the team screen.
- The Subs list shows each player's live rating, fitness and a one-line note, such as "Tiring: 64% fitness" or "Quiet going forward but winning his duels: keep him on".

### Why does it never change the result?
The assistant reads the match state (fitness, cards, the clock, ratings so far) and draws **no random numbers**. The match engine uses a seeded random number generator: each draw moves it along. If asking for advice drew a number, just opening the Subs panel would change every later event. The first test in `advice.test.ts` checks exactly this: "never changes the match it advises on".

### Worked example: when is a player "tired"?
The engine plays a tired player at `0.8 + 0.2 × fitness` of his level. In the 70th minute a midfielder at 64% fitness is below the 72 line. He plays at 0.8 + 0.2 × 0.64 = 0.928, so the reason says he is playing about 7% below his level. In the 78th minute the line rises to 80, so a player at 78% is flagged too.

---

## 3. A watchable pace

Phase 5's live view ran at 30 game seconds per real second. Matches went by fast. This phase slowed and shaped it.

| Setting | Value | Where |
|---|---|---|
| `BASE_RATE` | 18 game seconds per real second at 1× | `LiveMatch.tsx` |
| Big moments | 60% speed at 1×; at 2×, 4× and 8×, half the chosen speed | `MOMENTS.rate` |
| Goal hold | the picture stops for 2 s after a goal (1 s at 4× and 8×) | `MOMENTS.goalHold` |
| Quiet feed | at 4× and 8× the commentary keeps only chances, cards, goals, injuries and subs | `advance()` |
| Ball trail | the last 8 points of the ball's path, fading | `MOMENTS.trail` |

**Worked example.** A match is 90 × 60 = 5,400 game seconds. At 18 game seconds per real second that is 5,400 / 18 = 300 s, about 5 minutes at 1×. How the World Works gives about 3 minutes at 2×, 1½ at 4× and 45 seconds at 8×. These are shorter than a plain division because each step is only animated for 1.5 to 8 game seconds (the clamp from Phase 5), so dead time like a goal celebration is cut.

**Big moments** are shots, headers, penalties, through balls, crosses, or the ball in a box (`BIG_ACTIONS` plus `inBox()`). Slowing them down means you see the chances properly while the build-up still moves quickly.

The 2D board also got easier to read (commit 7e5a4023):
- Each dot shows the shirt number. Keepers wear their own colour.
- The player on the ball is ringed and named.
- Point at a dot (or tap it) for his name, position, rating so far and fitness.

### Why `requestAnimationFrame`?
The board is drawn on a **canvas** (an HTML element you draw shapes on with code, instead of placing elements). `requestAnimationFrame` asks the browser to call a function before it next paints the screen, usually 60 times a second. Each frame works out the real time since the last one, multiplies it by `BASE_RATE × speed`, and moves the match forward by that many game seconds. The pace stays the same however fast the device is.

---

## 4. The team screen: subs and formation mid-match

`SubPlanner.tsx` replaced Phase 5's two-column substitutions panel with your formation on a pitch and the bench beside it.

- **Tap a player and then another to swap them.** Two players on the pitch change places. A substitute takes the place of the player tapped with him.
- **Each spot shows his rating there**: green in his own position (99% or more of his own rating), amber a little out of it (90% or more), red well out of it. His fitness and a coloured dot for how he is playing are shown too (commit 8dee7923).
- Under the pitch: the assistant's line on each player, his rating so far and his fitness.
- The team's strength before and after your changes. "Best positions" moves the chosen players to the spots that suit them.
- **Formation change (commit 37d65856):** pick a new shape and the players move to their best spots in it (`bestSeats()`). Then make your swaps and subs on top. Nothing happens until you confirm. The formation change itself costs no substitution. If the rest of the plan isn't allowed, the formation change is undone too.
- The Tactics panel can also change the formation straight away, beside mentality, pressing, tempo and width.

The engine's rules still apply: at most 5 substitutions in at most 3 stoppages (changes made together count as one, half time doesn't count). When the stoppages are used, the screen says you can still move players around and make subs at half time.

The **match report** now rates every player who played: the starters (with the minute a substituted player went off) and then each substitute with the minute he came on. It reads the saved substitutions, so older matches show them too.

---

## 5. Scoreboard, whistles, full time and the intro

### Sticky scoreboard (commit 3f3b6eaf)
The scoreboard stays in view as you scroll. It uses CSS `position: sticky`, which keeps an element in normal flow until it would scroll off, then pins it. It has to sit just under the top bar, whose height changes (phones, wrapping). So `GameShell.tsx` measures the top bar and publishes its height as a **CSS variable** (a named value other styles can read), `--header-h`. The scoreboard uses `top: calc(var(--header-h) + 8px)`. Scorers moved to their own card below it.

### Whistles with no audio files
`sound.ts` makes every sound with the **Web Audio API**, the browser's built-in way to create and mix sound from code. A whistle is:
- a tone rising from 2,650 to 2,900 Hz,
- wobbled 34 times a second (the "pea" inside a real whistle),
- plus filtered white noise for the breath.

Kick-off and the second half get one blast, half time two, full time three with the last one long. The crowd's roar and applause are filtered noise too.

**Why no files?** Nothing extra to download, and nothing to license. Browsers only play sound after a click on the page, and every sound here follows one. A speaker button in the top bar turns sound off. The choice is kept in **localStorage**, a small key-value store the browser keeps for each site, under the key `pgm-sound`.

### Full time
`FullTime.tsx` shows a chrome whistle that shakes, "FULL TIME" and the score, for 2.8 s (`FULL_TIME_MS`). Then the match is saved and the report opens by itself. "Skip to end" leads into the same. If saving fails, the overlay closes and the Match report button tries again.

### The Watch match intro: three versions
1. **Drawn player (commit cf8d5d55):** a side-on player in your kit, drawn in code, runs in and strikes the ball at the screen. Kick and whoosh sounds were added to `sound.ts`.
2. **Restyled (commit 6c20882e):** one floodlight, a silhouette rimmed in the club colour, and two bands in the club's colours sweeping to the crest.
3. **A real animation (commit 40dd03c4, current):** "Soccer player flying kick the ball" by Abdul Latif from LottieFiles. **Lottie** is a format that stores a vector animation as JSON; `lottie-web` plays it in the page.

The animation's kit is recoloured as it loads. `recolour()` walks through the JSON and swaps the original red shirt (`#d9022e`), sleeves, dark shorts and blue boots for your shirt colour, your other colour and white. The ball then hands over to the game's own ball, which grows into the screen with a spin, followed by a flash, the two bands and your crest. It lasts about 2.6 s (`END_AT = 2600`), and a click or Skip ends it.

`lottie-web` and the animation are only downloaded when the intro opens, so the rest of the game doesn't pay for them.

### Reduced motion
Operating systems have a "reduce motion" setting that sites can read with the CSS media query `prefers-reduced-motion`. When it is on, the intro is not shown, full time appears without movement, the unveiling is a still frame and there is no confetti.

---

## 6. Big moments: trophies and unveilings

### Confetti for trophies (commit 47387798)
`trophiesWon()` in `celebrations.ts` lists the trophies your club won this season:
- **the league**, only when every league match has been played and you top the table. This means the final day, never the day the title becomes safe;
- **cups, European trophies and super cups** whose final you won. A promotion play-off is not a trophy.

`Celebration.tsx` fires canvas confetti from both bottom corners in three waves (110, 80 and 60 pieces at 0, 0.45 and 1 s). It uses the club's two colours, with gold added when the second colour is white or black. A gold cup card, the roar and applause go with it. Each trophy is celebrated once per save: the keys seen are kept in localStorage (`pgm-celebrated`).

**Why does the simulation stop?** If you simulate several days and win a cup in the middle, the worker stops on that day, so the celebration happens on the right date instead of a week later.

### Unveilings: added, extended, then cut back
| Commit | What the unveiling was |
|---|---|
| 391f9ea0 | A contract signed, then a press conference: crest wall, camera flashes, backlit figures, applause; a handshake on a new save or job; each new signing held up his shirt |
| 6c20882e | The contract shows the **real terms**; "Agreeing terms with" the club shows while a new save is made; the press scene restyled |
| d45941f6 (current) | **Only the signed contract.** The press conference, figures, flashes, applause, handshake and shirt were removed |

The current unveiling lasts about 5 seconds and Skip ends it. Both sides sign and the club's seal goes on.
- **For you:** the dates, your salary a year and the board's target. Shown on a new save and whenever you take a new job.
- **For a new player:** position, fee (with add-ons, instalments, sell-on), wage, length and release clause. For a loan: the end date, your share of his wage, and any option or obligation to buy.

Each is shown once (localStorage keys `pgm-unveiled-club` and `pgm-unveiled`), and older saves don't replay old signings.

---

## 7. The game wears your club's colours

### Every club's second colour (commits d1c8c552, 9c4373fd, 07ba6e9c, 6c20882e)
FotMob gives one colour per club. The game needed two. `pipeline/club_colours.py` finds the second in this order:

1. **Wikidata**: a free database behind Wikipedia, where a club's item lists its official colours. The first one that is not the same colour as the main one wins.
2. **The club's Wikipedia navigation box**: the box of links at the bottom of a club's article, whose colours editors set to the club's. A real colour comes before white or black. Between white and black, the text colour comes before the border.
3. **Neither**: white or near-black, whichever stands out on the main colour.
4. **Fixed by hand** (`FIXED`), because the sources get them wrong: Bayern red and white, Dinamo Zagreb blue and white, Rennes, Guingamp and Gençlerbirliği red and black. Dortmund's *main* colour is also fixed, to yellow, because FotMob has a dark gold (`FIXED_MAIN`).

"The same colour" means the same family (red, blue, white...) or two hues less than 35° apart on the colour wheel, so Wolves' gold on their orange-gold counts as one.

**Coverage:** 321 clubs, 145 from Wikidata, 129 from navigation boxes, 47 white or black. The 51 European guest clubs are found by a Wikipedia search, taking the first hit Wikidata calls a football club; 40 of them got a colour from a source. Results are cached, and `python pipeline/club_colours.py patch` writes them into `world.json` without a full rebuild.

### From two colours to a theme (`theme.ts`)
- The **darker** colour tints the background, cards, lines and text (`surfaceVars`). If it is black or grey, the background stays plain charcoal.
- The **other** colour is the **accent**: buttons, the selected tab, highlights. It replaced Phase 4's fixed orange.
- A dark accent is lightened step by step (2% lightness at a time) until its luminance reaches 0.18, so it stands out on the dark background. **Luminance** is the WCAG measure of how bright a colour looks, from 0 for black to 1 for white.
- Text on the accent is white or near-black, whichever has more contrast (`inkOn`).
- A black-and-white club gets silver-white (`#F2F5F8`).

Examples tested in `theme.test.ts`: Como is deep blue with a white accent, Dortmund black with yellow.

Where it shows:
- a band in both colours across the top bar;
- club and player pages in *that* club's colours;
- the scoreboard and match report fading each side's kit colour in from its end.

**Kit clashes (commit 062e236a).** The away side wears its main colour, or its second when the main ones clash. If its second kit is only the home kit turned round (Manchester United v Arsenal: white shirt and red shorts against red and white), it wears a change kit instead. That is one of navy, yellow, black, sky blue or green, whichever is furthest from both home colours.

---

## 8. Picking a club, and finding your way

### The club select screen
The screen went through four commits:
1. **8f620bd6:** a league bar with arrows, a club card in the club's colours with its crest, stars and its place by strength, a crest grid below, and the club's file beside it.
2. **76fcd499:** the crest grid was **removed**. The card's arrows and the keyboard's left and right step through the clubs.
3. **3360aaf9:** country, then club, then league. The country with its flag sits on top, the card in the middle, and the country's leagues with their logos below. Clubs are in alphabetical order.
4. **66241207:** countries in alphabetical order, Austria to Türkiye.

**Stars** come from the best eleven's average rating: `1 + floor((strength − 60) / 3) / 2`, between 1 and 5. A side at 84 gets 1 + 8/2 = 5 stars; one at 75 gets 1 + 5/2 = 3.5.

**The club's file** shows the board's target in words (title, Champions League, Europe, mid-table, relegation; promotion or play-offs in a second tier), finances, academy, ground, manager, three best players, budgets, squad value and size, formation and kits. The whole page takes the colours of the club you are looking at.

**Why work out targets at build time?** A start-of-season save fills squads first (academy intakes), so its board targets differ from a live save's. `world-index-start.ts` makes one start-of-season save while the game is built and stores its targets in the small new-game index. The page shows the target your save will really get, without loading the season code. `world-index.test.ts` checks this against real saves.

### Grouped navigation (commit 7aaf222b)
The long row of links became six sections across the top, with the section's pages in a row below. A section opens on its first page. Pages that belong to none (a player, a club, a match) keep the row of the section you came from. Unread inbox and pending bids show on the section as well as the page. Page addresses did not change.

Later commits added pages to the sections. Today (`SECTIONS` in `GameShell.tsx`):

| Section | Pages |
|---|---|
| Home | Home, Board, Inbox, News |
| Squad | Squad, Training, Academy, Injuries, Contracts |
| Season | Fixtures, Calendar, Table, Cups, Stats |
| Transfers | Transfers, Scout |
| Club | Finances, Managers, Jobs, International |
| Save | Save, How to play |

### League dropdowns
Fixtures, the Table and League leaders each pick a league from one dropdown grouped by country, countries in alphabetical order, each country's leagues top flight first (commits 0b984817, 3f1ec33e, 1e64d067). Fixtures lists your club first. League leaders used to be a row of buttons. The alphabetical country order is shared code in `format.ts`, so the four screens always agree.

---

## 9. The Transfers screens

### Search players (commit 667f9e4c)
Transfers opens on **Search players**, which replaced the old Available tab. There are eight tiles: player name, position (typed or clicked on a little pitch), nationality with its flag, transfer status, age, league with its logo, club (after a league), and price & level. A live count shows how many players match. The results list shows the shortlist star, flag, position, age, rating, potential, fit, club, status, value, asking price and wages, 50 at a time. Chips drop a filter. The search survives opening a player, and Esc goes back. Flags come from the `flag-icons` package and load only when shown.

### No dropdowns: the Stepper (commit 0b984817)
The five list filters (position, nationality, status, league, club) became **steppers**, the same control as the club select screen. Arrows (or left and right) step through the choices. Typing jumps to the first match, up and down move between matches, and Enter picks. No list opens. Choices whose words *start* with the typed text come before those that only contain it (`stepMatches`).

### Shortlist, quick view and deal screens (commit a2d133a6)
- **Tabs:** Search players, Shortlist, Recommended, Negotiations, Done deals. The tab is in the address (`?tab=shortlist`), so Back returns to it.
- **Quick view:** a player's name opens a side panel with his card in his club's colours, value, asking price, wage demand, the scout's price, and Buy, Loan, Shortlist and Full profile.
- **Shortlist:** your targets with value, asking price, contract and where talks stand. Loan is greyed out, with the reason, when his club won't lend.
- **Buy and Loan screens** (`/transfers/buy/:id`, `/transfers/loan/:id`): the talks step by step as a conversation, your budget and wage room before and after, and your players at his position with him slotted in.

**Commit 9fdbdc0c** gave Buy, Loan and a new **Renew** screen (`/transfers/renew/:id`) one layout, described at the top of `Deal.tsx`:
- along the top: who he is, the numbers that matter and how tense the talks are;
- in the middle: the talks as a chat, with the offer form as the reply box;
- at the side: money and squad depth (below everything on a phone).

The negotiation rules are unchanged: the screen only lays out what `transfers/negotiation.ts` decides. The same commit made positions a **two-step pick**, a group and then the exact spot.

---

## 10. The redesign (commit 9cba2e1c)

One commit changed 60 files to give every screen one look inspired by Football Manager and EA FC. The shared pieces are in `kit.tsx`: a "slab" in the club's colours for the one thing that matters most on a screen, tabs across the top, flat sections with a short slanted marker, big condensed figures and thin bars.

- **Club-colour banners only where they help:** Home's next match, Finances, Board, Club, Save and the player's page. Plain headings everywhere else.
- **Players shown by the back of their shirt** (`KitShirt.tsx`) in club colours with surname and number, instead of photos. Very dark shirts get a light edge.
- **Squad:** team sheet, tactics, dressing room, squad stats and squad list. Training, Academy, Injuries and a new Contracts page were simplified.
- **Player page:** every attribute including goalkeeping, best positions, one band of key figures, then Contract and transfer, Talk to him and Career tabs.
- **Inbox** holds only messages and opens them beside the list. **Negotiations** list every talk with the conversation and next step beside it.
- **Fixtures** one month at a time. **Finances** as money mosaics. **Board** notes marked good or bad by the engine.

Two engine changes came with it: **16 formations** (was 7), each tested against a 4-3-3, and a fixed Scout search that fills its filters from your words ("left back under 23 under €20M"). Formations were balanced again in a later commit (52b41950), outside this report.

### Selected toggles
With a white accent (Arsenal), the Pause button and the selected speed were both white and looked the same. Selected toggles (speed, 2D/3D) now use a dark fill and an underline instead of the accent (commit 8860ae0b), so they never look like an action button.

---

## 11. The new match screen, and learning the game

### Match screen layout (commit 062e236a)
- **2D/3D, camera and full screen** sit at the top right of the pitch. See the Phase 20 report for the 3D view itself.
- **Full screen** uses the browser's **Fullscreen API** (`element.requestFullscreen()`, which makes one element fill the whole display). If the browser refuses, the pitch fills the page instead. The score and clock sit in a corner. Esc leaves.
- Play, speed, skip, subs and tactics fit on **one line**.
- Beside the pitch: live stats as bars in the two kits (possession, shots, on target, xG, passes, corners, fouls, cards), the commentary, and the line-ups with each player's rating so far.
- **On a phone** the three become Feed, Stats and Line-ups tabs.

### Guided tour, How to play, tips (commits 8860ae0b, c13a3235)
- **The tour** first had eight top-bar stops. It now has **29 stops** (28 on a phone, where the budget isn't shown): four on the top bar, then it opens every page of every section and points at the main thing on each, ending on How to play and returning Home.
- Each stop dims everything except its target. A stop names its target in order of preference (a `data-tour` name, a CSS selector, or the page's link), and the first one on screen wins. Next, Back, Skip, Esc and the arrow keys work. It is shown once per save.
- **How to play** (`/help` in a game, `/how-to-play` from the title screen) covers the first week in five steps, then every part of the game in plain words. It can run the tour again and bring the tips back.
- **First-visit tips** on 19 screens: a one-line note the first time you open each one, remembered on the device (`pgm.tips.seen`). Save → Tips turns them off. Pages the tour explained skip their tip.

---

## 12. Smaller changes in these commits

- **Scorers, name search, delete save (commit 638d6b4d, 10 December):** scorers under the score with minute and assist; Find players searches by name, ignoring accents; the Save tab can delete the open save, closing it in the worker first so the autosave cannot write it back.
- **Academy names (commit 7e5a4023):** generated academy players get names that sound like their nationality, from official name statistics for 14 countries (`pipeline/data/names/`).
- **Phone speed (commit dad4c9b8):** checks that ran once per transfer candidate or per club now look each squad up once, with exactly the same results (same world digest over 75 days). On an emulated mid-range phone on slow 4G a new save opens in 14 s (was 28) and the month to the first match plays in 31 s (was 74). In Node a new world builds in 1.6 s (was 7.1).
- **Vendor chunk (commit d9487c0b):** Vite bundles the game's code into files ("chunks"); **code splitting** means splitting it into several files so each loads only when needed. React, React DOM and the router now get a `vendor` file of their own. It changes rarely, so returning players' browsers keep it. The main file fell from 503 kB to 128 kB (41 kB compressed), under Vite's 500 kB warning. (A later commit gave three.js its own file and raised the warning limit to 600 kB for it.)
- **No fit keeper (commit 4dc1ce83):** Home warns "No fit goalkeeper: an outfield player will go in goal", with a link to the scout. A pre-launch test save, two seasons in, had no keeper because nobody renewed his contract.
- **Goals spread round the team (commit 9fdbdc0c):** the No. 10 had shot about 5 times a game (real about 2.5). Now wingers shoot more, and a top scorer's share of club goals in the top five leagues is 34–37% (was 35–40%). A side 8 points better wins 49% (was 45%). This is a match-engine change, not an interface one.

### The ratings explorer (commit 2fbcd2f3)
`npm run ratings` starts a separate local site on port 4190 (`tools/ratings/`). It is not part of the game, and Vercel only builds the main config. It reads the game's own `world.json` and rating formula (`overall()` in `src/engine/ratings.ts`).
- **Potential vs current:** each player is a dot coloured by age band (21 and under, 22 to 28, 29 and over), with the line where potential equals current.
- **Best by age:** age across, rating up, a line through the best player at each age, and each player's rank among those shown of his age.
- Filters for name, age, ratings, leagues, clubs, positions and nationalities. The axes zoom to the players shown. Players are named on the chart when 40 or fewer are shown. The table sorts by any column, 100 at a time.

---

## 13. How it was tested

**Unit tests (Vitest, `npm test`):**

| File | What it checks |
|---|---|
| `advice.test.ts` | Advice never changes the match; injuries first, a keeper for a keeper; tired players only in the second half, once each; chasing and protecting; no subs once used up; duels |
| `theme.test.ts` | Como, Dortmund, black-and-white clubs; dark accents lightened; CSS variables; away kits and the change kit |
| `celebrations.test.ts` | League only on the final day; cups yes, promotion play-offs no |
| `clubPicker.test.ts`, `world-index.test.ts` | Half stars (five at 84); targets in words; targets match real saves; best three players |
| `kickIntro.test.ts` | The kit recolouring swaps only kit colours and leaves the original untouched |
| `playerSearch.test.ts` | Filters, name search ignoring accents, budget and transfer list, flags, other positions |
| `formations.test.ts` | Every formation has a keeper and ten others and plays normal matches against a 4-3-3 (60 matches each) |
| `pipeline/tests/test_club_colours.py` | Colour families, close hues, Wikidata then navbox order, the hand-fixed colours |

**Browser checks:** scripts drive the built game in headless Edge with Playwright (a library that controls a browser from code). `ui-match-extras.ts` covers scorers, search and delete. `ui-tutorial.ts` walks all tour stops on desktop and phone and checks each card stays on screen. `ui-match3d.ts` checks the controls fit on one line, full screen fills the screen in 2D and 3D, and line-ups show. `ui-mobile.ts` checks the phone tabs. All browser scripts now open pages through `scripts/lib/nav.ts` (section, then page) and skip the tour after starting a save.

---

## 14. Limitations

- **The assistant only advises your side,** and only in matches you watch. Quick-simmed matches use the engine's automatic changes.
- **Sound needs a click first** (a browser rule), and the whistle is synthesised, so it sounds like a whistle but not a recording of one.
- **Club colours depend on Wikipedia editors.** Five clubs needed hand fixes; others may still be off. 47 clubs have only white or black as a second colour.
- **Celebrations, unveilings and tips are remembered per browser** (localStorage), not in the save. On another device, or after clearing site data, one you have already seen can show again.
- **Spoken commentary is built but not in the game.** It sits in `src/ui/commentary/` and `pipeline/commentary/`, not hooked into the match screen.
- **The ratings explorer runs only locally.** It is not deployed.

---

## 15. How to check this yourself

1. `npm test` runs every unit test above. `pytest pipeline/tests/test_club_colours.py` runs the colour tests.
2. `npm run dev`, start a save as Como or Dortmund, and watch the screen take its colours. Take the tour or skip it.
3. Play to match day and press **Watch match**. Watch the intro, then the pace at 1×. Count roughly 5 minutes for a whole match.
4. Wait for a suggestion to pop up in the second half. Press Substitute, then change formation on the team screen and confirm. Check the subs count did not drop for the formation.
5. Turn the speaker off in the top bar and reload: it stays off (localStorage key `pgm-sound`).
6. Open Transfers, type into the Position tile, open a player's quick view and press Buy to see the chat-style deal screen.
7. `npm run build` and check the output lists a separate `vendor` file and no size warning.
8. `npm run ratings` and open `http://localhost:4190`.
9. Read the code in this order: `advice.ts`, the top of `LiveMatch.tsx`, `sound.ts`, `theme.ts`, `club_colours.py`, `ClubPicker.tsx`, `Deal.tsx`, `Tour.tsx`.

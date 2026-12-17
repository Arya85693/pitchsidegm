# PitchsideGM: Project Overview

**Read this first.** It explains what PitchsideGM is, how it works, every decision behind it, and what each phase builds. Each finished phase has its own detailed report in [`docs/`](docs/).

> **Status (updated as phases finish):** see [Progress](#progress) at the bottom.

---

## 1. What PitchsideGM is

PitchsideGM is a free soccer management game that runs in a web browser. You take charge of a real club from one of 21 European leagues: the top five and their second divisions, and the Dutch, Portuguese, Turkish, Belgian, Scottish, Austrian, Swiss, Greek, Norwegian, Czech and Danish top flights. You manage the squad, pick the team, set tactics, buy and sell players, and try to build a dynasty, one season after another.

It belongs to the same genre as Basketball GM (a fast, browser-based management sim), but it is written from scratch for soccer and has its own design.

### What sets it apart

| | Football Manager | FC Career Mode | **PitchsideGM** |
|---|---|---|---|
| Price and platform | Paid app for PC and console | Part of a paid 3D game | **Free, in any browser, nothing to install** |
| Depth | Very deep and slow | Shallow | **In between: a season in about an hour** |
| Player ratings | Their scouts' opinions | Their own ratings | **Calculated from real match statistics** |
| Real world after you start | Frozen | Frozen | **Live: real sanctions (never against your club) and takeovers reach your save; the game writes its own rumours** |
| Scouting | Menus and filters | Basic | **Plain-English search ("LB under 23 under €10M") and similar-player search** |
| Match view | 2D/3D engine | 3D game or a simple sim | **A 2D board or a 3D view, switched any time: watch, skip, pause, make subs on a team screen** |

### The core ideas

1. **Real data, our own ratings.** Squads, ages, positions, contracts, market values and injuries come from public sources. Player ratings are not copied from any game. They are calculated from each player's real per-90 statistics (see Phase 1).
2. **A living world.** When you start a save, it takes a snapshot of the real world. After that, **real transfers, injuries and results don't affect your save**, but **real club events still do**: points deductions, transfer bans, fines, takeovers, and manager changes at AI clubs (never a sanction against your own club). **Rumours** are written by the game: reliable sources are usually right, tabloids usually not, and a player linked with a bigger club may be flattered, knocked or unsettled.
3. **Players act like people.** Every player has hidden **loyalty**, **ambition** and **professionalism** traits. When a club is relegated, recent signings and ambitious stars ask to leave, while club legends and academy products tend to stay. Juventus in 2006 is the model: Buffon and Del Piero stayed, Cannavaro and Zambrotta left.
4. **Realistic money.** Budgets come from real-world revenue levels and change with where you finish: league position, European qualification, relegation.

---

## 2. How you play

1. **New game.** Choose how to start, pick a league and a club, then create your manager (name, nationality, age, background, style). The two starts:
   - **Start of Season:** summer 2026 with the current real squads and the full fixture list, the way FC and FIFA career modes start.
   - **Live (point in time):** today's real league table, points and remaining fixtures, plus every current injury.
2. **Each matchday.** Pick your line-up and tactics. Then either watch the match on the 2D board or in 3D (with the option to skip to the end, pause, or make subs and tactical changes; the assistant's suggestions pop up without stopping the match) or simulate it instantly.
3. **Between matches.** Scout and sign players, handle contracts, read the news centre, and keep the board happy.
4. **End of season.** Prize money, promotion and relegation, player development, retirement and moves abroad, and the academies: promotions, releases and a new intake. Then the next season.

---

## 3. How it is built

```
                 ┌──────────────────────── Python data pipeline (pipeline/) ────────────────────────┐
 FotMob pages ──►│ fetch (polite, cached) ─► raw files ─► parse ─► rating model ─► world.json       │
 FotMob stats ──►│                                                                                   │
                 └───────────────────────────────────────────────────────┬───────────────────────────┘
                                                                         │  public/data/world.json
                                                                         ▼
 ┌──────────────────────────────── Browser game (src/) ──────────────────────────────────────────────┐
 │  engine/  pure TypeScript: types, ratings, match engine, season loop, transfers, finances, news   │
 │  db/      IndexedDB (Dexie): every save lives in the player's own browser                         │
 │  ui/      React screens (a kit inspired by FM and EA FC, in your club's colours); 3D view         │
 └───────────────────────────────────────────────────────────────────────────────────────────────────┘
          Supabase (accounts + cloud saves) · GitHub Actions (weekly world refresh, real-world news feed)
```

### Languages and tools

| Part | Tool | Why |
|---|---|---|
| Data pipeline | **Python** (requests, BeautifulSoup, pytest) | Good fit for scraping and statistics, and it matches the earlier scouting plan |
| Game logic | **TypeScript** | One typed language for the engine and the interface. The engine has no browser code, so it runs in tests and in a background thread |
| Interface | **React + Vite + Tailwind CSS** | Fast to build and fast to load. Vite produces static files that Vercel can host for free |
| Save data | **IndexedDB via Dexie** | A database built into every browser. Free, no account, and it handles large saves |
| Tests | **Vitest** (TypeScript), **pytest** (Python) | Fast unit tests and calibration checks |
| Hosting (Phase 14) | **Vercel** (started on the free Hobby plan, now Pro at $20 a month) + pitchsidegm.com (about $10 a year) | Deploys on every push to main; Pro gives room for the traffic |
| Cloud saves (Phase 13) | **Supabase** Postgres (free tier) | Optional sign-in so a save can move between devices |

### Why the game runs in the browser instead of on a server

The simulation writes thousands of rows per simulated week: match events, player stats, conditions, table updates. Doing that in the browser is instant and costs nothing. Doing it on a server would be slow over the network and would quickly fill a free database. So:

- **The browser** holds the simulation and each player's save.
- **Supabase** (later) holds accounts, compressed cloud backups of saves, and shared items.

A save **does not expire**. Someone can stop playing for months and pick up where they left off in the same browser. The game asks the browser to keep its data permanently, and you can **export a save to a file** to move it or back it up.

---

## 4. Data sources

| Source | What we take | How |
|---|---|---|
| FotMob league pages | Clubs, the real table (including deductions), every fixture with real dates and played results, links to the stat files | Public page, embedded JSON (`__NEXT_DATA__`) |
| FotMob team pages | Squad: name, date of birth, nationality, height, positions, shirt number, injury, market value, team colours, stadium, coach | Public page, embedded JSON |
| FotMob player pages | Contract end, captaincy, career history (date joined, academy product), stat comparisons with other players in the same position | Public page, embedded JSON |
| FotMob stats files | About 40 per-season stats for every player: goals, xG, xA, chances created, passing, dribbles, tackles, interceptions, aerials, saves and more. Current and previous season | Public JSON files |
| FotMob images | Club badges | Image links shown in the game, not stored in the repository |
| Public revenue figures (Phase 8) | Revenue levels, TV distribution by finishing position, European prize money | Published figures |
| News RSS feeds (Phase 11) | Real-world sanctions, takeovers, managerial changes (rumours were read until December 2026; the game now writes its own) | RSS headlines and links only, never full articles |
| Published injury records | Each player's past injuries (type, dates, days out), for injury-proneness | Open research datasets, downloaded once and kept locally (`pipeline/data/raw/injuries/`); news searches for key players missing from them (`pipeline/data/injuries_news.json`) |

**Rules for collecting data:**
- One request about every 2 seconds.
- Raw responses are saved locally (`pipeline/data/raw/`, never committed), and parsing reads those saved files.
- A missing stat stays missing; it never becomes zero.
- No private or authenticated endpoints.

Transfermarkt and FotMob's internal API now block automated requests. The public FotMob pages hold everything we need, including market values and contracts.

---

## 5. The data model

The shared types live in [`src/engine/types.ts`](src/engine/types.ts). The main ones:

| Type | What it holds |
|---|---|
| `Player` | Identity, positions, **13 attributes** (1–99), potential, personality (loyalty, ambition, professionalism; 1–20), contract (weekly wage, end year), market value, injury, morale, condition, date joined, academy and captain flags, season stats |
| `Club` | Name, abbreviation, colours, badge link, stadium, reputation, finances (balance, transfer budget, wage budget), tactics, manager, sanctions (points adjustment, transfer ban) |
| `League` | Clubs, European places, relegation places |
| `Fixture` | Competition, date, home and away clubs, result, and whether the result was real |
| `MatchResult` | Score, team stats (shots, xG, possession and so on), timeline of events with pitch coordinates, a line per player with match rating, injuries |
| `NewsItem` | Date, category, headline, body, linked clubs and players, source link for real-world items, importance |
| `SaveMeta` | The save's club, start mode, current season and date, random seed |
| `WorldSnapshot` | Everything the pipeline produces for a new save |

**The 13 attributes:**
- pace
- finishing
- long shots
- passing
- vision
- crossing
- dribbling
- tackling
- positioning (defensive reading)
- aerial
- strength
- stamina
- goalkeeping

**Overall rating** is a weighted average of the attributes, with different weights for each position, kept in [`position-weights.json`](src/engine/position-weights.json). For example, a striker's overall is 30% finishing, 13% pace, 12% dribbling, 11% aerial, and so on. Python and TypeScript read the same file, so both always compute overall the same way.

---

## 6. The phases

Each phase ends with a check that has to pass ("Done when"), a detailed report in `docs/`, and one commit.

| # | Phase | What gets built | Done when |
|---|---|---|---|
| 0 | **Design and setup** | This document, the data model, the app skeleton, the Floodlit theme | The app shell builds and runs, and the rating formula's tests pass |
| 1 | **Real data and ratings** | Python pipeline: squads, clubs, badges, contracts, values, injuries, table and fixtures for the top 5 leagues; a rating model built on real stats | Every player has believable attributes, and the top-10 list for each league makes sense |
| 2 | **Match engine** | A simulation that tracks player and ball positions as events, can be stepped one moment at a time, and is reproducible from a seed | 10,000 simulated matches land in real-world ranges (goals, draws, home advantage, shots, cards) |
| 3 | **Season loop** | Calendar, fixtures, AI line-ups, tables, player stats, condition and injury recovery, end of season | A full season of all 5 leagues simulates with correct tables and stats |
| 4 | **Web app** | New-game flow (both start modes), dashboard, squad, table, fixtures, club and player pages, saves in IndexedDB, export and import | **Playable**: start a save and play a season in the browser |
| 5 | **Live 2D tactical view** | Pitch, players as dots, ball, score, momentum; play, speed up, skip, pause; subs and tactics changes mid-match | You can watch a match and change its outcome with a sub |
| 6 | **Scouting** | Filters, similar-player search, plain-English search box, scout reports | Plain-English queries return the right players, with reasons |
| 7 | **Development and personalities** | Training growth and aging curves, retirement, youth intake (generated players), morale | 20 simulated seasons keep a stable, believable league |
| 8 | **Finances and budgets** | Revenue (TV by finishing position, prize money, Europe, matchday, commercial), wages, board budgets | Budgets rise and fall believably with results |
| 9 | **Transfers and AI clubs** | Bids, negotiation, loans, free agents, AI transfer logic, transfer requests, relegation exodus | AI clubs trade sensibly; relegated clubs lose stars but keep legends |
| 10 | **News centre** | Sports-site layout: lead story, ticker, sections, match reports, transfer stories | It reads like a real sports news site |
| 11 | **Live real-world feed** | Scheduled RSS check → event detection (sanctions, takeovers, sackings; rumours were later moved into the game itself) → events applied to saves | A real points deduction shows up in a save, with a story explaining it |
| 12 | **Lower divisions, cups, Europe** | Second tiers, promotion and relegation, domestic cups, continental competition | A full season includes promotion, relegation and cup winners |
| 13 | **Cloud saves and data refresh** | Supabase sign-in and save sync, scheduled roster refresh for new saves | A save continues on a second device |
| 14 | **Launch** | Vercel deployment, pitchsidegm.com, performance, mobile layout, polish | The site is live on its domain |
| 15 | **Ratings, youth, injuries and transfer realism** | Ratings from measured data, real academies, injuries from real records, realistic transfers, loans, January and club money rules | Ratings check out against EA FC 27 and the Ballon d'Or, and simulated seasons stay on real levels |
| 16 | **Managers, boards and the dressing room** | Real managers rated from results, boards that judge and sack like real ones, contracts, talks, press conferences, budgets | Simulated seasons sack managers at about the real rate (0.37 changes per club-season against 0.42) |
| 17 | **Transfers, scouting and squad rules** | The chief scout, negotiations calibrated on real fees, loans like transfers, transfer lists, squad registration rules, rumours | Fees follow 7,604 real transfers; real loans and squad rules apply from day one |
| 18 | **A bigger world** | The 36-club European cups, 21 leagues, international football, real club accounts and crowds, the weekly refresh | 21 leagues, the 36-club European cups and international football play through ten stable seasons |
| 19 | **The live match and the interface** | The match assistant, a watchable pace, club colours, a full redesign, the club select screen, a guided tour | A match plays at a watchable pace, and a new player can find their way with the guided tour |
| 20 | **The 3D match and learned models** | The 3D view, decisions learned from real matches, team shape checked on tracking data, tactics and formations balanced | Learned models beat the old rules on unseen matches, and a simulated season lands near real goals and results |
| 21 | **Spoken commentary** | Two recorded commentators and every name said the British TV way (built, kept outside the game for now) | Every line and name is recorded and checked |

### Phase details

#### Phase 0: Design and setup
- **Build:** this overview; the shared data model (`types.ts`); the overall-rating formula and its weights; the project structure; the Floodlit theme; a running app shell.
- **Key decisions:** the browser holds the simulation and Supabase comes later; ratings come from real statistics; one shared weights file for both languages; a seeded random generator so any save can be replayed exactly.
- **Done when:** `npm run build` succeeds, `npm test` passes the rating-formula tests, and `npm run dev` shows the shell.

#### Phase 1: Real data and ratings
- **Build:**
  - A polite, resumable Python scraper for FotMob league, team and player pages and the stat files.
  - A parser that turns the saved files into clean tables.
  - A rating model that converts per-90 stats into the 13 attributes, using percentiles within each position group. It blends the current and previous seasons, pulls low-minute players toward a typical value, and adjusts for league strength. Market value and FotMob's average rating anchor each player's overall level.
  - Potential, personality, wage estimates, club reputation and starting finances.
  - `world.json`.
- **Done when:** the top players in each league are believable (the world's best around 88–92, a typical Premier League starter 75–82), every club has a full squad, and the pytest suite passes.

#### Phase 2: Match engine
- **Build:**
  - A step-by-step simulation. Each tick, the player on the ball chooses an action (pass, dribble, cross, shoot), defenders contest it, and the ball moves across the pitch.
  - Shots get an expected-goals (xG) value from distance, angle and pressure.
  - Fouls, cards, penalties, injuries, fatigue, home advantage, morale, substitutions and tactics changes.
  - Every player's position on every tick, so Phase 5 can draw the match.
- **Done when:** 10,000 calibration matches average about 2.6–3.0 goals, about 25% draws, and about 45% home wins, with shots, xG and cards in realistic ranges. Results must be reproducible from a seed, and simulating a full match must take only a few milliseconds.

#### Phase 3: Season loop
- **Build:**
  - The game calendar.
  - Real fixture dates.
  - AI line-up and tactics selection.
  - Playing every match on each date.
  - Tables with tie-breakers and points adjustments.
  - Player season stats.
  - Recovery of condition and injuries between matches.
  - Card suspensions.
  - The end-of-season handover.
- **Done when:** a full 5-league season simulates in seconds, every club plays every other club home and away, and the tables are internally consistent.

#### Phase 4: Web app
- **Build:**
  - The new-game screen: league, club, and Start of Season or Live.
  - The dashboard: next match, table snippet, news, form.
  - Squad screen with line-up selection.
  - League table, fixtures and results.
  - Club and player profiles.
  - League leaders.
  - Simulation controls: next match, next week, to end of season.
  - IndexedDB saves with autosave, export and import, and persistent storage.
  - The Floodlit theme: dark pitch green, kit-orange accent, condensed broadcast-style numbers.
- **Done when:** a new player can start a save, play through a season, close the browser, come back, and continue.

#### Phase 5: Live 2D tactical view
- **Build:**
  - A canvas pitch with 22 player dots in club colours and the ball.
  - A scoreboard, clock, and momentum bar.
  - An event feed.
  - Play, 2× and 4× speed, skip to the end, and pause.
  - Subs and tactics changes, which take effect immediately in the engine. (Later: a team screen on a pitch, pop-up suggestions, real bench sizes and the 3-stoppage rule.)
- **Done when:** a match can be watched from start to finish, and a sub made mid-match changes the simulation from that point on.

#### Phase 6: Scouting
- **Build:**
  - Filters for position, age, value, contract, league, attributes and stats.
  - A similar-player search (distance between attribute and stat profiles).
  - A plain-English search box, using a free, rule-based parser: "left back under 23 under €10M", "fast winger like Saka", "cheap striker with 10+ goals".
  - Scout reports that explain each result.
  - A shortlist.
- **Done when:** a set of about 20 example queries returns the expected filters and players.

#### Phase 7: Development and personalities
- **Build:**
  - Season-by-season growth toward potential, driven by age, minutes played, professionalism and the season he had.
  - Decline after the early thirties.
  - Retirement.
  - A youth intake of generated players each year, whose quality depends on the club's academy.
  - Morale from playing time, results and promises.
- **Done when:** after 20 simulated seasons, the spread of ratings and ages still looks like the real world: no inflation, no collapse.

#### Phase 8: Finances and budgets
- **Build:**
  - Revenue: TV money by finishing position, prize money, Europe, matchday, commercial.
  - Costs: wages and transfer fees.
  - The board sets the transfer and wage budgets from revenue, finishing position and the owner's wealth.
  - Relegation brings parachute payments.
- **Done when:** clubs' finances change believably over several seasons, and a relegated club has to cut costs.

#### Phase 9: Transfers and AI clubs
- **Build:**
  - Bids, counter-offers, contract negotiation, loans, free agents, release of players.
  - AI clubs that identify squad gaps, bid within their budgets and sell surplus players.
  - Transfer windows.
  - Transfer requests from loyalty and ambition.
  - The **relegation exodus**: stars and recent signings leave, while legends and academy products stay.
- **Done when:** over a simulated season, AI transfers look plausible (fees in line with values, squads stay balanced), and relegation produces the Juventus-2006 pattern.
- **Later update:** loans, selling rules (top clubs keep their stars, rivals rarely deal) and separate transfer/loan list statuses were added afterwards. See the transfer realism and loans report.

#### Phase 10: News centre
- **Build:**
  - A sports-news-site layout: a lead story, a breaking ticker, and sections (Results, Transfers, Club, Injuries, Board, Real World).
  - Match reports.
  - Transfer stories.
  - Weekly round-ups.
- **Done when:** a simulated week produces a front page that reads like a real sports site.

#### Phase 11: Live real-world feed
- **Build:**
  - A scheduled job (free) that reads football RSS feeds.
  - Detection of specific event types with clear wording: points deductions, transfer bans, fines, takeovers, sackings, and rumours with their source reliability.
  - A rule that a hard event needs **at least two outlets** reporting it.
  - Events published as a small feed that every save reads and applies at its current date, each with a news story and a link to the original.
- **Done when:** a known real event is detected, published, and applied to a test save exactly once.

#### Phase 12: Lower divisions, cups and Europe
- **Build:**
  - Second tiers for each country, with promotion and relegation (and play-offs where they exist).
  - Domestic cups.
  - A continental competition with a league phase and knockouts.
- **Done when:** a full season produces promoted and relegated clubs and cup winners, and the next season starts correctly.

#### Phase 13: Cloud saves and data refresh
- **Build:**
  - Supabase sign-in.
  - Uploading and downloading compressed saves.
  - A scheduled job that rebuilds `world.json` weekly, so new saves start from current squads.
- **Done when:** a save started on one device continues on another.

#### Phase 14: Launch
- **Build:**
  - Vercel deployment.
  - Connecting pitchsidegm.com.
  - A performance pass (simulation in a background thread).
  - A mobile layout.
  - Final polish.
- **Done when:** the site is live, loads quickly on a phone, and a fresh visitor can start a save without help.

Phases 15 to 21 were not planned up front: they group the work done after launch, in the order it happened. Each report explains it in depth.

#### Phase 15: Ratings, youth, injuries and transfer realism
- **Build:** ratings rebuilt from measured data and fitted to a benchmark; youth academies rated from real records and real academy players; injuries from real records; club prestige and transfer pull; realistic transfers, loans and January; club cycles and financial rules.
- **Done when:** ten simulated seasons stay on real levels.

#### Phase 16: Managers, boards and the dressing room
- **Build:** real managers with ability from an Elo rating of their results; your own manager and contracts; boards fitted to real sackings; a Board page, targets and the fans' mood; talks with players, squad meetings and press conferences; budgets you can move and ask for.
- **Done when:** sackings happen at the real rate, at every club.

#### Phase 17: Transfers, scouting and squad rules
- **Build:** the chief scout's recommendations and system fit; negotiations calibrated on real fees; loans negotiated like transfers and real loans at the start; transfer and loan lists; squad registration rules; generated names for 201 nations; the game's own rumours.
- **Done when:** asking prices and deals land near real fees.

#### Phase 18: A bigger world
- **Build:** the Champions League, Europa League, Conference League and Super Cup in the 36-club format; 21 leagues; international football for 216 national teams; real club accounts, crowds and owners; the weekly refresh in jobs; the Calendar tab.
- **Done when:** a whole season of every competition plays and ten seasons stay stable.

#### Phase 19: The live match and the interface
- **Build:** the assistant in live matches; a watchable pace; the team screen for subs and formation changes; whistles, the kick-off intro and trophy confetti; the game in your club's colours; a full redesign; the club select screen; grouped navigation; a guided tour.
- **Done when:** a new player can start and play without help.

#### Phase 20: The 3D match and learned models
- **Build:** 3D demos and the 3D view in the game; decision and pass models learned from 1.9 million real decisions; team shape checked against real tracking data; goals and shots by position at real levels; computer managers' adaptive tactics; balanced formations.
- **Done when:** a simulated season lands on real goals, draws and home wins.

#### Phase 21: Spoken commentary
- **Build:** about 350 recorded lines and every player's name said the British TV way (Kokoro voices), the logic that picks and stitches them, and machine checks of every clip. Kept outside the game for now.
- **Done when:** every line and name is recorded and passes the checks.

---

## 7. Decisions log

| Date | Decision | Reason |
|---|---|---|
| 2026-12-10 | Name: **PitchsideGM** | Chosen by the owner |
| 2026-12-10 | Real player and club names, and real badges | Non-commercial student project; the owner wants a real-world simulation |
| 2026-12-10 | Our own ratings, calculated from real stats | Doesn't copy another game's ratings, and it's a selling point |
| 2026-12-10 | Browser simulation and IndexedDB saves; Supabase later for accounts and cloud saves | Speed, zero cost, and the free database limits |
| 2026-12-10 | Two start modes: Start of Season and Live | Same as recent FC and FIFA career modes, plus the live-world idea |
| 2026-12-10 | After the save starts, no real transfers, injuries or results; real sanctions and events apply in full; rumours apply partly | The save stays your own world, but it still reacts to real news |
| 2026-12-10 | Floodlit theme (dark pitch green `#0E1A14` with kit-orange accent `#FF6B2C`, broadcast-style condensed numbers) | Clearly different from the owner's other navy-based sites |
| 2026-12-10 | Vercel Hobby for hosting | Free for non-commercial use |
| 2026-12-10 | FotMob public pages instead of Transfermarkt | Transfermarkt and FotMob's API block automated requests; the public pages have everything we need |
| 2026-12-11 | The game writes its own rumours instead of reading them from RSS | Rumours that fit the save's own world (who would really go where) and don't depend on outside feeds |
| 2026-12-11 | Real sanctions never hit the user's club, and real news only applies in the season it happened | A user who followed the rules shouldn't pay for what the real club did; the game's own financial rules judge your club |
| 2026-12-11 | Netherlands, Portugal, Turkey and Belgium added as playable top flights, without promotion or relegation | Their clubs fill much of the real European competitions; no second tiers to keep the data fetch and the world size down |
| 2026-12-11 | Clubs from other countries in Europe are real clubs with their real squads, set at their ClubElo strength, and play only European football | Full 36-club competitions with real clubs and players, without making whole leagues playable |
| 2026-12-11 | Ratings for the four new leagues are tied to the big five by FIFA 23's rank of each league's players and ClubElo, not by their own stats alone | Stats in weaker leagues flatter players; the same ruler keeps a 75 in Portugal equal to a 75 in England |
| 2026-12-11 | Real managers rated from their clubs' results (Elo), and boards fitted to real sackings | Managers and boards behave like real ones instead of by invented rules |
| 2026-12-14 | Seven more top flights (21 leagues) and every club's money from its published accounts | More real clubs to manage, and budgets on real levels |
| 2026-12-15 | The Floodlit theme replaced by one kit inspired by Football Manager and EA FC, in your club's colours | The game should look like a real football game, not a template |
| 2026-12-15 | A 3D view next to the 2D board, chosen per device | 3D for computers, the light 2D board for phones and weak browsers |
| 2026-12-15 | Player decisions learned from real event data (StatsBomb open data), tested on matches the model never saw | Real behaviour instead of hand-set odds, and a skill that matters for sports-analytics work |
| 2026-12-16 | Ratings left as they are (Haaland 89); no striker boost | The ratings follow the data; a boost would be a hand-made exception |
| 2026-12-16 | Brazil, MLS and the Saudi league come after launch | Launch first with the European leagues |
| 2026-12-17 | Spoken commentary recorded ahead of time (Kokoro voices), names said the way British TV says them | Free, works offline, the same every time, and checkable |
| 2026-12-17 | Commentary recordings kept off GitHub, and spoken commentary kept outside the game for now | The recordings add 93 MB and 22,700 files for little gain yet; the written commentary stays |

---

## 8. Running it

```powershell
npm install          # once
npm run dev          # start the game at http://localhost:5173
npm test             # TypeScript tests
npm run build        # production build (what Vercel will run)

# Data pipeline (Python 3.13)
pip install -r pipeline/requirements.txt
python pipeline/fetch.py all       # the big five (--second-tier, --other-top for the rest; europe for UEFA)
python pipeline/build_world.py --with-second-tier     # see the Phase 1 report for every step
python -m pytest pipeline/tests
```

---

## Progress

Phases 15 to 21 group the updates listed after them; each update row is one change, in the order it was made.

| Phase | Status | Report |
|---|---|---|
| 0 | ✅ Done | [Phase 0 report](docs/Phase%200%20-%20Design%20and%20Setup%20Report.md) |
| 1 | ✅ Done | [Phase 1 report](docs/Phase%201%20-%20Real%20Data%20and%20Ratings%20Report.md) |
| 2 | ✅ Done | [Phase 2 report](docs/Phase%202%20-%20Match%20Engine%20Report.md) |
| 3 | ✅ Done | [Phase 3 report](docs/Phase%203%20-%20Season%20Loop%20Report.md) |
| 4 | ✅ Done | [Phase 4 report](docs/Phase%204%20-%20Web%20App%20Report.md) |
| 5 | ✅ Done | [Phase 5 report](docs/Phase%205%20-%20Live%20Match%20View%20Report.md) |
| 6 | ✅ Done | [Phase 6 report](docs/Phase%206%20-%20Scouting%20Report.md) |
| 7 | ✅ Done | [Phase 7 report](docs/Phase%207%20-%20Development%20and%20Personalities%20Report.md) |
| 8 | ✅ Done | [Phase 8 report](docs/Phase%208%20-%20Finances%20and%20Budgets%20Report.md) |
| 9 | ✅ Done | [Phase 9 report](docs/Phase%209%20-%20Transfers%20and%20AI%20Clubs%20Report.md) |
| 10 | ✅ Done | [Phase 10 report](docs/Phase%2010%20-%20News%20Centre%20Report.md) |
| 11 | ✅ Done | [Phase 11 report](docs/Phase%2011%20-%20Real-World%20Feed%20Report.md) |
| 12 | ✅ Done | [Phase 12 report](docs/Phase%2012%20-%20Lower%20Divisions%2C%20Cups%20and%20Europe%20Report.md) |
| 13 | ✅ Done (cloud saves switch on once a Supabase project is connected) | [Phase 13 report](docs/Phase%2013%20-%20Cloud%20Saves%20and%20Data%20Refresh%20Report.md) |
| 14 | ✅ Done (deployed on Vercel from GitHub's main branch) | [Phase 14 report](docs/Phase%2014%20-%20Launch%20Report.md) |
| 15 | ✅ Done (the first updates below, 10-11 December) | [Phase 15 report](docs/Phase%2015%20-%20Ratings%2C%20Youth%2C%20Injuries%20and%20Transfer%20Realism%20Report.md) |
| 16 | ✅ Done | [Phase 16 report](docs/Phase%2016%20-%20Managers%2C%20Boards%20and%20the%20Dressing%20Room%20Report.md) |
| 17 | ✅ Done | [Phase 17 report](docs/Phase%2017%20-%20Transfers%2C%20Scouting%20and%20Squad%20Rules%20Report.md) |
| 18 | ✅ Done | [Phase 18 report](docs/Phase%2018%20-%20A%20Bigger%20World%20Report.md) |
| 19 | ✅ Done | [Phase 19 report](docs/Phase%2019%20-%20The%20Live%20Match%20and%20the%20Interface%20Report.md) |
| 20 | ✅ Done | [Phase 20 report](docs/Phase%2020%20-%20The%203D%20Match%20and%20Learned%20Models%20Report.md) |
| 21 | Built, kept outside the game for now | [Phase 21 report](docs/Phase%2021%20-%20Spoken%20Commentary%20Report.md) |
| Update | ✅ Done: transfer realism and loans | [Transfer realism and loans report](docs/Transfer%20Realism%20and%20Loans%20Report.md) |
| Update | ✅ Done: January transfers and surprise seasons | [January transfers and surprise seasons report](docs/January%20Transfers%20and%20Surprise%20Seasons%20Report.md) |
| Update | ✅ Done: club cycles and financial rules | [Club cycles and financial rules report](docs/Club%20Cycles%20and%20Financial%20Rules%20Report.md) · [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: player ratings from measured data, league inflation, benchmark, Live vs Start of Season ratings, aging and longevity | [Player ratings report](docs/Player%20Ratings%20Report.md) |
| Update | ✅ Done: careers part 1, youth academies rated from real records, prospects, moves abroad, veterans, ratings kept on a stable scale | [Youth and academies report](docs/Youth%20and%20Academies%20Report.md) |
| Update | ✅ Done: club prestige and transfer pull, offers a club respects, prime stars kept by the great clubs, January breakout sales | [Transfer pull report](docs/Transfer%20Pull%20Report.md) |
| Update | ✅ Done: injuries from real records (proneness that changes, about 80 real diagnoses, illness, overuse, re-injury, long-term effects), careers shaped by injuries and luck, real rotation habits | [Injury report](docs/Injury%20Report.md) |
| Update | ✅ Done: real academy players, squad registration and nationality rules, FIFA rules on minors, solidarity and training compensation, Athletic Club's Basque policy, academy player pages, Continue to the next window or deadline day | [Real academies report](docs/Real%20Academies%20Report.md) |
| Update | ✅ Done: the assistant in live matches (substitution and tactics suggestions with reasons, live ratings, duels won and lost, a pause when your player is injured) | [How the world works](docs/How%20the%20World%20Works.md) |

| Update | ✅ Done: live matches at a watchable pace (about 5 minutes at 1×, slower for big moments, a pause on goals, a calmer feed at 4× and 8×), numbered dots with keeper colours, the ball carrier named, a ball trail and player cards on hover; academy names that sound like their nationality, from official name statistics for 14 countries | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the chief scout's transfer recommendations (squad needs by depth, quality, form, how the team is playing, age and contracts, with affordable targets within the transfer and wage budgets) | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: names for generated players from every nation (201), with heritage groups, real name frequencies and naming customs; the injury pause checked live | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: transfer negotiations calibrated on real fees since 2013 (asking price and hidden walk-away price, counters and patience, the scout's estimate, instalments, add-ons, sell-on clauses, part-exchange, release clauses, rivals and deadline day, personal terms with signing-on fees and promises, renewals, countering bids for your players, loans with an option or obligation to buy) and deal grades A+ to F against similar players | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the scout always names targets (affordable, worth stretching for, and players to watch) and backs young starters who are still improving; a team sheet with drag and drop (pitch, bench, reserves), squad stats (appearances, goals, assists, cards, clean sheets), young players splitting time between the academy and the first team, and yearly rating rises capped by the season played | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the inbox (injuries and how long, fit again, bids, loan requests, transfer requests, unhappy players, signings, departures, contracts ending, the board) with unread counts, and an end-of-season review of every match, the players and the summer rating changes | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: real managers (884 from Wikipedia, every club's manager on the start date, about 25 free agents) with a philosophy from their teams' real numbers (formation, press, possession, directness, youth trust), system fit for every player, boards that sack and appoint at real rates; squad depth (cover for every place, backups, veterans) for computer clubs and the scout; the scout's advice on fees and contracts, a tension meter in talks, contract reminders 6, 3 and 1 months ahead, injury records in recruitment; short injuries matched to public records | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: manager ability from real results (Elo since 2005 rebuilt from every league match in the ten divisions, lined up with ClubElo); your own manager (name, nationality, age, background, style), with a reputation, a board that can sack you and job offers when it does | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: anger in talks that grows with how far below the price a bid is (a lowball still gets a counter, getting close barely registers); a team screen for live substitutions on a pitch where players swap places, with ratings in each spot and best positions; suggestions that pop up during the match without stopping it; players out of position play below themselves | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: substitutes named by each competition's real rules (9, 12 in LaLiga, LaLiga2, Serie B and Europe, 15 in Serie A, 7 in Ligue 2) and the 3-stoppage limit on substitutions for your side too, half-time free | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: system fit in the scout's recommendations from the first cut, in his fee advice (worth up to 15% more or less to you) and in the scout search | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the season a player had counts in his summer rating change at any age (measured against players of his position and rating, so a 31-goal season at 30 no longer ends in a drop; a rise from 29 is at most +2), and the scout never suggests a Poor or Bad fit | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: real-world sanctions (points, transfer bans, fines) at your own club are reported but never applied, and real news from an earlier season than the save is skipped | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the game writes its own transfer rumours (links, exits, contract talk from reliable, national and tabloid sources; reliable links usually come true) that lift, knock, unsettle or don't touch a player by his personality, in a Rumours section of the news; clubs bid for your players whether or not they're listed, with long-shot bids opening low | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: a Calendar tab: a month at a time with every match of yours in every competition, results, transfer windows and deadline days, and "play to this day" (your matches on the way are quick-simmed); Continue and its menu stay | — |
| Update | ✅ Done: the Eredivisie, Liga Portugal, Süper Lig and Pro League as playable leagues with their cups; the Champions League, Europa League and Conference League in the real 36-club format (league phase, play-offs, knockouts, real places by country, holders' places) with 51 real clubs from the rest of Europe and their real squads, rated on the same scale; the UEFA Super Cup (Champions League winners v Europa League winners); the first season keeps the real draw and dates; your academy can't go over its limit without you promoting or releasing players | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: match sharpness after a long injury (4+ weeks out): 2 to 4% weaker on match days, back with about four games or six weeks of training; shown on the player page and in team selection | — |
| Update | ✅ Done: play as the club's real manager (his name, age, career, reputation and usual tactics; the game's average coaching ability) or create your own, on the new-game screen; real managers for the Eredivisie, Liga Portugal, Süper Lig and Pro League (Wikipedia tables and ClubElo rebuilt from their results), with their styles from the clubs' stats; youth-team jobs no longer count as first-team ones in managers' ratings | — |
| Update | ✅ Done: a Jobs screen: apply for any vacancy with your chances shown (track record against targets and trophies, your name, the other managers available) and the reason; boards answer and hold the job; bigger clubs about to appoint come to you first; the game stops for offers | — |
| Update | ✅ Done: international football: 216 national teams rated from eloratings.net, moving with the squads they can pick and their results; the real 2026/27 Nations League, Euro 2028 qualifying and AFCON 2027 qualifying (Wikipedia), then the game's own cycle of the Nations League, Euros, Copa América, Africa Cup of Nations and World Cup with their qualifiers; call-ups, caps, goals, injuries on duty, players missing club games and a holiday after summer tournaments; cups and European nights kept out of the windows; an International screen | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: ten-season check: the world stays on real levels over a decade (goals, ratings, wages, fees steady); computer clubs invest half their spare cash in facilities each summer, so club cash no longer piles up; the match engine's spread and the manager's effect on results trimmed, so champions average about 91 points with no drift and fewer 100-point seasons; `scripts/sim-decade.ts` runs the check | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: manager contracts: every manager (you too) has a contract and a wage set by club revenue and standing; a sacking pays off the rest; a club poaching a manager pays his club twice his remaining wages, and your new club pays your old one when you move; boards renew or extend contracts by results, or let them run out; shown on manager pages, the Jobs screen and the Finances | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: Süper Lig foreign-player list (14, at most 10 born before 2004; Turks and Turkic nationals free) and team-sheet minimums for players trained in the country (Pro League 6, Championship 7) | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the real squads stand as they are: every player in a squad when the save begins keeps his registration place until he is sold or released, and newcomers must fit the rules around them | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: no contract or loan for a player who wouldn't fit your league list until you make room: the talks and an inbox message name the weakest players to sell, loan or release, with a button to your squad; the same message when one of your own players can't be registered | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: change formation mid-match (on the team screen with your substitutions, or in Tactics); the match report rates the substitutes too, with when each came on and went off | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: bids for your players show the scout's estimate of the most the club would pay and a tension meter like your own talks, on the Offers tab and the player's page | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: keepers are rated on how they play as much as on their price: Joan García (87) and Raya (84) now rank with Courtois and Kobel, and Oblak drops to 83 | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: a player whose stats put a skill above 99 no longer ends up rated over his level: Joan García is 86 at season start, not 91 | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the weekly refresh rebuilds the Today data every Monday with every league, Europe, the guest clubs and international football, and publishes it only if it passes the data check and five weeks of play | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: a Today save starts with the managers really in charge that week: a club whose FotMob manager differs from the manager records has its new man, and the one who left is out of work | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the giants no longer run away with their leagues: a side in front eases off, system fit is worth 1.5% not 4%, and big-league champions average about 92 points (per 38 games) instead of 95, 100-point seasons are 11% of seasons instead of 29%, and draws are 25% (real ~25%); the Jobs page shows your ability and reputation against each club's | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: playing as the real manager, you start with his ability too, so boards rate you as him (Flick can walk into almost any job) and your results move it from there | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: manager ability trusts short careers less, counts a second-division rise half and caps any one spell, and ignores assistant and youth-team years listed like a head coach's: Flick and Guardiola lead, Fàbregas is 86 not 95 | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: every club has its real second colour, and the game wears your club's colours: a band in both across the top, its colour for buttons and highlights in place of orange, club and player pages in that club's colours, and each side's kit colour on the scoreboard and match report | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: second colours also from each club's Wikipedia navigation box when Wikidata has none (Lens gold and red, West Ham claret and sky blue), and the 51 European guest clubs get theirs too | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: five clubs' second colours the sources get wrong are set by hand: Bayern red and white, Dinamo Zagreb blue and white, Rennes, Guingamp and Gençlerbirliği red and black | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the live scoreboard stays in view as you scroll, the referee's whistle sounds at kick-off, half time and full time (made in the browser, with a mute button), and full time shows the whistle and score and then opens the match report | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: winning a trophy fires confetti in the club's colours with the crowd's roar and applause: league titles on the final day only, cups after the final; simulating stops on a trophy day | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: unveilings: a contract signed, then a press conference with flashes and applause; the manager shakes an executive's hand on a new save or a new job, and a new signing holds up his shirt | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: Watch match opens with a player in your kit striking the ball at the screen, with the thud, a shake and a wipe in your club's colour into the match | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the whole game takes your club's two colours (Como blue and white, Dortmund black and yellow); the unveiling shows the real contract (dates, salary or wage, fee or loan terms, board target) with "Agreeing terms" while a new save is made, and the unveiling and Watch match intro are restyled as backlit, broadcast-style scenes | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: picking a club on a new game: one league bar with arrows, a card in the club's colours with its crest and stars to step through the clubs, and the club's file beside it (board expectations, money, academy, ground, manager, best players, budgets, kits); the page takes the club's colours as you browse | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: loans are negotiated like transfers: the lending club's wage share is haggled with the same tension bar, counters and cooling off, and an option or obligation to buy (loan-listed players only) is haggled like a fee | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: transfers and loans are easier for your club, still realistic: clubs always hear a respectable offer from you (up to 6 points short for their best three, 10 for others), sell good squad players and last season's signings at a premium, and smaller clubs lend a bigger one any player but their best three for nearly all his wage | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: unveilings show only the signed contract; the press conference (figures, flashes, applause, handshake, shirt) is gone | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: budgets: move money between the transfer and wage budgets, ask the board for more every 90 days (it weighs spare cash, the owners and your results), and the share of a sale fee you can spend again now depends on the club (owners, cash, debt, LaLiga's limit) instead of a flat half | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: where you stand with the board: a board panel at the top of Home (confidence out of 100, target, position, form, reasons, the summer outlook), your job and the transfer budget left in the header, inbox warnings and an ultimatum before any sacking, a verdict with three games left; simulations update every screen as they play and can be stopped | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the navigation is grouped into sections (Home: Home, Inbox, News · Squad: Squad, Academy · Season: Fixtures, Calendar, Table, Cups, Stats · Transfers: Transfers, Scout · Club: Finances, Managers, Jobs, International · Save), each section's pages in a row below; page addresses are unchanged | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the Watch match intro uses a real animated player (a flying volley from LottieFiles) in your club's kit, the ball flying into the screen before the wipe to your crest | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: Transfers opens on Search players: eight filter tiles (name, position with a pick-on-the-pitch, nationality with flags, transfer status, age, league, club, price & level), each typed into with a list that narrows as you type, the tile you are in filled in your club's colour, a live count of matches, and a results list with chips, sorting, asking price and wages | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: fairer board expectations: a target set mid-season starts from where the club stands (points won plus what the squad should take from the games left), with a steady climb expected; you're judged from your fifth game in charge; and time to build: first and second years, your record against past targets (misses add up, beaten targets earn credit), trophies, your name against the club's, and progress on last season all move your security | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: board targets never sit in the relegation places (the lowest is the last safe place, "Stay up: finish 17th or higher"), and every target reads as the least the board accepts with its meaning beside it, including a new Top half | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: reputation keeps moving with results (it used to stall 2 points short), European runs to the last 16 and beyond raise reputation and prestige, and a club with a big history falls more slowly; a Villa in the top four for years now overtakes a Manchester United stuck in mid-table as a draw for players | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: difficulty levels on the new-game screen (Easy, Normal, Hard: your budgets, the board's patience and what clubs ask you), and training: squad intensity (growth against injuries and recovery), a focus for each player's development and new positions learned in training | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the board judges you like real boards do (fitted to 1,802 real sackings since 2010): a bad run against what your squad should take, not a bad week; about two months of one on Normal, three on Easy, six weeks on Hard; safe while on course for the target or finishing on it; time depends on how you arrived; and on a new save or job the board writes to you with its view instead of announcing an appointment | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: cups and Europe checked against real sackings (Champions League since 2011-12, English and German cups since 2018-19): European exits and ordinary cup exits make no difference, but a national cup defeat by a lower-division side now counts against you as a bad result, weighed a little below a league defeat | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: every club's board now judges its manager like yours (bad runs, credit, on course, each league's real speed), so computer clubs sack at real rates; new managers are named in a day as real clubs do (was 4–16 days); derby defeats count extra with the fans (measured on 643 real derby defeats); unrest in the dressing room shortens a bad run's patience; and veterans announce their retirement in the spring, then retire when the season ends | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: talk to your players (praise, demand more, promise football, talk an unsettled player round) and hold squad meetings, with a Dressing room view on Squad; and the fans: a mood at every club from results, derbies, cups, trophies, sales of favourites and big signings, which fills or empties seats and, when angry or protesting, makes the board quicker | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: a Board page (Home → Board) with the season's chart of the board's confidence and the fans' mood, the board's reasons in four groups and the fans; the club page shows the board's target and patience, the fans, rivals and derby results, honours and managers; derbies are marked in Fixtures and the Table has each board's target | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: press conferences before and after the big games (derbies, the top four, knockout ties) and after heavy defeats: your answers move the squad's and a player's morale and the fans' mood, and bold claims are judged by the result | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: picking a club: the country (with its flag) on top, the club card in the middle and the country's leagues (with their logos) below it, each bar with its own arrows (England, then the Premier League or the Championship); clubs in alphabetical order | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: seven more top flights (Scotland, Austria, Switzerland, Greece, Norway, Czechia, Denmark) with their real squads, managers, honours, money and rivalries; their real formats (the splits into groups, Greece's halved points, Czechia's middle group), their squad and foreigner rules, Austria's pot for Austrian players, qualifying for Europe settled by strength, and Norway's calendar-year season with its own transfer windows | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: a ratings explorer, separate from the game (`npm run ratings`): every player plotted by current rating against potential, or by age to see the best at each age (with each player's rank at his age), filtered by name, age, ratings and any number of leagues, clubs, positions and nationalities, with a sortable table | — |
| Update | ✅ Done: real club money: 210 clubs start on their published accounts (matchday, commercial and TV each fitted), 236 pay their real staff costs, and every league's formula is fitted to its published clubs and its total, so the clubs without accounts are realistic too; recently relegated clubs start with their parachute payments, and the game's wage model is refitted to the new wages | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: real crowds (FotMob's average home attendance) drive matchday income; every club has its real owners and how much they put in (shown on the Finances screen); selling clubs (Portugal, Belgium, the Championship) list their best young players each summer to balance the books | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: Fixtures and Table pick a league from one dropdown grouped by country; the transfer search has no dropdowns: position, nationality, transfer status, league and club step with arrows like the club select screen, and typing jumps to a match | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the club select screen steps through the countries in alphabetical order (Austria to Türkiye); a country's leagues still go top flight first | — |
| Update | ✅ Done: the Fixtures and Table dropdowns list the countries in alphabetical order too | — |
| Update | ✅ Done: League leaders picks its league from the same dropdown, grouped by country in alphabetical order | — |
| Update | ✅ Done: the weekly refresh's download is split into jobs that run one after another (the top flights and second tiers, the next four top flights, the seven smaller ones, Europe and the guest clubs, then the build), each well inside GitHub's 6-hour limit, so it no longer times out | — |
| Update | ✅ Done: Transfers has Search, Shortlist, Recommended, Negotiations and Done deals; a player's name opens a quick view (his card, cost, Buy, Loan, Shortlist); the shortlist lists your targets with Buy and Loan; buying and loaning happen on their own screens, step by step, with the talks as a conversation, your budget before and after, and where he'd fit in your squad | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: clubs have transfer and loan lists from the first day of a save, picked mainly from real playing time (this season's minutes in a Live save, last season's at the start of a season); young players and older ones still under contract go on loan, the rest for sale, and players whose contracts are running out are cashed in | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: saves start with this season's real loans between clubs in the 21 leagues (about 500, read from the players' FotMob pages): each loanee plays for the club he's on loan at, his wage is his parent club's and is split between the two clubs, and he goes back when the season ends | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: real loans now come from every club's FotMob transfers, second divisions included (about 780); real loans carry estimated options to buy that computer clubs take up for loanees who played regularly; young loanees who aren't playing are recalled in January; up to 6 loanees over 21 per club, as FIFA's rule; clubs with the same owner lend to each other; loans end on their agreed date | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: no guessed manager styles: styles now count this season's games and are weighted by the games each manager had; a manager too new for games of his own plays his club's way (its own recent seasons); made-up coaches take a real coach's measured style; every club in the 21 leagues has its own style in the managers file. The style check (`scripts/style-check.ts`) shows the engine following real clubs more closely: possession 0.52 → 0.67, long passes 0.42 → 0.55, pressing 0.24 → 0.52 | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the 3D match demo is in the repo (`demo/`) as two games, Manchester United v Manchester City and Real Madrid v Barcelona, with a full-screen view; every player has tendencies from his real numbers, including how far out he shoots from; players make choices from the expected value of each option, use their ratings, and are calibrated so passes, possession and strikers' shots match the real ones | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the 3D demos play like real matches: a kick-off screen, half time with the score and a button for the second half, a full-time card; real throw-ins (about 10 to 15 a side), penalties with everyone outside the box, goal kicks from the six-yard box, footballer figures that face the ball, recovery by role, a real-size ball, and each side's defending fitted so the xG and scores come out at a real level |
| Update | ✅ Done: the 3D demos pass like real teams: each player's passes are fitted to his real accuracy (United 86%, City 87%, Madrid 91%, Barcelona 93%), long balls and crosses go astray more, the tempo is quicker and passes stay on the grass; the game slows down for goals and big chances and replays goals; new lighting, a striped pitch, shaped footballers with full kits, advertising boards and floodlights | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: aerial ratings follow the headers players really win: half FotMob's aerials-won percentile, 35% height, 15% clearances (was 55% height). João Neves rises 61 → 66, Rüdiger falls 80 → 75; league results are unchanged (2.03 goals a game, champions and scorers within season-to-season noise) | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the 3D demos play a match day as the website does, using the website engine's own numbers: home advantage, form from each side's last five real results, the manager's measured style and tactics, tiredness, substitutions from a real bench, fouls and cards at each side's real rates (second yellows and reds), injuries from each player's real record and the website's injury catalogue, saves tipped behind or parried for a follow-up, the woodwork, headers counted, and goals, cards, subs and injuries listed under the score | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: every screen redesigned in one kit inspired by FM and EA FC: club-colour banners only where they help, shirts in club colours instead of player photos, flags by every nation; Squad stats, Academy and Training simplified; Injuries and Contracts get their own pages; the player page lists every attribute with tabs for contract, talks and career; Outlook-style inbox and negotiations; fixtures by month; Finances as money mosaics; 16 formations (was 7); scout search filters fixed; board notes tagged good or bad by the engine | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: in the 3D demos a pass goes wrong mostly under pressure and lands near where it was aimed (overhit, underhit or a little wide) instead of being sent to the touchline under no pressure; refitted, pass completion stays at the real rates (United 83%, City 86%, Madrid 89%, Barcelona 91%) | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: goals at real levels (a simulated season 2.81 a game, was 2.50; draws 25.5%, was 28%), with shots spread more across midfield; boards judge a struggling strong squad on how it has actually played, so Pochettino at a United side 19th gets a target of 15th and keeps his job unless it slides; clubs don’t re-hire a manager they sacked; five out-of-date browser tests fixed; one set of morale words; demo throw-ins from wide misplaced passes; demo players speed up and slow down like people, defend as one block with a single back line, set pressing traps by the touchline and overlap round their wingers, refitted to real possession and pass completion | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: team shape checked against real tracking data (SkillCorner's open matches, every player ten times a second). The engine's teams defend as a 32 m block (was 53 m; real 29 m), 15 m between the back four and the next line (real 12 m); a simulated season still averages 2.79 goals, with home wins 44% (real about 45%). In the 3D demos players walk and jog about the shape and only run when it matters (average speed 2.4 m/s, was 4.1; real 2.0), the shape follows the ball a second behind, and both demos are refitted to real possession and xG | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: January stays realistic for computer clubs, but your own bids get a dearer way in instead of a flat no: a club that won't discuss a player mid-season hears you for 25% more (40% for a top-four side's regular), and you can be short of the size it wants at 6% more per point, as in summer; a top-four side's three best players still stay | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: in the 3D demos long shots come at real levels (United v City 48% of shots from outside the box, was 69%; long-shot goals 0.4 a match, was 1), as a side's defending no longer inflates shots from distance, players rarely shoot from beyond 25 m and about one long shot in eight is blocked; refitted, possession and xG match the real games again (United 47.5%, real 46.7%; Madrid 43.1%, real 43.0%). Replays after a goal show a clear Replay banner at the top, and the GOAL sign clears when the replay starts | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: watch your matches in 3D or on the 2D board, switched at any time. The 3D view acts out every engine step with the demos' stadium, players and movement (passes along the grass or in the air, set pieces with walls and markers, saves, misses and goal celebrations), with four cameras (Broadcast, Tactical, Behind the goal, Top down). The Save page's Match view tile sets each device's view and camera: computers start in 3D, phones in 2D, and browsers without 3D get 2D. three.js loads only for 3D, in a file of its own | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: what a player on the ball does now comes from a model learned from 1.9 million real decisions (StatsBomb open data; log-loss 0.50 on unseen matches against 0.81 for the old table, and checked on Wyscout data), and who he passes to from a model learned from 164,000 passes with every player's position (picks the real target 50% of the time, the old rule 19%). Around it: real-style carries, box marking, harder passes into the box, wingers holding width and full-backs overlapping. Every match calibration target is met; a simulated season averages 2.88 goals. Strikers still take too many shots (top scorers too high), left for the stat fixes | [How the world works](docs/How%20the%20World%20Works.md) |
| Update | ✅ Done: the Champions League, Europa League and Conference League are back in new saves: in the browser the calendar found too few free Wednesdays (international windows and single rescheduled league games blocked them), so the European competitions were never created. Now only a full league round or an international window blocks a week, and odd games move. Browser checks for cups and transfers updated (they dismiss trophy celebrations and pick a player open to talks). |
| Update | ✅ Done: a new match screen. 2D/3D, camera and full screen sit at the top right of the pitch (full screen in both views); the controls fit on one line; live stats, commentary and line-ups sit beside the pitch (tabs on a phone); in 3D only the man on the ball is named; an away side whose second kit is the home kit turned round wears a change kit. Browser checks for desktop and phone cover it. |
| Update | ✅ Done: selling. Bids for your key men start from their full worth and can stretch to 110–130% of it; sometimes a low opening bid, sometimes a rival tops the best offer, often nothing. Bids open as talks like buying (conversation, scout's read, your grade from your side, a note when the buyer's budget is the limit) and stay listed when they end. Search: fit first, then rating, potential and value; a position search counts players who also play there (tagged, with their rating there) unless "Main position only" is on; lowest potential and fit filters, on Scout too. Negotiations tabs: All, Transfers, Loans, Contract renewals. |
| Update | ✅ Done: in 3D the players move with the ball: off the ball each paces himself to reach his new spot about when the ball arrives, so the whole team shifts as a pass travels instead of strolling after it. |
| Update | ✅ Done: a tutorial. New saves open with a guided tour of the top bar (eight stops, skippable, once per save); a How to play page (the ? in the top bar, Save, and the title screen) can run it again; each main screen shows a one-line tip the first time it is opened, which can be turned off in Save. |
| Update | ✅ Done: who shoots. Strikers took 55% of a side's shots and top scorers reached 40 to 48; strikers now come short, midfielders and the far winger run into the box, centre-backs mark the striker, and each position shoots at its real rate in the box (a 4-3-3's striker 37%; top scorers 23 to 37 a season, nearly all strikers). Computer clubs also play their real style (possession, directness, pressing): the engine's possession now ranks clubs 0.60 like real (0.50 before), long passes 0.65, final-third wins 0.50. |
| Update | ✅ Done: speed. Squad lookups that ran per transfer candidate or per club now run once, with identical results (checked over 75 days of play). On an emulated mid-range phone on slow 4G a new save opens in 14 s (was 28) and the month to the first match plays in 31 s (was 74). The full browser test pass (13 scripts, a whole season included) passes with no page errors. |
| Update | ✅ Done: pre-launch checks. A save two seasons in exports and imports cleanly (career screens, no page errors); Home now warns when the squad has no fit goalkeeper. |
| Update | ✅ Done: goals spread round the team and the better side wins more. The No. 10 shot twice as often as a real one, wingers and centre-backs too little, and a top scorer took 35 to 40% of his club's goals; now 34 to 37% in a season (real about 30%). A side 8 points better won 45% of games, now 49%; with real squads the better side wins 63% at an 8 to 11 point gap (was 57%). A season: 2.56 goals, 43% home wins, 25% draws, the top five leagues 2.5 to 2.8. |
| Update | ✅ Done: positions are picked in two steps (group, then exact spot) on Transfers and Scout; the Scout also counts other positions a player plays, after the main ones, with Main position only and Show more. |
| Update | ✅ Done: buying, loans and contract renewals share one screen layout: the numbers and tension on top, the talks as a chat, the offer as the reply box, money and squad depth at the side. Renewals have their own screen, opened from the player page, Contracts and Negotiations. |
| Update | ✅ Done: the guided tour now walks the whole game: after the top bar it opens every page of every section (29 stops) and points at the main thing on each, such as the pitch, the tactics, the position search or the budgets. Pages it explained skip their first-visit tip. |
| Update | ✅ Done: the 3D match view looks and moves like the demos: the pale, sunlit grass and soft kits (the newer three.js had been converting the colours), long soft shadows, the ball kept at the carrier's feet and rolling on to a receiver, the nearest defender closing the carrier down and jockeying him, brisker movement with a lean into bends, and the broadcast camera easing in near goal. The match plays out as fast as before. |
| Update | ✅ Done: the ball in 3D moves like a real one: passes go in straight lines into the receiver's path and slow as they roll, it changes direction only at a touch, it follows a dribbler's run instead of swinging round him, and it never jumps or slides to a player. A frame-by-frame test plays half an hour of two matches and checks it. |
| Update | ✅ Done: the scout's "Best at" names a player's best skills for his position (Yamal: dribbling and crossing; Courtois: goalkeeping) instead of whatever is rarest for his group (it said "tackling" for Yamal and "finishing" for Courtois). |
| Update | ✅ Done: computer managers set up for each opponent, depending on the man. A pragmatic one sits deep against a clearly stronger side and attacks a clearly weaker one, and in the match he pushes on when behind late or sits on a narrow lead; idealists keep playing their way. Sitting deep now really defends (fewer and worse chances against it), so it is a real choice for you as well. A season still comes out at 2.62 goals a game, with 26.7% draws. |
| Update | ✅ Done: formations are balanced. Before, a 4-2-3-1 took 1.84 points a game off an equal 4-3-3 and a 4-5-1 only 1.04. Now each shape keeps its character (attacking ones make and give away more chances) but against the shapes real clubs use, every one takes 1.21 to 1.49. Wide midfielders now get forward like wingers, and a calibration script measures and corrects each shape. |
| Update | ✅ Done: spoken commentary. Two commentators (Kokoro voices bm_george and bm_fable, recorded ahead of time) talk over the matches you watch in 2D and 3D: about 300 lines that fit the moment (an equaliser, a late winner, a hat-trick, a great save), every one of the 22,347 player names in the game said the way British TV says it (academy players too), and a crowd that swells with the chances. Goals cut in, the run of play only fills silence, faster speeds keep to the big moments, and it has its own switch in the match and on the Save page. |
| Update | Spoken commentary is taken out of the game for now: matches show the written commentary only, as before. The voice code and recording tools stay in the repository, unused, and the recordings are kept on disk, ready to be hooked back in later. |
| Update | ✅ Done: backup reminders. A save lives only in the browser, and clearing the browser's data deletes it. After each season Home asks for a backup file (Download backup, or Not now until the next season), unless one was made since or the cloud keeps the save up to date. The Save page shows the last backup on this device, and the new-game screen says where the save is kept. The title screen now says 21 leagues. |

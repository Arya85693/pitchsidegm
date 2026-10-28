# Athlete Intelligence & Decision Engine

A long-term software, data, and analytics project for soccer player evaluation, scouting, recruitment, and decision support.

The working title is **Athlete Intelligence & Decision Engine**. “Athlete” names the broader analytical idea. The domain stays soccer, so the system can go deep instead of spreading thinly across every sport. A final product name can wait until branding and deployment matter.

This repository currently holds the project direction. Application code has not started. The authoritative plan is [Athlete Intelligence and Decision Engine.pdf](Athlete%20Intelligence%20and%20Decision%20Engine.pdf). The datasets to bring in, and what each one is for, are in [Datasets](#datasets).

## Purpose

Professional soccer produces large amounts of player information: appearances, minutes, goals, assists, shooting, passing, possession, defensive actions, physical data, age, position, team, competition, and season history. Having that information does not answer a recruitment decision.

A club replacing a winger may face hundreds of players, a limited budget, an age range, tactical requirements, questions about whether performance translates between competitions, and a preference for development potential. A single leaderboard cannot resolve that.

The engine exists to close the gap between player data and useful decisions. The direction is **data → evidence → decision**. Raw soccer data goes in. Structured profiles, comparisons, rankings, recommendations, estimated value, fit assessments, and other decision-relevant outputs come out.

## What the system is for

The mature product is a lightweight internal recruitment and player-intelligence platform: a decision-support tool a soccer organization could plausibly use. It organizes evidence, identifies candidates, quantifies selected characteristics, reveals tradeoffs, and helps a person investigate a decision more systematically.

It supports human judgment. It does not replace scouts, and it does not treat a model score as proof that a player should be signed. A strong result says why a player surfaced, which information contributed, and where the limits are.

The work underneath the interface is the product. A conventional statistics site sorts players by goals, assists, pass completion, or progressive carries. This engine combines information and reasons over it: filter a population, normalize metrics, apply an interpretable weighting scheme, account for sample size, surface tradeoffs, compare profiles, rank candidates, and explain the result.

### Questions it should eventually answer

Features earn a place only when they serve a coherent decision.

- **Discovery.** Find players who meet concrete requirements, such as under-23 right wingers with enough minutes and strong progression and chance creation.
- **Similarity.** Given a player a club cannot acquire, find others with a similar statistical profile.
- **Role fit.** Distinguish profiles inside a position and match players to a set of responsibilities.
- **Value.** Compare estimated contribution with a representation of cost, and flag players who look unusually strong relative to that cost, with uncertainty visible.
- **Constrained recruitment.** Search combinations of signings under budget, age, position, and tactical limits.
- **Projection.** Where the data and a real test exist, investigate future development or future performance.

### Users

The primary conceptual user is a soccer recruitment or analytics professional: a recruitment analyst building a shortlist, a scout choosing whom to watch, a sporting director comparing options under a budget, or a coach or analyst comparing styles. A public site could later serve technically interested fans, journalists, students, and researchers.

Early versions do not need multiple user types. Roles and permissions appear only if a real workflow requires them.

## Long-term capabilities

These arrive gradually. The final platform does not need every soccer-analysis idea.

| Area | Direction |
| --- | --- |
| Player representation | A multidimensional profile, not one overall number. Attacking, midfield, and defensive dimensions differ, and roles inside the same position can differ. Exact stats and roles follow the data and the soccer reasoning. |
| Normalization and context | Rates, percentiles, standardization, position-specific comparison, minimum minutes, reliability, and competition context — each one only when it solves a specific comparison problem, with the method and its distortions explainable. |
| Ranking | Early weighted scores, later role-specific and interpretable. Weights represent priorities. If a recruitment score exists, a user can inspect what contributed to it. |
| Similarity | Rank other players by statistical profile. Decide features, scaling, position constraints, the similarity measure, missing values, and how little playing time affects confidence. Start with direct comparison. Euclidean distance, cosine similarity, or faster nearest-neighbor search only when they are appropriate and the data size requires them. |
| Recruitment search | Hard constraints plus softer preferences, with explanations and tradeoffs. |
| Valuation | Optional, and only with reliable information. Compare performance, age, role, development, comparables, and market information. Evaluate against history and expose uncertainty. The goal is relative strength versus cost, not an “objective” transfer price. |
| Prediction | Optional. A simple statistical baseline comes first. A model is added only for a genuine predictive question, with a clear target, separated evaluation data, a metric, leakage checks, a baseline comparison, and an account of the errors. |
| Validation | Historical tests for recommendations and predictions, using only information that would have been known at the time. |
| Squad optimization | Choose several players under a shared budget and positional needs. Begin with exhaustive search on a tiny candidate set, then more efficient methods when the problem and the algorithms justify them. |

## How the project evolves

The same project grows. It is not rebuilt from scratch at each stage. Architecture stays as simple as the current problem allows.

1. **Beginner program.** A small command-line Python program. A few players entered by hand, a handful of statistics, a simple score, a comparison, and printed output. Only language features that are already understood.
2. **Structured analysis.** Collections of players, calculated metrics, filters, rankings, and data read from files. Functions, then modules, as those tools are learned.
3. **A more dependable program.** Validation, error handling, clearer abstractions, type hints, configuration, documentation, and tests.
4. **Data processing.** Ingest public datasets, clean and standardize them, calculate derived metrics, and record where data came from, when it was collected, and what limits apply. Provenance is part of the design. Unavailable statistics are not invented.
5. **Persistent storage.** Files first. A relational database such as PostgreSQL when structured, related data needs keys, constraints, joins, transactions, and indexes.
6. **Deeper analysis.** Richer profiles, similarity, recruitment filtering, ranking explanations, and optimization. Predictive modeling only for a legitimate, testable question.
7. **Backend.** A Python API, likely FastAPI, once the analytical engine is already useful on its own. Routes expose search, profiles, comparisons, similarity, and recommendations. Analysis stays outside the route handlers.
8. **Website.** A deployable interface after the core is worth showing: directories, player pages, comparisons, similarity, recruitment search, shortlists, charts, and explanations. React and Next.js fit later, because they match existing web experience. Visuals should make an analytical question easier to answer.
9. **Professional practice, as complexity requires it.** Testing, debugging, Git history, documentation, deployment, performance measurement, and security basics. Authentication only if users need private shortlists, custom profiles, or saved analyses.

### Data

Which files and feeds to load, and in what order, is specified in [Datasets](#datasets). Early versions use players typed by hand. External data starts only when the program can already read a file or call an API.

Once a real source arrives, processing is explicit: ingestion, validation, cleaning, transformation, feature calculation, and storage. Names, clubs, competitions, identifiers, units, and missing records are handled on purpose, and a pipeline can be rerun safely. A missing statistic stays missing. It is not stored as zero.

### Engineering practices

- **Algorithms** appear when a feature needs them: dictionaries for lookup, sets for uniqueness, heaps for top-k retrieval, binary search on sorted histories, graphs for relationships such as movement between teams, and search or optimization for constrained recruitment. Techniques are not imported just to demonstrate them.
- **Testing** becomes serious once the foundations are in place. Calculations, transformations, ranking, filters, database operations, and API responses need checks, because a wrong formula can still print a plausible number. A discovered bug gets a test that would have caught it.
- **Errors** are handled deliberately: missing files, failed requests, invalid values, thin samples, and database failures. Recoverable failures stay distinct from bad analytical assumptions.
- **Performance** follows measurement. Profiling picks the bottleneck. Improvements might include a better algorithm, an index, vectorized work, caching, pagination, batching, or background processing, with the cost of each change understood.
- **Deployment** stays local until a public version is useful. Hosting should stay free or genuinely low-cost. Paid tools are considered only when a free option cannot provide the same result.
- **Documentation** grows with the software: how to run it, how the parts interact, where data comes from, model assumptions, schema, API use, tests, and known limits.

## Portfolio context

The project is built progressively from first principles. Ideas from an earlier soccer analytics effort — an ETL pipeline, normalized metrics, role-based scoring, and similarity — can inform the direction. This repository is a new system, developed as the implementation becomes understandable enough to change and defend.

It is meant to complement Hoops Stock Market. That project combines basketball with markets and full-stack product work. This one combines soccer with statistics, algorithms, decision support, data engineering, and software systems.

It belongs on a résumé only after the functionality exists and has been measured. Useful later evidence includes data scale, speed, leagues or seasons covered, validated model error, search latency, meaningful test coverage, and gains from indexing or other measured optimizations.

## Boundaries

These limits are part of the design.

- Technologies are added because they solve a current problem.
- The interface presents analysis. Charts are there to explain a result.
- Machine learning is used when a simpler, evaluated approach is not enough.
- Python fundamentals stay ahead of framework and architecture work.
- Important components stay explainable, including simplified versions that can be rebuilt without assistance.
- Architecture stays small until scale requires more. A monolith can remain appropriate for a long time.
- Claims about players, predictions, and valuations stay within what the data supports.
- Private health, wearable, or other sensitive athlete data is outside the current scope.
- The software stack stays free: Python, Git, SQLite or PostgreSQL, FastAPI, the scientific Python libraries, React, and Next.js. The one planned paid input is API-Football Pro, about $19 a month, and only once the program can call an API.

## What success looks like

The project is in good shape when these are true together:

- It addresses a coherent recruitment and player-intelligence problem.
- Outputs go beyond raw statistics, and the central claims have been checked.
- The software is more than a notebook or a one-off script: tested, maintainable, and explainable.
- Another person can explore it through a usable interface.
- Performance fits the actual scale.
- The important parts can be implemented, debugged, modified, and defended in a technical conversation.

## Datasets

Nothing in this list is downloaded or subscribed yet. The repository should store derived tables and provenance, not a redistributed copy of a provider’s feed. An API key belongs in an environment variable and stays out of Git.

Bring sources in in this order. Later sources do not replace earlier ones, and their numbers are not blended into one score.

### 1. Hand-entered players

The first program uses a few players written directly in Python: name, position, and a handful of stats that the formula actually uses. No download, no key, and no file.

### 2. football.csv — first real file

Use this once the program can read a CSV. It is a file-handling exercise, not the live scouting feed.

| | |
| --- | --- |
| Source | [football.csv England](https://github.com/footballcsv/england), licensed CC0 |
| File to load | [Premier League 2020/21, `eng.1.csv`](https://raw.githubusercontent.com/footballcsv/england/master/2020s/2020-21/eng.1.csv) |
| Size | About 380 matches |
| Columns | `Round`, `Date`, `Team 1`, `FT`, `Team 2` |
| Grain | One row per match. Score is in `FT`. There are no players, shots, or expected goals. |

Keep the file in the local project. Record that it came from football.csv and the date it was saved.

### 3. API-Football Pro — current player data

This is the feed for how players are playing now. Subscribe to the Pro plan only when a Python program can call an HTTP API, save JSON, and read it back. The plan is about $19 for a prepaid month, 7,500 requests a day, and 300 requests a minute. It does not auto-renew. Documentation and signup: [api-football.com](https://www.api-football.com/). Base URL: `https://v3.football.api-sports.io/`. Send the key in the `x-apisports-key` header.

Load these seven competitions. Confirm each ID against `/leagues` before the first import. The IDs below are the ones API-Football publishes for these competitions.

| Competition | League ID |
| --- | --- |
| Premier League | 39 |
| La Liga | 140 |
| Serie A | 135 |
| Bundesliga | 78 |
| Ligue 1 | 61 |
| UEFA Champions League | 2 |
| UEFA Europa League | 3 |

A season is the starting year. The 2026/27 season is `2026`.

What to pull for the current season, then store locally with the fetch time:

- **Player identity and season totals**, from `/players?league={id}&season={year}`. Responses are 20 players per page. Read `paging.total` and request every page. A full import of these seven competitions is a few hundred calls, so do it on a schedule, about once a day, not on every page view.
- **Fixtures and results**, from `/fixtures?league={id}&season={year}`.
- **League table**, from `/standings?league={id}&season={year}`.
- **Per-match player numbers**, from `/fixtures/players?fixture={id}`, when a profile needs a single match rather than a season total.
- **Lineups and formation**, from `/fixtures/lineups?fixture={id}`, only around kickoff or after the match. Lineups are usually absent until shortly before the game.

For each player, keep the fields the API actually returns:

- Identity: name, age, birth date, birth place, nationality, height, weight, position, current club, photo URL, and the injured flag.
- Season totals: appearances, starts, minutes, goals, assists, shots, passes, key passes, pass accuracy, tackles, dribbles, fouls, yellow cards, red cards, penalties, and the 0–10 rating.
- A single match, when that endpoint is used: minutes, position, rating, shots, goals, assists, passes, tackles, interceptions, duels, dribbles, fouls, cards, and penalties.

Team totals for a match, when needed, come from `/fixtures/statistics`: shots, possession, corners, fouls, offsides, passes, cards, and saves. A match timeline of goals, cards, and substitutions comes from `/fixtures/events`.

A null field means that number was not supplied. Do not invent expected goals, progressive passes, carries, pressures, tracking coordinates, wages, or transfer fees from this feed. Those fields are not part of the plan. Transfer history and injury lists exist as separate endpoints and can be added later if a feature truly needs them.

The provider does not grant a license to republish its database. The site may show rankings, profiles, and explanations built from a local copy. It should not offer the raw responses as a public download.

### 4. Wyscout public events — one historical season

Add this when the program is ready for JSON, validation, and a real load into storage. Keep it in its own tables. Do not average it with API-Football.

| | |
| --- | --- |
| Source | Wyscout events released by Pappalardo et al. |
| Download | [Figshare collection](https://doi.org/10.6084/m9.figshare.c.4415000) |
| Paper to cite | [Scientific Data, 2019](https://www.nature.com/articles/s41597-019-0247-7) |
| License | CC BY 4.0. Attribution is required for any public use. |
| Coverage | 1,941 matches, 3,251,294 events, 4,299 players. Top five leagues in 2017/18, the 2018 World Cup, and Euro 2016. Frozen. It does not update. |
| Files | Competitions, matches, teams, players, events, referees, and coaches, as JSON. |
| Player fields | Name, birth date, preferred foot, height, weight, role, birth area, and passport area. |
| Event types | Pass, foul, shot, duel, free kick, offside, and touch, each with time, player, team, and pitch coordinates. |

Shots are in the file. Vendor expected goals are not. Progressive passes can be derived later from pass coordinates, with the rule written down. There is no carry event and no pressure event.

### 5. StatsBomb Open Data — separate historical events

Add this after Wyscout, in a second schema. It is the source for event-level expected goals, pressures, and carries, inside the competitions StatsBomb has released. It is not the live view of the current season.

| | |
| --- | --- |
| Source | [StatsBomb Open Data](https://github.com/statsbomb/open-data) on GitHub |
| Format | JSON. `data/competitions.json` lists competition-seasons. Match files, event files, and lineup files are named by ID. Some matches also have 360 freeze-frame files. |
| Spec | Event definitions, including `shot.statsbomb_xg`, are in the `doc/` folder of that repository. |
| Terms | Custom terms for research and genuine interest in football analytics. Published analysis must name StatsBomb and use the logo from their media pack. |
| What to load | The loader reads from that GitHub repository. Do not commit the raw JSON into this repository. |
| Coverage warning | The competitions file lists 80 competition-seasons. Many older entries are samples, not full seasons. Count matches before treating a season as complete. The open Premier League rows are 2003/04 and 2015/16. |

Use StatsBomb for historical profiling, similarity, and tests on the seasons it actually contains. A StatsBomb pressure is not a Wyscout duel, and neither is an API-Football tackle. Each provider’s metrics stay labeled with the provider.

### Sources that stay out

Do not scrape or import FBref, Understat, Transfermarkt, Sofascore, WhoScored, SoFIFA, Capology, ClubElo’s website, or the Fantasy Premier League API. Their terms do not allow this project to store and serve those pages. The `soccerdata` package scrapes several of those sites. Do not use it as the loader. TheSports is also out: its personal pricing starts far above what this project pays.

## Status

Planning only. The first program — a small Python script over a handful of manually entered players — has not been written yet.

# Athlete Intelligence & Decision Engine

A soccer scouting and recruitment engine. It starts as a first Python script and grows into a website with a chatbot that can answer questions like:

> "Find players with potential similar to Lamine Yamal, valued under $30M."

The engine searches a local database of players from Europe's top five leagues, ranks the candidates, and explains why each one came up. The chatbot is only the front door. It turns the question into calls to the engine and explains what comes back. **Every number in an answer comes from the database, never from the language model.**

The full direction is in the [project master brief](Athlete%20Intelligence%20and%20Decision%20Engine.pdf).

## Why this exists

A statistics site tells you what a player has done. A club replacing a winger needs something else: a short, explained list of candidates who fit a budget, an age range, a role, and enough playing time to trust the numbers. One leaderboard can't answer that.

This project moves from **data → evidence → decision**. Raw stats go in. Player profiles, similarity searches, rankings, and explanations come out. It supports a scout's judgment. It doesn't replace it, and no single score is presented as the truth.

## How the finished system fits together

```
FotMob ────────┐
Transfermarkt ─┼─► raw files ─► clean + match players ─► SQLite ─► analytics engine ─► API ─► website + chatbot
3rd source ────┘
```

## Data

**Scope:** Premier League, La Liga, Bundesliga, Serie A, and Ligue 1. Other leagues come after phase 15.

| Source | What it provides | Built in |
| --- | --- | --- |
| [FotMob](https://www.fotmob.com/) | About 40 league stats per season (goals, xG, xA, xGOT, chances created, dribbles, passing, tackles, interceptions, recoveries, ratings), plus player-page stats: duels, aerials, touches in the opposition box, crosses. Complete from 2020/21. No progressive carries | Phase 7 ([built](scrapers/fotmob.py)) |
| [Transfermarkt](https://www.transfermarkt.com/) | Master player list: date of birth, position, foot, height, club, market value (€), value history, contract expiry | Phase 8 |
| [Understat](https://understat.com/) or Sofascore | Longer xG history (Understat goes back to 2014/15) or wider match-level stats | Phase 9 |

Understat has shown only a maintenance page since at least November 2026. Phase 9 uses it if it comes back, and Sofascore if not.

**Rules for collecting data**

- Raw responses are saved under `data/raw/` and **never committed**. Parsing always reads from those saved files, so fixing a parser never means scraping the site again.
- One request every 2–3 seconds, with a clear User-Agent. A full refresh runs at most once a week.
- Every stored row records its source and when it was fetched.
- A missing stat stays missing. It is never stored as zero.
- Raw data is not redistributed.

**Not used:** FBref, because its advanced (Opta) stats were removed in January 2026. WhoScored, because it duplicates FotMob and is the hardest site to scrape. ESPN, because it is too shallow for scouting.

## Roadmap

Fifteen phases. Each one builds on the last and uses only Python concepts I've already learned in my curriculum.

**A phase is finished when two things are true:** its "done when" check passes, and I can explain every line and rebuild a simplified version without help.

| # | Phase | What gets built | Main skills |
| --- | --- | --- | --- |
| 1 | Hand-entered players | Three players, per-90 stats, a simple score | Variables, types, arithmetic, f-strings |
| 2 | Decisions | Minutes threshold, age flags, scoring by position | Booleans, conditionals, logical operators |
| 3 | Many players | 15 players, filtering, a top-5 ranking | Lists, dictionaries, loops, sorting |
| 4 | Functions | `per_90`, `score_player`, `rank_players` | Functions, scope, first tests |
| 5 | Files | Players loaded from CSV, rankings saved to CSV | File I/O, `csv`, exceptions |
| 6 | Project structure | A package, a `Player` dataclass, a command-line tool | Modules, type hints, pytest, Git |
| 7 | **Scraper 1: FotMob** ✅ built | 46 player stats per season, all five leagues | HTTP, JSON, DevTools, rate limiting, retries |
| 8 | **Scraper 2: Transfermarkt** | Master player list with values | HTML parsing, BeautifulSoup, crawling |
| 9 | **Scraper 3: Understat or Sofascore** | Longer xG history or extra stats | Shared fetch code, offline tests |
| 10 | Matching players | One player ID across all three sources | Entity resolution, Unicode, validation |
| 11 | Database | SQLite schema plus a pipeline that runs end to end | SQL, schema design, indexes, transactions |
| 12 | Normalization and scoring | Percentiles and role scores with breakdowns | Statistics, pandas, explainability |
| 13 | Similarity and potential | `find_similar`, age-matched comparison, a backtest | Distance metrics, heaps, data leakage |
| 14 | API and website | FastAPI backend, Next.js frontend | REST, Pydantic, connecting frontend and API |
| 15 | Chatbot and deployment | Chat answers backed by the engine, a live site | LLM tool calling, evals, deployment |

---

### Phase 1: Hand-entered players

**Build**
- `main.py` with three players stored as plain variables: name, position, age, minutes, goals, assists.
- Calculate goals per 90 and assists per 90.
- Calculate a simple score, for example `goals_p90 * 0.6 + assists_p90 * 0.4`.
- Print one formatted line per player.

**What I learn**
- Values, variables, and assignment
- `int`, `float`, and `str`, and how they behave differently
- Arithmetic operators and the order they're applied in
- Why rates beat totals: 10 goals in 900 minutes is not the same as 10 goals in 3,000
- f-strings and formatting numbers
- Running a script from the terminal

**Done when:** the script prints every player's per-90 numbers and score, and I can calculate one of them by hand and get the same answer.

---

### Phase 2: Decisions

**Build**
- Skip players under 900 minutes because the sample is too small.
- Flag players under 23 as "young".
- Use different score weights for forwards and midfielders.
- Compare two players and print who comes out ahead, and by how much.
- Let the user type a position to filter by.

**What I learn**
- Booleans and comparison operators
- `and`, `or`, and `not`
- `if` / `elif` / `else`, including nested conditions
- `input()` and converting what the user types
- Thinking about sample size, the first idea of reliability

**Done when:** before changing a player's minutes or position, I can predict exactly how the output will change.

---

### Phase 3: Many players

**Build**
- Store about 15 players in a list of dictionaries.
- Loop over all of them to calculate scores.
- Filter by position, age, and minutes.
- Print a ranked top 5.
- Write a sort by hand once (for example, selection sort), then switch to `sorted()` with a `key`.

**What I learn**
- Lists and dictionaries, and when to use each
- `for` and `while` loops
- The accumulator pattern: totals, maximums, best-so-far
- Membership tests with `in`
- How sorting works and what it costs, then `sorted()` with `key` and `lambda`
- Why looking up a player by name in a dictionary is fast

**Done when:** the ranking is correct for any combination of filters I enter.

---

### Phase 4: Functions

**Build**
- `per_90(stat, minutes)`
- `score_player(player, weights)`
- `passes_filters(player, filters)`
- `rank_players(players, filters, weights, top_n)`
- A `main()` that only calls those functions.
- `assert` checks for `per_90` and `score_player`.

**What I learn**
- Defining functions: parameters, default values, keyword arguments, return values
- Scope: which variables a function can see
- Docstrings
- Splitting a problem into small, testable pieces
- Pure functions, which take inputs and return outputs without side effects
- Edge cases, starting with what `per_90` should do when minutes is 0
- First tests written with `assert`

**Done when:** every calculation lives in a function, and the zero-minutes case is handled on purpose.

---

### Phase 5: Files

**Build**
- Move the players into `players.csv`: about 30 real players, typed in by hand from public pages.
- Read the file with the `csv` module and convert each column to the right type.
- Write the rankings to `output/rankings.csv`.
- Handle a missing file and malformed rows.

**What I learn**
- Reading and writing files, and `with` statements
- `csv.DictReader` and `csv.DictWriter`
- Converting text to numbers safely
- `try` / `except` for `FileNotFoundError` and `ValueError`
- Why a missing value is different from zero

**Done when:** a broken row prints a warning and gets skipped instead of crashing the program.

---

### Phase 6: Project structure

**Build**

```
engine/
  __init__.py
  models.py     # Player dataclass
  metrics.py    # per-90 and scoring
  ranking.py    # filters and ranking
  io.py         # reading and writing CSV
  cli.py        # command-line entry point
tests/
requirements.txt
```

- `Player` becomes a dataclass with type hints.
- Command-line tool: `python -m engine.cli rank --position RW --max-age 23`.
- A virtual environment and `requirements.txt`.
- `pytest` replaces the `assert` checks.
- Every step committed to Git with a clear message.

**What I learn**
- Modules, imports, and packages
- `if __name__ == "__main__":`
- Dataclasses and type hints
- `argparse` for command-line options
- Virtual environments and `pip`
- pytest basics: test files, test functions, running the suite
- Git habits: small commits, clear messages, branches

**Done when:** `pytest` passes, and someone could clone the repo, follow this README, and run the command-line tool.

---

### Phase 7: Scraper 1, FotMob ✅ built

[`scrapers/fotmob.py`](scrapers/fotmob.py) was written first, as a worked example to study.

**Build**
- Fetch: league file → season IDs → season index → one JSON file per stat. Raw responses go in `data/raw/fotmob/<date>/<league>/<season>/`.
- Parse: combine about 46 stat files per season into `data/clean/fotmob_player_seasons.csv`, one row per player, plus a data dictionary.
- Backfill older seasons with `fetch --all-seasons`.

**What I learn**
- How HTTP works: requests, responses, status codes, headers
- Using the browser's DevTools Network tab to find where a page gets its data
- The `requests` library and sessions
- Parsing JSON into Python dictionaries and lists
- Extract first, transform later: save raw data, then parse it separately
- Rate limiting, retries with backoff, and downloads that resume after a crash
- Why a blank value isn't the same as zero

**Done when:** I can rebuild the fetch step from memory.

---

### Phase 8: Scraper 2, Transfermarkt

**Build**
- Crawl from each league page to its club pages, then to each squad page.
- For every player, collect: Transfermarkt ID, name, date of birth, position, preferred foot, height, nationality, club, market value, contract expiry.
- Collect market value history for players under 25.

**What I learn**
- HTML structure and the DOM
- CSS selectors
- BeautifulSoup
- Following links across pages without getting lost or looping
- Polite crawling: User-Agent, delays, caching
- Parsing messy strings, like "€1.50m" into `1500000` or written-out dates into `date` objects
- Handling missing fields without crashing
- `logging` in place of `print`

**Done when:** every squad player in the five leagues has a row with a value and a date of birth, and every parse failure is logged with its URL.

---

### Phase 9: Scraper 3, Understat or Sofascore

**Build**
- If Understat is back online: xG, npxG, xA, xGChain, and xGBuildup back to 2014/15, which gives phase 13 a longer history than FotMob.
- If not: Sofascore, for match-by-match player stats and a backup if FotMob changes.
- Find the endpoints using DevTools.
- Move the fetching code all three scrapers repeat into one shared helper.

**What I learn**
- Working with an API that has no documentation
- Navigating deeply nested JSON
- Timeouts, retries, and exponential backoff
- Writing custom exceptions
- Refactoring repeated code into a shared module
- Testing against saved sample responses (fixtures) so tests never touch the network

**Done when:** the third source is saved for all five leagues, all three scrapers use the shared helper, and the whole test suite runs offline.

---

### Phase 10: Matching players across sources

**Build**
- A master player table keyed on the Transfermarkt ID.
- Link FotMob players (and the third source's players) to it using normalized name, date of birth, and club.
- Use fuzzy matching for whatever is left over.
- A manual override CSV for the hard cases.
- A report listing unmatched players.
- Validation checks, for example: minutes are never negative, and players aren't credited with more goals than shots.

**What I learn**
- Entity resolution: deciding that two records are the same person
- Unicode normalization ("Gonçalo" vs "Goncalo")
- Using sets and dictionaries to join data
- Fuzzy string matching with `difflib`
- Writing validation rules
- Measuring the match rate
- Why a wrong match is worse than no match

**Done when:** at least 95% of players with 900+ minutes are matched across all three sources, and I have personally reviewed the unmatched list.

---

### Phase 11: Database

**Build**
- A SQLite database with these tables: `players`, `clubs`, `competitions`, `seasons`, `player_source_ids`, `understat_season_stats`, `fotmob_season_stats`, `market_values`, and `scrape_runs` (source, time, row counts).
- A loader that upserts (inserts new rows, updates existing ones), so reruns are safe.
- The engine reads from the database instead of CSV files.
- One command that runs the whole pipeline: scrape → parse → match → load.

**What I learn**
- SQL: `SELECT`, `JOIN`, `GROUP BY`, subqueries
- Schema design, primary and foreign keys, normalization
- Constraints
- Indexes, including measuring a query before and after adding one
- Transactions
- Upserts and pipelines that can be rerun safely
- Recording where data came from (provenance)
- Python's `sqlite3` module

**Done when:** the full pipeline runs with one command, and running it twice in a row leaves the row counts unchanged.

---

### Phase 12: Normalization and explainable scoring

**Build**
- Per-90 rates for every counting stat.
- A minimum-minutes rule.
- Percentiles within each position group.
- Role profiles (for example, "inverted winger" or "ball-progressing midfielder") defined as weight sets in a config file.
- Every score comes with a breakdown of which stats contributed and by how much.
- pandas and NumPy are introduced here.

**What I learn**
- Mean, standard deviation, z-scores, percentiles
- Why normalize, and what each method distorts
- Sample size and reliability, including pulling low-minute players toward the average
- pandas DataFrames and operations on whole columns at once
- Keeping settings in config files instead of in code
- Designing output a person can check

**Done when:** for any player, the engine prints a role score along with a breakdown that adds up to that score.

---

### Phase 13: Similarity and potential

**Build**
- `find_similar(player, filters)`: standardized stat vectors, a distance measure, and the top k results found with `heapq`.
- Filters: maximum value, maximum age, position, league.
- A "potential" mode that compares candidates' current numbers with the reference player's numbers at the same age, using past seasons from FotMob (and Understat, if phase 9 uses it).
- A backtest: run the potential search using only data available in 2019, then check how those players had developed by 2024.

**What I learn**
- Representing a player as a vector of stats
- Euclidean distance vs cosine similarity, and when each makes sense
- Why stats must be standardized before measuring distance
- Heaps and finding the top k in O(n log k)
- When brute-force search is enough, and when it stops being enough
- Data leakage, meaning accidentally using information from the future, and how to backtest honestly
- Baselines: does this beat simply picking the youngest players with high xG?

**Done when:** `find_similar("Lamine Yamal", max_value_eur=...)` returns ranked players with reasons, and the backtest result is written down, whether it's good or bad.

---

### Phase 14: API and website

**Build**
- A FastAPI backend with these endpoints:
  - `GET /players` for search and filters
  - `GET /players/{id}`
  - `GET /players/{id}/similar`
  - `GET /compare`
- Pydantic models for every request and response.
- Tests for the API.
- A Next.js website with a search page, player profiles with percentile bars, side-by-side comparison, and similarity results.

**What I learn**
- How a web server handles requests
- REST design, status codes, and returning useful errors
- Validating and serializing data with Pydantic
- Keeping analysis code out of route handlers so the engine works without the API
- CORS (letting the website call the API from a different address)
- Connecting a frontend to my own API
- Choosing charts that answer a specific question

**Done when:** every engine feature can be used from the website without touching the terminal.

---

### Phase 15: Chatbot and deployment

**Build**
- A chat panel on the website.
- The language model gets the user's question plus four tools, each mapped to an API endpoint: `search_players`, `find_similar`, `get_player`, `compare_players`.
- The loop: the model calls tools, the backend runs them, and the model writes an answer from the rows that came back. The same rows also appear as a player table.
- Rules:
  - No stat appears in an answer unless a tool returned it.
  - Dollar amounts are converted to euros before searching.
  - If a request is ambiguous, the bot asks a clarifying question.
- An evaluation set of about 20 questions, each with an expected filter or expected players, checked automatically.
- Deploy on a free tier, with API keys stored in environment variables and a daily request cap.

**What I learn**
- How tool calling with a language model works
- Writing tool schemas and descriptions a model can use correctly
- Grounding: keeping a model from inventing numbers
- Writing prompts
- Testing a language-model feature with a fixed set of questions
- Keeping API keys and other secrets safe
- Deployment basics: where code runs, configuration across environments, reading logs
- Controlling cost

**Done when:** on the live site, asking for "players like Lamine Yamal under $30M" returns the same players `find_similar` returns, with an explanation.

---

## After phase 15

- **Squad optimization:** choose several signings under one budget, starting with exhaustive search and moving to smarter algorithms.
- **Value vs. cost:** a model that compares expected contribution with market value and shows its uncertainty.
- **More leagues:** FotMob and Transfermarkt already cover them.
- **League strength:** adjust for competition level using [Club Elo](http://clubelo.com/).
- **Backup source:** Sofascore, in case FotMob changes or breaks.
- **Scheduled weekly scrapes**, and PostgreSQL if SQLite becomes a limit.

## Boundaries

- A technology gets added only when it solves a current problem.
- Python fundamentals come before frameworks.
- Machine learning comes only after a simple, evaluated approach turns out not to be enough.
- Claims about players, predictions, and values stay within what the data supports.
- Architecture stays as small as the problem allows.
- Close to zero cost. The only planned paid item is language-model usage in phase 15, kept under a daily cap.
- Code I can't explain doesn't count as done.

## Status

Phase 7 (the FotMob scraper) was built early as a worked example to study. Phases 1–6 have not started.

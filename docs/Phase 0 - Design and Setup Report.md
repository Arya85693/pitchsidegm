# Phase 0: Design and Setup Report

**Date:** 10 December 2026
**Result:** Done. The app shell builds and runs, and the rating-formula tests pass (5 of 5).

**Changed since:** the game grew from the big five to 21 leagues with Europe and international football ([Phase 18](Phase%2018%20-%20A%20Bigger%20World%20Report.md)); the Floodlit look was replaced by a kit inspired by Football Manager and EA FC that wears your club's colours ([Phase 19](Phase%2019%20-%20The%20Live%20Match%20and%20the%20Interface%20Report.md)).

This phase produced no gameplay. It made the decisions that the rest of the project depends on: what the game is, how it is structured, what the data looks like, and how a player's overall rating is calculated. Everything later builds on these choices, so this report explains each one and why it was made.

---

## 1. What was built

| File | What it is |
|---|---|
| `PROJECT_OVERVIEW.md` | The read-first document: vision, design, data sources, phases, decisions |
| `src/engine/types.ts` | The shared data model: `Player`, `Club`, `League`, `Fixture`, `MatchResult`, `NewsItem`, `SaveMeta`, `WorldSnapshot` |
| `src/engine/position-weights.json` | How much each attribute counts towards overall in each of 14 positions |
| `src/engine/ratings.ts` | `overallAt`, `overall`, `ratingInPosition`, `ageOn` |
| `src/engine/ratings.test.ts` | Tests for the weights and the rating functions |
| `src/styles.css` | The Floodlit theme: colour tokens, fonts, buttons, tables, cards |
| `src/main.tsx`, `src/ui/App.tsx`, `index.html` | The app entry point and a placeholder home screen |
| `package.json`, `tsconfig.json`, `vite.config.ts` | Project configuration |
| `.gitignore` | Replaced the Python-only template with one for Node and Python (see below) |

---

## 2. The project structure, and why it's split this way

```
pitchsidegm/
├── pipeline/            Python: scrape real data, build ratings, write world.json
├── public/data/         world.json: the real-world snapshot new saves start from
├── src/
│   ├── engine/          pure TypeScript game logic (no browser code)
│   ├── db/              IndexedDB storage (Dexie)
│   └── ui/              React screens
├── scripts/             command-line tools (calibration and the like)
└── docs/                one detailed report per phase
```

**The key idea is that `src/engine/` never touches the browser.** It has no `window`, no `document`, and no React. That gives three benefits:

1. **Testable.** Vitest can run the match engine and season loop directly in Node, thousands of times, to check that results are realistic.
2. **Movable to a background thread.** Simulating a season is heavy work. Because the engine is pure, it can later run in a Web Worker so the page never freezes.
3. **Separation of concerns.** The interface only displays state and sends commands. It never decides how football works.

The **Python pipeline is separate** because collecting and rating real data is a different job: it runs occasionally on a developer's machine (and later on a schedule), not in a player's browser. Its only output is one file, `world.json`. The game never scrapes anything itself.

---

## 3. The data model (`src/engine/types.ts`)

Every part of the game agrees on these shapes. Here are the choices that matter most.

### IDs are prefixed strings
Real players are `"p" + FotMob id` (for example `p618878`), real clubs are `"c" + FotMob id`, and generated youth players are `"g" + counter`. The prefix shows at a glance where something came from, and it keeps player, club and generated ids from ever colliding.

### Dates are plain `"YYYY-MM-DD"` strings
The game has its own calendar that moves one day at a time. Times and time zones would only cause bugs (a match "on 12 December" turning into 11 December in another time zone). Plain date strings also sort correctly as text.

### Money is whole euros, and wages are weekly
That's the convention in European football (wages are quoted per week), so numbers read naturally: "€200,000 a week".

### Thirteen attributes, each 1–99

| Attribute | What it represents in the match engine |
|---|---|
| pace | Runs in behind, recovery runs, winning races |
| finishing | Converting chances inside the box |
| longShots | Shooting from distance |
| passing | Short and medium pass accuracy |
| vision | Creating chances: key passes, through balls |
| crossing | Delivery from wide areas |
| dribbling | Beating a man, carrying under pressure |
| tackling | Winning duels |
| positioning | Defensive reading: interceptions, blocks |
| aerial | Headers and aerial duels |
| strength | Physical duels, holding up the ball |
| stamina | How quickly condition drops in a match |
| goalkeeping | Shot stopping (very low for outfield players) |

**Why 13 and not 30 like Football Manager?** Each attribute has to come from real statistics (Phase 1), and has to be used by the match engine (Phase 2). Thirteen is about the number we can measure from public per-90 data and that the engine can use. An attribute we can't measure would just be a guess presented as a fact.

### Personality is a separate 1–20 scale
`loyalty`, `ambition` and `professionalism` are hidden traits. They use a different scale from attributes on purpose, so the two are never mixed up. They drive behaviour, not match performance: transfer requests, the relegation exodus, and how well a player develops.

### Separate fields for sanctions
`Club.pointsAdjustment` and `Club.transferBanUntil` exist from day one, because the live real-world feed (Phase 11) needs somewhere to apply a real points deduction or transfer ban. The league table always adds `pointsAdjustment` to the points earned on the pitch.

### `Fixture.real`
In a **Live** start, matches already played in real life are loaded with their real results. `real: true` marks those, so stats screens can tell "happened in real life" apart from "simulated by the game".

### `MatchEvent` has `x` and `y`
Every event can carry where the ball was (0–100 on both axes, with the home side attacking towards x = 100). That's what lets Phase 5 draw goals and chances on a pitch, and what lets match reports say "a shot from the edge of the box".

### `WorldSnapshot`
This is the contract between the Python pipeline and the game: leagues, clubs, players (with attributes), every fixture, the real table, and the real points adjustments, all stamped with a `version` date. A save records which `worldVersion` it started from.

---

## 4. The overall rating

### Formula
For a player in a position:

```
overall = Σ ( weight[position][attribute] × attribute ) / Σ weight[position][attribute]
```

Each position's weights add up to 1, so overall is a **weighted average** of the attributes, on the same 1–99 scale.

### Example weights

| Position | Biggest weights |
|---|---|
| GK | goalkeeping 0.80, positioning 0.06, passing 0.06 |
| CB | positioning 0.24, tackling 0.22, aerial 0.17, strength 0.13 |
| CM | passing 0.22, vision 0.16, stamina 0.12, dribbling 0.11 |
| RW/LW | dribbling 0.22, pace 0.18, finishing 0.16, vision 0.12 |
| ST | finishing 0.30, pace 0.13, dribbling 0.12, aerial 0.11 |

### Worked example
Take a striker with finishing 88, pace 84, dribbling 80, and every other attribute at 55:

| Attribute | Value | ST weight | Contribution |
|---|---|---|---|
| finishing | 88 | 0.30 | 26.4 |
| pace | 84 | 0.13 | 10.9 |
| dribbling | 80 | 0.12 | 9.6 |
| aerial | 55 | 0.11 | 6.1 |
| strength | 55 | 0.10 | 5.5 |
| longShots | 55 | 0.08 | 4.4 |
| vision | 55 | 0.08 | 4.4 |
| passing | 55 | 0.08 | 4.4 |
| **Total** | | **1.00** | **71.7 → 72** |

As a centre-back, the same player would be much lower, because CB weights tackling, positioning and aerial heavily. A test checks exactly that.

### Why the weights live in a JSON file
The Python pipeline needs the same formula when it calibrates (Phase 1 checks that the best players come out around 88–92). If the weights were written separately in Python and in TypeScript, the two copies would drift apart over time. With one JSON file read by both languages, they can't disagree.

### Playing out of position (`ratingInPosition`)

| Situation | Effect |
|---|---|
| A position the player is listed for | Full rating |
| Same group, not listed (a CB at RB) | × 0.92 |
| Different group (a CB in midfield) | × 0.75 |
| An outfielder in goal, or a keeper outfield | × 0.35 |

AI line-ups (Phase 3) use this to avoid silly selections, and the squad screen (Phase 4) shows it when you move a player.

### Tests (`ratings.test.ts`)

| Test | Why it matters |
|---|---|
| Every position's weights sum to 1 and use real attribute names | A typo in the JSON would silently break ratings |
| A flat-70 player is 70 everywhere | Shows the formula is a true weighted average |
| A striker profile rates higher at ST than at CB | Shows the weights express what each position needs |
| Out-of-position penalties apply; a CB in goal is under 30 | Guards `ratingInPosition` |
| `ageOn` counts birthdays correctly | Age drives potential, development and retirement; an off-by-one here would spread everywhere |

---

## 5. The Floodlit theme

| Token | Hex | Use |
|---|---|---|
| bg | `#0E1A14` | Page background: a pitch at night |
| card | `#16261D` | Panels and tables |
| text | `#EEF3EC` | Chalk white |
| muted / dim | `#A9BBAD` / `#7F9585` | Labels and secondary text |
| accent | `#FF6B2C` | Kit orange: primary buttons, selection, focus, the live marker. Used sparingly |
| pos / neg | `#4CC38A` / `#F0605D` | Good and bad outcomes (wins, losses, rating changes) |

**Type:** *Barlow Condensed* for headings and every number (a scoreboard feel; numbers line up because of `tabular-nums`), and *Barlow* for body text. Both are self-hosted through Fontsource, so there are no calls to Google Fonts and nothing else to fetch.

**Why this look:** your other sites (Matchup DNA, HoopStockMarket, and your portfolio) are all built on navy. Dark green with orange is clearly different, obviously football, and still easy on the eyes.

---

## 6. Other setup decisions

- **`.gitignore` replaced.** The old Python template ignored any folder named `lib/`, which would have hidden `src/lib` in a JavaScript project. The new one covers Node, Python, raw scrape data (`pipeline/data/raw/`, which is never committed), test output, and `.env` files.
- **Fonts installed from npm,** not loaded from Google, so they work offline and don't send visitor data anywhere.
- **`npm run build` = `tsc --noEmit && vite build`.** Type errors stop the build, so Vercel can never deploy broken types.
- **TypeScript 7, Vite 8, React 19, Tailwind 4, Vitest 5.** These are the current versions as of December 2026.

---

## 7. How to check this phase yourself

```powershell
npm install
npm test          # 5 tests pass
npm run build     # builds to dist/
npm run dev       # open http://localhost:5173 to see the shell
```

---

## 8. How to explain this phase in an interview

- "I separated the **pure game engine** from the **interface** and the **data pipeline**. The engine has no browser dependencies, so I can test it with thousands of simulated matches and later move it to a Web Worker."
- "One **shared types file** is the contract between the Python pipeline, the engine and the UI. The pipeline's whole output is a typed `WorldSnapshot`."
- "Overall rating is a **position-weighted average** of 13 attributes. The weights live in **one JSON file read by both Python and TypeScript**, so calibration and gameplay can't drift apart."
- "I chose **13 attributes** because each has to be measurable from real per-90 stats and used by the match engine. More attributes would have meant inventing numbers."
- "I **planned for live real-world events in the data model from day one**: points adjustments and transfer bans are club fields, and real results are flagged on fixtures."

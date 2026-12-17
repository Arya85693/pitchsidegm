# Phase 11: Real-World Feed Report

**Date:** 10 December 2026
**Changed since (11 December 2026):** real points deductions, transfer bans and fines at your own club are reported but not applied (your club answers only to the game's financial rules), and real news from an earlier season than the save's date is skipped. Rumours are no longer read from the feed: the game writes its own (rumours.ts). See [How the World Works](How%20the%20World%20Works.md). Rumours are written by the game instead of read from feeds ([Phase 17](Phase%2017%20-%20Transfers%2C%20Scouting%20and%20Squad%20Rules%20Report.md)).

**Result:** Done. A Python script reads football RSS feeds, spots a small set of real club events, and publishes them to `public/data/events.json`. A scheduled GitHub Actions job runs it every six hours. Every save reads that file and applies each event once, on its date, with a news story linking to the original report. The "Done when" check passes on a real event: Everton's 10-point deduction from November 2023 was detected from two outlets, published, and applied to a test save exactly once (Everton 18 → 8 points). All tests pass.

Football Manager and FC Career Mode freeze the world on the day you start. PitchsideGM's idea is a **living world**. Your save is your own story, so real transfers, injuries and results don't touch it, but **real club events still do**: points deductions, transfer bans, fines, takeovers and sackings. **Rumours** only cause unrest. That is the owner's product decision from the overview ("real sanctions and events apply in full; rumours apply partly"). This phase builds it in two halves:

- **The pipeline** (`pipeline/feed.py`) turns headlines into a small list of events it is confident about.
- **The engine** (`src/engine/realworld.ts`) applies those events to a save, once each, at the right date.

---

## 1. What was built

| File | What it is |
|---|---|
| `pipeline/feed.py` | Reads the RSS feeds, matches clubs and players, detects events, merges reports, applies the two-outlet rule, writes `events.json` |
| `pipeline/tests/test_feed.py` | 11 offline tests for the feed |
| `pipeline/tests/fixtures/feeds/1-BBC Sport.xml`, `1-Sky Sports.xml` | Saved RSS files with the real Everton headlines (and fake test links) |
| `.github/workflows/real-world-feed.yml` | The scheduled job: every 6 hours, test, run the feed, commit if changed |
| `public/data/events.json` | The published feed every save reads |
| `src/engine/realworld.ts` | `RealEvent`, `EventFeed`, `REALWORLD_TUNING`, `dueEvents`, `applyRealEvents` |
| `src/engine/realworld.test.ts` | 5 tests: applied once, filters, bans/fines/takeovers, rumours, a rumour that no longer makes sense |
| `src/engine/world.ts`, `season.ts` | `GameWorld.appliedEvents` (the ids already applied), set to `[]` by `newGame` |
| `src/game/worker.ts` | Fetches the feed and applies events while the game plays |
| `scripts/realworld-e2e.ts` | The end-to-end "Done when" check |

---

## 2. The big picture

```
 RSS feeds ──► parse_rss ──► detect ──► merge ──► two-outlet rule ──► events.json ──► worker ──► applyRealEvents
 (7 outlets)   (headline,    (regex      (same     (hard: 2+ outlets;   (committed by     (fetch     (once per save,
               summary,      rules,      event,    else wait in         GitHub Actions    every      on its date,
               link, date)   clubs,      4 days)   "pending")           every 6 hours)    30 min)    with a story)
                             players)
```

The pipeline is **careful**: it would rather miss an event than publish a false one, because a wrong points deduction in someone's save is far worse than a missing one. The game is **simple**: it trusts the file, re-checks one rule, and keeps a list of what it has already applied.

---

## 3. Reading the feeds

### The outlets and their tiers
Each feed has a **reliability tier**: 1 for an established national outlet, 3 for a gossip-friendly one (`FEEDS` in `feed.py`):

| Outlet | Tier | Covers |
|---|---|---|
| BBC Sport | 1 | England mostly |
| Sky Sports | 1 | England mostly |
| ESPN | 2 | All leagues |
| Football Italia | 2 | Serie A |
| Get French Football News | 2 | Ligue 1 |
| Marca (English edition) | 2 | La Liga |
| Football365 | 3 | England, opinion and gossip |

The tier matters in two places. A published event carries `reliability`, the **best (lowest) tier** among its outlets (`reliability()`). Rumours use it to decide how hard they hit (section 12).

**The Guardian was dropped.** Its feed refuses Python clients with HTTP 403. Getting round that would mean pretending to be a browser, which goes against the project's rule of only using public data politely, so it was removed instead.

### Fetching
`fetch_feeds()` requests each URL with a 20-second timeout and waits 2 seconds between feeds (the same politeness rule as the Phase 1 pipeline). A failed feed prints its error (for example `Get French Football News: HTTP 520`, which happens now and then) and the run carries on with the others.

### Parsing (`parse_rss`)
For each `<item>` it keeps only the **title, the description (first 300 characters, HTML removed), the link and the date**. It never fetches the article itself, as the data-sources table in the overview promises: "RSS headlines and links only, never full articles".

- **Dates** come from `pubDate`, converted to UTC and kept as an ISO date (`2023-11-17`). A missing or broken date becomes today.
- **Encoding.** `parse_rss` is given the raw **bytes** (`r.content`), not text. Marca's accents came out garbled when the bytes were first decoded as text by `requests`. Given bytes, the XML parser reads the file's own `<?xml ... encoding="..."?>` declaration and decodes correctly.
- **Bad XML** returns an empty list instead of crashing the run.

For tests, `read_dir()` reads saved files named `<tier>-<Source name>.xml`, so `1-BBC Sport.xml` becomes outlet "BBC Sport", tier 1.

---

## 4. Event types: hard and soft

| Type | Kind | Example headline | Extra field |
|---|---|---|---|
| `points_deduction` | hard | "Everton deducted 10 points" | `points` |
| `transfer_ban` | hard | "Chelsea handed a two-window transfer ban" | `windows` |
| `fine` | hard | "Man City fined £2m" | `amount` (euros) |
| `takeover` | hard | "Takeover of Burnley completed" | |
| `manager_sacked` | hard | "Tottenham sack head coach" | |
| `manager_appointed` | hard | "Thomas Frank appointed Tottenham head coach" | |
| `rumour` | soft | "Arsenal linked with Viktor Gyökeres" | `playerId`, `toClubId` |

**Hard events** change a save for real: points, money, the ability to sign players. So they must be **confirmed by at least two different outlets** (`MIN_OUTLETS = 2`). **Soft events** (rumours) only nudge a player's mood, so one outlet is enough, and the outlet's tier travels with the event.

---

## 5. Detecting events (`detect`)

### The headline decides
`detect(item, index)` looks at one story. The rule is: **the headline decides; the summary only adds detail**. Event rules are tested against the **title**. The summary is used for:

- finding the club if the headline names none (hard events only),
- checking that a sacking is about a manager (`MANAGER_WORDS`),
- finding the number of windows in a transfer ban.

Headlines are written to be read on their own, so they are short and direct. Summaries often mention other clubs and background ("…the second club after Nottingham Forest…"), which would cause false matches.

### The rules per type (`RULES`)

| Type | What it looks for (case-insensitive) | Matches |
|---|---|---|
| `points_deduction` | "*N*-point(s) deduct…", "deducted / docked / stripped of *N* points", "points deduction of *N*", "hit with (a) *N*-point" | "Everton handed immediate 10-point deduction" |
| `transfer_ban` | "handed / given / hit with / received / imposed / serve (a) (two-)(window) transfer/registration ban/embargo", "banned from signing/registering (new) players" | "Chelsea handed a two-window transfer ban" |
| `fine` | "fined £/€/$ *N* (m / million / k / bn)" | "Man City fined £2m" |
| `takeover` | "completes / approved / ratified … takeover", "takeover (of X) (has been) completed/approved", "completes the purchase/sale/acquisition of" | "Takeover of Burnley completed" |
| `manager_sacked` | "sack / sacked / dismiss / dismissed" (but not "sack race"), "part company/ways with manager", "manager X leaves / has left / departs" | "Tottenham sack head coach after poor run" |
| `manager_appointed` | "appoint / named / confirmed / unveil … (as) (new) manager/head coach/coach/boss" | "Thomas Frank appointed Tottenham head coach" |
| `rumour` | "linked with", "eye(s/ing)", "monitor", "interest in", "target", "in talks", "close to signing", "keen on", "chase", "bid for", "plot", "scout" and similar | "Chelsea eye move for Gyökeres" |

A few details:

- **Points must be believable.** A deduction is kept only if the number is between 1 and 30.
- **Fines must be real money.** Under €10,000 is ignored, and amounts are rounded to the nearest thousand.
- **A transfer ban without a stated length** is 1 window.
- **A sacking must be about a manager:** the word "manager", "head coach", "coach" or "boss" must appear in the title or summary. "Club sacks kit supplier" is not a managerial change.
- **Sacked or appointed, not both.** The code uses `if … elif`, so one story can't produce both.
- The event goes to the **first club in the headline** (`clubs[0]`).

### Why the SPECULATIVE list exists
Most football headlines about sanctions are about what **might** happen: "could face", "facing", "if found guilty", "hearing", "appeal against". The regex rules alone would read "Chelsea facing 10-point deduction" as a deduction. So before any hard rule is tried, the headline is checked against `SPECULATIVE`. If it matches, **no hard event is detected from that story**:

```python
SPECULATIVE = re.compile(
    r"\b(could|may|might|would|facing|faces|face|risk|risks|threat|threatened|potential|possible|"
    r"if found|fear|fears|considering|consider|set to be|likely|under pressure|charged with|charges|"
    r"appeal against|hearing|rumou?rs?|reportedly|linked|odds|favourite|favorite|"
    r"avoid|avoided|escape|survive|survives|insists|claims|lucky|denies|believes|warns|explains|"
    r"the sack|sack race|calls for|wants|should)\b", re.I)
```

The second-to-last line came from **real false positives** during tuning. The headline *"Mourinho insists Arteta 'lucky' to avoid Arsenal sack"* contains "sack" and "Arsenal", so the first version read it as Arsenal sacking their manager. That is why "insists", "lucky", "avoid" and "the sack" are on the list. Quotes and opinions ("insists", "claims", "believes", "warns") are about someone talking, not something happening.

**Rumours ignore SPECULATIVE.** A rumour is speculation by nature ("linked" is even on the list). Rumours are only looked for when no hard event was found in the story.

### Rumours need everything in the headline
A rumour needs, **all in the headline**:

1. a transfer-talk word,
2. a player in the game,
3. a club in the headline that is not the player's own club.

The event's `clubId` is the player's club and `toClubId` is the linked club. In an early version, the linked club could come from the summary, and a story about one player picked up a club mentioned in passing in the summary. Now only headline clubs count.

**Worked example** (a test, `test_rumour_is_soft_and_keeps_reliability`): Football365 (tier 3) runs "Chelsea eye move for Gyökeres". "eye" is a rumour word, "Gyökeres" matches Viktor Gyökeres by surname (section 7), and the headline club Chelsea isn't his club (Arsenal). The result is a `rumour`, `soft`, `clubId` Arsenal, `toClubId` Chelsea, `reliability` 3, published straight away.

---

## 6. Matching clubs (`WorldIndex.clubs_in`)

An event is only useful if it is about a club in the game, so `WorldIndex` is built from `world.json` (96 clubs, 2,549 players in the current snapshot).

### Names and aliases
Each club is matched by its `name`, its `shortName`, and any aliases in `CLUB_ALIASES`. The aliases are **keyed by the name used in world.json**, because the world uses FotMob's names and headlines often don't:

| world.json name | Also matched as |
|---|---|
| Manchester United | Man Utd, Man United |
| Tottenham Hotspur | Spurs, Tottenham |
| Bayern München | Bayern Munich, Bayern |
| Inter | Inter Milan, Internazionale |
| Milan | AC Milan |
| Paris Saint-Germain | PSG, Paris St-Germain |
| Atlético Madrid | Atletico Madrid, Atletico, Atlético |

(24 clubs have aliases in total.) Names shorter than 3 letters are skipped, except "OM" for Marseille. The real world produces 136 club patterns.

**Accents and case.** Most names are matched on a "folded" copy of the text: lower case, accents removed (`fold()`), so "atletico" finds Atlético. Matches also need a word boundary on both sides (no letter, digit or hyphen next to them), so "Lens" doesn't match inside "Lensing".

### Case-sensitive names
Some club names are ordinary words or parts of other names: "Nice", "Inter", "Milan", "Forest", "Villa", "Roma", "Lens", "Como", "Genoa", "Parma", "Brest", "Bayern" and others (`CASE_SENSITIVE`, 19 names). These only match **with their capital letter** in the original text:

```
"Nice beat Lens"               → Nice, Lens
"nice goal from Lens striker"  → Lens only
```

### Longest match wins
"Inter Milan" contains "Milan", which is a different club. `clubs_in` collects every match with its start and end position, sorts them by start (longest first when two start together), and skips any match that starts inside one already taken:

```
"Inter Milan beat Napoli"
   "Inter Milan" 0–11 (Inter)  ← taken
   "Inter"       0–5  (Inter)  ← starts inside, skipped
   "Milan"       6–11 (Milan)  ← starts inside, skipped
   "Napoli"     17–23 (Napoli) ← taken
→ [Inter, Napoli]
```

`"AC Milan and Inter draw"` gives `[Milan, Inter]`: "AC Milan" covers its own "Milan". Both cases are in `test_milan_inside_inter_milan_is_inter`. Clubs are returned **in order of first appearance**, which is why `clubs[0]` is the headline's first club.

---

## 7. Matching players (`players_in`)

- **Full names first.** Every player whose name has a space and is at least 8 characters long gets a pattern (2,487 players), matched on folded text.
- **Surnames for stars.** Headlines often use only a surname ("Arsenal eye Gyökeres"). A surname alone is allowed only if **the player is worth €30M or more, nobody else in the game has that surname, it is 5+ letters, and it appears with its capital letter**. That gives 238 surname patterns. "Smith" or "Silva" would match the wrong person; "Gyökeres" can't.
- Surnames are only tried if no full name matched.

`test_cheap_player_surname_alone_does_not_match` checks that "Arsenal eye Smith" (a €1M Jack Smith) finds nothing.

---

## 8. Numbers and money

**Number words.** Headlines write "two-window ban" as often as "2-window ban". `NUMBER_WORDS` maps one to twelve, fifteen and twenty to digits, and the `NUM` pattern accepts either a 1–3 digit number or one of those words. `to_number()` turns the match into an integer.

**Pounds to euros.** The game's money is in euros, but English outlets report fines in pounds. A `£` amount is multiplied by `GBP_TO_EUR = 1.17`:

```
"Man City fined £2m"  →  2 × 1,000,000 × 1.17  =  €2,340,000
```

`m`/`million`, `k` and `bn` set the scale. This is `test_fine_converted_to_euros`.

---

## 9. From stories to published events (`build`)

### Merging reports of the same event (`merge`)
Two outlets reporting the same deduction produce two candidates. They are the **same event** when:

- their **key** matches (type, club, player, linked club and points: `Candidate.key()`), and
- their dates are within `MATCH_WINDOW_DAYS = 4` of each other.

The merged candidate keeps every source (skipping a URL it already has), and the date of the earliest report.

### The two-outlet rule
`outlets()` counts **different outlet names**, not sources:

```python
def outlets(c: Candidate) -> int:
    return len({s["name"] for s in c.sources})
```

So two BBC stories ("Everton deducted 10 points…" and "Everton docked 10 points: what it means") count as **one** outlet. One newsroom repeating itself is not confirmation. That is `test_same_outlet_twice_is_not_two_outlets`.

### Pending candidates
A hard event seen by only one outlet isn't thrown away. It is saved in `events.json` under `"pending"` and waits up to `PENDING_DAYS = 7` days. On the next run, pending candidates are merged with the new stories, so **a second outlet on a later run can confirm it**.

**Worked example** (`test_second_outlet_on_a_later_run_publishes_once`):

| Run | Stories | Result |
|---|---|---|
| 12 Dec | BBC: "Everton deducted 10 points for breaching financial rules" | 0 events, 1 pending |
| 13 Dec | ESPN: "Everton handed 10-point deduction" | Merged with the pending BBC report → 2 outlets → **1 event** |
| 14 Dec | The same ESPN story again | Still 1 event, **same id** |

### Stable ids
A save remembers events by id, so the same event must always get the same id, on every run:

```python
def event_id(c: Candidate) -> str:
    week = datetime.fromisoformat(c.date).isocalendar()
    raw = f"{c.key()}|{week[0]}-{week[1]}"
    return hashlib.sha1(raw.encode()).hexdigest()[:12]
```

The Everton event: key `points_deduction|c8668|||10`, first reported Friday 17 November 2023, ISO week 46, so the raw string is `points_deduction|c8668|||10|2023-46` and the id is **`3cba54c12253`**. The week is included so that a second, separate deduction for the same club months later gets a new id.

If an already-published id turns up again, any new source URLs are added to it, but it is not published twice.

### Keeping the file small and quiet
- **`KEEP_DAYS = 180`.** Published events older than 180 days are dropped. A save that hasn't been opened for half a year misses them, which is acceptable for news.
- **No rewrite when nothing changed.** `main()` compares the new `events`, `pending` and `worldVersion` with the old file. If they are equal it prints "No change; events.json left as it is." and doesn't write. Otherwise the new `generatedAt` time alone would make every run a change, and the scheduled job would make a commit every six hours.

### The published file
The Everton event, as `feed.py` writes it (sources shortened):

```json
{
  "type": "points_deduction", "clubId": "c8668", "date": "2023-11-17",
  "sources": [
    { "name": "BBC Sport",  "url": "https://www.bbc.co.uk/sport/football/test-fixture-everton-deduction", "tier": 1, ... },
    { "name": "Sky Sports", "url": "https://www.skysports.com/football/news/test-fixture-everton-deduction", "tier": 1, ... }
  ],
  "points": 10,
  "headline": "Everton: Premier League club deducted 10 points for breaching financial rules",
  "summary": "Everton are deducted 10 points with immediate effect after breaching ...",
  "id": "3cba54c12253", "kind": "hard", "reliability": 1
}
```

The top of the file also holds `version` (the run date), `generatedAt`, `worldVersion` (which `world.json` the club ids belong to), `rules` (`minOutlets`, `matchWindowDays`) and `pending`.

---

## 10. Pipeline tuning constants (`feed.py`)

| Constant | Value | What it controls |
|---|---|---|
| `MIN_OUTLETS` | 2 | Different outlets a hard event needs |
| `MATCH_WINDOW_DAYS` | 4 | Reports this close together can be the same event |
| `PENDING_DAYS` | 7 | How long a one-outlet hard candidate waits for a second |
| `KEEP_DAYS` | 180 | Published events older than this are dropped |
| `GBP_TO_EUR` | 1.17 | Pounds to euros for fines |
| Points range | 1–30 | A deduction outside this is ignored |
| Minimum fine | €10,000 | Smaller fines are ignored |
| Surname rule | €30M+, unique, 5+ letters | When a surname alone identifies a player |
| Full-name rule | contains a space, 8+ characters | Which names get a full-name pattern |
| Summary kept | 300 characters (240 in the event) | How much of the RSS description is stored |

---

## 11. The scheduled job (`.github/workflows/real-world-feed.yml`)

GitHub Actions runs the feed on a schedule. Actions is **free on a public repository**, so this costs nothing, as the project requires.

```yaml
on:
  schedule:
    - cron: "17 */6 * * *"     # 00:17, 06:17, 12:17 and 18:17 UTC
  workflow_dispatch:           # and a "Run workflow" button
```

The steps:

1. Check out the repository, set up Python 3.12, install `pipeline/requirements.txt`.
2. **Run the feed tests** (`pytest pipeline/tests/test_feed.py`). If detection is broken, the job stops before publishing anything.
3. Run `python pipeline/feed.py`.
4. **Commit only if `events.json` changed** (`git diff --quiet`). The commit is made as a bot identity, `pitchsidegm-feed` (`pitchsidegm-feed@users.noreply.github.com`), with the message "Update real-world events", and pushed. `permissions: contents: write` lets the job push.

The minute is 17, not 0, because GitHub's schedulers are busiest on the hour.

**It has not run yet.** Nothing has been pushed to GitHub, so the schedule isn't active. The first real run will happen after the first push.

---

## 12. Applying events in a save (`src/engine/realworld.ts`)

### The types
`RealEvent` mirrors the JSON above: `id`, `type`, `kind`, `clubId`, `date`, the optional `playerId`, `toClubId`, `points`, `amount`, `windows`, then `headline`, `summary`, `sources` and `reliability`. `EventFeed` is the file: `version`, `generatedAt`, `worldVersion` and `events`. The game ignores `pending`.

### Which events are due (`dueEvents`)
An event is applied to a save only if **all** of these hold:

| Rule | Code | Why |
|---|---|---|
| Not applied before | `!applied.has(e.id)` | Each event applies once |
| Dated **after** the save's world snapshot | `e.date > world.meta.worldVersion` | The snapshot already contains earlier events: FotMob's table already shows a real deduction made before the snapshot. Applying it again would deduct the points twice |
| Dated on or before the save's current date | `e.date <= world.meta.date` | An event waits until the save's calendar reaches it |
| The club exists in the save | `!!world.clubs[e.clubId]` | Ids from a different world can't apply |
| Hard events re-checked for 2+ outlets | `outletCount(e) >= minOutlets` | The game doesn't blindly trust the file; a hand-edited or broken feed can't sneak in a one-source sanction |

Due events are sorted by date, then id, so they always apply in the same order.

### Exactly once (`applyRealEvents`)
```ts
export function applyRealEvents(world: GameWorld, feed: EventFeed | null | undefined): RealEvent[] {
  if (!feed) return [];
  const due = dueEvents(world, feed);
  for (const e of due) {
    applyOne(world, e);
    world.appliedEvents.push(e.id);
  }
  return due;
}
```

Each applied id is recorded in `world.appliedEvents`, which is part of the save, so it survives reloads, exports and imports. A rumour skipped because it no longer makes sense is still recorded, so it isn't checked again every day.

### What each event does

| Type | Effect in the save | Story | Importance |
|---|---|---|---|
| `points_deduction` | `club.pointsAdjustment -= points`; the league table subtracts it (reset each summer, so it is for this season) | "Everton deducted 10 points" | 3 |
| `transfer_ban` | `transferBanUntil` = today + windows × 183 days (kept if already later). AI clubs skip buying (`transfers/ai.ts`) and the user's bids are rejected (`transfers/market.ts`) | "{club} handed a 2-window transfer ban" | 3 yours, else 2 |
| `fine` | The amount leaves `finances.balance` and is added to this season's operating expenses | "{club} fined €2.3M" | 3 yours, else 1 |
| `takeover` | Owner wealth +1 (max 5), and an immediate injection of `FINANCE_TUNING.ownerInvestment` for the new level into balance and transfer budget | "Takeover completed at {club}" | 3 yours, else 2 |
| `manager_sacked` | `club.managerName = null`. If it is your club, the story says "you stay in charge" | "{club} part company with {name}" | 3 yours, else 2 |
| `manager_appointed` | News only: headlines don't reliably carry the new manager's name in a form the feed can extract | "{club} appoint a new manager" | 2 yours, else 1 |
| `rumour` | Morale dip, maybe unsettled (below) | "Rumour: {club} linked with {player}" | 2 if your player, else 1 |

**Takeover worked example** (a test): a club with owner wealth 2 goes to 3. `ownerInvestment` is `[0, 0, 5M, 20M, 60M]`, so level 3 means **€5M** straight into the transfer budget. From level 1 to 2 the injection is 0 and the story just says the owners are "a little richer". The higher level also raises the owner money in every future summer's budget (Phase 8).

**The story.** Every event posts through `postNews` (Phase 10) in the `real-world` category, dated the save's current day. The body is the RSS summary, then "Reported by BBC Sport, Sky Sports.", then what it means in this save. `sourceUrl` and `sourceName` come from the **best-tier** source.

### Rumours: unrest only
A rumour never moves a player. That would contradict "real transfers don't affect your save". It does two things:

1. **Morale dip by tier:** `rumourMorale = [6, 4, 2]` for tiers 1, 2, 3. A BBC link hurts more than a gossip-site one.
2. **Unsettled,** only if all of these hold:
   - the player's `transferStatus` is `none`,
   - ambition ≥ 13 (`unsettleAmbition`),
   - the linked club's reputation is at least 3 higher than his current club's (`unsettleRepGap`),
   - the best outlet's tier is 2 or better (`unsettleTier`).

It is **skipped** if the player has retired, or **already plays for the linked club in the save** (the user may have sold him there).

**Worked example** (`realworld.test.ts`): two players at a reputation-60 club, both ambition 16 and morale 70, are linked with a reputation-85 club.

| | Outlet | Tier | Morale | Unsettled? |
|---|---|---|---|---|
| Player P | Sky Sports | 1 | 70 − 6 = 64, then capped at `unsettledMorale` = **38** because he is unsettled | Yes: ambition 16 ≥ 13, 85 ≥ 60 + 3, tier 1 ≤ 2 |
| Player Q | Football365 | 3 | 70 − 2 = **68** | No: tier 3 is gossip |

This is the owner's design: confirmed club events apply fully; rumours only cause unrest.

### Engine tuning constants (`REALWORLD_TUNING`)

| Constant | Value | What it controls |
|---|---|---|
| `minOutlets` | 2 | Outlets a hard event needs (checked again in the game) |
| `daysPerWindow` | 183 | Days a ban lasts per transfer window (2 windows = 366 days) |
| `rumourMorale` | [6, 4, 2] | Morale lost from a rumour by outlet tier 1, 2, 3 |
| `unsettleAmbition` | 13 | Minimum ambition to be unsettled by a rumour |
| `unsettleRepGap` | 3 | How much bigger the linked club must be |
| `unsettleTier` | 2 | Worst outlet tier that can unsettle |

---

## 13. Where it runs: the worker (`src/game/worker.ts`)

### Fetching the feed
```ts
async function refreshFeed(): Promise<void> {
  if (Date.now() - feedFetchedAt < 30 * 60_000) return;
  feedFetchedAt = Date.now();
  try {
    const res = await fetch("/data/events.json", { cache: "no-cache" });
    if (res.ok) feed = (await res.json()) as EventFeed;
  } catch {
    // Offline or no feed yet: the game works without it.
  }
}
```

- It runs before every command (except `close`), but fetches **at most every 30 minutes**.
- `cache: "no-cache"` makes the browser check with the server that its copy is current, so a new feed is seen, without downloading it again if it hasn't changed.
- **Offline, or no file:** the error is swallowed and `feed` stays as it was (or `null`). `applyRealEvents(world, null)` returns at once, so the game works exactly as before.

### Applying during play
Multi-day play ("to next match", "a week", "to the end of the season") uses `playUntil`, which checks a stop condition **before each day**. `withEvents` wraps that condition:

```ts
const withEvents = (stop: (x: GameWorld) => boolean) => (x: GameWorld) => {
  applyRealEvents(x, feed);
  return stop(x);
};
```

So when a simulated month passes over 15 December, an event dated 15 December is applied **at the start of that day**, before its matches, not a month late. A deduction lands in the right place in the table.

**After every command** there is a final `applyRealEvents(world, feed)` before the save is written. This catches everything else: a new save, a loaded save, a single day, a watched match.

---

## 14. In the News page

Real-world stories need no new screen code. The **"Real world"** tab in `src/ui/screens/News.tsx` lists every `real-world` story, its kicker uses the warning colour instead of orange, and the article view shows **"Source: BBC Sport"** as a link to the original report (opening in a new tab). Phase 10 built both for this phase.

---

## 15. Verification

### Tests
- `python -m pytest pipeline/tests -q`: **65 passed** (the Phase 1 tests plus 15 feed tests, 4 of them added after the review below).
- `npx vitest run src/engine/realworld.test.ts`: **7 passed** (5, plus 2 added after the review).

The 11 feed tests:

| Test | Checks |
|---|---|
| `test_points_deduction_needs_two_outlets` | One outlet → pending; BBC + Sky → one hard event with 10 points |
| `test_second_outlet_on_a_later_run_publishes_once` | The pending → confirmed → same-id sequence in section 9 |
| `test_same_outlet_twice_is_not_two_outlets` | Two BBC stories don't publish |
| `test_speculation_is_not_a_hard_event` | "could face", "facing … reports claim", and the Mourinho/Arteta headline give nothing, not even pending |
| `test_sacking_and_appointment` | "Tottenham sack head coach…" + "Tottenham Hotspur dismiss manager…" → one `manager_sacked` for Tottenham (alias and full name merge) |
| `test_fine_converted_to_euros` | £2m → €2,340,000 |
| `test_rumour_is_soft_and_keeps_reliability` | The Gyökeres rumour in section 5 |
| `test_cheap_player_surname_alone_does_not_match` | "Arsenal eye Smith" → nothing |
| `test_milan_inside_inter_milan_is_inter` | Longest match wins |
| `test_reads_rss_files` | A saved file is parsed, HTML stripped, date converted |
| `test_cli_writes_events_file` | The command line end to end writes a valid `events.json` |

The 5 engine tests: a deduction applies only on its date, exactly once, and moves the table by 10; one-outlet, pre-snapshot and unknown-club events are not due; ban (366 days), fine and takeover (+€5M) effects; the rumour table in section 12; a rumour skipped when the player already plays for the linked club (morale unchanged, id still recorded).

### A live run
A live run on 10 December 2026 read **233 stories from 7 feeds** and found **0 events**. That is normal: no club was sanctioned or sacked its manager that day, and none of the rumours passed all the headline checks. The current `events.json` is that run's output: no events, nothing pending.

What the live feeds taught during tuning:
- The Guardian refuses Python clients (HTTP 403), so it was dropped.
- Get French Football News sometimes returns HTTP 520; the run carries on without it.
- "Mourinho insists Arteta 'lucky' to avoid Arsenal sack" was first read as a sacking → the words in SPECULATIVE's last lines.
- A rumour first picked its linked club from the summary → rumours now need the clubs in the headline.
- Marca's accents were garbled → the raw bytes are parsed, so the XML's own encoding declaration is used.

### The "Done when" check: a real points deduction
The overview says: "a known real event is detected, published, and applied to a test save exactly once". The event is **Everton being deducted 10 points in November 2023**. Its real BBC Sport and Sky Sports headlines are in the fixture files, with clearly fake test links. The Sky file also holds a speculative story ("Chelsea could face points deduction, reports suggest") and the BBC file a match report, as distractions.

```
python pipeline/feed.py --from-dir pipeline/tests/fixtures/feeds --out <dir>/events.json --today 2023-11-20
npx tsx scripts/realworld-e2e.ts <dir>/events.json
```

The output:

```
4 stories read · 1 events (+1) · 0 waiting for a second outlet
  2023-11-17 points_deduction   Everton   outlets=2 :: Everton: Premier League club deducted 10 points ...

feed: 1 event(s)
  2023-11-17 points_deduction c8668 points=10 outlets=2
Everton: 18 → 8 points · applied on first pass: 1, second pass: 0
news: Everton deducted 10 points — BBC Sport https://www.bbc.co.uk/sport/football/test-fixture-everton-deduction
```

- **Detected:** 1 event from 4 stories. The Chelsea "could face" story was ignored.
- **Published:** a hard event with 2 outlets.
- **Applied exactly once:** Everton went from 18 to 8 points; the second pass applied nothing.
- **With a story:** "Everton deducted 10 points", sourced to BBC Sport.

`realworld-e2e.ts` starts a live-mode save from the real `world.json` and moves its date to the event's date. **It pretends the save's snapshot is from 2023-01-01**, because the real snapshot is from 10 December 2026, and `dueEvents` would correctly skip a 2023 event as already included. The script exits with an error if the counts are wrong.

---

## 16. Decisions and trade-offs

- **Two outlets for hard events, one for rumours.** A false deduction would ruin someone's season; a false rumour costs a player a few morale points.
- **Regex rules, not a language model.** The rules are free, instant, testable and explainable: every detection can be traced to one pattern. They miss unusual wording, which is the safe way to be wrong.
- **Speculation blocks hard events.** Most sanction headlines are about what might happen. Blocking any hedge word is blunt, but blunt in the right direction.
- **The headline decides.** Summaries add useful details but bring in unrelated clubs.
- **The game re-checks the outlet rule.** The pipeline and the game each enforce it, so neither has to trust the other blindly.
- **Snapshot date as the cut-off.** `world.json` already includes everything before it, so skipping earlier events avoids double counting with no extra bookkeeping.
- **One published file, applied by each save.** No server and no accounts: a static JSON file that every browser fetches, and each save keeps its own record of what it has applied.

---

## 17. How to run the checks yourself

```
python -m pytest pipeline/tests -q                         # 65 tests, 15 of them for the feed
npx vitest run src/engine/realworld.test.ts                # the 5 engine tests
python pipeline/feed.py                                    # a live run (updates public/data/events.json)
python pipeline/feed.py --from-dir pipeline/tests/fixtures/feeds --out <dir>/events.json --today 2023-11-20
npx tsx scripts/realworld-e2e.ts <dir>/events.json         # the Everton end-to-end check
```

---

## 18. How to explain this phase in an interview

- "A scheduled GitHub Action reads seven RSS feeds every six hours and writes a small JSON file of events. Hard events need **two different outlets**; a one-outlet report waits up to a week for a second."
- "Detection is regex rules on the headline, plus a **speculation word list** that came from real false positives, like a Mourinho quote about Arteta avoiding the sack."
- "Club matching handles aliases and case-sensitive names, and **longest match wins**, so 'Milan' inside 'Inter Milan' doesn't count."
- "Each event has a stable hashed id. A save stores the ids it has applied, so every event applies **exactly once**, and events before the save's snapshot are skipped because the snapshot already includes them."

---

## 19. What's next

Phase 12 adds lower divisions, cups and Europe. More competitions mean more clubs that real events could apply to, so `CLUB_ALIASES` will need second-tier names. Phase 13's weekly roster refresh will create new `world.json` versions; `worldVersion` in the feed already records which world its club ids belong to.

---

## 20. Limitations

- **Narrow wording.** Only the phrasings in `RULES` are recognised. "Everton lose 10 points" or "Chelsea sanctioned" would be missed. That is the safe direction, but some real events will never arrive.
- **Sackings need a manager word.** "Tottenham sack Ange Postecoglou" alone is not detected unless the summary says "manager", "head coach", "coach" or "boss", because the feed has no list of manager names.
- **The first club in the headline gets the event.** "Fans react as Everton deducted 10 points" is fine, but a headline naming another club first would pin the event on it.
- **Speculation blocking is blunt.** A real event in a headline that also says "insists" or "warns" is missed.
- **Mostly English outlets.** La Liga, Serie A, Ligue 1 and the Bundesliga rely on tier-2 English-language outlets, so two-outlet confirmation is harder there. There is no German outlet at all.
- **A fixed exchange rate.** £1 = €1.17 is hard-coded.
- **`manager_appointed` only posts news**, and `manager_sacked` clears the name, so an AI club that sacks its manager has no manager name for the rest of the save.
- **Events follow the save's calendar.** If you play faster than real time, a real December 2026 deduction may arrive when your save is in 2028, and it is applied to whatever season you are in.
- **Events dated on the snapshot day are skipped** (`>` not `>=`), even if the snapshot was taken before the news broke.
- **180 days.** A save not opened for more than six months misses events that have since dropped out of the file.
- **The job isn't live yet.** Nothing has been pushed, so the schedule hasn't run. Players also only get a new `events.json` when the site is redeployed (Phase 14). Scheduled workflows on public repositories are paused by GitHub after 60 days without repository activity.
- **Issues found while writing this report, now fixed** (each has a regression test):
  - *Rumour unrest didn't last.* `morale.ts` settles an unsettled player once morale is above 45, and a rumour only took a few points off. Now an unsettled player's morale drops to at most `unsettledMorale` (38), so the unrest lasts several matches before it fades.
  - *Older saves had no `appliedEvents`.* `applyRealEvents` now creates the list if it is missing (`world.appliedEvents ??= []`).
  - *New sources on a published event weren't saved.* `build` now deep-copies the previous events before adding sources, so `main()` sees the change and writes the file.
  - *The event key ignored `amount` and `windows`.* Both are now in `Candidate.key()`, so a £2m and a £500k fine are separate events.
  - *A later report could create a duplicate.* A new candidate that matches a published event (same key, within `FOLLOW_UP_DAYS` = 30 days) now joins that event instead of getting a new id.
  - *The commit step needed `events.json` in git.* The file is now committed. The workflow also now runs all the pipeline tests, not only `test_feed.py`.
  - *Your own club lost "Manager: You".* `manager_sacked` now leaves `managerName` alone for the user's club.
  - *"Tottenham sack Ange Postecoglou" was missed* because the text had no manager word. A headline where "sack"/"dismiss" is followed by a capitalised name now counts.
- **Still open:** AI clubs never get a new manager's name back, because `manager_appointed` only posts news (the feed doesn't reliably carry the name).

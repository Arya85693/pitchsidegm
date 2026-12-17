# Phase 6: Scouting Report

**Date:** 10 December 2026
**Result:** Done. You can type a sentence like "fast left back under 23 under €20M" or "the next Haaland" and get a ranked list of real players, with a short scout's explanation for each one. All 20 example queries in the test suite turn into the expected filters, and the search tests check that results match those filters and come back in the right order. All tests pass.

**Changed since:** the chief scout recommends targets from your squad's needs and system fit, names each player's best skills for his position ([Phase 17](Phase%2017%20-%20Transfers%2C%20Scouting%20and%20Squad%20Rules%20Report.md)), and Transfers opens on a search with filter tiles ([Phase 19](Phase%2019%20-%20The%20Live%20Match%20and%20the%20Interface%20Report.md)).

A GM game is mostly about finding players. Before this phase the only way to find a left back was to open every club's squad and look. This phase adds a scouting screen with three ways in: typing a plain-English request, using a few quick filters, or starting from a player you already like and asking for similar ones. Every result explains why it was picked, and you can keep the interesting ones on a shortlist.

---

## 1. What was built

| File | What it is |
|---|---|
| `src/engine/scouting/filters.ts` | `ScoutFilters`, a single description of "what kind of player", and `matches()`, which checks one player against it |
| `src/engine/scouting/query.ts` | The plain-English parser: `parseQuery()` turns a sentence into `ScoutFilters`. Also `findPlayer()` and `normalise()` |
| `src/engine/scouting/search.ts` | `scout()`: runs a search, ranks the results and writes the reasons for each one |
| `src/engine/scouting/similarity.ts` | Similar-player maths: `groupStats()`, `profile()`, `similarity()`, `signatureAttributes()` |
| `src/engine/scouting/query.test.ts` | 24 tests: 20 example queries, the "not understood" words, age-versus-price confusion, and two search tests |
| `src/ui/screens/Scout.tsx` | The Scout screen: search box, example chips, "Understood" chips, quick filters, results table and shortlist |
| `src/engine/world.ts` | `GameWorld` gained `shortlist?: string[]` |
| `src/game/worker.ts`, `src/game/protocol.ts` | A `toggleShortlist` command, so the shortlist is saved with the game |
| `src/ui/screens/Player.tsx` | A "Find similar" button (opens `/scout?like=<id>`), a shortlist star and a "Scout's note" panel |


---

## 2. One description of "what kind of player"

All three ways of searching produce the same thing: a `ScoutFilters` object (`filters.ts`). The filter panel fills it in from drop-downs, the parser fills it in from a sentence, and "Find similar" sets one field. After that, a single function (`scout()`) does the work. That keeps the search logic in one place: there is no separate code path for typed searches.

| Field | Meaning |
|---|---|
| `positions` | Any of these as the player's **main** position (`positions[0]`) |
| `groups` | Any of these position groups (GK, DEF, MID, ATT) |
| `minAge`, `maxAge` | Age on the current game date (`ageOn(birthDate, world.meta.date)`) |
| `minValue`, `maxValue` | Market value in euros |
| `maxWage` | Weekly wage in euros |
| `minOverall`, `minPotential` | Rating thresholds |
| `minAttrs` | Attribute thresholds, for example `{ pace: 80 }` |
| `minHeight` | In centimetres |
| `leagueIds`, `nationalities` | League ids and three-letter country codes |
| `contractExpiresBy` | The contract ends on or before this year |
| `minGoals`, `minAssists` | This season, all competitions |
| `excludeClubId` | Usually the user's own club (the screen always sets it) |
| `similarTo` | A player id: rank by similarity to them instead of by overall |

`matches(world, p, f)` is a chain of `if (...) return false` checks, one per field. Every field is optional, so an empty filter matches everyone.

---

## 3. The plain-English parser (`query.ts`)

### The approach: rules that use up words
The parser is **rule-based**, not an AI model. It is free, instant, works offline, and every rule can be read and tested. The idea is simple:

1. Clean the text up with `normalise()`: lowercase, strip accents ("Mbappé" becomes "mbappe"), turn every kind of dash into "-", and squash spaces.
2. Run a list of rules in a fixed order. Each rule is a regular expression that recognises one kind of phrase.
3. When a rule matches, it **removes the words it used** from the text (the `take()` helper replaces them with a space), so no other rule can use the same words.
4. Whatever is left at the end, apart from filler words like "a", "find", "players" or "please", is reported back as "not understood".

```ts
const take = (re: RegExp): RegExpMatchArray | null => {
  const m = text.match(re);
  if (m) text = text.replace(m[0], " ");
  return m;
};
```

Removing matched words is what makes the order of the rules matter, and it solves a lot of ambiguity for free. For example, "creative attacking midfielder" is handled like this:

- The attribute rules run first: "creative" becomes Vision 78+ and is removed.
- The position rules then try the specific rules before the generic ones. "attacking midfielder" matches the AM rule and is removed.
- The generic "midfielder" rule finds nothing left to match.

So the result is AM only, not "AM or any midfielder".

The parser returns three things (`ParsedQuery`): the `filters`, a list of what was `understood` in plain words ("Position: Left back", "Value ≤ €10M"), and the `leftover` words. The screen shows the last two as chips, so you can always see how your sentence was read.

### The order of the rules
`parseQuery()` runs seven groups of rules, in this order:

| Step | What it looks for | Why it is in this position |
|---|---|---|
| 1 | "like X", "similar to X", "the next X", "a younger X", "a cheaper X", "comparable to X", "in the mould of X" | A player's name could contain words that other rules would grab, so names go first |
| 2 | Money: wages, then "under/over" amounts, then "cheap" | Must run before age, so "under 40m" is read as money and not left for the age rules |
| 3 | Age: ranges, "under 23", "u21", "over 30", "wonderkid", "young", "experienced" | Runs on what money left behind |
| 4 | Quality and output: "rated 80+", "world class", goals, assists, contracts, "tall" | |
| 5 | Attributes: "fast", "clinical", "strong in the air" … | Before positions, so "ball-winner" is used up before anything else can match it |
| 6 | Positions (several allowed) | Specific positions before groups |
| 7 | Nationality and league | Last, because they are simple word lookups |

### Step 1: "players like X"
A regular expression captures the name after "like", "the next" and so on, and stops at the next keyword ("under", "with", "from" …) or at the end of the sentence. `findPlayer()` then looks the name up:

| Match type | Score |
|---|---|
| Exact full name | 100 |
| Surname or first name alone ("haaland", "yamal") | 80 |
| The full name contains the text | 60 |
| Every word appears somewhere in the name | 50 |

Ties are broken by adding `value / 1e9` to the score, so a search for a common surname picks the more valuable (usually more famous) player. If no player is found, the phrase is simply left in the text and shows up as not understood.

### Step 2: money
The helper `money(amount, unit, currency)` turns "€10m", "$30 million", "500k" or "£40M" into whole euros:

- "bn"/"billion" multiplies by 10⁹, "m"/"mil"/"million"/"mn" by 10⁶, and "k"/"thousand" by 10³.
- **A bare number with no currency and no unit is not money**, so it returns `null`. This is what stops "under 23" from being read as €23.
- A currency with a small number and no unit ("€10") is read as millions, because in a transfer search nobody means ten euros.
- Dollars and pounds are converted at fixed rates.

| Constant | Value | Effect |
|---|---|---|
| `USD_TO_EUR` | 0.92 | "$30M" becomes €27.6M |
| `GBP_TO_EUR` | 1.17 | "£20m" becomes €23.4M |

The money rules run in this order:

1. **Wages.** "wages under 50k" or "under 50k a week" sets `maxWage`. If no unit is given, it assumes thousands, and if no currency is given, euros.
2. **Maximum value.** Words like "under", "below", "less than", "max", "up to", "cheaper than", "no more than" or "for", followed by an amount. The code walks through every such phrase and takes **the first one that really is money**. So in "striker under 25 under 40m", the first "under 25" is skipped (no unit, no currency) and "under 40m" becomes the budget. A test checks exactly this sentence.
3. **Minimum value.** "over", "above", "more than", "at least".
4. **"Cheap", "bargain", "budget", "low-cost", "affordable".** These cap the value at €10M, or keep a lower budget if one was already given.

### Step 3: age

| Phrase | Filter | Note |
|---|---|---|
| "aged 20-25", "between 20 and 25" | `minAge` 20, `maxAge` 25 | |
| "under 23", "u21", "u-21s" | `maxAge` = number − 1 | "Under 23" means 22 or younger. Not if followed by "goals"/"assists". Only numbers up to 45 count |
| "younger than 25", "aged under 25" | `maxAge` = number − 1 | |
| "25 or younger", "25 and under" | `maxAge` = number | |
| "over 30", "older than 30" | `minAge` = number + 1 | Not if followed by "goals", "assists", "rated", "overall" or "%" |
| "wonderkid" | `maxAge` 21, `minPotential` 85 | |
| "prospect", "talent", "high potential", "youngster", "future star" | `minPotential` 82 | |
| "young" | `maxAge` 21 | |
| "experienced", "veteran", "older" | `minAge` 29 | |

### Step 4: quality, output, contract and height

| Phrase | Filter |
|---|---|
| "rated 80+", "80 overall", "ovr 80" | `minOverall` 80 |
| "world class", "elite", "superstar", "best" | `minOverall` 85 |
| "starter", "first-team", "quality", "proven" | `minOverall` 75 |
| "10+ goals", "with 10 goals", "at least 10 goals" | `minGoals` 10 |
| "5+ assists" | `minAssists` 5 |
| "free agent", "expiring contract", "out of contract", "on a free", "bosman" | `contractExpiresBy` = the end year of the current season |
| "tall" | `minHeight` 188 |

### Step 5: attributes
Thirteen rules map football words to attribute thresholds (`ATTRIBUTE_RULES`). Each one adds to `minAttrs`, so "strong ball-winner" gives both strength and tackling.

| Words (examples) | Attribute | Threshold |
|---|---|---|
| fast, quick, pacey, rapid, explosive | pace | 80 |
| good passer, press resistant | passing | 78 |
| creative, vision, chance creator | vision | 78 |
| dribbler, skilful, tricky, flair | dribbling | 80 |
| clinical, finisher, lethal | finishing | 80 |
| good in the air, aerially dominant, strong in the air | aerial | 78 |
| strong, physical, powerful, robust | strength | 80 |
| ball-winner, tackler, aggressive | tackling | 78 |
| reads the game, good positioning, interceptions | positioning | 78 |
| tireless, engine, work horse, hard-working | stamina | 80 |
| crosser, good crossing, delivery | crossing | 78 |
| long shots, long-range, thunderbolt | longShots | 78 |
| shot-stopping, good reflexes | goalkeeping | 80 |

The aerial rule comes before the strength rule on purpose: "strong in the air" is used up as aerial ability, so "strong" can't also be read as strength.

The thresholds sit high (78–80) on purpose: a word like "fast" should pick out players who genuinely stand out for that attribute, not most of the league.

### Step 6: positions
Eighteen rules (`POSITION_RULES`) run from most to least specific. Several can match, so "left back or wing-back" gives both.

| Words (examples) | Positions |
|---|---|
| goalkeeper, keeper, gk, shot-stopper | GK |
| left wing-back, lwb | LWB, LB |
| right wing-back, rwb | RWB, RB |
| wing-back | LWB, RWB, LB, RB |
| left back, lb | LB, LWB |
| right back, rb | RB, RWB |
| full-back | LB, RB, LWB, RWB |
| centre-back, cb, central defender, centre half | CB |
| defender, defence | group DEF |
| defensive midfielder, holding midfielder, cdm, dm, number 6 | DM |
| attacking midfielder, cam, am, number 10, playmaker | AM |
| central midfielder, cm, box-to-box, number 8 | CM |
| left winger, lw | LW, LM |
| right winger, rw | RW, RM |
| winger, wide player, wide forward | LW, RW, LM, RM |
| midfielder, midfield, mids | group MID |
| striker, centre-forward, cf, st, number 9, goalscorer, target man | ST |
| forward, attacker | group ATT |

A "left back" search also includes left wing-backs (and the other way round), because a scout asking for one would want to see the other.

### Step 7: nationality and league
There are 42 nationality words ("english", "brazilian", "argentine" or "argentinian", "korean" …), each mapped to a country code. The five leagues have aliases: "premier league", "epl", "prem" or "england" all mean the league whose country is ENG, and likewise "la liga"/"spain", "bundesliga"/"germany", "serie a"/"italy", "ligue 1"/"france".

---

## 4. Worked examples from the real parser

These were run through the real `parseQuery()` and `scout()` on the real-data snapshot (`public/data/world.json`, 2,549 players), as Arsenal, with Arsenal's own players excluded as the screen does. "Season start" means a new save on 12 August 2026. "Live" means a live-start save on 10 December 2026, which has real goals already on the board.

| Query | Filters produced | Top results (with the scout's reasons) |
|---|---|---|
| `fast left back under 23 under €20M` (live) | positions LB, LWB · maxAge 22 · maxValue €20M · pace ≥ 80 | 6 players. Hennes Behrens (Augsburg, 21, 80 ovr): "Pace 91 · Best at vision (75) · Room to grow: potential 87 · Valued at €11.7M, within budget". Then Arsène Kouassi (Lorient, pace 94) |
| `fast left back under 23 under €10M` | same, maxValue €10M | **No results.** Every fast young left back in the five leagues is worth more than €10M. The screen says "No players match. Loosen a filter or raise the budget." |
| `players like Lamine Yamal under $30M` | similarTo Yamal · maxValue €27.6M | Samuel Mbangula (Bologna, 65% match), Martial Godo (Strasbourg, 64%), Samuel Amo-Ameyaw (Strasbourg, 63%) |
| `the next Haaland` | similarTo Haaland | Benjamin Šeško (Man United, 68%): "both stand out for aerial ability, finishing, long shots, strength". Then Wilson Isidor (62%) and Orri Óskarsson (61%) |
| `tall centre-back in the premier league` | positions CB · minHeight 188 · league eng1 | Virgil van Dijk (87), Jan Paul van Hecke (85), Maxence Lacroix (84), Luka Vušković (84, "Room to grow: potential 95") |
| `wonderkid` | maxAge 21 · minPotential 85 | Lamine Yamal, Yan Diomande, Kenan Yıldız, Pau Cubarsí, all potential 96 |
| `experienced defensive midfielder for under 5m` | positions DM · minAge 29 · maxValue €5M | 38 players. Pascal Groß (Brighton, 35, 81 ovr, €1.8M), Benjamin André (Lille), Adrien Thomasson (Rennes) |
| `brazilian dribbler under £20m` | nationality BRA · dribbling ≥ 80 · maxValue €23.4M | 7 players. Yan Couto (Como), Vanderson (Monaco), Joelinton (Newcastle), Gabriel Jesus |
| `cheap striker with 5+ goals` (live) | positions ST · maxValue €10M · minGoals 5 | 24 players. Oli McBurnie (Hull, "6 goals, 3 assists this season"), Niclas Füllkrug (Werder Bremen, 11 goals, €2.6M) |
| `rated 80+ full-back aged 20-25 for under £15m` (live) | full-back positions · age 20–25 · minOverall 80 · maxValue €17.55M | Vanderson, Hennes Behrens, Arsène Kouassi |
| `left footed banana striker` | positions ST | Understood "Position: Striker"; ignored: **left, footed, banana**. The game has no footedness data, so "left footed" is honestly reported as not understood rather than guessed |

Two things these examples show:

- **The order of the money and age rules works.** In "striker under 25 under 40m" the parser gives `maxAge 24` and `maxValue €40M`, never the other way round.
- **Searches that use this season's stats need a season in progress.** On 12 August, "cheap striker with 5+ goals" returns nothing, because nobody has played yet. In the live save it returns 24 players.

---

## 5. Running the search (`search.ts`)

`scout(world, filters, limit = 50)` does five things:

1. **Who is eligible.** Every player who is **not retired** (`!p.retired`). Retired players are kept in the save so their pages still work (Phase 7), but they never appear in scouting. Players without a club are skipped too, **unless** the search is about contracts ("free agent", "out of contract"). Then unattached players are exactly what you want.
2. **"Like X" defaults.** If the search is "like X" and gives no position, it is limited to X's position group. "Players like Haaland" means strikers and forwards, not centre-backs who happen to share his shape. X themself is always left out.
3. **Filtering.** `matches()` applies every filter.
4. **Ranking** (see the table below).
5. **Reasons** are written for the top `limit` rows only, which saves work. The screen asks for 60.

### How results are ranked

| Situation | Sort order | Why |
|---|---|---|
| A "like X" search | Similarity, highest first, then overall | You asked for resemblance, not quality |
| A youth search: `maxAge` 23 or under, or any `minPotential` | Potential, highest first, then overall | For a young player, the ceiling matters more than today's rating |
| Everything else | Overall, highest first, then **cheaper first** | Best player first. When two are equally good, the bargain is the better tip |

That is why "young french midfielder" lists Junior Kroupi (81 overall, potential 92) above Warren Zaïre-Emery (84 overall, potential 91).

---

## 6. Similar players (`similarity.ts`)

"Players like Saka" needs a definition of "like". The game compares **playing styles**, not quality.

**Step 1: compare each attribute with the player's position group.** `groupStats()` works out the mean and standard deviation of every attribute in each position group (GK, DEF, MID, ATT). Each attribute then becomes a z-score: `(value − group mean) / group standard deviation`. Without this, an attribute with a wide spread between players would count for more than one with a narrow spread. With it, "fast for a centre-back" counts as much as "fast for a winger".

**Step 2: centre each player on themself.** `profile()` subtracts the player's own average z-score from every attribute. This removes overall level and keeps only the shape. A 74-rated winger who is quick and tricky but weak in the air has the same shape as a 90-rated winger with those strengths, so they can match well. That is the point: scouts want "a cheaper version of him".

**Step 3: distance to similarity.** The distance is the ordinary straight-line (Euclidean) distance between the two profile vectors. Outfield players use 12 attributes; goalkeepers add goalkeeping. Players in different groups score 0. The distance is turned into a 0–100 score:

```
similarity = round(100 × e^(−distance / 3))
```

| Distance | Similarity |
|---|---|
| 0 (identical shape) | 100% |
| 1 | 72% |
| 2 | 51% |
| 3 | 37% |
| 6 | 14% |

With the divisor of 3, the closest real matches in section 4 land in the 60s, and players with clearly different shapes fall well below 40. A test gives one striker an exact copy of another's attributes and checks that the copy comes top at exactly 100%.

**Signature attributes.** `signatureAttributes(p, stats, count)` returns the attributes with the highest z-scores: what a player stands out for compared with others in his group. The "like X" reasons use them: "both stand out for aerial ability, finishing, long shots, strength" lists the signature attributes Šeško and Haaland share.

---

## 7. Scout reports: the "Why" column

Every result gets up to **four** short reasons, written by `explain()` in `search.ts`, in this order:

| Reason | When it appears | Example |
|---|---|---|
| Match to the target | "Like X" searches | "68% match to Erling Haaland: both stand out for aerial ability, finishing …" |
| The asked-for attribute | Each attribute in `minAttrs` | "Pace 91" |
| What they are best at | Not a "like X" search; top two signature attributes not already listed | "Best at positioning (97) and aerial ability (94)" |
| Room to grow | Potential at least 6 above overall | "Room to grow: potential 95" |
| Within budget | Any `maxValue` filter | "Valued at €11.7M, within budget" |
| Output | 5+ goals and assists combined this season | "11 goals, 1 assists this season" |
| Contract | The contract ends by the year asked | "Contract ends June 2027" |

The reasons only repeat facts the filters already checked, plus the player's standout attributes. They never invent a judgement the data can't back up.

---

## 8. The Scout screen (`Scout.tsx`)

- **Search box.** Pressing Search puts the text in the URL (`/scout?q=...`). The back button returns to the previous search, and a search can be bookmarked.
- **Example chips** under the box (`EXAMPLES`) run a sample query in one click. They show new users what the box understands.
- **"Understood" chips.** Each item from `parsed.understood` appears as an orange chip, followed by "· ignored: …" for leftover words. If nothing was understood, the screen suggests "Try a position, an age or a budget."
- **Quick filters.** A position-group drop-down, a max age and a max value in €M. They are **added on top of** the parsed filters, so you can type "fast winger" and then tighten the age by hand. They overwrite the same fields if both set them.
- **Results table.** Position, player, club, age, overall, potential, value, a "Match" column with the similarity percentage on "like" searches, and the "Why" column.
- **Shortlist.** The ☆ on each row (and on the player page) sends a `toggleShortlist` command to the game worker. The worker adds or removes the id in `world.shortlist`, so the list is saved with the game. A "Shortlist (n)" tab shows it.
- **Find similar.** The player page has a "Find similar" button that opens `/scout?like=<player id>`. That sets `similarTo` directly, without going through the parser.
- **Scout's note** on the player page (`scoutNote()` in `Player.tsx`): the player's two best attributes, a weakness if any attribute is under 55, and either "Plenty of room to grow" (potential 8+ above overall) or "At or near their peak" (1 or less).

The parse and the search run in the page (with `useMemo`) because they only read the world. Only the shortlist goes through the worker, because it is the only part that changes the save.

---

## 9. Tests (`query.test.ts`)

`npx vitest run src/engine/scouting` runs 24 tests, all passing:

- **20 example queries**, each checked against the exact filters it must produce with `toMatchObject`. They cover every rule family: positions, age, ranges, money in three currencies, wages, "cheap", "wonderkid", "experienced", "free agent", leagues, nationalities, attributes, "rated 80+", goals, and "like X" / "the next X".
- **"Reports words it didn't understand":** "left footed banana striker" must list "banana" as leftover.
- **"Doesn't mistake an age for a price or a price for an age":** "striker under 25 under 40m" must give `maxAge` 24 and `maxValue` 40,000,000.
- **Search returns only matching players, best first, with reasons:** on a synthetic world, every row is a defender, aged 30 or under, not from the excluded club, has at least one reason, and the list is sorted by overall.
- **Similar-player ranking:** a copied profile comes first at 100%, and the list is in descending order of similarity.

The parser tests use a tiny fake context (five leagues, four named players), so they test the parser alone.

---

## 10. Decisions and trade-offs

- **Rules, not a language model.** A rule-based parser is free, instant, private and works offline. It is also predictable: the same sentence always gives the same filters, and the "Understood" chips show exactly what happened. The cost is that it only understands the phrasings someone wrote a rule for.
- **An LLM could sit in front of this later, as a translator.** A later phase might put a language model in front of the parser, to turn loosely worded requests ("someone like a young Cafu who won't cost the earth") into the same `ScoutFilters` structure. The model would only translate. The engine would still do all the filtering, ranking and explaining from the game's own data. That keeps the results grounded in real numbers, keeps them reproducible, and means the game never depends on the model being right about football.
- **Remove words as they are used.** This one idea removes most of the ambiguity without any grammar: a phrase can only mean one thing, and specific rules get the first chance.
- **A bare number is never money.** This single rule in `money()` separates ages from prices without any need for context.
- **Similarity compares style, not level.** This makes "a cheaper version of X" possible, which is the most common reason to ask for similar players.

---

## 11. How to run the checks yourself

```
npx vitest run src/engine/scouting      # the 24 scouting tests
npx vitest run                          # the full suite (94 tests today)
npm run dev                             # then open Scout in a save and try the example chips
```

The examples in section 4 came from a short `npx tsx` script that loads `public/data/world.json`, builds a game with `newGame()`, and prints `parseQuery(text, ctx).filters` and the top `scout()` rows.

---

## 12. How to explain this phase in an interview

- "Scouting has **one filter structure** that three front ends fill in: the filter panel, a plain-English search box and a similar-player button. One function does the searching, ranking and explaining."
- "The plain-English search is a **rule-based parser**. Each rule recognises one kind of phrase and **removes the words it used**, and the rules run from most to least specific. Anything left over is shown to the user as not understood."
- "Similar players are compared on **standardised, self-centred attribute profiles**: z-scores within the position group, minus the player's own average. So it compares style, not level, and can find a cheaper version of a star."
- "Ranking depends on the question: similarity for 'like X', **potential for youth searches**, and overall with the cheaper player first otherwise."
- "A language model could be added later **as a translator** in front of the parser, but the engine would stay the brains: the filtering, ranking and reasons would still come from the game's data."

---

## 13. Limitations

Honest weak points of the current version:

- **Only the phrasings someone wrote a rule for.** "Pacy" works; "has wheels" doesn't. "Left back" works; "LB who can play CB" gives both positions but no "can also play" logic.
- **Short abbreviations can misfire.** "st", "cm", "dm" and "lb" can still be read as positions inside normal sentences. (Fixed after review: "I am looking for a striker" used to add attacking midfielders. "am" after "I" is now an ordinary word, and "am", "we" and "im" are filler words. "wages under 50k a week" used to leave "week" not understood. The first wage pattern now takes an optional "a week" too. Both have tests in `query.test.ts`.)
- **No negatives or "or" between whole filters.** "Not English", "under 23 or over 30" and "strikers but not from the Premier League" are not supported. Several positions or nationalities are combined as "any of", but every other filter must hold.
- **Thresholds are fixed.** "Fast" always means pace 80+, whether you're looking at Premier League stars or bargain backups. A relative meaning ("fast for this budget") would be better.
- **Signature attributes can surprise.** Because they are compared with the position group, an attacker with tackling 66 "stands out for tackling". So the Lamine Yamal matches are said to share "tackling, crossing", which is true in the numbers but not what a scout would say first.
- **Only the main position counts.** `matches()` checks `positions[0]`, so a player listed as RB first and CB second won't appear in a centre-back search.
- **Stats filters depend on the season so far.** Goals and assists are for the current season only, so early in a season-start save, "with 10+ goals" finds nobody.
- **Some data isn't there to search.** There is no preferred foot, no injury history and no international caps, so phrases about them are reported as not understood.
- **Example chips depend on the data.** The first chip used to be "fast left back under 23 under €10M", which found nobody on the real data (section 4). It is now "… under €25M", which finds 7 players at the start of a new save. If the data changes, the chips need checking again.
- **Quick filters aren't in the URL.** The typed query and "like" are, but the drop-down and the two boxes are not, so they are lost on refresh or when you go back.
- **No scouting knowledge or fog of war.** Every attribute of every player is visible and exact. A future version could make accuracy depend on how much the club has scouted a player or a country.

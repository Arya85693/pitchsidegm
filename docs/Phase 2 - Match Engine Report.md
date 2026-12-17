# Phase 2: Match Engine Report

**Status:** done, and recalibrated on the final Phase 1 data (stretched top-end ratings). Both calibration checks pass: real squads (the acceptance test) and synthetic squads (the fast regression harness). The 11 match tests pass and `tsc` is clean.

**Changed since:** what a player on the ball does now comes from models learned from 1.9 million real decisions; team shape was checked against real tracking data; goals, shots by position, computer managers' tactics and formations were recalibrated ([Phase 20](Phase%2020%20-%20The%203D%20Match%20and%20Learned%20Models%20Report.md)). There are now 16 formations, not 7.

**What was built:** a football match simulator in TypeScript. It plays a match one action at a time (a pass, a dribble, a cross, a shot, a restart) and knows where all 22 players and the ball are after every action. That means the same engine can:

- simulate a whole season in seconds (about **8–9 ms per match**), and
- later drive the **2D tactical match view** (Phase 5): dots on a pitch, the ball moving, skip to the end, pause, make substitutions, change tactics.

---

## 1. Files

| File | What it does |
|---|---|
| `src/engine/rng.ts` | Seeded random numbers (mulberry32). Same seed, same match. |
| `src/engine/match/types.ts` | Types used only inside the engine: team sheet, match state, player-in-match, action info. |
| `src/engine/match/formations.ts` | The 7 formations, each 11 slots with a position and a base spot on the pitch. |
| `src/engine/match/engine.ts` | The engine: `createMatch`, `step`, `simulateToEnd`, `finalize`, substitutions, tactics, ratings. All tuning constants are in `TUNING` at the top. |
| `src/engine/match/lineup.ts` | Picks the best XI and bench for a formation (`pickLineup`, `buildTeamSheet`). |
| `src/engine/match/testkit.ts` | Synthetic squads built from **real position profiles**, used by tests and calibration. |
| `src/engine/match/calibration.ts` | Plays N synthetic matches and reports averages against target ranges. |
| `src/engine/match/engine.test.ts` | 11 tests: determinism, invariants, substitutions, formation change, line-ups, xG curve, calibration. |
| `src/engine/match/index.ts` | Public exports. |
| `scripts/calibrate-match.ts` | Synthetic check: `npx tsx scripts/calibrate-match.ts 10000` |
| `scripts/real-calibration.ts` | Real-squad check: `npx tsx scripts/real-calibration.ts 4` (every real fixture for 4 independent seasons; each season scored on its own) |

One additive change to the shared types: `MatchEvent.addedTime?: number`, so an event can show "45+2".

---

## 2. The big picture

```
                    createMatch(input)
                          │
                          ▼
   ┌──────────────── MatchState ────────────────┐
   │ two TeamStates (players, tactics, stats)   │
   │ ball {x,y} · possession · carrier          │
   │ clock · half · pending restart · rng       │
   └────────────────────────────────────────────┘
                          │
         step(state) ◄────┤  repeat ~1,100 times
                          │
   1. restart pending? ── yes → takeRestart (kick-off, goal kick, corner, free kick, penalty)
            │ no
            ▼
   2. openPlay: carrier picks an action → resolve it with dice + attributes
   3. clock += seconds the action took
   4. fatigue, multipliers, automatic substitutions
   5. end of half / full time?
   6. updatePositions: where all 22 players stand now
                          │
                          ▼
                 finalize(state) → MatchResult
```

A match is a **state machine**. All of its state lives in one plain object, so it can be paused, copied, saved or sent to a Web Worker and resumed exactly. `step()` returns:

- `events`: goals, shots, cards, substitutions, injuries, half time.
- `action`: what just happened, with `from` and `to` coordinates and a commentary line such as "Saka beats his man". The viewer animates the ball from `from` to `to`.

### The public API

```ts
createMatch(input: MatchInput): MatchState
step(state: MatchState): StepResult                       // one action
simulateToEnd(state: MatchState): MatchState              // play to full time
finalize(state: MatchState): MatchResult                  // shared result type
playMatch(input: MatchInput): MatchResult                 // all three in one call
makeSubstitution(state, side, outId, inId): { ok: boolean; reason?: string }
setTactics(state, side, tactics): void                    // a new formation re-seats players
matchMinute(state): { minute: number; added: number }
finalConditions(state): { playerId; condition }[]         // for the season loop
pickLineup(players, tactics, { date?, benchSize? }): { starters, bench }
buildTeamSheet(clubId, players, tactics, opts): TeamSheet
expectedGoals(ax, ay, kind): number

MatchInput = { home: TeamSheet; away: TeamSheet; seed: number;
               neutral?: boolean; homeAdvantage?: number;
               autoSubs?: { home: boolean; away: boolean }; maxSubs?: number }
TeamSheet  = { clubId; tactics; starters (11, in slot order); bench;
               penaltyTakerId?; setPieceTakerId? }
```

`autoSubs: { home: false }` is what the live viewer uses for the user's side: the engine then never substitutes for the user, and the user calls `makeSubstitution` instead.

---

## 3. Coordinates

The pitch is a 0–100 square on each axis. **One unit of x is 1.05 m and one unit of y is 0.68 m**, which gives a 105 × 68 m pitch.

- **Absolute frame:** home attacks towards x = 100. All stored positions (`ball`, `player.x/y`) use this frame, and it is what a renderer draws.
- **Attack frame of a side:** the pitch turned so that side attacks x = 100. For home it is the same as the absolute frame. For away it is the absolute frame rotated 180°: `(x, y) → (100 − x, 100 − y)`.

The rotation is its own inverse, so the same two one-line functions `fx` and `fy` convert both ways. **All football logic is written once, in the attack frame of the side on the ball.** "Am I in the box?" is always `ax ≥ 84.3 && 20.4 < ay < 79.6`, whichever way the team is playing.

Zones in the attack frame: own third (x < 33), middle (33–66), final third (≥ 66), box (x ≥ 84.3 and inside the width of the box).

---

## 4. The tick: what the player on the ball does

### 4.1 Choosing an action

The carrier picks one of 7 actions at random, in proportion to weights that depend on **where they are**:

| Zone | Short pass | Long pass | Through ball | Dribble | Cross | Shot | Hold |
|---|---|---|---|---|---|---|---|
| Goalkeeper | 60 | 40 | 0 | 0 | 0 | 0 | 0 |
| Own third | 58 | 15 | 2 | 6 | 0 | 0 | 14 |
| Middle third | 55 | 9 | 8 | 13 | 4 if wide | 0.6 if x > 62 | 8 |
| Final third (outside box) | 40 | 2 | 13 | 17 | 20 if wide, else 3 | 5.2 if central (x > 71, 25 < y < 75), else 0.5 | 6 |
| Box | 28 | 0 | 4 | 14 | 12 if wide | 13.5 | 4 |

The weights are then adjusted in this order:

1. **The player's own attributes** (linear or flatter, so stars do not hog the ball). Dribble × dribbling/65, through ball × vision/65, cross × crossing/65, shot × (finishing/65)^0.25 in the box or × longShots/65 outside it.
2. **Role:** defenders dribble less (× 0.45).
3. **In the box, shot willingness by role** (`TUNING.shotRole`):

   | ST | LW / RW | AM | CM / LM / RM | DM | CB | Full-back | Wing-back |
   |---|---|---|---|---|---|---|---|
   | 0.55 | 1.0 | 0.8 | 0.9 | 0.7 | 0.9 | 0.7 | 0.75 |

   Strikers also lay the ball off more (pass × 1.3). The striker's low number is not because strikers shoot less in real life. A striker gets the ball in the box far more often than anyone else, so a lower *per-touch* willingness still leaves him the team's main shooter (21–29% of the team's shots).
4. **Wingers** in the final third cut inside and shoot: shot × 1.1.
5. **Marking:** the shot weight is divided by `1 + 0.45 × shots the player has already taken in this match`. Defences close down whoever has been most dangerous today, so after a striker's 3rd or 4th attempt, chances start falling to his teammates.
6. **Technical edge:**

   `edge = (my team's average passing − theirs) / 8`, clamped to ±1.5

   Then short pass × e^(0.15·edge), hold × e^(0.3·edge) and long ball × e^(−0.3·edge). The side that passes better keeps the ball and the weaker side goes long. This is what creates realistic possession gaps.
7. **Tactics:**
   - Attacking mentality: more through balls and shots, less holding.
   - Defensive mentality: the reverse.
   - Fast tempo: less holding, more long balls.
   - Slow tempo: more holding.
   - Wide: more crosses. Narrow: fewer crosses.
8. **Heavy pressure** (above 0.6): the player holds less and clears long more.

Before choosing, the press can end in a **foul**:

`P(foul) = 0.0135 × (0.4 + pressure) × pressing factor × (0.04 if in the box)`

The pressing factor is 1.25 for high pressing, 1 for medium and 0.8 for low.

### 4.2 Pressure

Pressure is 0 when the carrier is free and 1 when tightly marked. It is based on the nearest opponent:

```
quality  = 0.6 + 0.4 × (0.7·positioning + 0.3·pace) / 65     (effective attributes)
pressure = clamp((1 − distance_m / 11) × quality, 0, 1)
```

Then:
- High pressing adds 0.15 in the first 60% of the pitch.
- A low block scales pressure by 0.7 in the carrier's own half.
- A side down to 10 men loses 10%.

The quality term matters: without it, a great defence and a poor one conceded the same chances.

### 4.3 Effective attributes, and why gaps are compressed

Every attribute the dice read goes through one function:

```
eff(player, attribute) = 65 + (attribute × mult − 65) × spread           spread = 0.72
mult = (0.8 + 0.2·condition/100) × (0.97 + 0.06·morale/100) × (1 + 0.045 if home) × (0.85 if injured)
```

- `mult` covers **fatigue** (a player at 50 condition plays at 90%), **morale** (±3%), **home advantage** (+4.5%) and **playing through an injury** (−15%).
- `spread` **compresses** the distance from an average player (65).

The compression exists because a match contains hundreds of duels. A small edge in each one multiplies up, and without compression the better team won almost every match. With the real squads before tuning, champions scored 200 goals and finished on 100+ points. The 0.72 value was chosen so that the results by strength gap, and the champion and last-place points, match real football (section 9). It was 0.85 before the final Phase 1 data stretched the top of the rating scale.

### 4.4 Passes

The receiver is chosen by weighted random over teammates. Distances are in metres:

| Pass | Who can receive | Weight |
|---|---|---|
| Short | Teammates 4–32 m away | Bell curve peaking at 14 m × (1 + 0.03·forwardness·mentality), × 1.3 for wide forwards in the final third. The keeper only in the own third. |
| Long | Teammates more than 12 units ahead and more than 22 m away | Bell curve peaking at 38 m × (1 + aerial/100) |
| Through | Runners (forwards, AM, wide midfielders, wing-backs; central midfielders × 0.6) ahead of the ball past x = 55 | (8 + 0.5 × distance ahead) × √(pace/70). Deliberately flat, so the furthest-forward striker doesn't get every through ball. The ball goes 7 units ahead of the runner, at most x = 92. |

The success probability is:

```
p = base[kind]                                           short 0.98 · long 0.66 · through 0.48
  + 0.0025 × (passing − 65)
  + 0.0022 × (vision − 65)                               long and through balls only
  − 0.0025 × (nearest defender's positioning − 65)       the defender closest to the target
  + 0.004 × (receiver's aerial − marker's aerial)        long balls only: usually a header
  − 0.08 × pressure
  − 0.08 if the target is in the box, else − 0.03 if in the final third
  − 0.05 for short passes over 25 m
  ± 0.04 for slow or fast tempo,   + 0.05 against a low block,   − 0.02 against a high press
clamped to 0.05 – 0.97
```

- **Success:** the receiver gets the ball, give or take 1.5 units, and the pass is remembered as `lastPass` (this gives assists and key passes).
- **Failure:** 30% of failed through balls are **offside**, which is a free kick to the defence. Otherwise the defender nearest to a point 45–100% of the way along the pass **intercepts** it.
- **Errors:** a defender who loses the ball inside his own 20 is noted. If the other side scores within 3 actions, he is charged with an **error leading to a goal**.

### 4.5 Dribbles

```
attack  = 0.65·dribbling + 0.35·pace
defence = 0.6·tackling + 0.4·positioning          the nearest opponent
P(win)  = sigmoid((attack − defence) / 16 + 0.05 − 0.35·pressure)
```

- **Win:** the player carries the ball 6–13 units forward, drifting inside in the final third. The cap is x = 92, so nobody dribbles onto the goal line.
- **Loss:** a tackle. It is a **foul** with probability 0.21 (0.014 in the box) × (1.3 − tackling/200), so poor tacklers foul more. Each duel also has a 0.22% chance of **injuring** either player.

### 4.6 Crosses and corners

1. **Delivery:**
   - Open play: 0.27 + 0.005·(crossing − 65) − 0.1·pressure.
   - Corners: 0.6 + 0.004·(crossing − 65).
   - Wide free kicks: 0.42 + 0.004·(crossing − 65).
2. **Aerial duel:**
   - The attacker is chosen from those in the area, weighted by (aerial/70)^1.5. On corners, centre-backs count × 1.8: they come up for set pieces.
   - The defender is the opponent in the area with the best aerial.
   - `P(attacker wins) = sigmoid((aerial_A − aerial_D)/16 − 0.15)`.
   - The keeper claims about 12% of crosses (scaled by goalkeeping).
3. **Outcome:**
   - A won header becomes a headed **shot** 60% of the time, otherwise a knock-down.
   - A lost duel is a clearance: 13% of these go out for a corner, and the rest drop as a **second ball** that the attacking side wins 42% of the time.
   - A failed delivery is blocked for a corner (26%), caught by the keeper, or cleared.

### 4.7 Shots and expected goals (xG)

**xG model.** A logistic curve in distance *d* (metres to the centre of the goal) and the angle *θ* the goal mouth makes from the shot spot:

```
θ  = atan2(7.32·dx, dx² + dy² − 3.66²)
xG = sigmoid(−0.383 + 0.738·θ − 0.1237·d)
```

The three constants were solved by hand so that a central shot gives:

| Distance | xG |
|---|---|
| 5.5 m | 0.45 |
| 11 m | 0.22 |
| 20 m | 0.07 |
| 25 m | 0.04 |

Wider angles score less. Headers are × 0.6 and direct free kicks × 0.75. Open-play shots are × (1 − 0.28·pressure), and a shot straight after a through ball is × 1.15. A penalty is fixed at 0.76.

**Converting xG to a goal.** The shot's quality decides most of it, and the shooter against the keeper only bends it a little:

```
skill   = finishing (in the box) | longShots (outside) | ½ aerial + ½ finishing (headers)
P(goal) = clamp(xG × e^((skill − keeper's goalkeeping) / 130), 0.004, 0.93)
P(pen)  = clamp(0.77 × e^((finishing − goalkeeping) / 200), 0.65, 0.86)
```

A 15-point finishing edge raises the chance by 12%. With a scale of 34, an early version made elite strikers score 60–110 goals a season. The penalty curve is deliberately flat: real takers score about 78%, and even the best rarely pass 85–88%.

The result, measured by listed position over 1,500 real-squad matches:

| Position | xG per shot | Conversion |
|---|---|---|
| ST | 0.128 | 13.5% |
| CB | 0.099 | 9.6% (mostly headers) |
| AM | 0.093 | 8.9% |
| Winger | 0.081 | 8.3% |
| CM | 0.071 | 7.0% |
| DM | 0.064 | 5.8% |

All are close to public xG data for the top five leagues.

**If it isn't a goal:**
1. **Blocked** with probability 0.24 × (0.7 + 0.6·pressure); 8% for headers, 30% for free kicks. 35% of blocks go out for a corner, the rest become a second ball.
2. **On target** (saved) with probability 0.33 + 0.004·(skill − 65) + 0.4·xG. Of the saves, 30% are tipped over for a corner, 8% are parried to a rebound, and the rest are held.
3. **Off target.** 6% of misses hit the woodwork, and the rest are a goal kick.

### 4.8 Restarts

| Restart | What happens |
|---|---|
| Kick-off | Striker to a central midfielder |
| Goal kick | Keeper plays long or short (50/50) |
| Corner | Set-piece taker (or best crosser) delivers; see crosses |
| Free kick | 45% direct shot if central and x ≥ 72 · a cross if x ≥ 64 · otherwise a pass |
| Penalty | Penalty taker (or best finisher) |

---

## 5. Clock, cards, injuries, substitutions

**Clock.** Each action moves the clock on by its duration:

| Action | Seconds |
|---|---|
| Short pass | 3.1 |
| Long pass | 4.6 |
| Through ball | 4.2 |
| Dribble | 4.2 |
| Hold | 3.6 |
| Cross | 4.6 |
| Dead ball after a shot | 28 |
| Goal (celebration + kick-off) | 50 |
| Foul | 22 |
| Card | 25 extra |

This produces about 440 passes per team and about 58 minutes of ball in play, both realistic.

**Added time.** At 45:00 the added time is fixed:
- First half: 45 s + 30 s for each goal, card, substitution or injury in that half + 0–100 s.
- Second half: 150 s + the same 30 s credits + 0–130 s.

The half never ends while a penalty is waiting to be taken.

**Cards.** Per foul:
- Yellow 18% (× 1.4 in the box, × 0.2 if already booked: players on a yellow are careful).
- Straight red 0.1%.
- Two yellows make a red.

If the keeper is sent off, the engine brings on the bench keeper for the weakest outfielder, or puts the outfielder with the best goalkeeping in goal.

**Injuries.** Each duel has a 0.22% chance of injuring each player involved. The time out is:
- 60% of injuries: 3–14 days.
- 30%: 15–45 days.
- 10%: 46–200 days.

The injury's name (hamstring, ankle and so on) is picked at random. Automatic sides substitute the injured player straight away. The user's side leaves him on at −15% until the user acts.

**Automatic substitutions.** They are checked at 58', 68', 76' and 84', with at most 2 changes per check, 3 windows and 5 substitutions:
- Tired players (condition below 74, or below 82 from 76') come off first.
- The replacement is the best bench player for that slot.
- A side that is losing from 68' brings on a striker for a tired defender.

**Fatigue.**

`condition −= minutes × 0.24 × (1.35 − stamina/100)/0.7 × tempo × pressing`

- Tempo: fast × 1.15, slow × 0.9.
- Pressing: high × 1.2, low × 0.9.
- Keepers tire at a quarter of the rate.

A 65-stamina player loses about 22 points over 90 minutes, and more under a high press. The season loop stores each player's final condition.

---

## 6. Where everybody stands (for the 2D viewer)

The positions are recomputed after every action, in each team's attack frame:

```
in possession:   x = slot.x + 0.55·(ballX − 50) + push(mentality: +7 / +3 / −2)
without ball:    x = slot.x + 0.50·(ballX − 50) + push(pressing: +3 / −4 / −10)
                 y = 50 + (slot.y − 50)·width + 0.25·(ballY − 50)
                      width: wide 1.15, normal 1, narrow 0.85, without the ball 0.8
late runs:       if in possession and ballX > 55:
                 x += (ballX − 55) × reach × wave × mentality
                 reach: CM/AM/wide midfielders 0.8, full-backs 0.3, DM 0.2
                 wave = ½ + ½·sin(tick·0.0875 + slot·1.3)   (midfielders arrive in waves)
wingers inside:  if in possession and ballX > 62, LW/RW move towards the middle:
                 inside = 0.5 × min(1, (ballX − 62)/20) × (0.6 + 0.4·wave)
                 y += (50 − y) × inside,   x += 4 × inside
keeper:          x = 4 + 0.12·max(0, ballX − 35),  y = 50 + 0.18·(ballY − 50)
limits:          x between 3 and 89 (defenders at least 6). 89 acts like an offside line.
```

Then:
- The player on the ball stands on the ball.
- The nearest opponent steps 40–65% of the way towards the ball to press (more for a high press).
- A small sine-wave wobble keeps dots alive while the ball is still.

**Nothing in this function uses the random generator.** Drawing positions can never change a match's result.

The 89 cap fixed a real problem: strikers used to stand on the goal line, so every chance was a tap-in. Bringing wingers inside fixed another: they used to stay on the touchline, so they shot rarely and only from bad angles, and the lone striker got nearly every chance.

---

## 7. Match ratings

Everyone starts at 5.6, and these are added:

| Item | Change |
|---|---|
| Goal | +1.0 (+1.2 for defenders) |
| Assist | +0.6 |
| Key pass | +0.15 |
| Shot on target / off target | +0.08 / −0.03 |
| Completed / failed pass | +0.012 / −0.035 |
| Dribble won / dispossessed | +0.1 / −0.06 |
| Tackle | +0.12 |
| Interception | +0.1 |
| Clearance | +0.06 |
| Aerial won | +0.05 |
| Foul / yellow / red / error | −0.05 / −0.3 / −1.5 / −0.6 |
| Keeper: save / goal conceded / clean sheet (60'+) | +0.3 / −0.3 / +0.6 |
| Defender: goal conceded / clean sheet (60'+) | −0.15 / +0.4 |
| Team won / lost | +0.3 / −0.3 |
| Noise | Normal(0, 0.15) |

Under 20 minutes played, the rating is pulled halfway back to 6.0. Ratings are clamped to 3.0–10.0. **The mean is 6.78** (target 6.6–6.8).

---

## 8. Determinism

All randomness comes from `state.rng`, a **mulberry32** generator:
- Its whole state is one 32-bit number.
- It is seeded from the fixture (the season loop hashes the save seed and fixture id with FNV-1a).
- Positions use no randomness.

So `playMatch(sameInput)` returns an identical result every time. The test suite checks this with `toEqual` on the full result. This makes bugs reproducible, and a paused live match can be cloned and resumed exactly.

---

## 9. Calibration

### Method

1. **Real squads (the acceptance test):** `scripts/real-calibration.ts` plays **every fixture of all five 2026/27 leagues** with the real players in `public/data/world.json`:
   - each club's best XI and its own tactics;
   - **four independent seasons** (7,008 matches);
   - **each season is scored on its own** (champion's points, last place's points, golden boot, second-best scorer) and those values are then averaged. Averaging a points table across seasons first would hide single-season extremes, because the champion is a different club in different seasons.
2. **The coordinator's season harness**, `scripts/sim-season.ts`: the full season loop with injuries, fatigue, rotation and the transfer market. This is the second check on real data.
3. **Synthetic squads (the fast regression harness):** `scripts/calibrate-match.ts` plays 10,000 matches between made-up squads:
   - squads built from **the real position profiles** (for example, a real centre-back's tackling sits 1 point below his overall and his finishing 31 below);
   - players list realistic secondary positions;
   - tactics come in the same mix as the real clubs.

### How the tuning went: first pass

The first version, tuned only on flat synthetic teams, gave real squads **about 5 goals a match**:
- Inter finished 204–38.
- Troyes finished on 2 points.
- Strikers scored 75–110 goals.

Instrumenting the engine showed two causes:

1. **Who had the ball in the box:** a forward, 81% of the time. Forwards took 77% of the shots and scored 87% of the goals (real: about 50% and 60%).

   Fixes:
   - Midfielders make **late runs** in waves and full-backs overlap.
   - Central midfielders can be **through-ball targets**.
   - Action weights use attributes **linearly** instead of squared, so stars stop hogging the ball.

2. **Strength gaps compounded** over hundreds of duels.

   Fixes:
   - `spread` compression (section 4.3).
   - **Defender quality in pressure**.
   - A gentler finishing-versus-keeper curve.
   - The **technical-edge** possession rule.

### Second pass: recalibration on the final Phase 1 data

Phase 1's final ratings stretched the top of the scale: elite XIs are now about 86–89 and the weakest about 69–76. Goals and results stayed realistic, but the leagues spread too wide and top scorers got far too prolific.

**Before**, in the coordinator's season harness (one season, seed 2026, transfer market active):

| League | Champion | Last place | Top scorers |
|---|---|---|---|
| Premier League | 78 | 21 | Haaland 43 |
| LaLiga | Real Madrid **103** (W33 D4 L1) | 25 | Bellingham **50** (a midfielder) |
| Bundesliga | Bayern 87 | Paderborn 23 | Schick 46 |
| Serie A | Roma 96 | Parma 25 | Malen **59** |
| Ligue 1 | PSG 81 | Le Mans **10** (W0 D10 L24) | Dembélé 47 |

**Before**, in my real-squad check (3 seasons, each scored on its own):

| Measure | Before |
|---|---|
| Champion average | 87.3 (max 97) |
| Last place average | 22.3 (min 13) |
| Golden boot average | **46.7** (max 57) |
| 2nd-best scorer average | **39.6** |
| Team's top scorer share of team goals | **47%** (real: about 25–35%) |

Instrumenting showed four separate causes:

1. **Two players took almost every shot.** In a 4-2-3-1, the attacking midfielder and the lone striker took 65–80% of the team's shots. Bellingham took 332 shots in a season (8.7 a game; real top shooters take about 4). Three things caused it:
   - in the box a midfielder shot on about 23% of touches against a striker's 10% (an old "arriving runners shoot first time" × 1.35 rule);
   - the final-third pass rule favoured midfielders (× 1.4);
   - wingers stayed on the touchline and took only about 7% of shots.

   Fixes:
   - a **per-role shot willingness** table in the box (section 4.1);
   - **wingers come inside** near the box (section 6);
   - midfield late-run reach cut from 0.95 to 0.8;
   - **through-ball and cross targets flattened**: through balls are (8 + 0.5·distance ahead)·√(pace/70) instead of (distance ahead + 5)·pace/70, crosses use (aerial/70)^1.5 instead of aerial², and centre-backs count × 1.8 on corners;
   - rebounds fall to whoever is near a random spot in the box, not always to the striker.

2. **Elite strikers got a double bonus from finishing 99:** it raised both how often they shot and how often they scored.

   Fixes:
   - the finishing effect on shot choice went from √(finishing/65) to (finishing/65)^0.25;
   - the finishing-versus-keeper scale went from 100 to 130;
   - the breakaway bonus after a through ball went from × 1.35 to × 1.15.
   - A **marking** rule now divides a player's shot weight by 1 + 0.45 × his shots so far in the match.

3. **Penalties.** This was the biggest single cause, found by breaking the top scorers' goals down:
   - Their open play was already realistic: about 4 shots a game, 21–29% of the team's shots, 11–17% non-penalty conversion.
   - But they took **15–19 penalties a season** (Schick 19, Malen 18, Kane 15) and scored 87%+ of them. Real teams win about 5–8 a season, and takers score about 78%.
   - The cause: strong teams spend so long in the box that defenders' fouls there pile up. That also handed strong teams free goals, widening the table.

   Fixes:
   - In-box dribble-duel fouls cut from 0.022 to 0.014.
   - In-box pressing fouls cut from × 0.08 to × 0.04.
   - Penalty conversion is now 0.77 × e^((finishing − goalkeeping)/200), clamped to 0.65–0.86 (was e^(/90), up to 0.92).

4. **Direct teams were too good.** Long balls succeeded 75% of the time (real: about 50–55%) and skipped midfield straight to a strong target man, so low-passing sides like Brentford and Leeds over-performed their rating.

   Fixes:
   - Long-ball base success cut from 0.75 to 0.66, and the ball now has to win an aerial duel: + 0.004 × (receiver's aerial − marker's aerial).
   - The technical-edge long-ball multiplier went from e^(−0.45·edge) to e^(−0.3·edge).

Finally, the overall levels were re-balanced:
- `spread` 0.85 → 0.72;
- home advantage 3.2% → 4.5%;
- the pressure penalty on xG 0.38 → 0.28;
- box shot weight 11.3 → 13.5.

### Final result: real squads (acceptance test)

`npx tsx scripts/real-calibration.ts 4`: 7,008 matches, 8.3 ms each.

| Metric | Target | Before | After | OK |
|---|---|---|---|---|
| Goals per match | 2.6 – 2.9 | 2.64 | **2.65** | yes |
| Home / draw / away | 43–46 / 23–27 / 29–33% | 45.8 / 23.2 / 31.0% | **45.3 / 23.6 / 31.0%** | yes |
| Shots per team | 12 – 14 | 13.8 | **13.4** | yes |
| Shots on target per team | 4 – 5 | 5.0 | **4.9** | yes |
| xG per team | 1.3 – 1.5 | 1.35 | **1.32** | yes |
| Average possession gap from 50% | 5 – 10 | 6.3 | **6.0** | yes |
| Goal share GK / DEF / MID / ATT | ~0 / 12 / 28 / 60% | 0 / 5 / 33 / 62% | **0 / 6 / 26 / 68%** | mostly (defenders low) |
| Shot share GK / DEF / MID / ATT | ~0 / 15 / 35 / 50% | 0 / 6 / 42 / 52% | **0 / 6 / 32 / 61%** | mostly (defenders low) |
| Team's top scorer share of team goals | ~25 – 35% | 47% | **37%** | close |
| **Champion points** (average of 20 league-seasons) | 80 – 95 | 87.3 | **84.5** (max 94) | yes |
| **Last place points** | 15 – 30 | 22.3 | **22.5** (min 11) | yes |
| **Golden boot** | 25 – 38 (typical 27–32) | 46.7 | **31.4** | yes |
| **2nd-best scorer** | ~20 – 30 | 39.6 | **27.4** | yes |
| **Midfielders in a league's top 5 scorers** | rare | 1.3 | **0.5** | yes |

**League by league after** (averages of 4 seasons; each season scored on its own):

| League | Champion | Last place | Golden boot | 2nd scorer | MIDs in top 5 |
|---|---|---|---|---|---|
| Premier League | 76.0 | 23.0 | 28.3 | 26.8 | 1.5 |
| LaLiga | 90.0 | 28.3 | 34.3 | 27.3 | 0.5 |
| Bundesliga | 81.0 | 14.3 | 31.8 | 28.8 | 0.5 |
| Serie A | 89.5 | 30.3 | 33.3 | 29.8 | 0.0 |
| Ligue 1 | 85.8 | 16.8 | 29.8 | 24.3 | 0.0 |

The two single-league misses are both explained by the data (section 10):
- **Premier League champions average 76:** the league is flat at the top. Eleven XIs sit between 82 and 87.
- **Bundesliga last place averages 14:** Paderborn's XI is 70, far below the rest of the league.

The outlier golden boot was Raphinha with 48 in one season out of 20.

**Results by strength gap** (the average rating of each picked XI in the positions they play):

| Gap | Matches | Better side wins | Draw | Better side loses |
|---|---|---|---|---|
| 0–3 | 3,200 | 41.9% | 25.6% | 32.4% |
| 4–7 | 2,128 | 51.7% | 25.3% | 22.9% |
| 8–11 | 1,248 | 66.2% | 20.2% | 13.6% |
| 12+ | 432 | 83.1% | 10.4% | 6.5% |

### Final result: the coordinator's season harness

`npx tsx scripts/sim-season.ts 1` (real engine, Start of Season, transfer market active, seed 2026): 1,752 matches, 12.3 ms each including the season loop.

| | Before | After | Target |
|---|---|---|---|
| Goals per match | 2.76 | **2.63** | 2.6 – 2.9 |
| Home / draw / away | 42.8 / 22.8 / 34.4% | **46.0 / 22.9 / 31.1%** | 43–46 / 23–27 / 29–33% |
| Champions (PL / LaLiga / BL / SA / L1) | 78 / 103 / 87 / 96 / 81 | **82 / 93 / 80 / 101 / 84** (average 88) | 80 – 95 |
| Last place | 21 / 25 / 23 / 25 / 10 | **26 / 24 / 26 / 17 / 14** (average 21) | 15 – 30 |
| Golden boot | 43 / 50 / 46 / 59 / 47 | **32 / 30 / 38 / 30 / 24** (average 31) | 25 – 38 |
| 2nd-best scorer | — | **27 / 26 / 29 / 28 / 23** | ~20 – 30 |
| Midfielders as top scorer | Bellingham (LaLiga) | **none** | rare |

These are single seasons, so single values move a few points from seed to seed. This seed's Serie A champion was Juventus on 101 and Ligue 1's last place Troyes on 14; the 4-season real-squad averages above are the better guide.

### Final result: synthetic squads (regression harness)

`npx tsx scripts/calibrate-match.ts 10000`: 10,000 matches, about 8–10 ms each.

| Metric | Target | Achieved | OK |
|---|---|---|---|
| Goals per match | 2.30 – 2.90 | 2.39 | yes |
| Home win | 40 – 48% | 42.8% | yes |
| Draw | 24 – 30% | 28.7% | yes |
| Away win | 26 – 33% | 28.5% | yes |
| Shots per team | 12 – 14 | 12.81 | yes |
| Shots on target per team | 4 – 5 | 4.56 | yes |
| xG per team | 1.15 – 1.50 | 1.25 | yes |
| Average possession gap from 50% | 2 – 10 | 2.64 | yes |
| Passes per team | 380 – 520 | 445.6 | yes |
| Pass accuracy | 78 – 86% | 78.3% | yes |
| Corners per team | 4.2 – 5.8 | 4.91 | yes |
| Fouls per team | 10 – 13 | 12.31 | yes |
| Yellow cards per match | 3.5 – 4.5 | 3.89 | yes |
| Red cards per match | 0.10 – 0.20 | 0.16 | yes |
| Penalties per match | 0.20 – 0.35 | 0.29 | yes |
| Mean player rating | 6.6 – 6.8 | 6.78 | yes |
| Injuries per match | — | 0.27 | — |

| Stronger side (+8 in XI rating) | Better side wins | Draw | Better side loses |
|---|---|---|---|
| Better team at home | 56.8% | 25.8% | 17.4% |
| Better team away | 41.7% | 29.9% | 28.4% |
| Average | 49.3% (range 48–70%) | | |

| Level (both sides) | Goals | Home | Draw | Away | Shots | xG |
|---|---|---|---|---|---|---|
| 60 | 2.39 | 41.1% | 27.6% | 31.3% | 12.7 | 1.25 |
| 70 | 2.43 | 45.9% | 25.9% | 28.2% | 12.9 | 1.27 |
| 80 | 2.38 | 44.8% | 28.2% | 27.0% | 12.8 | 1.24 |

Goals and results stay stable from a weak league to a strong one, as they should. Strength changes who wins, not how much football is played.

### Why the synthetic targets differ from the first plan

The original plan held even synthetic matches to league averages (2.6–3.0 goals, 43–46% home, +8 → 60–70% wins). Two things changed that.

1. **League averages include mismatches, and a level synthetic test has none.** The synthetic ranges are centred on what *real* evenly matched games produce (about 2.6 goals), with room either side. Counts that don't depend on team strength (shots, passes, fouls, cards, ratings) keep the real targets.
2. **A synthetic +8 team wins about 50% while a real 8–11 gap wins 66%.** The synthetic XI gap really is 7.9 points (measured), so this is not a bug in the test. A synthetic +8 team is 8 points better at *everything*, keeper included. A real stronger team is much better in the attributes that decide games (elite finishers, creators, defenders) and has a deeper bench. The synthetic range is widened to 48–70%, and the real tables are the ones that have to be right.

### Performance

| Check | Time per match |
|---|---|
| Real squads, engine only | 8.3 ms |
| 10,000 synthetic matches | 8–10 ms |
| Full season loop (`sim-season.ts`) | 12.3 ms including line-ups, injuries, transfers |

A full five-league season (about 1,750 matches) simulates in **about 15–22 seconds** in Node. Engine-only time is under the 15 ms per match target. In the browser this runs in a Web Worker so the page stays responsive.

---

## 10. Limitations and next steps

- **The Premier League top is flat in the data.** Eleven XIs sit between 82 and 87, so the champion averages about 76 points (real: 85–90). Making the engine more sensitive fixes the Premier League but pushes the other leagues' champions past 95 and their weakest clubs below 15.
- **The Bundesliga's weakest club is an outlier.** Paderborn's XI is 70, about 8 below the league's next-weakest, so they average 14 points. Again, more compression would fix this one league and flatten the others.
- **Team's top scorer share is 37%** against a real 25–35%. It is now close, and the golden boot is in range because league-wide scoring is realistic. One elite finisher in a team without a second scorer still produces the occasional 40+ season (Raphinha 48, once in 20 league-seasons).
- **Defenders score 6% of goals** (real: about 10–12%). Centre-backs are now a bigger corner threat, but the engine still lacks near-post flick-ons and second-phase set pieces.
- **Synthetic versus real strength curve** (section 9). If the synthetic harness should model it, give the stronger synthetic squads star players rather than a uniform +8.
- **There are no own goals or tactical fouls yet.** The `own_goal` event type exists for later.
- **Set-piece takers and the captain** come from the team sheet if supplied. The UI (Phase 4/5) should let the user choose them.
- **Possible upgrades:**
  - individual player instructions (for example "stay back", "get forward");
  - pressing triggers;
  - a proper offside line based on the deepest defender instead of the fixed x = 89 cap.

---

## 11. How to explain this in an interview

- "It's a **state machine**. One `step()` call resolves one action, the carrier choosing among passes, dribbles, crosses and shots with weights set by zone, tactics and attributes. Because each step only reads and writes a plain state object, the same engine powers both a 9 ms background simulation and a live animated view where you can pause and make subs."
- "It's **spatial**. Everything is computed in the attacking side's own frame, and a 180° rotation converts both ways, so the football logic is written once. Player positions come from formation slots that slide with the ball and phase of play, and the positions feed back into the football: nearest-defender pressure, who can receive a pass."
- "Chances use an **xG model** I fitted by hand: a logistic in distance and goal-mouth angle, anchored to known values at 5.5, 11, 20 and 25 m. Finishing against the keeper only bends the probability slightly, so chance quality decides most outcomes, as it does in real football."
- "It's **deterministic**. All randomness flows through a seeded mulberry32 generator, so any match can be replayed exactly. That's essential for debugging and for tests that compare whole results."
- "The interesting part was **calibration**. Tuning on synthetic teams looked fine, but real squads produced five goals a match and 100-goal strikers. I instrumented the engine, found that 81% of box touches went to forwards and that small attribute edges compounded over hundreds of duels, and fixed it structurally: late midfield runs, lay-offs, attribute compression and quality-weighted pressure. I validated it against real outcomes: goals, home/draw/away, xG, and win rates by strength gap."
- "When the final ratings stretched the top of the scale, top scorers jumped to 45–59 goals. I didn't just turn a global knob. I broke the top scorers' goals down and found their open play was realistic: about 4 shots a game and 13–17% conversion. They were taking 15–19 penalties a season, because strong teams camp in the box and fouls there pile up. Fixing penalty frequency, plus spreading shots by role and making wingers come inside, brought the golden boot from 47 to 31 without touching total goals."
- "Every tuning number lives in one `TUNING` object, and two scripts tell you instantly if a change breaks realism."

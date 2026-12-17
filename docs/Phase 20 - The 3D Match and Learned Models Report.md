# Phase 20: The 3D Match and Learned Models Report

**Date:** 14 to 16 December 2026
**Result:** Done. Two stand-alone 3D match demos (Manchester United v Manchester City, Real Madrid v Barcelona) were built in `demo/` and fitted to the real players' numbers. Then the game itself got a 3D view: every match you watch can be shown on the 2D board or in 3D, switched at any time, with four cameras and a setting kept per device. Underneath, the match engine changed more than in any phase since Phase 2. What a player on the ball does, and who he passes to, now come from two models learned from real matches: 1,876,581 decisions and about 164,000 passes from StatsBomb's free data. Both were tested on matches they never saw. Team shape was measured against real tracking data (SkillCorner). Goals, shots by position, computer managers' tactics and formations were recalibrated. A simulated season ends this phase at 2.63 goals a game, with home, draw and away results of 42.4%, 28.4% and 29.3%.

**Changed since:** on 16 December a separate commit (`9fdbdc0c`) retuned who shoots and how much quality counts: the No. 10 shoots less, wingers more, the main scorer is marked closer, and home advantage went from 4.5% to 5%. Several numbers in section 8.3 were changed by it; they are marked there. See [How the World Works](How%20the%20World%20Works.md), section 3, for the current behaviour.

Before this phase the engine chose actions from a hand-made table of weights (Phase 2, section 4.1), and you could only watch a match as dots on a 2D board (Phase 5). This phase answers two questions. Can the match look like football? And can the engine's choices come from real players instead of guesses?

The key idea: **the 3D view only draws; the engine still decides.** The 3D view acts out each engine step and never feeds anything back. So the learned models, the calibration and the 3D drawing are three separate pieces, and each can be checked on its own.

---

## 1. What was built

| File | What it is |
|---|---|
| `demo/build.py` | Builds the two demo pages from the saved FotMob stat lists, the world file and the managers; writes `demo/player-tendencies.json` (7,942 players) |
| `demo/sim.js` | The demo's own match simulator (separate from the game's engine) |
| `demo/page.html` | The demo page: three.js stadium, footballer figures, cameras, replays |
| `demo/calibrate.ts` | Plays the demos many times in a headless browser and fits each player's small factors to his real numbers; writes `demo/calibration.json` |
| `demo/engine-numbers.ts` | Prints the game engine's own numbers (home advantage, morale, cards, injuries, subs) as JSON, so the demo uses the same ones |
| `src/ui/match3d/Match3D.tsx` | The 3D view component; asks the match page for the next engine step when the last one has been acted out |
| `src/ui/match3d/director.ts` | Turns each engine step into movement: runs, passes, shots, set pieces, pressing |
| `src/ui/match3d/stage.ts` | Pitch, stands, boards, floodlights, goals, lights and the ball (ported from the demo) |
| `src/ui/match3d/figure.ts` | Footballers built from shapes, with kits, names and poses |
| `src/ui/match3d/camera.ts` | The four camera angles and how the camera follows play |
| `src/ui/match3d/director.test.ts` | Plays half an hour of two matches frame by frame and checks the ball's path |
| `src/ui/lib/matchView.ts` | The per-device 2D/3D and camera setting, and the "can this browser draw 3D?" check |
| `pipeline/decisions/fetch_open_data.py` | Downloads StatsBomb, Wyscout, Metrica and SkillCorner open data into `pipeline/data/raw/` (local only, never committed) |
| `pipeline/decisions/build_statsbomb.py` | Turns StatsBomb events into one training row per decision |
| `pipeline/decisions/train.py` | Trains and tests the decision model; writes `src/engine/match/decision-model.json` |
| `pipeline/decisions/build_passes.py`, `train_passes.py` | The same for the pass-target model; writes `src/engine/match/pass-model.json` |
| `pipeline/decisions/validate_wyscout.py` | Tests the decision model on a second provider's data |
| `src/engine/match/decisions.ts`, `passes.ts` | The engine's copies of the two models: the same sums, done in TypeScript |
| `src/engine/match/plan.ts` | How a computer manager sets up for an opponent and changes it with the score |
| `src/engine/match/formations.ts`, `formation-balance.json` | Each formation's character and its measured correction |
| `scripts/calibrate-formations.ts` | Measures every formation and writes `formation-balance.json` |
| `scripts/ui-match3d.ts` | Browser test: 3D starts on a desktop, every camera draws, the 2D/3D switch and the setting work |

`numpy` and `scikit-learn` were added to `pipeline/requirements.txt` for the training scripts.

---

## 2. Terms used in this report

| Term | Meaning |
|---|---|
| **Event data** | A list of every on-ball action in a match (pass, shot, dribble) with where it happened. StatsBomb and Wyscout publish some for free. |
| **360 frames** | StatsBomb's extra data: at each event, the positions of every player the broadcast camera could see. A snapshot, not continuous. |
| **Tracking data** | Every player's position many times a second for the whole match. SkillCorner's open data is ten times a second. |
| **xG (expected goals)** | The chance a shot is scored, from where and how it was taken. A 0.3 xG shot goes in about 3 times in 10. |
| **Logistic regression** | A model that turns a weighted sum of features into a probability between 0 and 1 using the S-shaped curve 1 / (1 + e^-z). |
| **Multinomial logistic regression** | The same idea for more than two outcomes: one weighted sum per outcome, turned into probabilities that add up to 1 with a **softmax** (each e^z divided by the total). |
| **Feature** | One input number the model uses, such as "in the box: 1 or 0". |
| **Held-out test set** | Data kept back from training and used only to test, so the score shows how the model does on games it has never seen. |
| **Log-loss** | The average of minus the log of the probability the model gave to what really happened. Lower is better. Giving the right answer 61% on average scores about 0.50. |
| **AUC** | For a yes/no question (shot or not), the chance the model ranks a random "yes" above a random "no". 0.5 is guessing, 1.0 is perfect. |
| **Calibration** | (1) For a model: predicted chances match how often things really happen. (2) For a simulator: tuning its numbers until its averages match real football. |
| **Rank correlation** | How well two lists agree on order (1 = same order, 0 = no link). |
| **three.js** | A free JavaScript library for drawing 3D scenes in a browser with WebGL (the browser's access to the graphics card). |
| **Interpolation (lerp)** | Filling in positions between two known points: `a + (b - a) × t`, with t going from 0 to 1. |

---

## 3. The 3D match demos (`demo/`)

The demos came first. They were a place to try 3D football without touching the game. Each is a single HTML file you open in a browser. `python demo/build.py` writes both pages.

### 3.1 Tendencies and ratings

Every player with at least 270 league minutes gets **tendencies**: how often he shoots, takes men on, creates, passes long, breaks lines, tackles, intercepts, presses, fouls and sprints. Each is a percentile (0 to 1) against players of his position group in his league, from this season's FotMob numbers, or last season's when he has few minutes. 7,942 players are covered.

**Shooting range** comes from xG per shot: `range = 0.25 − xG/shots`. A player whose shots are worth little each (about 0.05 for Valverde) shoots from distance; a poacher's are worth about 0.2.

The rule is: **tendencies say how often, ratings say how well.** Pace sets speed. Passing and vision set misplaced and cut-out passes. Dribbling against tackling settles a take-on. Finishing, long shots and goalkeeping settle a shot.

### 3.2 How a demo player decides

The demo is not the game's engine. Its player on the ball lists his options (shoot, carry, take a man on, cross, each possible pass) and gives each an **expected value**: the chance it works times what it is worth, minus the chance it fails times what losing the ball costs. A small random noise is added, and the best one is picked (`options()` in `demo/sim.js`). For example, a shot's value is its xG scaled by his shooting tendency, plus a little for corners and rebounds; beyond 18 m it is scaled down by his range and long-shot rating, and to zero at 34 m.

### 3.3 Fitting the players to their real numbers

`npx tsx demo/calibrate.ts [rounds=6] [matches=8]` opens each demo in headless Edge, plays 8 fast matches, compares each player with his real per-90 numbers, nudges his factors, and repeats for 6 rounds. It fits:

- each player's shots and take-ons per 90 minutes he plays (substitutes too) to his real rates;
- his share of his side's passes and tackles to his real share;
- his pass accuracy to his real pass success (keepers too);
- each side's **patience** (how happily it keeps the ball) so its possession matches its real level against that opponent, counted as a share of passes, as Opta does;
- each side's **defending** so the xG it concedes is the average of what the opponent creates and what the side concedes, about 9% up for the home side and 9% down for the away side;
- each side's fouls a match.

Each nudge is small and capped (between 0.7 and 1.4 times per round), so the fit settles instead of swinging.

### 3.4 What was fixed along the way

| Commit | Problem | Change and result |
|---|---|---|
| `e2dbdd59` | First version | Pass shares, possession and strikers' shots matched; other players and set pieces gave too few shots (about 7 a side against 15) |
| `39698150` | Scores and dead balls | Throw-ins (about 10 to 15 a side), penalties (about one in seven matches a side), goal kicks; each side's defending fitted to real xG; scores like 2-1, 1-1, 2-2 |
| `7cdd7938` | Passing | Each player's passing fitted to his real accuracy; passes up to 34 m along the grass; slow motion for goals, big chances (xG 0.3 or more) and penalties; goal replays |
| `d44178e6` | Match day | Home advantage, form from the last five real results (+3 a win, −3 a defeat), the manager's measured style, tiredness, cards, injuries, substitutions, all using the game engine's numbers (`engine-numbers.ts`) |
| `8aded8b8` | Passes went to the touchline with nobody near | A misplaced pass now comes mostly from how close the nearest opponent is, and lands overhit, underhit or a little wide. Completion: United 83% (real 84%), City 86% (88%), Madrid 89% (90%), Barcelona 91% (91%) |
| `a0aabf3e` | Players ran like robots and defended one by one | Players accelerate (about 6 m/s²) and pull up; one back line steps up and drops together; marking only near the box; pressing traps by the touchline; full-back overlaps |
| `e5f08625` | Too much running | Players walk or jog to their spot and only run when it matters (see section 6) |
| `6e7f58cb` | Too many long shots | See section 3.5 |

### 3.5 Worked example: the long-shot fix

**The problem.** In United v City, 69% of shots came from outside the box, with about one long-shot goal a match. Real top leagues have about 40%.

**Why it happened.** The defending fit multiplied the chances a side allows. A side fitted to give up more chances had every shot boosted, long shots too, by up to six times.

**The fix (`6e7f58cb`).**
- The defending factor now shapes chances in and around the box only. A long shot stays about what its distance makes it (at most 1.3 times).
- Players shoot less and less beyond about 22 m and almost never from 34 m.
- A defender in the shooting lane blocks about one long shot in eight.
- The defending fit's limit was set back to 4.

**Result over 20 matches each:** United v City 48% of shots from outside the box (was 69%), long-shot goals 0.4 a match (was about 1); Madrid v Barcelona 30% and 0.3. Possession after refitting: United 47.5% (real 46.7%), Madrid 43.1% (real 43.0%).

### 3.6 Goal replays and the look

The game slows to about 0.4× for big chances and every goal, and the camera moves in. After a goal the last six seconds replay at half speed from behind the goal, under a Replay banner with a Skip button. This happens at 1× and 2× only, and changes only the watching, never the match. The figures are built from shapes in code (no 3D model files): shaped bodies, kits with name and number, strides that match the ground covered, heads that follow the ball. The ball was shrunk from 0.48 m to 0.29 m across.

---

## 4. The 3D view inside the game

Commit `8015d04f` brought the demo's stadium, figures and movement into the live match screen. The match page still owns the engine (Phase 5). In 3D, `Match3D.tsx` asks for the next engine step only when the director has finished acting out the last one, so the match runs at the pace of the movement on screen.

### 4.1 From engine step to movement

Each engine step says who played the ball, from where, where it ended up, who has it now, and where every player stands (Phase 5, section 2). The director converts the engine's 0-100 grid to metres with the centre spot at the origin: `X = (x − 50) × 1.05` along the pitch, `Z = (y − 50) × 0.68` across. Then:

- the man to play the ball runs to it first, unless it is at his feet;
- the ball travels: along the grass up to 34 m, in an arc beyond, or at goal;
- the man it is meant for runs to meet it;
- everyone else heads for the spot the engine gives him;
- set pieces get a pause for players to take their places (a wall, markers at corners, everyone outside the box for a penalty);
- shots end as the engine says: in the net, saved by a diving keeper, wide, blocked or off the post.

**Players move with the ball (`70eb515a`).** Each step tells every player off the ball how long the ball will take to arrive (`keepUp()`). He then moves at `distance ÷ time left`, at least a brisk walk, up to a jog or run. Before this, players strolled to their new spots after the ball had arrived.

### 4.2 The ball moves like a real one (`fa4b5324`)

Two faults were visible: a pass could turn at a right angle in mid-air towards the receiver, and the ball zig-zagged round a dribbler as he turned. The fix:

- **A pass goes into the receiver's path.** The director works out how long the receiver needs to reach the engine's target spot: 0.2 s to react, then speeding up at 6 m/s² × his pace factor to a top speed of 8.4 m/s × his pace factor. If he can get there in time, the ball goes there. If not, it goes to the point on his way he can reach.
- **Along the grass the ball slows as it rolls**, leaving the boot at about 1.5 times its average speed and arriving at about half.
- **It turns only at a touch** (a kick, a save, a block, the post). If the receiver isn't there yet, it rolls on in the same line and he runs onto it.
- **Running with it**, the ball goes a step or two ahead in the direction he runs.
- **Every kick starts from where the ball really is**, so it never jumps to the engine's rounded spot.
- A keeper's dive is timed in match time, so it stays in step at 8× and while paused.

**Worked example.** A 20 m ground pass. The natural flight time is `20 ÷ (14 + 0.18 × 20) = 1.14 s`. The receiver stands 6 m from the engine's target spot, with a pace factor of 1 (a pace rating of 75). He only has to get within 1.1 m of the ball, so 4.9 m. He needs 0.2 s to react plus `√(2 × 4.9 ÷ 6) = 1.28 s` to get there, so 1.48 s. The pass may be played up to 1.25 times softer than natural (1.42 s), which is still too quick. In 1.42 s he covers about 5.6 m, so the ball is aimed at the point 5.6 m along his line towards the target, and he meets it there.

The test `director.test.ts` plays the first half hour of two matches frame by frame at 60 frames a second. Before the fix the ball turned up to 109° between touches and jumped twice. After: no turn between touches, no jumps, sharp swings round a dribbler in under 0.3% of frames, and about the same time to act out (8.3 minutes for 30, was 8.0).

### 4.3 Pressing and the demo's look (`b01d9d00`)

- **Closing down:** the nearest opponent goes to about 2 m goal-side of the man on the ball and runs with him, facing the ball. From more than 22 m away he only comes up to screen, about 6 m off.
- **Colours:** the demo loads an old three.js (r128) from a public CDN, which used colours as they came. The game uses three.js 0.187, which converts colours to and from "linear light", and that made the same grass dark and saturated. The match view turns those conversions off (`THREE.ColorManagement.enabled = false` in `stage.ts`), so the pitch and kits look like the demo. Light levels were multiplied by π, because newer three.js measures light physically.
- **Camera:** near the goal being attacked, the broadcast camera eases in up to 30% of the way.

### 4.4 Cameras and the per-device setting

`camera.ts` has four angles: **Broadcast** (side gantry), **Tactical** (high behind the side in possession), **Behind the goal** and **Top down**. Each frame the camera moves part of the way towards where it wants to be, by `1 − e^(−3.2 × dt)`. This exponential smoothing follows play without jerking, whatever the frame rate.

`matchView.ts` keeps the view and camera in `localStorage` (the browser's own storage), so a phone and a laptop can differ. Computers start in 3D, phones on the 2D board, and a browser that can't create a WebGL canvas always gets 2D. The Save page's "Match view" tile changes it.

**Why load three.js separately?** three.js is about 560 kB. `LiveMatch.tsx` loads `Match3D` with React's `lazy()`, and `vite.config.ts` puts three.js in its own file. Someone who never watches in 3D never downloads it.

---

## 5. Decisions learned from real matches (`cb1a0519`)

This is the part closest to sports-analytics work: real data, a model, a fair test, and the model used inside a product.

### 5.1 The data

`fetch_open_data.py` downloads StatsBomb's open data for 16 men's competitions: the top five leagues in 2015/16, every competition with 360 frames (World Cup 2022, Euro 2020 and 2024, Bundesliga 2023/24, Ligue 1 2021/22 and 2022/23, La Liga 2020/21, MLS 2023, AFCON 2023), plus World Cup 2018 and Copa América 2024. That is 1,998 matches. The raw files stay on the computer and are never committed.

`build_statsbomb.py` turns each match into one row per open-play decision by the player on the ball:

| Class | Real event |
|---|---|
| `short_pass` | Open-play pass under 30 m, not a cross or through ball |
| `long_pass` | Open-play pass of 30 m or more |
| `through_ball` | A pass marked as a through ball |
| `cross` | A pass marked as a cross |
| `dribble` | A take-on |
| `shot` | An open-play shot with the foot (headers come from crosses in the engine) |

Set pieces are left out, because the engine plays them separately. Each row records where he was (converted to the engine's 0-100 grid), his position, whether StatsBomb marked him as under pressure, the distance to the nearest opponent where a 360 frame exists, the goal difference (capped at ±3) and the minute. The result: **1,876,581 decisions.**

**Why only these inputs?** The model may only use what the engine also knows. If it learned from something the engine can't see, the engine couldn't use it.

### 5.2 The model

`train.py` fits a **multinomial logistic regression** (scikit-learn's `LogisticRegression`). It has 140 features:

- which of 9 bands along the pitch and 4 bands across it he is in;
- in the box, wide, distance to goal and the angle the goal mouth makes;
- his position group (10 groups), and position × pitch band, position × in box;
- under pressure, and pressure × pitch band, pressure × in box;
- leading, trailing, the minute, and leading or trailing late (from the 60th minute).

The **interaction** features (position × band) let a full-back near the corner flag behave differently from a striker in the same spot. For each of the 6 classes the model learns a weight per feature and an intercept, and a softmax turns the 6 sums into probabilities.

**Why logistic regression, not something bigger?** `train.py` says why: the engine must "work the same sums". The model is exported as a small JSON file of weights (`decision-model.json`), and `decisions.ts` repeats the exact feature code in TypeScript. A linear model does this in a few dozen lines and runs in microseconds, every time a player on the ball decides. Its weights can also be read and checked.

### 5.3 How it was tested

**Held-out matches.** One match in five is kept back, chosen by a hash of the match id (`held_out()`), so it is the same split every run. Splitting by match, not by row, matters: decisions from the same match are alike, and testing on rows from training matches would flatter the model.

On the held-out matches, `train.py` compares four predictors:

| Predictor | Log-loss |
|---|---|
| The engine's old hand-made table (`engine_table()`) | 0.81 |
| **The learned model** | **0.50** |

The script also prints two simpler baselines (the average mix, and the average mix per engine zone) and the accuracy of each. For "shot or not" the model's AUC is 0.98. It also prints a calibration check: for shots, crosses, take-ons and long passes, the predicted chance in each slice against how often it really happened.

**A second data set.** `validate_wyscout.py` tests the same model, unchanged, on Wyscout's public events: the 2017/18 top-five league seasons, World Cup 2018 and Euro 2016, about 1.7 million decisions. Different seasons, a different company, different event definitions. Wyscout gives only four roles (read as GK, CB, CM, ST) and no pressure flag (every decision gets the training share, 20%). Even so, the model scores 0.70 against 0.90 for the old table. Doing worse than on StatsBomb is expected; still beating the old table by a wide margin is the point.

The exported model is refitted on all the data after testing, so the engine gets everything.

### 5.4 Bridging pressure

StatsBomb marks a player as "under pressure"; the engine only knows how many metres away the nearest opponent is. So `train.py` fits a second, small logistic regression on the 360 frames: the chance StatsBomb counts a player as pressured, from that distance. It gives about 53% at 1 m, 25% at 2 m, 11% at 3 m and 2% at 5 m. `decisionOdds()` computes the odds twice, calm and pressed, and mixes them by that chance.

### 5.5 Who he passes to

The second model picks the receiver. `build_passes.py` takes each open-play pass with a 360 frame. Every visible team-mate becomes a candidate row, and the one nearest the pass's end point (within 6 m) is marked chosen. Passes where nobody was that close are dropped. The commit counts 163,824 passes; the exported file counts 161,505, because the model covers short passes, long passes and through balls but not crosses.

Features, for each kind of pass: the pass length (and its square), how far forward or back, how far across, how free the team-mate is (metres to his nearest opponent, capped at 10), and where he stands. `train_passes.py` fits a logistic regression, and the engine turns each candidate's score into odds with a softmax over the team-mates, so only the differences between them matter.

On held-out matches its favourite is the real target **50%** of the time. The old rule managed 19%, and "always the nearest team-mate" 40%.

### 5.6 How the engine uses them

In `chooseAction()` (`engine.ts`):

1. `decisionOdds()` gives the six real-player odds for this spot, position, pressure, score and minute.
2. Each is multiplied by `TUNING.decisions.scale` (86) and a per-class factor, and a seventh option, **hold** (keep the ball), is added with weight 14, 8, 6 or 4 by area. Holding isn't a real event, so it is engine-only.
3. His attributes lean it: dribbling for take-ons, vision for through balls, crossing for crosses, finishing or long shots for shots.
4. The team's tactics, the club's measured style and which side passes better lean it again.
5. One choice is drawn at random by weight.

**Worked example.** A central midfielder 31.5 m from goal, in the middle, with an opponent 3 m away. The model gives short pass 84.1%, long pass 7.5%, through ball 1.9%, take-on 1.6%, cross 0%, shot 4.8%. A striker in the middle of the box with an opponent 2 m away gets shot 83.0% and short pass 13.5%. The engine then cuts the striker's shot weight by his position factor (section 8.3) and by the shots he has already had.

In `chooseReceiver()`, the old rule now only decides who is eligible (for example, through balls go to runners). `passWeight()` then scores each eligible team-mate.

### 5.7 Measured on the same data

The same data set three more engine numbers:
- players carry the ball a few metres before **64%** of decisions (StatsBomb, 250 matches), and a carry takes a second of match time;
- a pass into the box gets through less often (real non-cross passes into the box: 37%);
- in the box, defenders stand **2.3 m** goal-side of attackers, the real median distance in the 360 frames (zonal shape alone left 4.5 m).

The winger on the ball's side also holds the touchline and the full-back overlaps, so crosses come from near the byline.

---

## 6. Team shape against real tracking data (`e5f08625`)

SkillCorner's open data has 20 A-League 2024/25 matches with every player's position ten times a second. The same measures were taken on the real matches, the engine and the demos: how long the team is from back to front, how wide, and the gap between the back four and the next line, with and without the ball.

The engine drew each formation as it was, so a side was 53 m long without the ball. The fix, `TUNING.shape` in `engine.ts`, draws each line in towards an anchor at x = 45: `x = 45 + (formation x − 45) × c`, with `c = 0.56` without the ball and `0.66` with it. Width is scaled by 0.7 and 0.88. In possession the forwards spread out again as the ball nears the box, and the man pressing pulls less far out of the shape.

| Shape (metres) | Real | Engine before | Engine after |
|---|---|---|---|
| Back to front, defending | 29 | 53 | 32 |
| Width, defending | 34 | | 35 |
| Back four to the next line | 12 | | 15 |
| Back to front, attacking | 34 | | 40 |
| Width, attacking | 43 | | 44 |

A simulated season still averaged 2.79 goals a game (Premier League 2.74), with home wins 44% and draws 24%.

The demos were measured the same way (United v City):

| | Real | Before | After |
|---|---|---|---|
| Average speed (m/s) | 2.0 | 4.1 | 2.4 |
| Time above 5.5 m/s | 3% | 31% | 8% |
| Back to front, defending (m) | 29 | 37 | 31 |
| Back four to the next line (m) | 12 | 18 | 15 |
| Back to front, attacking (m) | 34 | 47 | 38 |

**Why tracking data?** Event data only says where the ball was. Shape and running speed are about the 21 players without it, and only tracking data shows them. The measuring was done by hand during the work; there is no committed script for it, only the numbers in the commit and the comments in `engine.ts`.

---

## 7. A simulated season through the phase

All are full simulated seasons with real squads, unless noted. Real top leagues score about 2.8 goals a game, with results near 45% / 25% / 30%.

| Commit | What changed | Goals a game | Home / draw / away |
|---|---|---|---|
| before `a0aabf3e` | | 2.50 | draws 28% |
| `a0aabf3e` | Shots spread across midfield and the box; less pressure on shots (0.28 to 0.21) | 2.81 | draws 25.5% |
| `e5f08625` | Compact team shape | 2.79 | 44% / 24% / – |
| `cb1a0519` | Learned models | 2.88 | |
| `48d9f9e7` | Shots shared by position | 2.48 | 40.8% / 27.0% / 32.2% |
| `9fdbdc0c` (not this phase's list) | Who shoots, quality counts more | 2.56 | 43.3% / 25.0% / 31.7% |
| `05c10e47` | Managers adapt; a deep block defends | 2.62 | 42.7% / 26.7% / 30.6% |
| `52b41950` | Formations balanced | 2.63 | 42.4% / 28.4% / 29.3% |

After the learned models, the 16 calibration targets on synthetic squads (`calibration.ts`) were all met: 2.84 goals, 12.1 shots, 1.46 xG, 485 passes and 0.25 penalties a match.

---

## 8. Match engine calibration

### 8.1 Goals at real levels (`a0aabf3e`)

Seasons averaged 2.50 goals. Shots were spread more across midfield and the box (shot weights by role changed, for example centre-backs 0.9 to 1.3, strikers 0.55 to 0.47), and the xG taken off a shot at full pressure dropped from 0.28 to 0.21. A season then averaged 2.81 with 25.5% draws.

### 8.2 The known issue left by the models

After `cb1a0519`, strikers took about 55% of their side's shots, so top scorers reached 40 to 48 goals. The commit named this as a known issue.

### 8.3 Shots shared by position (`48d9f9e7`)

Real shares of all shots (StatsBomb): strikers 27%, central midfield 11%, holding midfield 11%, each winger about 10%, attacking midfield 9%, centre-backs 4%. The changes:

- a striker comes short to link play 40% of the time instead of always standing on the last line, and midfielders and the far winger run into the box more;
- a ball into the striker in the box is picked half as often (centre-backs live on him; real strikers get 28% of a side's box touches, the engine gave 56%);
- in the box each position shoots at its own real rate against the model's average: striker 0.55, central and holding midfield 1.2, attacking midfield 1.05, wide players 1.3. Outside the box a striker lays it off (0.4);
- overall shot weight 1.12, repeat-shot damping 0.6, centre-backs at corners 1.3, yellow cards per foul 0.195.

Result: a 4-3-3's striker takes 37% of the shots (was 55%), the two central midfielders 21%, each winger 14%. Top scorers 23 to 37 goals, nearly all strikers. All 16 targets pass over 1,000 matches.

**Later changed** (`9fdbdc0c`): attacking midfield in the box 0.6, wide players 1.8, overall shot weight 1.45, repeat-shot damping 1.2, centre-backs at corners 3, striker in the box 0.4. The current values are in `TUNING.decisions` in `engine.ts`.

### 8.4 Club styles (`48d9f9e7`)

A computer club's style measured from its real games (possession, directness, pressing, 0 to 1, from `pipeline/manager_ratings.py`) now tilts its choices: `weight × e^(k × (style − 0.5))` on holding, short, long and through passes and the press (`TUNING.style`). Your club plays only your tactics.

`scripts/style-check.ts` plays every league fixture and compares each club with its real season, as a rank correlation inside each league, over 363 clubs:

| Measure | Without styles | With styles |
|---|---|---|
| Possession | 0.50 | 0.60 |
| Share of long passes | 0.56 | 0.65 |
| Ball wins in the final third | 0.45 | 0.50 |

### 8.5 Computer managers adapt (`05c10e47`, `plan.ts`)

**Pragmatism.** Each computer manager gets a number fixed for his career (`pragmatism()` in `managers.ts`): `0.25 + 0.6 × (a hash of his id)`, so 0.25 to 0.85, minus "idealism" (how far his possession style is above 0.6, plus how far his pressing is above 0.75). Below 0.25 he never adapts. The user's club gets none.

**Before the match** (`planTactics()`): compare the two elevens' strength (each player rated in his slot), counting 2 points for home. He adapts when the gap reaches `8 ÷ (0.5 + pragmatism)`. Against a stronger side he goes defensive; 4 points beyond that he also drops his press. Against a weaker side he goes attacking.

**Worked example.** An away manager with pragmatism 0.5, his eleven rated 74, the home side 80. His effective gap is `80 − (74 − 2) = 8`. His threshold is `8 ÷ 1.0 = 8`, so he sits deep. He would drop his press only at a gap of 12. With pragmatism 0.85 the threshold is 5.9, so a smaller gap is enough.

**During the match** (`inMatchTactics()`), from the hour:
- two down, or one down from the 85th minute: attacking, and pressing one step higher;
- one up from the 80th minute, if pragmatism is 0.7 or more: defensive;
- two up with an attacking plan: **the giant eases off** to balanced;
- if the score changes back, he returns to his plan.

**Why so light?** The comment in `plan.ts` explains: with every side chasing from the hour, losses turned into draws (about 2.5 more in a hundred), and favourites ran up scores on sides chasing them (one striker scored 54).

**A deep block now really defends.** Before, sitting deep only conceded more. `deepBlock()` scores a side: +1 defensive, −1 attacking, +1 more for a low press, and a negative score is multiplied by 1.6 (space behind a high line is worth more to the counter). Against that side, passes into the final third lose `score × 0.05` of their success chance (through balls 0.08), and open-play xG is multiplied by `1 − 0.12 × score`. A defensive, low-pressing side (score 2) cuts open-play xG against it by 24%. An attacking side (score −1.6) gives away 19% more. This applies to every side, yours included.

### 8.6 Formations balanced (`52b41950`)

**The problem.** How the engine moved each position made some shapes simply better. Against an equal 4-3-3, a 4-2-3-1 took 1.84 points a game and a 4-5-1 took 1.04. A 4-4-2's wide midfielders hardly got forward.

**The fix, in two parts.**
1. Wide midfielders now push on like wingers in the final third (near one holds the touchline, far one comes to the far post).
2. Each formation gets a **character** from −1 (5-4-1) to +1 (4-2-4) in `FORMATION_CHARACTER`. `scripts/calibrate-formations.ts` plays each shape (500 times by default) against sides of the same level (77) using the shapes real managers use, in their real shares (4-2-3-1 36%, 3-4-3 20%, 4-3-3 12%, 4-4-2 11%...), with corrections off, and counts xG made and conceded. It then writes the corrections that bring each shape to `average × (1 + 0.12 × character)`, so a 4-2-4 makes and gives away 12% more than average and a 5-4-1 12% fewer.

**Why count xG, not goals?** The script says xG "is steadier than goals": goals are rare, so they need far more matches to settle.

In a match, a shot's xG is multiplied by the shooting side's `attack` and the defending side's `defence`. For example, a 4-2-3-1 (attack 0.771) shooting against a 4-5-1 (defence 0.892) has its chances scaled by 0.69. Every chance was also scaled up 2.7% (`FORMATION_TUNING.season`) so real squads score as many goals as before; without it a season averaged 2.55.

**Result:** against the real mix, every shape takes 1.21 to 1.49 points a game (the test's noise is about ±0.07). The 4-2-4 scores 1.20 and concedes 1.12; the 5-4-1 scores 0.88 and concedes 0.91.

---

## 9. How it was tested

- **Model tests:** held-out matches (one in five) and a second provider's data, as in section 5.3. The scripts print every number.
- **Engine unit tests** (`npx vitest run src/engine/match`): determinism, invariants over 300 matches, the 16 calibration targets over 2,000 matches, and the score effect over 4,000 matches (2,000 per setting; the effect is about two draws in a hundred, too small to see in fewer).
- **`plan.test.ts`:** sits deep against a much stronger side and attacks a much weaker one; ignores an even side; a stubborn manager never adapts; a pragmatic one adapts to a smaller gap; the in-match changes and their undoing.
- **`formation-balance.test.ts`:** every shape has a character and a correction between 0.5 and 1.6.
- **`director.test.ts`:** the frame-by-frame ball check in section 4.2.
- **`scripts/ui-match3d.ts`:** in headless Edge, a desktop starts in 3D, the match plays, every camera draws, 2D/3D switching works mid-match, and the Save page setting is what the next match opens with.
- **Season scripts:** `scripts/sim-season.ts` (goals, results, top scorers), `scripts/calibrate-match.ts` (targets) and `scripts/style-check.ts` (club styles).
- **Demos:** `demo/calibrate.ts` prints real against simulated for every player.

---

## 10. Limitations

- **The demos run their own simulator**, fitted per player; the game uses the learned models. Moving the demos onto the game's engine is for later (README).
- **Tendencies are not in the engine.** `player-tendencies.json` is used only by the demos.
- **The decision model learned mostly from top teams and tournaments.** StatsBomb's free data leans to elite football; a League Two side decides with the same odds, leaned only by attributes and tactics.
- **The Wyscout test is a rougher check:** four roles and no pressure.
- **The pass-target label is a guess:** the chosen team-mate is the one nearest the pass's end, and passes with nobody within 6 m are dropped.
- **Tracking data is from one league** (20 A-League matches), and the measuring code was not committed.
- **Shape is still a little loose:** the engine is 32 m long defending (real 29) and 40 m attacking (real 34). In the demos, headers are too rare (about 1 goal in 20, real 1 in 7).
- **3D is slow at 1×:** a match takes about 25 minutes at 1× and 3 minutes at 8×, because it runs at the pace of the movement.
- **Data not in the repository:** the StatsBomb, Wyscout and SkillCorner downloads and the FotMob lists are local only, so retraining or rebuilding needs them fetched first.

---

## 11. How to check this yourself

1. **Watch a match in 3D.** `npm run dev`, start a save, click Watch match, and use the 2D and 3D buttons and the camera menu at the top right of the pitch. Change the Save page's "Match view" tile and start another match.
2. **Open a demo.** Open `demo/united-vs-city.html` in a browser and press play. Rebuilding needs the local stat lists: `python demo/build.py`, then `npx tsx demo/calibrate.ts` to refit.
3. **Retrain the models** (from the repository root, with the pipeline's virtual environment):
   ```
   pipeline/.venv/Scripts/python -I pipeline/decisions/fetch_open_data.py statsbomb wyscout
   pipeline/.venv/Scripts/python -I pipeline/decisions/build_statsbomb.py
   pipeline/.venv/Scripts/python -I pipeline/decisions/train.py
   pipeline/.venv/Scripts/python -I pipeline/decisions/validate_wyscout.py
   pipeline/.venv/Scripts/python -I pipeline/decisions/build_passes.py
   pipeline/.venv/Scripts/python -I pipeline/decisions/train_passes.py
   ```
   `train.py` prints the log-loss table, the AUC and the calibration check; `train_passes.py` prints how often each rule picks the real target.
4. **Read the model.** Open `src/engine/match/decision-model.json`: `features` lists the 140 inputs, `coef` has one row of weights per class. Compare `features()` in `train.py` with `features()` in `decisions.ts`: they must match line for line.
5. **Run the tests.** `npx vitest run src/engine/match src/ui/match3d`.
6. **Re-measure the engine.** `npx tsx scripts/calibrate-match.ts`, `npx tsx scripts/sim-season.ts`, `npx tsx scripts/style-check.ts`, and `npx tsx scripts/calibrate-formations.ts` (it rewrites `formation-balance.json`).
7. **Try a manager's plan.** In `plan.test.ts`, change the strengths or pragmatism and see when `planTactics()` switches to defensive.

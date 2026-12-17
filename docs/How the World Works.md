# How the World Works

Everything that happens in PitchsideGM without the user: how the season runs, how tables come out, how clubs buy, sell, spend and get punished, and how players grow and fade. The numbers are the game's own settings (the tuning blocks in `src/engine`). Where a setting was matched to real football, the real figure is given.

---

## 1. The calendar

- **Days run one at a time,** including the summer. A day runs in this order:
  1. Monday news.
  2. The day's matches.
  3. Cup and play-off draws.
  4. Money.
  5. The transfer market.
  6. Overnight recovery.
- **Seasons** start on the first Saturday on or after 8 August.
  - About 40% of each round is played on the Sunday.
  - Four Saturdays have no league games, for international breaks: the 1st in September, the 2nd in October, the 3rd in November and the 4th in March. No cup or European night falls in those windows (in 2026/27, the real windows).
  - Leagues with more rounds than free weekends add Tuesday rounds. The Premier League has 3; the Championship has 11.
  - The six leagues that split (section 2) start on their real dates (Denmark and Switzerland 24 July, Czechia 25 July, Austria 31 July, Scotland 1 August, Greece 22 August) and keep their winter breaks (Denmark mid-December to mid-February, Austria to early February, Switzerland and Czechia to late January, Greece over New Year; Scotland has none). Their midweek games move out of European weeks.
  - **Norway plays the calendar year**, as it really does: 30 rounds from early April to early December, off for the international weekends and two summer weeks (the first save plays the real 2026 fixtures, 14 March to December). The season closes on its own in late autumn: the title, the board's verdicts, managers and contracts (which end on 31 December). On 1 January the next season's fixtures are made. A Norwegian season is filed under the game season it ends in.
- **The season ends** once every league, cup and play-off is finished. Then, in order:
  1. Loans end.
  2. Recruitment quality drifts.
  3. Players develop and age, and some retire.
  4. Contracts expire.
  5. Clubs are promoted and relegated.
  6. The books close and the board sets budgets.
  7. The financial rules are checked.
  8. Next season's fixtures are drawn.
- **Transfer windows:** the summer window runs 1 June to 31 August, the winter window 1 to 31 January.
  - Norway has its own: a pre-season window from early January to 31 March and a summer one from 14 July to 2 September (2026's dates; the January opening is an estimate).
  - The buying club's window is what counts: anyone can sell, so a Norwegian club can buy from an English one in March. Clubs whose window is shut can still make emergency signings.
- **Continue menu:** besides a day, a week, the next match and the end of the season, it can jump to the next window opening (1 June or 1 January) or to deadline day (31 August or 31 January).

## 2. Leagues, cups and Europe

- **Twenty-one leagues:**
  - two per country in England, Spain, Germany, Italy and France (tier 2 has no relegation);
  - the top flights of the Netherlands, Portugal, Turkey and Belgium, 18 clubs each;
  - the top flights of Scotland, Austria, Switzerland (12 clubs each), Greece (14), Norway, Czechia (16 each) and Denmark (12).
  - Nobody goes up or down in the eleven single top flights.

  | Country | Automatic promotion | Play-off |
  |---|---|---|
  | England, Spain, Italy | Top 2 | 3rd–6th: two-legged semi-finals, then a one-match final |
  | Germany, France | Top 2 | Tier 1's 16th v tier 2's 3rd, over two legs |

  Reserve sides (Real Sociedad B and the like) can never go up.
- **Leagues that split** (each league's 2026-27 rules): after the regular phase the table is cut into groups, each plays its own round robin, and nobody finishes above a club in a higher group, whatever the points. The groups' fixtures are made the day the regular phase ends.

  | League | Regular phase | After the split |
  |---|---|---|
  | Scotland, Switzerland | 33 rounds (three times round) | top six and bottom six, once each (38 games) |
  | Austria, Denmark | 22 rounds | two groups of six, home and away (32 games) |
  | Greece | 26 rounds | 1st–4th and 5th–8th home and away (32 games), 9th–14th home and away (36) |
  | Czechia | 30 rounds | 1st–6th and 11th–16th once each (35 games); 7th–10th keep their places |

  - Points carry over in full, except Greece's 5th–8th, who start with half, rounded up. Austria halved everyone's points from 2018-19 to 2025-26; its clubs voted to stop from 2026-27.
  - Single-leg games are at home to the club with fewer home games so far, the higher-placed on a tie.
  - Not in the game: the play-offs for a Conference League place (Austria's 4th v 7th, then 3rd; Denmark's 4th v 7th) and Czechia's 7th–10th knockout, which is for prize money. The places go to the finishing positions.
- **Table tie-breaks:**
  - Spain, Italy, Greece and Czechia: head-to-head first.
  - Everyone else: goal difference, then goals scored.
  - Points deductions from the financial rules or real-world news are applied to the table.
- **Cups:** each country's cup includes every club in its leagues (the KNVB Cup, Taça de Portugal, Turkish Cup and Belgian Cup too).
  - Every tie is one match, and a draw goes straight to penalties.
  - The lower-division club plays at home.
  - The strongest clubs get byes when the numbers are uneven.
- **European competitions:** the Champions League, Europa League and Conference League, 36 clubs each.
  - **League phase:** 8 games each (6 in the Conference League), half at home, against clubs drawn from pots by standing. A club never meets one from its own country, nor more than two from any one country.
  - **Knockouts:** the top 8 go into the round of 16. 9th to 24th play two-legged play-offs (9th v 24th, 10th v 23rd...), the lower-placed club at home first. The bracket is fixed from then on: 1st meets the winner of 16th v 17th, and 1st and 2nd can only meet in the final. Ties are two legs up to the semi-finals; the final is one match.
  - **Days:** the Champions League on Tuesday and Wednesday, the other two on Thursday. The finals come after the leagues end: the Europa League's, then the Conference League's a week later, then the Champions League's on a Saturday.
  - **Who qualifies:**

    | Country | Champions League | Europa League | Conference League |
    |---|---|---|---|
    | England, Spain, Italy, Germany | 1st–4th | 5th | 6th |
    | France | 1st–3rd | 4th | 5th |
    | Netherlands, Portugal | 1st–2nd | 3rd | 4th |
    | Belgium, Turkey | 1st | 2nd | 3rd |

    Each cup winner also gets a Europa League place (if he's already in, it goes down the table). The Champions League and Europa League winners play next season's Champions League, and the Conference League winners the Europa League.
  - **Qualifying** (the seven smaller countries, from the 2026 association ranking and UEFA's 2024-27 access list): most of their places are in qualifying, which the game settles by strength rather than playing it.

    | Country | Champions League | Europa League | Conference League |
    |---|---|---|---|
    | Czechia | 1st (league phase); 2nd qualifying | 3rd; cup winner (play-off round) | 4th |
    | Greece | 1st (play-off round), 2nd | 3rd; cup winner (play-off round) | 4th |
    | Denmark, Norway | 1st (play-off round), 2nd | cup winner (3rd qualifying round) | 3rd, 4th |
    | Switzerland, Austria, Scotland | 1st | cup winner (1st qualifying round) | 2nd, 3rd |

    - The qualifiers join the clubs from outside the game in one race for the places left, by standing plus a season's form, with a head start for entering late: +4 for the play-off round, +2 for the third qualifying round, −2 for the first.
    - A club that falls short drops to the next competition down, as the losers of real qualifying rounds do.
    - At most two clubs from one country, as for the clubs from outside the game.
    - Norway's places come from the season that ended in December, and its cup (autumn to spring since 2025-26) from the final in May.
  - **Clubs from other countries:** the other places go to real clubs from outside the game's leagues (Crvena zvezda, Ferencváros, Dinamo Zagreb...), the ones in this season's real draw.
    - They have their real squads (about 900 players at 28 clubs; there were 51 clubs until seven more top flights became playable leagues), rated like everyone else's: market value, FotMob's ratings in their own league, and European nights. Each country's clubs are then set at the strength ClubElo gives them (the same line from ClubElo to squad level that the game's top flights follow). Shakhtar and Sabah, whose squad pages list nobody, are made from their players in this season's European stats.
    - A squad that drops below 22 players is filled up at its level in the summer.
    - At most two from one country enter a competition.
    - Their players can be signed. They don't buy, and they play no league.
  - **Super Cup:** in August, last season's Champions League winners against the Europa League winners, one match. In 2026 it is PSG v Aston Villa.
- **When they start:** the first season uses the real European draw and UEFA's dates.
  - A Start of Season save plays everything from the first matchday.
  - A Live save starts in December. It picks up the real league phase with the real results so far, and joins the cups from the next season.
  - **Fixed:** European nights go on the Wednesdays when no league plays a full round (5 or more games) from Tuesday to Thursday and no international window is a day away. A single rescheduled top-flight game in such a week moves out of the way. Before, in saves started in the browser, those odd games and the international windows left too few free weeks, and the European competitions were never created.
- **Finding them:** one Competition dropdown on the Table and Cups pages lists the leagues (grouped by country, in alphabetical order), this season's cups, the European competitions and play-offs. Competitions not running yet are shown as "From next season".

## 3. How a match is decided

- **The match engine plays every pass, dribble, cross, shot and foul** from a seeded random roll, so the same save replays the same way.
- **What a player on the ball does (new): learned from real matches.** Whether he passes short or long, plays a through ball, takes his man on, crosses or shoots comes from a model learned from 1.9 million real decisions (StatsBomb's free event data, 1,998 matches), by where he is, his position, how close the nearest opponent is and the score. His attributes and the team's tactics then lean it.
  - On matches it never saw it predicts the real choice far better than the old fixed table (log-loss 0.50 against 0.81; shot or not, AUC 0.98), and holds up on a second data set (Wyscout, 1.7 million decisions: 0.70 against 0.90).
  - **Who he passes to** comes from a second model, learned from 164,000 passes with every player's position (StatsBomb 360 frames): it picks the real target half the time (the old rule 19%, the nearest team-mate 40%).
  - **Around it, measured on the same data:** players carry the ball a few metres before 64% of their decisions; a pass into the box gets through about half as often as elsewhere (real non-cross passes into the box: 37%); defenders pick up attackers in the box 2.3 m goal-side (the real median); the winger on the ball's side holds the touchline and the full-back overlaps, so crosses come from near the byline.

    | Per team a match | Real | Engine |
    |---|---|---|
    | Shots from outside the box | 44% | 47% |
    | Touches in the box that are shots | 34% | 33% |
    | Crosses in open play | 11 | 8 |
    | Penalties (a match) | 0.27 | 0.25 |

  - **Who shoots (new, fixed):** strikers took about 55% of a side's shots, so top scorers reached 40 to 48 goals. Now:
    - a striker comes short to link play 40% of the time instead of always standing on the last line, and midfielders and the far winger make more runs into the box;
    - a ball into the striker in the box is picked half as often as the space suggests (centre-backs live on him; real strikers get 28% of a side's box touches, the engine gave him 56%);
    - in the box each position shoots at its own real rate against the model's average (striker 0.55, central and holding midfield 1.2, attacking midfield 1.05, wide players 1.3), and a striker outside the box lays it off more than he shoots (0.4);
    - a player's shot weight falls a bit more with each shot he has already had (0.6, was 0.45), and centre-backs are picked a little less often at corners (1.3, was 1.8).
    - Real shares of all shots (StatsBomb): strikers 27%, central midfield 11%, holding midfield 11%, each winger about 10%, attacking midfield 9%, centre-backs 4%. In a 4-3-3 the lone striker now takes 37% (was about 55%), the two central midfielders 21%, each winger 14%, centre-backs 6%.
    - A season: 2.48 goals a match (home 40.8%, draw 27.0%, away 32.2%); the leagues' top scorers 23 to 37 goals (Gyökeres 37, Demirović 33, Bardeli 32), nearly all strikers. All 16 match targets still pass (1,000 matches).
  - **Goals spread round the team (new).** A team's top scorer still took 35 to 40% of its league goals in a season (real: about 30%). The No. 10 shot about 5 times a game, mostly from distance (a real one about 2.5); wingers and centre-backs shot too little. Now:
    - the No. 10 runs into the box less than central midfielders (0.5, was 0.75), shoots less there (0.6, was 1.05) and much less from outside it (0.25);
    - wingers and wide midfielders shoot more (1.8 in the box, 1.3 outside), central midfielders a little less from distance (0.8), and centre-backs are picked more at corners (3, was 1.3);
    - a side's main scorer is marked closer (each shot he has had cuts his next shot's weight by 1.2, was 0.6), and a ball to the striker in the box is picked a little less (0.4, was 0.5); shots overall are weighted up (1.45, was 1.12) to keep the total.
    - A season: the top scorer's share of club goals in the top five leagues is 34 to 37% (was 35 to 40%). The best-XI check (`scripts/real-calibration.ts`) still reads 42%: there the same XI plays every game, so the top scorer gets about 90% of the minutes (real: about 79%).
- **The better side wins more (new).** A side 8 points better (synthetic squads) won 45% of games; real sides with an 8 to 11 point gap win about 70%. Quality now counts a bit more: the attribute spread 0.72 (was 0.69), passing and defending per point 0.0035 (was 0.0025), vision 0.003 (was 0.0022), take-ons 15 points a step (was 16), passes into the box get through 0.65 (was 0.55), the side in front eases off less (0.01, was 0.03) and home advantage is 5% (was 4.5%).
  - The +8 side now wins 49%. With real squads the better side wins 38 / 50 / 63 / 74% for gaps of 0-3 / 4-7 / 8-11 / 12+ (was 37 / 47 / 57 / 72). Pushed harder (spread 0.8, passing 0.006) the champions improved further, but the weakest promoted sides finished on 2 to 6 points (real last place: 15 to 30), so it stops here.
  - A season: 2.56 goals a match (home 43.3%, draw 25.0%, away 31.7%), the top five leagues 2.5 to 2.8 (Premier League 2.46 to 2.73 over three runs, was 2.30); top scorers 27 to 34; strong squads win the leagues rather than mid-table ones (the old engine let Levante, rated 73, win LaLiga).
  - Known: most last places land on 15 to 30 points, but the weakest promoted squads can sink below (Paderborn, rated 66 against a league of about 77, took 6 to 16 in three runs; the old engine gave them 14).
- **Each club plays its own way (new).** A computer club's style measured from its real games (how much of the ball it keeps, how direct it is and how high it presses; `pipeline/manager_ratings.py`, 0 to 1) tilts its choices on top of its tactics: a possession side holds the ball and passes short more, a direct one goes long and in behind more, a pressing side puts more pressure on the ball in your half and its nearest man closes down harder. Your club plays only as you set it.
  - Checked against the real numbers of 363 clubs over a season, rank inside each league: possession 0.60 (0.50 without styles), share of long passes 0.65 (0.56), ball wins in the final third 0.50 (0.45). The engine's possession spread is close to real (0.90 engine points per real point).
- **A player's strength on the day is his attributes multiplied by:**

  | Factor | Effect |
  |---|---|
  | Condition | Tired players are up to 20% weaker |
  | Morale | ±3% |
  | Home side | +5% |
  | Playing on injured | −15% |
  | The score (new) | The side in front −3%, the side behind +3%: a leading side eases off and the other pushes |
  | Hidden form | See section 4 |

  The gaps between players are then narrowed (×0.72), so the better team doesn't win every time.
- **Calibrated to real football:**
  - 2.3 to 2.9 goals a game. A full simulated season averages 2.63 (real top leagues about 2.6 to 2.8).
  - Home, draw and away results 42%, 28% and 29% in a simulated season (real about 45%, 25% and 30%).
  - **Team shape, measured against real tracking data** (SkillCorner's open A-League matches, every player's position ten times a second). The engine's teams used to stretch 53 m from back to front without the ball; now, as in the real matches:

    | Shape (metres) | Real | Engine |
    |---|---|---|
    | Back to front, defending | 29 | 32 |
    | Width, defending | 34 | 35 |
    | Back four to the next line | 12 | 15 |
    | Back to front, attacking | 34 | 40 |
    | Width, attacking | 43 | 44 |

    In possession the forwards still spread out as the ball nears the box, and the man closing the ball down pulls a little less far out of the shape.
  - 12 to 14 shots per team.
  - About 4 yellow cards a game.
- **Computer clubs** pick their best eleven for the formation, discounted for tiredness, and change tactics by reputation.
  - The top quarter of each league attack and press high.
  - The bottom tenth sit deep.
  - Everyone else plays balanced.
- **Managers set up for the opponent (new):** a computer club's manager adapts to who he plays, but it depends on him. Your tactics are never touched.
  - **Pragmatism:** each manager has his own, fixed for his career, from 0.25 to 0.85. An idealist who wants the ball and presses high has less, and one below 0.25 plays his way whoever he meets.
  - **Before the match:** he compares the two elevens (each player rated in his slot), counting 2 points for playing at home. When the other side is clearly stronger he sits deep, and when it is clearly weaker he goes on the attack. The more pragmatic he is, the smaller the gap it takes: 8 points for a man of 0.5, about 6 for 0.85. When the gap is 4 points more than that, an underdog also drops his press.
  - **During the match:** two goals down from the hour, or one down from the 85th minute, he pushes on and presses higher. A pragmatic manager (0.7 or more) sits on a one-goal lead from the 80th minute. Two up, an attacking side eases off to balanced. If the score changes back, he goes back to his plan.
  - **Kept light on purpose:** with every side chasing from the hour, a season had about 2.5 more draws in a hundred and favourites ran up scores on the sides chasing them (one striker scored 54).
- **Formations are balanced (new):** no shape is worth points on its own any more. Each keeps its character: the more attacking it is, the more chances it makes and gives away.
  - **The problem:** how the engine moves each position made some shapes simply better. Those with an attacking midfielder made far more chances, while a 4-4-2's or 4-5-1's wide midfielders hardly got forward. Against an equal 4-3-3, a 4-2-3-1 took 1.84 points a game and a 4-5-1 took 1.04.
  - **Wide midfielders now push on:** once the ball is in the final third they move like wingers. The near one holds the touchline ahead of the ball, and the far one comes in to the far post.
  - **Measured corrections:** `scripts/calibrate-formations.ts` plays every shape against sides using the shapes real managers use, in the shares they use them (4-2-3-1 36%, 3-4-3 20%, 4-3-3 12%, 4-4-2 11%...). It scales each shape's chances, and its opponents' chances, to its character. A 4-2-4 makes and gives away 12% more than average, a 5-4-1 12% fewer, and the rest sit in between.
  - **Result:** against that mix, every shape takes 1.21 to 1.49 points a game (the test's noise is about ±0.07). The 4-2-4 scores 1.20 and concedes 1.12; the 5-4-1 scores 0.88 and concedes 0.91.
  - **A season with the same seed:** 2.63 goals a game (was 2.62). Home, draw and away results were 42.4%, 28.4% and 29.3% (were 42.7%, 26.7% and 30.6%). The big five's top scorers had 19 to 30 goals. Every chance was scaled up 2.7% so real squads score as many goals as before; without it a season averaged 2.55.
- **Sitting deep and pushing on are real choices (new, for every side, yours included):** a defensive mentality, and even more so a low press, leave no space behind and crowd the box. Against such a side, passes into the final third and through balls get through less often, and open-play chances are worth less. An attacking side leaves room for the counter. The old engine gave a deep block no defensive gain, so it only conceded more.
  - **Measured over a season** (same seed, before and after): goals per game went from 2.56 to 2.62, and home, draw and away results from 43.3%, 25.0% and 31.7% to 42.7%, 26.7% and 30.6%. The top scorers in the big five leagues scored 26 to 31 goals, and the bottom sides finished on 24 to 36 points.
- **Substitutions:** tired players come off at 58, 68, 76 and 84 minutes, and a losing side adds an attacker.
  - Every side, yours included, makes at most 5 substitutions in at most 3 stoppages during play. Changes made together count as one stoppage, and half-time doesn't count. A player who comes off can't come back, and only named substitutes can come on.
  - Substitutes a club may name, from each competition's 2025/26 rules:

    | Competition | Substitutes |
    |---|---|
    | Premier League, Championship, Bundesliga, 2. Bundesliga, Ligue 1, Pro League, and the seven smaller leagues | 9 |
    | Süper Lig | 10 |
    | LaLiga, LaLiga2 (Spanish federation rules), Serie B, Eredivisie, Liga Portugal (from 2026/27), European competitions | 12 |
    | Serie A | 15 |
    | Ligue 2 | 7 |

    A domestic cup uses its country's top division; a play-off its second division.
- **Watching your match:** at 1× a match lasts about 5 minutes (2× about 3, 4× about 1½, 8× about 45 seconds, or skip to the end).
- **2D or 3D (new):** the match can be watched on the 2D board or in 3D, switched at any time with the 2D and 3D buttons. The 3D view uses the demos' stadium, players and movement, acting out each step of the engine: the man on the ball gets to it and plays it, passes run along the grass or go up in an arc, the man it's meant for runs to meet it, and everyone else heads for the spot the engine gives him. **New:** they move with the ball, pacing themselves to be on their new spots about when the ball arrives (a walk for a short shuffle, a jog or a run when play has moved on), instead of strolling there after it. Set pieces give players time to take their places (a wall, markers at corners, everyone outside the box for a penalty); shots end as the engine says (in the net, saved by a diving keeper, wide, blocked or off the post); a goal gets a celebration. In 3D the match runs at the pace of the movement: about 25 minutes at 1×, 3 at 8×.
  - **Cameras:** Broadcast, Tactical (high behind the side in possession), Behind the goal and Top down.
  - **The demo's look and movement (new):**
    - **Colours:** the demos ran on an older three.js that used colours as they came, giving pale, sunlit grass and soft kits; the newer three.js converted them and made the same grass darker and more saturated. The 3D view now turns those conversions off, so it looks like the demos. Shadows are long and soft.
    - **The ball at his feet:** whoever has the ball keeps it a step or two ahead in the direction he runs (further the faster he goes), so it follows his line and never swings round him as he turns; standing, it stays put. It is kicked from wherever it is, so it never jumps to the engine's rounded spot. A keeper who holds a save carries it at his chest until he kicks it.
    - **Passes go in straight lines (new):** the ball changes direction only when someone touches it (a kick, a save, a block, the post). A pass is played into the receiver's path: to the engine's spot if he can get there about when it does (how fast he gets going and his top speed, by his pace), otherwise to the point on his way that he can reach. Along the grass it slows as it rolls (leaving the boot at 1.5 times its average speed, arriving at half). If he still isn't there, it rolls on in the same line, slowing, and he runs onto it; if it stops first, whoever plays it next goes to fetch it. It never turns or slides towards anyone by itself.
    - A keeper's dive is timed in match time, so it stays in step with the shot at any speed and while paused.
    - Checked frame by frame over the first half hour of two matches: no turn between touches (the old view turned up to 109° mid-pass), no jumps (2 before), sharp swings round a dribbler in under 0.3% of frames (about 0.4% before), and about the same time to act out (8.3 minutes for 30, was 8.0).
    - **Closing down:** the nearest opponent goes to the man on the ball, about 2 m goal-side, running with him and facing the ball (jockeying). From more than 22 m away he only comes up to screen, about 6 m off. The man a dribbler takes on is the one closing him down. Nobody presses a keeper, and nobody presses at set pieces or stoppages.
    - **Moving:** a short shuffle is a brisk walk, not a stroll; backing off while facing the ball is a little slower; players lean into bends.
    - **The camera:** with the ball near the goal being attacked, the broadcast camera eases in up to 30% of the way, as the demos did for big moments.
    - The match plays out about as fast as before.
  - **The match screen (new):** the 2D/3D switch, the camera and a full-screen button sit at the top right of the pitch. Full screen works in both views, with the score and clock in a corner and the controls under the pitch; Esc leaves it.
    - The controls (play, speed, skip, subs, tactics) fit on one line. The picked speed and view are marked with a bar under them, never in the colour of an action button.
    - Beside the pitch: live stats (possession, shots, on target, xG, passes, corners, fouls, cards, each as a bar in the two kits), the commentary, and the line-ups with each player's rating so far. On a phone the three take turns as Feed, Stats and Line-ups tabs.
    - In 3D only one man is named: whoever has the ball, then, once it is played, the man it goes to.
  - **A setting per device:** the Save page's "Match view" tile sets which view and camera a match starts with, kept in this browser like the sound setting. Computers start in 3D, phones on the 2D board, and a browser that can't draw 3D always gets 2D. The 3D code loads only when a match is watched in 3D.
  - Big moments play slower: attacks in the box, crosses, through balls, shots and penalties run at 60% at 1× and at half speed otherwise. After a goal the picture holds for 2 seconds (1 second at 4× and 8×).
  - At 4× and 8× the commentary keeps only chances, cards, goals, injuries and substitutions.
  - Each dot shows the shirt number; keepers wear their own colour; the player on the ball is ringed and named; the ball leaves a short fading trail. Point at a dot (or tap it) for his name, position, rating so far and fitness.
  - **Before kick-off:** under the floodlights, a player in your kit (shirt, shorts in your other colour) volleys the ball, and it flies into the screen. Two bands in your colours sweep across to your crest, then the match. About 2½ seconds; a click skips it.
    - The player is the animation "Soccer player flying kick the ball" by Abdul Latif from LottieFiles (Lottie Simple License: free to use, no credit required), recoloured to your kit. It loads only when the intro opens.
  - The scoreboard stays in view under the top bar as you scroll.
  - **Whistles:** one at kick-off and the start of the second half, two at half time, three at full time. The sounds are made in the browser, with no audio files; the speaker button in the top bar turns them off.
  - **Spoken commentary (built, not in the game yet):** the match screen shows the written commentary only. The spoken version below is ready in `src/ui/commentary/` and `pipeline/commentary/` but not hooked into the match, and its recordings are kept off GitHub. When it is hooked in: two commentators talk over the matches you watch, in 2D and 3D and on phones. George calls the play and every name; Fable, the co-commentator, adds a word after big moments and in quiet spells. A crowd murmurs under it, swells when a chance is on, and roars at a goal.
    - **What they say:** about 300 recorded lines (`pipeline/commentary/phrases.json`), each moment with several, never the same one twice running. Goals are called for what they mean: the opener, an equaliser, back in front, a late winner, a comeback, a consolation, a header, one from distance, a penalty, an own goal, a brace, a hat-trick, then the scorer, the assist and the score. Saves, misses, the woodwork, cards, injuries, changes, corners, free kicks, offsides, time checks and the board for added time all have their lines.
    - **Names:** every player in the game, academy players too, has his name recorded the way British TV says it (Gyökeres "YUR-kuh-resh", Ødegaard "OH-deh-gard"). Official pronunciations from the Premier League and UEFA guides come first, then the British reading for English names, then the name's own language turned into the TV version (García "gar-SEE-a", not "gar-THEE-a"). A name takes the language most of the players carrying it speak, so Díaz is Spanish even when one Díaz is French. Every clip was put through speech recognition to catch garbled ones. The name is slotted into its line ("{name} with the finish!").
    - **Room to talk:** goals and red cards cut in; chances and cards wait their turn; the run of play (passes, long balls) is said only into silence, and a line that waited too long is dropped. At 2× the co-commentator speaks half as often; at 4× and 8× only goals, red cards, penalty misses, half time and full time are called. Pausing, opening Subs or Tactics, or skipping to the end stops them.
    - **On and off (when hooked in):** a Commentary button in the match controls and a Commentary tile on the Save page, per device; it needs the sound on.
    - **How it's made:** the voices are Kokoro 82M (bm_george and bm_fable), recorded ahead of time on a computer (`pipeline/commentary/generate.py`) which the game fetches before kick-off: every phrase in one file (about 2 MB, fetched once and kept by the browser for a week) and both squads' names, a few KB each. About 45 downloads for a first match.
  - **Full time:** the whistle and the final score show for about 3 seconds, then the match is saved and its report opens. "Skip to end" leads into the same. The report stays under Fixtures.
- **Out of position:** half the drop in a player's rating in a position reaches his play: a full-back at centre-back plays about 4% below himself, a defender in midfield about 12%, a keeper outfield about a third.
- **Your changes:** Subs (always open to you, suggestion or not) opens your formation on a pitch with the bench beside it. Tap a player and then another to swap them: two on the pitch change places, a substitute takes the place of the player tapped with him. Each player shows his rating in that spot (green in his own position, amber a little out of it, red well out of it) and his fitness, and the team's strength before and after. "Best positions" moves the chosen players to the spots that suit them. Nothing happens until you confirm; then every move is one change.
- **The assistant (your matches):** up to three suggestions, each with its reason. It reads only the match so far and never changes a result.
  - While the match plays, a new suggestion pops up over the pitch (two at most, each for 10 match minutes) without stopping it. "Substitute" pauses and opens the team screen with the suggested players marked; the change is yours to make or not. Tactics suggestions open the Tactics panel, with a button to apply.
  - **Injuries:** an injured player plays at 85%, so he is replaced first, a keeper with a keeper. The match pauses and opens the team screen when one of your players is hurt.
  - **Booked players** who are struggling or keep fouling.
  - **Tired players** in the second half: below 72% fitness, or 80% from the 75th minute. The reason states how far below his level he is playing.
  - **Duels:** a player whose man keeps getting past him (the worst tenth for being dribbled past, and beaten more often than he wins the ball).
  - **Struggling players** (live rating 5.7 or lower from the 55th minute) when the bench has someone at least as good. A player who is quiet going forward but winning his duels is doing his job and is not suggested.
  - **Tactics:** chasing the game (attacking, and an attacker for a defender), protecting a one-goal lead late on, and easing off a high press when the team tires.
  - **The Subs list** shows each player's live rating, fitness and a one-line note, such as "Tiring: 64% fitness", "Beaten 7 times by his man" or "Quiet going forward but winning his duels: keep him on".
  - **Formation:** change it mid-match on the team screen (the players move to their best spots in the new shape, then make your swaps and substitutions; it all happens when you confirm and costs no substitution) or in Tactics (straight away). Mentality, pressing, tempo and width change in Tactics.
  - **The match report** rates every player who played: the starters (with the minute a substituted player went off) and then the substitutes, with the minute each came on.

### Player tendencies and the 3D match demos (the 3D view is in the game; the tendencies and the demos' own simulator are not in the engine)

- **Every player with league minutes has tendencies** (`demo/player-tendencies.json`, about 7,900 players): how often he shoots, takes men on, creates, passes long, breaks lines, tackles, intercepts, presses, fouls and sprints, and how far out he shoots from. Each is a percentile against his position group in his league, from this season's FotMob numbers (last season's when he has few minutes).
- **Shooting range** comes from how little xG his shots carry: Valverde's are worth about 0.05 each, from distance; a poacher's about 0.2.
- **Tendencies say how often; ratings say how well.** In the demos pace sets speed, passing and vision set misplaced and cut-out passes, dribbling against tackling settles take-ons, finishing (long shots from outside the box) and goalkeeping settle shots, crossing and aerial settle crosses and headers.
  - **Misplaced passes** come mostly from pressure: an opponent within a couple of steps makes one far likelier, and in space a good passer rarely gets one wrong. A misplaced pass still goes roughly where it was meant, overhit, underhit or a little wide, and goes out only if it really crosses a line. After refitting, passes are completed at the real rates (United 83% against 84%, City 86% against 88%, Madrid 89% against 90%, Barcelona 91% against 91%).
- **Two demos** (`demo/`): Manchester United v Manchester City and Real Madrid v Barcelona, each side with its real style, formation and XI, in 3D with a full-screen view. `python demo/build.py` builds them.
- **Each side's best XI** for its formation, picked by the game's own position ratings (a player is placed where he rates highest, his main position first).
- **A full match:** 90 minutes, added time shown on the board (1 to 5 minutes before half time, 3 to 10 after it, more with goals, substitutions and injuries), half time, and the sides change ends. The match waits for the viewer at kick-off, half time (score, xG, shots and a button to start the second half) and full time (a button to play again). It takes about 15 minutes at normal speed: the minutes are squeezed, but the match totals (shots, take-ons, throw-ins, goals) are a real game's.
- **Dead balls:**
  - **Set pieces:** the taker walks to the ball, and corners are aimed at the best headers.
  - **Cleared crosses and blocked shots:** a cleared cross goes behind for a corner, out for a throw, or drops for a second ball. A blocked shot deflects off the blocker.
  - **Penalties:** a foul in the box gives one (defenders are careful there, so about one every seven matches a side). The side's best finisher takes it from the spot against the keeper on his line, with everyone else outside the box and the arc, behind the ball, until it's taken.
  - **Losing the ball:** while it's out of play, the side that lost it gets back into shape at once; only its furthest man forward may stay up.
  - **Throw-ins:** the ball goes out from misplaced passes, flank tackles, long balls headed away, clearances under pressure and wingers shepherded out (about 10 to 15 a side). The full-back takes the throw (often the winger high up the pitch), and two team-mates come short for it.
- **Keepers** set themselves on the line of the shot, then dive at the height of the ball as it arrives.
- **Passing:**
  - a pass is accurate when a team-mate gets it, as Opta counts it, and every player's accuracy (keepers included) is fitted to his real pass success;
  - long balls get riskier with distance (about half of 50 m kicks find a man);
  - about 1 cross in 4 finds a team-mate;
  - passes up to 34 m are driven along the grass, and only longer balls go up in an arc.
- **Big moments:** play slows to about 0.4× for big chances (shots worth about 0.3 xG or more, as Opta counts them, about 4 to 5 a match in real games) and for every goal, and the camera eases in. After a goal, the last six seconds replay at half speed from behind the goal, under a Replay banner at the top with a Skip button (the GOAL sign clears as the replay starts; replays can be turned off). This happens at 1× and 2× only, and changes only the watching, never the match.
- **Match day, as on the website:** the demo takes the website engine's own numbers (`demo/engine-numbers.ts`), so both work the same way.
  - **Home advantage:** the home side's ratings are 4.5% higher (the engine now uses 5%; the demos pick it up when rebuilt). Its chances are fitted about 9% above its level and the away side's 9% below (home sides make about a fifth more in real leagues).
  - **Form:** each side's last five real league results set its morale (+3 a win, -3 a defeat, from 65, as on the website). Morale moves ratings by up to 3%. Shown on the kick-off card.
  - **The manager's way:** his style measured from real games (possession, pressing, directness) is blended half and half with the club's numbers this season. His tactics as the website sets them (high, medium or low press; fast, normal or slow tempo) set how quickly the ball moves and how fast legs tire.
  - **The score:** a side in front eases off and a side behind pushes (3% either way), and late on a lead sits deeper.
  - **Tiredness:** condition falls every minute (less for high stamina, more for pressing and a fast tempo), and ratings fall with it.
  - **Substitutions:** nine on the bench, picked as the website picks them. Tired players come off at 58, 68, 76 and 84 minutes (two at a time at most), up to five in three stoppages, always when the ball is dead. The substitute comes on from the touchline at halfway.
  - **Fouls and cards:** fouls come from tackles and from pressing (tugs, clips and pushes). Each side is fitted to its real fouls a match (about 10), and books at its real cards per foul (1.4 times as likely in the box, a fifth as likely once on a yellow). A second yellow, or rarely a straight red, sends a man off, and his side plays on with ten.
  - **Injuries:** contact injuries in tackles and fouls, and muscle injuries that come more as a player tires. Each player's risk comes from his real medical record and his age. The injury and its length come from the website's catalogue of real injuries; minor knocks are often played through. A man down stops play, comes off if a change is left, and his side restarts with the ball.
  - **Saves:** about three in ten are tipped behind for a corner and some are parried back into the box, where a follow-up comes with the keeper still on the floor; the rest are held. About 6% of misses hit the woodwork and stay in play.
  - **Headers** are counted apart from shots with the foot (in real football about 1 goal in 7 is a header).
  - **Under the score:** goals, cards, substitutions and injuries are listed with the minute. The live stats add yellow and red cards, headed shots and saves.
- **The players look like footballers:** they are drawn from shapes in code, with no models to install.
  - Shaped bodies: chest, thighs and calves swell and taper, and the joints are rounded.
  - Kits: name and number on the back, collar, cuffs and sock bands.
  - Movement: strides match the ground covered, so feet don't slide; players lean into turns and the head follows the ball. They have poses for kicking, heading, throwing, sliding, falling and diving.
  - Speed: players build up speed (about 6 m/s² off the mark, less once they are flying) and pull up before their spot instead of starting and stopping at full pace. Passes are played to where the runner will really be when the ball gets there.
  - Pace: going about their job in the shape, players walk or jog, faster the further they have to go, and only run for the ball, a run in behind, a press or getting back. The shape follows the ball about a second behind, as real teams do, instead of snapping to it.
- **Off the ball, as a team:**
  - **One back line:** without the ball the back four holds one line. It steps up together when the ball goes back or the man on it is closed down, drops a few yards when he has time to play it in behind, and stays goal-side of the ball. The midfield and forwards sit a set distance in front, so the side defends as one block. Players caught upfield run back into it.
  - **Marking** only starts near the box; further out the line holds its zone instead of following strikers who drop off.
  - **Pressing traps:** by the touchline a pressing side sends three: one comes from inside to show the man down the line, one shuts off the line, one cuts out the pass back inside.
  - **Overlaps:** with the ball out wide in the other half, the full-back bends round the outside of his winger about half the time, and the winger comes inside.
  - **Checked against real tracking data** (SkillCorner's open A-League matches, every player ten times a second). United v City, before and after:

    | | Real | Before | Now |
    |---|---|---|---|
    | Average speed (m/s) | 2.0 | 4.1 | 2.4 |
    | Time above 5.5 m/s | 3% | 31% | 8% |
    | Back to front, defending (m) | 29 | 37 | 31 |
    | Back four to the next line (m) | 12 | 18 | 15 |
    | Back to front, attacking (m) | 34 | 47 | 38 |
    | Width, attacking (m) | 43 | | 44 |
- **The ground:**
  - filmic lighting with a warm key light and a cool fill;
  - grass with mowing stripes, texture and worn goalmouths;
  - a soft shadow under each player;
  - a panelled ball that spins as it rolls;
  - advertising boards and floodlight towers.
- **Calibrated to the real players** (`npx tsx demo/calibrate.ts`):
  - each starter's shots and take-ons per match aim at his real per-90 numbers;
  - his share of his side's passes and tackles aims at his real share;
  - each side's patience on the ball aims at its real possession against that opponent (possession counted as a share of the passes, as Opta does);
  - each side's defending aims at the xG it really gives up against that opponent (the average of what the opponent creates and what the side concedes), so the scores come out at a real level. It changes the chances a side allows in and around the box; a shot from distance stays about what its distance makes it (at most 1.3 times), so a side fitted to give up more doesn't hand out long-range goals.
- **Long shots (new):** players shoot from outside the box by their real range and long-shot rating, less and less from beyond about 22 m and almost never from 34 m. About a third of a lane's defenders get in the way: 12 to 13% of long shots are blocked. Measured over 20 matches each: shots from outside the box United v City 48%, Madrid v Barcelona 30% (real top leagues about 40%), long-shot goals 0.3 to 0.4 a match (about 1 goal in 10), each long shot worth about 0.04 xG. Before this, 69% of shots were from outside the box, 17 a match from 30 m or more, and a long shot scored about once a match.
- **Where it stands:** possession (United 47.5% v City, real level 46.7%; Madrid 43.1% v Barcelona, real level 43.0%), chances (1.5 to 2.0 xG a side, real 1.6 to 1.9), shots (10 to 15 a side), pass accuracy and strikers' shots match. Headers are too rare (about 1 goal in 20, real 1 in 7).

## 4. How tables come out: strength, luck and recruitment

The table mostly follows squad strength, but not exactly. In real football (2012/13 to 2025/26):
- A club finished 8 or more places above its squad-value rank in 4.6% of seasons, and 8 or more below it in 5.1%. Examples: Leicester 2015/16 and Sunderland 2025/26 one way; Tottenham and Manchester United 2024/25 the other.

Three hidden things recreate that in the game:

- **Settling in.** Every signing gets a hidden "fit" at his new club for the rest of the season, worth about ±7% in matches.
  - Half of it is shared by the club's whole window, so a window as a whole can go well or badly.
  - The player page reveals it after 5 appearances: "hit the ground running", "struggling to settle", and so on.
  - **New:** next summer a hit is rated up and a flop down (the fit × 20 overall points, so a +7% hit gains about 1.4). A sharp window therefore leaves a better squad behind, not just a good season.
- **Spirit.** A smaller swing for the whole club each season (about ±1.5%, since the manager now carries part of it): the dressing room, luck.
- **Recruitment quality.** A hidden, slowly drifting trait for every computer club.
  - It tilts every window and the club's spirit.
  - It starts from each club's real record of finishing above or below its squad value over 2021/22 to 2025/26. Rayo, Fulham, Bournemouth and Brighton get the most from their money; Wolfsburg, Tottenham, Sevilla, Chelsea and Manchester United the least.
  - 70% of it carries over each year, so a good spell can last a few seasons and then fade as staff and owners change.
  - The user's club has none: the user makes its signings.

**Club cycles** follow from this plus money:
- **Over-achievers:** finishing higher brings prize money and reputation, so budgets grow. A recruiting club keeps its edge for a while, as Brighton and Villa have.
- **Boom then bust:** a one-off over-achiever usually falls back. Its star players are bought by bigger clubs, it has raised wages to match its new level, and sometimes the owners have overspent to chase it.
- **Struggling giants:** a big club with poor recruitment keeps buying but doesn't get its money's worth.

How the game compares with the real record is in the [Club Cycles and Financial Rules Report](Club%20Cycles%20and%20Financial%20Rules%20Report.md).

Weekly news picks out the season's surprises, for example "X's recruitment is paying off: 4th in the Premier League" or "X in a relegation battle: questions over the club's signings".

## 5. Transfers

**Searching for players (Transfers → Search players).** The first thing on Transfers, unless a bid for one of your players is waiting.
- Eight tiles, one per filter: player name, position (type it, or click a spot on the little pitch), nationality, transfer status, age, league, club (pick a league first) and price & level (up to a value in millions or within your transfer budget, and a lowest rating).
- No dropdowns: position, nationality, transfer status, league and club step with arrows like the club select screen (or the keyboard's left and right). Typing jumps straight to a match ("fra" finds France, "cb" Centre-back): up and down for the next match, Enter picks. Ages, price and rating are numbers.
- Sorting (rating, potential, youngest, value) and Done deals (your league, all leagues, your club) are buttons.
- **New, the order:** by default fit for your tactics comes first (in its steps: Ideal, Good, OK, Poor, Bad), then rating, potential and value. Price & level also takes a lowest potential and a lowest fit.
- **New, positions:** a search for a position (or a group) finds his main-position players first, then those who also play there, tagged "Also plays here" with their rating in that position. "Also" means a position he is listed in, or one in his own group (defence, midfield, attack) where he is rated within 2 of his best. "Main position only" leaves the others out. The Scout page's filters add lowest rating, potential and fit and the same order.
- **New, two steps:** the position is picked in two steps, like league then club: a group (goalkeepers, defenders, midfielders, forwards), then, if wanted, the exact spot in it. The Scout page has the same two steps, counts other positions the same way (tagged "Also plays here", after the main-position players, with "Main position only"), and so does its typed search ("right back" finds those who also play there). A common position keeps a quarter of the scout's 600 places for those who also play there; results show 60 at a time with Show more.
- **"Best at" (new):** the scout's reason names a player's two best skills among those that matter in his position (those that count towards its rating), with a small nudge for ones that stand out among his group. It used to pick whatever was most unusual for his group, so a winger got "tackling (77)" ahead of his dribbling and a keeper "finishing (29)". Now Yamal is best at dribbling and crossing, Haaland at finishing and strength, Courtois at goalkeeping.
- A player's name opens a **quick view** from the side: his card in his club's colours (rating, potential, positions, six headline numbers), value, asking price, wage demand, the scout's price, and Buy, Loan, Shortlist and Full profile. The ☆ shortlists without opening anything.

**Transfers tabs:** Search players · Shortlist · Recommended · Negotiations (bids for your players, your talks, your loan requests, loans) · Done deals. The tab is in the address, so Back returns to it.
- **New:** Negotiations has its own tabs: All, Transfers, Loans and Contract renewals, each with a count.
- **Shortlist:** your targets with value, asking price, contract end and where your talks stand, each with **Buy** and **Loan**. Loan is greyed out, with the reason, when his club won't lend him.
- **Buy, Loan and Renew screens** (one per player, new: one layout for all three): a strip on top with who he is, the numbers the talks turn on (their price or his wage, the scout's estimate) and the tension; the talks as a chat across the middle, newest at the bottom, with the offer form as the reply box under it; at the side your transfer budget and wage room before and after, and your players at his position with him slotted in (below everything on a phone). Steps: fee, personal terms, signed (a free agent only has the terms; a loan has its terms, then agreed; a renewal its new terms, then signed). A player's page has a short Transfer box with Buy and Loan, or for your own player Renew his contract; Contracts and Negotiations open the same screen.
- The tile you are in fills with your club's colour; a tile in use has a square by its title and a Clear link. Below the tiles, a live count of who matches; Search opens the list.
- Transfer status: transfer listed, loan listed, wants to leave, contract ending this season, or free agents.
- The search covers every player outside your club except those out on loan. Results come best first (or by potential, youngest or value), 50 at a time, with what his club would ask from you and what he wants to earn.
- Each filter shows as a chip above the results; click one to drop it. The search stays as you left it when you open a player and come back. Esc goes back to the tiles.
- Flags are from flag-icons (MIT licence); league logos load from the same image source as the club badges.

**The chief scout's recommendations (Transfers → Recommended).** The scout reads your squad against your formation, unit by unit (keepers, centre-backs, full-backs, central midfield, attacking midfield, wingers, strikers), and lists up to four needs with their reasons:
- **Depth:** fit players for each place, with cover (three keepers). Players out for six weeks or more don't count.
- **Quality:** the weakest starter in a unit against the team's level, judged against what is normal for that unit across all clubs.
- **How the team is playing:** goals conceded or scored in the worst 40% of the league, and outfield starters whose average match rating this season is 0.4 or more below the team's (5+ games).
- **What's coming:** starters aged 31 or over (keepers 34), contracts ending this summer, loanees, and players who are listed or want out.
- **Cover, place by place** (below): a place in your team only one player can fill, a backup far weaker than the starter, or a young squad without old heads.

A young starter who is still improving (23 or under, 3+ points of growth left, and a point better than a year ago) is backed, not replaced: the scout says so and looks at the units around him instead. Goals conceded behind a young keeper count against the defence in front of him. Once his progress stalls, he counts as a weakness like anyone else.

For each need it suggests up to four players who would help and whom you can afford. The selling club's asking price must fit your transfer budget, and his wage demand your wage room. Nobody whom the registration rules, the selling club or the player himself would block is suggested. Suggestions are ranked by what each player adds, his growth if he is young, his age and his cost against your budget. A successor need looks for players aged 24 or under who can grow into the role. It always names someone. Players who would help but cost more than you have (up to four times the budget, or the budget plus €25M) are listed as "worth stretching for", with how far over they are: sell first, or offer instalments. Players not for sale now whose contracts end within a year are listed to watch: cheaper next window, free after.

**Who sells.** A club sells when the player isn't needed, not just because someone bids:
- **Fringe players** (outside the best 11 and not a regular) can go to anyone who pays.
- **Clubs are compared by pull**, not just this season's reputation: pull is 60% reputation and 40% prestige (section 8). Manchester United in a bad spell still out-draws a club with a better season and no history.
- **First-team players** (a regular last season, a starter, or in the best 11) normally go to a bigger club. For the club's best three players the buyer needs 4 more pull, or 7 more if the seller is in the European places; for other starters, 1 more (3 in Europe). An academy graduate who starts needs a buyer 10 bigger.
- **An offer the club respects.** A buyer a little short of that (up to 3 points for the best three, 4 for other starters) can still get the player, but pays 6% more per point short, and only in seasons when the club is willing to listen to offers for him (half of them, rolled once per player per season). This is how a Morgan Rogers goes from Villa to Chelsea.
- **Prime stars at the great clubs stay.** At a club with pull 82 or more (about the ten biggest), one of the best three players aged 29 or under goes only to a club 7 or more bigger, and only if he's ambitious. Stars at clubs without that standing, even ones that just finished high, are the ones that move.
- **A star at a European club** pushes for the move only if he's ambitious (ambition 10 or more out of 20).
- **A new signing** isn't sold within a year (six months for fringe players). The exception: in January, a summer signing in outstanding form (top 5% of his league and position by average match rating, 10+ games) can go to a clearly bigger club.
- **Your own bids go further.** Computer clubs keep the rules above. For your bids:
  - A club always hears a respectable offer. You can be up to 6 points short for its best three players and 10 for other starters, at 6% more per point short.
  - A good squad player the club would rather keep costs 20% more.
  - A good player signed over six months ago costs 30% more.
  - **January (new):** a club that won't discuss a player mid-season still hears you, for 25% more (40% more for a top-four side's regular), and you can be short of the size it wants as above, at 6% more per point. A top-four side's three best players still stay, bar the rare sale to an elite club. So a replacement mid-season is possible, but dear.
  - This summer's signings, prime stars at the great clubs and rivals are as strict as for anyone.

Players can also be:
- **transfer-listed:** the club wants him gone;
- **loan-listed:** the club wants him playing elsewhere;
- **unsettled or requesting a move:** the player wants out.

**Who clubs list.** Computer clubs make their lists when a save starts and again each time a window opens (your club never lists anyone itself):
- **Playing time is the main sign.** His share of the league minutes his club played while he was fit. In a Live save, this season's minutes; at the start of a season, last season's at the same club (this season's take over after 8 games). A player who joined during last season is judged on the games after he arrived. Clubs whose minutes we don't have (promoted from outside the game's leagues) are judged on ratings alone.
- **Fringe:** under 30% of the minutes and behind the starters and first cover at his position, or under 12% whatever his rating (not the reserve keeper). Regulars (half the minutes or more) are never listed for squad reasons, and injured players aren't judged.
- **Loan or sale:** 21 or under, or a 23-or-under prospect: loan list (by the league's loan habit; 85% if he barely plays). Older and under 30 with a year or more left after this season: loan list ("Not in the manager's plans"). Otherwise transfer list. Each club lists a handful a window: up to 6 for loan in summer (more in England and Italy, fewer in France), 3 in January; up to 4 for sale (3 in January).
- **Contract running out:** a non-regular 22 or older in his last year is listed 45% of the time in summer; in January, with six months left, 55% (first-team players are kept mid-season).
- **Why:** of the players really loaned out in summer 2026 (478, from their careers), 40% were 21 or under and 39% 24 or older, as CIES finds worldwide; three in four who'd played for their club had under half its minutes. Put back at their clubs, the rules list 56% of them; most of the rest were regulars, moved for reasons minutes can't show.

**Rivals** almost never deal with each other. Whether a sale between rivals can happen at all is rolled once per player per season:

| Rivalry | Examples | Chance |
|---|---|---|
| Fiercest | Real Madrid–Barcelona, United–Liverpool, Roma–Lazio | 3% |
| Rare and controversial | United–City, Real–Atlético | 12% |
| Local | Other local rivalries | 35% |

The seven smaller leagues have their fiercest pairs too (the Old Firm, the Vienna derby, the Prague derby, Olympiacos–Panathinaikos, Copenhagen–Brøndby, Rosenborg–Molde...), 11 to 13 a league; they count as derbies for the fans, the board and the press.

Moves like Figo's are once in a generation.

**January is different.** Matched to real January sales, 2012 to 2026:
- Clubs discuss only about 30% of their first-team players mid-season.
- The top four almost never sell a regular, except a rare star sale to an elite club.
- Clubs in the relegation places sell about three times as often.
- A regular with six months left on his deal may be cashed in.
- A top-flight club 6 or more points from safety in January is "heading down": its good, ambitious players ask to leave.

**Squad depth.** Clubs aren't built from the best players they can afford: they need people who can come in. The standards come from the real squads in the game's data (2026):
- **Cover:** almost every real club has at least two players who can play each place in its team (a right-back and someone else who can play there; 0% of squads short at right-back, 2% at left-back). Wing-backs cover full-backs, wide midfielders cover wingers, DMs and CMs cover each other. Players out for six weeks or more don't count.
- **The drop to the backup:** from each starter to the best player left out, in rating points, median and 90th percentile: keepers 6 and 15, full-backs 4 and 11, centre-backs 3 and 8, central midfield 5 and 12, attacking midfield 3 and 10, wingers 4 and 10, strikers 4 and 10. A drop bigger than nine clubs in ten have is a hole even with bodies in the squad (a 77 keeper with a 62 behind him). The backup wanted is about the median drop below the starter.
- **Experience:** real squads carry about five players aged 30 or over (10th percentile 2, 90th 8). Fewer than two is a gap, three when the squad averages under 24. Como, the youngest (23.6), still has five.
- **Bought for value:** a backup, cover or an old head is chosen for being good enough for the role (from 2 under the target to 5 over) at the lowest fee and wage, not the best player going. Experience counts for a veteran.
- **Protected:** computer clubs don't sell, list, loan out or release the last cover for a place unless he asked to leave, and a club with a place nobody fit can fill for four weeks signs a free agent who plays there.
- Without this, cover wore away: after two simulated seasons 22 clubs had only one right-back and 22 only one left-back (10 and 8 at the start). With it, 1–9 at each place.

**What clubs buy:**
- **Needs:** each computer club looks at gaps in its squad by position, judged against its league's norms, and at its depth (above): the bigger of the two is bought first.
- **Price:** the two clubs settle between the seller's walk-away price and its asking price (below), nearer the walk-away price when the seller wants him gone.
- **Players who refuse:** players refuse a move that is a step down for their ambition. An ambitious player under 29 won't drop more than 5 points of pull. One who asked to leave wants a step up, unless he's 32 or older or not ambitious.
- **Abroad:** clubs also sign from outside the five leagues (35% of the time when nothing fits, and smaller clubs look there first).

**What fees are.** Calibrated on 7,604 real fees with a market value, for transfers involving top-five-league clubs, 2013 to 2025 (Transfermarkt export):

| Age | Real fee ÷ value (median) | In the game |
|---|---|---|
| 20 or under | 1.69 | 1.50 |
| 21–23 | 1.17 | 1.09 |
| 24–27 | 1.00 | 1.00 |
| 28–30 | 0.78 | 0.82 |
| 31+ | 0.67 | 0.73 |

- 43% of real fees are below market value; clubs selling out of the five leagues take less (0.80).
- Expensive players go close to their value: for players worth €60M+, the real median is 0.99, and nine fees in ten land between 0.54 and 1.51 times value for players worth €20M+. Above €15M of value, a club's premium over value (age, importance) shrinks, to 20% of itself at €60M, so a 79-rated teenager isn't priced like a superstar.
- Real seasons since 2017/18 have about 16 fees of €50M+ and about 2 of €100M+. The game (three simulated seasons, scripts/sim-fees.ts): about 15 fees of €50M+ and 1.3 of €100M+ a season, so €100M fees stay a little rarer than in reality.

The selling club's valuation is the market value adjusted for age (above), contract (three quarters with a year left, under half in the final year), importance (1.25 for its best three players, 1.12 for a starter, 0.95 outside the best 16), its stance (listed 0.8, asked to leave 0.82, unsettled 0.92) and a rich owner (1.05). A buyer not quite big enough pays the premium in "Who sells".

**Negotiating (the Buy screen).**
- The club opens 8–25% above its valuation and has a walk-away price around 90% of it (±7%), lower when it wants him gone or is short of money. Both are fixed for a window.
- You never see the walk-away price. The scout gives a range: ±5% for a club in your league, ±9% in your country, ±14% elsewhere, 2 points narrower for a shortlisted player.
- A bid at the asking price is accepted. One above the walk-away price gets a counter 35–60% of the way down to it, or a yes when it is close or the club is near breaking point (anger 75 or more).
- **Anger (0 to 100):** the club gets angrier the further below its walk-away price you bid, so a lowball still gets a counter and a bid just under the price barely registers. Talks end at 100 and the club won't talk for 10 days.

  | Bid against the walk-away price | Anger added |
  |---|---|
  | At or above it | 0 |
  | Just under | 5 |
  | 5% under | 11 |
  | 15% under | 23 |
  | Under 70% (insulting) | 45 (the first insult is a warning: 30) |

  - A raise of 5% of the asking price or more halves the anger a bid causes; a token raise (under 2%) adds 10.
  - A key player's club angers 1.4× as fast, one keen to sell 0.7× as fast, and everyone 1.2× as fast in the last three days of a window.
  - Each day without a bid takes 8 off.
- **Tension:** the meter over the talks shows the anger (plus 15 with a rival in the race): calm under 20, businesslike, tense from 45, breaking point from 75.
- Deadline day: in the last three days, clubs drop the walk-away price by 8% for players they want gone and raise it by 6% for players they'd have to replace.
- A bid is a package: the fee, paid at once or over up to four years (each year's delay is worth 7% less to the seller); an add-on paid after 25 appearances or a league title (counted at its chance, up to half the fee); a sell-on share of his next fee (up to 30%, worth more on a young player); and one of your players in part-exchange (85% of his value, if they want him and he'd go).
- The board lets instalments and add-ons still owed reach your transfer budget.
- Release clauses: every contract at a Spanish club has one (3× value, 4× at a club with reputation 75+, 6× at 85+). Paid in one go, it can't be refused by the club, but the player's personal terms still have to be agreed. A clause you set low can be paid by a computer club too.
- Rivals: while talks for a player worth €8M+ are open, another club may join the race (5% a day). The price and his demands rise 8% (4%), and you have three days to close or he joins them.

**Personal terms.** His agent opens 4–14% above what the player expects and he'd sign for 90–98% of it, and gets angry the same way (an offer under 85% of what he'd sign for is insulting; each fair counter adds 15 and from 75 he takes any offer he'd sign for). A signing-on fee counts as wages spread over the contract. A promise of a starting place is worth up to 10% of his wage to him (regular football up to 4.5%), more to an ambitious player. A release clause he could leave for (2.5× value or less) is worth 4%. Players 30 or over value extra years. A broken promise (fewer than half of the league matches he was fit for started, or under a third played, judged after eight) costs 20 morale and unsettles him. Contract renewals use the same talks.

**The scout's advice on what to pay** (the Buy screen, the quick view, and the Pay column in Recommended), before talks open:
- **Pay:** where the fee is likely to settle. From the bottom of the scout's range for the walk-away price up to the price the club would take at once (a quarter of the way down from its ask to the top of that range). The range matches the scout's estimate once talks open.
- **Open at:** 92% of the bottom of the range, safely above an insult.
- **Similar players cost:** the middle half of fees for similar players (as in deal grades), and **poor value above:** the fee at which the deal grades worse than C+ (1.5× the usual cost, less any wage over the market rate).
- A player who isn't for sale but has a release clause: the clause, plus his wages.

**The scout's advice on a new contract** (one of your player's pages):
- **Offer:** 92–100% of what the player expects (agents settle at 90–98% of it), with a length by age.
- **Whether to renew:** starters, the best 11 and young players with 5+ points to grow, yes. Starters aged 30+ get a short deal (two years, one at 33+). The only cover for a place: keep him, two years at most. Squad players aged 31+, or wanting more than 1.5× the market rate: let him go (sell him if he still has more than this season to run). Anyone who asked to leave won't sign.
- **Why:** the market rate for his rating and age at your club, what players within 2 points of him in your squad earn, whether he'd be your best-paid player, whether it breaks the wage budget, and how long is left.
- **Reminders in the inbox:** each contract ending on 30 June is flagged 6 months, 3 months and 1 month before, with the advice and a link to his page; they stop once he signs. In August, one message names up to eight players worth renewing who have a year left after this season.

**Bids for your players.** They come whether or not a player is listed: a club that wants him bids 60% of the time (always if he's listed or asked to leave), and the selling rules above don't stop it, because you decide whom to sell. A bid those rules would have turned away (a smaller club, mid-season, one of your stars) is a long shot and opens at 80–92% of your walk-away price. He must still want the move. In a simulated season Brighton received 2 bids, Bologna 3, Barcelona 4, Freiburg 11 and Betis 19. Otherwise computer clubs open near your walk-away price. Counter with a fee: within their limit (98–120% of your valuation, within their budget) they agree; up to 25% above it they improve their offer, twice at most; further, they walk away. Each bid shows the scout's range for their limit (±5% for a club in your league, ±9% in your country, ±14% abroad, never below the bid) and a tension meter: 40 a counter, plus up to 20 for how far the last ask was over their limit, and breaking point after two counters.
- **New, fairer prices when you sell:** a bid for one of your key men (a first-team player you aren't trying to sell) starts from his full worth to you, not your walk-away price, and opens at 95–106% of it; their most is 110–130% of your valuation (within their budget), as clubs stretch to prise a starter away, mirroring the premiums you pay. Others still start from your walk-away price.
- **It doesn't always happen:** one bid in five opens low (72–86%); a club that already has a rival bid in may join the race (45% of the time) only by topping the best offer by 3–10%, if it can afford to; and many players draw no bid at all. In a summer where no bid was answered, Arsenal had 2 bids, Brentford 3, Dortmund 3 and Betis 9 (three of its players drew two clubs); openings ran from 0.55 to 1.28 times market value.
- **The talks look like buying:** each bid opens as a conversation (their bids, your asks), with their offer, the scout's read of their most, his value, your grade at their offer and at the fee you are asking (graded from your side: a fee above what such players cost is good for you), other clubs bidding, and a note when their budget is what holds them back. Ask for a fee, accept or turn it down. Finished bids stay in the list with how they ended; once he is sold, the other bids are off. Done deals and the news show your sales' grade from your side.


**Deal grades.** Every transfer is graded A+ to F: what was paid (the fee, half of any add-on, a signing-on fee, and wages more than 10% above the market rate over the contract) against what such a player usually costs. That is the fees paid in the game for similar players (same position group, overall and age within 2, last three seasons, on the selling league's price level) blended with his value adjusted as above. Paid ÷ usual: 0.55 or under A+, 0.70 A, 0.85 A-, 1.00 B+, 1.15 B, 1.30 B-, 1.50 C+, 1.75 C, 2.10 D, above that F. The grade shows as you bid, in the news and in Done deals.

**Loans:**
- Who is loan-listed: see **Who clubs list** above.
- Borrowers pay about half his wages if he's loan-listed, about three quarters otherwise.
- **Smaller clubs lend to bigger ones.** When the borrower has more pull, the lending club's position in its league doesn't matter. It lends any player but its best three, at any age, and wants about 90% of the wage for a first-team player. Rivals don't lend first-team players.
- **The limit:** at most 6 players over 21 in on loan at once, as FIFA's rule for loans between countries (six from July 2024). Players aged 21 or under don't count, though a computer club takes no more than 9 in all (the most a real squad had in 2026). The real loans a save starts with can take a club past it; it just can't borrow more.
- Loans end with the season, or on the day agreed if that comes first (Norway's run to December).
- **Real loans.** Every save starts with this season's real loans between clubs in the game's 21 leagues (about 780, such as Araujo at Liverpool from Barcelona). They come from each club's transfers on FotMob, which mark every loan and the dates it runs between, second divisions included; a top-flight player's own page fills any gap. A loan to or from a club outside the 21 leagues isn't a loan in the game: the player is just his club's.
  - His contract is with his parent club, so his wage is what that club would pay. The borrower pays half if the parent is bigger (it wants him playing elsewhere), three quarters otherwise; each club's accounts count its share.
  - While on loan he can't be bought and isn't listed.
  - **Options to buy (estimated).** Clubs don't publish them. CIES found only 30% of players loaned to the big five leagues went back to their clubs, so the save gives one to 15% of loanees aged 20 or under, 40% at 21-23 and 60% at 24 or over, at his value plus up to 30%. Some are obligations (40% in Italy, the obbligo di riscatto; 15% elsewhere), only where the borrower could pay.
- **Options at the end of a loan.** A computer club takes up an option for a loanee who played half its league minutes or more, aged 31 or under, if the fee fits its transfer budget. If he's your player, the fee comes to you. Obligations always go through.
- **January recalls.** A computer club calls back a loanee aged 23 or under (no option to buy) who has played under 15% of his borrower's league minutes after 8 games (70% of the time), and loan-lists him to send him somewhere he'll play. Never your loans either way.
- **Clubs with the same owner** lend to each other whatever their sizes, and a club looking to borrow tries them first: Chelsea and Strasbourg; Manchester City, Girona, Palermo, Troyes and Lommel; Leipzig and Salzburg; Brighton and Union St.Gilloise; Brentford and Midtjylland; Forest, Olympiacos and Rio Ave; Udinese and Watford; Milan and Toulouse; Bournemouth and Lorient; Roma and Everton; Manchester United and Nice; Aston Villa and Vitória (owners as of 2025).
- **Your loan talks** work like transfer talks, with the same tension bar.
  - The lending club asks for a share of his wages above the lowest it would take. That lowest share is hidden, but the scout gives a range.
    - It's higher when the club is short of money.
    - It's lower for a loan-listed player in the last days of a window.
  - You offer a share in steps of 5%. The club accepts, comes down towards you, or calls a lowball insulting.
  - Low offers and token raises raise the tension; quiet days calm it. At breaking point, a fair offer is taken. At 100, talks end for 10 days.
  - **Buying him when the loan ends:** only for a player on the loan list, and only if his club would sell him.
    - The fee is haggled like a transfer fee, from the club's own valuation, in the same offers as the wage share.
    - An option costs 10% more than an obligation. An obligation, or an option taken up, becomes a transfer when the loan ends.

**Registration and nationality rules** (from each league's own texts; see the [Real Academies Report](Real%20Academies%20Report.md)):
- Premier League and Championship: a list of 25, at most 17 not trained in England or Wales; under-21s need no place. The Championship also needs 7 players trained in England or Wales on each team sheet.
- Serie A: a list of 25 with 4 places for club-trained and 4 for Italy-trained players, at most 17 others; under-23s need no place. Serie B: 18 "over" players, 2 who have been at the club 4 seasons, under-23s free.
- LaLiga and LaLiga2: 25 first-team licences, at most 3 (2) non-EU; academy players under 23 play on B-team licences.
- Ligue 1 and Ligue 2: at most 4 (2) non-EU players under contract.
- Bundesliga: no cap; the squad screen shows the 12 Germans and 8 locally trained players clubs need.
- European competitions: List A of 25 with 8 places for locally trained players; List B for under-21s at the club two years.
- Süper Lig: at most 14 foreign players on the list, and from 2026/27 at most 10 of them born before 2004 (the other 4 places are for younger players). Turkish players and those from Azerbaijan, Kazakhstan, Kyrgyzstan, Uzbekistan and Turkmenistan need no place. A foreigner left off can't play in the league.
- Pro League: 6 players trained in Belgium on each team sheet.
- Eliteserien: a list of 25, 16 places for players developed in Norway, at least 2 of them at the club, so at most 9 others (a club with no players of its own can list 23).
- Superliga: a list of 25 with at least 8 home-grown players, 4 from the club and 4 from Denmark.
- Greek Super League: at most 7 non-EU players over 23 on the list; younger and EU players are free.
- **Foreigners on the pitch:** Switzerland and Greece allow at most 5 foreign (Swiss rules: not EU, EFTA or UK, and not trained in Switzerland) or non-EU players on the pitch at once. Czechia allows at most 5 players from outside the EU, the EEA and the EU candidates (Ukraine, Serbia, Turkey...) to play in a match at all. A starting eleven with too many loses its weakest ones for the best players the rule doesn't count, in the same positions, yours too; substitutions keep to the limit (yours are refused with the reason).
- Austria: no limit. Instead the Österreicher-Topf: 10% of the league's media money (about €3.4m) goes, with the prize money, to the clubs that take part, by the league minutes their Austrian players play (an under-22's count four times in 2026-27; from 2027-28 only under-26s count). Salzburg, Sturm, Rapid and LASK stay out.
- Scotland: no list, no quota (SPFL rule C44). The work permit needed for non-UK players since 2021 isn't in the game, as England's isn't.
- Team-sheet minimums (Pro League, Championship): the weakest outsiders on the bench make way for the best trained players left out, for your team too; the starting eleven is never changed, and a substitute keeper stays. A national of the country whose training club isn't known counts as trained there. The squad screen shows how many you have.
- The Netherlands, Portugal and Scotland: no list.
- Players from Samoa Agreement countries (and Algeria, Morocco and Tunisia in France) don't count as non-EU; a second EU passport frees a place. A Latin American player in Spain may become Spanish after two years.
- Italy limits non-EU signings from abroad (2 or 3 a season); Serie B may make none.
- FIFA: no move to another country under 18, except an EU national within the EU from 16 (not to England since 2021).
- **The real squads stand as they are.** Every player in a club's squad when the save begins (and every player out on loan from it) keeps his place on its lists, even over a limit, until he is sold or released. Newcomers must fit around them, so a club over a limit (Fenerbahçe with 15 foreigners) can't add to it, and the rules take hold as the starting players leave and retire. Older saves keep their squads as they were when first loaded.
- **Your signings must fit first.** You can agree a fee, but not offer a contract (or a loan) to a player who would be left off your league list or push someone else off it. The talks say why, and a message in your inbox names the weakest players holding the kind of place he needs (foreign players born before 2004 in Turkey, non-EU players in Spain, players not trained in the country in England), with a button to your squad: sell, loan out or release them, then offer again. If one of your own players can't be registered (back from loan, or too old for an exemption), you get the same message once a season.
- Lists are redrawn while a window is open and fixed in between. A player left off can't play in that competition; computer clubs list him for sale or loan, and don't sign players who wouldn't make their list.
- FIFA solidarity: 2.5% of a fee goes to the club that trained the player, on an international move (or when the training club is in another country).
- Athletic Club signs only players born or trained in the Basque Country (Biscay, Gipuzkoa, Álava, Navarre and the French Basque Country), for the user too. It can still lose players to big clubs (release clauses), mostly in summer.

**Free agents and contracts:**
- At season end, computer clubs renew the players they want, and always the only cover for a place (a second keeper, the only other right-back) up to 36; the rest become free agents.
- A free agent still unsigned a year later leaves the game.

## 6. Money

**Income:**
- **Real accounts:** 210 of the 364 clubs start a save on their latest published accounts (2024/25 mostly; revenue without player sales). Each stream is fitted to the club's own figure: matchday, commercial, and domestic TV (broadcast less UEFA prize money and parachute). Where only the total is published, matchday and commercial are scaled together to make it up.
  - Accounts from a season the club spent in another division are set aside (69 clubs, the promoted and relegated ones), as are undated estimates. 236 clubs have real staff costs.
  - Sources: the clubs' own reports and filings, Deloitte, Swiss Ramble, UEFA's club finance report, the leagues' own reports, the DFL and Austrian Bundesliga club figures.
- **Every other club** follows its league's formula, fitted to the published clubs (the median of real over formula for each stream) and to the league's published total (Deloitte, UEFA). In leagues where under three-quarters of clubs publish, the formula is scaled so the league adds up to its total. Greece's total is from an older season than its big four's accounts, so there the median of the published clubs is used instead.
- **TV:** a league base, plus more for popular clubs. The Premier League pays €135M a club; LaLiga depends far more on popularity.
- **Prize money** by finishing place.
- **Matchday:** the club's real average home crowd (FotMob, 348 clubs; the other 16 are estimated from stadium and reputation) × an effective ticket price (it carries hospitality and season tickets). The crowd grows 1.5% for every reputation point gained since and moves with the fans' mood, but never beyond the stadium.
- **Commercial:** rises with reputation; the 15 biggest brands have their own figures (Real Madrid €480M).
- **Europe:** money for the places that qualify.
- **Parachute payments** after relegation: England pays 3 seasons (about €57M, €47M and €21M), the other leagues fewer. Clubs relegated in the two seasons before the save start part-way through theirs (Burnley, West Ham and Wolves in their first year, Southampton in its second).

**Cash and owners:**
- **Starting cash** is 15% of revenue for every club, and no club starts with bank debt: published cash and debt exist for only some clubs (171 and 121 of 364), so one rule for all keeps it fair. The game can carry bank debt, repaid monthly like a 25-year mortgage at 4% as "Loan repayments", if it is ever given.
- **Owners** are the real ones, with how much they can and will put in (1 to 5): state-backed Manchester City, PSG and Newcastle at 5; Chelsea, Aston Villa, Como, Red Bull's Salzburg at 4; members' clubs at 2, deep in debt ones (Barcelona, Schalke, Porto) at 1. An owner in trouble (unpaid wages, takeover chaos: Sevilla, Valencia, Lyon) puts nothing in. The big leagues' owners were checked less closely than the rest (largely from what is widely known rather than page by page).

**Spending:**
- Wages and running costs are paid on the 1st of each month.
- Transfer fees are paid in cash on the day of the deal.

**The board** sets budgets each summer:
- **Transfer budget:** 85% of the expected surplus, plus a little of the spare cash, plus the owners' investment.
- **Wage budget:** a share of revenue, higher with richer owners.
- **When cash runs out:** budgets are cut, and the club lists its two most valuable players.
- **Selling clubs:** a computer club whose wages and running costs come to more than its income without sales (by over 5%) lists up to two of its most valuable players aged 26 or under each summer, enough to close the gap. At the start that is most of Portugal outside the big three, Gent, Standard and Genk, and several Championship clubs.
- **How much of a sale fee can be spent again** depends on the club. There is no single real rule. LaLiga's limit is the one written rule: 100% inside it, 20% over it.
  - By owner wealth 1 to 5: 50%, 60%, 75%, 90%, 100%.
  - 10 points more for a club with cash over half a season's revenue.
  - At most 35% for a club in the red, which pays debts down first (Leicester and Brighton repaid owner loans from sales).
  - A club under a financial restriction spends what the rules allow.
  - Over three simulated seasons this left computer clubs about 9% more transfer budget than a flat half.
- **Your budgets** (Finances screen):
  - **Move money** between the transfer and wage budgets at a year of wages: €52 of transfer budget for €1 a week of wages, and back. The wage budget can't go below the wages you already pay.
  - **Ask the board for more**, for transfers or wages, once every 90 days. It can commit half the cash above its reserve (10% of revenue, after the transfer budget and instalments it still owes). Owners with money (wealth 3 to 5) can add up to one more summer's investment.
    - Wages rise at most 10% on one request.
    - The board gives all of it when happy with you, half as much when you're under pressure, and nothing when your job is at risk or the club is in the red (unless the owners are rich).
    - Asked for more than it can find, it offers what it can. If that's under a quarter of the request, it says no.
  - Neither is allowed while a financial rule restricts the club's market.
- **Spare cash is invested:** each summer a computer club keeps 30% of next season's revenue plus its transfer budget, and puts half of any cash above that into its stadium, training ground and academy ("Facilities investment" on the Finances screen; the financial rules leave it out, as UEFA does). Without it, ten seasons left the median top-flight club sitting on €147M; with it, about €50M. Your club decides for itself.

**Owners** range from 1 (no money) to 5 (state-backed, like Manchester City, PSG and Newcastle). They put in €0 to €60M a summer.

**Owners who gamble.** Some boards spend money the club doesn't have: a 15–45% bigger budget, borrowed against future income.
- The base chance is 4% per summer.
- It is much likelier at clubs with a real record of it: Chelsea, Villa, Newcastle, Forest, Manchester United, Barcelona, Juventus, Roma, Como, Strasbourg, Lyon, Marseille, Paris FC, Wrexham and Birmingham.
- It is also likelier just after promotion, or at a wealthy club that has fallen 4 or more places below where its reputation says it belongs.
- The user's club can be offered the same deal. Spending it can break the financial rules.

## 7. The financial rules (new)

After each season, each club's closed books are checked against its country's rules. Clubs in Europe are also checked against UEFA's.

What the rules count:
- **Revenue:** football revenue only. Owner money and transfer fees don't count.
- **Costs:** wages, plus fees spread over each player's contract (amortisation), plus most running costs. Academy, women's team and stadium costs are left out.
- **Sales:** profit on a sale counts, so selling an academy graduate is pure profit.

| Rules | What breaks them | Sanction |
|---|---|---|
| Premier League (squad cost ratio, from 2026/27) | Losing more than €40M in a season | A levy; past the "red line" (an allowance of up to 30% of revenue that shrinks when used), 6 points plus 1 per €7.5M |
| Championship (PSR) | Losing more than €15M a season over three seasons (€40M for a Premier League season) | 3 points plus 1 per €7.5M (Everton, Forest, Leicester) |
| England: administration | Running out of money with no rich owner | 12 points (9 in the Premier League); debts written off, wages cut |
| UEFA squad cost rule | A season's loss of more than 5% of revenue while in Europe | A fine of 15% of the excess (at most €25M) |
| UEFA football earnings rule | Losing more than €60M over three seasons (€90M with cash in the bank) | A fine of 30% of the excess (at most €80M). A quarter is paid now, the rest falls due on a second breach |
| Spain (LaLiga squad cost limit) | A loss beyond 5% of revenue, or negative cash | Signings only with 20% of sales money, no raises (Barcelona) |
| Italy (squad cost line) | A loss beyond 5% of revenue | "Saldo zero": every signing paid for by a sale, no raises. Rich owners can put money in instead (Como). Serie B clubs that can't pay wages and taxes lose 4 points (Brescia) |
| Germany (DFL licence) | Deep in the red and getting worse | 3 points. The 70% squad cost fines start in 2028/29 |
| France (DNCG) | Negative cash or a big loss → deeper in the red → still there a year later | Supervision of wages and fees → a ban on paid signings → administrative relegation, with the best relegated club reprieved (Bordeaux, Ajaccio) |

- **Clubs in trouble act.** A computer club heading for a breach cuts its transfer budget and lists up to three players in the summer, starting with those whose sale books the most profit. These are the real "PSR sales".
- **The Finances screen** shows the user's club its rules, its position on the rules' books so far this season, any restriction or suspended fine, and the result of every check.

How often each rule bites, against the real record, is in the [Club Cycles and Financial Rules Report](Club%20Cycles%20and%20Financial%20Rules%20Report.md).

## 8. Reputation

- **Reputation (1 to 100) changes once a year.** It moves 20% of the way towards the reputation of the club that "should" finish where this club finished. Champions get +2.
  - **New:** it moves at least 1 point a season while it is a point or more away, so it no longer stalls just short (it used to round a small step to nothing: a Villa finishing 4th every year stuck 2 points below a 4th-place club).
  - **New:** a European run raises the level it moves towards: +1 for the last 16, +2 a quarter-final, +3 a semi-final, +4 the final, +5 winning, in the Champions League; 0.4 of that in the Europa League, 0.2 in the Conference League.
  - **New:** falling, a club whose prestige is above its reputation (its history is bigger than its present) moves 40% slower: legacy is slower to lose than to build.
- **What it drives:**
  - income: commercial, matchday, TV popularity and Europe;
  - AI tactics;
  - transfers: who counts as a bigger club, through pull (below);
  - whether a rumour links a player with a bigger club.
- **It never affects a match directly.**

**Prestige and pull.** A club's history counts in the market too. Each club has a legacy with two parts, both fitted on real transfers (see the [Transfer Pull Report](Transfer%20Pull%20Report.md)):
- **Honours:** league titles (1 point) and European Cups (3) fade very slowly (half-life 60 years). A fallen giant keeps them for decades.
- **Standing:** each season's top-flight finish, and 1 point for winning the Champions League, fade fast (half-life 3 years). The clubs winning now gain quickly; a giant in a slump loses this part within a few seasons. **New:** a European run short of winning adds 0.15 per stage (last 16 = 1 up to the final = 4, weighted like the trophies), so regular Champions League knockouts build pull.
- **Smaller leagues and trophies:** a title or a finish in the Dutch, Portuguese, Turkish or Belgian league counts 0.3 to 0.4 of one in the big five; in the seven smaller leagues 0.12 (Scotland) to 0.22 (Denmark), on the curve those four follow against ClubElo's league averages. Ajax's and Benfica's European Cups count in full. In the game, a Europa League win counts 0.4 of a Champions League win, a Conference League win 0.2.
- **Prestige** ranks every club's legacy onto the reputation scale. **Pull = 60% reputation + 40% prestige**, so recent success counts most: at the start, Real Madrid, Barcelona, Bayern and PSG pull hardest.
- **Over time:** a Como that keeps finishing in the top four climbs a few prestige points a season, and much faster if it wins trophies. Measured over eight seasons with no European runs: an Aston Villa finishing 4th every year goes from 76 to 79 reputation and from the 7th to the 5th biggest draw in the Premier League; a Manchester United finishing 12th every year falls from 79 to 76 and from 5th to 6th, its trophies keeping it close. Villa now pull more than United; Champions League runs would widen the gap. Higher reputation also raises commercial income (Villa's from €47M to €55M a year), on top of the Champions League money. A relegated Manchester United keeps its prestige but its reputation falls, so its pull drops about 10 points in four years in the second tier. It still pulls more than a second-tier club with no history.

## 9. Players

- **Ratings:**
  - 13 attributes, each 1 to 99, built from real per-90 statistics.
  - The overall is a position-weighted average of the attributes.
  - Out of position: 92% within the same group (defence, midfield, attack), 75% outside it, 35% for a keeper outfield or an outfielder in goal.
  - Pace is half measured top speed (published for about 2,800 players across league, UEFA and World Cup tracking) and half quickness. Strength, stamina and aerial ability are only loosely tied to how good a player is.
  - **Aerial** is half the headers a player really wins (FotMob's aerials-won percentile against his position), 35% height and 15% clearances. Players who win more than their size suggests rise (João Neves 61 → 66); tall players who lose headers drop (Rüdiger 80 → 75). Height leads only for players without duel data.
  - How good a player is blends his market value, with each league's price inflation taken out, and his FotMob match ratings, corrected for team strength and position, including Champions League, Europa League, Conference League and World Cup matches. A teenager already performing at the top is not marked down as if his value were all future growth. League and age settings were fitted to the EA FC 27 launch ratings; no player is copied. Keepers sit about 3 points below EA on purpose, and the top is checked against the 2026 Ballon d'Or. A keeper's match ratings count as much as a striker's (his price is a poor guide to him), and a young starting keeper's price (about a season and a half of minutes) is marked down at most 1 point as a bet on growth, so the best performers (Joan García, Raya) rank with Courtois and Kobel rather than behind veterans lifted by the old-age markup. A skill the stats put above 99 is capped before the attributes are fitted to the level, so the overall lands on it (Joan García was 91 at season start on a level of 86).
  - The Dutch, Portuguese, Turkish and Belgian leagues are rated the same way, against the big five's players (whose ratings they leave unchanged). Their league settings put each league's clubs on the line from ClubElo strength to squad level that the ten other leagues follow, with the spread of their best players set against FIFA's. Eredivisie match ratings count for less (lopsided games), and Süper Lig values are marked down a little.
  - Clubs from outside the game's leagues: real players, rated the same way, and each country's clubs set at their ClubElo strength.
  - A Start of Season save uses ratings as they stood on 1 August 2026. A Live save uses what is known today.
  - **The Live data is rebuilt every week** (Mondays, after the weekend's games): squads, ratings, tables, European and international results. A new Live save starts from that week; a save already started keeps the data it began with. A new world is published only if it passes the data check and five weeks of play in both modes.
  - See the [player ratings report](Player%20Ratings%20Report.md).
- **Development, every summer:**

  | Age | Expected change |
  |---|---|
  | 16 | +6 |
  | 20 | +3.5 |
  | 24 | +1 |
  | 27 | 0 |
  | 30 | −1.3 |
  | 33 | −3.1 |
  | 35 | −4.3 |

  - The curve shifts by position, from published aging research:
    - goalkeepers 3 years later;
    - centre-backs 1 year later;
    - full-backs half a year earlier;
    - wingers and attacking midfielders 1 year earlier.
  - **Longevity.** Every player has a hidden longevity trait: years by which his decline comes later or earlier, with a spread of 2 years. For real players it is read from their record: a regular at 36 is a slow ager (Modrić +5.8, Giroud +5.5). Nobody is set by hand.
  - **Modifiers:** professionalism; playing time for under-24s (+1 for half the minutes, −0.8 for almost none); the season he had; and how well a new signing settled (his hidden fit × 20 points).
  - **The season he had** counts at any age and any level, even at his ceiling. His average match rating is compared with what is normal for his rating at his position (match ratings run higher for some positions than others), in standard deviations: each one above adds 1.3 points, each one below takes 1.3 away, from −1.5 to +2.5, in full from 25 games (in part from 10) and half for players 23 and under, whose minutes already count. A standout season holds off the decline, as real ratings do: Lewandowski rose at 33 after 41 goals, Benzema at 34, Salah at 32. In a simulated season, 29- to 32-year-olds with a standout season (1.5 deviations or more) went from losing 0.7 on average to gaining about 1; a 39-goal season at 30 now lifts a 91 to 92 instead of dropping him to 90.
  - **No big jump without the season to back it up.** A summer's rise is capped by the season he had (average match rating and appearances, all competitions):

    | Season | 22 and over | 21 and under |
    |---|---|---|
    | World class: 7.6+ over 30+ games | +5 | +8 |
    | Standout: 7.3+ over 25+ games | +4 | +6 |
    | Very good: 7.0+ over 20+ games | +3 | +4 |
    | A regular's ordinary season: 6.6+ over 15+ games | +2 | +3 |
    | Little football | +1 | +1 (+2 at 19 or under) |

    From 29 a rise is at most +2.

    A full-back with 32 ordinary games goes from 78 to 80 at most; a teenager who is already one of the best players in the world (Yamal) can climb from the 70s to 90 in two or three seasons. Academy prospects rated 62 or more rise at most 5 a year until they play first-team football. The yearly correction that keeps ratings on today's scale (below) isn't counted as growth. Luck adds a spread of 1.2 points a year for young players.
  - Growth slows near the player's potential. Dribbling and pace fade first, then stamina; passing, vision and positioning barely fade.
  - **Ratings stay on today's scale.** A rating says how good a player is compared with today's game, and the real spread hardly changes from year to year. Each summer the game compares the 10th, 25th, 50th … 4,000th best player with where they stood when the save began. If the scale has drifted, every player at that level moves back by the same amount (at most 2 points a year), on every attribute. Who is better than whom never changes.
- **Training (your club only; Squad → Training):**
  - **Intensity**, for the whole squad:

    | | Light | Normal | Hard |
    |---|---|---|---|
    | Training injuries | −25% | – | +30% |
    | Recovery between games | +10% | – | −10% |
    | Summer growth, 23 and under | −12% | – | up to +15% (the more professional, the more) |
    | Summer decline, 30 and over | −10% | – | +12% |

  - **Focus**, per player: Attacking (finishing, long shots, dribbling), Creative (passing, vision, crossing), Defending (tackling, positioning, aerial), Physical (pace, strength, stamina), Goalkeeping (keepers only) or Balanced.
    - It changes where the summer's change goes, not how big it is: focused attributes take 1.8 times their share of growth (the rest 0.8), and fall half as fast in decline (the rest 15% faster).
  - **New position**, per outfielder:
    - About 120 training days within the same line (centre-back to full-back), 1.6 times that to the next line, 2.5 times defence to attack. Keepers can't learn outfield positions, and outfielders can't learn to play in goal.
    - Quicker at 21 and under (×0.8), slower from 30 (×1.4); hard training ×0.85, light ×1.2.
    - Days injured and the June break don't count.
    - Once learned, the position is added to his list and he plays there at full strength; an inbox message says so.
  - Other clubs train as before.
- **Leaving the game:**
  - Players out of contract retire from age 32 (4%), rising to 75% at 38. Keepers retire about three years later, and longevity counts half.
  - **New: announced in the spring.** Veterans decide between 1 March and 15 May, each on his own day, with the same chances; those who stop announce it and retire when the season ends. The news covers players rated 75 or more; your own players also send an inbox message, show a Retiring tag, and won't sign a new contract.
  - Good players in their early thirties often move abroad instead.
  - **Moves abroad.** Every summer a player at a computer club may move to a league outside the game: 1% a year at 17, 3.5% at 24, 8% at 29, 10% at 31, then less again. A player above his league's median goes less often, one below it more often (a weak player drops to a lower division). Keepers and slow agers count as younger. A player with time left on his deal fetches 50–80% of his value.
  - Clubs keep veterans who are among their best 18 players, and sign free agents up to 36 (keepers and slow agers older).
  - Computer clubs trim squads to 28, and fill them to 26 with their best academy teenagers, as real clubs register theirs.
- **Academies.** Every club has a youth squad of 15- to 19-year-olds (to 20 in LaLiga, where clubs promote later), outside the first team.
  - The academy rating (37 to 83) comes from real records: how many of today's top-flight players came through the club, and how good they are. Best: Real Madrid 83, Manchester City, Chelsea and Barcelona 82. It drifts a little each season with the players the academy produces.
  - A save starts with the real academy players: about 1,500 found in player records and press reports, 920 of them placed (the rest of each squad is generated). Real youth the press rates highly start with a higher potential.
  - Academies keep 16 to 20 prospects. Each summer a year group joins at 15, and places left by early promotions are filled with 16-year-olds. Generated prospects take the academy's nationality mix and are born early in the year more often (the relative-age effect).
  - **The nationality mix** comes from each academy's real youth players and graduates, such as Juventus about half Italian, or Lyon with Portuguese, Ivorian and Guinean boys. The rest is mostly the home country, with an occasional boy from any nation in that league (an Argentine at Barcelona is possible but rare).
  - **Names** sound like the nationality, for all 201 nations in the data (every nationality in the game and the rest of FIFA's members):
    - **Heritage group first.** An English boy may have a South Asian, West African or Caribbean name; a Spanish boy a Latin American or Maghrebi one; a Nigerian a Hausa, Yoruba or Igbo one. Heritage shares in France, Belgium and a few others lean towards what their academies look like rather than the whole population.
    - **Then a first name and surname** by how common they really are. Where official birth and surname statistics exist they are used (e.g. ONS, INSEE, INE, ISTAT, SCB, SSB, Statistics Iceland, RENAPER, US Social Security and Census); elsewhere the weights are careful estimates. Each source file in `pipeline/data/names/` says which figures are which.
    - **Rarer names:** part of the time (at most half the surnames and a fifth of the first names, native names only) the name comes from real players of that nation instead.
    - **Customs:**
      - Korean, Chinese, Taiwanese, Hong Kong, Vietnamese and Cambodian names are written family name first ("Kim Ji-ho").
      - Dutch prefixes are written in lower case ("Jurre de Jong"), while Belgians keep the capital.
      - Some Brazilians are a Júnior, Neto or Filho, or go by one name.
      - Icelanders are -son, and Gulf names take "Al-".
      - Nobody is called "Ahmed Ahmed".
    - Athletic Club's and other Basque academies use Basque names.
    - The game loads the names once (`public/data/names.json`). Without them, generated players take real players' names of their nation.
  - Potential: 36 + 0.48 × the academy rating on average, with a 2% chance of a gem; never above 96. Scouts show a range that narrows each year.
  - Computer clubs promote prospects who would make the squad, or who fill a thin position, and decide at the last academy age: first team, first team and out on loan, or released. Second-division clubs promote earlier.
  - Strong academies sign the best 16- and 17-year-olds from weaker ones, paying FIFA training compensation, within FIFA's rules on minors.
  - Released prospects good enough for a second-tier squad become free agents.
  - The user runs their own academy from the Academy screen: promote or release any prospect; each prospect has a player page with his development.
  - **Limit.** An academy holds its 16 to 20 places plus 2. Computer clubs let the least promising go when the summer intake takes them over. The user's are left to the user: an urgent message arrives, the top bar shows "Academy full" instead of Continue, and nothing is played until they promote or release enough. A first-team player can't be sent down to a full academy.
  - **Splitting time.** From 16 to the academy's last age (19, 20 in Spain) a player can be with the first team and the academy at once: he can be picked, and when he isn't he plays youth football, so he isn't upset by the bench and counts as playing regularly for his development (and its cap). A young first-team player can also be sent back down to the academy. Past the last age he is a first-team player only.
  - See the [Youth and Academies Report](Youth%20and%20Academies%20Report.md) and the [Real Academies Report](Real%20Academies%20Report.md).
- **Injuries.** See the [Injury Report](Injury%20Report.md).
  - **How often:** about 45 time-loss injuries per club a season, as in the UEFA Elite Club Injury Study. About half happen in matches and half in training.
    - In a match, contact injuries come from tackles and fouls.
    - Muscle injuries can strike any minute, more often as a player tires.
  - **Which ones:** about 80 real diagnoses in 16 kinds, from a tight hamstring to a cruciate ligament tear, a broken metatarsal or concussion.
    - Each has its real share and length, measured from about 100,000 recorded injuries since 2018.
    - Lay-offs: about 37% are a week or less, 43% one to four weeks, 20% longer.
  - **Illness** (flu, viruses, now and then appendicitis) keeps players out too, twice as often in winter. It doesn't count towards injury-proneness.
  - **Proneness.** Every player has two parts:
    - **Fragility:** his build, 0.4 to 4 times the typical risk. Real players get it from their own injury record since 2016/17, with recent seasons counting more and the player compared with others of similar fame in his division. 4,927 of 5,456 players have a record; the rest get a typical value that varies from player to player.
    - **Recent injuries:** these add risk, and halve each year he stays fit. A bad spell can end (Pedri) and a fragile player can have a clean season.
  - **What raises the risk:**
    - fatigue during the match;
    - a match two or three days after the last one;
    - a heavy run of games (recent minutes, halving every 10 days);
    - age over 29;
    - coming back from a muscle injury: for two months the same injury is likelier, and a recurrence lasts longer.
  - **Coming back:** a player returns short of match fitness.
  - **Match sharpness:** after 4+ weeks out he is also a little rusty on match days: 2% weaker (4 to 8 weeks out), 3% (2 to 3 months) or 4% (longer). Each full match brings back 1% (subs' minutes count) and training brings it back slowly, so it's gone after about four games or six weeks. Pre-season clears it. It shows on his player page and in team selection; his rating and value don't change.
  - **After a long injury (120+ days):**
    - Most players return as good as before.
    - Some lose a little pace and stamina (10% at 26, more with age).
    - A joint injury can stay a weak spot.
    - A few are "never the same": 3 to 7 points lower and an earlier decline (3% at 26, up to 12%).
    - Forced retirement after a terrible injury, or for a medical condition, is extremely rare: about one player in the whole game a season.
  - **Young players:**
    - Time out injured costs growth: a whole season out costs 90% of the year's progress.
    - A long injury at 24 or under can lower his ceiling.
    - Some prospects stall with no injury at all (about 1% a year, likelier with low professionalism).
  - **Seasons:** each summer a player's season can turn out a little better or worse than his ratings say. A few slump (3–5% below themselves) or fly; a slump is twice as likely after a long injury.
  - **Rotation:** computer managers rest a player who played three days ago or carries a heavy workload, if the alternative is nearly as good.
    - How much each club rotates comes from three seasons of real league minutes: of the games each of his best eleven was fit for, how many he played. Squad depth is taken out.
    - PSG, Atlético and Bayern rotate a lot; Real Madrid, Liverpool, Arsenal and Barcelona much less.
    - Clubs that rotate least get more injuries to the players they overuse.
  - **Cover:** computer clubs don't count a player out for 60 or more days when they look for gaps, so a long injury to a starter leads them to sign cover.
- **Morale (0 to 100, 60 is content):**
  - A win adds 3, a loss takes 3, and a match rating of 8 or more adds 2.
  - Being left out costs more for ambitious players.
  - An ambitious player at 25 or below becomes unsettled.
- **New: talking to your players** (each player's page, and the Dressing room on Squad). One chat per player a fortnight, one squad meeting a week. A player reacts to what is true:
  - **Praise his form:** +6 if he's averaging 7.0 or more over his last three games, +3 from 6.5, +1 otherwise.
  - **Demand more:** a professional (13+) takes it (+2), anyone else sulks (−6); in good form he thinks it unfair (−10), and an ambitious one may become unsettled.
  - **Promise a starting place or regular football:** +10 for a player who has been left out while fit (his club has played in the last two weeks and he hasn't) or is unsettled, +4 otherwise; it settles an unsettled player and is judged like a transfer promise (above). The squad believes at most 11 starting-place promises at once.
  - **Reassure him / talk him out of leaving:** 55% for an unsettled player, 30% for one who has asked to leave, plus 3% per point of loyalty above 10 and minus 3% per point of ambition, half a point per point of club reputation from 70, and a quarter less after a broken promise. It works: he settles (+8); it fails: −3.
  - **Squad meetings** reach the best 18: rallying after two defeats in three, or praising after two wins, +4; the wrong one does nothing or −1; demanding more after good results −4, otherwise +2 for professionals and −3 for the rest.
  - Morale moves match performance by up to ±3% (section 3).
  - **The dressing room view** lists every player by morale with what's on his mind (a promise and how it's going, left out, retiring, contract ending), the meeting, and recent talks.
- **Value** follows a formula fitted to 5,059 real market values: overall, age, potential and league, capped near €250M.
  - Each league has its own price level: Premier League ×2.43, Serie A ×1.56, Ligue 1 ×1.38, Bundesliga ×1.37, LaLiga ×1.12, second tiers ×0.5–1.17.
  - The other top flights, from the median real value over the model's: Scotland ×1.28 (a British premium), Türkiye ×1.24, Netherlands and Portugal ×1.11, Belgium ×0.9, Greece ×0.89, Norway ×0.78, Switzerland ×0.73, Denmark ×0.69, Austria ×0.62, Czechia ×0.57.
  - Wages: each league pays a fixed share of the Premier League's rate for the same player at a club of the same standing, fitted to the world's wages: from Switzerland's and Germany's 94–98% down to Türkiye's 29% and Czechia's 25%.
- **The world's wages** come from the clubs' published staff costs: each club's modelled wages are scaled so its first team costs 78% of its staff costs (the rest is coaches, staff and academy), or its published player wages where there are some (Serie B).
  - Clubs without accounts: where more than a third of the league publishes nothing (Türkiye, Greece, Portugal, Czechia, the 2. Bundesliga), they share what is left of the league's published staff costs; the small Turkish and Greek clubs pay far less than the giants. Elsewhere they take the median of the clubs that publish.
  - Real wages run well above the old model: about 1.5× in England, 3.7× at the Turkish giants.
  - A move between leagues re-prices the player.
  - Real players keep part of their real-world premium, which fades each year.

## 10. The real world and the news

- **Real-world feed.** Real news from RSS feeds is applied on its date, once at least 2 outlets report it:
  - points deductions;
  - transfer bans;
  - fines;
  - takeovers, which make the owner richer;
  - managers sacked at computer clubs.


  Two limits keep it fair:
  - **Your club is never punished for the real club.** A real points deduction, transfer ban or fine at your club is reported, but nothing changes: in the save it answers only to the game's own financial rules, which judge how you ran it.
  - **Only this season's news.** An event from an earlier season than the save's date is skipped, so a save that has moved on, or a news file refreshed later, doesn't pick up old real news.
- **Rumours.** The game writes its own; the real feed's rumours are not used. Every Tuesday and Friday the papers run a few (4 a run in a window, 2 in December and May, 1 otherwise), and one about your players about every other run in a window. That comes to about 245 a year, 30 of them about your players.
  - **Links** (70%), **exits** (15%: his club would sell) and **contract talk** (15%).
  - **Sources:** a well-connected reporter (a quarter of rumours, 85% true), the national press (40%, about half true) and the tabloids or social media (about a third, 20% true). A true link means the club has a place he'd start in, can afford him and he'd go. The club remembers it for 120 days and favours him when it shops, so reliable rumours tend to come true. False links usually put a star with one of the biggest clubs.
  - **What it does to him:**

    | Rumour | Effect |
    |---|---|
    | Linked with a bigger club | Ambitious (13+): morale down 6/4/2 by source, and a reliable report can unsettle him (60%, or 30% from the national press). Middling ambition: flattered, up 3/2/1. Loyal (16+), or very professional (17+) unless it's a reliable report: no effect |
    | Linked with a similar or smaller club | No effect, unless he wants out (then up a little) |
    | His club would sell | Down 6/4/2 (half as much again if loyal), unless he's listed already |
    | Contract talk | A computer club's player: up 4/3/1. Yours ("his camp want talks", only with two years or less left): no effect |

  - Stories about your players say how he took it.
- **The News page** carries:
  - match reports;
  - shocks and hat-tricks around the league;
  - injuries;
  - Monday round-ups;
  - transfer round-ups;
  - rumours (their own section);
  - promotion and relegation;
  - cup draws;
  - academy graduates;
  - board budgets;
  - surprise seasons;
  - financial-rule sanctions.
- **The inbox** is the manager's own mail: only what concerns your club.
  - Injuries, with how long the player is out, when he is expected back and about how many matches he misses. "Fit again" follows absences of more than a week.
  - Bids and loan requests for your players, with whether each is still waiting for an answer.
  - Unhappy players and transfer requests.
  - Signings (with the deal grade) and departures.
  - Contracts ending in June: 6, 3 and 1 month before, each with the scout's advice and a link to the player.
  - The board and the club's own stories.
- **Season review.** When the season ends you get a review: the league finish, record, goals and clean sheets, each competition and how far you went, home and away, the player of the season (best average with at least 40% of the matches), top scorer, assists, biggest win, heaviest defeat, longest unbeaten run, every match with its scorers, each player's numbers and how his rating moved over the summer, and the season's transfers. Every season's review is kept.

## 11. Managers

**Who is in charge.** Every computer club has its real manager on the date the save starts (August or December 2026), from Wikipedia's managerial-changes tables for the fourteen leagues since 2010/11 and each manager's career. Unless you play as him, your club's real manager becomes a free agent. A club with no known manager gets a made-up one, a retired player of that nation where one exists.

**Real changes since then (Today saves).** The weekly data names each club's manager as FotMob has him that week. Where it is someone other than the man the manager records have in charge, the club has changed manager since: the new man is the real manager with that FotMob id, else the one with his name, else a new manager under his real name; the man who left starts out of work. Sackings and appointments after the save starts are the game's own.

**Free agents.** About 25 out of work at the start: real managers whose last job ended within four years, best known first, then former players taking up coaching.

**Ability and standing.**
- **Elo:** club ratings for every month since 2005, rebuilt from every league result in fourteen divisions since 1999/2000 (the big five's two tiers, and the Dutch, Portuguese, Turkish and Belgian top flights) (football-data.co.uk). One pool per country across both tiers, k = 20, home advantage 65, more for bigger wins. Clubs keep their rating through promotion and relegation. Each league is shifted onto ClubElo's scale using ClubElo's current ratings (all 198 current clubs matched).
- **Ability:** how much his clubs gained in Elo while he was in charge, beyond what a club usually drifts back towards, per year. Short careers are pulled towards average (five years count as much as the average), with a little weight on the level of the clubs he led. Spells outside those fourteen divisions don't count. **New:**
  - A rise in a second division counts half: beating weak sides and a promotion budget are less of the coach.
  - No spell counts for more than the gain per year the best tenth of spells reach, so one big-money project (Como's) doesn't make a career.
  - Years Wikipedia lists like a head coach's but that were someone else's job (an assistant's, the youth or B team) don't count: from 2010/11, a spell that mostly overlaps another manager's at the same club is his only if the managerial-changes tables name him there at the time and not the other man. 88 such spells, such as Hofland's years as PSV's assistant.
  - Highest now: Flick, Guardiola, Conte, Arteta, Klopp, Amorim, Jorge Jesus, Xabi Alonso, Zidane, Slot. Fàbregas 86 (was 95), Pablo Hernández (Castellón) 74 (was 87), Eckert (Southampton) 73 (was 83).
- **Standing:** the strongest club he has led in the last six years, on the club reputation scale, plus a little for what he did there.
- **In matches:** each standard deviation of ability makes his team play 0.65% better, at most 1.6%; a caretaker 0.4% worse. It is kept small because the best managers already work at the best clubs, so it would otherwise count twice.
- **Where to see it:** Ability and Standing on every manager's page, Ability in the Managers tables, and yours (your track record) on your own page and the Jobs page.

**Philosophy.** Each manager has a formation, a press, a share of the ball, how direct his team is, and how much he trusts youth. They come from his teams' real FotMob numbers (possession, ball won in the final third, long balls against passes, minutes for young players), with what squad strength explains taken out first, so a rich club's possession doesn't make its manager look like a possession coach. Computer clubs play his formation and style.

**Where a style comes from (new: no guessed styles).**
- **His own games:** every club season in the 21 leagues since 2024/25, this one included so far, that he was in charge for at least a third of (and 6 games), weighted by the games he had. 315 of the 363 managers in charge.
- **His club's way:** a manager too new in the job for games of his own (Pochettino at United since November), or from outside these leagues, plays the way his club has: its own recent seasons, this one counting most. 48 managers, and any made-up coach the records don't have at the start of a save.
- **A real coach's:** a coach made up for the game takes a real coach's measured style, give or take a little.
- **Out of work with no games here lately** (Klopp, Xavi, Tuchel: their last seasons are older than the files or with national teams): the Managers screen says so, and if a club hires him, his side plays the club's way until older seasons are added.

**Youth trust:** a manager who trusts youth picks players of 21 or under as if they were up to 6% better than they are.

**Pragmatism (new).** How far a computer manager changes his tactics for the opponent and the score. It is fixed for each manager, and an idealist who wants the ball and presses high has less (section 3, "Managers set up for the opponent").

**System fit.** How a player's attributes suit his manager's style: pressing wants stamina, pace and tackling; possession wants passing, vision and composure; direct play wants pace, strength and long passing; keepers are judged on distribution and sweeping only. A small hidden chemistry between each player and each manager is added. Fit runs from Ideal to Bad and moves his match level by up to 1.5% either way (**new**, was 4%: the big clubs' styles suit their technical squads, and their ratings already show how well they play in them, so at 4% they won their leagues by too much). Your club is judged on your own tactics. Fit shows on the player page, the squad list, the scout's targets and search, and in talks, and both the scout and computer clubs pay for it: a perfect fit counts like 1.5 rating points from the first cut of candidates (1.2 for computer clubs), the scout never suggests a Poor or Bad fit, and the scout's fee advice lets you pay up to 6% more for a perfect fit (6% less for the worst) before he calls it poor value. A balanced style favours nobody, so fit only separates players once your tactics lean towards pressing, possession or direct play.

**Boards and sackings.** Each board expects the finish that its squad's strength ranks in the league (the average of its best 14). **New:** a target set once games are played (a save started mid-season, or a new manager arriving) is where the club should finish from where it stands: its points plus what it should take from the games left. **New:** that rate starts at what a squad of its rank usually takes (2.1 points a game for the best squad in a league down to 0.9 for the worst) and moves towards the club's own rate this season as games are played (equal weight after 12), so a strong squad stuck near the bottom is judged as the side it has been. Manchester United, 19th after 14 games with the 4th-best squad, get 15th (was 10th): in six simulated seasons from there Pochettino kept his job five times and was sacked once, in February, with the club 18th. Until the end of that season the board expects a steady climb from where the club stood towards the target, not to be there at once. No board asks for a relegation place: the lowest target is the last place that stays up (17th in a 20-club league with three going down; the bottom three where the game has no relegation), so several strugglers can share it. The target reads as the least the board accepts: "Finish 10th or higher", "Stay up: finish 17th or higher", with its meaning beside it (Win the title, Champions League places, Qualify for Europe, Top half, Mid-table, Avoid relegation) on the club picker and the board panel. **New:** every board, the computer clubs' and yours, reads results the same way (the run model under "Your board" below, fitted to 1,802 real sackings). Every Monday from a manager's fifth league game in charge:
- a bad run against what the squad should take, not the league place or a bad week; derby defeats and cup exits to lower-division sides count extra;
- how quick that league's boards are. Yours: real in-season sackings against what the model gives on the same seasons (Turkey 1.36×, Serie A 1.25×, the Premier League 0.85×, Ligue 1 0.72×, the Eredivisie 0.53×; the seven smaller leagues on the curve those follow, from Greece 1.51× to Norway 0.71×). Computer clubs: the league's real rate of all in-season manager changes against the average of the fourteen leagues it was fitted on (Turkey 2.1×, the Premier League 0.6×, the Eredivisie 0.4×), since every departure in the game is a sacking while many real ones are resignations or by consent. The seven smaller leagues take theirs from the same research as yours (Greece 2.3×, Switzerland 1.4×, Norway 0.5×): Wikipedia's season tables miss many of their changes;
- how quick that club's board is, from its real record since 2010 (a club with few changes on record counts as average);
- his credit: arriving mid-season, a first season, last season against its target, trophies, over two years in the job, his name against the club's;
- the dressing room: first-team players unsettled or asking to leave;
- no sacking while the club is on course for its target;
- computer clubs' boards act as on Normal and need no warning first, at 2.5× the chance: the real rates already include managers in a first season, arriving mid-season or on course for the target, and the game gives each of those its own credit on top, which on its own left computer clubs sacking under half as often as real ones. Your board keeps the credit, the warnings and the difficulty, so Normal is the forgiving side of real;
- a board that has already changed manager twice this season mostly sticks with the third (a third of the risk).

At the end of the season the board looks again: a team well short of expectation goes more often, and a relegated club changes manager 55% of the time. **New:** times the league's summer record (real summer sackings against the average of the fourteen: Serie B 1.8×, the Eredivisie 0.5×; the seven smaller leagues' scaled up by as much as their in-season record is) and, for computer clubs, the same credit as in the season.

**New:** checked with two simulated seasons of all 14 leagues on two seeds, against the real rates since 2010-11 (manager changes per club-season):

| | Game | Real |
|---|---|---|
| During the season, all leagues | 0.37 | 0.42 |
| Premier League / Championship | 0.25 / 0.52 | 0.25 / 0.42 |
| LaLiga / Bundesliga / Serie A / Ligue 1 | 0.34 / 0.24 / 0.35 / 0.29 | 0.36 / 0.31 / 0.46 / 0.30 |
| Serie B / Süper Lig / Eredivisie | 0.59 / 0.60 / 0.19 | 0.75 / 0.85 / 0.16 |
| In the summer | 0.08 | 0.11 |
| Days to the next appointment, in season: median / 3 in 4 / 9 in 10 | 1 / 5 / 15 | 1 / 6 / 17 |
| In the summer | 7 / 16 / 40 | 4 / 16 / 31 |

The busiest leagues (Turkey, Serie B) still change less often than real: their boards hit the cap on a run's chance per game.

**Appointments.** **New:** the gap before the next manager follows the real one (2,377 in-season and 1,269 summer changes since 2010-11): in season a third are named the same day, half within a day, 79% within a week, and 1 in 10 has a caretaker for over two weeks; in summer half within four days and 1 in 10 over a month. A job you'd be in the running for is only announced if the club hasn't already lined someone up. The club looks at free agents within its reach, then poaches from a club at least 10 reputation points smaller (rarely mid-season), and appoints the best mix of ability and standing it can get. **New:** a club doesn't take back a manager it sacked in the last two years. Managers age, improve until about 50, and retire from 67. Your own board can sack you too, unless sackings are turned off in the save.

**Contracts.** Every manager, you included, has a contract to the end of a season and a yearly wage.
- **Wage:** €2.5M at a club with €100M revenue, scaled by revenue to the power 0.85 and by standing (0.6 + 0.8 × standing/100). That comes to about €4M at a mid-table Premier League club, €12–23M at the giants and under €1M in most second divisions. It is part of the club's running costs, shown on its own line, and counts in the squad-cost rule.
- **Length:** a new contract runs two or three seasons. Managers already in their jobs when the save starts have one to three left (two or three if they arrived this season).
- **Sacked:** the club pays the rest of the contract at once.
- **Poached:** the new club pays the old one twice what is left of his wages (at least half a year's), and only goes for him if it can afford that. When you take another job, your new club pays your old one the same way; the offer shows it, along with the wage.
- **Running out:** each summer, after the board's verdict, a contract that ends that summer is renewed for two seasons unless the club finished more than a tenth of the league below its target; then he leaves. One with a season left is extended by two when the club finished a tenth of the league above target. Your board does the same with you, and always renews if sackings are off. A wage never goes down on renewal.

**Your own manager.** When you start a game you either play as the club's real manager or make your own.
- **The real manager:** his name, age, nationality, career and real reputation, and his usual formation, press and tempo as your first tactics. **New:** you also start with his ability, so boards rate you as him (Flick, 95, can walk into almost any job), and your results move it from there, down as well as up. In matches it adds nothing: the results there are up to you. He is no longer in the free-agent pool.
- **Your own:** name, nationality, age, a background and how you like to play. The real manager is out of work and other clubs can hire him.
- **Background sets your starting reputation:** former international 70, former pro 56, coaching badges 42, complete unknown 28.
- **How you like to play:** formation, press and tempo set your first tactics. Your philosophy is always your current tactics.
- **Difficulty**, chosen on the new-game screen and shown in Save settings. It changes only what your club gets; matches, other clubs and players are the same.

  | | Easy | Normal | Hard |
  |---|---|---|---|
  | Transfer budget (at the start and every summer) | +35%, put in by the owners as cash | real | −25% |
  | Wage budget | +10% | real | −5% |
  | A bad run costs the job after about | three months | two months | six weeks |
  | Board in a bad run (per game) | ×0.5, from 8 games | from 5 games | ×1.3, from 3 games |
  | First season in charge | more time | more time | no grace |
  | Credit for past success | full | full | less |
  | End-of-season verdict (once a real chance) | ×0.6 | – | ×1.25 |
  | What selling clubs ask you | −10% | – | +10% |

  - Saves from before difficulty levels are Normal.
- **Reputation:**
  - it moves each summer with your finish against the board's target;
  - players weigh it against your club's standing: up to 3 points of pull either way, 1 for every 6 points of difference, so an unknown at a big club draws fewer stars;
  - a better-known manager also gets a little more patience from the board.
- **The board:** expects a finish. If you let it, it judges you like any manager, every Monday and at the end of the season.
  - **Where you stand** (the board panel at the top of Home):
    - your job, by the chance of the sack per league game: secure (under 1%), under pressure (under 2%), on thin ice (under 3.5%), on the line; and a confidence score out of 100;
    - the target, where you are, the last five league results;
    - the reasons in plain words (places above or below target, the relegation places, your current run against par, being on course, how you arrived, a quick or patient board, and what gives you more or less time: see below);
    - what the summer would bring if the season ended today.
  - The header shows your job and the transfer budget left on every page.
  - **Warnings in the inbox,** every Monday once you're judged:
    - "The board is concerned" when you slip to under pressure;
    - an ultimatum at on thin ice;
    - a last warning when your job is on the line;
    - "The board is reassured" when you recover from thin ice.
  - **What the board reacts to: a bad run, not a bad week.** From 1,802 real in-season sackings in the game's 14 leagues since 2010-11, matched to every league result and its closing odds:
    - the typical sacking comes about 8 league games (two months) into a run below what the squad should take, some 5 points short; a quarter come within 5 games, a quarter after 13;
    - a run under 3 points short almost never costs a job;
    - only about 1 in 9 sackings comes in a season going better than expected;
    - established managers last about twice as long in a bad run;
    - 79% of clubs name the new manager within a week.
  - **How the game measures your run:** each league game has a par: the points a squad of your rank usually takes, a little more at home, less against a stronger side, and following how the team has actually played (after k games, k/(k+12) of the way), as betting odds do. Your run is the games since your results were last at their best against par, and how many points short you have fallen since.
  - **Your chance of the sack, per league game:**
    - none until the run is 3 points short and has lasted the difficulty's minimum (Easy 8 games, Normal 5, Hard 3), and none before your 5th league game of the season;
    - then 1.5% at 3 points short and 0.75% more per point, at most 5%; 0.6× once the run is past 12 games. Checked by replaying these rules over the 7,000 real club-seasons since 2010-11: they give the real share of seasons with a mid-season sacking (55% at 15+ points below expectation, 40% at 10 to 15 below, about a third at 5 to 10 below);
    - times the club's own patience (from its real sackings, 0.7× to 1.5×), your leeway (below) and the difficulty (Easy 0.5×, Hard 1.3×);
    - none while the club is still on course for its target, at every level: its points plus what its squad usually takes from the games left.
  - **Cups and Europe:** checked against the real Champions League (2011-12 to 2025-26) and the English and German cups (2018-19 on):
    - a European exit, even a giant going out early, made no measurable difference to in-season or summer sackings: the league run decides;
    - a cup exit to a side at the club's level or above made none either;
    - knocked out by a lower-division side: sacked within two weeks about a quarter more often than the league run alone predicts;
    - so in the game a national cup defeat by a lower-division side takes 1 point off your run, a little less than a league defeat (the game's cups only have the top two divisions, so the lower side is never smaller than a second-division club), and the board's reasons name it; other cup and European exits don't count; a trophy still earns credit (below).
  - **The fans: derby defeats** (the game's rivalries list). From 643 real derby defeats since 2010-11, managers were sacked within two weeks 4.7% of the time against 3.4% from the league run alone, and 5.8% after the fiercest derbies. So on top of the defeat itself, a defeat by the rivals takes 1.5 points off your run in the fiercest rivalries and 0.5 in the others, and the board's reasons name it.
  - **The fans** (new; the panel on the Board page, every club in the game): a mood from 0 to 100 (50 content), updated every Monday:
    - recent results: league points over the last nine weeks against par, 3 per point, at most ±25;
    - the season: against the board's target, at most ±5;
    - events, fading by half every 8 weeks: derby win +8/+5/+4 and defeat −8/−5/−4 by rivalry tier, knocked out of the cup by a lower-division side −6, a cup +15, the league +20, promotion +15, relegation −15, a favourite sold −8 (one of the best three, the captain, or an academy product of 3+ years; one of the next three −3), another −8 when he goes to the rivals, a signing as good as the best player +8 (the third best +5).
    - Euphoric from 85, Happy 65, Content 45, Restless 30, Unhappy 20, Angry 10, then Protesting. Results alone can't make fans angrier than unhappy: it takes a derby defeat or a favourite sold on top, so the board (which already judges results) only hears from angry fans (1.1×), protests (1.25×) or euphoria (0.9×), in the season and in the summer.
    - Attendances move with the mood, up to 10% of the usual share of seats either way, and with them matchday income.
    - Your inbox tells you when the mood changes for the worse, or improves to happy; big clubs' protests make the news.
  - **The dressing room:** first-team players (your best 16) unsettled or asking to leave. Two of them is unrest (1.15× the chance in a bad run), three or more a split squad (1.3×), and the board's reasons name them. This is set by design: there is no real record of dressing rooms to fit it to. Results alone rarely unsettle a player, so it mostly reflects how he is managed.
  - **League speed:** your board is also as quick as its league's (above).
  - **Press conferences** (new; Home, and a Press button in the top bar while one is open):
    - before a big game, on the morning of it: a derby, a league game against a side in the top four (after four games) or a cup or European knockout tie; after one of those, and after any defeat by three goals or more;
    - two questions at most: the game or the result first, then one player (one out of form, then one who wants to leave, then one in great form) or, when the board's confidence has fallen below 50, your job;
    - each answer moves the first team's morale (by up to 4), sometimes one player's (up to 6), and the fans' mood (by up to 3), which the board listens to;
    - bold claims are judged by the result: "we're going to win the derby" is +4 with the fans if you do and −6 if you don't; "we fear nobody" before a top side, and "we want to win this competition", are judged on not losing; "he's going nowhere" costs 6 with the fans if you sell him this season;
    - optional: one before a game lapses at kick-off, one after it in three days. Set by design: there is no real record of press conferences to fit. The Board page keeps what the papers have and the claims they'll hold you to.
  - **Where to see it** (new):
    - **Board** (Home → Board): the standing, the target, your form; the season's chart of the board's confidence and the fans' mood, logged every Monday, with today's values as the last point (hover for each week, or show it as a table); the board's reasons in four groups (results and the season, credit, the dressing room and the fans, the board itself); the fans' panel. Home keeps the first three reasons.
    - **Club page:** what the board wants, how patient it is, the fans' mood, the club's rivals with this season's derby scores, honours won in this save and its managers.
    - **Fixtures** marks derbies (one dropdown picks your club or any league, grouped by country in alphabetical order); the **Table** has a Target column: where each board expects its club to finish, green ahead of it and red more than two places behind (after five games).
  - **Time depends on how you arrived:**
    - taking over mid-season: your first 10 league games count half (the board is judging the rebuild);
    - your first season in charge: 0.6× (not on Hard);
    - the real manager carrying on in a save as him gets neither: his real time in the job counts.
  - **Credit:**
    - last season against its target: beaten 0.6×, missed 1.25×, missed twice in a row 1.5×; a season on target wipes the slate;
    - each trophy at the club in the last two seasons: 0.6× (at most down to 0.35×);
    - over two years in the job: 0.8×;
    - your reputation against the club's: from 0.75× (a bigger name) to 1.15×;
    - on Hard, credit that buys time counts for less;
    - at the end of the season, a higher finish than last season: 0.6×.
  - **The board's first message:** on a new save or a new job, the board writes to you instead of announcing an appointment:
    - a new manager: what it thinks of the appointment, whom you replace, where the club stands, what it expects and how long it will give you;
    - the real manager carrying on: how long he's been in charge, how the season is going and where he stands now, with no new-manager grace.
  - **Contract renewals** carry the same leeway: the line for renewing moves from a tenth of the league below target up to a quarter with credit, or down with misses.
  - **You are never sacked out of the blue.** In the season the board only acts after one of those warnings, sent in an earlier week.
  - **The end of the season:** with three league games left, a message gives the board's view of your season and what it means for the summer. Finishing on or above the target, you are kept. Otherwise a summer sacking needs at least a 10% chance before the difficulty counts (under that, you are kept at any level); above it, Easy 0.6×, Hard 1.25×. If you're kept, a message says so.
- **If you're sacked:** the game stops and three or four clubs offer you a job. They are vacancies first, then boards ready for a change, from 30 below your reputation to 6 above it, or the closest clubs if none. Taking one moves you there; the man in charge makes way, and your old club appoints its own manager two days later.
- **Moving clubs (the Jobs screen):** while in work you can apply for any job a caretaker is holding, in any of the game's leagues.
  - **Your chances:** a club picks its manager the way it always does: ability, name, knowing the country, then the luck of the interviews. Your "ability" is where you started (65 for a manager you made, the real man's own if you play as him) moved by your track record: your last two league finishes against your boards' targets (4th and 3rd at a club expected to finish 8th counts like one of the best coaches in the game), the season in progress, and up to 8 points for trophies. You're compared with the best free agent or manager of a smaller club it could get instead, and a club well above your name won't look at you. Each job shows Strong candidate, In the running, Outside chance or No chance, with the reason. **New:** the Jobs page shows the two things boards weigh, your ability (where you started, plus your track record) and your reputation, and each job shows your reputation against the least the club will look at and your ability against the best manager it could get instead. A board looks only at managers whose name is close to its club's, then rates them 70% on ability and 30% on name.
  - **Applying:** the board answers in two days and holds the job for three more while you decide. Taking it moves you at once; your old club puts a caretaker in and appoints its own man.
  - **Clubs coming to you:** a club bigger than yours that is about to appoint, and would pick you, asks you first (always in the summer, a quarter of the time during the season). Turning a job down costs nothing.
  - The game stops when an offer arrives, and the inbox tells you when a job worth a look opens. The screen also lists the jobs that may open soon: boards close to losing patience.
- **Your career:** your profile keeps your record at every club.
- Without a manager (older saves), you are simply "You" and can't be sacked.

**Where to see it:** the Managers screen (who is in charge, free agents, sackings and appointments), each club's page and each manager's profile (philosophy, career, contract), your Jobs screen (your contract) and each club's Finances (the manager's wages, payoffs and compensation).

## 12. International football

**The nations.** 216 national teams, each rated by its Elo on eloratings.net when the save starts. A team's strength then moves with:
- **its squad:** the best XI it can pick from the game's players now against the one it had at the start, at 20 Elo points per rating point, measured against the average nation's change (as stars age and retire, every squad thins a little), at most ±150. Missing places are filled at the level of players outside the game for a nation of that rating. Nations with fewer than 14 players in the game keep their Elo;
- **its results:** an Elo-style form score (K 60 at the World Cup, 50 at the Euros, Copa América and AFCON, 40 in the Nations League and qualifiers) that fades back over about a year and a half.

Russia is suspended.

**A match** is worked out from the two strengths, not played through the match engine: one goal of supremacy per 225 points, 100 points for home advantage (hosts at their own tournament too), about 2.5 goals in an even game. Knockout ties go to extra time and penalties; two-legged ties count aggregate goals (no away goals).

**The competitions.**
- **2026/27 is real** (Wikipedia):
  - the Nations League's four leagues and their groups;
  - Euro 2028 qualifying: the real groups, with the Nations League quarter-finalists placed once the quarter-finals are played. If the game's quarter-finalists differ from the real ones, each one already drawn into a group swaps places with a real one left out;
  - AFCON 2027 qualifying.

  A Start of Season save plays it all from September; a Live save keeps the real results to December. Real autumn 2027 dates move onto the game's windows.
- **The game's cycle after that:**

  | Competition | When | Format |
  |---|---|---|
  | Nations League | League phase September to November of even years; quarter-finals in March, finals in June | Leagues A–C of 4 groups of 4, D of 2 groups of 3; group winners of B, C and D go up, the bottom of A and B and the two worst fourth-placed teams of C go down; League A's top two reach two-legged quarter-finals, then semi-finals, a third-place match and a final |
  | Euro qualifying | March to November the year before, play-offs in March | 12 groups of 4 or 5 (the Nations League quarter-finalists in the groups of 4); group winners and the 8 best runners-up qualify, up to 2 hosts get reserved places, and the rest play off in paths of four (semi-final and final) |
  | Euros (2028, 2032…) | June to July | 24 teams in 6 groups; the top two and the 4 best third-placed teams reach the round of 16; no third-place match. Hosts: England, Ireland, Scotland and Wales in 2028, Italy and Turkey in 2032 |
  | Copa América (2028, 2032…) | June to July | CONMEBOL's ten and CONCACAF's six strongest (standing in for the Gold Cup), 4 groups of 4, quarter-finals on; the USA host in 2028 |
  | AFCON qualifying | September to November the year before (2027's: real, to March) | The 48 strongest of CAF in 12 groups of 4; the top two qualify; in a host's group, the host and the best of the rest |
  | Africa Cup of Nations (2027, 2029…) | June to July | 24 teams in 6 groups, round of 16 with the 4 best third-placed teams, third-place match. Every two years in the summer is an assumption: CAF's plans after 2027 are unsettled |
  | World Cup qualifying | UEFA as for the Euros (group winners qualify, the next best play off); CONMEBOL one group, two to three years; CAF, AFC, CONCACAF and OFC groups, best placed through | Places as in 2026: UEFA 16, CAF 9, AFC 8, CONMEBOL 6, CONCACAF 6, OFC 1, hosts included, plus 2 from a six-team play-off in March of the World Cup year |
  | World Cup (2030, 2034…) | June to July | 48 teams, 12 groups, the top two and 8 best third-placed teams reach the round of 32, third-place match. 2030: Morocco, Portugal and Spain host, Argentina, Paraguay and Uruguay qualify too; 2034: Saudi Arabia. Later hosts the game picks |

  Draws use pots by rating, hosts first; at the World Cup no group has two teams from one confederation (two from UEFA).
- **Windows:** two match days (Thursday and Sunday) around each free Saturday in September, October, November and March, and one in early June.

**Players.**
- **Call-ups:** 23 for a window, 26 for a tournament. That's three keepers and the best of the rest by rating, with enough defenders, midfielders and forwards; injured players stay home. A nation's code from FotMob (Antigua, Lebanon, St Lucia) is matched to FIFA's.
- **When they're away:** players join on the Monday of a window, three days before its first match, or ten days before a tournament, and miss their clubs' matches until the day after their last game. Only the Championship's and LaLiga2's Tuesday rounds and Spain's June play-offs play on in a window, as they really do.
- **Tournaments:** players stay as long as their team is in, then take three weeks' holiday.
- **In a match:** a 4-3-3 of the best available, three to five substitutes, goals shared by position and finishing (some to players outside the game). Players lose condition and add match load. They can get hurt like at their clubs, about 19 injuries per 1,000 caps; an injured player goes back to his club.
- **Record:** caps, goals and tournaments won in this save, on the player page.

**Where to see it:** the International screen (groups, rounds, fixtures and results with scorers, the world rankings, past winners, your internationals). The inbox tells you who is called up.

## 13. Club colours and big moments

- **Two colours a club.** The main one is FotMob's. The second is the club's real one: the first of its official colours on Wikidata that isn't the same colour as the main one (Barcelona garnet and blue, Galatasaray red and yellow, Roma's yellow). Close shades count as one, so Wolves' gold on their orange-gold doesn't count.
  - **No second colour on Wikidata:** it comes from the club's navigation box on Wikipedia, whose colours editors set to the club's. A real colour comes before white or black (Lens gold and red, West Ham claret and sky blue). Between white and black, the box's text colour comes before its border.
  - **Neither:** white or near-black, whichever stands out.
  - **Fixed by hand:** five clubs the sources get wrong (Bayern red and white; Dinamo Zagreb blue and white; Rennes, Guingamp and Gençlerbirliği red and black), and Dortmund's main colour, yellow, where FotMob has a dark gold.
  - **Coverage:** of 321 clubs, 145 from Wikidata, 129 from navigation boxes, 47 white or black. The European guest clubs (51 then, 28 now) are found by a Wikipedia search, taking the first hit Wikidata calls a football club; 40 of them have a colour from a source.
  - Built by `pipeline/club_colours.py`.
- **Your club's colours run through the game.**
  - A band in its two colours tops the screen, over a faint wash of the main colour.
  - **The whole screen is in its two colours.** The darker one tints the background, cards, lines and text; the other is the accent on buttons, the selected tab and highlights. Como is deep blue with white, Dortmund black with yellow, Milan black with red, Bayern dark red with white.
  - A black or grey darker colour leaves the background plain charcoal. When the other colour is black, the accent is the darker colour lightened. A black-and-white club gets silver-white.
  - A dark accent is lightened until it stands out, and the text on it is white or black, whichever reads better.
- **Every club's page and its players' pages** use that club's colours the same way.
- **Picking your club** on a new game.
  - One bar for the league: its arrows step through the leagues.
  - A card in the club's colours: its crest, its stars and its place in the league by strength. The card's arrows, or the keyboard's left and right, step through the league's clubs. The whole page takes the colours of the club you're looking at.
    - **Stars** come from the best eleven's average: five at 84 and up, half a star less for every 3 points.
  - **Beside the card, the club's file:**
    - **The board's expectations:** the league place it will set you, in words (title, Champions League places, Europe, mid-table, avoiding relegation; promotion or the play-offs in a second tier). Also its money, its academy and, in the top leagues, Europe.
    - The ground and its capacity, the manager, and its three best players.
    - Transfer and wage budgets, squad value and size, formation, and the home and away kits.
  - **The target shown is the one your save will get.** A start-of-season save fills squads first, so its targets can differ from a live save's. Both are worked out when the game is built.
- **On match day** the scoreboard and the match report fade each side's kit colour in from its end. The away side wears its second colour when the main ones clash, as on the pitch. **New:** when its second kit is only the home kit turned round (white shirt and red shorts against red and white, as at Manchester United v Arsenal), it wears a change kit instead: navy, yellow, black, sky blue or green, whichever is furthest from both home colours.
- **Trophies.** Winning one fires confetti in the club's two colours from both bottom corners (gold mixed in when the second colour is white or black), with the crowd's roar and applause, and shows the trophy.
  - **League titles** only on the final day, once every league match is played, never on the day the title is safe.
  - **Cups, European trophies and super cups** after the final. A promotion play-off isn't a trophy.
  - **Simulating several days** stops on the day a trophy is won, so it is celebrated that day.
- **Simulating:** the table, fixtures, stats and every other screen update as the days are played, every few seconds (at least 2 seconds apart and six times as long as the last update took to send, so updates cost the simulation about 15% at most). **Stop** on the bar at the bottom ends it after the day being played.
  - **Speed (new):** checks that ran once per transfer candidate or per club now look each squad up once (signing rules, loans, fans' mood, new academies and managers), with exactly the same results. On an emulated mid-range phone on slow 4G: a new save opens in 14 s (was 28) and the month to the first match plays in 31 s (was 74); in Node a new world builds in 1.6 s (was 7.1) and 75 days play in 118 s (was 222).
  - Each trophy is celebrated once per save.
- **Unveilings.** About 5 seconds; Skip ends it.
  - **The contract**, with its real terms, line by line. Both sides sign, and the club's seal goes on. There is no press conference.
  - **You:** on a new save and whenever you take a new job.
    - Your contract: the dates, your salary a year and the board's target.
    - On a new save, "Agreeing terms with" your club shows while the save is made, then the contract.
  - **A new player:** a transfer, a free signing or a loan into your club.
    - **His contract:** his position, the fee (with add-ons, instalments and a sell-on clause), his wage a week, how long it runs and any release clause.
    - **A loan:** when it ends, the share of his wage you pay, and any option or obligation to buy.
  - Each is shown once; a save from before unveilings doesn't replay old signings.
- **Screens.** Every screen uses one kit: club-colour banners only on Home's next match, Finances, Board (shorter), Club (shorter), Save and the player's own page; plain headings everywhere else.
  - **Players** are shown by the back of their shirt in their club's colours, with surname and number, instead of photos. Very dark shirts get a light edge.
  - **Squad:** Team sheet, Tactics, Dressing room, Squad stats (one ranked list by the stat you pick) and Squad list; Training, Academy, Injuries and Contracts (ending this summer, next summer, later) are their own pages.
  - **Player page:** every attribute, goalkeeping included (first for keepers); best positions; one band of value, wage, contract, condition and morale; then Contract and transfer, Talk to him and Career.
  - **Inbox** holds only messages, opened beside the list (full screen on a phone). **Negotiations** list every talk and bid on the left and the conversation with your next step on the right.
  - **Fixtures** show one month at a time with ‹ › to move between months.
  - **Board page:** under the banner, what the board expects, one line each for what it really judges (league finish with a strip of the table marking the target zone and your place, recent results against what the squad should take, cup exits to lower-division sides, derbies, the fans, the dressing room), each marked fine, a worry or against you; then the season's chart and the time you have earned or lost with the board.
- **Formations.** 16: 4-3-3, 4-2-3-1, 4-4-2, 4-1-4-1, 4-4-1-1, 4-5-1, 4-3-2-1, 4-1-2-1-2, 4-2-2-2, 4-2-4, 3-5-2, 3-4-3, 3-4-2-1, 3-4-1-2, 5-3-2, 5-4-1. Each keeps its character (attacking shapes make and give away more chances), but against the mix of shapes real clubs use every one takes 1.21 to 1.49 points a game, so none is a cheat code (`formation-balance.json`, `scripts/calibrate-formations.ts`).
- **Scout search** reads position, age and value from the words ("left back under 23 under €20M") and fills the filters with them; an empty or zero box means no limit, and the filters apply to name searches too.
- **Learning the game (new).**
  - **Guided tour:** a new save opens with a tour of the whole game, 29 stops (28 on a phone, where the budget isn't shown). Four cover the top bar: your club, budget and job, Continue, the sections. Then it opens every page of every section in turn (Home, Board, Inbox, News; the team sheet, tactics and other Squad tabs, Training, Academy, Injuries, Contracts; Fixtures, Calendar, Table, Cups, Stats; Transfers, the position search, Scout; Finances, Managers, Jobs, International; Save), and ends on How to play, then back to Home.
    - Each stop dims the page around the one thing that matters on it, such as the pitch on the team sheet or the budgets on Finances. A tall section is shown from its top, under the top bar. If a page's main thing isn't there, the stop points at the page's link, or shows its card in the middle.
    - A page the tour explained skips its first-visit tip.
    - Next, Back, Skip or Esc; the arrow keys step. Shown once per save.
  - **How to play:** the ? in the top bar, Save → How to play, or the title screen. It covers the first week as five steps, then moving time on, match day, team and tactics, training and the academy, buying, selling, contracts, money and the rules, the board, the world around you and saves. In a game it can run the tour again.
  - **First-visit tips:** the first time you open each main screen, a one-line tip at the top says what it is for; Got it hides it for good on this device. Save → Tips turns them off; How to play brings them all back.
  - **Backups (new):** a save lives only in this browser, and clearing the browser's data deletes it (a site can't see that coming, so it can't warn at that moment).
    - After each season, Home asks for a backup: Download backup saves a `.pitchside` file, Not now waits for the next season. It doesn't ask when a backup was made since the season ended, or when the cloud keeps the save up to date.
    - The Save page's Back up tile says when the last backup on this device was (the save's game date), and the new-game screen says where the save is kept.
  - **No keeper (new):** when your squad has no fit goalkeeper, Home says so under Available (an outfield player would go in goal) and links to the scout. Found in a test save two seasons in, where nobody renewed the keeper's contract.
  - **Selected toggles** (match speed, 2D/3D) are marked by a dark fill and an underline instead of the club's accent, so they can't be mistaken for a button when the accent is white (Arsenal's Pause and the selected speed were both white).

# Injury Report

Injuries in PitchsideGM follow real football:
- how often they happen;
- which ones, and how long each keeps a player out;
- who gets them, from each player's real record;
- what a long one does to a career.

Code:
- engine: `src/engine/injuries.ts`;
- real records: `pipeline/injury_history.py`;
- rotation habits: `pipeline/rotation.py`;
- checks: `scripts/sim-injuries.ts` and `scripts/sim-prospects.ts`.

## 1. The real targets

| Measure | Real figure | Source |
|---|---|---|
| Time-loss injuries per club a season | 44.6 (UEFA); about 43 (top five leagues) | UEFA Elite Club Injury Study, 18 seasons; Howden injury index 2023/24 |
| Matches vs training | 23.8 vs 3.4 injuries per 1000 h; about half of all injuries each | UEFA study |
| How long | 37% a week or less, 43% one to four weeks, 20% longer | UEFA study (2015–2019 seasons) |
| Muscle injuries | 40–46% of all | UEFA study |
| Hamstrings | about a fifth of all; about 8 per 25-man squad a season | UEFA hamstring study, 21 seasons |
| Hamstring recurrences | 18% in the same season, 69% of them within two months (about 12%) | UEFA hamstring study |
| Contact | about a quarter of injuries; three quarters non-contact | UEFA study, 2020 |
| Squad out injured on an average day | about 11% | UEFA study |
| Difference between players | the more injury-prone of two random players is typically hurt 1.8 times as often | published replication study of injury rates in team sports |
| Fixture congestion | two or three days since the last match: about 40% more injuries | the same study; earlier UEFA work |

## 2. Each player's real record

**Sources:**
- **Main source:** an open research dataset of public injury records: 168,290 absences of 34,561 players, from the late 1990s to October 2026. It is kept locally in `pipeline/data/raw/injuries/` and never committed.
- **Players missing from it:**
  - a second open table of top-five-league injuries, 2020/21 to 2024/25;
  - news searches for the 107 key players still missing (regulars, or worth €3M or more).

The news searches are saved in `pipeline/data/injuries_news.json`. They found injuries for 79 of the 107; coverage called two of them injury-prone.

**Matching:**
- Players are matched on birth date and name, with the club to break ties. Where birth dates differ between sources, the full name plus a birth year within one counts.
- Coverage: 4,927 of the 5,456 real players (90%) have a record.
  - Top flights: 89–96% by league.
  - Second tiers: 72–93%.
  - The rest are mostly teenagers and players new to Europe.

**Fragility** is how often a player is injured compared with similar players (1 = typical):
- **Window:** injuries per season since 2016/17, or since he turned 19.
- **Recency:** each season is weighted by how recent it is, halving every 3 years, so Haaland's injury-hit Dortmund years count less than his durable City years.
- **Fairness:** records are fuller for famous players, so each player is compared with others in his division and market-value band.
- **Thin records:** a short or thin record is pulled towards 1.
- **Range:** 0.4 to 4.
- **Spread:** about 0.55 on a log scale. With the recent part added, two random players differ by about the real 1.8 times.

| Player | Fragility | Player | Fragility |
|---|---|---|---|
| Bruno Fernandes | 0.62 | Pedri | 1.52 |
| Virgil van Dijk | 0.65 | Bukayo Saka | 1.54 |
| Declan Rice | 0.75 | Kylian Mbappé | 1.81 |
| Lamine Yamal | 0.84 | Jamal Musiala | 1.93 |
| Phil Foden | 1.05 | Ousmane Dembélé | 2.01 |
| Jude Bellingham | 1.16 | David Alaba | 2.71 |
| Harry Kane | 1.24 | Federico Chiesa | 2.89 |
| Florian Wirtz | 1.42 | Nico Williams | 2.94 |

**Recent injuries** are a player's injury days over the last two years, halving each year. They add to his risk (+30% per 100 days, up to +90%) and fade as he stays fit. Pedri, hurt constantly in 2021–23 and fit since, now carries little of it. A Start of Season save uses the figure as it stood when the season began and forgets later injuries.

Players with no record get a typical fragility that differs from player to player (log-normal around 1).

## 3. The injury model

**Where injuries happen:**
- **Contact (match):** a tackle or a foul.
- **Non-contact (match):** checked every minute of play. The chance rises by 30% for every 10 condition points below 75, so tired players break down. Keepers carry a fifth of the risk.
- **Training:** a daily chance for every fit player at a club. Nobody trains in the June break.
- **Illness:** about 5 absences per club a season, twice as common in winter. It doesn't count towards proneness.

**The risk multiplier** combines:
- fragility;
- recent injuries;
- age: +4% a year over 29 for non-contact injuries, and lay-offs 2% longer a year over 28;
- congestion: 2 days after the last match +40%, 3 days +35%, 4 days +10%;
- workload: recent minutes, halving every 10 days. Above 200, +30% per 100 more, up to +40%. A short gap and a heavy workload are the same tiredness, so only the larger of the two counts;
- the re-injury window.

**Re-injury window:** after a muscle injury the risk is up to doubled at the return and fades over 60 days. In that window half the extra injuries are the same injury again, and a recurrence lasts 25% longer.

**Coming back:** condition drops by 0.35 points per day out, by at most 35.

**The catalogue** has 80 diagnoses in 16 kinds:
- **Shares of each kind** follow the UEFA study.
- **Within a kind**, each diagnosis's share and length come from about 100,000 recorded injuries since 2018. Examples (median days in the records):
  - ankle sprain 21, torn ankle ligaments 38, syndesmosis tear 76;
  - medial ligament tear 46, cartilage damage 185, cruciate ligament tear 243;
  - broken metatarsal 84, broken fibula 113, broken collarbone 61;
  - concussion 12, dislocated shoulder 85, Achilles rupture 204, herniated disc 91, pubalgia 48.
- **Minor cases:** the public records miss most one- to three-day knocks, so each diagnosis also has a minor share (a week or less) set to match the UEFA lengths.
- **Played through:** UEFA's figures come from club medical staff and count every injury that costs a training session; most short knocks never miss a match and are never announced. So 72% of minor knocks (a week or less) and half of those of 8–10 days are played through: the player trains lightly and stays available, and nothing reaches the inbox. Recurrences are never played through. What is left matches the public records fans see.
- **Grades:** muscle injuries are named by how bad they are (tight hamstring, hamstring strain, torn hamstring).

## 4. Calibration: a season with the real match engine

Absences per top-flight club-season against public records (top five leagues, 2020/21 to 2024/25, illness left out), after the played-through knocks:

| Days out | Game | Public records |
|---|---|---|
| 1–7 | 4.8 | 4.8 |
| 8–10 | 2.6 | 2.7 |
| 11–28 | 12.1 | 10.0 |
| 29+ | 10.3 | 10.9 |
| Squad out injured on an average day | 11.2% | about 11% (UEFA) |

The table below is the earlier calibration on UEFA's medical-staff counts, before knocks were played through (now about 30 absences per club-season instead of 45).

Season 2026/27, Start of Season save (seeds 7 and 11 give the same picture; `scripts/sim-injuries.ts`):

| Measure | Game | Real |
|---|---|---|
| Injuries per club-season, top flights | 45.6 | 44.6 |
| Injuries per club-season, second tiers | 43.3 | (no published figure) |
| Share in matches | 52–54% | about 50% |
| Hamstrings per club-season | 7.8–8.4 | about 8 |
| Muscle share | 43.6% | 40–46% |
| A week or less / 1–4 weeks / longer | 38% / 40% / 22% | 37% / 43% / 20% |
| Hamstring recurrences within two months | 13% | about 12% |
| Squad out injured on an average day | 11.7% | about 11% |
| Illness absences per club-season | 4.9 (median 5 days) | about one absence in ten in the records |
| Injuries per player-season by fragility quarter | 0.95 / 1.32 / 1.91 / 3.11 | |
| Match injuries per 100 appearances by workload going in | 3.5 (light) / 4.2 / 4.4 / 4.9 (heaviest) | |
| 120+ day injuries per season, players with 1,800+ minutes the season before | about 0.06 | 0.056 |
| Different diagnoses in one season | 79 | |

## 5. Rotation and overuse

**Real rotation habits.** `pipeline/rotation.py` reads three seasons of real league minutes (2024/25, 2025/26 and this one, players who left included):
- **The measure:** for each club's eleven most-used players, the share of the games he was fit for that he played. Injuries from his record are taken out, so an injury-hit club doesn't look like a rotating one.
- **Weights:** seasons are weighted 25% / 40% / 35%, so the current manager counts most.
- **Depth:** what squad depth predicts (the value drop from the first eleven to the next seven) is taken out, and only the habit left over counts. Depth turned out to explain almost nothing.
- **In the game:** the ranking becomes how much less a player counts at team selection when he played three days ago or carries a heavy workload: 1% for the clubs that rotate least, 8% for those that rotate most.

Results:
- Rotate least: Everton, Werder Bremen, Liverpool, Brentford, Chelsea, Arsenal, Real Madrid (11th), Manchester City (17th).
- Barcelona: 43rd of 198.
- Rotate most among big clubs: Bayern (121st), Atlético (133rd), PSG (187th).

**Overuse.** A player kept in the team through a busy run builds up workload and a higher muscle-injury risk. He doesn't have to get injured; the chance just rises. The effect is kept mild: the published comparison finds a full match in the week before adds little by itself, and the two-or-three-day gap matters more.

## 6. Careers

**Long injuries (120+ days):**
- Most players come back as good as before. Messi and Ronaldo kept their level through injuries; most players with a record like theirs do too.
- **Lasting loss:** some lose 1–4 pace and up to 2 stamina, 10% at 26 rising 6% a year after.
- **Weak spot:** a knee, ankle, Achilles or foot injury stays a weak spot in a quarter of cases (fragility ×1.15).
- **"Never the same":** 3% at 26, rising 1% a year to 12%. The player loses 3–7 overall points that summer and his decline comes earlier (the Hazard and Bale route).
- **Forced retirement:** only after a 200+ day injury, at 0.3% (rising with age). There is also a 0.01% yearly chance of a medical condition (a heart problem, say). Together that is about one player in the whole game a season. Such a player sees out the season injured and retires in the summer, with a news story.

**Neymar-type players** (elite when fit, rarely fit) are simply high fragility: injuries never lower ratings by themselves, so they stay world-class in the games they play.

**Young players:**
- Time out injured costs growth: a whole season out costs 90% of the year's progress (the Ansu Fati route).
- A 120+ day injury at 24 or under lowers the ceiling by 2–5 points in 45% of cases.
- Busts with no injury (the Dele Alli route): each summer a prospect 4+ points below his potential has a 1.2% chance of stalling for good. Twice as likely at professionalism 0, half at 20.

**Season form.** Each summer a player's hidden form for the coming season is drawn:
- most within about 1% of normal;
- 7% slump 3–5% below themselves, twice as likely after 90+ days injured;
- 5% fly 2–3.5% above.

It feeds every match, so a star can have an off season (Foden, Palmer) and come back.

**Five seasons with the real match engine** (seed 7, `scripts/sim-prospects.ts`):

Top prospects (20 or under, potential 82+), 85 of them:

| Group | Made it (within 2 of potential) | 3–7 short | More than 7 short |
|---|---|---|---|
| All | 54% | 36% | 9% |
| With a long injury (30) | 40% | 47% | 13% |
| Without one (55) | 62% | 31% | 7% |

- Made it: Karetsas (80 → 96), Manzambi, Maza (despite two long injuries), Estêvão, Bouaddi, El Mala.
- Held back by injury: Ngumoha (88 potential, best 85 after two long injuries), Vušković, Kroupi, Bergvall.
- Stalled with no injury at all: Yalcouyé, Salinas, Mikey Moore.

Prime stars (24–29, overall 83+), 136 of them:
- 33% had a 120+ day injury in the five seasons. The real rate for players of that age with regular minutes (about 0.05–0.06 a season) gives 25–30%.
- Days out a season: median 57, the most-injured fifth 93 or more.
- 5 were "never the same"; 35% had a slump season.

Whole game: 83 "never the same" in five seasons, 2 forced retirements (0.4 a season).

**Aging.** A ten-season run shows players over 33 falling from 387 to about 150–180 and stars declining steeply after 30. The same run on the code before this update shows the same trend (165 over-33s, Wirtz 72 at 33), so it is an older issue for the next careers work. Injuries add a little to it.

## 7. Injury crises and emergency signings

- **Fielding a team:** a club with fewer than eleven fit players fields the ones closest to returning, rather than failing to name a team.
- **Emergency signings:** outside the windows, a computer club may sign a free agent, as all five leagues allow for players without a club. Spain's medical exception and France's "joker médical" also let a club replace a long-term injured player. It signs when:
  - fewer than 16 players are fit;
  - it has no fit keeper;
  - fewer than 4 defenders or midfielders (or 2 forwards) are fit;
  - or a starter is out 150 days or more.

  It takes the best free agent it can afford for the gap, on a one-year deal, at most one a month. The user can already sign free agents at any time.
- **Cover in the windows:** a player out 60 days or more doesn't count when computer clubs look for gaps, so a long injury to a starter leads to a cover signing.

## 8. Not done yet

- Medical staff, playing a half-fit player, and the injury record on the player screen: these come with the next interface work.
- Rotation is a club habit. Real managers (and their own habits) are a separate feature.
- The public records miss most short knocks, so short injuries follow the UEFA lengths rather than each player's record.

// The website match engine's own numbers the demo uses (home advantage, morale, the score, tiredness,
// cards, saves, injuries, substitutions), printed as JSON for demo/build.py, so the two never drift apart.
import { TUNING, MAX_STOPPAGES } from "../src/engine/match/engine";
import { INJURY_TUNING, CATALOGUE } from "../src/engine/injuries";
import { SEASON_TUNING } from "../src/engine/season";

const T = TUNING, I = INJURY_TUNING;
console.log(JSON.stringify({
  homeAdvantage: T.homeAdvantage, moraleWeight: T.moraleWeight, gameState: T.gameState, fatiguePerMin: T.fatiguePerMin,
  card: T.card, parryCorner: T.shot.parryCorner, rebound: T.shot.rebound, woodwork: T.shot.woodwork,
  maxSubs: 5, maxStoppages: MAX_STOPPAGES, subCheckpoints: [58, 68, 76, 84], subThreshold: [74, 82],
  morale: { win: SEASON_TUNING.moraleWin, draw: SEASON_TUNING.moraleDraw, loss: SEASON_TUNING.moraleLoss },
  injury: { musclePerMinute: I.musclePerMinute, fatiguePer10: I.fatiguePer10, contactPerDuel: I.contactPerDuel,
    playThrough: I.playThrough, playThroughShort: I.playThroughShort, recentWeight: I.recentWeight, recentCap: I.recentCap,
    agePerYear: I.agePerYear, ageLayoffPerYear: I.ageLayoffPerYear },
  catalogue: CATALOGUE,
}));

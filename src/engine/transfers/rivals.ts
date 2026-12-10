/**
 * Club rivalries, by how taboo a direct sale between the two clubs is.
 *
 *   1: once in a generation, and a scandal when it happens (Real Madrid–Barcelona)
 *   2: rare and controversial, but it happens every few years (Fiorentina–Juventus)
 *   3: a real rivalry, but players move between them now and then
 *
 * Rivals who trade players as a matter of course (Bayern buy from Dortmund) are left out.
 * Only first-team players are affected: fringe players and free agents move freely.
 */
export interface Rivalry {
  a: string;
  b: string;
  tier: 1 | 2 | 3;
  /** The two clubs, for people reading this list. */
  names: string;
  /** Why it is in this tier, in one line. */
  evidence: string;
}

/**
 * Researched from rivalry histories and transfer records (December 2026). Rivals who sell
 * to each other as a matter of course are deliberately left out: Bayern–Dortmund,
 * Arsenal–Chelsea, Arsenal–Man City, Liverpool–Chelsea, Milan–Juventus, Barcelona–Atlético.
 */
export const RIVALRIES: Rivalry[] = [
  // Tier 1: once in a generation
  { a: "c8633", b: "c8634", tier: 1, names: "Real Madrid – Barcelona", evidence: "Figo 2000 via release clause; a pig's head was thrown at him at Camp Nou in 2002" },
  { a: "c10260", b: "c8650", tier: 1, names: "Manchester United – Liverpool", evidence: "No direct transfer since Phil Chisnall (United to Liverpool) in 1964" },
  { a: "c8650", b: "c8668", tier: 1, names: "Liverpool – Everton", evidence: "No direct move since Abel Xavier (Everton to Liverpool) in 2002" },
  { a: "c9825", b: "c8586", tier: 1, names: "Arsenal – Tottenham", evidence: "Sol Campbell's 2001 free move to Arsenal caused uproar; Gallas (free, 2010) is one of very few since" },
  { a: "c10261", b: "c8472", tier: 1, names: "Newcastle – Sunderland", evidence: "Last direct move: Jack Colback, free transfer to Newcastle in 2014" },
  { a: "c10252", b: "c8658", tier: 1, names: "Aston Villa – Birmingham City", evidence: "Jota to Villa in 2019 was the first Blues-to-Villa transfer since 1983" },
  { a: "c8602", b: "c8659", tier: 1, names: "Wolves – West Brom", evidence: "Police concerns have kept the derby off a 3pm Saturday kick-off since 1996" },
  { a: "c8466", b: "c8462", tier: 1, names: "Southampton – Portsmouth", evidence: "Direct moves very rare; Quashie (Pompey to Saints, 2005) a notable exception" },
  { a: "c8654", b: "c10004", tier: 1, names: "West Ham – Millwall", evidence: "Direct moves virtually unheard of" },
  { a: "c8344", b: "c10003", tier: 1, names: "Cardiff City – Swansea City", evidence: "Senior direct moves rare; Ivor Allchurch to Cardiff in 1962 is the classic case" },
  { a: "c8655", b: "c8191", tier: 1, names: "Blackburn Rovers – Burnley", evidence: "Direct moves mostly date from the 1950s–60s" },
  { a: "c8302", b: "c8603", tier: 1, names: "Sevilla – Real Betis", evidence: "Per LaLiga only 11 players have played for both clubs, half in LaLiga's early years" },
  { a: "c9783", b: "c9910", tier: 1, names: "Deportivo – Celta Vigo", evidence: "The Galician derby, bitter since the 1920s" },
  { a: "c9869", b: "c8670", tier: 1, names: "Sporting Gijón – Real Oviedo", evidence: "One of Spain's most heated derbies; the 2017 meeting saw police clashes and 12 arrests" },
  { a: "c8306", b: "c9867", tier: 1, names: "Las Palmas – Tenerife", evidence: "Canary Islands derby, rated among the world's 50 greatest rivalries by World Soccer" },
  { a: "c9789", b: "c10189", tier: 1, names: "Borussia Dortmund – Schalke 04", evidence: "Möller's 2000 move to Schalke was seen as betrayal by both sets of fans" },
  { a: "c9790", b: "c8152", tier: 1, names: "Hamburger SV – St. Pauli", evidence: "Dudziak's free move St. Pauli to HSV (2019) is a rare case" },
  { a: "c9904", b: "c9776", tier: 1, names: "Hannover 96 – Eintracht Braunschweig", evidence: "Always classed as high-risk by police" },
  { a: "c8686", b: "c8543", tier: 1, names: "Roma – Lazio", evidence: "Pedro (2021, free) was the first Roma-to-Lazio move since 1985" },
  { a: "c9847", b: "c8592", tier: 1, names: "Paris Saint-Germain – Marseille", evidence: "Fiorèse's direct move to OM in 2004 left him 'hated in both clubs'" },
  { a: "c9748", b: "c9853", tier: 1, names: "Lyon – Saint-Étienne", evidence: "Gomis (2009) seen as betrayal; only about 13 direct transfers ever" },
  // Tier 2: rare and controversial
  { a: "c10260", b: "c8456", tier: 2, names: "Manchester United – Manchester City", evidence: "Tevez joined City after his United contract ended in 2009; Law 1973, Hargreaves 2011" },
  { a: "c8463", b: "c10260", tier: 2, names: "Leeds United – Manchester United", evidence: "Alan Smith branded 'Judas' after his 2004 move; Daniel James to Leeds in 2021" },
  { a: "c10203", b: "c10170", tier: 2, names: "Nottingham Forest – Derby County", evidence: "Nathan Tyson's 2011 move to Derby was controversial; Fornah Forest to Derby in 2023" },
  { a: "c9850", b: "c9902", tier: 2, names: "Norwich City – Ipswich Town", evidence: "Núñez to Ipswich (2025) was the first Norwich-to-Ipswich move since 2001" },
  { a: "c9826", b: "c10204", tier: 2, names: "Crystal Palace – Brighton", evidence: "Glenn Murray, Brighton to Palace on a free in 2011; Dobbie followed in 2013" },
  { a: "c8455", b: "c8586", tier: 2, names: "Chelsea – Tottenham", evidence: "Gus Poyet, Chelsea to Spurs in 2001, is one of very few direct moves" },
  { a: "c8633", b: "c9906", tier: 2, names: "Real Madrid – Atlético Madrid", evidence: "Theo Hernández (2017) broke the clubs' 'gentlemen's pact'" },
  { a: "c8634", b: "c8558", tier: 2, names: "Barcelona – Espanyol", evidence: "Joan García (2025, release clause) was Barça's first signing from Espanyol in 21 years" },
  { a: "c8315", b: "c8560", tier: 2, names: "Athletic Club – Real Sociedad", evidence: "Iñigo Martínez, €32m clause in 2018; La Real let fans swap his shirts" },
  { a: "c9790", b: "c8697", tier: 2, names: "Hamburger SV – Werder Bremen", evidence: "Nordderby; Drobný went directly HSV to Werder in 2016" },
  { a: "c8722", b: "c9788", tier: 2, names: "1. FC Köln – Mönchengladbach", evidence: "Police arrested 205 fans after clashes before the March 2024 Rhine derby" },
  { a: "c8165", b: "c8357", tier: 2, names: "1. FC Nürnberg – Greuther Fürth", evidence: "Frankenderby, the most-played fixture in German football" },
  { a: "c10269", b: "c8295", tier: 2, names: "VfB Stuttgart – Karlsruher SC", evidence: "Even a loan from VfB to KSC was a rare crossing" },
  { a: "c8535", b: "c9885", tier: 2, names: "Fiorentina – Juventus", evidence: "Baggio's 1990 sale sparked riots in Florence; Chiesa (2020) and Vlahović (2022) followed" },
  { a: "c9875", b: "c9885", tier: 2, names: "Napoli – Juventus", evidence: "Higuaín, €90m clause in 2016, went from hero to traitor" },
  { a: "c9885", b: "c9804", tier: 2, names: "Juventus – Torino", evidence: "Ogbonna, Torino to Juve in 2013, was branded a traitor" },
  { a: "c8636", b: "c8564", tier: 2, names: "Inter – Milan", evidence: "Calhanoglu's free move to Inter in 2021 was a shock; Pirlo (2001) and Seedorf (2002) went Inter to Milan" },
  { a: "c8636", b: "c9885", tier: 2, names: "Inter – Juventus", evidence: "Inter fans protested when Cuadrado arrived on a free in 2023" },
  { a: "c10233", b: "c9882", tier: 2, names: "Genoa – Sampdoria", evidence: "Italy's oldest derby; Coda's free move to Samp in 2024 caused controversy" },
  { a: "c6479", b: "c8535", tier: 2, names: "Pisa – Fiorentina", evidence: "Arno rivalry with medieval roots" },
  { a: "c9876", b: "c9877", tier: 2, names: "Hellas Verona – Vicenza", evidence: "Venetian derby with a history of violence" },
  { a: "c6722", b: "c6266", tier: 2, names: "Avellino – Benevento", evidence: "One of the most heated derbies in Campania" },
  { a: "c8588", b: "c8639", tier: 2, names: "Lens – Lille", evidence: "Derby du Nord, 40 km apart" },
  { a: "c9851", b: "c9830", tier: 2, names: "Rennes – Nantes", evidence: "Blas (Nantes to Rennes, 2023) was called a betrayal" },
  { a: "c8550", b: "c8481", tier: 2, names: "Metz – Nancy", evidence: "Derby Lorrain; direct crossings mostly in the 1970s–80s" },
  // Tier 3: happens now and then
  { a: "c8586", b: "c8654", tier: 3, names: "Tottenham – West Ham", evidence: "Carrick and Defoe both joined Spurs from West Ham in 2004" },
  { a: "c9825", b: "c10260", tier: 3, names: "Arsenal – Manchester United", evidence: "Van Persie, Arsenal to United in 2012" },
  { a: "c10267", b: "c10205", tier: 3, names: "Valencia – Villarreal", evidence: "Parejo and Coquelin moved from Valencia to Villarreal in 2020" },
  { a: "c8305", b: "c7854", tier: 3, names: "Getafe – Leganés", evidence: "South Madrid derby; Jonathan Silva sold Leganés to Getafe" },
  { a: "c8177", b: "c8149", tier: 3, names: "Hertha BSC – Union Berlin", evidence: "Tousart (2023) and Schwolow moved Hertha to Union" },
  { a: "c8686", b: "c9875", tier: 3, names: "Roma – Napoli", evidence: "Spinazzola went Roma to Napoli on a free in 2024 without much fuss" },
  { a: "c9831", b: "c9829", tier: 3, names: "Nice – Monaco", evidence: "Saint-Maximin moved directly from Monaco to Nice in 2017" },
];

const byPair = new Map<string, 1 | 2 | 3>();
let indexed = -1;

/** The rivalry tier between two clubs, or null if they aren't rivals. */
export function rivalryTier(a: string, b: string): 1 | 2 | 3 | null {
  if (indexed !== RIVALRIES.length) {
    // Built on first use (and again if a test adds a rivalry).
    byPair.clear();
    for (const r of RIVALRIES) {
      byPair.set(`${r.a}|${r.b}`, r.tier);
      byPair.set(`${r.b}|${r.a}`, r.tier);
    }
    indexed = RIVALRIES.length;
  }
  return byPair.get(`${a}|${b}`) ?? null;
}

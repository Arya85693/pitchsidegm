/**
 * Squad registration and the rules on who a club may sign or field, taken from each league's own
 * texts (docs/Real Academies Report.md lists the sources):
 *
 * - Premier League and Championship: a list of 25, at most 17 not homegrown; under-21s outside it.
 *   The Championship also needs 7 homegrown players on each team sheet (EFL Regs 34.8, 44.9).
 * - Serie A: a list of 25 with 4 places for club-trained and 4 for Italy-trained players, at most
 *   17 others; under-23s outside it (FIGC C.U. 245/A).
 * - Serie B: 18 "over" players, 2 "bandiera" players (4 seasons at the club), under-23s free.
 * - LaLiga and LaLiga2: 25 first-team licences, at most 3 (2) non-EU; academy players under 23 play
 *   on B-team licences (RFEF NRBC 2026/27, Art 22 and 24). No homegrown quota.
 * - Ligue 1 and Ligue 2: at most 4 (2) non-EU players under contract (LFP Charte, Art 553).
 * - Bundesliga: no cap; 12 Germans, 8 locally trained and 4 club-trained are minimums the clubs
 *   plan around (shown, not enforced).
 * - Süper Lig: at most 14 foreign players on the first-team list, 4 of them born in 2004 or later
 *   from 2026/27 (TFF eligibility rules 2025/26, Art 1); players from the Turkic states that the
 *   TFF exempts (Azerbaijan, Kazakhstan, Kyrgyzstan, Uzbekistan, Turkmenistan) don't count.
 * - Pro League: six players trained in Belgium on each team sheet (Belgian FA, since 2011).
 * - Champions League: List A of 25 with 8 places for locally trained players (at most 4 trained
 *   elsewhere in the country); List B for under-21s who have been at the club two years.
 * - Italy: non-EU players from abroad are limited per season (FIGC C.U. 240/A); Serie B may sign none.
 * - FIFA Article 19: no international transfer under 18, except within the EU/EEA from 16.
 *
 * Lists are redrawn while a window is open (best players first) and frozen in between; a player
 * who joins between windows is added only if he fits.
 *
 * The real squads stand as they are when the save begins: every player in one keeps his place on
 * his club's lists (even over a limit) until he is sold or released. Newcomers must fit around
 * them, so the rules take hold as the starting players leave and retire.
 */
import { ageOn, overall } from "./ratings";
import { addDays, seasonStartYear } from "./calendar";
import { isAthletic, mayField, minorMayMove } from "./academy";
import { next, type Rng } from "./rng";
import type { Club, Player } from "./types";
import type { GameWorld } from "./world";
import { EUROPE_IDS } from "./competitions";
import { postInbox } from "./inbox";

export const REGISTRATION_TUNING = {
  /** Spain grants nationality after two years' residence to Ibero-American, Portuguese,
   *  Andorran, Filipino and Equatorial Guinean nationals (Civil Code art. 22); the papers take
   *  time, so each summer after that an eligible player gets it with this chance. */
  spainResidenceYears: 2,
  spainPassportChance: 0.5,
  /** FIFA solidarity: 5% of a fee goes to the clubs that trained the player, 0.25% for each year
   *  at 12 to 15 and 0.5% for each at 16 to 23. Our records give only the club he spent his teens
   *  at, so it gets the share for 12 to 18: 4 x 0.25% + 3 x 0.5%. */
  solidarityShare: 0.025,
};

// ---------------------------------------------------------------------------
// Nationality
// ---------------------------------------------------------------------------

/** EU and EEA states, plus Switzerland (treated as EU by every league here). Curaçao, Guadeloupe
 *  and Martinique players hold Dutch or French passports. The UK left on 1 January 2021. */
const EU = new Set([
  "AUT", "BEL", "BUL", "CRO", "CYP", "CZE", "DEN", "EST", "FIN", "FRA", "GER", "GRE", "HUN", "IRL",
  "ITA", "LVA", "LTU", "LUX", "MLT", "NED", "POL", "POR", "ROU", "SVK", "SVN", "ESP", "SWE",
  "ISL", "NOR", "LIE", "SUI", "CUW", "GLP", "MTQ",
]);
/** Samoa Agreement (formerly Cotonou) states: Spain and France don't count them as non-EU. */
const ACP = new Set([
  "ANG", "BDI", "BEN", "BFA", "BRB", "CGO", "CHA", "CIV", "CMR", "COD", "COM", "CPV", "CTA", "DOM",
  "EQG", "GAB", "GAM", "GHA", "GNB", "GUI", "HAI", "JAM", "KEN", "MAD", "MLI", "MOZ", "MTN", "MWI",
  "NAM", "NGA", "NIG", "RSA", "SEN", "SKN", "SLE", "STL", "SUR", "TAN", "TOG", "TRI", "UGA", "ZAM",
  "ZIM", "ETH", "LBR", "RWA", "SDN", "SOM", "ERI", "DJI", "LES", "SWZ", "BOT", "SEY", "MRI", "STP",
  "BAH", "BLZ", "GUY", "GRN", "DMA", "VIN", "ATG", "CUB", "FIJ", "PNG", "SAM", "SOL", "VAN", "TGA",
]);
/** Association agreements the LFP lists (Malaja case law): France only. */
const FRANCE_ASSOCIATION = new Set(["ALG", "MAR", "TUN"]);
/** Nationals who can become Spanish after two years' residence. */
const SPAIN_FAST = new Set([
  "ARG", "BOL", "BRA", "CHI", "COL", "CRC", "CUB", "DOM", "ECU", "SLV", "GUA", "HON", "MEX", "NCA",
  "PAN", "PAR", "PER", "PUR", "URU", "VEN", "POR", "AND", "PHI", "EQG",
]);

export function passportsOf(p: Player): string[] {
  return [p.nationality, ...(p.passports ?? [])];
}

export function isEu(p: Player): boolean {
  return passportsOf(p).some((c) => EU.has(c));
}

/** Does the player take one of a league's non-EU places? (Only Spain and France have them.) */
export function countsAsNonEu(p: Player, country: string): boolean {
  if (country !== "ESP" && country !== "FRA") return false;
  const all = passportsOf(p);
  if (all.some((c) => EU.has(c) || ACP.has(c))) return false;
  return !(country === "FRA" && all.some((c) => FRANCE_ASSOCIATION.has(c)));
}

/** Non-EU places per league: LaLiga 3, LaLiga2 2, Ligue 1 4, Ligue 2 2. */
export function nonEuCap(leagueId: string): number | null {
  return ({ esp1: 3, esp2: 2, fra1: 4, fra2: 2 } as Record<string, number>)[leagueId] ?? null;
}

/** EU candidate countries the Czech FA counts as European (Ukraine since 2022). */
const EU_CANDIDATES = new Set(["UKR", "SRB", "TUR", "BIH", "ALB", "MKD", "MNE", "MDA", "GEO"]);
const UK = new Set(["ENG", "SCO", "WAL", "NIR"]);

/**
 * Leagues that limit foreign players in a match:
 * - Swiss Super League: at most 5 foreigners on the pitch at once (SFV rules art. 171). EU, EFTA
 *   and UK nationals and players trained in Switzerland are not foreigners.
 * - Greek Super League: at most 5 non-EU players on the pitch at once.
 * - Czech First League: at most 5 players from outside the EU, the EEA and the EU candidates
 *   may play in a match at all (a sixth coming on is a breach).
 */
export const PITCH_LIMITS: Record<string, { max: number; appear?: boolean; label: string; counts: (p: Player, club: Club) => boolean }> = {
  sui1: { max: 5, label: "foreign players", counts: (p, club) => !isEu(p) && !passportsOf(p).some((c) => UK.has(c)) && !countryTrained(p, club) },
  gre1: { max: 5, label: "non-EU players", counts: (p) => !isEu(p) },
  cze1: { max: 5, appear: true, label: "players from outside the EU", counts: (p) => !isEu(p) && !passportsOf(p).some((c) => EU_CANDIDATES.has(c)) },
};

/** The limit for this club in this competition (its own league only), and who it counts. */
export function pitchLimit(club: Club, competitionId: string, squad: Player[]): { ids: string[]; max: number; appear?: boolean; label: string } | null {
  const l = competitionId === club.leagueId ? PITCH_LIMITS[club.leagueId] : undefined;
  if (!l) return null;
  return { ids: squad.filter((p) => l.counts(p, club)).map((p) => p.id), max: l.max, ...(l.appear ? { appear: true } : {}), label: l.label };
}

/** Turkic nationals the TFF doesn't count as foreign. */
const TURKIC = new Set(["AZE", "KAZ", "KGZ", "UZB", "TKM"]);

/** Does the player take one of the Süper Lig's foreign places? */
export function countsAsForeignInTurkey(p: Player): boolean {
  return !passportsOf(p).some((c) => c === "TUR" || TURKIC.has(c));
}

// ---------------------------------------------------------------------------
// Training status
// ---------------------------------------------------------------------------

export function clubTrained(p: Player, club: Club): boolean {
  return p.trainedAt === club.id;
}

/** Trained in the club's country (club-trained included). England and Wales are one system. */
export function countryTrained(p: Player, club: Club): boolean {
  return clubTrained(p, club) || (!!p.trainedIn && p.trainedIn === club.country);
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

type Kind = "club" | "country" | "other";

interface ListRule {
  name: string;
  size: number;
  /** Most "other" players (outside the reserved places). */
  others: number;
  /** Reserved places that players trained elsewhere in the country may take (the rest need
   *  club-trained players). Infinity when any homegrown player will do. */
  countryShare: number;
  /** Players who need no place on the list. */
  exempt: (p: Player) => boolean;
  /** Extra places for a kind of player, beside the list (Serie B's bandiera players). */
  extra?: { size: number; fits: (p: Player) => boolean };
  /** Most players who count as non-EU, if the league has a limit. */
  nonEu?: number;
  /** Most listed players who are not young (Turkey's places held back for young foreigners). */
  older?: { max: number; is: (p: Player) => boolean };
  /** A player with no training record who holds the country's passport counts as trained in it
   *  (Norway and Denmark: our records miss where a third of players grew up). */
  national?: boolean;
}

/** Born on or after 1 January of the given year. */
const bornFrom = (p: Player, year: number) => p.birthDate >= `${year}-01-01`;

function leagueRule(world: GameWorld, club: Club): ListRule | null {
  const y = seasonStartYear(world.meta.season);
  const kind = (p: Player): Kind => (clubTrained(p, club) ? "club" : countryTrained(p, club) ? "country" : "other");
  switch (club.leagueId) {
    case "eng1":
      return { name: "Premier League squad list", size: 25, others: 17, countryShare: Infinity, exempt: (p) => bornFrom(p, y - 21) };
    case "eng2":
      // Championship: under-21s on loan still need a place (Reg 44.9.2).
      return { name: "EFL squad list", size: 25, others: 17, countryShare: Infinity, exempt: (p) => bornFrom(p, y - 21) && !p.loanFrom };
    case "ita1":
      return { name: "Serie A list", size: 25, others: 17, countryShare: 4, exempt: (p) => bornFrom(p, y - 22) };
    case "ita2": {
      // Under-23s are free in 2026/27; from 2027/28 only under-21s (Lega B, 17 Feb 2026).
      const under = y >= 2027 ? y - 21 : y - 23;
      const fourSeasons = (p: Player) => kind(p) === "club" || p.joined <= `${y - 4}-07-01`;
      return {
        name: "Serie B list", size: 18, others: 18, countryShare: Infinity, exempt: (p) => bornFrom(p, under),
        extra: { size: 2, fits: (p) => !p.loanFrom && fourSeasons(p) },
      };
    }
    case "tur1":
      // Only foreign players need a place: 14, at most 10 born before 2004 (shifting a year each season).
      return {
        name: "Süper Lig foreign-player list", size: 14, others: 14, countryShare: Infinity,
        exempt: (p) => !countsAsForeignInTurkey(p),
        older: { max: 10, is: (p) => !bornFrom(p, y - 22) },
      };
    case "nor1":
      // 25 at most; 16 places for players developed in Norway, at least 2 of them at the club (NFF LUS rules).
      return { name: "Eliteserien squad list", size: 25, others: 9, countryShare: 14, exempt: () => false, national: true };
    case "den1":
      // At least 8 home-grown: 4 developed at the club, 4 at another Danish club (Divisionsforeningen).
      return { name: "Superliga squad list", size: 25, others: 17, countryShare: 4, exempt: () => false, national: true };
    case "gre1":
      // At most 7 non-EU players over 23 (raised from 6 for 2026-27); younger and EU players are free.
      return { name: "Super League non-EU list", size: 7, others: 7, countryShare: Infinity, exempt: (p) => isEu(p) || bornFrom(p, y - 23) };
    case "esp1":
    case "esp2":
      // Academy players under 23 play on B-team licences (no first-team place needed).
      return {
        name: "LaLiga first-team licences", size: 25, others: 25, countryShare: Infinity,
        exempt: (p) => p.academy && ageOn(p.birthDate, `${y}-09-01`) < 23,
        nonEu: nonEuCap(club.leagueId)!,
      };
    default:
      return null;
  }
}

/** Champions League List A; List B is the exemption. */
function europeRule(world: GameWorld, club: Club): ListRule {
  const y = seasonStartYear(world.meta.season);
  const twoYears = (p: Player) => p.joined <= addDays(world.meta.date, -730) || (p.academy && clubTrained(p, club));
  return { name: "Champions League List A", size: 25, others: 17, countryShare: 4, exempt: (p) => bornFrom(p, y - 21) && twoYears(p) };
}

/** Would one more player of this kind still fit? */
function fits(rule: ListRule, counts: Record<Kind, number>, kind: Kind, nonEu: number, isNonEu: boolean, older = 0, isOlder = false): boolean {
  if (counts.club + counts.country + counts.other >= rule.size) return false;
  if (isNonEu && rule.nonEu !== undefined && nonEu >= rule.nonEu) return false;
  if (isOlder && rule.older && older >= rule.older.max) return false;
  const others = (c: Record<Kind, number>) => c.other + Math.max(0, c.country - rule.countryShare);
  const next = { ...counts, [kind]: counts[kind] + 1 };
  return kind === "club" || others(next) <= rule.others;
}

export interface Registration {
  rule: string;
  /** Players on the list (exempt players are not counted). */
  listed: string[];
  /** Players left off: they can't play in that competition. */
  out: string[];
}

/** Records the starting squads (new games, and older saves when first loaded). */
export function recordStartingSquads(world: GameWorld): void {
  if (world.startSquads) return;
  world.startSquads = world.meta.date;
  for (const p of Object.values(world.players)) {
    if (!p.clubId || p.retired) continue;
    p.startClubs = p.loanFrom ? [p.clubId, p.loanFrom] : [p.clubId];
  }
}

/** In the club's squad when the save began, and never sold or released since. */
export function fromStartingSquad(p: Player, club: Club): boolean {
  return !!p.startClubs?.includes(club.id);
}

function kindOf(p: Player, club: Club, national = false): Kind {
  if (clubTrained(p, club)) return "club";
  if (countryTrained(p, club)) return "country";
  return national && !p.trainedAt && !p.trainedIn && passportsOf(p).includes(club.country) ? "country" : "other";
}

/**
 * Fill a list best player first. Between windows a `frozen` list stands: its players keep their
 * places (or stay off), and only newcomers are tried in the room left.
 */
function drawList(rule: ListRule, club: Club, squad: Player[], frozen?: Registration): Registration {
  const counts: Record<Kind, number> = { club: 0, country: 0, other: 0 };
  let nonEu = 0;
  let older = 0;
  let extra = 0;
  const listed: string[] = [];
  const out: string[] = [];
  const place = (p: Player, force = false) => {
    const kind = kindOf(p, club, rule.national);
    const n = countsAsNonEu(p, club.country);
    const old = !!rule.older?.is(p);
    // Serie B's bandiera players take their own places first, leaving the main list for others.
    if (rule.extra && extra < rule.extra.size && rule.extra.fits(p)) {
      extra += 1;
      listed.push(p.id);
    } else if (force || fits(rule, counts, kind, nonEu, n, older, old)) {
      counts[kind] += 1;
      if (n) nonEu += 1;
      if (old) older += 1;
      listed.push(p.id);
    } else out.push(p.id);
  };
  const needing = squad.filter((p) => !rule.exempt(p));
  const ovr = new Map(needing.map((p) => [p.id, overall(p)]));
  const best = (a: Player, b: Player) => ovr.get(b.id)! - ovr.get(a.id)!;
  // Players from the starting squad keep their places first, whatever the limits.
  const kept = (p: Player) => fromStartingSquad(p, club);
  if (!frozen) {
    for (const p of needing.filter(kept).sort(best)) place(p, true);
    for (const p of needing.filter((q) => !kept(q)).sort(best)) place(p);
    return { rule: rule.name, listed, out };
  }
  const was = new Set(frozen.listed);
  const wasOut = new Set(frozen.out);
  for (const p of needing.filter((q) => was.has(q.id) || kept(q)).sort(best)) place(p, true);
  for (const p of needing) if (wasOut.has(p.id) && !kept(p)) out.push(p.id);
  for (const p of needing.filter((q) => !was.has(q.id) && !wasOut.has(q.id) && !kept(q)).sort(best)) place(p);
  return { rule: rule.name, listed, out };
}

/** A club's players (not retired). Callers checking many candidates for one club pass it on. */
export function squadAt(world: GameWorld, clubId: string): Player[] {
  return Object.values(world.players).filter((p) => p.clubId === clubId && !p.retired);
}

export interface ClubRegistration {
  league?: Registration;
  europe?: Registration;
}

/**
 * Redraw every club's lists while a window is open; between windows keep them, adding a newcomer
 * (a free agent) only where he fits. Called each day before the matches.
 */
export function updateRegistrations(world: GameWorld, windowIsOpen: boolean | ((club: Club) => boolean)): void {
  const store = (world.registration ??= {});
  const inEurope = europeClubs(world);
  const byClub = new Map<string, Player[]>();
  for (const p of Object.values(world.players)) {
    if (!p.clubId || p.retired) continue;
    const list = byClub.get(p.clubId);
    if (list) list.push(p);
    else byClub.set(p.clubId, [p]);
  }
  for (const club of Object.values(world.clubs)) {
    const squad = byClub.get(club.id) ?? [];
    const prev = store[club.id];
    const rule = leagueRule(world, club);
    const open = typeof windowIsOpen === "function" ? windowIsOpen(club) : windowIsOpen;
    const draw = (r: ListRule, before?: Registration) => drawList(r, club, squad, open ? undefined : before);
    store[club.id] = {
      league: rule ? draw(rule, prev?.league) : undefined,
      europe: inEurope.has(club.id) ? draw(europeRule(world, club), prev?.europe) : undefined,
    };
  }
}

function europeClubs(world: GameWorld): Set<string> {
  const out = new Set<string>();
  for (const f of world.fixtures) {
    if (EUROPE_IDS.has(f.competitionId)) {
      out.add(f.homeId);
      out.add(f.awayId);
    }
  }
  return out;
}

/** Players trained in the country that each league team sheet must hold: the Pro League 6
 *  (Belgian FA), the Championship 7 (EFL Regs 34.8 and 44.9). */
export const SHEET_MINIMUM: Record<string, number> = { bel1: 6, eng2: 7 };

/** Counts towards a team-sheet minimum: trained in the country, or a national of it whose
 *  training club the records don't give (Welsh players count in England). */
export function sheetTrained(p: Player, club: Club): boolean {
  if (countryTrained(p, club)) return true;
  if (p.trainedAt || p.trainedIn) return false;
  return p.nationality === club.country || (club.country === "ENG" && p.nationality === "WAL");
}

/** How many country-trained players this club's team sheet needs for this fixture. */
export function sheetMinimum(club: Club, competitionId: string): number {
  return competitionId === club.leagueId ? SHEET_MINIMUM[club.leagueId] ?? 0 : 0;
}

/** May this player play in this competition for his club (is he on its list, or free of it)? */
export function eligible(world: GameWorld, p: Player, clubId: string, competitionId: string): boolean {
  const reg = world.registration?.[clubId];
  if (!reg) return true;
  const club = world.clubs[clubId];
  const list = EUROPE_IDS.has(competitionId) ? reg.europe : competitionId === club?.leagueId ? reg.league : undefined;
  return !list || !list.out.includes(p.id);
}

// ---------------------------------------------------------------------------
// Signings
// ---------------------------------------------------------------------------

/** Non-EU players a club holds under contract, as Spain or France count them. France also
 *  counts its non-EU players out on loan, all but the first (Charte, Art 553). */
export function nonEuCount(world: GameWorld, club: Club, squad?: Player[]): number {
  const here = (squad ?? squadAt(world, club.id)).filter((p) => countsAsNonEu(p, club.country) && !(club.country === "ESP" && p.academy && ageOn(p.birthDate, world.meta.date) < 23));
  if (club.country !== "FRA") return here.length;
  const away = Object.values(world.players).filter((p) => p.loanFrom === club.id && countsAsNonEu(p, club.country)).length;
  return here.length + Math.max(0, away - 1);
}

const BRITISH = new Set(["ENG", "SCO", "WAL", "NIR"]);

/** Non-EU players an Italian club may still sign from abroad this season (C.U. 240/A). */
export function italyAbroadSlots(world: GameWorld, club: Club, p: Player, known?: Player[]): number {
  if (club.leagueId === "ita2") return 0;
  const squad = known ?? squadAt(world, club.id);
  const held = squad.filter((q) => !isEu(q)).length;
  const signed = (world.transfers ?? []).filter((t) => {
    if (t.toClubId !== club.id || t.season !== world.meta.season) return false;
    const q = world.players[t.playerId];
    const from = t.fromClubId ? world.clubs[t.fromClubId] : null;
    return q && !isEu(q) && (!from || from.country !== "ITA") && !BRITISH.has(q.nationality) && q.nationality !== "ALB";
  }).length;
  // One British and one Albanian player from abroad may come outside the slots (Serie A).
  if (BRITISH.has(p.nationality) || p.nationality === "ALB") {
    const same = (world.transfers ?? []).some((t) => {
      const q = world.players[t.playerId];
      const from = t.fromClubId ? world.clubs[t.fromClubId] : null;
      return t.toClubId === club.id && t.season === world.meta.season && q && (!from || from.country !== "ITA") &&
        (BRITISH.has(p.nationality) ? BRITISH.has(q.nationality) : q.nationality === "ALB");
    });
    if (!same) return 1;
  }
  return Math.max(0, (held === 0 ? 3 : 2) - signed);
}

/** Where the player is coming from: his club's country, or his last club's for a free agent. */
function fromCountry(world: GameWorld, p: Player): string | null {
  if (p.clubId) return world.clubs[p.clubId]?.country ?? null;
  const last = [...(p.history ?? [])].reverse().find((h) => h.clubId);
  return last?.clubId ? world.clubs[last.clubId]?.country ?? null : null;
}

/**
 * Why this club can't sign (or borrow) this player under the rules, or null if it can. Used by
 * the computer clubs and the user alike.
 */
export function signingBlock(world: GameWorld, buyer: Club, p: Player, squad?: Player[]): string | null {
  if (!mayField(buyer, p)) {
    return `${buyer.shortName} only field players born or trained in the Basque Country, and ${p.name} is neither.`;
  }
  const age = ageOn(p.birthDate, world.meta.date);
  const from = fromCountry(world, p);
  if (from && !minorMayMove(age, from, buyer.country, isEu(p))) {
    return `FIFA rules: ${p.name} is ${age} and can't move to another country until he is 18.`;
  }
  const cap = nonEuCap(buyer.leagueId);
  if (cap !== null && countsAsNonEu(p, buyer.country) && !(buyer.country === "ESP" && age < 23 && p.trainedAt === buyer.id)) {
    const held = nonEuCount(world, buyer, squad);
    if (held >= cap) return `${buyer.shortName} already have ${held} non-EU players, the most the league allows (${cap}).`;
  }
  if (buyer.country === "ITA" && !isEu(p) && from !== "ITA" && italyAbroadSlots(world, buyer, p, squad) <= 0) {
    return buyer.leagueId === "ita2"
      ? "Serie B clubs may not sign non-EU players from abroad."
      : `${buyer.shortName} have used this season's places for non-EU players from abroad.`;
  }
  return null;
}

export interface LimitBlock {
  text: string;
  /** The fewest players (weakest first) whose sale, loan or release makes room. */
  makeRoom: Player[];
}

/** Players left off the league list if this squad were drawn afresh. */
function offCount(rule: ListRule, club: Club, squad: Player[]): number {
  return drawList(rule, club, squad).out.length;
}

/**
 * Would signing this player break the club's league list: left off himself, or pushing someone
 * else off? Why, and who has to go first (the weakest listed players of the kind the full places
 * hold). Null when he fits. The user can't agree terms until he does.
 */
export function squadLimitBlock(world: GameWorld, club: Club, p: Player): LimitBlock | null {
  const rule = leagueRule(world, club);
  if (!rule || rule.exempt(p)) return null;
  const squad = squadAt(world, club.id).filter((q) => q.id !== p.id);
  const fitsWith = (sq: Player[]) => offCount(rule, club, [...sq, p]) <= offCount(rule, club, sq);
  if (fitsWith(squad)) return null;
  const listed = new Set(drawList(rule, club, squad).listed);
  const onList = squad.filter((q) => listed.has(q.id));
  const pools: [string, (q: Player) => boolean][] = [];
  if (rule.older?.is(p)) pools.push([`its ${rule.older.max} places for foreign players born before ${seasonStartYear(world.meta.season) - 22} are taken`, (q) => rule.older!.is(q)]);
  if (rule.nonEu !== undefined && countsAsNonEu(p, club.country)) pools.push([`its ${rule.nonEu} non-EU places are taken`, (q) => countsAsNonEu(q, club.country)]);
  const kind = kindOf(p, club, rule.national);
  if (kind === "other" && rule.others < rule.size) {
    pools.push([`its ${rule.others} places for players not trained ${rule.countryShare === Infinity ? "in the country" : "at the club or in the country"} are taken`, (q) => kindOf(q, club, rule.national) === "other"]);
  } else if (kind === "country" && rule.countryShare < Infinity) {
    pools.push([`its places for players not trained at the club are taken`, (q) => kindOf(q, club, rule.national) !== "club"]);
  }
  pools.push([`all ${rule.size + (rule.extra?.size ?? 0)} places are taken`, () => true]);
  for (const [why, like] of pools) {
    const gone: Player[] = [];
    let rest = squad;
    for (const q of onList.filter(like).sort((a, b) => overall(a) - overall(b)).slice(0, 8)) {
      gone.push(q);
      rest = rest.filter((x) => x.id !== q.id);
      if (fitsWith(rest)) {
        const names = gone.map((x) => `${x.name} (${overall(x)})`);
        const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
        return {
          text: `No room for ${p.name} on your ${rule.name}: ${why}. Sell, loan out or release ${gone.length === 1 ? "" : "all of "}${who} first.`,
          makeRoom: gone,
        };
      }
    }
  }
  return { text: `No room for ${p.name} on your ${rule.name}. Make room in your squad first.`, makeRoom: [] };
}

/** Tells the user (once a day per player) what is blocking a signing, with a way to the squad. */
export function noticeSquadLimit(world: GameWorld, p: Player, block: LimitBlock): void {
  postInbox(world, {
    key: `squad-limit-${p.id}-${world.meta.date}`, date: world.meta.date, kind: "club",
    title: `No room to register ${p.name}`,
    body: block.text,
    playerIds: [p.id, ...block.makeRoom.map((q) => q.id)], clubIds: [world.meta.userClubId],
    link: { to: "/squad", label: "Go to your squad" },
  });
}

/**
 * The user's own players left off his league list (back from loan, or too old for an exemption):
 * one message each season, naming who could make way.
 */
export function userListNotices(world: GameWorld): void {
  const club = world.clubs[world.meta.userClubId];
  const reg = club && world.registration?.[club.id]?.league;
  const rule = club && leagueRule(world, club);
  if (!reg || !rule || !reg.out.length) return;
  const squad = squadAt(world, club.id);
  for (const id of reg.out) {
    const p = world.players[id];
    if (!p) continue;
    const others = squad.filter((q) => q.id !== id);
    const block = squadLimitBlock(world, club, p) ?? { text: "", makeRoom: [] };
    const names = block.makeRoom.map((q) => `${q.name} (${overall(q)})`).join(", ");
    postInbox(world, {
      key: `squad-out-${id}-${world.meta.season}`, date: world.meta.date, kind: "club",
      title: `${p.name} can't be registered`,
      body: `There's no place for ${p.name} on your ${rule.name}, so he can't play in the league.`
        + (names ? ` To make room, sell, loan out or release: ${names}.` : others.length ? " Sell, loan or release a player of his kind to make room." : ""),
      playerIds: [id, ...block.makeRoom.map((q) => q.id)], clubIds: [club.id],
      link: { to: "/squad", label: "Go to your squad" },
    });
  }
}

/** Is a club's league list full for a player like this (a signing the computer should skip)? */
export function wouldBeLeftOut(world: GameWorld, club: Club, p: Player, squad?: Player[]): boolean {
  const rule = leagueRule(world, club);
  if (!rule || rule.exempt(p)) return false;
  const reg = drawList(rule, club, [...(squad ?? squadAt(world, club.id)), p]);
  return reg.out.includes(p.id);
}

/**
 * FIFA's solidarity payment on a transfer fee: due on an international move, or on a domestic one
 * when the club that trained him is in another country; never on a purely domestic move.
 */
export function solidarityPayment(world: GameWorld, p: Player, buyer: Club, sellerId: string | null, fee: number): { clubId: string; amount: number } | null {
  if (fee <= 0 || !sellerId || !p.trainedAt) return null;
  const seller = world.clubs[sellerId];
  const trainer = world.clubs[p.trainedAt];
  if (!seller || !trainer || trainer.id === seller.id || trainer.id === buyer.id) return null;
  const international = seller.country !== buyer.country || trainer.country !== buyer.country;
  if (!international) return null;
  return { clubId: trainer.id, amount: Math.round(fee * REGISTRATION_TUNING.solidarityShare) };
}

// ---------------------------------------------------------------------------
// Passports
// ---------------------------------------------------------------------------

/**
 * At the start of a game: a real club over its non-EU limit is not breaking the rules; its extra
 * players must hold papers the records miss (residence, family). Give the longest-serving the
 * league country's passport until the club fits.
 */
export function settleStartingPassports(world: GameWorld): void {
  const capped = Object.values(world.clubs).filter((c) => nonEuCap(c.leagueId) !== null);
  // Only clubs with more non-EU players than places need a look (one pass over the players).
  const seen = new Map<string, number>();
  for (const p of Object.values(world.players)) {
    const c = p.clubId ? world.clubs[p.clubId] : null;
    if (c && countsAsNonEu(p, c.country)) seen.set(c.id, (seen.get(c.id) ?? 0) + 1);
  }
  for (const club of capped) {
    const cap = nonEuCap(club.leagueId)!;
    if ((seen.get(club.id) ?? 0) <= cap) continue;
    const extra = squadAt(world, club.id)
      .filter((p) => countsAsNonEu(p, club.country) && !(club.country === "ESP" && p.academy && ageOn(p.birthDate, world.meta.date) < 23))
      .sort((a, b) => (a.joined < b.joined ? -1 : a.joined > b.joined ? 1 : 0));
    for (const p of extra.slice(0, Math.max(0, nonEuCount(world, club) - cap))) {
      p.passports = [...(p.passports ?? []), club.country];
    }
  }
}

/** Each summer: players at Spanish clubs from Ibero-American countries (and the others the law
 *  names) may become Spanish after two years there. */
export function summerPassports(world: GameWorld, rng: Rng): void {
  const cutoff = addDays(world.meta.date, -Math.round(365.25 * REGISTRATION_TUNING.spainResidenceYears));
  for (const p of Object.values(world.players)) {
    const club = p.clubId ? world.clubs[p.clubId] : null;
    if (!club || club.country !== "ESP" || isEu(p) || p.retired) continue;
    if (!passportsOf(p).some((c) => SPAIN_FAST.has(c)) || p.joined > cutoff) continue;
    if (next(rng) < REGISTRATION_TUNING.spainPassportChance) p.passports = [...(p.passports ?? []), "ESP"];
  }
}

/** Squad screen summary: homegrown and nationality counts next to each rule. */
export function registrationSummary(world: GameWorld, club: Club): { label: string; value: string; ok: boolean }[] {
  const squad = squadAt(world, club.id);
  const reg = world.registration?.[club.id];
  const out: { label: string; value: string; ok: boolean }[] = [];
  const rule = leagueRule(world, club);
  if (rule && reg?.league) {
    const listed = reg.league.listed.map((id) => world.players[id]).filter(Boolean);
    const home = listed.filter((p) => kindOf(p, club, rule.national) !== "other").length;
    const older = rule.older ? listed.filter((p) => rule.older!.is(p)).length : 0;
    const kept = listed.length > rule.size + (rule.extra?.size ?? 0) || (rule.older && older > rule.older.max)
      ? " (over the limit with players from the starting squad: newcomers must wait until some leave)" : "";
    out.push({
      label: rule.name,
      value: (rule.older
        ? `${listed.length} of ${rule.size} places, ${older} of the ${rule.older.max} for players born before ${seasonStartYear(world.meta.season) - 22}`
        : rule.others === rule.size ? `${listed.length} of ${rule.size} places`
        : `${listed.length} of ${rule.size + (rule.extra?.size ?? 0)} places, ${home} trained in ${club.country === "ENG" ? "England" : "the country"}`)
        + kept,
      ok: true,
    });
    if (reg.league.out.length) out.push({ label: "Left off the league list", value: reg.league.out.map((id) => world.players[id]?.name).filter(Boolean).join(", "), ok: false });
  }
  const cap = nonEuCap(club.leagueId);
  if (cap !== null) {
    const n = nonEuCount(world, club);
    out.push({ label: "Non-EU players", value: `${n} of ${cap}`, ok: n <= cap });
  }
  const sheet = SHEET_MINIMUM[club.leagueId];
  if (sheet) {
    const trained = squad.filter((p) => sheetTrained(p, club)).length;
    out.push({ label: `Trained in ${club.country === "BEL" ? "Belgium" : "England or Wales"} (${sheet} on each team sheet)`, value: String(trained), ok: trained >= sheet });
  }
  const limit = PITCH_LIMITS[club.leagueId];
  if (limit) {
    const n = squad.filter((p) => limit.counts(p, club)).length;
    out.push({ label: `${limit.label[0].toUpperCase()}${limit.label.slice(1)} (${limit.max} ${limit.appear ? "may play in a match" : "on the pitch at once"})`, value: String(n), ok: true });
  }
  if (club.country === "GER") {
    const germans = squad.filter((p) => passportsOf(p).includes("GER")).length;
    const local = squad.filter((p) => countryTrained(p, club)).length;
    const own = squad.filter((p) => clubTrained(p, club)).length;
    out.push({ label: "German players (12 needed)", value: String(germans), ok: germans >= 12 });
    out.push({ label: "Locally trained (8 needed, 4 from the club)", value: `${local}, ${own} from the club`, ok: local >= 8 && own >= 4 });
  }
  if (reg?.europe) {
    out.push({ label: "Champions League List A", value: `${reg.europe.listed.length} of 25`, ok: true });
    if (reg.europe.out.length) out.push({ label: "Left off List A", value: reg.europe.out.map((id) => world.players[id]?.name).filter(Boolean).join(", "), ok: false });
  }
  return out;
}

export { isAthletic };

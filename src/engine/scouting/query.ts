/**
 * Plain-English scouting search.
 *
 * Turns a sentence like "fast left back under 23 under €10M" into ScoutFilters. It is a
 * rule-based parser, not an AI model: it is free, instant, works offline, and every rule
 * can be read and tested. Each rule recognises one kind of phrase and removes it from the
 * text, so the same words are never used twice. Rules run longest and most specific
 * first. Whatever is left over is reported back as "not understood".
 */
import type { Attributes, League, Player, Position, PositionGroup } from "../types";
import type { ScoutFilters } from "./filters";

export interface ParsedQuery {
  filters: ScoutFilters;
  /** Human-readable list of what was understood, e.g. "Position: LB". */
  understood: string[];
  /** Words left over that no rule used. */
  leftover: string[];
}

export interface QueryContext {
  leagues: League[];
  players: Player[];
  /** Current season's end year, for "contract expiring". */
  seasonEndYear: number;
}

/** Lowercase, strip accents, normalise dashes and spaces. */
export function normalise(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

const USD_TO_EUR = 0.92;
const GBP_TO_EUR = 1.17;

type PosRule = [RegExp, { positions?: Position[]; groups?: PositionGroup[]; label: string }];

const POSITION_RULES: PosRule[] = [
  [/\b(goal ?keepers?|keepers?|goalies?|gks?|shot[- ]stoppers?)\b/, { positions: ["GK"], label: "Goalkeeper" }],
  [/\b(left[- ]?wing[- ]?backs?|lwbs?)\b/, { positions: ["LWB", "LB"], label: "Left wing-back" }],
  [/\b(right[- ]?wing[- ]?backs?|rwbs?)\b/, { positions: ["RWB", "RB"], label: "Right wing-back" }],
  [/\b(wing[- ]?backs?)\b/, { positions: ["LWB", "RWB", "LB", "RB"], label: "Wing-back" }],
  [/\b(left[- ]?backs?|lbs?)\b/, { positions: ["LB", "LWB"], label: "Left back" }],
  [/\b(right[- ]?backs?|rbs?)\b/, { positions: ["RB", "RWB"], label: "Right back" }],
  [/\b(full[- ]?backs?)\b/, { positions: ["LB", "RB", "LWB", "RWB"], label: "Full-back" }],
  [/\b(cent(?:re|er)[- ]?backs?|cbs?|central defenders?|cent(?:re|er) halves?)\b/, { positions: ["CB"], label: "Centre-back" }],
  [/\b(defenders?|defence|defense)\b/, { groups: ["DEF"], label: "Defender" }],
  [/\b(defensive midfielders?|holding midfielders?|cdms?|dms?|anchors?|number 6|no\.? ?6)\b/, { positions: ["DM"], label: "Defensive midfielder" }],
  [/\b(attacking midfielders?|cams?|ams|(?<!\bi )am|number 10|no\.? ?10|playmakers?|10s)\b/, { positions: ["AM"], label: "Attacking midfielder" }],
  [/\b(central midfielders?|cms?|box[- ]to[- ]box(?: midfielders?)?|number 8|no\.? ?8)\b/, { positions: ["CM"], label: "Central midfielder" }],
  [/\b(left wingers?|lws?|left[- ]sided wingers?)\b/, { positions: ["LW", "LM"], label: "Left winger" }],
  [/\b(right wingers?|rws?|right[- ]sided wingers?)\b/, { positions: ["RW", "RM"], label: "Right winger" }],
  [/\b(wingers?|wide (?:players?|forwards?|midfielders?)|wide men)\b/, { positions: ["LW", "RW", "LM", "RM"], label: "Winger" }],
  [/\b(midfielders?|midfield|mids?)\b/, { groups: ["MID"], label: "Midfielder" }],
  [/\b(strikers?|cent(?:re|er)[- ]forwards?|cfs?|sts?|number 9|no\.? ?9|nines?|goal ?scorers?|targetm[ae]n)\b/, { positions: ["ST"], label: "Striker" }],
  [/\b(forwards?|attackers?)\b/, { groups: ["ATT"], label: "Forward" }],
];

type AttrRule = [RegExp, Partial<Attributes>, string];

const ATTRIBUTE_RULES: AttrRule[] = [
  [/\b(fast|quick|pacey|pacy|rapid|speedy|explosive|lightning)\b/, { pace: 80 }, "Pace 80+"],
  [/\b(good passers?|passers?|great passing|good passing|press resistant|press-resistant)\b/, { passing: 78 }, "Passing 78+"],
  [/\b(creative|vision|chance creators?|creators?)\b/, { vision: 78 }, "Vision 78+"],
  [/\b(dribblers?|dribbling|skil(?:l)?ful|tricky|flair)\b/, { dribbling: 80 }, "Dribbling 80+"],
  [/\b(clinical|finishers?|good finishing|lethal)\b/, { finishing: 80 }, "Finishing 80+"],
  [/\b(good in the air|aerial(?:ly)?(?: dominant| strong)?|headers?|strong in the air)\b/, { aerial: 78 }, "Aerial 78+"],
  [/\b(strong|physical|powerful|robust)\b/, { strength: 80 }, "Strength 80+"],
  [/\b(ball[- ]winners?|tacklers?|tough tackling|aggressive)\b/, { tackling: 78 }, "Tackling 78+"],
  [/\b(reads? the game|intelligent defenders?|good positioning|interceptions?)\b/, { positioning: 78 }, "Positioning 78+"],
  [/\b(tireless|engine|high stamina|work ?horse|hard[- ]working)\b/, { stamina: 80 }, "Stamina 80+"],
  [/\b(crossers?|good crossing|whips? in crosses|delivery)\b/, { crossing: 78 }, "Crossing 78+"],
  [/\b(long shots?|long[- ]range|shoots? from distance|thunderbolts?)\b/, { longShots: 78 }, "Long shots 78+"],
  [/\b(shot[- ]stopping|good reflexes)\b/, { goalkeeping: 80 }, "Goalkeeping 80+"],
];

const NATIONALITIES: [RegExp, string, string][] = [
  [/\benglish\b/, "ENG", "English"], [/\bspanish\b/, "ESP", "Spanish"], [/\bfrench\b/, "FRA", "French"],
  [/\bgerman\b/, "GER", "German"], [/\bitalian\b/, "ITA", "Italian"], [/\bbrazilian\b/, "BRA", "Brazilian"],
  [/\bargentin(?:e|ian)\b/, "ARG", "Argentine"], [/\bportuguese\b/, "POR", "Portuguese"], [/\bdutch\b/, "NED", "Dutch"],
  [/\bbelgian\b/, "BEL", "Belgian"], [/\bcroatian\b/, "CRO", "Croatian"], [/\buruguayan\b/, "URU", "Uruguayan"],
  [/\bcolombian\b/, "COL", "Colombian"], [/\bnorwegian\b/, "NOR", "Norwegian"], [/\bdanish\b/, "DEN", "Danish"],
  [/\bswiss\b/, "SUI", "Swiss"], [/\baustrian\b/, "AUT", "Austrian"], [/\bscottish\b/, "SCO", "Scottish"],
  [/\bwelsh\b/, "WAL", "Welsh"], [/\b(?:american|usmnt)\b/, "USA", "American"], [/\bmoroccan\b/, "MAR", "Moroccan"],
  [/\bsenegalese\b/, "SEN", "Senegalese"], [/\bnigerian\b/, "NGA", "Nigerian"], [/\bivorian\b/, "CIV", "Ivorian"],
  [/\bghanaian\b/, "GHA", "Ghanaian"], [/\bjapanese\b/, "JPN", "Japanese"], [/\b(?:south )?korean\b/, "KOR", "Korean"],
  [/\bserbian\b/, "SRB", "Serbian"], [/\bpolish\b/, "POL", "Polish"], [/\bswedish\b/, "SWE", "Swedish"],
  [/\bturkish\b/, "TUR", "Turkish"], [/\becuadorian\b/, "ECU", "Ecuadorian"], [/\bcameroonian\b/, "CMR", "Cameroonian"],
  [/\balgerian\b/, "ALG", "Algerian"], [/\bmalian\b/, "MLI", "Malian"], [/\bgeorgian\b/, "GEO", "Georgian"],
  [/\bukrainian\b/, "UKR", "Ukrainian"], [/\bczech\b/, "CZE", "Czech"], [/\birish\b/, "IRL", "Irish"],
  [/\bgreek\b/, "GRE", "Greek"], [/\bcanadian\b/, "CAN", "Canadian"], [/\bmexican\b/, "MEX", "Mexican"], [/\bhungarian\b/, "HUN", "Hungarian"],
];

const LEAGUE_ALIASES: [RegExp, (l: League) => boolean, string][] = [
  // The seven smaller leagues first, so "Austrian Bundesliga" doesn't read as Germany's.
  [/\b(scottish premiership|spfl|scotland)\b/, (l) => l.country === "SCO", "Scottish Premiership"],
  [/\b(austrian bundesliga|austria)\b/, (l) => l.country === "AUT", "Austrian Bundesliga"],
  [/\b(swiss super league|switzerland)\b/, (l) => l.country === "SUI", "Swiss Super League"],
  [/\b(greek super league|super league 1|greece)\b/, (l) => l.country === "GRE", "Greek Super League"],
  [/\b(eliteserien|norway)\b/, (l) => l.country === "NOR", "Eliteserien"],
  [/\b(chance liga|czech (?:first )?league|czechia|czech republic)\b/, (l) => l.country === "CZE", "Czech First League"],
  [/\b(danish superliga|superligaen|superliga|denmark)\b/, (l) => l.country === "DEN", "Danish Superliga"],
  [/\b(premier league|epl|prem|england)\b/, (l) => l.country === "ENG", "Premier League"],
  [/\b(la ?liga|spain)\b/, (l) => l.country === "ESP", "LaLiga"],
  [/\b(bundesliga|germany)\b/, (l) => l.country === "GER", "Bundesliga"],
  [/\b(serie a|italy)\b/, (l) => l.country === "ITA", "Serie A"],
  [/\b(ligue 1|ligue un|france)\b/, (l) => l.country === "FRA", "Ligue 1"],
  [/\b(eredivisie|netherlands|holland)\b/, (l) => l.country === "NED", "Eredivisie"],
  [/\b(liga portugal|primeira liga|portugal)\b/, (l) => l.country === "POR", "Liga Portugal"],
  [/\b(super lig|turkey|turkiye)\b/, (l) => l.country === "TUR", "Süper Lig"],
  [/\b(pro league|jupiler|belgium)\b/, (l) => l.country === "BEL", "Pro League"],
];

/** "€10m", "$30 million", "10.5m", "500k", "£40M" → euros (null if not money). */
function money(amount: string, unit: string | undefined, currency: string | undefined): number | null {
  let n = parseFloat(amount);
  if (Number.isNaN(n)) return null;
  const u = (unit ?? "").toLowerCase();
  if (u.startsWith("b")) n *= 1e9;
  else if (u.startsWith("m")) n *= 1e6;
  else if (u.startsWith("k") || u === "thousand") n *= 1e3;
  else if (!currency) return null; // a bare number with no currency or unit isn't money
  else if (n < 1000) n *= 1e6; // "€10" in a transfer context means €10M
  if (currency === "$" || currency === "usd" || currency === "dollars") n *= USD_TO_EUR;
  if (currency === "£" || currency === "gbp" || currency === "pounds") n *= GBP_TO_EUR;
  return Math.round(n);
}

export function parseQuery(input: string, ctx: QueryContext): ParsedQuery {
  let text = " " + normalise(input) + " ";
  const f: ScoutFilters = {};
  const understood: string[] = [];
  const take = (re: RegExp): RegExpMatchArray | null => {
    const m = text.match(re);
    if (m) text = text.replace(m[0], " ");
    return m;
  };

  // 1. "like X" / "similar to X" / "the next X" / "a younger X": a player name.
  const like = text.match(/\b(?:like|similar to|the next|a younger|a cheaper|comparable to|in the mould of)\s+([a-z][a-z .'-]+?)(?=\s+(?:under|below|less|cheaper|for|with|who|that|in|from|aged|age|over|above|at|on|and|but)\b|[,.;]|\s*$)/);
  if (like) {
    const target = findPlayer(like[1].trim(), ctx.players);
    if (target) {
      f.similarTo = target.id;
      understood.push(`Similar to ${target.name}`);
      text = text.replace(like[0], " ");
    }
  }

  // 2. Money: wages first ("wage under €50k", "under 50k a week"), then fees/values.
  const cur = "(€|\\$|£|eur|euros?|usd|dollars|gbp|pounds)?";
  const amt = "(\\d+(?:[.,]\\d+)?)\\s*(bn|billion|b|m|mil|million|mn|k|thousand)?";
  const wageRe = new RegExp(`\\b(?:wages?|salary|earning|earns?)\\s*(?:of\\s*)?(?:under|below|less than|max|up to|<)\\s*${cur}\\s*${amt}\\s*${cur}(?:\\s*(?:a|per|\\/)\\s*(?:week|wk))?|(?:under|below|less than|max|up to|<)\\s*${cur}\\s*${amt}\\s*${cur}\\s*(?:a|per|\\/)\\s*(?:week|wk)`);
  const wm = take(wageRe);
  if (wm) {
    const [a, u, c1, c2] = wm[2] ? [wm[2], wm[3], wm[1], wm[4]] : [wm[6], wm[7], wm[5], wm[8]];
    const v = money(a, u ?? "k", c1 ?? c2 ?? "€");
    if (v) { f.maxWage = v; understood.push(`Wage ≤ ${fmtMoney(v)}/wk`); }
  }
  // Check every "under …" phrase: the first that is money sets the budget. One without a
  // currency or unit ("under 23") is probably an age, so it is left for the age rules.
  const maxRe = new RegExp(`(?:under|below|less than|max(?:imum)?|up to|cheaper than|no more than|<|for)\\s*${cur}\\s*${amt}\\s*${cur}`, "g");
  for (const m of [...text.matchAll(maxRe)]) {
    const v = money(m[2], m[3], m[1] ?? m[4]);
    if (v === null) continue;
    f.maxValue = v;
    understood.push(`Value ≤ ${fmtMoney(v)}`);
    text = text.replace(m[0], " ");
    break;
  }
  const minRe = new RegExp(`(?:over|above|more than|at least|>)\\s*${cur}\\s*${amt}\\s*${cur}`);
  const mm = text.match(minRe);
  if (mm) {
    const v = money(mm[2], mm[3], mm[1] ?? mm[4]);
    if (v !== null) { f.minValue = v; understood.push(`Value ≥ ${fmtMoney(v)}`); text = text.replace(mm[0], " "); }
  }
  if (take(/\b(cheap|bargains?|budget|low[- ]cost|affordable)\b/)) {
    f.maxValue = Math.min(f.maxValue ?? Infinity, 10_000_000);
    understood.push("Value ≤ €10M");
  }

  // 3. Age.
  let m: RegExpMatchArray | null;
  if ((m = take(/\b(?:aged?|between)\s*(\d{2})\s*(?:-|to|and)\s*(\d{2})\b/))) {
    f.minAge = +m[1]; f.maxAge = +m[2]; understood.push(`Age ${m[1]}–${m[2]}`);
  }
  if ((m = take(/\b(?:u|under)[- ]?(\d{2})s?\b(?!\s*(?:goals|assists))/)) && +m[1] <= 45) {
    f.maxAge = +m[1] - 1; understood.push(`Age ≤ ${+m[1] - 1}`);
  }
  if ((m = take(/\b(?:younger than|below the age of|aged under|age under)\s*(\d{2})\b/))) {
    f.maxAge = +m[1] - 1; understood.push(`Age ≤ ${+m[1] - 1}`);
  }
  if ((m = take(/\b(\d{2})\s*(?:or younger|or under|and under|max)\b/))) {
    f.maxAge = +m[1]; understood.push(`Age ≤ ${m[1]}`);
  }
  if ((m = take(/\b(?:over|older than|above)\s*(\d{2})\b(?!\s*(?:goals|assists|rated|overall|%))/)) && +m[1] <= 45) {
    f.minAge = +m[1] + 1; understood.push(`Age ≥ ${+m[1] + 1}`);
  }
  if (take(/\b(wonder ?kids?)\b/)) {
    f.maxAge = Math.min(f.maxAge ?? 99, 21); f.minPotential = 85; understood.push("Wonderkid: age ≤ 21, potential 85+");
  }
  if (take(/\b(high potential|prospects?|talents?|future stars?|youngsters?)\b/)) {
    f.minPotential = Math.max(f.minPotential ?? 0, 82); understood.push("Potential 82+");
  }
  if (take(/\byoung\b/)) {
    f.maxAge = Math.min(f.maxAge ?? 99, 21); understood.push("Age ≤ 21");
  }
  if (take(/\b(experienced|veterans?|older)\b/)) {
    f.minAge = Math.max(f.minAge ?? 0, 29); understood.push("Age ≥ 29");
  }

  // 4. Quality and output.
  if ((m = take(/\b(?:rated|overall|ovr)\s*(\d{2})\s*\+?|\b(\d{2})\s*\+?\s*(?:rated|overall|ovr)\b/))) {
    const v = +(m[1] ?? m[2]); f.minOverall = v; understood.push(`Overall ${v}+`);
  }
  if (take(/\b(world[- ]class|elite|superstars?|best)\b/)) { f.minOverall = Math.max(f.minOverall ?? 0, 85); understood.push("Overall 85+"); }
  if (take(/\b(starters?|first[- ]team|quality|proven)\b/)) { f.minOverall = Math.max(f.minOverall ?? 0, 75); understood.push("Overall 75+"); }
  if ((m = take(/\b(?:at least|with|over|more than)?\s*(\d{1,2})\s*\+?\s*goals?\b/))) { f.minGoals = +m[1]; understood.push(`${m[1]}+ goals this season`); }
  if ((m = take(/\b(?:at least|with|over|more than)?\s*(\d{1,2})\s*\+?\s*assists?\b/))) { f.minAssists = +m[1]; understood.push(`${m[1]}+ assists this season`); }
  if (take(/\b(free agents?|expiring contracts?|contracts? expiring|out of contract|end of contract|on a free|bosman)\b/)) {
    f.contractExpiresBy = ctx.seasonEndYear; understood.push(`Contract ends by ${ctx.seasonEndYear}`);
  }
  if (take(/\btall\b/)) { f.minHeight = 188; understood.push("Height 188 cm+"); }

  // 5. Attributes.
  for (const [re, attrs, label] of ATTRIBUTE_RULES) {
    if (take(re)) {
      f.minAttrs = { ...(f.minAttrs ?? {}), ...attrs };
      understood.push(label);
    }
  }

  // 6. Positions (more than one allowed: "left back or wing-back").
  const positions = new Set<Position>();
  const groups = new Set<PositionGroup>();
  for (const [re, rule] of POSITION_RULES) {
    if (take(re)) {
      rule.positions?.forEach((p) => positions.add(p));
      rule.groups?.forEach((g) => groups.add(g));
      understood.push(`Position: ${rule.label}`);
    }
  }
  if (positions.size) f.positions = [...positions];
  if (groups.size) f.groups = [...groups];

  // 7. League, then nationality (so "Austrian Bundesliga" is a league, not an Austrian in Germany).
  const leagueIds: string[] = [];
  for (const [re, pick, label] of LEAGUE_ALIASES) {
    if (take(re)) {
      const l = ctx.leagues.find(pick);
      if (l) { leagueIds.push(l.id); understood.push(`League: ${label}`); }
    }
  }
  if (leagueIds.length) f.leagueIds = leagueIds;
  const nats: string[] = [];
  for (const [re, code, label] of NATIONALITIES) if (take(re)) { nats.push(code); understood.push(`Nationality: ${label}`); }
  if (nats.length) f.nationalities = nats;

  const filler = new Set(["a", "an", "the", "find", "me", "show", "get", "who", "is", "are", "with", "and", "or", "in", "from", "for", "players", "player", "someone", "somebody", "i", "am", "we", "we're", "im", "need", "want", "looking", "look", "search", "of", "to", "that", "can", "good", "great", "decent", "top", "on", "at", "plays", "playing", "years", "year", "old", "y/o", "yo", "but", "please", "euro", "euros", "million", "m", "valued", "value", "worth", "price", "fee", "a", "some", "any", "type", "kind", "like", "similar", "be", "less", "than", "under", "over", "max", "up", "s", "'s"]);
  const leftover = text.split(/[\s,.;!?]+/).filter((w) => w && !filler.has(w));
  return { filters: f, understood, leftover };
}

/** A name with accents and special letters folded, so "odegaard" finds "Ødegaard". */
function foldName(text: string): string {
  return normalise(text)
    .replace(/ø/g, "o").replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/ß/g, "ss")
    .replace(/ł/g, "l").replace(/đ/g, "d").replace(/ı/g, "i");
}

/**
 * Players whose name matches what was typed: every word starts part of the name
 * ("bruno fer", "de bruyne"), or the letters run on from the start of a part ("ngolo" for
 * "N'Golo Kanté"), but not from the middle of one ("saka" does not find "Wan-Bissaka").
 * The full name typed comes first, then a matching surname, then the most valuable.
 */
export function searchByName(text: string, players: Player[], limit = 12): Player[] {
  const words = foldName(text).split(/[\s'’.-]+/).filter(Boolean);
  const compact = words.join("");
  if (compact.length < 3) return [];
  const hits: { p: Player; score: number }[] = [];
  for (const p of players) {
    if (p.retired) continue;
    const name = foldName(p.name);
    const parts = name.split(/[\s'’.-]+/).filter(Boolean);
    const byWords = words.every((w) => parts.some((part) => part.startsWith(w)));
    const runOn = compact.length >= 4 && parts.some((_, i) => parts.slice(i).join("").startsWith(compact));
    if (!byWords && !runOn) continue;
    const score = parts.join("") === compact ? 3 : parts[parts.length - 1] === compact ? 2 : 1;
    hits.push({ p, score });
  }
  hits.sort((a, b) => b.score - a.score || b.p.value - a.p.value);
  return hits.slice(0, limit).map((h) => h.p);
}

/** Find a player by name: exact, then surname, then "contains", preferring better players. */
export function findPlayer(name: string, players: Player[]): Player | undefined {
  const q = normalise(name);
  if (q.length < 3) return undefined;
  const scored: { p: Player; score: number }[] = [];
  for (const p of players) {
    const n = normalise(p.name);
    const parts = n.split(" ");
    let score = 0;
    if (n === q) score = 100;
    else if (parts[parts.length - 1] === q || parts[0] === q) score = 80;
    else if (n.includes(q)) score = 60;
    else if (q.split(" ").every((w) => n.includes(w))) score = 50;
    if (score) scored.push({ p, score: score + p.value / 1e9 });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.p;
}

function fmtMoney(v: number): string {
  if (v >= 1e6) return `€${+(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `€${Math.round(v / 1e3)}K`;
  return `€${v}`;
}

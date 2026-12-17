/**
 * Every name the spoken commentary has to say, with the language that decides how it is said.
 *   npx tsx scripts/commentary-names.ts
 * Writes pipeline/commentary/build/names.json for pipeline/commentary/generate.py.
 *
 * Players: every real player (league squads, European opponents, youth) by the name commentators
 * call him (src/ui/commentary/names.ts), and every surname, nickname and suffix the game's name lists
 * can give a made-up player, so academy players are covered in every season to come. Clubs: each
 * club's short name. The language is the player's nationality's (or, for the name lists, the
 * heritage group's): "en" names go to the English reader, "translit" ones (Korean, Japanese,
 * Russian, Arabic... written in English letters) are read as they look, the rest by espeak-ng in that
 * language, then turned into the sounds an English TV commentator uses.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { callName, fileId, nameKey } from "../src/ui/commentary/names";

const EN = "en", TR = "translit";
/** Nationality to language. Anything missing reads as English. */
const NATION: Record<string, string> = {
  ENG: EN, SCO: EN, WAL: EN, NIR: EN, IRL: EN, USA: EN, CAN: EN, AUS: EN, NZL: EN, JAM: EN, TRI: EN, GHA: EN, NGA: EN, GAM: EN, SLE: EN, LBR: EN,
  KEN: EN, UGA: EN, ZAM: EN, ZIM: EN, RSA: EN, BER: EN, BRB: EN, GRN: EN, ATG: EN, BAH: EN, CAY: EN, MSR: EN, SKN: EN, LCA: EN, VIN: EN, GUY: EN,
  FRA: "fr-fr", BEL: "nl", SUI: "de", LUX: "fr-fr", MON: "fr-fr", SEN: "fr-fr", CIV: "fr-fr", CMR: "fr-fr", MLI: "fr-fr", GUI: "fr-fr", BFA: "fr-fr",
  COD: "fr-fr", CGO: "fr-fr", GAB: "fr-fr", TOG: "fr-fr", BEN: "fr-fr", NIG: "fr-fr", CHA: "fr-fr", CTA: "fr-fr", MTN: "fr-fr", MAD: "fr-fr",
  HAI: "fr-fr", MAR: "fr-fr", ALG: "fr-fr", TUN: "fr-fr", COM: "fr-fr", BDI: "fr-fr", RWA: "fr-fr", DJI: "fr-fr", GLP: "fr-fr", MTQ: "fr-fr", GUF: "fr-fr",
  GER: "de", AUT: "de", LIE: "de", ESP: "es", ARG: "es", URU: "es", COL: "es", CHI: "es", PER: "es", ECU: "es", PAR: "es", BOL: "es", VEN: "es",
  MEX: "es", CRC: "es", HON: "es", PAN: "es", SLV: "es", GUA: "es", NCA: "es", CUB: "es", DOM: "es", PUR: "es", EQG: "es", AND: "ca",
  POR: "pt", BRA: "pt-br", ANG: "pt", CPV: "pt", GNB: "pt", MOZ: "pt", STP: "pt", ITA: "it", SMR: "it", MLT: "it",
  NED: "nl", SUR: "nl", ARU: "nl", CUW: "nl", POL: "pl", CZE: "cs", SVK: "sk", SVN: "sl", CRO: "hr", BIH: "bs", SRB: "sr", MNE: "sr", MKD: "hr",
  ALB: "sq", KVX: "sq", ROU: "ro", MDA: "ro", HUN: "hu", TUR: "tr", AZE: "az", SWE: "sv", NOR: "nb", DEN: "da", FIN: "fi", ISL: "is", FRO: "da",
  EST: "et", LVA: "lv", LTU: "lt", GRE: TR, CYP: TR, BUL: TR, RUS: TR, UKR: TR, BLR: TR, GEO: TR, ARM: TR, KAZ: TR, UZB: TR, ISR: TR,
  JPN: TR, KOR: TR, PRK: TR, CHN: TR, HKG: TR, TPE: TR, VIE: TR, THA: TR, IDN: TR, MAS: TR, PHI: EN, IRN: TR, IRQ: TR, KSA: TR, EGY: TR,
  JOR: TR, LBN: TR, SYR: TR, PLE: TR, QAT: TR, UAE: TR, KUW: TR, BHR: TR, OMA: TR, YEM: TR, LBY: TR, SUD: TR, AFG: TR, PAK: TR, IND: TR,
  BAN: TR, SRI: TR, ETH: TR, ERI: TR, SOM: TR, TAN: EN, CAM: TR,
};
/** Heritage groups in the name lists whose names follow another language than their nation's. */
const GROUP: Record<string, string> = {
  spanish: "es", hispanic: "es", latin_american: "es", mestizo: "es", catalan: "ca", basque: "eu", portuguese: "pt", brazilian: "pt-br",
  lusophone_african: "pt", italian: "it", swiss_italian: "it", southern_european: "it", turkish: "tr", native_turkish: "tr", polish: "pl",
  romanian: "ro", hungarian: "hu", flemish: "nl", surinamese: "nl", antillean: "nl", walloon_brussels: "fr-fr", francophone: "fr-fr",
  swiss_french: "fr-fr", native_francophone: "fr-fr", moroccan: "fr-fr", maghrebi: "fr-fr", swiss_german: "de", balkan: "hr",
  native_bosniak: "bs", native_serb: "sr", native_croat: "hr", albanian: "sq", kosovar_albanian: "sq", native_albanian: "sq",
  native_bosniak_albanian: "sq", russian: TR, native_russian: TR, eastern_european: TR, asian: TR, east_asian: TR, japanese_brazilian: TR,
  south_asian: TR, south_asian_muslim: TR, indian: TR, middle_eastern: TR, arab: TR, native_arab: TR, african_american: EN, caribbean: EN,
  native_english: EN, native_anglophone: EN, west_african: EN, east_african: EN, central_african: "fr-fr",
};

interface Entry { key: string; id: string; text: string; lang: string; kind: "player" | "club"; count: number; votes: Record<string, number> }
const players = new Map<string, Entry>(), clubs = new Map<string, Entry>();
/**
 * A name is said in the language most of its bearers speak: each real player votes 3 for his
 * nationality's, each name pool 1 (Díaz is Spanish even if the first Díaz found is French).
 */
function add(map: Map<string, Entry>, text: string, lang: string, kind: Entry["kind"], strong: boolean) {
  if (!text || /\d/.test(text)) return;
  const key = nameKey(text);
  let e = map.get(key);
  if (!e) map.set(key, (e = { key, id: fileId(key), text, lang, kind, count: 0, votes: {} }));
  if (strong && e.count < 1000) e.count += 1000;
  e.count++;
  e.votes[lang] = (e.votes[lang] ?? 0) + (strong ? 3 : 1);
  e.lang = Object.entries(e.votes).sort((a, b) => b[1] - a[1])[0][0];
}

const world = JSON.parse(readFileSync("public/data/world.json", "utf-8"));
const nameData = JSON.parse(readFileSync("public/data/names.json", "utf-8"));
const real = [...world.players, ...(world.europe?.players ?? []), ...((world.youth?.players ?? world.youth ?? []) as unknown[]).filter((p): p is { name: string; nationality: string } => !!p && typeof (p as { name?: unknown }).name === "string")];
for (const p of real) add(players, callName(p.name, p.nationality), NATION[p.nationality] ?? EN, "player", true);
for (const [nation, n] of Object.entries(nameData) as [string, { groups: { id: string; last: [string, number][] }[]; nick?: { names: [string, number][] }; suffix?: [string, number][] }][]) {
  for (const g of n.groups) {
    const lang = GROUP[g.id] ?? NATION[nation] ?? EN;
    for (const [last] of g.last) add(players, callName(`X ${last}`, nation), lang, "player", false);
  }
  for (const [nick] of n.nick?.names ?? []) add(players, nick, NATION[nation] ?? EN, "player", false);
  for (const [suffix] of n.suffix ?? []) add(players, suffix, NATION[nation] ?? EN, "player", false);
}
for (const c of [...world.clubs, ...(world.europe?.others ?? [])]) add(clubs, c.shortName ?? c.name, NATION[c.country] ?? EN, "club", true);

// The generator names files by id: two names on one id would share a recording.
const ids = new Map<string, string>();
for (const e of [...players.values(), ...clubs.values()]) {
  const prev = ids.get(e.kind + e.id);
  if (prev && prev !== e.key) throw new Error(`File id clash: "${prev}" and "${e.key}"`);
  ids.set(e.kind + e.id, e.key);
}
mkdirSync("pipeline/commentary/build", { recursive: true });
const strip = ({ votes: _, ...e }: Entry) => e;
const out = { players: [...players.values()].sort((a, b) => b.count - a.count).map(strip), clubs: [...clubs.values()].map(strip) };
writeFileSync("pipeline/commentary/build/names.json", JSON.stringify(out));
const byLang = new Map<string, number>();
for (const e of out.players) byLang.set(e.lang, (byLang.get(e.lang) ?? 0) + 1);
console.log(`${out.players.length} player names, ${out.clubs.length} clubs`);
console.log([...byLang.entries()].sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l} ${n}`).join(", "));

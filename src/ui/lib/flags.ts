/**
 * National flags from flag-icons (MIT). The game stores football country codes (ENG, GER,
 * NED); the flags are named by ISO codes (gb-eng, de, nl). Each flag loads only when shown.
 */
const ISO: Record<string, string> = {
  AFG: "af", ALB: "al", ALG: "dz", AND: "ad", ANG: "ao", ARG: "ar", ARM: "am", AUS: "au", AUT: "at", AZE: "az",
  BAN: "bd", BDI: "bi", BEL: "be", BEN: "bj", BFA: "bf", BIH: "ba", BLR: "by", BOL: "bo", BRA: "br", BRB: "bb",
  BUL: "bg", CAN: "ca", CGO: "cg", CHA: "td", CHI: "cl", CHN: "cn", CIV: "ci", CMR: "cm", COD: "cd", COL: "co",
  COM: "km", CPV: "cv", CRC: "cr", CRO: "hr", CTA: "cf", CUW: "cw", CYP: "cy", CZE: "cz", DEN: "dk", DOM: "do",
  ECU: "ec", EGY: "eg", ENG: "gb-eng", EQG: "gq", ESP: "es", EST: "ee", FIN: "fi", FRA: "fr", FRO: "fo", GAB: "ga",
  GAM: "gm", GEO: "ge", GER: "de", GHA: "gh", GLP: "gp", GNB: "gw", GRE: "gr", GUI: "gn", GUF: "gf", HAI: "ht",
  HON: "hn", HUN: "hu", IDN: "id", IRL: "ie", IRN: "ir", IRQ: "iq", ISL: "is", ISR: "il", ITA: "it", JAM: "jm",
  JOR: "jo", JPN: "jp", KAZ: "kz", KEN: "ke", KOR: "kr", KSA: "sa", KVX: "xk", LBR: "lr", LBY: "ly", LIB: "lb",
  LTU: "lt", LUX: "lu", LVA: "lv", MAD: "mg", MAR: "ma", MAS: "my", MDA: "md", MEX: "mx", MKD: "mk", MLI: "ml",
  MLT: "mt", MNE: "me", MOZ: "mz", MTN: "mr", MTQ: "mq", MWI: "mw", NAM: "na", NED: "nl", NGA: "ng", NIG: "ne",
  NIR: "gb-nir", NOR: "no", NZL: "nz", PAN: "pa", PAR: "py", PER: "pe", PHI: "ph", PLE: "ps", POL: "pl", POR: "pt",
  PUR: "pr", QAT: "qa", ROU: "ro", RSA: "za", RUS: "ru", SCO: "gb-sct", SEN: "sn", SKN: "kn", SLE: "sl", SRB: "rs",
  STL: "lc", SUI: "ch", SUR: "sr", SVK: "sk", SVN: "si", SWE: "se", SYR: "sy", TAN: "tz", THA: "th", TOG: "tg",
  TRI: "tt", TUN: "tn", TUR: "tr", UAE: "ae", UGA: "ug", UKR: "ua", URU: "uy", USA: "us", UZB: "uz", VEN: "ve",
  WAL: "gb-wls", ZAM: "zm", ZIM: "zw",
};

const FILES = import.meta.glob<string>("/node_modules/flag-icons/flags/4x3/*.svg", { query: "?url", import: "default" });

export function isoOf(code: string): string | null {
  return ISO[code] ?? null;
}

/** The flag's address, or null when the game has no flag for this country. */
export async function flagUrl(code: string): Promise<string | null> {
  const iso = isoOf(code);
  const load = iso ? FILES[`/node_modules/flag-icons/flags/4x3/${iso}.svg`] : undefined;
  return load ? load() : null;
}

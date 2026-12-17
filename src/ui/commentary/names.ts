/**
 * The name a commentator calls a player by, and the audio file it is recorded in.
 *
 * TV commentators say the surname: "Saka", "de Jong" (with its particles), "Vinícius" for Vinícius
 * Júnior, the family name for Korean and Chinese players whichever order their name is written in,
 * and one-word names whole ("Richarlison"). Every name the game can produce (real players and the
 * name lists made-up players are drawn from) is recorded once, by scripts/commentary-names.ts and
 * pipeline/commentary/generate.py, in a file named after a hash of the called name.
 */

const PARTICLES = new Set(["de", "van", "der", "den", "da", "das", "do", "dos", "di", "del", "della", "le", "la", "du", "von", "ter", "ten", "el", "al", "ben", "bin", "mac", "st", "st."]);
const SUFFIXES = new Set(["júnior", "junior", "jr", "jr.", "jnr"]);
/** Where a name is usually written family name first, or mixed: the family name is the token without a hyphen. */
const FAMILY_FIRST = new Set(["KOR", "PRK", "CHN", "HKG", "TPE", "VIE", "CAM"]);

/** Players TV calls by another name than the surname. */
const KNOWN_AS: Record<string, string> = {
  "Lautaro Martínez": "Lautaro", "Enzo Fernández": "Enzo", "Bernardo Silva": "Bernardo", "Gabriel Magalhães": "Gabriel",
  "João Pedro": "João Pedro", "Igor Thiago": "Igor Thiago", "Thiago Silva": "Thiago Silva", "Fermín López": "Fermín",
  "Nico Williams": "Nico Williams", "Iñaki Williams": "Iñaki Williams", "Vinícius Júnior": "Vinícius",
};

export function callName(name: string, nationality?: string | null): string {
  const known = KNOWN_AS[name.trim()];
  if (known) return known;
  const t = name.trim().split(/\s+/).filter(Boolean);
  if (t.length <= 1) return t[0] ?? "";
  if (nationality && FAMILY_FIRST.has(nationality)) return t.find((x) => !x.includes("-")) ?? t[0];
  let end = t.length - 1;
  if (SUFFIXES.has(t[end].toLowerCase()) && end > 0) end--;
  let start = end;
  while (start > 1 && PARTICLES.has(t[start - 1].toLowerCase())) start--;
  return t.slice(start, end + 1).join(" ");
}

/** The lookup key of a called name: the same name from any player shares one recording. */
export function nameKey(called: string): string {
  return called.normalize("NFC").toLowerCase().trim();
}

/** A short stable file id for a key (32-bit FNV-1a, base 36). The generator checks for clashes. */
export function fileId(key: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

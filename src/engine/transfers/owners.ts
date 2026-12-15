/**
 * Clubs with the same owner (multi-club ownership, as it stood in 2025): they lend each other
 * players readily, the bigger club sending young players to the smaller one to play (Chelsea to
 * Strasbourg, Manchester City to Girona and Palermo). Only clubs in the game's leagues.
 */
export const OWNERSHIP_GROUPS: Record<string, string[]> = {
  BlueCo: ["c8455", "c9848"], // Chelsea, Strasbourg
  "City Football Group": ["c8456", "c7732", "c8540", "c10242", "c6702"], // Man City, Girona, Palermo, Troyes, Lommel
  "Red Bull": ["c178475", "c10013"], // RB Leipzig, Salzburg
  "Tony Bloom": ["c10204", "c7978"], // Brighton, Union St.Gilloise
  "Matthew Benham": ["c9937", "c8113"], // Brentford, Midtjylland
  "Evangelos Marinakis": ["c10203", "c8638", "c7841"], // Nottingham Forest, Olympiacos, Rio Ave
  Pozzo: ["c8600", "c9817"], // Udinese, Watford
  RedBird: ["c8564", "c9941"], // Milan, Toulouse
  "Black Knight": ["c8678", "c8689"], // Bournemouth, Lorient
  Friedkin: ["c8686", "c8668"], // Roma, Everton
  INEOS: ["c10260", "c9831"], // Manchester United, Nice
  "V Sports": ["c10252", "c7844"], // Aston Villa, Vitória de Guimarães
};

const OWNER_OF = new Map(Object.entries(OWNERSHIP_GROUPS).flatMap(([g, ids]) => ids.map((id) => [id, g] as const)));

/** Whether two clubs share an owner. */
export function sameOwner(a: string, b: string): boolean {
  const g = OWNER_OF.get(a);
  return a !== b && g !== undefined && g === OWNER_OF.get(b);
}

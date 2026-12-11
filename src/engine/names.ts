/**
 * Names for generated players that sound like they come from their country.
 *
 * For each nation with data (public/data/names.json, built by pipeline/names.py) a name is drawn
 * the way real names are spread: first a heritage group (most English boys have English names,
 * some have South Asian, West African or Caribbean ones), then a first name and a surname by how
 * common they really are (official birth and surname statistics where they exist). The lists hold
 * the most common names only, so part of the time a native name comes from the real players of
 * that nation instead, which gives the long tail of rarer names. Nations without data use those
 * players' names alone.
 *
 * Naming customs: family name first where players are known that way in Europe (Korea, China,
 * Vietnam); Dutch prefixes in lower case after a first name ("Daan de Jong"); an occasional
 * Brazilian "Júnior" or "Neto", and one-word nicknames where a nation's players go by them.
 *
 * The data is loaded once (the worker fetches it; tests and scripts read it from disk) with
 * setNameData; until then every nation uses its players' names.
 */
import { next, pick, type Rng } from "./rng";
import type { NamePools } from "./development";

/** A heritage group; `native` groups take part of their names from real players of the nation. */
interface Group { id: string; share: number; native?: boolean; first: [string, number][]; last: [string, number][] }
interface Nation {
  groups: Group[];
  tail: { first: number; last: number };
  order?: "family_first";
  lowerPrefix?: boolean;
  suffix?: [string, number][];
  nick?: { share: number; names: [string, number][] };
}

let NATIONS: Record<string, Nation> = {};

export function setNameData(data: unknown): void {
  NATIONS = (data ?? {}) as Record<string, Nation>;
}

/** Real players' names give the long tail only when there are enough of them to draw on. */
const TAIL_POOL = 60;

/** Cumulative weights, built once per list. */
const cumulative = new WeakMap<object, number[]>();
function weighted<T>(rng: Rng, items: T[], weight: (x: T) => number): T {
  let sums = cumulative.get(items);
  if (!sums) {
    sums = [];
    let total = 0;
    for (const x of items) sums.push((total += weight(x)));
    cumulative.set(items, sums);
  }
  const r = next(rng) * sums[sums.length - 1];
  let lo = 0;
  let hi = sums.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sums[mid] < r) lo = mid + 1;
    else hi = mid;
  }
  return items[lo];
}

export function hasNameData(nation: string): boolean {
  return !!NATIONS[nation];
}

/** The heritage groups of a nation's names, e.g. ["native", "basque", "maghrebi", ...]. */
export function nameGroups(nation: string): string[] {
  return NATIONS[nation]?.groups.map((g) => g.id) ?? [];
}

const DUTCH_PREFIX = /^(Van der|Van den|Van de|Van 't|Van|De|Den|Der|Ter|Ten|Te|Op den|Op de|In 't|Uit den|Uit de) /;

/** A name put together the nation's way. */
function compose(n: Nation, first: string, last: string): string {
  if (n.lowerPrefix) {
    const m = DUTCH_PREFIX.exec(last);
    if (m) last = m[1].toLowerCase() + last.slice(m[1].length);
  }
  return n.order === "family_first" ? `${last} ${first}` : `${first} ${last}`;
}

/**
 * A new name for a generated player of this nationality, not already in use.
 * `group` forces a heritage group (Athletic's academy draws Basque names); `fallback` is the
 * pool of real players' names to use for the long tail, or alone when there is no data.
 */
export function generatedName(
  nation: string,
  fallback: NamePools["byNation"][string] | undefined,
  taken: Set<string>,
  rng: Rng,
  group?: string,
): string {
  const n = NATIONS[nation];
  // The share of the tail taken from real players shrinks when there are few of them.
  const depth = fallback ? Math.min(1, Math.min(fallback.first.length, fallback.last.length) / TAIL_POOL) : 0;
  const draw = (): string => {
    if (!n) return fallback ? `${pick(rng, fallback.first)} ${pick(rng, fallback.last)}` : "Unknown Player";
    if (n.nick && !group && next(rng) < n.nick.share) {
      const nick = weighted(rng, n.nick.names, (x) => x[1])[0];
      if (!taken.has(nick)) return nick;
    }
    const g = (group && n.groups.find((x) => x.id === group)) || weighted(rng, n.groups, (x) => x.share);
    // The long tail comes from real players' names, for native groups only: a minority's
    // lists already are the names typical of it.
    const main = !!g.native && !!fallback;
    // Real players' names are split as written: family name first for some nations.
    const realFirst = n.order === "family_first" ? fallback?.last : fallback?.first;
    const realLast = n.order === "family_first" ? fallback?.first : fallback?.last;
    const first = main && next(rng) < n.tail.first * depth ? pick(rng, realFirst!) : weighted(rng, g.first, (x) => x[1])[0];
    let last = main && next(rng) < n.tail.last * depth ? pick(rng, realLast!) : weighted(rng, g.last, (x) => x[1])[0];
    if (n.suffix) for (const [word, chance] of n.suffix) if (next(rng) < chance) { last = `${last} ${word}`; break; }
    return compose(n, first, last);
  };
  // Where given names double as family names (Egypt, Chad, Somalia), "Ahmed Ahmed" is redrawn.
  const doubled = (name: string) => { const w = name.split(" "); return w.length === 2 && w[0] === w[1]; };
  for (let i = 0; i < 30; i++) {
    const name = draw();
    if (!taken.has(name) && !doubled(name)) return name;
  }
  return draw();
}

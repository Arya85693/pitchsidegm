/**
 * Names for generated players that sound like they come from their country.
 *
 * For the nations in names.json a name is drawn the way real names are spread: first a heritage
 * group (most English boys have English names, some have South Asian, West African or Caribbean
 * ones), then a first name and a surname by how common they really are (official birth and
 * surname statistics). The lists hold the most common names only, so part of the time the
 * surname (and now and then the first name) comes from the real players of that nation instead,
 * which gives the long tail of rarer names. Nations without data use those players' names alone.
 */
import data from "./data/names.json";
import { next, pick, type Rng } from "./rng";
import type { NamePools } from "./development";

/** A heritage group; `native` groups take part of their names from real players of the nation. */
interface Group { id: string; share: number; native?: boolean; first: [string, number][]; last: [string, number][] }
interface Nation { groups: Group[]; tail: { first: number; last: number } }

const NATIONS = data as unknown as Record<string, Nation>;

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
  const draw = (): string => {
    if (!n) return fallback ? `${pick(rng, fallback.first)} ${pick(rng, fallback.last)}` : "Unknown Player";
    const g = (group && n.groups.find((x) => x.id === group)) || weighted(rng, n.groups, (x) => x.share);
    // The long tail comes from real players' names, for native groups only: a minority's
    // lists already are the names typical of it.
    const main = !!g.native;
    const first = main && fallback && next(rng) < n.tail.first ? pick(rng, fallback.first) : weighted(rng, g.first, (x) => x[1])[0];
    const last = main && fallback && next(rng) < n.tail.last ? pick(rng, fallback.last) : weighted(rng, g.last, (x) => x[1])[0];
    return `${first} ${last}`;
  };
  for (let i = 0; i < 30; i++) {
    const name = draw();
    if (!taken.has(name)) return name;
  }
  return draw();
}

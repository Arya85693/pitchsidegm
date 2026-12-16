/**
 * Deal grades: how good value a signing was, A+ to F.
 *
 * What was paid (the fee, half of any add-on, a signing-on fee, and wages well above the
 * market rate over the contract) is set against what such a player usually costs:
 * - the fees paid in this world for similar players (same position group, overall within 2,
 *   age within 2, the last three seasons), put on the selling league's price level, and
 * - his market value adjusted the way real fees are (age and contract, FEE_MODEL in pricing.ts).
 * With four or more similar deals the two are blended; otherwise the second is used alone.
 */
import { ageOn, overall } from "../ratings";
import { POSITION_GROUP, type Club, type Player } from "../types";
import { contractFactor, leaguePrice, roundMoney } from "../value";
import type { GameWorld } from "../world";
import { ageFeeFactor, contractYears, marketWage } from "./pricing";

export const GRADE_TUNING = {
  /** Paid / usual cost at or under each mark gets the grade. */
  bands: [
    [0.55, "A+"], [0.7, "A"], [0.85, "A-"], [1.0, "B+"], [1.15, "B"], [1.3, "B-"],
    [1.5, "C+"], [1.75, "C"], [2.1, "D"], [Infinity, "F"],
  ] as [number, string][],
  /** Similar deals: overall and age within this much, in the last this many days. */
  ovrRange: 2,
  ageRange: 2,
  days: 3 * 365,
  minComparables: 4,
  /** Wages over this multiple of the market rate count as extra cost. */
  wageSlack: 1.1,
};

export interface DealGrade {
  grade: string;
  /** What was paid, all in. */
  paid: number;
  /** What such a player usually costs, and the range of similar deals (middle half). */
  reference: number;
  low: number;
  high: number;
  comparables: number;
}

export function gradeOf(ratio: number): string {
  return GRADE_TUNING.bands.find(([mark]) => ratio <= mark)![1];
}

/** The same deal seen by the seller: what such a player usually costs against what was paid, so
 *  a fee over the usual price grades well for the seller as one under it does for the buyer. */
export function sellerGrade(g: Pick<DealGrade, "paid" | "reference">): string {
  return gradeOf(g.reference / Math.max(1, g.paid));
}

/**
 * Grade a deal for `p` (still at his old club) at this fee and wage.
 * `record`: called while recording the move, so `p` hasn't moved yet.
 */
export function gradeDeal(
  world: GameWorld, p: Player, fee: number, wage: number, buyer: Club,
  opts: { record?: boolean; addOn?: number; signingFee?: number; years?: number } = {},
): DealGrade {
  const t = GRADE_TUNING;
  const date = world.meta.date;
  const age = ageOn(p.birthDate, date);
  const ovr = overall(p);
  const seller = p.clubId ? world.clubs[p.clubId] : null;
  const endYear = Number(world.meta.season.slice(5, 9)) || Number(date.slice(0, 4)) + 1;
  const model = p.value * ageFeeFactor(age) * contractFactor(p.contract.expires - endYear);

  const group = POSITION_GROUP[p.positions[0]];
  const level = leaguePrice(seller?.leagueId ?? buyer.leagueId);
  const since = new Date(Date.parse(date) - t.days * 86_400_000).toISOString().slice(0, 10);
  const fees: number[] = [];
  for (const r of world.transfers ?? []) {
    if (r.kind !== "transfer" || r.fee <= 0 || r.ovr == null || r.age == null || r.date < since || r.playerId === p.id) continue;
    if (Math.abs(r.ovr - ovr) > t.ovrRange || Math.abs(r.age - age) > t.ageRange) continue;
    const q = world.players[r.playerId];
    if (!q || POSITION_GROUP[q.positions[0]] !== group) continue;
    const from = r.fromClubId ? world.clubs[r.fromClubId] : null;
    fees.push((r.fee * level) / leaguePrice(from?.leagueId));
  }
  fees.sort((a, b) => a - b);
  const q = (x: number) => fees[Math.min(fees.length - 1, Math.floor(x * fees.length))];
  const enough = fees.length >= t.minComparables;
  const reference = Math.max(50_000, enough ? Math.sqrt(q(0.5) * model) : model);

  const years = opts.years ?? contractYears(age);
  const market = marketWage(ovr, age, buyer);
  const overWage = Math.max(0, wage - market * t.wageSlack) * 52 * years;
  const paid = fee + (opts.addOn ?? 0) * 0.5 + (opts.signingFee ?? 0) + overWage;
  return {
    grade: gradeOf(paid / reference),
    paid: roundMoney(paid),
    reference: roundMoney(reference),
    low: roundMoney(enough ? q(0.25) : reference * 0.8),
    high: roundMoney(enough ? q(0.75) : reference * 1.2),
    comparables: fees.length,
  };
}

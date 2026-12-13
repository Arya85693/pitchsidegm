/**
 * The user's budgets on the Finances screen: how much of a sale the board lets him spend
 * again, moving money between the transfer and wage budgets, and asking the board for more.
 */
import { useState } from "react";
import { BUDGET_TUNING, boardRoom } from "../../engine/budgets";
import { reinvestShare } from "../../engine/finance";
import { boardConfidence } from "../../engine/managers";
import type { Club } from "../../engine/types";
import type { GameWorld } from "../../engine/world";
import { useGame } from "../../game/GameContext";
import { Panel } from "./bits";
import { money } from "../lib/format";

const field = "w-full rounded-md bg-raised border border-line-strong px-2 py-1.5 num";
const onlyNumber = (v: string) => v.replace(/[^\d.]/g, "");
const RESTRICTION: Record<string, string> = {
  "laliga-limit": "the club is over LaLiga's squad cost limit",
  "saldo-zero": "Italy's rules only let sales pay for signings",
  "dncg-supervision": "the DNCG is supervising the club",
  "dncg-ban": "the DNCG has banned paid signings",
};

/** Why the board lets the club reinvest the share it does. */
function reinvestReason(world: GameWorld, club: Club): string {
  const f = club.finances;
  const r = club.fairPlay?.restriction;
  if (r && r.season === world.meta.season) return RESTRICTION[r.kind] ?? "the financial rules restrict the club";
  if (f.balance < 0) return "the club is in the red and pays debts down first";
  const owner = ["no owner money", "modest owners", "steady owners", "generous owners", "lavish owners"][(f.ownerWealth ?? 2) - 1];
  return f.balance > 0.5 * f.revenueBase ? `${owner}, and plenty of cash` : owner;
}

export function BudgetPanel({ world, club }: { world: GameWorld; club: Club }) {
  const { run, busy } = useGame();
  const [dir, setDir] = useState<"wages" | "transfers">("wages");
  const [weekly, setWeekly] = useState("10");
  const [kind, setKind] = useState<"transfer" | "wage">("transfer");
  const [ask, setAsk] = useState("5");
  const share = reinvestShare(world, club);
  const perWeek = Number(weekly || 0) * 1000;
  const room = boardRoom(world, kind);
  const conf = boardConfidence(world);
  const n = world.notice?.budget ? world.notice : null;
  const amount = kind === "transfer" ? Number(ask || 0) * 1_000_000 : Number(ask || 0) * 1000;
  return (
    <Panel title="Budgets" className="mt-5">
      <p className="text-sm">
        The board lets you spend <span className="num font-semibold text-accent">{Math.round(share * 100)}%</span> of every sale fee again: {reinvestReason(world, club)}.
      </p>
      <div className="grid gap-6 md:grid-cols-2 mt-4">
        <div>
          <p className="label mb-2">Move money</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="label">Into</span>
              <select className={field} value={dir} onChange={(e) => setDir(e.target.value as "wages" | "transfers")}>
                <option value="wages">Wages</option>
                <option value="transfers">Transfers</option>
              </select>
            </label>
            <label className="block"><span className="label">Wages (€K a week)</span><input className={field} value={weekly} onChange={(e) => setWeekly(onlyNumber(e.target.value))} /></label>
          </div>
          <p className="text-xs text-muted mt-2">
            A year of wages: {money(perWeek)} a week is {money(perWeek * BUDGET_TUNING.weeks)} of transfer budget.
          </p>
          <button className="btn btn-primary mt-2 text-sm" disabled={busy || perWeek <= 0} onClick={() => run({ type: "moveBudget", weekly: dir === "wages" ? perWeek : -perWeek })}>
            Move {dir === "wages" ? `${money(perWeek * BUDGET_TUNING.weeks)} into wages` : `${money(perWeek)} a week into transfers`}
          </button>
        </div>
        <div>
          <p className="label mb-2">Ask the board for more</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="label">For</span>
              <select className={field} value={kind} onChange={(e) => { setKind(e.target.value as "transfer" | "wage"); setAsk(e.target.value === "transfer" ? "5" : "10"); }}>
                <option value="transfer">Transfers</option>
                <option value="wage">Wages</option>
              </select>
            </label>
            <label className="block"><span className="label">{kind === "transfer" ? "Amount (€M)" : "Amount (€K a week)"}</span><input className={field} value={ask} onChange={(e) => setAsk(onlyNumber(e.target.value))} /></label>
          </div>
          <p className="text-xs text-muted mt-2">
            {room.nextOn ? room.why : `The board's mood: ${conf?.label ?? "Secure"}. One request every ${BUDGET_TUNING.requestGap} days; it weighs the club's spare cash, the owners and your results.`}
          </p>
          <button className="btn btn-primary mt-2 text-sm" disabled={busy || amount <= 0 || !!room.nextOn} onClick={() => run({ type: "askBoard", kind, amount })}>
            Ask for {kind === "transfer" ? money(amount) : `${money(amount)} a week`}
          </button>
        </div>
      </div>
      {n && <p className={`mt-4 text-sm ${n.ok ? "text-pos" : "text-neg"}`}>{n.text}</p>}
    </Panel>
  );
}

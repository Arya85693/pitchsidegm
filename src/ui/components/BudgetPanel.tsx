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
import { Figure, Tile } from "./kit";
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
    <section className="grid gap-4 lg:grid-cols-[1fr_1.4fr_1.4fr]">
      <h2 className="sr-only">Budgets</h2>
      <Tile tone="club" club={club} className="tile-cut">
        <Figure size="xl" label="Of every sale fee you can spend again" value={`${Math.round(share * 100)}%`} sub={reinvestReason(world, club).replace(/^./, (c) => c.toUpperCase()) + "."} />
      </Tile>
      <Tile>
          <h3 className="text-2xl mb-3">Move money</h3>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="text-sm text-muted">Into</span>
              <select className={field} value={dir} onChange={(e) => setDir(e.target.value as "wages" | "transfers")}>
                <option value="wages">Wages</option>
                <option value="transfers">Transfers</option>
              </select>
            </label>
            <label className="block"><span className="text-sm text-muted">Wages (€K a week)</span><input className={field} value={weekly} onChange={(e) => setWeekly(onlyNumber(e.target.value))} /></label>
          </div>
          <p className="text-xs text-muted mt-2">
            A year of wages: {money(perWeek)} a week is {money(perWeek * BUDGET_TUNING.weeks)} of transfer budget.
          </p>
          <button className="btn btn-primary mt-2 text-sm" disabled={busy || perWeek <= 0} onClick={() => run({ type: "moveBudget", weekly: dir === "wages" ? perWeek : -perWeek })}>
            Move {dir === "wages" ? `${money(perWeek * BUDGET_TUNING.weeks)} into wages` : `${money(perWeek)} a week into transfers`}
          </button>
      </Tile>
      <Tile>
          <h3 className="text-2xl mb-3">Ask the board for more</h3>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="text-sm text-muted">For</span>
              <select className={field} value={kind} onChange={(e) => { setKind(e.target.value as "transfer" | "wage"); setAsk(e.target.value === "transfer" ? "5" : "10"); }}>
                <option value="transfer">Transfers</option>
                <option value="wage">Wages</option>
              </select>
            </label>
            <label className="block"><span className="text-sm text-muted">{kind === "transfer" ? "Amount (€M)" : "Amount (€K a week)"}</span><input className={field} value={ask} onChange={(e) => setAsk(onlyNumber(e.target.value))} /></label>
          </div>
          <p className="text-xs text-muted mt-2">
            {room.nextOn ? room.why : `The board's mood: ${conf?.label ?? "Secure"}. One request every ${BUDGET_TUNING.requestGap} days; it weighs the club's spare cash, the owners and your results.`}
          </p>
          <button className="btn btn-primary mt-2 text-sm" disabled={busy || amount <= 0 || !!room.nextOn} onClick={() => run({ type: "askBoard", kind, amount })}>
            Ask for {kind === "transfer" ? money(amount) : `${money(amount)} a week`}
          </button>
      </Tile>
      {n && <Tile tone={n.ok ? "pos" : "neg"} className="lg:col-span-3 !py-3"><p className="font-semibold">{n.text}</p></Tile>}
    </section>
  );
}

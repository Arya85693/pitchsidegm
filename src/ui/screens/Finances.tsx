/**
 * Club finances: cash, budgets, this season's books, past seasons and how the club
 * compares with the rest of its league.
 */
import { Link } from "react-router-dom";
import { ledgerTotals, type Ledger } from "../../engine/finance";
import { restrictionOf, rulesFor, seasonSoFar } from "../../engine/fairplay";
import type { Club } from "../../engine/types";
import type { GameWorld } from "../../engine/world";
import { useWorld } from "../../game/GameContext";
import { Bar, ClubBadge, PageTitle, Panel } from "../components/bits";
import { BudgetPanel } from "../components/BudgetPanel";
import { money, wage } from "../lib/format";

const INCOME_LABELS: Record<keyof Ledger["income"], string> = {
  tv: "TV rights",
  merit: "League prize money",
  europe: "European competition",
  matchday: "Matchday",
  commercial: "Commercial",
  parachute: "Parachute payment",
  transfers: "Player sales",
  owner: "Owner investment",
  compensation: "Manager compensation",
};
const EXPENSE_LABELS: Record<keyof Ledger["expenses"], string> = {
  wages: "Player wages",
  operating: "Running costs",
  transfers: "Transfer fees",
  fines: "Fines and levies",
  facilities: "Facilities investment",
  manager: "Manager's wages",
  compensation: "Manager payoffs",
  debt: "Loan repayments",
};
const EUROPE = { ucl: "Champions League", uel: "Europa League", uecl: "Conference League" } as const;

export function FinancesScreen() {
  const world = useWorld();
  const club = world.clubs[world.meta.userClubId];
  const f = club.finances;
  const ledger = f.ledger;
  const squad = Object.values(world.players).filter((p) => p.clubId === club.id && !p.retired);
  const weeklyWages = squad.reduce((n, p) => n + p.contract.wage, 0);
  const wageUse = f.wageBudget > 0 ? (weeklyWages / f.wageBudget) * 100 : 0;
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const rivals = league
    ? league.clubIds.map((id) => world.clubs[id]).sort((a, b) => b.finances.revenueBase - a.finances.revenueBase)
    : [];
  const plan = f.plan;

  return (
    <div>
      <PageTitle kicker={`${club.name} · ${world.meta.season}`} title="Finances" />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-5">
        <Stat label="Cash balance" value={money(f.balance)} tone={f.balance < 0 ? "text-neg" : undefined}
          note={f.debt?.amount ? `Bank debt ${money(f.debt.amount)}, ${money(f.debt.payment ?? 0)} a year to repay` : undefined} />
        <Stat label="Transfer budget" value={money(f.transferBudget)} tone="text-accent" />
        <Stat label="Wage budget" value={wage(f.wageBudget)} note={`Current bill ${wage(weeklyWages)}`} />
        <Stat label="Expected revenue" value={money(f.revenueBase)} note={plan?.europeCompetition ? EUROPE[plan.europeCompetition] : "No European football"} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Wage bill">
          <p className="text-sm text-muted mb-2">
            {wageUse > 100
              ? "Over the board's limit: sell or release players before signing anyone on big wages."
              : `${Math.round(100 - wageUse)}% of the wage budget is free for new contracts.`}
          </p>
          <Bar value={Math.min(100, wageUse)} tone={wageUse > 100 ? "neg" : wageUse > 92 ? "accent" : "pos"} />
          <dl className="grid grid-cols-2 gap-y-2 text-sm mt-4">
            <dt className="text-muted">Weekly bill</dt><dd className="num text-right">{wage(weeklyWages)}</dd>
            <dt className="text-muted">Weekly budget</dt><dd className="num text-right">{wage(f.wageBudget)}</dd>
            <dt className="text-muted">Players under contract</dt><dd className="num text-right">{squad.length}</dd>
            <dt className="text-muted">Highest earner</dt>
            <dd className="text-right truncate">
              {(() => {
                const top = [...squad].sort((a, b) => b.contract.wage - a.contract.wage)[0];
                return top ? <Link className="link-accent" to={`/player/${top.id}`}>{top.name}</Link> : "–";
              })()}
            </dd>
          </dl>
        </Panel>

        {ledger && <SeasonBooks ledger={ledger} />}

        {plan && (
          <Panel title="Board forecast">
            <p className="text-sm text-muted mb-3">What the board expects to earn this season, before prize money and sales.</p>
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-muted">TV rights</dt><dd className="num text-right">{money(plan.tv)}</dd>
              <dt className="text-muted">Matchday</dt><dd className="num text-right">{money(plan.matchday)}</dd>
              <dt className="text-muted">Commercial</dt><dd className="num text-right">{money(plan.commercial)}</dd>
              <dt className="text-muted">Europe</dt><dd className="num text-right">{money(plan.europe)}</dd>
              {plan.parachute > 0 && (<><dt className="text-muted">Parachute</dt><dd className="num text-right">{money(plan.parachute)}</dd></>)}
              {f.owner && (<><dt className="text-muted">Owners</dt><dd className="text-right">{f.owner}</dd></>)}
              <dt className="text-muted">Owner support</dt><dd className="text-right">{["None", "Modest", "Steady", "Generous", "Lavish"][(f.ownerWealth ?? 2) - 1]}</dd>
              <dt className="text-muted">Reputation</dt><dd className="num text-right">{club.reputation}</dd>
            </dl>
          </Panel>
        )}
      </div>

      <BudgetPanel world={world} club={club} />

      <FinancialRules world={world} club={club} />

      {club.financeHistory && club.financeHistory.length > 0 && (
        <Panel title="Past seasons" className="mt-5">
          <div className="overflow-x-auto">
          <table className="table-broadcast text-sm">
            <thead>
              <tr>
                <th>Season</th>
                <th className="text-right">Income</th>
                <th className="text-right">Wages</th>
                <th className="text-right">Transfers (net)</th>
                <th className="text-right">Profit</th>
                <th className="text-right">Closing cash</th>
              </tr>
            </thead>
            <tbody>
              {[...club.financeHistory].reverse().map((l) => {
                const t = ledgerTotals(l);
                return (
                  <tr key={l.season}>
                    <td className="num">{l.season}</td>
                    <td className="num text-right">{money(t.income)}</td>
                    <td className="num text-right">{money(l.expenses.wages)}</td>
                    <td className="num text-right">{money(l.income.transfers - l.expenses.transfers)}</td>
                    <td className={`num text-right font-semibold ${t.profit < 0 ? "text-neg" : "text-pos"}`}>{money(t.profit)}</td>
                    <td className="num text-right">{money(l.openingBalance + t.profit)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </Panel>
      )}

      {league && (
        <Panel title={`${league.name}: the money league`} className="mt-5">
          <div className="overflow-x-auto">
          <table className="table-broadcast text-sm">
            <thead>
              <tr><th>#</th><th>Club</th><th className="text-right">Revenue</th><th className="text-right">Transfer budget</th><th className="text-right">Wage budget</th><th className="text-right">Cash</th></tr>
            </thead>
            <tbody>
              {rivals.map((c, i) => (
                <tr key={c.id} className={c.id === club.id ? "bg-accent-soft" : undefined}>
                  <td className="num">{i + 1}</td>
                  <td>
                    <Link to={`/club/${c.id}`} className="flex items-center gap-2 hover:text-accent">
                      <ClubBadge club={c} size={20} />
                      {c.name}
                    </Link>
                  </td>
                  <td className="num text-right">{money(c.finances.revenueBase)}</td>
                  <td className="num text-right">{money(c.finances.transferBudget)}</td>
                  <td className="num text-right">{wage(c.finances.wageBudget)}</td>
                  <td className={`num text-right ${c.finances.balance < 0 ? "text-neg" : ""}`}>{money(c.finances.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Panel>
      )}
    </div>
  );
}

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className="card p-4">
      <p className="label">{label}</p>
      <p className={`num text-3xl font-bold mt-1 ${tone ?? ""}`}>{value}</p>
      {note && <p className="text-xs text-muted mt-1">{note}</p>}
    </div>
  );
}

function SeasonBooks({ ledger }: { ledger: Ledger }) {
  const totals = ledgerTotals(ledger);
  const incomes = (Object.keys(ledger.income) as (keyof Ledger["income"])[]).filter((k) => (ledger.income[k] ?? 0) > 0);
  const expenses = (Object.keys(ledger.expenses) as (keyof Ledger["expenses"])[]).filter((k) => (ledger.expenses[k] ?? 0) > 0);
  const biggest = Math.max(1, ...incomes.map((k) => ledger.income[k] ?? 0), ...expenses.map((k) => ledger.expenses[k] ?? 0));
  return (
    <Panel title="This season so far">
      <ul className="space-y-2 text-sm">
        {incomes.map((k) => (
          <li key={k} className="grid grid-cols-[130px_1fr_64px] items-center gap-3">
            <span className="text-muted">{INCOME_LABELS[k]}</span>
            <Bar value={((ledger.income[k] ?? 0) / biggest) * 100} tone="pos" />
            <span className="num text-right">{money(ledger.income[k] ?? 0)}</span>
          </li>
        ))}
        {expenses.map((k) => (
          <li key={k} className="grid grid-cols-[130px_1fr_64px] items-center gap-3">
            <span className="text-muted">{EXPENSE_LABELS[k]}</span>
            <Bar value={((ledger.expenses[k] ?? 0) / biggest) * 100} tone="neg" />
            <span className="num text-right">-{money(ledger.expenses[k] ?? 0)}</span>
          </li>
        ))}
      </ul>
      {!incomes.length && !expenses.length && <p className="text-sm text-muted">No money has moved yet this season.</p>}
      <p className="mt-4 flex justify-between text-sm border-t border-line pt-3">
        <span className="text-muted">Profit so far</span>
        <span className={`num font-semibold ${totals.profit < 0 ? "text-neg" : "text-pos"}`}>{money(totals.profit)}</span>
      </p>
    </Panel>
  );
}

const RESTRICTION_TEXT = {
  "laliga-limit": "Over LaLiga's squad cost limit: signings only with a share of sales money, no raises.",
  "saldo-zero": "Saldo zero: every signing must be paid for by a sale, no raises.",
  "dncg-supervision": "Under DNCG supervision: no raises, only half of sales money can be spent.",
  "dncg-ban": "DNCG ban on paid signings: no fees and no raises.",
} as const;

function FinancialRules({ world, club }: { world: GameWorld; club: Club }) {
  const fp = club.fairPlay;
  const now = seasonSoFar(world, club);
  const restriction = restrictionOf(club, world.meta.season);
  const checks = [...(fp?.checks ?? [])].reverse();
  return (
    <Panel title="Financial rules" className="mt-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="text-sm space-y-2">
          {rulesFor(world, club).map((line) => <p key={line} className="text-muted">{line}</p>)}
        </div>
        <div className="text-sm">
          {restriction && <p className="text-neg mb-2">{RESTRICTION_TEXT[restriction.kind]}</p>}
          {club.transferBanUntil && club.transferBanUntil > world.meta.date && <p className="text-neg mb-2">Transfer ban until {club.transferBanUntil}.</p>}
          {now && (
            <>
            <p className="text-xs text-muted mb-2">This season so far. TV, commercial and European money arrive August to May, prize money at the end, so early figures look worse than the season will.</p>
            <dl className="grid grid-cols-2 gap-y-2">
              <dt className="text-muted">Football revenue so far</dt><dd className="num text-right">{money(now.revenue)}</dd>
              <dt className="text-muted">Wages and amortisation</dt><dd className="num text-right">-{money(now.squadCost)}</dd>
              <dt className="text-muted">Profit on sales</dt><dd className="num text-right">{money(now.saleProfit)}</dd>
              <dt className="text-muted">Result on the rules' books</dt>
              <dd className={`num text-right font-semibold ${now.result < 0 ? "text-neg" : "text-pos"}`}>{money(now.result)}</dd>
              {fp?.allowance !== undefined && (<><dt className="text-muted">Allowance left</dt><dd className="num text-right">{Math.round(fp.allowance * 100)}% of revenue</dd></>)}
              {(fp?.suspendedFine ?? 0) > 0 && (<><dt className="text-muted">Suspended UEFA fine</dt><dd className="num text-right">{money(fp!.suspendedFine!)}</dd></>)}
            </dl>
            </>
          )}
          {checks.length > 0 && (
            <ul className="mt-4 border-t border-line pt-3 space-y-1">
              {checks.map((c) => (
                <li key={c.season} className="flex justify-between gap-3">
                  <span className="text-muted">{c.season}</span>
                  <span className={c.points || c.fine || c.outcome !== "Within the rules" ? "text-neg text-right" : "text-right"}>{c.outcome}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Panel>
  );
}

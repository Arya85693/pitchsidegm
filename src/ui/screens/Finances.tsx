/**
 * Club finances: the club's cash and budgets on a slab in its colours, then tabs: this
 * season's books and the board's forecast, the wage bill player by player, moving budgets,
 * the financial rules, and the money league with past seasons.
 */
import { ledgerTotals, type Ledger } from "../../engine/finance";
import { restrictionOf, rulesFor, seasonSoFar } from "../../engine/fairplay";
import type { ReactNode } from "react";
import type { Club, Player } from "../../engine/types";
import type { GameWorld } from "../../engine/world";
import { useWorld } from "../../game/GameContext";
import { ClubBadge } from "../components/bits";
import { BudgetPanel } from "../components/BudgetPanel";
import { Figure, Legend, Meter, Mosaic, Slab, Tabs, Tile, useTab } from "../components/kit";
import { money, wage } from "../lib/format";
import { age } from "../lib/select";
import { inkOn } from "../lib/theme";
import { Tip } from "../components/Tip";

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

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "wages", label: "Wages" },
  { id: "budgets", label: "Budgets" },
  { id: "rules", label: "Rules" },
  { id: "league", label: "League" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const plus = (n: number) => (n > 0 ? `+${money(n)}` : money(n));
const OWNER_SUPPORT = ["None", "Modest", "Steady", "Generous", "Lavish"];

export function FinancesScreen() {
  const world = useWorld();
  const club = world.clubs[world.meta.userClubId];
  const f = club.finances;
  const squad = Object.values(world.players).filter((p) => p.clubId === club.id && !p.retired);
  const weeklyWages = squad.reduce((n, p) => n + p.contract.wage, 0);
  const [tab, setTab] = useTab(TABS.map((t) => t.id) as Tab[]);
  const europe = f.plan?.europeCompetition;

  return (
    <div>
      <Tip id="finances">Fees come out of the transfer budget and salaries out of the wage budget. The financial rules check the books after each season.</Tip>
      <Slab club={club} className="mb-6">
        <div className="flex items-baseline gap-3 px-6 pt-5 sm:px-8">
          <h1 className="text-2xl uppercase tracking-wide">Finances</h1>
          <span className="num text-lg" style={{ color: "var(--slab-soft)" }}>{world.meta.season}</span>
        </div>
        <div className="slab-split grid grid-cols-2 md:grid-cols-[1.5fr_1fr_1fr_1fr] pb-8 pt-4">
          <div className="col-span-2 px-6 py-3 sm:px-8 md:col-span-1">
            <Figure size="xl" label="Cash in the bank" value={money(f.balance)}
              sub={f.debt?.amount ? `Bank debt ${money(f.debt.amount)}, repaying ${money(f.debt.payment ?? 0)} a year` : "No bank debt"} />
          </div>
          <div className="px-6 py-3 sm:px-8">
            <Figure size="lg" label="Transfer budget" value={money(f.transferBudget)} />
          </div>
          <div className="px-6 py-3 sm:px-8">
            <Figure size="lg" label="Wage budget" value={wage(f.wageBudget)}
              sub={<><Meter value={weeklyWages} max={f.wageBudget} color="currentColor" className="mb-1.5 mt-1" />Paying {wage(weeklyWages)}</>} />
          </div>
          <div className="px-6 py-3 sm:px-8">
            <Figure size="lg" label="Expected revenue" value={money(f.revenueBase)} sub={europe ? EUROPE[europe] : "No European football"} />
          </div>
        </div>
      </Slab>

      <Tabs label="Finances" tabs={TABS} value={tab} onChange={setTab} />
      <div className="pt-6" role="tabpanel">
        {tab === "overview" && <Overview club={club} />}
        {tab === "wages" && <Wages world={world} club={club} squad={squad} bill={weeklyWages} />}
        {tab === "budgets" && <BudgetPanel world={world} club={club} />}
        {tab === "rules" && <FinancialRules world={world} club={club} />}
        {tab === "league" && <MoneyLeague world={world} club={club} />}
      </div>
    </div>
  );
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
/** The shade of a mosaic tile: the biggest the strongest. */
const shade = (base: string, i: number) => `color-mix(in oklab, ${base} ${Math.max(24, 64 - i * 9)}%, var(--color-bg))`;
const PLAN_KEY: Partial<Record<keyof Ledger["income"], keyof NonNullable<Club["finances"]["plan"]>>> = {
  tv: "tv", matchday: "matchday", commercial: "commercial", europe: "europe", parachute: "parachute",
};

/** A mosaic tile's words; the tile's own size decides how big they are and which fit. */
function MoneyCell({ label, value, extra }: { label: string; value: string; extra?: ReactNode }) {
  return (
    <>
      <span className="mc-label mc-hide">{label}</span>
      <span className="mc-tiny">
        <span className="mc-value block">{value}</span>
        {extra && <span className="mc-extra block">{extra}</span>}
      </span>
    </>
  );
}

function Overview({ club }: { club: Club }) {
  const f = club.finances;
  const ledger = f.ledger;
  const plan = f.plan;
  const totals = ledger ? ledgerTotals(ledger) : { income: 0, expenses: 0, profit: 0 };
  const moved = totals.income + totals.expenses > 0;
  const incomes = ledger ? (Object.keys(ledger.income) as (keyof Ledger["income"])[]).filter((k) => (ledger.income[k] ?? 0) > 0).sort((x, y) => (ledger.income[y] ?? 0) - (ledger.income[x] ?? 0)) : [];
  const expenses = ledger ? (Object.keys(ledger.expenses) as (keyof Ledger["expenses"])[]).filter((k) => (ledger.expenses[k] ?? 0) > 0).sort((x, y) => (ledger.expenses[y] ?? 0) - (ledger.expenses[x] ?? 0)) : [];
  const forecast = plan ? plan.tv + plan.matchday + plan.commercial + plan.europe + plan.parachute : 0;
  return (
    <div className="space-y-4">
      {!moved || !ledger ? (
        <Tile className="py-10 text-center"><p className="font-display text-2xl">No money has moved yet this season</p></Tile>
      ) : (
        <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
          <div>
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-2xl">Money in</h2>
              <span className="num text-3xl font-extrabold text-pos">{money(totals.income)}</span>
            </div>
            <Mosaic label="Money in this season" ratio={1.5} items={incomes.map((k, i) => {
              const v = ledger.income[k] ?? 0;
              const pk = PLAN_KEY[k];
              const expected = pk && plan ? (plan[pk] as number) : 0;
              return {
                key: k, value: v, color: shade("var(--color-pos)", i), title: `${INCOME_LABELS[k]}: ${money(v)}`,
                render: () => (
                  <MoneyCell label={INCOME_LABELS[k]} value={money(v)} extra={expected > 0 && (
                    <span className="mc-small mt-2 block opacity-80">
                      of {money(expected)} expected
                      <span className="mt-1 block h-1 bg-black/25"><span className="block h-full bg-white/85" style={{ width: `${Math.min(100, (v / expected) * 100)}%` }} /></span>
                    </span>
                  )} />
                ),
              };
            })} />
          </div>
          <div>
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-2xl">Money out</h2>
              <span className="num text-3xl font-extrabold text-neg">{money(totals.expenses)}</span>
            </div>
            <Mosaic label="Money out this season" ratio={1.5} items={expenses.map((k, i) => {
              const v = ledger.expenses[k] ?? 0;
              return { key: k, value: v, color: shade("var(--color-neg)", i), title: `${EXPENSE_LABELS[k]}: ${money(v)}`, render: () => <MoneyCell label={EXPENSE_LABELS[k]} value={money(v)} /> };
            })} />
          </div>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile tone={totals.profit < 0 ? "neg" : "pos"} className="tile-cut">
          <Figure size="lg" label="Profit so far" value={plus(totals.profit)} />
        </Tile>
        {plan && (
          <Tile>
            <Figure size="lg" label="The board expects to earn" value={money(forecast)} sub="Before prize money and sales" />
          </Tile>
        )}
        <Tile>
          <Figure size="sm" label="Owners" value={<span className="font-display text-xl font-bold">{f.owner ?? "Members"}</span>} sub={`${OWNER_SUPPORT[(f.ownerWealth ?? 2) - 1]} support`} />
        </Tile>
        <Tile>
          <Figure size="lg" label="Club reputation" value={club.reputation} />
        </Tile>
      </div>
    </div>
  );
}

const GROUP = (pos: string) =>
  pos === "GK" ? 0 : ["RB", "CB", "LB", "RWB", "LWB"].includes(pos) ? 1 : ["DM", "CM", "AM", "RM", "LM"].includes(pos) ? 2 : 3;
const GROUP_COLOUR = ["#C9962E", "#3D6FC4", "#2E9A68", "#C44A47"];
const GROUP_NAME = ["Goalkeepers", "Defenders", "Midfielders", "Forwards"];
const surname = (name: string) => name.trim().split(/\s+/).slice(-1)[0];

function Wages({ world, club, squad, bill }: { world: GameWorld; club: Club; squad: Player[]; bill: number }) {
  const budget = club.finances.wageBudget;
  const over = bill > budget;
  const byGroup = [0, 1, 2, 3].map((g) => squad.filter((p) => GROUP(p.positions[0]) === g).reduce((n, p) => n + p.contract.wage, 0));
  const ending = squad.filter((p) => p.contract.expires <= Number(world.meta.season.slice(0, 4)) + 1).length;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile tone={over ? "neg" : "pos"} className="tile-cut">
          <Figure size="lg" label={over ? "Over the board's limit" : "Free for new contracts"} value={wage(Math.abs(budget - bill))} />
        </Tile>
        <Tile><Figure size="lg" label="Paying each week" value={wage(bill)} sub={`${squad.length} players`} /></Tile>
        <Tile><Figure size="lg" label="Biggest earner" value={wage(Math.max(0, ...squad.map((p) => p.contract.wage)))} sub={[...squad].sort((x, y) => y.contract.wage - x.contract.wage)[0]?.name} /></Tile>
        <Tile tone={ending > 4 ? "warn" : "surface"}><Figure size="lg" label="Contracts ending next summer" value={ending} /></Tile>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-3 pt-4">
        <h2 className="text-2xl">Who takes the wage bill</h2>
        <Legend items={GROUP_NAME.map((g, i) => ({ color: GROUP_COLOUR[i], label: `${g} ${bill ? Math.round((byGroup[i] / bill) * 100) : 0}%` }))} />
      </div>
      <Mosaic label="Wage bill by player" ratio={2.2} items={squad.map((p) => ({
        key: p.id, value: p.contract.wage, color: GROUP_COLOUR[GROUP(p.positions[0])], to: `/player/${p.id}`,
        title: `${p.name}, ${p.positions[0]}, ${age(world, p)}: ${wage(p.contract.wage)} until ${p.contract.expires}`,
        render: () => (
          <>
            <span className="mc-small mc-hide num font-bold opacity-80">{p.positions[0]} · until {p.contract.expires}</span>
            <span className="mc-tiny">
              <span className="mc-name block">{surname(p.name)}</span>
              <span className="mc-small mc-hide num block">{wage(p.contract.wage)}</span>
            </span>
          </>
        ),
      }))} />
    </div>
  );
}

function MoneyLeague({ world, club }: { world: GameWorld; club: Club }) {
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const rivals = league ? league.clubIds.map((id) => world.clubs[id]) : [];
  const history = [...(club.financeHistory ?? [])].reverse();
  const rankBy = (get: (c: Club) => number) => [...rivals].sort((x, y) => get(y) - get(x)).findIndex((c) => c.id === club.id) + 1;
  const ranks: [string, number, string][] = [
    ["Revenue", rankBy((c) => c.finances.revenueBase), money(club.finances.revenueBase)],
    ["Transfer budget", rankBy((c) => c.finances.transferBudget), money(club.finances.transferBudget)],
    ["Wage budget", rankBy((c) => c.finances.wageBudget), wage(club.finances.wageBudget)],
    ["Cash", rankBy((c) => c.finances.balance), money(club.finances.balance)],
  ];
  return (
    <div className="space-y-4">
      {league && (
        <>
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
            {ranks.map(([label, r, v], i) => (
              <Tile key={label} tone={i === 0 ? "club" : "surface"} club={club} className={i === 0 ? "tile-cut" : ""}>
                <Figure size="lg" label={label} value={<>{ordinal(r)}<span className="ml-1 text-lg font-bold opacity-60">of {rivals.length}</span></>} sub={v} />
              </Tile>
            ))}
          </div>
          <div className="flex items-baseline justify-between pt-4">
            <h2 className="text-2xl">The money league</h2>
            <span className="text-sm text-muted">{league.name}, by revenue</span>
          </div>
          <Mosaic label="Revenue by club" ratio={2.4} items={rivals.map((c) => ({
            key: c.id, value: c.finances.revenueBase, color: c.colors.primary, ink: inkOn(c.colors.primary), to: `/club/${c.id}`, outline: c.id === club.id,
            title: `${c.name}: revenue ${money(c.finances.revenueBase)}, transfer budget ${money(c.finances.transferBudget)}, cash ${money(c.finances.balance)}`,
            render: () => (
              <>
                <span className="mc-badge mc-tiny block"><ClubBadge club={c} size={44} /></span>
                <span className="mc-hide">
                  <span className="mc-name block">{c.shortName}</span>
                  <span className="mc-value block">{money(c.finances.revenueBase)}</span>
                </span>
              </>
            ),
          }))} />
        </>
      )}
      <div className="pt-4">
        <h2 className="mb-3 text-2xl">Past seasons</h2>
        {history.length === 0 ? (
          <Tile className="py-8 text-center"><p className="font-display text-xl">Your first season's books close in the summer</p></Tile>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {history.map((l) => {
              const t = ledgerTotals(l);
              return (
                <Tile key={l.season} tone={t.profit < 0 ? "neg" : "pos"}>
                  <p className="num text-lg font-bold">{l.season}</p>
                  <p className="num mt-2 text-4xl font-extrabold leading-none">{plus(t.profit)}</p>
                  <p className="mt-3 grid grid-cols-2 gap-y-1 text-sm">
                    <span className="opacity-75">Income</span><span className="num text-right">{money(t.income)}</span>
                    <span className="opacity-75">Wages</span><span className="num text-right">{money(l.expenses.wages)}</span>
                    <span className="opacity-75">Closing cash</span><span className="num text-right">{money(l.openingBalance + t.profit)}</span>
                  </p>
                </Tile>
              );
            })}
          </div>
        )}
      </div>
    </div>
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
  const banned = club.transferBanUntil && club.transferBanUntil > world.meta.date;
  return (
    <section className="space-y-4">
      <h2 className="sr-only">Financial rules</h2>
      {(restriction || banned) && (
        <Tile tone="neg" className="tile-cut">
          {restriction && <p className="font-display text-2xl font-bold">{RESTRICTION_TEXT[restriction.kind]}</p>}
          {banned && <p className="font-display text-2xl font-bold">Transfer ban until {club.transferBanUntil}.</p>}
        </Tile>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        {now && (
          <Tile tone={now.result < 0 ? "neg" : "pos"} className="tile-cut lg:row-span-2">
            <Figure size="xl" label="Result on the rules' books so far" value={plus(now.result)} />
            <div className="mt-6 grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
              <span className="opacity-75">Football revenue</span><span className="num text-right">{money(now.revenue)}</span>
              <span className="opacity-75">Wages and amortisation</span><span className="num text-right">-{money(now.squadCost)}</span>
              <span className="opacity-75">Profit on sales</span><span className="num text-right">{money(now.saleProfit)}</span>
              {fp?.allowance !== undefined && (<><span className="opacity-75">Allowance left</span><span className="num text-right">{Math.round(fp.allowance * 100)}% of revenue</span></>)}
              {(fp?.suspendedFine ?? 0) > 0 && (<><span className="opacity-75">Suspended UEFA fine</span><span className="num text-right">{money(fp!.suspendedFine!)}</span></>)}
            </div>
            <p className="mt-4 text-xs opacity-75">TV, commercial and European money arrive from August to May and prize money at the end, so early figures look worse than the season will.</p>
          </Tile>
        )}
        {rulesFor(world, club).map((line) => {
          const [head, ...rest] = line.split(": ");
          return (
            <Tile key={line}>
              {rest.length ? (<><p className="font-display text-xl font-bold">{head}</p><p className="mt-1 text-sm text-muted">{rest.join(": ")}</p></>) : <p className="text-sm">{line}</p>}
            </Tile>
          );
        })}
      </div>
      {checks.length > 0 && (
        <div className="flex flex-wrap gap-3 pt-2">
          {checks.map((c) => {
            const bad = !!(c.points || c.fine || c.outcome !== "Within the rules");
            return (
              <Tile key={c.season} tone={bad ? "neg" : "surface"} className="min-w-44 !py-3">
                <p className="num text-sm opacity-75">{c.season}</p>
                <p className="font-display text-lg font-bold leading-tight">{c.outcome}</p>
              </Tile>
            );
          })}
        </div>
      )}
    </section>
  );
}

/**
 * Cups, the three European competitions, the Super Cup and the promotion play-offs (Phase 12).
 *   /competitions        the competitions this season, with the user's ones first
 *   /competitions/:id    one competition: league-phase table (Europe) and every round
 */
import { Link, useParams } from "react-router-dom";
import { formatDate } from "../../engine/calendar";
import { leaguePhaseTable, type Competition, type CompWorld, type Tie } from "../../engine/competitions";
import { useWorld } from "../../game/GameContext";
import { ClubBadge, ClubLink, Empty, PageTitle } from "../components/bits";
import { CompetitionPicker } from "../components/CompetitionPicker";
import { Tip } from "../components/Tip";

const KIND_LABEL: Record<Competition["kind"], string> = { cup: "Domestic cup", europe: "Europe", super: "Europe", playoff: "Play-off" };

export function CompetitionsScreen() {
  const world = useWorld() as CompWorld;
  const { compId } = useParams();
  const comps = (world.competitions ?? []).filter((c) => c.season === world.meta.season);
  const userId = world.meta.userClubId;
  const sorted = [...comps].sort((a, b) => Number(b.clubIds.includes(userId)) - Number(a.clubIds.includes(userId)) || (a.kind < b.kind ? -1 : 1));
  const comp = comps.find((c) => c.id === compId) ?? sorted[0];

  if (!comp) {
    return (
      <div>
        <PageTitle kicker={world.meta.season} title="Cups and Europe" />
        <CompetitionPicker value="" />
        <Empty>
          No cup or European competitions this season. A save that starts part-way through a season (Live) joins the
          cups from the next season.
        </Empty>
      </div>
    );
  }

  return (
    <div>
      <Tip id="cups">The cups and Europe: draws, groups and results as they happen.</Tip>
      <PageTitle kicker={`${KIND_LABEL[comp.kind]} · ${world.meta.season}`} title={comp.name} />
      <CompetitionPicker value={`/competitions/${comp.id}`} />

      {comp.winnerId && (
        <div className="card p-5 mb-4 flex items-center gap-4 border-l-4 border-l-accent">
          <ClubBadge club={world.clubs[comp.winnerId]} size={48} />
          <div>
            <p className="label">Winners</p>
            <p className="text-3xl font-display font-bold">{world.clubs[comp.winnerId].name}</p>
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        {comp.leaguePhase && <LeaguePhase world={world} comp={comp} />}
        <div className="space-y-4">
          {[...comp.rounds].reverse().map((r) => (
            <section key={r.name} className="card p-4">
              <div className="flex items-baseline justify-between border-b border-line pb-2 mb-2">
                <h3 className="text-xl">{r.name}</h3>
                <span className="text-dim text-xs num">{r.dates.map(formatDate).join(" & ")}</span>
              </div>
              <ul className="divide-y divide-line">
                {r.ties.map((t) => <TieRow key={t.id} world={world} tie={t} />)}
              </ul>
            </section>
          ))}
          {comp.plan.length > 0 && (
            <section className="card p-4">
              <h3 className="text-xl border-b border-line pb-2 mb-2">Still to come</h3>
              <ul className="text-sm space-y-1">
                {comp.plan.map((p) => (
                  <li key={p.name} className="flex justify-between"><span>{p.name}</span><span className="text-dim num">{p.dates.map(formatDate).join(" & ")}</span></li>
                ))}
              </ul>
            </section>
          )}
          {comp.rounds.length === 0 && !comp.leaguePhase && <Empty>The draw hasn't been made yet.</Empty>}
        </div>
      </div>
    </div>
  );
}

function TieRow({ world, tie }: { world: CompWorld; tie: Tie }) {
  const a = world.clubs[tie.aId];
  if (!tie.bId) {
    return (
      <li className="py-2 flex items-center gap-2 text-sm text-muted">
        <ClubLink club={a} /> <span className="ml-auto label">bye</span>
      </li>
    );
  }
  const b = world.clubs[tie.bId];
  const legs = tie.legs.map((id) => world.fixtures.find((f) => f.id === id)).filter(Boolean);
  // Goals for a and b over the legs played so far.
  let ga = 0;
  let gb = 0;
  let played = 0;
  for (const f of legs) {
    if (!f?.result) continue;
    played++;
    ga += f.homeId === tie.aId ? f.result.homeGoals : f.result.awayGoals;
    gb += f.homeId === tie.aId ? f.result.awayGoals : f.result.homeGoals;
  }
  const mine = tie.aId === world.meta.userClubId || tie.bId === world.meta.userClubId;
  const side = (id: string) => (tie.winnerId === id ? "font-semibold" : tie.winnerId ? "text-muted" : "");
  return (
    <li className={`py-2 grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-sm ${mine ? "bg-accent-soft -mx-2 px-2 rounded" : ""}`}>
      <span className={`truncate ${side(tie.aId)}`}><ClubLink club={a} /></span>
      <span className="num text-center min-w-16">
        {played > 0 ? (
          <Link to={`/match/${legs[legs.length - 1]!.id}`} className="hover:text-accent">
            {ga}-{gb}
            {legs.length > 1 && <span className="text-dim text-xs"> agg</span>}
          </Link>
        ) : (
          <span className="text-dim">v</span>
        )}
        {tie.penalties && <span className="block text-xs text-dim">pens {tie.penalties.a}-{tie.penalties.b}</span>}
      </span>
      <span className={`truncate justify-self-end ${side(tie.bId)}`}><ClubLink club={b} /></span>
    </li>
  );
}

function LeaguePhase({ world, comp }: { world: CompWorld; comp: Competition }) {
  const rows = leaguePhaseTable(world, comp);
  const { direct, playoffTo } = comp.format ?? { direct: 4, playoffTo: 12 };
  const zone = (pos: number) => (pos <= direct ? "#4CC38A" : pos <= playoffTo ? "#F2B84B" : null);
  return (
    <section className="card overflow-x-auto">
      <div className="p-4 pb-0">
        <h3 className="text-xl">League phase</h3>
        <p className="text-xs text-muted mt-1">
          <span style={{ color: "#4CC38A" }}>■</span> 1st–{direct}th: {direct === 8 ? "round of 16" : "quarter-finals"} ·{" "}
          <span style={{ color: "#F2B84B" }}>■</span> {direct + 1}th–{playoffTo}th: knockout play-offs · {playoffTo + 1}th–{comp.clubIds.length}th: out
        </p>
      </div>
      <table className="table-broadcast mt-2">
        <thead>
          <tr><th>#</th><th>Club</th><th className="text-right">P</th><th className="text-right">GD</th><th className="text-right">Pts</th></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const z = zone(i + 1);
            return (
              <tr key={r.clubId} className={r.clubId === world.meta.userClubId ? "bg-accent-soft" : ""}>
                <td className="num" style={{ boxShadow: z ? `inset 3px 0 0 ${z}` : undefined }}>{i + 1}</td>
                <td><ClubLink club={world.clubs[r.clubId]} /></td>
                <td className="num text-right">{r.played}</td>
                <td className="num text-right">{r.goalsFor - r.goalsAgainst}</td>
                <td className="num text-right font-semibold">{r.points}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

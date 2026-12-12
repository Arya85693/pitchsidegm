/**
 * The youth academy: the academy's rating and real graduates, and the user's prospects (15 to 20),
 * who can be promoted to the first team or let go.
 */
import { ACADEMY_TUNING, DUAL_MIN_AGE, academyLimit, academyOverflow, academyRating, lastAgeFor, prospectsOf } from "../../engine/academy";
import { DEVELOPMENT_TUNING } from "../../engine/development";
import type { Club, Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { Empty, PageTitle, Panel, PlayerLink, PosTag, Rating } from "../components/bits";
import { age, ovr, squad, userClub } from "../lib/select";

/** Words for an academy rating. */
export function academyLabel(rating: number): string {
  return rating >= 78 ? "Elite" : rating >= 68 ? "Excellent" : rating >= 56 ? "Good" : rating >= 46 ? "Average" : "Basic";
}

/** Academy rating, its best prospects and the real players it produced, for any club. */
export function AcademyPanel({ club }: { club: Club }) {
  const world = useWorld();
  const rating = Math.round(academyRating(club));
  const graduates = (club.academy?.graduates ?? []).map((id) => world.players[id]).filter((p): p is Player => !!p);
  const best = club.id === world.meta.userClubId ? [] : prospectsOf(world, club.id).sort((a, b) => b.potential - a.potential).slice(0, 5);
  return (
    <Panel title="Academy">
      <div className="flex items-baseline gap-3">
        <span className="num text-4xl font-bold">{rating}</span>
        <span className="text-lg">{academyLabel(rating)}</span>
      </div>
      <p className="text-sm text-muted mt-1">
        From real records: how many of today's top-flight players came through the club, and how good they are.
      </p>
      {best.length > 0 && (
        <>
          <p className="label mt-3">Best prospects</p>
          <ul className="mt-1 space-y-1 text-sm">
            {best.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2">
                <span><PlayerLink player={p} />{p.realYouth && <RealTag />}</span>
                <span className="num text-muted text-xs">{age(world, p)} · {potentialRange(p, age(world, p), lastAgeFor(club))}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {graduates.length > 0 && (
        <>
          <p className="label mt-3">Graduates in the game</p>
          <ul className="mt-1 space-y-1 text-sm">
            {graduates.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2">
                <PlayerLink player={p} />
                <span className="text-muted text-xs">{p.clubId ? world.clubs[p.clubId]?.shortName : ""}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}

/** Scouts' range for a prospect's potential: wide at 15, narrowing each year to his last academy year. */
export function potentialRange(p: Player, a: number, lastAge: number): string {
  const spread = Math.max(1, lastAge + 1 - a);
  return `${Math.max(ovr(p), p.potential - spread)}–${Math.min(99, p.potential + spread)}`;
}

/** Marks a real academy player (from records or the press) as against a generated one. */
export function RealTag() {
  return <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted" title="A real academy player">Real</span>;
}

export function AcademyScreen() {
  const world = useWorld();
  const { run, busy } = useGame();
  const club = userClub(world);
  const last = lastAgeFor(club);
  const prospects = prospectsOf(world, club.id).sort((a, b) => age(world, b) - age(world, a) || b.potential - a.potential);
  const squadSize = squad(world, club.id).filter((p) => !p.loanFrom).length;
  const full = squadSize >= DEVELOPMENT_TUNING.maxSquad;
  const overflow = academyOverflow(world);
  // Show the outcome of the last academy action: the prospect is still here, was just promoted,
  // or has gone (deleted, or a free agent from this academy).
  const id = world.notice?.playerId ?? "";
  const was = world.players[id];
  const notice = world.notice && id && (world.prospects?.[id] || !was || was.clubId === club.id || !was.clubId) ? world.notice : null;
  // First-team players young enough for the academy: they can split time or go back down.
  const young = squad(world, club.id).filter((p) => !p.loanFrom && age(world, p) <= last).sort((a, b) => age(world, a) - age(world, b));

  return (
    <div>
      <PageTitle kicker="Youth academy" title={`${club.shortName} Academy`} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title={`Prospects (${prospects.length})`} className="lg:col-span-2">
          <p className="text-sm text-muted mb-3">
            Prospects join at {ACADEMY_TUNING.intakeAge} and can stay until {last}; the academy holds up to {academyLimit(club)}. Promote them when they are ready:
            they develop faster with first-team minutes. After their age-{last} season they join the first team if they are good
            enough (or go out on loan), otherwise they leave. Scouts' potential ranges narrow as they grow. First-team squad: {squadSize}/{DEVELOPMENT_TUNING.maxSquad}.
          </p>
          {overflow && (
            <p className="mb-3 text-sm font-semibold text-neg">
              The academy has {overflow.count} players and room for {overflow.limit}. Promote or release {overflow.count - overflow.limit} to play on.
            </p>
          )}
          {notice && <p className={`mb-3 text-sm font-semibold ${notice.ok ? "text-pos" : "text-neg"}`}>{notice.text}</p>}
          {prospects.length === 0 ? <Empty>No prospects right now. A new intake joins every summer.</Empty> : (
            <div className="overflow-x-auto">
              <table className="table-broadcast text-sm min-w-[620px]">
                <thead>
                  <tr><th>Pos</th><th>Player</th><th className="text-right">Age</th><th className="text-right">Ovr</th><th className="text-right">Potential</th><th /></tr>
                </thead>
                <tbody>
                  {prospects.map((p) => {
                    const a = age(world, p);
                    return (
                      <tr key={p.id}>
                        <td><PosTag pos={p.positions[0]} /></td>
                        <td>
                          <span className="font-semibold"><PlayerLink player={p} /></span>
                          {p.realYouth && <RealTag />}
                          <span className="text-muted text-xs ml-2">{p.nationalityName}</span>
                        </td>
                        <td className="num text-right">{a}</td>
                        <td className="text-right"><Rating value={ovr(p)} size="sm" /></td>
                        <td className="num text-right">{potentialRange(p, a, last)}</td>
                        <td className="text-right whitespace-nowrap">
                          {a >= DUAL_MIN_AGE && (
                            <button className="btn text-xs mr-2" disabled={busy || full} title="Joins the first-team squad and plays for the academy when he isn't picked"
                              onClick={() => run({ type: "dualRegister", playerId: p.id })}>Split time</button>
                          )}
                          <button className="btn text-xs" disabled={busy || full} title={full ? "The first-team squad is full" : undefined}
                            onClick={() => run({ type: "promoteProspect", playerId: p.id })}>Promote</button>
                          <button className="btn text-xs ml-2 border-neg text-neg" disabled={busy}
                            onClick={() => { if (window.confirm(`Let ${p.name} go? This cannot be undone.`)) run({ type: "releaseProspect", playerId: p.id }); }}>Release</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <AcademyPanel club={club} />
        {young.length > 0 && (
          <Panel title="Young players with the first team" className="lg:col-span-2">
            <p className="text-sm text-muted mb-3">
              Players up to {last} can split time: they can be picked for the first team and play for the academy when they aren't,
              so they keep playing and don't sulk on the bench. Or send them back to the academy.
            </p>
            <div className="overflow-x-auto">
              <table className="table-broadcast text-sm min-w-[620px]">
                <thead><tr><th>Pos</th><th>Player</th><th className="text-right">Age</th><th className="text-right">Ovr</th><th className="text-right">Pot</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {young.map((p) => {
                    const a = age(world, p);
                    return (
                      <tr key={p.id}>
                        <td><PosTag pos={p.positions[0]} /></td>
                        <td className="font-semibold"><PlayerLink player={p} /></td>
                        <td className="num text-right">{a}</td>
                        <td className="text-right"><Rating value={ovr(p)} size="sm" /></td>
                        <td className="num text-right text-muted">{p.potential}</td>
                        <td className="text-xs">{p.dual ? <span className="text-pos">First team and academy</span> : <span className="text-muted">First team</span>}</td>
                        <td className="text-right whitespace-nowrap">
                          {a >= DUAL_MIN_AGE && (
                            <button className={`btn text-xs ${p.dual ? "btn-primary" : ""}`} disabled={busy}
                              onClick={() => run({ type: "setDual", playerId: p.id, on: !p.dual })}>{p.dual ? "Stop splitting" : "Split time"}</button>
                          )}
                          <button className="btn text-xs ml-2" disabled={busy}
                            onClick={() => run({ type: "sendToAcademy", playerId: p.id })}>To academy</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}

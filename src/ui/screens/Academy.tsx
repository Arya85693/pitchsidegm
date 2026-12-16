/**
 * The youth academy: the academy's rating, the user's prospects (15 to 20) as one row each to
 * promote or let go, the academy's real graduates, and young first-team players who can split time.
 */
import { ACADEMY_TUNING, DUAL_MIN_AGE, academyLimit, academyOverflow, academyRating, lastAgeFor, prospectsOf } from "../../engine/academy";
import { DEVELOPMENT_TUNING } from "../../engine/development";
import type { Club, Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { PlayerLink } from "../components/bits";
import { attrColour, PageHead, PlayerLine } from "../components/SquadKit";
import { age, ovr, squad, userClub } from "../lib/select";
import { Tip } from "../components/Tip";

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
    <section className="tile" style={{ background: "var(--color-card)" }}>
      <h2 className="text-2xl">Academy</h2>
      <div className="mt-2 flex items-baseline gap-3" title="From real records: how many of today's top-flight players came through the club, and how good they are">
        <span className="num text-6xl font-extrabold leading-none" style={{ color: attrColour(rating) }}>{rating}</span>
        <span className="font-display text-2xl font-bold">{academyLabel(rating)}</span>
      </div>
      {best.length > 0 && (
        <>
          <h3 className="mt-4 text-lg">Best prospects</h3>
          <ul className="mt-1 space-y-1 text-sm">
            {best.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2">
                <span><PlayerLink player={p} />{p.realYouth && <RealTag />}</span>
                <span className="num text-xs text-muted">{age(world, p)} · {potentialRange(p, age(world, p), lastAgeFor(club))}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {graduates.length > 0 && (
        <>
          <h3 className="mt-4 text-lg">Graduates in the game</h3>
          <ul className="mt-1 flex flex-wrap gap-1.5 text-sm">
            {graduates.map((p) => (
              <li key={p.id} className="rounded-sm bg-raised px-2 py-1">
                <PlayerLink player={p} />
                {p.clubId && <span className="ml-1.5 text-xs text-muted">{world.clubs[p.clubId]?.shortName}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Scouts' range for a prospect's potential: wide at 15, narrowing each year to his last academy year. */
export function potentialRange(p: Player, a: number, lastAge: number): string {
  const spread = Math.max(1, lastAge + 1 - a);
  return `${Math.max(ovr(p), p.potential - spread)}–${Math.min(99, p.potential + spread)}`;
}

/** Marks a real academy player (from records or the press) as against a generated one. */
export function RealTag() {
  return <span className="ml-2 rounded-sm bg-white/10 px-1.5 py-0.5 text-xs font-semibold text-muted" title="A real academy player">Real</span>;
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

  const rating = Math.round(academyRating(club));
  return (
    <div>
      <Tip id="academy">Promote a youngster when he's ready for the first team. A new intake arrives every year, so keep room for it.</Tip>
      <PageHead title="Academy" facts={[
        ["Academy rating", <span style={{ color: attrColour(rating) }}>{rating} <span className="text-base font-semibold text-muted">{academyLabel(rating)}</span></span>],
        ["Prospects", `${prospects.length} of ${academyLimit(club)}`],
        ["First-team squad", `${squadSize} of ${DEVELOPMENT_TUNING.maxSquad}`],
        ["Ages", `${ACADEMY_TUNING.intakeAge}–${last}`],
      ]} />

      {overflow && (
        <p className="mb-4 border-l-4 border-neg pl-3 font-semibold text-neg">
          The academy has {overflow.count} players and room for {overflow.limit}. Promote or release {overflow.count - overflow.limit} to play on.
        </p>
      )}
      {notice && <p className={`mb-4 border-l-4 pl-3 font-semibold ${notice.ok ? "border-pos text-pos" : "border-neg text-neg"}`}>{notice.text}</p>}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section>
          <h2 className="text-2xl" title={`They develop faster with first-team minutes. After their age-${last} season they join the first team if they are good enough, otherwise they leave.`}>
            Prospects
          </h2>
          {prospects.length === 0 ? <p className="mt-3 text-muted">No prospects right now: a new intake joins every summer.</p> : (
            <ul className="rule-list mt-2" data-prospects>
              {prospects.map((p) => {
                const a = age(world, p);
                return (
                  <PlayerLine key={p.id} player={p} rating={ovr(p)} shirt={false} className="prospect"
                    tags={p.realYouth && <RealTag />}
                    sub={<>{a} years, {p.nationalityName}</>}
                  >
                    <span className="w-24 text-right" title="Scouts' range for his potential">
                      <span className="block text-[11px] text-dim">Potential</span>
                      <span className="num text-xl font-extrabold leading-none" data-potential>{potentialRange(p, a, last)}</span>
                    </span>
                    <span className="flex gap-1.5">
                      {a >= DUAL_MIN_AGE && (
                        <button className="quiet-btn" disabled={busy || full} title="Joins the first-team squad and plays for the academy when he isn't picked"
                          onClick={() => run({ type: "dualRegister", playerId: p.id })}>Split time</button>
                      )}
                      <button className="quiet-btn is-main" disabled={busy || full} title={full ? "The first-team squad is full" : undefined}
                        onClick={() => run({ type: "promoteProspect", playerId: p.id })}>Promote</button>
                      <button className="quiet-btn is-danger" disabled={busy}
                        onClick={() => { if (window.confirm(`Let ${p.name} go? This cannot be undone.`)) run({ type: "releaseProspect", playerId: p.id }); }}>Release</button>
                    </span>
                  </PlayerLine>
                );
              })}
            </ul>
          )}
        </section>
        <div className="content-start">
          <AcademyPanel club={club} />
        </div>
      </div>

      {young.length > 0 && (
        <section className="mt-10">
          <h2 className="text-2xl" title={`Up to ${last}, they can split time: picked for the first team, and playing for the academy when they aren't.`}>Young players with the first team</h2>
          <ul className="rule-list mt-2 max-w-4xl">
            {young.map((p) => {
              const a = age(world, p);
              return (
                <PlayerLine key={p.id} player={p} rating={ovr(p)}
                  sub={<>{a} years, potential {p.potential}{p.dual ? <span className="text-pos">, first team and academy</span> : ""}</>}
                >
                  <span className="flex gap-1.5">
                    {a >= DUAL_MIN_AGE && (
                      <button className={`quiet-btn ${p.dual ? "is-main" : ""}`} disabled={busy}
                        onClick={() => run({ type: "setDual", playerId: p.id, on: !p.dual })}>{p.dual ? "Stop splitting" : "Split time"}</button>
                    )}
                    <button className="quiet-btn" disabled={busy}
                      onClick={() => run({ type: "sendToAcademy", playerId: p.id })}>To academy</button>
                  </span>
                </PlayerLine>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

/**
 * Training: how hard the squad works, and each player's individual work (an attribute focus,
 * and a new position to learn). The engine side is training.ts.
 */
import { formatDate } from "../../engine/calendar";
import { POSITION_NAME } from "../lib/format";
import {
  FOCUS, INTENSITY_LABEL, TRAINING_TUNING, learnDays, learnEta, learnProgress, learnable,
  type TrainingFocus, type TrainingIntensity, type TrainingPlan,
} from "../../engine/training";
import type { Player, Position } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { PageTitle, Panel, PlayerLink, PosTag, Rating } from "../components/bits";
import { age, ovr, squad, userClub } from "../lib/select";

const INTENSITY_TEXT: Record<TrainingIntensity, string> = {
  light: "Fewer knocks in training and fresher legs on matchday. Young players come on a bit slower; older ones age more gently.",
  normal: "The usual week.",
  hard: "Young players who take it seriously come on faster. More training injuries, slower recovery between games, and the over-30s feel it.",
};

const pct = (x: number) => Math.round(x * 100);

export function TrainingScreen() {
  const world = useWorld();
  const { run, busy } = useGame();
  const club = userClub(world);
  const intensity = world.training?.intensity ?? "normal";
  const plans = world.training?.plans ?? {};
  const players = squad(world, club.id);
  const focused = players.filter((p) => (plans[p.id]?.focus ?? "balanced") !== "balanced").length;
  const learning = players.filter((p) => plans[p.id]?.learn).length;
  const id = world.notice?.playerId;
  const notice = world.notice && id && players.some((p) => p.id === id) && !world.notice.ok ? world.notice : null;
  const t = TRAINING_TUNING;

  const setPlan = (p: Player, plan: TrainingPlan, change: Partial<{ focus: TrainingFocus; learn: Position | null }>) =>
    run({ type: "trainingPlan", playerId: p.id, focus: change.focus ?? plan.focus, learn: change.learn !== undefined ? change.learn : plan.learn ?? null });

  return (
    <div>
      <PageTitle kicker="Training ground" title="Training" right={<span className="text-sm text-muted">{focused} with a focus · {learning} learning a position</span>} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Intensity">
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Training intensity">
            {(["light", "normal", "hard"] as const).map((level) => (
              <button key={level} role="radio" aria-checked={intensity === level} disabled={busy}
                onClick={() => run({ type: "trainingIntensity", intensity: level })}
                className={`card py-2 font-display text-lg font-bold uppercase transition-colors hover:bg-card-hover ${intensity === level ? "border-accent ring-1 ring-accent" : ""}`}>
                {INTENSITY_LABEL[level]}
              </button>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted">{INTENSITY_TEXT[intensity]}</p>
          {intensity !== "normal" && (
            <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted">Training injuries</dt><dd className="num">{pct(t.injury[intensity]) - 100 > 0 ? "+" : ""}{pct(t.injury[intensity]) - 100}%</dd>
              <dt className="text-muted">Recovery</dt><dd className="num">{pct(t.recovery[intensity]) - 100 > 0 ? "+" : ""}{pct(t.recovery[intensity]) - 100}%</dd>
              <dt className="text-muted">Growth, 23 and under</dt>
              <dd className="num">{intensity === "hard" ? `up to +${pct(t.hardGrowth)}%` : `${pct(t.lightGrowth) - 100}%`}</dd>
              <dt className="text-muted">Decline, 30 and over</dt>
              <dd className="num">{intensity === "hard" ? `+${pct(t.hardDecline) - 100}%` : `${pct(t.lightDecline) - 100}%`}</dd>
            </dl>
          )}
        </Panel>
        <Panel title="How it works" className="lg:col-span-2">
          <ul className="space-y-1.5 text-sm text-muted">
            <li><span className="text-text font-semibold">Focus</span> decides where a player's development goes each summer. It doesn't make him grow more: age, minutes and form still decide that. It makes those attributes take more of the growth, and hold up longer once he's past his best.</li>
            <li><span className="text-text font-semibold">New position</span> takes about {t.learnDays} days of training within the same line (centre-back to full-back), longer across lines, and is quicker for younger players. Injured players and the June break don't count. Once he has it, he plays there at full strength.</li>
          </ul>
        </Panel>

        <Panel title={`Squad (${players.length})`} className="lg:col-span-3">
          {notice && <p className="mb-3 text-sm font-semibold text-neg">{notice.text}</p>}
          <div className="overflow-x-auto">
            <table className="table-broadcast text-sm min-w-[760px]">
              <thead>
                <tr><th>Pos</th><th>Player</th><th className="text-right">Age</th><th className="text-right">Ovr</th><th>Focus</th><th>New position</th><th>Progress</th></tr>
              </thead>
              <tbody>
                {players.map((p) => {
                  const plan: TrainingPlan = plans[p.id] ?? { focus: "balanced" };
                  const gk = p.positions[0] === "GK";
                  const options = learnable(p);
                  const injured = !!p.injury && p.injury.until > world.meta.date;
                  const eta = learnEta(world, p, plan);
                  const done = learnProgress(world, p, plan);
                  return (
                    <tr key={p.id}>
                      <td><PosTag pos={p.positions[0]} /></td>
                      <td>
                        <span className="font-semibold"><PlayerLink player={p} /></span>
                        <span className="text-muted text-xs ml-2">{p.positions.join(" · ")}</span>
                      </td>
                      <td className="num text-right">{age(world, p)}</td>
                      <td className="text-right"><Rating value={ovr(p)} size="sm" /></td>
                      <td>
                        <select aria-label={`Focus for ${p.name}`} disabled={busy} value={plan.focus}
                          className="rounded-md bg-raised border border-line-strong px-2 py-1 text-sm"
                          onChange={(e) => setPlan(p, plan, { focus: e.target.value as TrainingFocus })}>
                          {(Object.keys(FOCUS) as TrainingFocus[]).filter((f) => f !== "goalkeeping" || gk).map((f) => (
                            <option key={f} value={f}>{FOCUS[f].label}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {gk ? <span className="text-dim">–</span> : (
                          <select aria-label={`New position for ${p.name}`} disabled={busy} value={plan.learn ?? ""}
                            className="rounded-md bg-raised border border-line-strong px-2 py-1 text-sm"
                            onChange={(e) => setPlan(p, plan, { learn: (e.target.value || null) as Position | null })}>
                            <option value="">None</option>
                            {options.map((pos) => (
                              <option key={pos} value={pos}>{pos} · {POSITION_NAME[pos]} ({learnDays(world, p, pos)} days)</option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="min-w-40">
                        {plan.learn && eta ? (
                          <div>
                            <div className="h-1.5 rounded bg-line overflow-hidden">
                              <div className="h-full bg-accent" style={{ width: `${pct(done)}%` }} />
                            </div>
                            <span className="text-xs text-muted">
                              {pct(done)}% · {injured ? "paused while injured" : `around ${formatDate(eta)}`}
                            </span>
                          </div>
                        ) : <span className="text-dim">–</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}

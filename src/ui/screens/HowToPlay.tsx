/**
 * How to play: what each part of the game is for, in the order a new manager meets it. Opens from
 * the ? in the top bar (and Save → How to play) inside a game, and from the title screen.
 */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { queueTour } from "../components/Tour";
import { resetTips } from "../components/Tip";
import { useWorld } from "../../game/GameContext";

type Part = { id: string; title: string; body: React.ReactNode };

const PARTS: Part[] = [
  {
    id: "first-week",
    title: "Your first week",
    body: (
      <>
        <p>A new save starts on the club's real squad, budget and board. A good first week:</p>
        <ol className="htp-steps">
          <li><b>Read the inbox.</b> The board sets its target for the season, and your staff report on the squad.</li>
          <li><b>Look at the squad.</b> Squad → Squad shows the team the game picked for you. Change it, or leave it.</li>
          <li><b>Set your tactics.</b> Squad → Tactics: formation, mentality, pressing, tempo and width.</li>
          <li><b>Check the money.</b> The transfer budget is at the top of every page. Wages come out of a separate budget (Club → Finances).</li>
          <li><b>Press Continue.</b> Days play out to your next match. Bids, news and messages arrive as they happen.</li>
        </ol>
      </>
    ),
  },
  {
    id: "time",
    title: "Moving time on",
    body: (
      <>
        <p>
          Continue plays every day up to your next match. The arrow beside it moves one day, a week, to the next
          transfer window or deadline day, or to the end of the season. Stop halts a long run at the end of the day.
        </p>
        <p>
          It stops on its own for your next match, a full academy or the end of the season.
        </p>
      </>
    ),
  },
  {
    id: "match",
    title: "Match day",
    body: (
      <>
        <p>
          On match day the top bar offers <b>Watch match</b> and <b>Quick sim</b>. Quick sim plays it instantly and
          takes you to the report. Watching, you see every pass in 2D or 3D. Switch view and camera at the top right
          of the pitch, or go full screen.
        </p>
        <p>
          Change speed, pause, make substitutions or change the formation as it plays. Live stats, the commentary
          and both line-ups sit beside the pitch; on a phone they are tabs under it.
        </p>
      </>
    ),
  },
  {
    id: "team",
    title: "Team and tactics",
    body: (
      <>
        <p>
          Every player has a rating in each position he can play. Squad → Squad is the team sheet: drag players
          in and out, and see how well each one fits his spot. Tired players are weaker, so rotate in a busy week.
        </p>
        <p>
          Squad → Tactics sets how you play. Players suit some styles better than others: pressing wants stamina,
          pace and tackling; possession wants passing, vision and composure; direct play wants pace, strength and
          long passing. A player's fit shows on his page and in searches.
        </p>
      </>
    ),
  },
  {
    id: "development",
    title: "Training and the academy",
    body: (
      <>
        <p>
          Squad → Training sets intensity for the whole squad and a focus for each player. Hard training brings on
          young players faster but causes more injuries. A player can also learn a new position over a few months.
        </p>
        <p>
          Youngsters arrive in the academy each year. Promote the best to the first team. When the academy is
          full, you have to promote or release players before you can play on.
        </p>
      </>
    ),
  },
  {
    id: "buying",
    title: "Buying players",
    body: (
      <>
        <p>
          Find players in Transfers → Search players, or ask the chief scout (Recommended, and Transfers → Scout).
          Search by position, rating, potential, fit, age and price. A player listed as able to play a position
          shows up for it, marked "Also plays here".
        </p>
        <p>
          Make an offer from his page. The selling club accepts, rejects or comes back with a counter-offer, and
          after a few rounds it may walk away. Agree the fee, then his wages and contract with his agent. Every deal
          gets a grade from A+ to F for the price you paid.
        </p>
        <p>Loans work the same way: you agree how much of his wages you pay, and he goes back at the end of the season.</p>
      </>
    ),
  },
  {
    id: "selling",
    title: "Selling players",
    body: (
      <>
        <p>
          Other clubs bid for your players whether you list them or not. Each bid opens talks in Transfers: accept
          it, reject it or ask for more. Each counter shows how far the buyer moved and roughly how high your scout
          thinks they will go.
        </p>
        <p>
          Clubs pay more for a player you clearly want to keep. Sometimes a rival club bids too, and the price
          goes up. A finished sale gets a grade for you too.
        </p>
      </>
    ),
  },
  {
    id: "contracts",
    title: "Contracts",
    body: (
      <p>
        Squad → Contracts lists every deal and when it ends. Renew a player before his contract runs out, or he
        leaves for nothing: click his name and the talks with his agent open on their own screen, laid out like
        buying a player. An unhappy player may ask to leave: open his page and use Talk to him.
      </p>
    ),
  },
  {
    id: "money",
    title: "Money and the rules",
    body: (
      <>
        <p>
          Income comes from TV, matchday, commercial deals and prize money; most of it goes on wages. Club →
          Finances shows the budgets, the accounts and where the money goes.
        </p>
        <p>
          After each season the books are checked against your country's financial rules, and UEFA's if you play
          in Europe. Profit on a sale counts, so selling a player from your academy helps.
        </p>
      </>
    ),
  },
  {
    id: "board",
    title: "The board and your job",
    body: (
      <>
        <p>
          The board expects the finish your squad's strength deserves. "Your job" at the top of every page shows how
          they rate you. A bad run against what the squad should take is what costs you; the odd bad week doesn't.
        </p>
        <p>
          If you're sacked, Club → Jobs lists the clubs that want you.
        </p>
      </>
    ),
  },
  {
    id: "world",
    title: "The world around you",
    body: (
      <p>
        Every league and cup plays out around you, Europe included, along with international football. The news
        follows real football: injuries, transfers and managers changing jobs come through as they happen. The
        press want a word after big games; your answers move morale.
      </p>
    ),
  },
  {
    id: "saves",
    title: "Saves",
    body: (
      <p>
        The game saves in this browser as you play. Save → Save exports a file you can import on another device,
        and the title screen can keep saves in the cloud if you sign in.
      </p>
    ),
  },
];

/** Inside a game: with the tour button for this save. */
export function HelpScreen() {
  const world = useWorld();
  return <HowToPlayScreen inGame saveId={world.meta.id} />;
}

export function HowToPlayScreen({ inGame = false, saveId }: { inGame?: boolean; saveId?: string }) {
  const navigate = useNavigate();
  const [tipsBack, setTipsBack] = useState(false);
  return (
    <div className={inGame ? "" : "mx-auto max-w-5xl px-4 sm:px-6 py-8"}>
      {!inGame && (
        <p className="mb-6">
          <Link to="/" className="text-sm text-muted hover:text-text">Back to the title screen</Link>
        </p>
      )}
      <h1 className="text-4xl">How to play</h1>
      <p className="mt-2 max-w-2xl text-muted">
        You run a real club: the team, the transfers and the money. Everything else in the world plays out around you.
      </p>

      <div className="mt-8 grid gap-10 lg:grid-cols-[13rem_1fr]">
        <nav aria-label="On this page" className="lg:sticky lg:top-40 self-start">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 lg:block lg:space-y-1.5 text-sm">
            {PARTS.map((p) => (
              <li key={p.id}><a href={`#${p.id}`} className="text-muted hover:text-text">{p.title}</a></li>
            ))}
          </ul>
        </nav>
        <div className="max-w-[68ch] space-y-10">
          {PARTS.map((p) => (
            <section key={p.id} id={p.id} className="htp-part scroll-mt-40">
              <h2 className="text-2xl">{p.title}</h2>
              <div className="mt-3 space-y-3 leading-relaxed">{p.body}</div>
            </section>
          ))}
          <section className="htp-part">
            <h2 className="text-2xl">Tour and tips</h2>
            <p className="mt-3 leading-relaxed">
              New saves start with a tour that opens every page and explains it. Each screen shows a tip the first time you open it.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {inGame && saveId && (
                <button className="btn btn-primary" onClick={() => { queueTour(saveId); navigate("/dashboard"); }}>
                  Run the tour again
                </button>
              )}
              <button className="btn" disabled={tipsBack} onClick={() => { resetTips(); setTipsBack(true); }}>
                {tipsBack ? "Tips are back on" : "Show every tip again"}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

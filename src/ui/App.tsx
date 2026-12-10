/**
 * Phase 0 shell. Phase 4 replaces this with the full app (routes, saves, screens).
 */
export function App() {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-line bg-card">
        <div className="mx-auto max-w-6xl px-5 h-14 flex items-center gap-3">
          <span className="h-2.5 w-2.5 rounded-full bg-accent" aria-hidden />
          <span className="font-display text-2xl font-bold tracking-wide">
            PITCHSIDE<span className="text-accent">GM</span>
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-12 flex-1">
        <p className="label">Phase 0 · Setup</p>
        <h1 className="text-5xl mt-2">Your club. Real players. A living world.</h1>
        <p className="mt-4 max-w-2xl text-muted">
          A free soccer management game in your browser, with ratings calculated from real match
          statistics.
        </p>
        <button className="btn btn-primary mt-8" disabled>
          New game, coming in Phase 4
        </button>
      </main>
    </div>
  );
}

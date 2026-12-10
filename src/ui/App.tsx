import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { GameProvider, LAST_SAVE_KEY, useGame } from "../game/GameContext";
import { GameShell } from "./screens/GameShell";
import { Home } from "./screens/Home";
import { NewGame } from "./screens/NewGame";
import { Dashboard } from "./screens/Dashboard";
import { SquadScreen } from "./screens/Squad";
import { TableScreen } from "./screens/Table";
import { CompetitionsScreen } from "./screens/Competitions";
import { FixturesScreen } from "./screens/Fixtures";
import { MatchScreen } from "./screens/Match";
import { ClubScreen } from "./screens/Club";
import { PlayerScreen } from "./screens/Player";
import { LeadersScreen } from "./screens/Leaders";
import { NewsScreen } from "./screens/News";
import { SaveScreen } from "./screens/SaveSettings";
import { LiveMatchScreen } from "./screens/LiveMatch";
import { ScoutScreen } from "./screens/Scout";
import { FinancesScreen } from "./screens/Finances";
import { TransfersScreen } from "./screens/Transfers";

export function App() {
  return (
    <GameProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/new" element={<NewGame />} />
          <Route element={<RequireSave />}>
            <Route element={<GameShell />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/squad" element={<SquadScreen />} />
              <Route path="/table" element={<TableScreen />} />
              <Route path="/table/:leagueId" element={<TableScreen />} />
              <Route path="/fixtures" element={<FixturesScreen />} />
              <Route path="/competitions" element={<CompetitionsScreen />} />
              <Route path="/competitions/:compId" element={<CompetitionsScreen />} />
              <Route path="/match/:fixtureId" element={<MatchScreen />} />
              <Route path="/live/:fixtureId" element={<LiveMatchScreen />} />
              <Route path="/club/:clubId" element={<ClubScreen />} />
              <Route path="/player/:playerId" element={<PlayerScreen />} />
              <Route path="/leaders" element={<LeadersScreen />} />
              <Route path="/scout" element={<ScoutScreen />} />
              <Route path="/finances" element={<FinancesScreen />} />
              <Route path="/transfers" element={<TransfersScreen />} />
              <Route path="/news" element={<NewsScreen />} />
              <Route path="/save" element={<SaveScreen />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </GameProvider>
  );
}


/**
 * Screens inside a save need an open world. After a page refresh the worker starts empty,
 * so the last save played is reopened automatically instead of dropping you to the title.
 */
function RequireSave() {
  const { world, run } = useGame();
  const [state, setState] = useState<"idle" | "loading" | "none">("idle");
  useEffect(() => {
    if (world || state !== "idle") return;
    const last = localStorage.getItem(LAST_SAVE_KEY);
    if (!last) {
      setState("none");
      return;
    }
    setState("loading");
    run({ type: "load", saveId: last }).catch(() => {
      localStorage.removeItem(LAST_SAVE_KEY);
      setState("none");
    });
  }, [world, state, run]);
  if (world) return <Outlet />;
  if (state === "none") return <Navigate to="/" replace />;
  return <p className="p-10 text-muted">Opening your save…</p>;
}

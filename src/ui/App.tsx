import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Analytics } from "@vercel/analytics/react";
import { GameProvider, LAST_SAVE_KEY, useGame } from "../game/GameContext";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Home } from "./screens/Home";

// Each screen is its own file, downloaded the first time it is opened. The title screen
// loads only what it needs, which matters on a phone (Phase 14).
const GameShell = lazy(() => import("./screens/GameShell").then((m) => ({ default: m.GameShell })));
const NewGame = lazy(() => import("./screens/NewGame").then((m) => ({ default: m.NewGame })));
const Dashboard = lazy(() => import("./screens/Dashboard").then((m) => ({ default: m.Dashboard })));
const SquadScreen = lazy(() => import("./screens/Squad").then((m) => ({ default: m.SquadScreen })));
const AcademyScreen = lazy(() => import("./screens/Academy").then((m) => ({ default: m.AcademyScreen })));
const TrainingScreen = lazy(() => import("./screens/Training").then((m) => ({ default: m.TrainingScreen })));
const TableScreen = lazy(() => import("./screens/Table").then((m) => ({ default: m.TableScreen })));
const CompetitionsScreen = lazy(() => import("./screens/Competitions").then((m) => ({ default: m.CompetitionsScreen })));
const FixturesScreen = lazy(() => import("./screens/Fixtures").then((m) => ({ default: m.FixturesScreen })));
const CalendarScreen = lazy(() => import("./screens/Calendar").then((m) => ({ default: m.CalendarScreen })));
const MatchScreen = lazy(() => import("./screens/Match").then((m) => ({ default: m.MatchScreen })));
const ClubScreen = lazy(() => import("./screens/Club").then((m) => ({ default: m.ClubScreen })));
const PlayerScreen = lazy(() => import("./screens/Player").then((m) => ({ default: m.PlayerScreen })));
const LeadersScreen = lazy(() => import("./screens/Leaders").then((m) => ({ default: m.LeadersScreen })));
const InjuriesScreen = lazy(() => import("./screens/Injuries").then((m) => ({ default: m.InjuriesScreen })));
const ContractsScreen = lazy(() => import("./screens/Contracts").then((m) => ({ default: m.ContractsScreen })));
const ManagersScreen = lazy(() => import("./screens/Managers").then((m) => ({ default: m.ManagersScreen })));
const InternationalScreen = lazy(() => import("./screens/International").then((m) => ({ default: m.InternationalScreen })));
const JobOffersScreen = lazy(() => import("./screens/Managers").then((m) => ({ default: m.JobOffersScreen })));
const BoardScreen = lazy(() => import("./screens/Board").then((m) => ({ default: m.BoardScreen })));
const ManagerScreen = lazy(() => import("./screens/Managers").then((m) => ({ default: m.ManagerScreen })));
const InboxScreen = lazy(() => import("./screens/Inbox").then((m) => ({ default: m.InboxScreen })));
const SeasonReviewScreen = lazy(() => import("./screens/SeasonReview").then((m) => ({ default: m.SeasonReviewScreen })));
const NewsScreen = lazy(() => import("./screens/News").then((m) => ({ default: m.NewsScreen })));
const SaveScreen = lazy(() => import("./screens/SaveSettings").then((m) => ({ default: m.SaveScreen })));
const LiveMatchScreen = lazy(() => import("./screens/LiveMatch").then((m) => ({ default: m.LiveMatchScreen })));
const ScoutScreen = lazy(() => import("./screens/Scout").then((m) => ({ default: m.ScoutScreen })));
const FinancesScreen = lazy(() => import("./screens/Finances").then((m) => ({ default: m.FinancesScreen })));
const TransfersScreen = lazy(() => import("./screens/Transfers").then((m) => ({ default: m.TransfersScreen })));
const HelpScreen = lazy(() => import("./screens/HowToPlay").then((m) => ({ default: m.HelpScreen })));
const HowToPlayScreen = lazy(() => import("./screens/HowToPlay").then((m) => ({ default: m.HowToPlayScreen })));
const DealScreen = lazy(() => import("./screens/Deal").then((m) => ({ default: m.DealScreen })));

export function App() {
  return (
    <GameProvider>
      <BrowserRouter>
        <ScrollToTop />
        <RoutedErrorBoundary>
        <Suspense fallback={<p className="p-10 text-muted">Loading…</p>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/new" element={<NewGame />} />
          <Route path="/how-to-play" element={<HowToPlayScreen />} />
          <Route element={<RequireSave />}>
            <Route element={<GameShell />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/jobs" element={<JobOffersScreen />} />
              <Route path="/board" element={<BoardScreen />} />
              <Route path="/squad" element={<SquadScreen />} />
              <Route path="/academy" element={<AcademyScreen />} />
              <Route path="/training" element={<TrainingScreen />} />
              <Route path="/table" element={<TableScreen />} />
              <Route path="/table/:leagueId" element={<TableScreen />} />
              <Route path="/fixtures" element={<FixturesScreen />} />
              <Route path="/calendar" element={<CalendarScreen />} />
              <Route path="/competitions" element={<CompetitionsScreen />} />
              <Route path="/competitions/:compId" element={<CompetitionsScreen />} />
              <Route path="/international" element={<InternationalScreen />} />
              <Route path="/international/:compId" element={<InternationalScreen />} />
              <Route path="/match/:fixtureId" element={<MatchScreen />} />
              <Route path="/live/:fixtureId" element={<LiveMatchScreen />} />
              <Route path="/club/:clubId" element={<ClubScreen />} />
              <Route path="/player/:playerId" element={<PlayerScreen />} />
              <Route path="/leaders" element={<LeadersScreen />} />
              <Route path="/scout" element={<ScoutScreen />} />
              <Route path="/finances" element={<FinancesScreen />} />
              <Route path="/transfers" element={<TransfersScreen />} />
              <Route path="/transfers/buy/:playerId" element={<DealScreen kind="buy" />} />
              <Route path="/transfers/loan/:playerId" element={<DealScreen kind="loan" />} />
              <Route path="/transfers/renew/:playerId" element={<DealScreen kind="renew" />} />
              <Route path="/news" element={<NewsScreen />} />
              <Route path="/injuries" element={<InjuriesScreen />} />
              <Route path="/contracts" element={<ContractsScreen />} />
              <Route path="/inbox" element={<InboxScreen />} />
              <Route path="/managers" element={<ManagersScreen />} />
              <Route path="/manager/:managerId" element={<ManagerScreen />} />
              <Route path="/review" element={<SeasonReviewScreen />} />
              <Route path="/review/:season" element={<SeasonReviewScreen />} />
              <Route path="/save" element={<SaveScreen />} />
              <Route path="/help" element={<HelpScreen />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        </RoutedErrorBoundary>
        <Analytics />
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

/** A new page starts at the top (the browser would otherwise keep the old page's scroll). */
function ScrollToTop() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname, search]);
  return null;
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>;
}

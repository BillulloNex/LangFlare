import { useQuery, useQueryClient } from "@tanstack/react-query";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { ApiError, api } from "./api";
import { Logo } from "./components/Logo";
import { Login } from "./pages/Login";
import { OverviewPage } from "./pages/Overview";
import { TracesPage } from "./pages/Traces";
import { TraceDetailPage } from "./pages/TraceDetail";
import { SearchPage } from "./pages/Search";
import { ClaudeOrgPage } from "./pages/ClaudeOrg";
import { ProjectsPage } from "./pages/Projects";

function useSession() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        await api.me();
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return false;
        throw err;
      }
    },
    staleTime: Infinity,
  });
}

export function App() {
  const session = useSession();
  const qc = useQueryClient();

  if (session.isLoading) return <div className="loading">Loading…</div>;
  if (session.error) {
    const msg = session.error instanceof Error ? session.error.message : "Could not reach the API";
    return <div className="error-box">{msg}</div>;
  }
  if (session.data === false) return <Login />;

  const logout = async () => {
    await api.logout().catch(() => undefined);
    qc.clear();
    qc.setQueryData(["me"], false);
  };

  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/" className="brand">
          <Logo />
          LangFlare
        </NavLink>
        <nav className="nav">
          <NavLink to="/" end>
            Overview
          </NavLink>
          <NavLink to="/traces">Traces</NavLink>
          <NavLink to="/search">Search</NavLink>
          <NavLink to="/claude">Claude Org</NavLink>
          <NavLink to="/projects">Projects</NavLink>
        </nav>
        <button className="small" onClick={logout}>
          Log out
        </button>
      </header>
      <main className="main">
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/traces" element={<TracesPage />} />
          <Route path="/projects/:projectId/traces/:traceId" element={<TraceDetailPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/claude" element={<ClaudeOrgPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

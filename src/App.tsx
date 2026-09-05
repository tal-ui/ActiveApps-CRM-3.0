import { useEffect, useState } from "react";
import {
  Navigate,
  Outlet,
  Route,
  RouterProvider,
  createBrowserRouter,
  createRoutesFromElements,
  useLocation,
  useParams,
} from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { fetchWorkspaceSettings } from "./lib/workspaceSettings";
import { PAGE_OBJECT, useObjectOn } from "./lib/visibility";
import { setAccent } from "./lib/accent";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Privacy from "./pages/Privacy";
import Dashboard from "./pages/Dashboard";
import ListPage from "./pages/ListPage";
import RecordPage from "./pages/RecordPage";
import TimeTrackingPage from "./pages/TimeTrackingPage";
import CustomFieldsPage from "./pages/settings/CustomFieldsPage";
import LayoutBuilderPage from "./pages/settings/LayoutBuilderPage";
import FinancialDashboard from "./pages/FinancialDashboard";
import PipelinePage from "./pages/PipelinePage";
import TaskBoardPage from "./pages/TaskBoardPage";
import MonthlyDashboard from "./pages/MonthlyDashboard";
import CurrencyCalculator from "./pages/CurrencyCalculator";
import SlackIntegrationPage from "./pages/settings/SlackIntegrationPage";
import MaintenancePage from "./pages/settings/MaintenancePage";
import UsersRolesPage from "./pages/settings/UsersRolesPage";
import AuditLogPage from "./pages/settings/AuditLogPage";
import WorkspaceSettingsPage from "./pages/settings/WorkspaceSettingsPage";
import InvoicingSettingsPage from "./pages/settings/InvoicingSettingsPage";
import EmailSettingsPage from "./pages/settings/EmailSettingsPage";
import AutomationsPage from "./pages/settings/AutomationsPage";
import ObjectsPage from "./pages/settings/ObjectsPage";
import { Spinner } from "./components/ui";

function Protected() {
  const { session, loading } = useAuth();
  const userId = session?.user.id;
  // Workspace settings decide which objects the sidebar shows and which
  // accent the page wears, so the shell waits for them the way it already
  // waits for auth: one small, module-cached row, behind the spinner that is
  // showing anyway. Without this the nav would paint every object and then
  // drop the hidden ones a frame later.
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  useEffect(() => {
    if (!userId) return;
    let mounted = true;
    // The read is only attempted with a session: unauthenticated it would
    // resolve to defaults and those would be cached for the user about to
    // sign in.
    fetchWorkspaceSettings()
      // The workspace setting is the source of truth; localStorage only
      // caches it for the pre-paint script, and this is what refreshes it.
      .then((s) => setAccent(s.uiAccent))
      .finally(() => {
        if (mounted) setSettingsFor(userId);
      });
    return () => {
      mounted = false;
    };
  }, [userId]);
  if (loading || (userId && settingsFor !== userId)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (!session) return <Navigate to="/login" replace />;
  return <Layout />;
}

/**
 * A hidden object's pages redirect to the dashboard — the generic list and
 * record routes, and the bespoke pages that are one object (the Pipeline is
 * opportunities). A stale bookmark lands somewhere useful rather than on a
 * working page for a switched-off feature.
 */
function RequireObject() {
  const { object } = useParams();
  const { pathname } = useLocation();
  const on = useObjectOn(PAGE_OBJECT[pathname] ?? object);
  if (!on) return <Navigate to="/" replace />;
  return <Outlet />;
}

function RequireAdmin() {
  const { session, profile, isAdmin, loading } = useAuth();
  // profile is null only while its fetch is in flight (see auth.tsx invariant)
  if (loading || (session && !profile)) return <Spinner />;
  if (!isAdmin) return <Navigate to="/" replace />;
  return <Outlet />;
}

// A data router rather than <BrowserRouter>: it is what makes useBlocker
// available, so a page with unsaved work (the layout builder) can ask before
// an in-app navigation discards it.
const router = createBrowserRouter(
  createRoutesFromElements(
    <>
          <Route path="/login" element={<Login />} />
          {/* Public: App Review and clients read it without an account. */}
          <Route path="/privacy" element={<Privacy />} />
          <Route element={<Protected />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/currency" element={<CurrencyCalculator />} />
            <Route element={<RequireAdmin />}>
              {/* Setup screens change the schema, every page layout, or hold
                  integration secrets — admin only. */}
              <Route path="/settings/custom-fields" element={<CustomFieldsPage />} />
              <Route path="/settings/layouts" element={<LayoutBuilderPage />} />
              <Route path="/settings/slack" element={<SlackIntegrationPage />} />
              <Route path="/settings/invoicing" element={<InvoicingSettingsPage />} />
              <Route path="/settings/email" element={<EmailSettingsPage />} />
              <Route path="/settings/maintenance" element={<MaintenancePage />} />
              <Route path="/settings/users" element={<UsersRolesPage />} />
              <Route path="/settings/audit" element={<AuditLogPage />} />
              <Route path="/settings/workspace" element={<WorkspaceSettingsPage />} />
              <Route path="/settings/automations" element={<AutomationsPage />} />
              <Route path="/settings/objects" element={<ObjectsPage />} />
            </Route>
            <Route element={<RequireObject />}>
              <Route path="/financial" element={<FinancialDashboard />} />
              <Route path="/monthly" element={<MonthlyDashboard />} />
              <Route path="/pipeline" element={<PipelinePage />} />
              <Route path="/tasks/board" element={<TaskBoardPage />} />
              <Route path="/time_entries" element={<TimeTrackingPage />} />
              <Route path="/:object" element={<ListPage />} />
              <Route path="/:object/:id" element={<RecordPage />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
    </>,
  ),
);

export default function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  );
}

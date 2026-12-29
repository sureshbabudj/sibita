import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  BookOpenIcon,
  CableIcon,
  ChevronDownIcon,
  CircleDotIcon,
  FolderIcon,
  InboxIcon,
  LayersIcon,
  ListChecksIcon,
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  RefreshCwIcon,
  SearchIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  SunIcon,
  TagIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import {
  BrowserRouter,
  Link,
  MemoryRouter,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { toast } from "sonner";
import { AccessGate } from "@/components/AccessGate";
import { GlobalSearch } from "@/components/GlobalSearch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MAX_SIDEBAR_PROJECTS,
  sortProjectsByRecent,
  useRecentProjects,
} from "@/hooks/useRecentProjects";
import { useTheme } from "@/hooks/useTheme";
import { ApiError, api } from "@/lib/api";
import { openCount } from "@/lib/tickets";
import { cn } from "@/lib/utils";
import { AccountPage } from "@/pages/AccountPage";
import { InvitePage } from "@/pages/InvitePage";
import { ResetPasswordPage } from "@/pages/ResetPasswordPage";
import { IssuesPage } from "@/pages/IssuesPage";
import { KindsPage } from "@/pages/KindsPage";
import { IntegrationsPage } from "@/pages/IntegrationsPage";
import { NewKindPage } from "@/pages/NewKindPage";
import { NewProjectPage } from "@/pages/NewProjectPage";
import { NewTicketPage } from "@/pages/NewTicketPage";
import { ProjectDetailPage } from "@/pages/ProjectDetailPage";
import { ProjectsPage } from "@/pages/ProjectsPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { StatusesPage } from "@/pages/StatusesPage";
import { TeamPage } from "@/pages/TeamPage";
import { TicketDetailPage } from "@/pages/TicketDetailPage";
import { TicketsPage } from "@/pages/TicketsPage";
import type { AuthUser } from "@/types";

const DOCS_URL =
  (import.meta.env.VITE_DOCS_URL as string | undefined)?.trim() || "/docs";

const DocsPage = lazy(() => import("@/pages/DocsPage"));

const Icon = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 32 32"
    className="w-full h-full"
    fill="none"
    aria-hidden
  >
    <path
      d="M8.5 16.5a7.5 7.5 0 0 1 15 0"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
    />
    <circle cx="16" cy="19" r="3" fill="currentColor" />
  </svg>
);

export default function App({ initialEntries }: { initialEntries?: string[] } = {}) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            retry: (failureCount, error) =>
              !(error instanceof ApiError && error.status === 401) && failureCount < 1,
            refetchOnWindowFocus: true,
          },
        },
      }),
  );

  const shell = (
    <QueryClientProvider client={client}>
      <DeskRoutes />
    </QueryClientProvider>
  );

  return initialEntries ? (
    <MemoryRouter initialEntries={initialEntries}>{shell}</MemoryRouter>
  ) : (
    <BrowserRouter>{shell}</BrowserRouter>
  );
}

function pageTitle(pathname: string): string {
  if (pathname.startsWith("/tickets/new")) return "New issue";
  if (pathname.startsWith("/tickets/")) {
    const id = pathname.split("/")[2];
    return id ? `Issue #${id}` : "Issue";
  }
  if (pathname.startsWith("/projects/new")) return "New project";
  if (pathname.startsWith("/projects/")) {
    const id = pathname.split("/")[2];
    return id ? `Project #${id}` : "Project";
  }
  if (pathname.startsWith("/kinds/new")) return "New kind";
  if (pathname.startsWith("/issues")) return "All Issues";
  if (pathname.startsWith("/projects")) return "Projects";
  if (pathname.startsWith("/kinds")) return "Kinds";
  if (pathname.startsWith("/statuses")) return "Statuses";
  if (pathname.startsWith("/integrations")) return "Integrations";
  if (pathname.startsWith("/settings")) return "Settings";
  if (pathname.startsWith("/team")) return "Team & Access";
  if (pathname.startsWith("/account")) return "Account";
  return "Board";
}

function DeskRoutes() {
  const { theme, toggle: toggleTheme } = useTheme();
  const qc = useQueryClient();
  const location = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [projectsExpanded, setProjectsExpanded] = useState(true);

  const isDocsRoute = location.pathname.startsWith("/docs");
  const meQuery = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => api.me(),
    enabled: !isDocsRoute,
    retry: false,
  });

  const user: AuthUser | null = meQuery.data ?? null;
  const isAuthed = user !== null;

  const projectsQuery = useQuery({
    queryKey: ["projects", user?.id],
    queryFn: () => api.listProjects(),
    enabled: isAuthed,
  });

  const globalKindsQuery = useQuery({
    queryKey: ["kinds", "global", user?.id],
    queryFn: () => api.listGlobalKinds(),
    enabled: isAuthed,
  });

  const statusesQuery = useQuery({
    queryKey: ["statuses", user?.id],
    queryFn: () => api.listStatuses(),
    enabled: isAuthed,
  });

  const rosterQuery = useQuery({
    queryKey: ["tickets", null, null, user?.id],
    queryFn: () => api.listTickets({}),
    enabled: isAuthed,
  });

  // Shares cache key with IssuesPage unfiltered counts so sidebar shows real SQL totals.
  const countsQuery = useQuery({
    queryKey: ["tickets", "counts", null, null, null, null],
    queryFn: () => api.getTicketCounts({}),
    enabled: isAuthed,
  });

  const openByProject = useMemo(() => {
    const map = new Map<number, number>();
    for (const row of countsQuery.data?.open_by_project ?? []) {
      map.set(row.project_id, row.open);
    }
    return map;
  }, [countsQuery.data]);

  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);
  const { recentIds, recordProject } = useRecentProjects(user?.id ?? null);
  const sortedProjects = useMemo(
    () => sortProjectsByRecent(projects, recentIds),
    [projects, recentIds],
  );
  const sidebarProjects = useMemo(
    () => sortedProjects.slice(0, MAX_SIDEBAR_PROJECTS),
    [sortedProjects],
  );
  const activeProjectIdParam = useMemo(() => {
    const raw = new URLSearchParams(location.search).get("project_id");
    const parsed = raw ? Number(raw) : NaN;
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }, [location.search]);

  useEffect(() => {
    if (!isAuthed || activeProjectIdParam == null) return;
    if (projects.some((p) => p.id === activeProjectIdParam)) {
      recordProject(activeProjectIdParam);
    }
  }, [isAuthed, activeProjectIdParam, projects, recordProject]);

  const globalKinds = useMemo(
    () => globalKindsQuery.data ?? [],
    [globalKindsQuery.data],
  );
  const globalStatuses = useMemo(
    () => statusesQuery.data ?? [],
    [statusesQuery.data],
  );
  const roster = useMemo(() => rosterQuery.data ?? [], [rosterQuery.data]);

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ["auth", "me"] });
    void qc.invalidateQueries({ queryKey: ["projects"] });
    void qc.invalidateQueries({ queryKey: ["kinds"] });
    void qc.invalidateQueries({ queryKey: ["statuses"] });
    void qc.invalidateQueries({ queryKey: ["tickets"] });
  };

  // Embedded documentation route stays accessible whether signed in or not (lazy chunk).
  if (isDocsRoute) {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
            Loading documentation…
          </div>
        }
      >
        <DocsPage isAuthed={isAuthed} />
      </Suspense>
    );
  }

  // Invitation redemption route stays accessible whether signed in or not.
  if (location.pathname.startsWith("/invite")) {
    return (
      <InvitePage
        currentUser={user}
        onAccepted={() => {
          qc.clear();
          void meQuery.refetch();
        }}
      />
    );
  }

  // Password reset route stays accessible whether signed in or not.
  if (location.pathname.startsWith("/reset-password")) {
    return (
      <ResetPasswordPage
        onReset={() => {
          qc.clear();
          qc.setQueryData(["auth", "me"], null);
        }}
      />
    );
  }

  if (meQuery.isLoading) {
    return (
      <div
        role="status"
        aria-label="Loading workspace"
        className="flex min-h-screen bg-background"
      >
        <aside className="hidden w-60 shrink-0 border-r border-border bg-card p-3 lg:block">
          <div className="mb-6 flex items-center gap-2 px-1 py-1">
            <Skeleton className="size-7 rounded-md" />
            <Skeleton className="h-4 w-20" />
          </div>
          <div className="space-y-5 px-1">
            <div className="space-y-2">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-7 w-full" />
              <Skeleton className="h-7 w-full" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-7 w-full" />
              <Skeleton className="h-7 w-full" />
              <Skeleton className="h-7 w-full" />
              <Skeleton className="h-7 w-full" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-3 w-24" />
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-6 w-full" />
              ))}
            </div>
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 items-center justify-between border-b border-border bg-card px-6">
            <Skeleton className="h-4 w-36" />
            <div className="flex items-center gap-2">
              <Skeleton className="h-8 w-44 rounded-md" />
              <Skeleton className="size-8 rounded-md" />
            </div>
          </header>
          <main className="flex-1 p-6">
            <div className="mb-5 flex items-center justify-between">
              <Skeleton className="h-9 w-64" />
              <Skeleton className="h-9 w-28" />
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="space-y-3 rounded-xl border border-border bg-card p-3"
                >
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-28 w-full rounded-lg" />
                  <Skeleton className="h-24 w-full rounded-lg" />
                </div>
              ))}
            </div>
          </main>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AccessGate
        onAuthenticated={(loggedInUser) => {
          qc.setQueryData(["auth", "me"], loggedInUser);
          refreshAll();
        }}
      />
    );
  }

  const canManageTeam =
    user.is_superadmin || user.memberships.some((m) => m.role === "owner");

  const handleLogout = async (all: boolean) => {
    try {
      if (all) await api.logoutAll();
      else await api.logout();
      qc.clear();
      qc.setQueryData(["auth", "me"], null);
      void meQuery.refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Logout failed.");
    }
  };

  const sidebarContent = sidebarCollapsed ? (
    <div className="flex h-full flex-col items-center bg-ink-900 py-3">
      <Link
        to="/tickets"
        title="Sibita"
        className="mb-4 flex size-8 items-center justify-center rounded-lg bg-signal-500 p-1 text-white"
      >
        <Icon />
      </Link>

      <nav aria-label="Primary" className="flex flex-1 flex-col items-center gap-1.5">
        <RailIconLink to="/tickets" icon={InboxIcon} label="Board" />
        <RailIconLink to="/issues" icon={ListChecksIcon} label="All Issues" />
        <RailIconLink to="/projects" icon={LayersIcon} label="Projects" />
        <RailIconLink to="/kinds" icon={TagIcon} label="Kinds" />
        <RailIconLink to="/statuses" icon={CircleDotIcon} label="Statuses" />
        {user.is_superadmin && (
          <RailIconLink to="/integrations" icon={CableIcon} label="Integrations" />
        )}
        {user.is_superadmin && (
          <RailIconLink to="/settings" icon={SlidersHorizontalIcon} label="Settings" />
        )}
        {canManageTeam && (
          <RailIconLink to="/team" icon={UsersIcon} label="Team & Access" />
        )}
        <a
          href={DOCS_URL}
          target={DOCS_URL.startsWith("http") ? "_blank" : undefined}
          rel={DOCS_URL.startsWith("http") ? "noreferrer" : undefined}
          title="Docs"
          aria-label="Docs"
          className="flex size-9 items-center justify-center rounded-md text-ink-300 transition-colors hover:bg-ink-850 hover:text-ink-100"
        >
          <BookOpenIcon className="size-4" aria-hidden />
        </a>
      </nav>

      <div className="mt-2">
        <AccountPopover user={user} onLogout={handleLogout} compact />
      </div>
    </div>
  ) : (
    <div className="flex h-full flex-col bg-ink-900">
      <div className="flex h-14 items-center justify-between border-b border-ink-800 px-4">
        <Link
          to="/tickets"
          onClick={() => setSidebarOpen(false)}
          className="flex items-center gap-2"
        >
          <span className="flex size-7 items-center justify-center rounded-md bg-signal-500 p-0.5 text-white">
            <Icon />
          </span>
          <span className="text-sm font-bold tracking-tight text-ink-50">Sibita</span>
        </Link>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSidebarCollapsed(true)}
            aria-label="Collapse sidebar"
            className="hidden size-7 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-ink-850 hover:text-ink-100 lg:flex"
          >
            <PanelLeftCloseIcon className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
            className="flex size-7 items-center justify-center rounded-md text-ink-400 hover:bg-ink-850 lg:hidden"
          >
            <XIcon className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      <nav aria-label="Primary" className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
        <div>
          <p className="mb-1.5 px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-400">
            Main menu
          </p>
          <SidebarLink
            to="/tickets"
            icon={InboxIcon}
            label="Board"
            onClick={() => setSidebarOpen(false)}
          />
          <SidebarLink
            to="/issues"
            icon={ListChecksIcon}
            label="All Issues"
            count={countsQuery.data?.all ?? roster.length}
            onClick={() => setSidebarOpen(false)}
          />
        </div>

        <div>
          <p className="mb-1.5 px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-400">
            Workspace
          </p>
          <SidebarLink
            to="/projects"
            icon={LayersIcon}
            label="Projects"
            count={projects.length}
            onClick={() => setSidebarOpen(false)}
          />
          <SidebarLink
            to="/kinds"
            icon={TagIcon}
            label="Kinds"
            count={globalKinds.length}
            onClick={() => setSidebarOpen(false)}
          />
          <SidebarLink
            to="/statuses"
            icon={CircleDotIcon}
            label="Statuses"
            count={globalStatuses.length}
            onClick={() => setSidebarOpen(false)}
          />
          {user.is_superadmin && (
            <SidebarLink
              to="/integrations"
              icon={CableIcon}
              label="Integrations"
              onClick={() => setSidebarOpen(false)}
            />
          )}
          {user.is_superadmin && (
            <SidebarLink
              to="/settings"
              icon={SlidersHorizontalIcon}
              label="Settings"
              onClick={() => setSidebarOpen(false)}
            />
          )}
          {canManageTeam && (
            <SidebarLink
              to="/team"
              icon={UsersIcon}
              label="Team & Access"
              onClick={() => setSidebarOpen(false)}
            />
          )}
          <a
            href={DOCS_URL}
            target={DOCS_URL.startsWith("http") ? "_blank" : undefined}
            rel={DOCS_URL.startsWith("http") ? "noreferrer" : undefined}
            onClick={() => setSidebarOpen(false)}
            className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-ink-300 transition-colors hover:bg-ink-850 hover:text-ink-100"
          >
            <BookOpenIcon className="size-4 shrink-0" aria-hidden />
            <span className="flex-1">Docs</span>
          </a>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2 px-2">
            <button
              type="button"
              onClick={() => setProjectsExpanded((v) => !v)}
              className="flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground hover:text-foreground"
            >
              Your projects
              <ChevronDownIcon
                className={cn(
                  "size-3.5 transition-transform",
                  !projectsExpanded && "-rotate-90",
                )}
                aria-hidden
              />
            </button>
            <Link
              to="/projects"
              onClick={() => setSidebarOpen(false)}
              className="text-[11px] font-medium text-primary hover:underline"
            >
              View all
            </Link>
          </div>
          {projectsExpanded && (
            <div className="space-y-0.5">
              {sidebarProjects.length === 0 ? (
                user.is_superadmin ? (
                  <Link
                    to="/projects/new"
                    onClick={() => setSidebarOpen(false)}
                    className="block rounded-md px-2 py-1.5 text-xs text-primary hover:bg-secondary"
                  >
                    + Create first project
                  </Link>
                ) : (
                  <p className="px-2 py-1.5 text-xs text-muted-foreground">
                    No assigned projects yet.
                  </p>
                )
              ) : (
                sidebarProjects.map((project) => {
                  const open = countsQuery.data
                    ? (openByProject.get(project.id) ?? 0)
                    : openCount(roster, project.id);
                  const isActiveProject = activeProjectIdParam === project.id;
                  return (
                    <Link
                      key={project.id}
                      to={`/tickets?project_id=${project.id}`}
                      onClick={() => {
                        recordProject(project.id);
                        setSidebarOpen(false);
                      }}
                      className={cn(
                        "flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors",
                        isActiveProject
                          ? "bg-primary-soft font-medium text-primary"
                          : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                      )}
                    >
                      <FolderIcon className="size-3.5 shrink-0 opacity-80" aria-hidden />
                      <span className="flex-1 truncate font-medium">{project.name}</span>
                      <span className="font-mono text-[11px] opacity-75">{open}</span>
                    </Link>
                  );
                })
              )}
            </div>
          )}
        </div>
      </nav>

      <div className="border-t border-ink-800 p-3">
        <div className="flex items-center justify-between gap-2">
          <AccountPopover user={user} onLogout={handleLogout} />
          <button
            type="button"
            onClick={refreshAll}
            className="flex size-8 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-ink-850 hover:text-ink-100"
            aria-label="Refresh"
          >
            <RefreshCwIcon
              className={cn(
                "size-4",
                (rosterQuery.isFetching || projectsQuery.isFetching) && "animate-spin",
              )}
              aria-hidden
            />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-ink-950">
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 border-r border-ink-800 transition-[width] duration-200 lg:block",
          sidebarCollapsed ? "w-14" : "w-60",
        )}
      >
        {sidebarContent}
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64 border-r border-ink-800 shadow-xl">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation backdrop"
            className="flex-1 bg-black/40"
            onClick={() => setSidebarOpen(false)}
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-ink-800 bg-ink-900/90 px-4 backdrop-blur lg:px-6">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
            className="flex size-8 items-center justify-center rounded-md text-ink-400 hover:bg-ink-850 lg:hidden"
          >
            <MenuIcon className="size-4" aria-hidden />
          </button>

          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              className="hidden size-8 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-ink-850 hover:text-ink-100 lg:flex"
            >
              <PanelLeftOpenIcon className="size-4" aria-hidden />
            </button>
          )}

          <div className="flex items-center gap-2 text-sm">
            <span className="text-ink-400">Sibita</span>
            <span className="text-ink-500">/</span>
            <h1 className="font-semibold text-ink-50">{pageTitle(location.pathname)}</h1>
          </div>

          <span className="flex-1" />

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex h-8 items-center gap-2 rounded-md border border-border bg-background px-3 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground sm:w-56"
          >
            <SearchIcon className="size-3.5 shrink-0" aria-hidden />
            <span className="hidden flex-1 text-left sm:inline">Command…</span>
            <kbd className="hidden rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            className="flex size-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          >
            {theme === "dark" ? (
              <SunIcon className="size-4" aria-hidden />
            ) : (
              <MoonIcon className="size-4" aria-hidden />
            )}
          </button>
        </header>

        <main className="w-full flex-1 px-4 py-6 lg:px-6">
          <Routes>
            <Route path="/" element={<Navigate to="/tickets" replace />} />
            <Route
              path="/tickets"
              element={<TicketsPage user={user} projects={projects} />}
            />
            <Route
              path="/issues"
              element={
                <IssuesPage
                  user={user}
                  projects={projects}
                  globalKinds={globalKinds}
                  globalStatuses={globalStatuses}
                />
              }
            />
            <Route
              path="/tickets/new"
              element={
                <NewTicketPage user={user} projects={projects} onCreated={refreshAll} />
              }
            />
            <Route
              path="/tickets/:id"
              element={<TicketDetailPage user={user} projects={projects} />}
            />
            <Route
              path="/projects"
              element={
                <ProjectsPage
                  recentIds={recentIds}
                  onSelectProject={recordProject}
                />
              }
            />
            <Route
              path="/projects/new"
              element={
                <NewProjectPage
                  globalKinds={globalKinds}
                  globalStatuses={globalStatuses}
                  onCreated={refreshAll}
                />
              }
            />
            <Route
              path="/projects/:id"
              element={
                <ProjectDetailPage
                  user={user}
                  projects={projects}
                  tickets={roster}
                  globalKinds={globalKinds}
                  globalStatuses={globalStatuses}
                  loading={projectsQuery.isLoading}
                  onSelectProject={recordProject}
                  onChanged={refreshAll}
                />
              }
            />
            <Route
              path="/statuses"
              element={
                <StatusesPage
                  projects={projects}
                  tickets={roster}
                  statuses={globalStatuses}
                  loading={statusesQuery.isLoading}
                  onChanged={refreshAll}
                />
              }
            />
            <Route
              path="/kinds"
              element={
                <KindsPage
                  projects={projects}
                  tickets={roster}
                  globalKinds={globalKinds}
                  loading={globalKindsQuery.isLoading}
                  onChanged={refreshAll}
                />
              }
            />
            <Route
              path="/kinds/new"
              element={<NewKindPage projects={projects} onCreated={refreshAll} />}
            />
            <Route
              path="/integrations"
              element={<IntegrationsPage user={user} />}
            />
            <Route
              path="/settings"
              element={<SettingsPage user={user} />}
            />
            <Route
              path="/team"
              element={<TeamPage user={user} projects={projects} tickets={roster} />}
            />
            <Route
              path="/account"
              element={
                <AccountPage
                  key={`${user.id}-${user.username}-${user.email}`}
                  user={user}
                  onUpdated={(next) => {
                    qc.setQueryData(["auth", "me"], next);
                    void qc.invalidateQueries({ queryKey: ["users"] });
                    void qc.invalidateQueries({ queryKey: ["members"] });
                  }}
                  onSignedOut={() => {
                    qc.clear();
                    qc.setQueryData(["auth", "me"], null);
                    void meQuery.refetch();
                  }}
                />
              }
            />
            <Route path="*" element={<Navigate to="/tickets" replace />} />
          </Routes>
        </main>
      </div>

      <GlobalSearch
        open={searchOpen}
        onOpenChange={setSearchOpen}
        projects={projects}
        globalKinds={globalKinds}
        tickets={roster}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    </div>
  );
}

function SidebarLink({
  to,
  icon: IconComp,
  label,
  count,
  onClick,
}: {
  to: string;
  icon: typeof InboxIcon;
  label: string;
  count?: number;
  onClick: () => void;
}) {
  return (
    <NavLink
      to={to}
      onClick={onClick}
      className={({ isActive }) =>
        cn(
          "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors",
          isActive
            ? "bg-primary-soft text-primary"
            : "text-muted-foreground hover:bg-secondary hover:text-foreground",
        )
      }
    >
      <IconComp className="size-4 shrink-0" aria-hidden />
      <span className="flex-1">{label}</span>
      {count != null && (
        <span className="font-mono text-[11px] opacity-75">{count}</span>
      )}
    </NavLink>
  );
}

function RailIconLink({
  to,
  icon: IconComp,
  label,
}: {
  to: string;
  icon: typeof InboxIcon;
  label: string;
}) {
  return (
    <NavLink
      to={to}
      title={label}
      aria-label={label}
      className={({ isActive }) =>
        cn(
          "flex size-9 items-center justify-center rounded-md transition-colors",
          isActive
            ? "bg-primary-soft text-primary"
            : "text-muted-foreground hover:bg-secondary hover:text-foreground",
        )
      }
    >
      <IconComp className="size-4" aria-hidden />
    </NavLink>
  );
}

function AccountPopover({
  user,
  onLogout,
  compact = false,
}: {
  user: AuthUser;
  onLogout: (all: boolean) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {compact ? (
          <button
            type="button"
            title={user.username}
            aria-label="Account settings"
            className="flex size-9 items-center justify-center rounded-full border border-border bg-secondary text-xs font-semibold text-foreground transition-colors hover:border-primary/40"
          >
            {user.username.slice(0, 2).toUpperCase()}
          </button>
        ) : (
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-ink-300 transition-colors hover:bg-ink-850 hover:text-ink-100"
            aria-label="Account settings"
          >
            <SettingsIcon className="size-4 shrink-0 text-ink-400" aria-hidden />
            <span className="truncate font-medium">{user.username}</span>
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-56 space-y-2 p-2">
        <div className="border-b border-border px-2 pb-2 pt-1">
          <p className="truncate text-sm font-semibold text-foreground">
            {user.username}
          </p>
          <p className="truncate font-mono text-xs text-muted-foreground">
            {user.email}
          </p>
        </div>

        <Link
          to="/account"
          onClick={() => setOpen(false)}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
        >
          <SettingsIcon className="size-3.5 text-muted-foreground" aria-hidden />
          Profile &amp; security
        </Link>

        <div className="flex flex-col gap-1 border-t border-border pt-2">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onLogout(false);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-foreground transition-colors hover:bg-secondary"
          >
            <LogOutIcon className="size-3.5 text-muted-foreground" aria-hidden />
            Sign out
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onLogout(true);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-destructive transition-colors hover:bg-alert-soft"
          >
            Sign out all sessions
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

import { useMemo, useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useTheme } from "@/hooks/useTheme";
import { ApiError, api } from "@/lib/api";
import { openCount } from "@/lib/tickets";
import { cn } from "@/lib/utils";
import { InvitePage } from "@/pages/InvitePage";
import { IssuesPage } from "@/pages/IssuesPage";
import { KindsPage } from "@/pages/KindsPage";
import { NewKindPage } from "@/pages/NewKindPage";
import { NewProjectPage } from "@/pages/NewProjectPage";
import { NewTicketPage } from "@/pages/NewTicketPage";
import { ProjectsPage } from "@/pages/ProjectsPage";
import { StatusesPage } from "@/pages/StatusesPage";
import { TeamPage } from "@/pages/TeamPage";
import { TicketsPage } from "@/pages/TicketsPage";
import type { AuthUser } from "@/types";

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
  if (pathname.startsWith("/projects/new")) return "New project";
  if (pathname.startsWith("/kinds/new")) return "New kind";
  if (pathname.startsWith("/issues")) return "All Issues";
  if (pathname.startsWith("/projects")) return "Projects";
  if (pathname.startsWith("/kinds")) return "Kinds";
  if (pathname.startsWith("/statuses")) return "Statuses";
  if (pathname.startsWith("/team")) return "Team & Access";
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

  const meQuery = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => api.me(),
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

  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);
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

  if (meQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading workspace…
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

  const sidebarContent = (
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
            count={roster.length}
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
          {canManageTeam && (
            <SidebarLink
              to="/team"
              icon={UsersIcon}
              label="Team & Access"
              onClick={() => setSidebarOpen(false)}
            />
          )}
        </div>

        <div>
          <button
            type="button"
            onClick={() => setProjectsExpanded((v) => !v)}
            className="mb-1.5 flex w-full items-center justify-between px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-400 hover:text-ink-200"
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
          {projectsExpanded && (
            <div className="space-y-0.5">
              {projects.length === 0 ? (
                user.is_superadmin ? (
                  <Link
                    to="/projects/new"
                    onClick={() => setSidebarOpen(false)}
                    className="block rounded-md px-2 py-1.5 text-xs text-signal-500 hover:bg-ink-850"
                  >
                    + Create first project
                  </Link>
                ) : (
                  <p className="px-2 py-1.5 text-xs text-muted-foreground">
                    No assigned projects yet.
                  </p>
                )
              ) : (
                projects.map((project) => {
                  const open = openCount(roster, project.id);
                  return (
                    <Link
                      key={project.id}
                      to={`/tickets?project_id=${project.id}`}
                      onClick={() => setSidebarOpen(false)}
                      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-ink-300 transition-colors hover:bg-ink-850 hover:text-ink-100"
                    >
                      <FolderIcon className="size-3.5 shrink-0 text-ink-400" aria-hidden />
                      <span className="flex-1 truncate font-medium">{project.name}</span>
                      <span className="font-mono text-[11px] text-ink-400">{open}</span>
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
          "sticky top-0 hidden h-screen w-60 shrink-0 border-r border-ink-800",
          !sidebarCollapsed && "lg:block",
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
            className="flex h-8 items-center gap-2 rounded-lg border border-ink-700 bg-ink-950/70 px-3 text-xs text-ink-400 transition-colors hover:border-ink-600 hover:text-ink-200 sm:w-56"
          >
            <SearchIcon className="size-3.5 shrink-0" aria-hidden />
            <span className="hidden flex-1 text-left sm:inline">Search…</span>
            <kbd className="hidden rounded border border-ink-800 bg-ink-900 px-1.5 py-0.5 font-mono text-[10px] text-ink-400 sm:inline">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            className="flex size-8 items-center justify-center rounded-lg border border-ink-700 bg-ink-950/70 text-ink-400 transition-colors hover:border-ink-600 hover:text-ink-100"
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
            <Route path="/tickets" element={<TicketsPage projects={projects} />} />
            <Route
              path="/issues"
              element={
                <IssuesPage
                  projects={projects}
                  globalKinds={globalKinds}
                  globalStatuses={globalStatuses}
                />
              }
            />
            <Route
              path="/tickets/new"
              element={<NewTicketPage projects={projects} onCreated={refreshAll} />}
            />
            <Route
              path="/projects"
              element={
                <ProjectsPage
                  projects={projects}
                  globalKinds={globalKinds}
                  globalStatuses={globalStatuses}
                  loading={projectsQuery.isLoading}
                  onChanged={refreshAll}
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
              path="/statuses"
              element={
                <StatusesPage
                  projects={projects}
                  statuses={globalStatuses}
                  onChanged={refreshAll}
                />
              }
            />
            <Route
              path="/kinds"
              element={
                <KindsPage
                  projects={projects}
                  globalKinds={globalKinds}
                  onChanged={refreshAll}
                />
              }
            />
            <Route
              path="/kinds/new"
              element={<NewKindPage projects={projects} onCreated={refreshAll} />}
            />
            <Route
              path="/team"
              element={<TeamPage user={user} projects={projects} />}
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
          "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors",
          isActive
            ? "bg-signal-500/12 text-signal-300"
            : "text-ink-300 hover:bg-ink-850 hover:text-ink-100",
        )
      }
    >
      <IconComp className="size-4 shrink-0" aria-hidden />
      <span className="flex-1">{label}</span>
      {count != null && (
        <span className="font-mono text-[11px] text-ink-400">{count}</span>
      )}
    </NavLink>
  );
}

function AccountPopover({
  user,
  onLogout,
}: {
  user: AuthUser;
  onLogout: (all: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [ingestKey, setIngestKey] = useState(
    () => localStorage.getItem("app_ingest_key") ?? "",
  );
  const [curPassword, setCurPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const changePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.changePassword(curPassword, newPassword);
      setCurPassword("");
      setNewPassword("");
      setOpen(false);
      toast.success("Password updated. Please sign in again.");
      onLogout(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Password change failed.");
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-ink-300 transition-colors hover:bg-ink-850 hover:text-ink-100"
          aria-label="Account settings"
        >
          <SettingsIcon className="size-4 shrink-0 text-ink-400" aria-hidden />
          <span className="truncate font-medium">{user.username}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="space-y-4">
        <div className="border-b border-border pb-2">
          <p className="text-sm font-semibold text-foreground">{user.username}</p>
          <p className="font-mono text-xs text-muted-foreground">{user.email}</p>
        </div>

        <form onSubmit={changePwd} className="space-y-2">
          <Label htmlFor="acct-cur-pw">Change password</Label>
          <Input
            id="acct-cur-pw"
            type="password"
            placeholder="Current password"
            value={curPassword}
            onChange={(e) => setCurPassword(e.target.value)}
          />
          <Input
            id="acct-new-pw"
            type="password"
            placeholder="New password (8+ chars)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            className="w-full"
            disabled={!curPassword || newPassword.length < 8}
          >
            Update password
          </Button>
        </form>

        <div className="space-y-1.5 border-t border-border pt-3">
          <Label htmlFor="acct-ingest">Ingest key (for /tickets/new test)</Label>
          <Input
            id="acct-ingest"
            type="password"
            value={ingestKey}
            onChange={(e) => {
              setIngestKey(e.target.value);
              localStorage.setItem("app_ingest_key", e.target.value);
            }}
            className="font-mono"
          />
        </div>

        <div className="flex gap-2 border-t border-border pt-3">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 gap-1"
            onClick={() => {
              setOpen(false);
              onLogout(false);
            }}
          >
            <LogOutIcon className="size-3.5" aria-hidden />
            Sign out
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="flex-1 text-destructive hover:bg-alert-soft"
            onClick={() => {
              setOpen(false);
              onLogout(true);
            }}
          >
            Sign out all
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

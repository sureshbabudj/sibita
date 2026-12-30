import { useEffect, useMemo, useState } from "react";
import {
  FolderIcon,
  LayersIcon,
  MoonIcon,
  PlusIcon,
  SearchIcon,
  SunIcon,
  TagIcon,
  TicketIcon,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useDebounced } from "@/hooks/useDebounced";
import type { Theme } from "@/hooks/useTheme";
import { api } from "@/lib/api";
import type { KindRecord, ProjectRecord, Ticket } from "@/types";

export function GlobalSearch({
  open,
  onOpenChange,
  projects,
  globalKinds,
  tickets,
  theme,
  onToggleTheme,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ProjectRecord[];
  globalKinds: KindRecord[];
  tickets: Ticket[];
  theme: Theme;
  onToggleTheme: () => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const handleOpenChange = (next: boolean) => {
    if (!next) setQuery("");
    onOpenChange(next);
  };

  const q = query.trim().toLowerCase();

  // Searched on the server so issues beyond the loaded roster are found too.
  const search = useDebounced(q);
  const searchQuery = useQuery({
    queryKey: ["tickets", "search", search],
    queryFn: () => api.listTickets({ q: search, limit: 6 }),
    enabled: open && search !== "",
  });
  const matchedTickets = q ? (searchQuery.data ?? []) : tickets.slice(0, 5);
  const searching = q !== "" && (search !== q || searchQuery.isFetching);

  const matchedProjects = useMemo(
    () =>
      !q
        ? projects.slice(0, 4)
        : projects.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 5),
    [projects, q],
  );

  const matchedKinds = useMemo(() => {
    const all: {
      id: number;
      name: string;
      key: string;
      scopeLabel: string;
      projectId: number | null;
    }[] = globalKinds.map((k) => ({
      id: k.id,
      name: k.name,
      key: k.key,
      scopeLabel: "global",
      projectId: null,
    }));
    for (const project of projects) {
      for (const k of project.kinds) {
        if (k.scope === "project") {
          all.push({
            id: k.id,
            name: k.name,
            key: k.key,
            scopeLabel: project.name,
            projectId: project.id,
          });
        }
      }
    }
    return !q
      ? all.slice(0, 4)
      : all
          .filter(
            (k) =>
              k.name.toLowerCase().includes(q) ||
              k.key.toLowerCase().includes(q) ||
              k.scopeLabel.toLowerCase().includes(q),
          )
          .slice(0, 5);
  }, [projects, globalKinds, q]);

  const go = (to: string) => {
    handleOpenChange(false);
    navigate(to);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className="max-w-xl gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Global search</DialogTitle>
        <div className="flex items-center gap-2.5 border-b border-ink-800 px-4 py-3">
          <SearchIcon className="size-4 shrink-0 text-ink-400" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tickets, projects, kinds…"
            aria-label="Global search"
            autoFocus
            className="w-full bg-transparent text-sm text-ink-50 placeholder:text-ink-400 focus:outline-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
          />
          <button
            type="button"
            onClick={() => handleOpenChange(false)}
            aria-label="Close search"
            className="rounded border border-ink-800 bg-ink-850 px-1.5 py-0.5 font-mono text-[10px] text-ink-400 transition-colors hover:text-ink-100"
          >
            ESC
          </button>
        </div>

        <div className="max-h-[26rem] space-y-4 overflow-y-auto p-3">
          <Section title="Issues">
            {matchedTickets.length === 0 ? (
              <p className="px-2 py-2 text-xs text-ink-400">
                {searching ? "Searching…" : "No matches"}
              </p>
            ) : (
              matchedTickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() =>
                    go(`/issues?q=${encodeURIComponent(`#${t.id}`)}`)
                  }
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-ink-850"
                >
                  <TicketIcon className="size-4 shrink-0 text-ink-400" aria-hidden />
                  <span className="font-mono text-xs text-ink-400">
                    #{String(t.id).padStart(4, "0")}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-ink-100">
                    {t.title || t.description || t.name || "Untitled issue"}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {t.project_name}
                  </Badge>
                </button>
              ))
            )}
          </Section>

          <Section title="Projects">
            {matchedProjects.length === 0 ? (
              <p className="px-2 py-2 text-xs text-ink-400">No matches</p>
            ) : (
              matchedProjects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => go(`/tickets?project_id=${project.id}`)}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-ink-850"
                >
                  <FolderIcon className="size-4 shrink-0 text-ink-400" aria-hidden />
                  <span className="flex-1 text-ink-100">{project.name}</span>
                  <span className="font-mono text-[11px] text-ink-400">
                    {project.kinds.length} kinds
                  </span>
                </button>
              ))
            )}
          </Section>

          <Section title="Kinds">
            {matchedKinds.length === 0 ? (
              <p className="px-2 py-2 text-xs text-ink-400">No matches</p>
            ) : (
              matchedKinds.map((k) => (
                <button
                  key={`${k.projectId ?? "g"}-${k.id}`}
                  type="button"
                  onClick={() =>
                    go(k.projectId ? `/kinds?project_id=${k.projectId}` : "/kinds")
                  }
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-ink-850"
                >
                  <TagIcon className="size-4 shrink-0 text-ink-400" aria-hidden />
                  <span className="flex-1 text-ink-100">{k.name}</span>
                  <Badge variant={k.projectId ? "default" : "outline"} className="text-[10px]">
                    {k.scopeLabel}
                  </Badge>
                </button>
              ))
            )}
          </Section>

          <Section title="Quick actions">
            <button
              type="button"
              onClick={() => go("/tickets/new")}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-ink-100 transition-colors hover:bg-ink-850"
            >
              <PlusIcon className="size-4 text-signal-500" aria-hidden />
              New ticket
            </button>
            <button
              type="button"
              onClick={() => go("/projects/new")}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-ink-100 transition-colors hover:bg-ink-850"
            >
              <LayersIcon className="size-4 text-signal-500" aria-hidden />
              New project
            </button>
            <button
              type="button"
              onClick={() => go("/kinds/new")}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-ink-100 transition-colors hover:bg-ink-850"
            >
              <TagIcon className="size-4 text-signal-500" aria-hidden />
              New kind
            </button>
            <button
              type="button"
              onClick={() => {
                onToggleTheme();
                handleOpenChange(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-ink-100 transition-colors hover:bg-ink-850"
            >
              {theme === "dark" ? (
                <SunIcon className="size-4 text-ink-400" aria-hidden />
              ) : (
                <MoonIcon className="size-4 text-ink-400" aria-hidden />
              )}
              Switch to {theme === "dark" ? "light" : "dark"} theme
            </button>
          </Section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-400">
        {title}
      </p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

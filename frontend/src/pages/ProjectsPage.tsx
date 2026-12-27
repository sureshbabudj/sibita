import { useMemo, useState } from "react";
import {
  ArrowRightIcon,
  FolderIcon,
  LayersIcon,
  PlusIcon,
  SearchIcon,
  Settings2Icon,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ProjectRecord, Ticket } from "@/types";

interface ProjectHealthStats {
  total: number;
  done: number;
  active: number;
  newly: number;
  open: number;
  highOpen: number;
  resolvedPct: number;
  health: "on_track" | "triage" | "high";
}

function computeProjectStats(tickets: Ticket[]): ProjectHealthStats {
  let done = 0;
  let active = 0;
  let newly = 0;
  let open = 0;
  let highOpen = 0;
  for (const t of tickets) {
    const k = t.status_key.toLowerCase();
    const isDone = k === "done" || k === "resolved";
    const isClosed = isDone || k === "rejected" || k === "canceled" || k === "cancelled";
    const isNew = k === "new" || k === "backlog" || k === "waitlist";
    if (isDone) done++;
    if (!isClosed) {
      open++;
      if (t.priority === "high") highOpen++;
      if (isNew) newly++;
      else active++;
    }
  }
  const total = tickets.length;
  const resolvedPct = total === 0 ? 0 : Math.round((done / total) * 100);
  const health = highOpen > 0 ? "high" : newly > 0 ? "triage" : "on_track";
  return { total, done, active, newly, open, highOpen, resolvedPct, health };
}

const FOLDER_COLORS = [
  "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
  "bg-sky-500/12 text-sky-600 dark:text-sky-400",
  "bg-violet-500/12 text-violet-600 dark:text-violet-400",
  "bg-amber-500/12 text-amber-600 dark:text-amber-400",
  "bg-rose-500/12 text-rose-600 dark:text-rose-400",
  "bg-indigo-500/12 text-indigo-600 dark:text-indigo-400",
  "bg-teal-500/12 text-teal-600 dark:text-teal-400",
];

function folderTone(projectId: number) {
  return FOLDER_COLORS[Math.abs(projectId) % FOLDER_COLORS.length];
}

export function ProjectsPage({
  projects,
  tickets = [],
  loading,
  onSelectProject,
}: {
  projects: ProjectRecord[];
  tickets?: Ticket[];
  loading: boolean;
  onSelectProject?: (projectId: number) => void;
}) {
  const [query, setQuery] = useState("");

  const statsByProject = useMemo(() => {
    const grouped = new Map<number, Ticket[]>();
    for (const t of tickets) {
      const list = grouped.get(t.project_id);
      if (list) list.push(t);
      else grouped.set(t.project_id, [t]);
    }
    const out = new Map<number, ProjectHealthStats>();
    for (const p of projects) {
      out.set(p.id, computeProjectStats(grouped.get(p.id) ?? []));
    }
    return out;
  }, [projects, tickets]);

  const portfolio = useMemo(() => {
    let onTrack = 0;
    let triage = 0;
    let high = 0;
    for (const p of projects) {
      const st = statsByProject.get(p.id);
      if (!st || st.health === "on_track") onTrack++;
      else if (st.health === "triage") triage++;
      else high++;
    }
    return { onTrack, triage, high };
  }, [projects, statsByProject]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        String(p.id).includes(q) ||
        p.kinds.some((k) => k.name.toLowerCase().includes(q)),
    );
  }, [projects, query]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary shadow-2xs">
            <LayersIcon className="size-5" aria-hidden />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold tracking-tight text-foreground">
                Projects
              </h2>
              <Badge variant="outline" className="font-mono text-[11px]">
                {projects.length} active
              </Badge>
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Ordered from most recently used. Configure kinds, weighted swimlanes, and
              access for each project.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {projects.length > 1 && (
            <div className="relative w-52">
              <SearchIcon
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter projects…"
                aria-label="Filter projects"
                className="h-9 bg-card pl-8 text-xs"
              />
            </div>
          )}
          <Button asChild className="gap-1.5">
            <Link to="/projects/new">
              <PlusIcon className="size-4" aria-hidden />
              New project
            </Link>
          </Button>
        </div>
      </div>

      {/* Portfolio Health Strip */}
      {!loading && projects.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-3">
          <HealthKpiCard
            label="On Track"
            value={portfolio.onTrack}
            hint="No high-priority or untriaged items"
            dotClass="bg-done-500"
          />
          <HealthKpiCard
            label="Needs Triage"
            value={portfolio.triage}
            hint="Projects with open new/backlog issues"
            dotClass="bg-amber-500"
          />
          <HealthKpiCard
            label="High Priority Open"
            value={portfolio.high}
            hint="Projects with open high-priority issues"
            dotClass="bg-danger-fg"
          />
        </div>
      )}

      {/* Content */}
      {loading ? (
        <div role="status" aria-label="Loading projects" className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="flex items-start justify-between rounded-lg border border-border bg-card px-4 py-3.5 shadow-2xs"
              >
                <div className="space-y-2">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-7 w-12" />
                  <Skeleton className="h-3 w-36" />
                </div>
                <Skeleton className="mt-1 size-2.5 rounded-full" />
              </div>
            ))}
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="overflow-hidden rounded-lg border border-border bg-card shadow-2xs"
              >
                <div className="flex items-start justify-between p-4 pb-3">
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-9 rounded-md" />
                    <div className="space-y-1.5">
                      <Skeleton className="h-4 w-28" />
                      <Skeleton className="h-3 w-32" />
                    </div>
                  </div>
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
                <div className="space-y-2 px-4 pb-3">
                  <Skeleton className="h-2 w-full rounded-full" />
                  <div className="flex gap-3">
                    <Skeleton className="h-3 w-12" />
                    <Skeleton className="h-3 w-14" />
                    <Skeleton className="h-3 w-10" />
                  </div>
                </div>
                <div className="flex gap-1.5 px-4 pb-4">
                  <Skeleton className="h-5 w-14 rounded-full" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                  <Skeleton className="h-5 w-12 rounded-full" />
                </div>
                <div className="flex items-center justify-between border-t border-border bg-secondary/35 px-3 py-2">
                  <Skeleton className="h-6 w-28" />
                  <Skeleton className="h-7 w-20" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/70 px-6 py-16 text-center">
          <span className="mb-3 flex size-10 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
            <LayersIcon className="size-5" aria-hidden />
          </span>
          <p className="text-sm font-semibold text-foreground">
            No projects registered yet
          </p>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Create a project to configure its kinds, weighted swimlane statuses, and
            start triaging tickets.
          </p>
          <Button asChild size="sm" className="mt-4 gap-1.5">
            <Link to="/projects/new">
              <PlusIcon className="size-4" aria-hidden />
              Create your first project
            </Link>
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-border bg-card px-6 py-12 text-center text-xs text-muted-foreground">
          No projects match "{query}".
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              stats={
                statsByProject.get(project.id) ?? computeProjectStats([])
              }
              onSelect={() => onSelectProject?.(project.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function HealthKpiCard({
  label,
  value,
  hint,
  dotClass,
}: {
  label: string;
  value: number;
  hint: string;
  dotClass: string;
}) {
  return (
    <div className="flex items-start justify-between rounded-lg border border-border bg-card px-4 py-3.5 shadow-2xs">
      <div>
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-foreground">
          {value}
        </p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>
      </div>
      <span className={cn("mt-1 size-2.5 shrink-0 rounded-full", dotClass)} aria-hidden />
    </div>
  );
}

function ProjectCard({
  project,
  stats,
  onSelect,
}: {
  project: ProjectRecord;
  stats: ProjectHealthStats;
  onSelect: () => void;
}) {
  const shownKinds = project.kinds.slice(0, 4);
  const extraKinds = Math.max(0, project.kinds.length - shownKinds.length);
  const barTotal = stats.done + stats.active + stats.newly;
  const doneW = barTotal ? (stats.done / barTotal) * 100 : 0;
  const activeW = barTotal ? (stats.active / barTotal) * 100 : 0;
  const newW = barTotal ? (stats.newly / barTotal) * 100 : 0;
  const healthBadge =
    stats.health === "high"
      ? { label: "High Priority", cls: "bg-danger-soft text-danger-fg" }
      : stats.health === "triage"
        ? { label: "Needs Triage", cls: "bg-warn-soft text-warn-fg" }
        : { label: "On Track", cls: "bg-done-soft text-done-400" };

  return (
    <article className="flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-2xs transition-shadow hover:shadow-sm">
      <div className="flex items-start justify-between gap-2 p-4 pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-md",
              folderTone(project.id),
            )}
            aria-hidden
          >
            <FolderIcon className="size-4" />
          </span>
          <div className="min-w-0">
            <Link
              to={`/projects/${project.id}`}
              onClick={onSelect}
              className="block truncate text-sm font-semibold text-foreground hover:text-primary hover:underline"
            >
              {project.name}
            </Link>
            <p className="font-mono text-[11px] text-muted-foreground">
              #{project.id} · {stats.open} open · {stats.resolvedPct}% resolved
            </p>
          </div>
        </div>

        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
            healthBadge.cls,
          )}
        >
          {healthBadge.label}
        </span>
      </div>

      {/* Segmented progress bar */}
      <div className="space-y-1.5 px-4 pb-3">
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary">
          {doneW > 0 && (
            <div
              className="h-full bg-done-500 transition-[width]"
              style={{ width: `${doneW}%` }}
            />
          )}
          {activeW > 0 && (
            <div
              className="h-full bg-amber-500 transition-[width]"
              style={{ width: `${activeW}%` }}
            />
          )}
          {newW > 0 && (
            <div
              className="h-full bg-primary transition-[width]"
              style={{ width: `${newW}%` }}
            />
          )}
        </div>
        <div className="flex items-center gap-3 font-mono text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-done-500" aria-hidden />
            {stats.done} Done
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
            {stats.active} Active
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-primary" aria-hidden />
            {stats.newly} New
          </span>
        </div>
      </div>

      {/* Compact workflow preview */}
      <div className="space-y-1 px-4 pb-3">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Workflow
        </p>
        <div className="flex flex-wrap items-center gap-1 text-xs">
          {project.statuses.length === 0 ? (
            <span className="text-muted-foreground">No statuses</span>
          ) : (
            project.statuses.map((s, idx) => (
              <span key={s.id} className="inline-flex items-center gap-1">
                <span className="rounded-sm border border-border bg-secondary/50 px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                  {s.name}
                </span>
                {idx < project.statuses.length - 1 && (
                  <ArrowRightIcon
                    className="size-3 text-muted-foreground/60"
                    aria-hidden
                  />
                )}
              </span>
            ))
          )}
        </div>
      </div>

      {/* Kinds preview */}
      <div className="flex-1 space-y-1 px-4 pb-4">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Kinds
        </p>
        <div className="flex flex-wrap gap-1.5">
          {shownKinds.map((k) => (
            <Badge
              key={k.id}
              variant={k.scope === "project" ? "default" : "outline"}
              className="text-[11px]"
            >
              {k.name}
            </Badge>
          ))}
          {extraKinds > 0 && (
            <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
              +{extraKinds} more
            </Badge>
          )}
        </div>
      </div>

      {/* Footer quick links */}
      <div className="flex items-center gap-1 border-t border-border bg-secondary/35 px-2.5 py-2">
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="h-7 gap-1 px-2 text-xs font-medium text-primary hover:bg-primary-soft hover:text-primary"
        >
          <Link to={`/tickets?project_id=${project.id}`} onClick={onSelect}>
            Board
            <ArrowRightIcon className="size-3" aria-hidden />
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
          <Link to={`/kinds?project_id=${project.id}`} onClick={onSelect}>
            Kinds
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
          <Link to={`/statuses?project_id=${project.id}`} onClick={onSelect}>
            Statuses
          </Link>
        </Button>
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
        >
          <Link to="/team" onClick={onSelect}>
            Members
          </Link>
        </Button>
        <span className="flex-1" />
        <Button
          asChild
          variant="outline"
          size="sm"
          className="h-7 shrink-0 gap-1 px-2 text-xs"
        >
          <Link
            to={`/projects/${project.id}`}
            onClick={onSelect}
            aria-label={`Manage ${project.name}`}
          >
            <Settings2Icon className="size-3" aria-hidden />
            Manage
          </Link>
        </Button>
      </div>
    </article>
  );
}

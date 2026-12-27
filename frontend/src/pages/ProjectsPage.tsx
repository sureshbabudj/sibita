import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  ArrowRightIcon,
  GitBranchIcon,
  LayersIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  TagIcon,
  UsersIcon,
} from "lucide-react";
import { Link } from "react-router-dom";
import { ProjectFolderIcon } from "@/components/ProjectFolderIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { ProjectCardRecord } from "@/types";

const PAGE_SIZE = 10;

function initials(username: string): string {
  const clean = username.trim();
  if (!clean) return "?";
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function ProjectsPage({
  recentIds = [],
  onSelectProject,
}: {
  recentIds?: number[];
  onSelectProject?: (projectId: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  const recentKey = recentIds.slice(0, 100).join(",");

  const cardsQuery = useInfiniteQuery({
    queryKey: ["project-cards", debouncedQuery, recentKey],
    queryFn: ({ pageParam }) =>
      api.listProjectCards({
        limit: PAGE_SIZE,
        offset: pageParam,
        q: debouncedQuery || undefined,
        recentIds,
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.has_more
        ? allPages.reduce((sum, page) => sum + page.items.length, 0)
        : undefined,
  });

  const { fetchNextPage, hasNextPage, isFetchingNextPage } = cardsQuery;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void fetchNextPage();
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  const pages = cardsQuery.data?.pages ?? [];
  const items = pages.flatMap((page) => page?.items ?? []);
  const firstPage = pages[0];
  const portfolio = firstPage?.portfolio;
  const totalMatching = firstPage?.total ?? 0;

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
              {portfolio && (
                <Badge variant="outline" className="font-mono text-[11px]">
                  {portfolio.total_projects} active
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Ordered from most recently used. Loads 10 at a time as you scroll.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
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
          <Button asChild className="gap-1.5">
            <Link to="/projects/new">
              <PlusIcon className="size-4" aria-hidden />
              New project
            </Link>
          </Button>
        </div>
      </div>

      {/* Portfolio Health Strip */}
      {cardsQuery.isLoading ? (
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
          <ProjectCardSkeletonGrid count={6} />
        </div>
      ) : cardsQuery.isError ? (
        <div className="rounded-lg border border-alert-500/30 bg-alert-soft px-6 py-10 text-center">
          <p className="text-sm font-medium text-alert-400">
            Could not load projects.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void cardsQuery.refetch()}
            className="mt-4"
          >
            Retry
          </Button>
        </div>
      ) : (
        <>
          {portfolio && portfolio.total_projects > 0 && (
            <div className="grid gap-3 sm:grid-cols-3">
              <HealthKpiCard
                label="On Track"
                value={portfolio.on_track}
                hint="No high-priority or untriaged items"
                dotClass="bg-done-500"
              />
              <HealthKpiCard
                label="Needs Triage"
                value={portfolio.needs_triage}
                hint="Projects with open new/backlog issues"
                dotClass="bg-amber-500"
              />
              <HealthKpiCard
                label="High Priority Open"
                value={portfolio.high_priority}
                hint="Projects with open high-priority issues"
                dotClass="bg-danger-fg"
              />
            </div>
          )}

          {portfolio && portfolio.total_projects === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/70 px-6 py-16 text-center">
              <span className="mb-3 flex size-10 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
                <LayersIcon className="size-5" aria-hidden />
              </span>
              <p className="text-sm font-semibold text-foreground">
                No projects registered yet
              </p>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                Create a project to configure its kinds, weighted swimlane statuses,
                and start triaging tickets.
              </p>
              <Button asChild size="sm" className="mt-4 gap-1.5">
                <Link to="/projects/new">
                  <PlusIcon className="size-4" aria-hidden />
                  Create your first project
                </Link>
              </Button>
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-lg border border-border bg-card px-6 py-12 text-center text-xs text-muted-foreground">
              No projects match &ldquo;{debouncedQuery}&rdquo;.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {items.map((project) => (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    onSelect={() => onSelectProject?.(project.id)}
                  />
                ))}
              </div>

              {isFetchingNextPage && <ProjectCardSkeletonGrid count={3} />}

              <div
                ref={sentinelRef}
                className="flex flex-col items-center gap-2 py-2 text-xs text-muted-foreground"
              >
                <span className="font-mono text-[11px]">
                  Showing {items.length} of {totalMatching} projects
                </span>
                {hasNextPage && !isFetchingNextPage && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void fetchNextPage()}
                    className="h-7 text-xs"
                  >
                    Load more
                  </Button>
                )}
              </div>
            </div>
          )}
        </>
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
      <span
        className={cn("mt-1 size-2.5 shrink-0 rounded-full", dotClass)}
        aria-hidden
      />
    </div>
  );
}

function ProjectCard({
  project,
  onSelect,
}: {
  project: ProjectCardRecord;
  onSelect: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  const barTotal = project.done_count + project.active_count + project.new_count;
  const donePct = barTotal ? (project.done_count / barTotal) * 100 : 0;
  const activePct = barTotal ? (project.active_count / barTotal) * 100 : 0;
  const newPct = barTotal ? (project.new_count / barTotal) * 100 : 0;

  const healthMeta =
    project.health === "high"
      ? { label: "High Priority", dot: "bg-danger-fg" }
      : project.health === "triage"
        ? { label: "Needs Triage", dot: "bg-amber-500" }
        : { label: "On Track", dot: "bg-done-500" };

  const visibleMembers = project.member_samples.slice(0, 2);
  const extraMembers = Math.max(0, project.member_count - visibleMembers.length);

  return (
    <article className="flex flex-col gap-3 rounded-md border border-border bg-card p-4 shadow-2xs transition-colors hover:border-primary/50">
      {/* Row 1: Identity + Health Pill + Overflow Menu */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <ProjectFolderIcon
            name={project.name}
            projectId={project.id}
            className="h-9 w-10"
          />
          <div className="flex min-w-0 flex-col">
            <div className="flex items-center gap-1.5">
              <Link
                to={`/projects/${project.id}`}
                onClick={onSelect}
                className="truncate text-sm font-semibold text-foreground hover:text-primary hover:underline"
              >
                {project.name}
              </Link>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                #{project.id}
              </span>
            </div>
            <span className="text-xs font-medium tabular-nums text-muted-foreground">
              {project.open_count} open · {project.resolved_pct}% resolved
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
            <span
              className={cn("size-1.5 rounded-full", healthMeta.dot)}
              aria-hidden
            />
            {healthMeta.label}
          </span>

          <Popover open={menuOpen} onOpenChange={setMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={`Project settings and configuration for ${project.name}`}
                className="inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <MoreHorizontalIcon className="size-4" aria-hidden />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-48 p-1">
              <Link
                to={`/statuses?project_id=${project.id}`}
                onClick={() => {
                  onSelect();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
              >
                <GitBranchIcon className="size-3.5 text-muted-foreground" aria-hidden />
                Workflow ({project.status_count})
              </Link>
              <Link
                to={`/kinds?project_id=${project.id}`}
                onClick={() => {
                  onSelect();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
              >
                <TagIcon className="size-3.5 text-muted-foreground" aria-hidden />
                Kinds ({project.kind_count})
              </Link>
              <Link
                to="/team"
                onClick={() => {
                  onSelect();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
              >
                <UsersIcon className="size-3.5 text-muted-foreground" aria-hidden />
                Members ({project.member_count})
              </Link>
              <div className="my-1 border-t border-border" role="separator" />
              <Link
                to={`/projects/${project.id}`}
                onClick={() => {
                  onSelect();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
              >
                <SlidersHorizontalIcon
                  className="size-3.5 text-muted-foreground"
                  aria-hidden
                />
                Project settings
              </Link>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* Row 2: Visual Status Progress Signal */}
      <div className="flex flex-col gap-1.5">
        <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-secondary">
          {donePct > 0 && (
            <div
              className="h-full bg-done-500 transition-[width]"
              style={{ width: `${donePct}%` }}
            />
          )}
          {activePct > 0 && (
            <div
              className="h-full bg-amber-500 transition-[width]"
              style={{ width: `${activePct}%` }}
            />
          )}
          {newPct > 0 && (
            <div
              className="h-full bg-primary transition-[width]"
              style={{ width: `${newPct}%` }}
            />
          )}
        </div>
        <div className="flex items-center justify-between text-xs font-medium tabular-nums text-muted-foreground">
          <span>{project.done_count} Done</span>
          <span>{project.active_count} Active</span>
          <span>{project.new_count} New</span>
        </div>
      </div>

      {/* Row 3: Primary Action + Compact Team Stack */}
      <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
        <Link
          to={`/tickets?project_id=${project.id}`}
          onClick={onSelect}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          Open Board
          <ArrowRightIcon className="size-3.5" aria-hidden />
        </Link>

        <div
          className="flex items-center -space-x-1.5"
          title={`${project.member_count} active project member${project.member_count === 1 ? "" : "s"}`}
        >
          {visibleMembers.map((username, idx) => (
            <span
              key={username}
              title={username}
              className={cn(
                "inline-flex size-6 items-center justify-center rounded-full border border-card text-[10px] font-semibold",
                idx === 0
                  ? "bg-primary-soft text-primary"
                  : "bg-secondary text-foreground",
              )}
            >
              {initials(username)}
            </span>
          ))}
          {extraMembers > 0 && (
            <span className="inline-flex size-6 items-center justify-center rounded-full border border-card bg-secondary text-[10px] font-semibold text-muted-foreground">
              +{extraMembers}
            </span>
          )}
          {project.member_count === 0 && (
            <span className="font-mono text-[10px] text-muted-foreground">
              No members
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

function ProjectCardSkeletonGrid({ count }: { count: number }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="flex flex-col gap-3 rounded-md border border-border bg-card p-4 shadow-2xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-3">
              <Skeleton className="size-8 rounded-sm" />
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-32" />
              </div>
            </div>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-1.5 w-full rounded-full" />
            <div className="flex justify-between">
              <Skeleton className="h-3 w-12" />
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-3 w-10" />
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-border pt-2.5">
            <Skeleton className="h-4 w-20" />
            <div className="flex -space-x-1.5">
              <Skeleton className="size-6 rounded-full" />
              <Skeleton className="size-6 rounded-full" />
              <Skeleton className="size-6 rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

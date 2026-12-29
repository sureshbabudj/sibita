import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpDownIcon,
  Columns3Icon,
  ExternalLinkIcon,
  FilterIcon,
  ListIcon,
  PanelLeftIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  SendIcon,
  Trash2Icon,
  UserPlusIcon,
  XIcon,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { RichTextEditor, RichTextViewer } from "@/components/RichTextEditor";
import { TicketSheet } from "@/components/TicketSheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api } from "@/lib/api";
import { priorityLabel } from "@/lib/constants";
import { formatTimestamp } from "@/lib/tickets";
import { cn } from "@/lib/utils";
import type {
  AuthUser,
  KindRecord,
  ProjectRecord,
  StatusRecord,
  Ticket,
  TicketPatch,
  TicketPriority,
} from "@/types";

type SortKey = "priority" | "newest" | "oldest" | "project";
type SmartView = "all" | "triage" | "mine";
type IssueLayout = "table" | "triage";

function isTriageTicket(t: Ticket): boolean {
  const k = t.status_key.toLowerCase();
  return k === "new" || k === "backlog" || k === "waitlist";
}

function priorityDotClass(p: string): string {
  if (p === "high") return "bg-danger-fg";
  if (p === "normal") return "bg-amber-500";
  return "bg-done-500";
}

function priorityPillClass(p: string): string {
  if (p === "high") return "bg-danger-soft text-danger-fg";
  if (p === "normal") return "bg-warn-soft text-warn-fg";
  return "bg-done-soft text-done-400";
}

function relativeShort(raw: string): string {
  const normalized = raw.includes("T") ? raw : raw.replace(" ", "T") + "Z";
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) return raw;
  const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (sec < 60) return "now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const days = Math.floor(hr / 24);
  if (days < 30) return `${days}d`;
  return formatTimestamp(raw);
}

export function IssuesPage({
  user,
  projects,
  globalKinds,
  globalStatuses,
}: {
  user: AuthUser;
  projects: ProjectRecord[];
  globalKinds: KindRecord[];
  globalStatuses: StatusRecord[];
}) {
  const canDeleteProject = (projectId: number) =>
    user.is_superadmin ||
    user.memberships.some((m) => m.project_id === projectId && m.role === "owner");
  const canEditProject = (projectId: number) =>
    user.is_superadmin ||
    user.memberships.some(
      (m) => m.project_id === projectId && (m.role === "owner" || m.role === "editor"),
    );
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();

  const projectFilter = params.get("project_id") ?? "all";
  const kindFilter = params.get("kind_id") ?? "all";
  const statusFilter = params.get("status_id") ?? "all";
  const priorityFilter = params.get("priority") ?? "all";
  const query = params.get("q") ?? "";

  const [sortBy, setSortBy] = useState<SortKey>("priority");
  const [smartView, setSmartView] = useState<SmartView>("all");
  const [layout, setLayout] = useState<IssueLayout>("triage");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [commentBody, setCommentBody] = useState("");

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === "all") {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    if (key === "project_id") {
      next.delete("kind_id");
      next.delete("status_id");
    }
    setParams(next);
  };

  const clearAll = () => setParams({});

  const parsedProjectId = projectFilter !== "all" ? Number(projectFilter) : null;
  const parsedKindId = kindFilter !== "all" ? Number(kindFilter) : null;
  const parsedStatusId = statusFilter !== "all" ? Number(statusFilter) : null;
  const parsedPriority = priorityFilter !== "all" ? priorityFilter : null;

  const ticketsQuery = useQuery({
    queryKey: [
      "tickets",
      parsedProjectId,
      parsedKindId,
      parsedStatusId,
      parsedPriority,
    ],
    queryFn: () =>
      api.listTickets({
        project_id: parsedProjectId,
        kind_id: parsedKindId,
        status_id: parsedStatusId,
        priority: parsedPriority,
      }),
  });

  // Fetch exact SQL counts so pills aren't capped at max_list_limit (500).
  const countsQuery = useQuery({
    queryKey: [
      "tickets",
      "counts",
      parsedProjectId,
      parsedKindId,
      parsedStatusId,
      parsedPriority,
    ],
    queryFn: () =>
      api.getTicketCounts({
        project_id: parsedProjectId,
        kind_id: parsedKindId,
        status_id: parsedStatusId,
        priority: parsedPriority,
      }),
  });

  // Fetch assigned-to-me separately so it is never truncated by the 500-row cap.
  const mineQuery = useQuery({
    queryKey: [
      "tickets",
      parsedProjectId,
      parsedKindId,
      parsedStatusId,
      parsedPriority,
      user.id,
    ],
    queryFn: () =>
      api.listTickets({
        project_id: parsedProjectId,
        kind_id: parsedKindId,
        status_id: parsedStatusId,
        priority: parsedPriority,
        assignee_id: user.id,
      }),
  });

  const allKinds = useMemo(() => {
    if (projectFilter !== "all") {
      return projects.find((p) => String(p.id) === projectFilter)?.kinds ?? [];
    }
    const map = new Map<number, KindRecord>();
    for (const k of globalKinds) map.set(k.id, k);
    for (const p of projects) {
      for (const k of p.kinds) map.set(k.id, k);
    }
    return [...map.values()];
  }, [projects, globalKinds, projectFilter]);

  const filterStatuses = useMemo(() => {
    if (projectFilter !== "all") {
      return projects.find((p) => String(p.id) === projectFilter)?.statuses ?? [];
    }
    return globalStatuses.map((s) => ({
      id: s.id,
      name: s.name,
      weight: s.default_weight,
    }));
  }, [projects, globalStatuses, projectFilter]);

  const allTickets = useMemo(() => ticketsQuery.data ?? [], [ticketsQuery.data]);
  const mineTickets = useMemo(() => mineQuery.data ?? [], [mineQuery.data]);
  const fallbackTriageCount = useMemo(
    () => allTickets.filter(isTriageTicket).length,
    [allTickets],
  );
  const allCount = countsQuery.data?.all ?? allTickets.length;
  const triageCount = countsQuery.data?.triage ?? fallbackTriageCount;
  const mineCount = countsQuery.data?.mine ?? mineTickets.length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const source = smartView === "mine" ? mineTickets : allTickets;
    const list = source.filter((t) => {
      if (smartView === "triage" && !isTriageTicket(t)) return false;
      if (projectFilter !== "all" && String(t.project_id) !== projectFilter) return false;
      if (kindFilter !== "all" && String(t.kind_id) !== kindFilter) return false;
      if (statusFilter !== "all" && String(t.status_id) !== statusFilter) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (q) {
        const hay = [
          String(t.id),
          t.project_name,
          t.kind_name,
          t.kind_key,
          t.status_name,
          t.status_key,
          t.name,
          t.email,
          t.title,
          t.description,
        ];
        if (!hay.some((v) => v.toLowerCase().includes(q))) return false;
      }
      return true;
    });

    const rank = (p: string) => (p === "high" ? 1 : p === "normal" ? 2 : 3);
    return [...list].sort((a, b) => {
      if (sortBy === "newest") return b.id - a.id;
      if (sortBy === "oldest") return a.id - b.id;
      if (sortBy === "project") {
        return a.project_name.localeCompare(b.project_name) || b.id - a.id;
      }
      return rank(a.priority) - rank(b.priority) || b.id - a.id;
    });
  }, [
    allTickets,
    mineTickets,
    smartView,
    projectFilter,
    kindFilter,
    statusFilter,
    priorityFilter,
    query,
    sortBy,
  ]);

  const queueTickets = useMemo(() => filtered.slice(0, 100), [filtered]);
  const selectedTicket =
    queueTickets.find((t) => t.id === selectedId) ?? queueTickets[0] ?? null;

  const editing =
    editingId !== null
      ? (allTickets.find((t) => t.id === editingId) ?? null)
      : null;

  const updateTicket = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: TicketPatch }) =>
      api.updateTicket(id, patch),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tickets"] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Update failed.");
    },
  });

  const deleteTicket = useMutation({
    mutationFn: (id: number) => api.deleteTicket(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tickets"] });
      toast.success("Issue deleted.");
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Delete failed.");
    },
  });

  const addComment = useMutation({
    mutationFn: ({ id, body }: { id: number; body: string }) =>
      api.createComment(id, body),
    onSuccess: (_data, vars) => {
      setCommentBody("");
      void qc.invalidateQueries({ queryKey: ["ticket-details", vars.id] });
      toast.success("Comment posted.");
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Could not post comment.");
    },
  });

  // Keyboard navigation in Split-Pane Triage view
  useEffect(() => {
    if (layout !== "triage") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === "j" || e.key === "ArrowDown") {
        if (queueTickets.length === 0) return;
        e.preventDefault();
        const idx = queueTickets.findIndex((t) => t.id === selectedTicket?.id);
        const next = queueTickets[Math.min(queueTickets.length - 1, idx + 1)];
        if (next) setSelectedId(next.id);
      } else if (key === "k" || e.key === "ArrowUp") {
        if (queueTickets.length === 0) return;
        e.preventDefault();
        const idx = queueTickets.findIndex((t) => t.id === selectedTicket?.id);
        const prev = queueTickets[Math.max(0, idx <= 0 ? 0 : idx - 1)];
        if (prev) setSelectedId(prev.id);
      } else if (key === "m" && selectedTicket) {
        e.preventDefault();
        document.getElementById("triage-comment-input")?.focus();
      } else if (
        key === "a" &&
        selectedTicket &&
        canEditProject(selectedTicket.project_id) &&
        selectedTicket.assignee_id !== user.id
      ) {
        e.preventDefault();
        updateTicket.mutate({
          id: selectedTicket.id,
          patch: { assignee_id: user.id },
        });
        toast.success(`Assigned #${selectedTicket.id} to you.`);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const activeFilters: { key: string; label: string }[] = [];
  if (projectFilter !== "all") {
    const project = projects.find((p) => String(p.id) === projectFilter);
    activeFilters.push({
      key: "project_id",
      label: `Project: ${project?.name ?? projectFilter}`,
    });
  }
  if (kindFilter !== "all") {
    const kind = allKinds.find((k) => String(k.id) === kindFilter);
    activeFilters.push({
      key: "kind_id",
      label: `Kind: ${kind ? kind.name : kindFilter}`,
    });
  }
  if (statusFilter !== "all") {
    const st = filterStatuses.find((s) => String(s.id) === statusFilter);
    activeFilters.push({
      key: "status_id",
      label: `Status: ${st?.name ?? statusFilter}`,
    });
  }
  if (priorityFilter !== "all") {
    activeFilters.push({
      key: "priority",
      label: `Priority: ${priorityLabel(priorityFilter)}`,
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Issue views"
            className="flex items-center gap-1 rounded-md border border-border bg-card p-1 shadow-2xs"
          >
            <Link
              to={
                projectFilter !== "all"
                  ? `/tickets?project_id=${projectFilter}`
                  : "/tickets"
              }
              role="tab"
              aria-selected="false"
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <Columns3Icon className="size-3.5" aria-hidden />
              Board
            </Link>
            <Link
              to="/issues"
              role="tab"
              aria-selected="true"
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
            >
              <ListIcon className="size-3.5" aria-hidden />
              All Issues
            </Link>
          </div>

          {/* Smart View pills */}
          <div className="flex items-center gap-1" role="group" aria-label="Smart views">
            {(
              [
                [
                  "triage",
                  `Needs Triage (${ticketsQuery.isLoading ? "—" : triageCount})`,
                ],
                [
                  "mine",
                  `Assigned to Me (${ticketsQuery.isLoading ? "—" : mineCount})`,
                ],
                [
                  "all",
                  `All (${ticketsQuery.isLoading && !countsQuery.data ? "—" : allCount})`,
                ],
              ] as [SmartView, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSmartView(key)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  smartView === key
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Issue layout"
            className="flex items-center gap-0.5 rounded-md border border-border bg-card p-0.5 shadow-2xs"
          >
            <button
              type="button"
              onClick={() => setLayout("table")}
              aria-pressed={layout === "table"}
              className={cn(
                "inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs font-medium transition-colors",
                layout === "table"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <ListIcon className="size-3.5" aria-hidden />
              Table
            </button>
            <button
              type="button"
              onClick={() => setLayout("triage")}
              aria-pressed={layout === "triage"}
              className={cn(
                "inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs font-medium transition-colors",
                layout === "triage"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <PanelLeftIcon className="size-3.5" aria-hidden />
              Triage
            </button>
          </div>
          <span className="inline-flex items-center gap-2 font-mono text-xs text-muted-foreground">
            {ticketsQuery.isFetching && !ticketsQuery.isLoading && (
              <span
                role="status"
                className="inline-flex items-center gap-1 font-sans text-xs text-muted-foreground"
              >
                <span className="size-1.5 animate-pulse rounded-full bg-primary" aria-hidden />
                Updating…
              </span>
            )}
            {ticketsQuery.isLoading && !countsQuery.data
              ? "Loading…"
              : `${filtered.length} of ${allCount}`}
          </span>
        </div>
      </div>

      <div className="rounded-xl border border-ink-800 bg-ink-900 p-4">
        <div className="mb-4 flex flex-wrap items-center gap-2.5">
          <Button asChild size="sm" className="gap-1.5">
            <Link to="/tickets/new">
              <PlusIcon className="size-4" aria-hidden />
              New
            </Link>
          </Button>

          <div className="relative min-w-52 flex-1 sm:max-w-xs">
            <SearchIcon
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-400"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setParam("q", e.target.value)}
              placeholder="Filter issues by text or ID…"
              aria-label="Filter issues"
              className="h-8 w-full rounded-md border border-ink-700 bg-ink-950/60 pl-8 pr-3 text-xs text-ink-100 placeholder:text-ink-400 focus-visible:border-signal-500 focus-visible:outline-none"
            />
          </div>

          <span className="flex-1" />

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1.5">
                <FilterIcon className="size-3.5" aria-hidden />
                Filter
                {activeFilters.length > 0 && (
                  <Badge variant="primary" className="px-1.5 py-0 text-[10px]">
                    {activeFilters.length}
                  </Badge>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-72 space-y-3">
              <p className="text-xs font-semibold text-ink-100">Filter issues</p>
              <FilterSelect
                label="Project"
                value={projectFilter}
                onChange={(v) => setParam("project_id", v)}
                options={[
                  { value: "all", label: "All projects" },
                  ...projects.map((p) => ({ value: String(p.id), label: p.name })),
                ]}
              />
              <FilterSelect
                label="Kind"
                value={kindFilter}
                onChange={(v) => setParam("kind_id", v)}
                options={[
                  { value: "all", label: "All kinds" },
                  ...allKinds.map((k) => ({
                    value: String(k.id),
                    label: k.name,
                  })),
                ]}
              />
              <FilterSelect
                label="Status"
                value={statusFilter}
                onChange={(v) => setParam("status_id", v)}
                options={[
                  { value: "all", label: "All statuses" },
                  ...filterStatuses.map((s) => ({
                    value: String(s.id),
                    label: s.name,
                  })),
                ]}
              />
              <FilterSelect
                label="Priority"
                value={priorityFilter}
                onChange={(v) => setParam("priority", v)}
                options={[
                  { value: "all", label: "All priorities" },
                  { value: "high", label: "High" },
                  { value: "normal", label: "Normal" },
                  { value: "low", label: "Low" },
                ]}
              />
              {activeFilters.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full text-xs"
                  onClick={clearAll}
                >
                  Reset filters
                </Button>
              )}
            </PopoverContent>
          </Popover>

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1.5">
                <ArrowUpDownIcon className="size-3.5" aria-hidden />
                Sort
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-48 space-y-1 p-1.5">
              {(
                [
                  ["priority", "Priority"],
                  ["newest", "Newest first"],
                  ["oldest", "Oldest first"],
                  ["project", "Project name"],
                ] as [SortKey, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSortBy(key)}
                  className={cn(
                    "flex w-full rounded-md px-2.5 py-1.5 text-left text-xs transition-colors",
                    sortBy === key
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground hover:bg-accent hover:text-accent-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </PopoverContent>
          </Popover>
        </div>

        {activeFilters.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {activeFilters.map((f) => (
              <Badge key={f.key} variant="outline" className="gap-1 pr-1 text-[11px]">
                {f.label}
                <button
                  type="button"
                  aria-label={`Remove ${f.label}`}
                  onClick={() => setParam(f.key, "")}
                  className="rounded hover:bg-ink-850"
                >
                  <XIcon className="size-3" aria-hidden />
                </button>
              </Badge>
            ))}
            <button
              type="button"
              onClick={clearAll}
              className="px-1.5 text-[11px] font-medium text-signal-500 hover:underline"
            >
              Clear all
            </button>
          </div>
        )}

        {ticketsQuery.isLoading || (ticketsQuery.isFetching && !ticketsQuery.data) ? (
          layout === "triage" ? (
            <TriageSkeleton />
          ) : (
            <IssuesTableSkeleton />
          )
        ) : ticketsQuery.isError ? (
          <div className="rounded-lg border border-alert-500/30 bg-alert-soft px-6 py-10 text-center">
            <p className="text-sm font-medium text-alert-400">
              Could not load issues.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => ticketsQuery.refetch()}
              className="mt-4"
            >
              Retry
            </Button>
          </div>
        ) : layout === "triage" ? (
          <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
            {/* Left queue */}
            <div className="overflow-hidden rounded-lg border border-border bg-background/50">
              <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-3 py-2 text-[11px] text-muted-foreground">
                <span>
                  {filtered.length}
                  {allCount > filtered.length && smartView === "all"
                    ? ` of ${allCount}`
                    : ""}{" "}
                  issue{filtered.length === 1 ? "" : "s"}
                  {filtered.length > 100 ? " (showing first 100)" : ""}
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                  <kbd className="rounded-sm border border-border bg-card px-1">J</kbd>
                  <kbd className="rounded-sm border border-border bg-card px-1">K</kbd>
                </span>
              </div>
              <div className="max-h-[620px] divide-y divide-border overflow-y-auto">
                {queueTickets.length === 0 ? (
                  <p className="px-4 py-10 text-center text-xs text-muted-foreground">
                    No issues match the current filters.
                  </p>
                ) : (
                  queueTickets.map((t) => {
                    const active = selectedTicket?.id === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        data-testid="triage-queue-item"
                        onClick={() => setSelectedId(t.id)}
                        className={cn(
                          "block w-full border-l-2 px-3 py-3 text-left transition-colors",
                          active
                            ? "border-l-primary bg-primary-soft/65"
                            : "border-l-transparent bg-card hover:bg-secondary/40",
                        )}
                      >
                        <div className="mb-1 flex items-center gap-1.5">
                          <span className="font-mono text-[11px] text-muted-foreground">
                            #{String(t.id).padStart(4, "0")}
                          </span>
                          <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                            {t.project_name}
                          </Badge>
                          <span className="flex-1" />
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                              priorityPillClass(t.priority),
                            )}
                          >
                            <span
                              className={cn(
                                "size-1.5 rounded-full",
                                priorityDotClass(t.priority),
                              )}
                              aria-hidden
                            />
                            {priorityLabel(t.priority)}
                          </span>
                        </div>
                        <p className="truncate text-sm font-medium text-foreground">
                          {t.title || t.description || t.name || "Untitled issue"}
                        </p>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                          <span className="truncate">
                            {t.kind_name} · {t.name || "Anonymous"}
                          </span>
                          <span className="shrink-0 font-mono">
                            {relativeShort(t.created_at)}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right inspector */}
            <div className="flex flex-col rounded-lg border border-border bg-card p-5">
              {selectedTicket ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <span className="font-mono font-medium text-foreground">
                        #{String(selectedTicket.id).padStart(4, "0")}
                      </span>
                      <span>·</span>
                      <span>
                        {selectedTicket.project_name} / {selectedTicket.kind_name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1 text-xs"
                        onClick={() => setEditingId(selectedTicket.id)}
                      >
                        <PencilIcon className="size-3" aria-hidden />
                        Edit
                      </Button>
                      <Button
                        asChild
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1 text-xs text-primary hover:bg-primary-soft hover:text-primary"
                      >
                        <Link to={`/tickets/${selectedTicket.id}`}>
                          Open full view
                          <ExternalLinkIcon className="size-3" aria-hidden />
                        </Link>
                      </Button>
                    </div>
                  </div>

                  <h3 className="mt-4 text-lg font-semibold tracking-tight text-foreground">
                    {selectedTicket.title ||
                      selectedTicket.name ||
                      `Issue #${selectedTicket.id}`}
                  </h3>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Select
                      value={String(selectedTicket.status_id)}
                      onValueChange={(v) =>
                        updateTicket.mutate({
                          id: selectedTicket.id,
                          patch: { status_id: Number(v) },
                        })
                      }
                    >
                      <SelectTrigger
                        aria-label={`Status for #${selectedTicket.id}`}
                        className="h-8 w-auto min-w-[9.5rem] text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(
                          projects.find((p) => p.id === selectedTicket.project_id)
                            ?.statuses ?? []
                        ).map((s) => (
                          <SelectItem key={s.id} value={String(s.id)}>
                            {s.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {canEditProject(selectedTicket.project_id) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        disabled={selectedTicket.assignee_id === user.id}
                        onClick={() => {
                          updateTicket.mutate({
                            id: selectedTicket.id,
                            patch: { assignee_id: user.id },
                          });
                          toast.success(`Assigned #${selectedTicket.id} to you.`);
                        }}
                      >
                        <UserPlusIcon className="size-3.5" aria-hidden />
                        {selectedTicket.assignee_id === user.id
                          ? "Assigned to you"
                          : "Assign me"}
                        {selectedTicket.assignee_id !== user.id && (
                          <kbd className="rounded-sm border border-border bg-secondary px-1 font-mono text-[10px] text-muted-foreground">
                            A
                          </kbd>
                        )}
                      </Button>
                    )}

                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
                        priorityPillClass(selectedTicket.priority),
                      )}
                    >
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          priorityDotClass(selectedTicket.priority),
                        )}
                        aria-hidden
                      />
                      {priorityLabel(selectedTicket.priority)}
                    </span>
                  </div>

                  <div className="mt-5 flex-1 space-y-2 border-t border-border pt-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Description
                    </p>
                    {selectedTicket.description.trim() ? (
                      <div className="rounded-md border border-border bg-background/50 p-3 text-sm text-foreground">
                        <RichTextViewer content={selectedTicket.description} />
                      </div>
                    ) : (
                      <p className="text-xs italic text-muted-foreground">
                        No description provided.
                      </p>
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const body = commentBody.trim();
                      if (!body) return;
                      addComment.mutate({ id: selectedTicket.id, body });
                    }}
                    className="mt-5 space-y-2 border-t border-border pt-4"
                  >
                    <RichTextEditor
                      id="triage-comment-input"
                      compact
                      rows={3}
                      maxLength={2000}
                      mentionProjectId={selectedTicket.project_id}
                      value={commentBody}
                      onChange={setCommentBody}
                      placeholder="Write a triage note or reply… (press m, @ to mention)"
                      ariaLabel="Write a triage note or reply"
                    />
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        Reporter: {selectedTicket.name || "Anonymous"}
                        {selectedTicket.email ? ` · ${selectedTicket.email}` : ""}
                      </span>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={!commentBody.trim() || addComment.isPending}
                        className="gap-1.5"
                      >
                        <SendIcon className="size-3.5" aria-hidden />
                        {addComment.isPending ? "Saving…" : "Save comment"}
                      </Button>
                    </div>
                  </form>
                </>
              ) : (
                <div className="flex h-64 items-center justify-center text-xs text-muted-foreground">
                  Select an issue to inspect it.
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/45 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2.5">Issue</th>
                  <th className="px-3 py-2.5">Project</th>
                  <th className="px-3 py-2.5">Kind</th>
                  <th className="px-3 py-2.5">Reporter</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Priority</th>
                  <th className="px-3 py-2.5">Created</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-10 text-center text-xs text-muted-foreground"
                    >
                      No issues match the current filters.
                    </td>
                  </tr>
                ) : (
                  filtered.map((t) => {
                    const rowStatuses =
                      projects.find((p) => p.id === t.project_id)?.statuses ?? [];
                    const canDelete = canDeleteProject(t.project_id);
                    return (
                      <tr
                        key={t.id}
                        data-testid="issue-row"
                        className="transition-colors hover:bg-secondary/35"
                      >
                        <td className="max-w-xs px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <Link
                              to={`/tickets/${t.id}`}
                              className="shrink-0 font-mono text-[11px] text-muted-foreground hover:text-primary hover:underline"
                              title="Open issue in full page"
                            >
                              #{String(t.id).padStart(4, "0")}
                            </Link>
                            <button
                              type="button"
                              onClick={() => setEditingId(t.id)}
                              className="truncate text-left font-medium text-foreground hover:text-primary"
                            >
                              {t.title || t.description || t.name || "Untitled issue"}
                            </button>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant="outline">{t.project_name}</Badge>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge>{t.kind_name}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-muted-foreground">
                          <div className="text-foreground">{t.name || "Anonymous"}</div>
                          {t.email && <div className="font-mono">{t.email}</div>}
                        </td>
                        <td className="px-3 py-2.5">
                          <Select
                            value={String(t.status_id)}
                            onValueChange={(v) =>
                              updateTicket.mutate({
                                id: t.id,
                                patch: { status_id: Number(v) },
                              })
                            }
                          >
                            <SelectTrigger
                              aria-label={`Status for #${t.id}`}
                              className="h-7 w-auto min-w-[9.5rem] text-xs"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {rowStatuses.map((s) => (
                                <SelectItem key={s.id} value={String(s.id)}>
                                  {s.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-3 py-2.5">
                          <Select
                            value={t.priority}
                            onValueChange={(v) =>
                              updateTicket.mutate({
                                id: t.id,
                                patch: { priority: v },
                              })
                            }
                          >
                            <SelectTrigger
                              aria-label={`Priority for #${t.id}`}
                              className={cn(
                                "h-7 w-auto min-w-[6rem] rounded-full border-0 text-xs font-semibold",
                                priorityPillClass(t.priority),
                              )}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {(["low", "normal", "high"] as TicketPriority[]).map(
                                (p) => (
                                  <SelectItem key={p} value={p}>
                                    {priorityLabel(p)}
                                  </SelectItem>
                                ),
                              )}
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted-foreground">
                          {formatTimestamp(t.created_at)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Edit issue #${t.id}`}
                              onClick={() => setEditingId(t.id)}
                              className="flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
                            >
                              <PencilIcon className="size-3.5" aria-hidden />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete issue #${t.id}`}
                              disabled={!canDelete}
                              title={
                                canDelete
                                  ? "Delete issue"
                                  : "Only project owners can delete issues"
                              }
                              onClick={() => deleteTicket.mutate(t.id)}
                              className="flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-danger-soft hover:text-danger-fg disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Trash2Icon className="size-3.5" aria-hidden />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        <Link
          to="/tickets/new"
          className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-md border border-ink-800 px-3 text-xs text-ink-400 transition-colors hover:bg-ink-850 hover:text-ink-100"
        >
          <PlusIcon className="size-3.5" aria-hidden />
          Add issue…
        </Link>
      </div>

      {editing && (
        <TicketSheet
          key={editing.id}
          ticket={editing}
          user={user}
          projects={projects}
          open
          canEdit={canEditProject(editing.project_id)}
          canDelete={canDeleteProject(editing.project_id)}
          onOpenChange={(o) => !o && setEditingId(null)}
        />
      )}
    </div>
  );
}

function TriageSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading issues"
      className="grid gap-4 lg:grid-cols-[360px_1fr]"
    >
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border bg-secondary/45 px-3 py-2">
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="h-3.5 w-10" />
        </div>
        <div className="divide-y divide-border">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-2 px-3 py-3">
              <div className="flex items-center gap-1.5">
                <Skeleton className="h-3.5 w-12" />
                <Skeleton className="h-4 w-16 rounded-full" />
                <span className="flex-1" />
                <Skeleton className="h-4 w-14 rounded-full" />
              </div>
              <Skeleton className="h-4 w-4/5" />
              <div className="flex items-center justify-between">
                <Skeleton className="h-3 w-32" />
                <Skeleton className="h-3 w-8" />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col rounded-lg border border-border bg-card p-5">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <Skeleton className="h-4 w-48" />
          <div className="flex gap-2">
            <Skeleton className="h-7 w-16" />
            <Skeleton className="h-7 w-28" />
          </div>
        </div>
        <Skeleton className="mt-4 h-6 w-2/3" />
        <div className="mt-3 flex flex-wrap gap-2">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-7 w-20 rounded-full" />
        </div>
        <div className="mt-5 space-y-2 border-t border-border pt-4">
          <Skeleton className="h-3 w-20" />
          <div className="space-y-2 rounded-md border border-border bg-background/50 p-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
        <div className="mt-5 space-y-2 border-t border-border pt-4">
          <Skeleton className="h-20 w-full" />
          <div className="flex items-center justify-between">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-8 w-28" />
          </div>
        </div>
      </div>
    </div>
  );
}

function IssuesTableSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading issues"
      className="overflow-x-auto rounded-lg border border-border"
    >
      <table className="w-full min-w-[760px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border bg-secondary/45 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <th className="px-3 py-2.5">Issue</th>
            <th className="px-3 py-2.5">Project</th>
            <th className="px-3 py-2.5">Kind</th>
            <th className="px-3 py-2.5">Reporter</th>
            <th className="px-3 py-2.5">Status</th>
            <th className="px-3 py-2.5">Priority</th>
            <th className="px-3 py-2.5">Created</th>
            <th className="px-3 py-2.5 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {Array.from({ length: 8 }).map((_, i) => (
            <tr key={i}>
              <td className="px-3 py-3">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-3.5 w-11 shrink-0" />
                  <Skeleton className="h-4 w-48" />
                </div>
              </td>
              <td className="px-3 py-3">
                <Skeleton className="h-5 w-20 rounded-full" />
              </td>
              <td className="px-3 py-3">
                <Skeleton className="h-5 w-16 rounded-full" />
              </td>
              <td className="px-3 py-3">
                <Skeleton className="h-3.5 w-24" />
              </td>
              <td className="px-3 py-3">
                <Skeleton className="h-7 w-28" />
              </td>
              <td className="px-3 py-3">
                <Skeleton className="h-6 w-20 rounded-full" />
              </td>
              <td className="px-3 py-3">
                <Skeleton className="h-3.5 w-20" />
              </td>
              <td className="px-3 py-3">
                <div className="flex justify-end gap-1">
                  <Skeleton className="size-7" />
                  <Skeleton className="size-7" />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="space-y-1">
      <Label className="text-[11px]">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={`Filter by ${label}`} className="h-8 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

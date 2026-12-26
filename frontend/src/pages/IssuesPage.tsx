import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpDownIcon,
  Columns3Icon,
  FilterIcon,
  ListIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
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
import { ApiError, api } from "@/lib/api";
import { priorityLabel } from "@/lib/constants";
import { formatTimestamp } from "@/lib/tickets";
import { cn } from "@/lib/utils";
import type {
  AuthUser,
  KindRecord,
  ProjectRecord,
  StatusRecord,
  TicketPatch,
  TicketPriority,
} from "@/types";

type SortKey = "priority" | "newest" | "oldest" | "project";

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
  const [editingId, setEditingId] = useState<number | null>(null);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === "all") {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    setParams(next);
  };

  const clearAll = () => setParams({});

  const ticketsQuery = useQuery({
    queryKey: ["tickets", null, null],
    queryFn: () => api.listTickets({}),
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (ticketsQuery.data ?? []).filter((t) => {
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
    ticketsQuery.data,
    projectFilter,
    kindFilter,
    statusFilter,
    priorityFilter,
    query,
    sortBy,
  ]);

  const editing =
    editingId !== null
      ? ((ticketsQuery.data ?? []).find((t) => t.id === editingId) ?? null)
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
        <div
          role="tablist"
          aria-label="Issue views"
          className="flex items-center gap-1 rounded-lg border border-ink-800 bg-ink-900 p-1"
        >
          <Link
            to={
              projectFilter !== "all"
                ? `/tickets?project_id=${projectFilter}`
                : "/tickets"
            }
            role="tab"
            aria-selected="false"
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-ink-300 transition-colors hover:bg-ink-850 hover:text-ink-100"
          >
            <Columns3Icon className="size-3.5" aria-hidden />
            Board
          </Link>
          <Link
            to="/issues"
            role="tab"
            aria-selected="true"
            className="inline-flex items-center gap-1.5 rounded-md bg-signal-500 px-3 py-1.5 text-xs font-medium text-ink-900"
          >
            <ListIcon className="size-3.5" aria-hidden />
            All Issues
          </Link>
        </div>

        <span className="font-mono text-xs text-ink-400">
          {filtered.length} of {ticketsQuery.data?.length ?? 0} issues
        </span>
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
                      ? "bg-signal-500/12 font-medium text-signal-300"
                      : "text-ink-200 hover:bg-ink-850",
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

        <div className="overflow-x-auto rounded-lg border border-ink-800">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-ink-800 bg-ink-850/70 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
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
            <tbody className="divide-y divide-ink-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-xs text-ink-400">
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
                      className="transition-colors hover:bg-ink-850/40"
                    >
                      <td className="max-w-xs px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <Link
                            to={`/tickets/${t.id}`}
                            className="shrink-0 font-mono text-[11px] text-ink-400 hover:text-primary hover:underline"
                            title="Open issue in full page"
                          >
                            #{String(t.id).padStart(4, "0")}
                          </Link>
                          <button
                            type="button"
                            onClick={() => setEditingId(t.id)}
                            className="truncate text-left font-medium text-ink-100 hover:text-signal-500"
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
                      <td className="px-3 py-2.5 text-xs text-ink-300">
                        <div>{t.name || "Anonymous"}</div>
                        {t.email && <div className="text-ink-400">{t.email}</div>}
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
                            updateTicket.mutate({ id: t.id, patch: { priority: v } })
                          }
                        >
                          <SelectTrigger
                            aria-label={`Priority for #${t.id}`}
                            className={cn(
                              "h-7 w-auto min-w-[5.75rem] border-0 text-xs font-medium",
                              t.priority === "high"
                                ? "bg-alert-soft text-alert-400"
                                : t.priority === "normal"
                                  ? "bg-warn-soft text-warn-fg"
                                  : "bg-done-soft text-done-400",
                            )}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(["low", "normal", "high"] as TicketPriority[]).map((p) => (
                              <SelectItem key={p} value={p}>
                                {priorityLabel(p)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-ink-400">
                        {formatTimestamp(t.created_at)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Edit issue #${t.id}`}
                            onClick={() => setEditingId(t.id)}
                            className="flex size-7 items-center justify-center rounded text-ink-400 hover:bg-ink-850 hover:text-ink-100"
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
                            className="flex size-7 items-center justify-center rounded text-ink-400 hover:bg-alert-soft hover:text-alert-400 disabled:cursor-not-allowed disabled:opacity-40"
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

import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ChevronDownIcon,
  Columns3Icon,
  FilterIcon,
  FolderIcon,
  ListIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { AssigneeFilter } from "@/components/AssigneeFilter";
import { FilterSelect } from "@/components/FilterSelect";
import { TicketSheet } from "@/components/TicketSheet";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDebounced } from "@/hooks/useDebounced";
import { sortProjectsByRecent } from "@/hooks/useRecentProjects";
import { ApiError, api } from "@/lib/api";
import { priorityLabel } from "@/lib/constants";
import { cachedTickets, formatTimestamp, mapCachedTickets } from "@/lib/tickets";
import { cn } from "@/lib/utils";
import type {
  AuthUser,
  ProjectRecord,
  ProjectStatus,
  Ticket,
  TicketPatch,
  TicketPriority,
} from "@/types";

const EMPTY_TICKETS: Ticket[] = [];
const EMPTY_STATUSES: ProjectStatus[] = [];

const boardCollisionDetection: CollisionDetection = (args) => {
  // Fast pointer hit-test over the few column droppables; fallback supports keyboard drags.
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : closestCenter(args);
};

export function TicketsPage({
  user,
  projects,
  recentIds,
  projectsLoading,
}: {
  user: AuthUser;
  projects: ProjectRecord[];
  recentIds: number[];
  projectsLoading: boolean;
}) {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const projectParam = params.get("project_id");
  // The board always shows one project: the one in the URL, else the last used.
  const activeProject = useMemo(
    () =>
      projects.find((p) => p.id === Number(projectParam)) ??
      sortProjectsByRecent(projects, recentIds)[0] ??
      null,
    [projects, projectParam, recentIds],
  );
  const activeProjectId = activeProject?.id ?? null;

  const projectMap = useMemo(() => {
    const map = new Map<number, ProjectRecord>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const roleMap = useMemo(() => {
    const map = new Map<number, "owner" | "editor" | "viewer">();
    for (const m of user.memberships) map.set(m.project_id, m.role);
    return map;
  }, [user.memberships]);

  const canDeleteProject = useCallback(
    (projectId: number) => user.is_superadmin || roleMap.get(projectId) === "owner",
    [user.is_superadmin, roleMap],
  );
  const canEditProject = useCallback(
    (projectId: number) => {
      if (user.is_superadmin) return true;
      const role = roleMap.get(projectId);
      return role === "owner" || role === "editor";
    },
    [user.is_superadmin, roleMap],
  );

  const setProjectFilter = (value: string) => {
    const next = new URLSearchParams(params);
    next.set("project_id", value);
    // These options differ between projects.
    for (const key of ["kind_id", "status_id", "assignee_id"]) next.delete(key);
    setParams(next);
  };

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === "all") next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: key === "q" });
  };

  const kindFilter = params.get("kind_id") ?? "all";
  const statusFilter = params.get("status_id") ?? "all";
  const priorityFilter = params.get("priority") ?? "all";
  const assigneeFilter = params.get("assignee_id") ?? "all";
  const query = params.get("q") ?? "";
  const search = useDebounced(query.trim());
  const filterCount = [kindFilter, statusFilter, priorityFilter, assigneeFilter].filter(
    (v) => v !== "all",
  ).length;
  const resetFilters = () =>
    setParams(activeProjectId ? { project_id: String(activeProjectId) } : {});

  const [editingId, setEditingId] = useState<number | null>(null);
  const [activeTicket, setActiveTicket] = useState<Ticket | null>(null);
  const [droppedTicketId, setDroppedTicketId] = useState<number | null>(null);
  const dropTimerRef = useRef<number | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const filters = {
    project_id: activeProjectId,
    kind_id: kindFilter === "all" ? null : Number(kindFilter),
    status_id: statusFilter === "all" ? null : Number(statusFilter),
    priority: priorityFilter === "all" ? null : priorityFilter,
    assignee_id: assigneeFilter === "all" ? null : Number(assigneeFilter),
    q: search,
  };

  const ticketsQuery = useInfiniteQuery({
    queryKey: ["tickets", "board", filters],
    queryFn: ({ pageParam }) =>
      api.listTicketPage({ ...filters, sort: "priority", cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
    enabled: activeProjectId !== null,
    // Keep cards on screen while filtering, but never show another project's.
    placeholderData: (previous, previousQuery) =>
      (previousQuery?.queryKey[2] as typeof filters | undefined)?.project_id ===
      activeProjectId
        ? keepPreviousData(previous)
        : undefined,
  });

  const allTickets = useMemo(() => cachedTickets(ticketsQuery.data), [ticketsQuery.data]);
  const editing =
    editingId !== null ? (allTickets.find((t) => t.id === editingId) ?? null) : null;

  // Columns follow the project's status order (weight ASC, as returned by the API).
  const allColumns = activeProject?.statuses ?? EMPTY_STATUSES;
  const columns =
    statusFilter === "all"
      ? allColumns
      : allColumns.filter((s) => String(s.id) === statusFilter);

  const ticketsByStatus = useMemo(() => {
    const grouped = new Map<number, Ticket[]>();
    for (const t of allTickets) {
      const list = grouped.get(t.status_id);
      if (list) list.push(t);
      else grouped.set(t.status_id, [t]);
    }
    return grouped;
  }, [allTickets]);

  const updateTicket = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: TicketPatch }) =>
      api.updateTicket(id, patch),
    onMutate: async ({ id, patch }) => {
      // Update cache synchronously before awaiting cancelQueries so the card
      // never flashes back to its origin swimlane on drop.
      const snap = qc.getQueriesData<unknown>({ queryKey: ["tickets"] });
      const nextProject =
        patch.project_id != null
          ? projects.find((p) => p.id === patch.project_id)
          : undefined;
      for (const [key, data] of snap) {
        qc.setQueryData(
          key,
          mapCachedTickets(data, (list) => list.map((t) => {
            if (t.id !== id) return t;
            const targetProject =
              nextProject ?? projects.find((p) => p.id === t.project_id);
            const nextKind =
              patch.kind_id != null
                ? targetProject?.kinds.find((k) => k.id === patch.kind_id)
                : undefined;
            const nextStatus =
              patch.status_id != null
                ? targetProject?.statuses.find((s) => s.id === patch.status_id)
                : undefined;
            return {
              ...t,
              ...patch,
              project_name: nextProject?.name ?? t.project_name,
              kind_name: nextKind?.name ?? t.kind_name,
              kind_key: nextKind?.key ?? t.kind_key,
              status_name: nextStatus?.name ?? t.status_name,
              status_key: nextStatus?.key ?? t.status_key,
            };
          })),
        );
      }
      await qc.cancelQueries({ queryKey: ["tickets"] });
      return { snap };
    },
    onError: (err, _v, ctx) => {
      ctx?.snap.forEach(([key, data]) => qc.setQueryData(key, data));
      toast.error(err instanceof ApiError ? err.message : "Update failed — reverted.");
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["tickets"] });
    },
  });

  const deleteTicket = useMutation({
    mutationFn: (id: number) => api.deleteTicket(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["tickets"] });
      const snap = qc.getQueriesData<unknown>({ queryKey: ["tickets"] });
      for (const [key, data] of snap) {
        qc.setQueryData(
          key,
          mapCachedTickets(data, (list) => list.filter((t) => t.id !== id)),
        );
      }
      return { snap };
    },
    onError: (err, _v, ctx) => {
      ctx?.snap.forEach(([key, data]) => qc.setQueryData(key, data));
      toast.error(
        err instanceof ApiError ? err.message : "Delete failed — ticket restored.",
      );
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["tickets"] });
    },
  });

  const updateMutate = updateTicket.mutate;
  const deleteMutate = deleteTicket.mutate;

  const handleUpdate = useCallback(
    (id: number, patch: TicketPatch) => updateMutate({ id, patch }),
    [updateMutate],
  );

  const handleDelete = useCallback(
    (id: number) => deleteMutate(id),
    [deleteMutate],
  );

  const handleEdit = useCallback(
    (ticket: Ticket) => setEditingId(ticket.id),
    [],
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const ticket = event.active.data.current?.ticket as Ticket | undefined;
    setActiveTicket(ticket ?? null);
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActiveTicket(null);
      const { active, over } = event;
      if (!over) return;
      const ticket = active.data.current?.ticket as Ticket | undefined;
      if (!ticket) return;
      const targetStatusId = Number(String(over.id).replace("status-", ""));
      if (!Number.isFinite(targetStatusId) || ticket.status_id === targetStatusId) return;

      setDroppedTicketId(ticket.id);
      if (dropTimerRef.current !== null) window.clearTimeout(dropTimerRef.current);
      dropTimerRef.current = window.setTimeout(() => setDroppedTicketId(null), 1400);
      updateMutate({ id: ticket.id, patch: { status_id: targetStatusId } });
    },
    [updateMutate],
  );

  const handleDragCancel = useCallback(() => setActiveTicket(null), []);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Issue views"
            className="flex items-center gap-1 rounded-lg border border-ink-800 bg-ink-900 p-1"
          >
            <Link
              to={activeProjectId ? `/tickets?project_id=${activeProjectId}` : "/tickets"}
              role="tab"
              aria-selected="true"
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
            >
              <Columns3Icon className="size-3.5" aria-hidden />
              Board
            </Link>
            <Link
              to="/issues"
              role="tab"
              aria-selected="false"
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-ink-300 transition-colors hover:bg-ink-850 hover:text-ink-100"
            >
              <ListIcon className="size-3.5" aria-hidden />
              All Issues
            </Link>
          </div>
          <Select
            value={activeProjectId ? String(activeProjectId) : ""}
            onValueChange={setProjectFilter}
          >
            <SelectTrigger
              aria-label="Filter board by project"
              className="h-8 w-auto min-w-44 text-xs"
            >
              <SelectValue placeholder="Select project" />
            </SelectTrigger>
            <SelectContent>
              {projects.map((p) => (
                <SelectItem key={p.id} value={String(p.id)}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="relative">
            <SearchIcon
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setFilter("q", e.target.value)}
              placeholder="Search issues by text or ID…"
              aria-label="Search board"
              className="h-8 w-56 rounded-md border border-input bg-card pr-3 pl-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
            />
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
                <FilterIcon className="size-3.5" aria-hidden />
                Filter{filterCount > 0 ? ` (${filterCount})` : ""}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-72 space-y-3">
              <FilterSelect
                label="Kind"
                value={kindFilter}
                onChange={(v) => setFilter("kind_id", v)}
                options={[
                  { value: "all", label: "All kinds" },
                  ...(activeProject?.kinds ?? []).map((k) => ({
                    value: String(k.id),
                    label: k.name,
                  })),
                ]}
              />
              <FilterSelect
                label="Status"
                value={statusFilter}
                onChange={(v) => setFilter("status_id", v)}
                options={[
                  { value: "all", label: "All statuses" },
                  ...allColumns.map((s) => ({ value: String(s.id), label: s.name })),
                ]}
              />
              <FilterSelect
                label="Priority"
                value={priorityFilter}
                onChange={(v) => setFilter("priority", v)}
                options={[
                  { value: "all", label: "All priorities" },
                  { value: "high", label: "High" },
                  { value: "normal", label: "Normal" },
                  { value: "low", label: "Low" },
                ]}
              />
              <AssigneeFilter
                projectId={activeProjectId}
                value={assigneeFilter}
                onChange={(v) => setFilter("assignee_id", v)}
              />
              {(filterCount > 0 || query) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full text-xs"
                  onClick={resetFilters}
                >
                  Reset filters
                </Button>
              )}
            </PopoverContent>
          </Popover>
          {ticketsQuery.isFetching && !ticketsQuery.isLoading && (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
            >
              <span className="size-1.5 animate-pulse rounded-full bg-primary" aria-hidden />
              Updating…
            </span>
          )}
        </div>

        <Button asChild size="sm" className="gap-1.5">
          <Link
            to={
              activeProjectId
                ? `/tickets/new?project_id=${activeProjectId}`
                : "/tickets/new"
            }
          >
            <PlusIcon className="size-4" aria-hidden />
            New issue
          </Link>
        </Button>
      </div>

      {projectsLoading ||
      ticketsQuery.isLoading ||
      (ticketsQuery.isFetching && !ticketsQuery.data) ? (
        <BoardSkeleton columnCount={columns.length > 0 ? Math.min(columns.length, 5) : 4} />
      ) : ticketsQuery.isError ? (
        <div className="rounded-xl border border-alert-500/30 bg-alert-soft px-6 py-10 text-center">
          <p className="text-sm font-medium text-alert-400">Could not load issues.</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => ticketsQuery.refetch()}
            className="mt-4"
          >
            Retry
          </Button>
        </div>
      ) : columns.length === 0 ? (
        <div className="rounded-xl border border-dashed border-ink-700 bg-ink-900 px-6 py-12 text-center">
          <p className="text-sm font-medium text-ink-200">No swimlanes configured yet.</p>
          <p className="mt-1 text-xs text-ink-400">
            Create a project and enable at least one status to generate swimlanes.
          </p>
          <Button asChild variant="outline" size="sm" className="mt-4">
            <Link to="/projects/new">Create project</Link>
          </Button>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={boardCollisionDetection}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div className="flex gap-2 overflow-x-auto pb-3" data-testid="kanban-board">
            {columns.map((col) => (
              <SwimlaneColumn
                key={col.id}
                col={col}
                items={ticketsByStatus.get(col.id) ?? EMPTY_TICKETS}
                activeProjectId={activeProjectId}
                projectMap={projectMap}
                canDragForProject={canEditProject}
                canDeleteForProject={canDeleteProject}
                onUpdate={handleUpdate}
                onDelete={handleDelete}
                onEdit={handleEdit}
                droppedTicketId={droppedTicketId}
              />
            ))}
          </div>

          <DragOverlay dropAnimation={null}>
            {activeTicket ? <KanbanCardPreview ticket={activeTicket} /> : null}
          </DragOverlay>
        </DndContext>
      )}

      {ticketsQuery.hasNextPage && (
        <div className="flex items-center justify-center gap-3 text-xs text-muted-foreground">
          <span>Showing {allTickets.length} issues</span>
          <Button
            variant="outline"
            size="sm"
            disabled={ticketsQuery.isFetchingNextPage}
            onClick={() => void ticketsQuery.fetchNextPage()}
          >
            {ticketsQuery.isFetchingNextPage ? "Loading…" : "Load more"}
          </Button>
        </div>
      )}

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

function BoardSkeleton({ columnCount }: { columnCount: number }) {
  const cardCounts = [3, 2, 3, 1, 2];
  return (
    <div
      role="status"
      aria-label="Loading board"
      className="flex gap-2 overflow-x-auto pb-3"
    >
      {Array.from({ length: columnCount }).map((_, colIdx) => (
        <div
          key={colIdx}
          className="flex min-h-96 min-w-74 flex-1 flex-col rounded-xl border border-border bg-secondary/45 p-2"
        >
          <div className="mb-3 flex items-center gap-2 px-1">
            <Skeleton className="size-2.5 rounded-full" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-7 rounded-full" />
            <span className="flex-1" />
            <Skeleton className="size-6 rounded-md" />
          </div>
          <div className="flex flex-col gap-3">
            {Array.from({ length: cardCounts[colIdx % cardCounts.length] }).map(
              (__, cardIdx) => (
                <div
                  key={cardIdx}
                  className="rounded-xl border border-border bg-card p-3.5 shadow-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Skeleton className="h-5 w-16 rounded-full" />
                    <Skeleton className="h-5 w-14 rounded-full" />
                  </div>
                  <Skeleton className="mt-3 h-4 w-11/12" />
                  <Skeleton className="mt-1.5 h-4 w-2/3" />
                  <Skeleton className="mt-2 h-3 w-32" />
                  <div className="mt-3 flex items-center justify-between">
                    <Skeleton className="h-6 w-20 rounded-md" />
                    <div className="flex gap-1">
                      <Skeleton className="size-6 rounded-md" />
                      <Skeleton className="size-6 rounded-md" />
                    </div>
                  </div>
                  <Skeleton className="mt-2.5 h-8 w-full rounded-lg" />
                </div>
              ),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

const SwimlaneColumn = memo(function SwimlaneColumn({
  col,
  items,
  activeProjectId,
  projectMap,
  canDragForProject,
  canDeleteForProject,
  onUpdate,
  onDelete,
  onEdit,
  droppedTicketId,
}: {
  col: ProjectStatus;
  items: Ticket[];
  activeProjectId: number | null;
  projectMap: Map<number, ProjectRecord>;
  canDragForProject: (projectId: number) => boolean;
  canDeleteForProject: (projectId: number) => boolean;
  onUpdate: (id: number, patch: TicketPatch) => void;
  onDelete: (id: number) => void;
  onEdit: (ticket: Ticket) => void;
  droppedTicketId: number | null;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: `status-${col.id}` });
  const dotClass = statusDotClass(col.key);

  return (
    <section
      ref={setNodeRef}
      aria-label={col.name}
      className={cn(
        "flex min-h-96 min-w-74 flex-1 flex-col rounded-xl border border-border bg-secondary/45 p-0.75 transition-colors",
        isOver && "border-primary/50 bg-primary/5 ring-2 ring-primary/30",
      )}
    >
      <header className="mb-2 flex items-center gap-2 px-1">
        <span
          className={cn("size-2.5 shrink-0 rounded-full", dotClass)}
          aria-hidden
        />
        <h2 className="truncate text-sm font-semibold text-foreground">{col.name}</h2>
        <span className="rounded-full bg-card px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground shadow-2xs">
          {items.length}
        </span>
        <span className="flex-1" />
        <Link
          to={
            activeProjectId
              ? `/tickets/new?project_id=${activeProjectId}`
              : "/tickets/new"
          }
          aria-label={`Add issue to ${col.name}`}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
        >
          <PlusIcon className="size-4" aria-hidden />
        </Link>
      </header>

      {items.length === 0 ? (
        <div
          className={cn(
            "flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/60 px-4 py-10 text-center",
            isOver && "border-primary/50 bg-primary/5",
          )}
        >
          <p className="text-xs font-medium text-muted-foreground">No issues here yet</p>
          <Button asChild variant="outline" size="sm" className="mt-3 h-7 text-xs">
            <Link
              to={
                activeProjectId
                  ? `/tickets/new?project_id=${activeProjectId}`
                  : "/tickets/new"
              }
            >
              + Add issue
            </Link>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((ticket) => (
            <KanbanCard
              key={ticket.id}
              ticket={ticket}
              statuses={projectMap.get(ticket.project_id)?.statuses ?? EMPTY_STATUSES}
              canDrag={canDragForProject(ticket.project_id)}
              canDelete={canDeleteForProject(ticket.project_id)}
              onUpdate={onUpdate}
              onDelete={onDelete}
              onEdit={onEdit}
              dropped={droppedTicketId === ticket.id}
            />
          ))}
        </div>
      )}
    </section>
  );
});

const KanbanCard = memo(function KanbanCard({
  ticket,
  statuses,
  canDrag,
  canDelete,
  onUpdate,
  onDelete,
  onEdit,
  dropped,
}: {
  ticket: Ticket;
  statuses: ProjectStatus[];
  canDrag: boolean;
  canDelete: boolean;
  onUpdate: (id: number, patch: TicketPatch) => void;
  onDelete: (id: number) => void;
  onEdit: (ticket: Ticket) => void;
  dropped: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: ticket.id,
    disabled: !canDrag,
    data: { ticket },
  });

  return (
    <article
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-testid="ticket-card"
      className={cn(
        "group rounded-md border border-border bg-card p-3 shadow-xs [contain-intrinsic-size:auto_132px] [content-visibility:auto] hover:border-primary/30 hover:shadow-sm",
        isDragging && "opacity-40",
        dropped && "ticket-drop-highlight",
        canDrag && "cursor-grab touch-none active:cursor-grabbing",
      )}
    >
      {/* Top row: Project (left) + lightweight Priority select (right) */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <FolderIcon
            className={cn("size-3.5 shrink-0", projectFolderColor(ticket.project_id))}
            aria-hidden
          />
          <span className="truncate text-[11px] font-medium text-muted-foreground">
            {ticket.project_name}
          </span>
        </div>

        <label
          onPointerDown={(event) => event.stopPropagation()}
          className={cn(
            "relative inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium",
            priorityPillClass(ticket.priority),
          )}
        >
          <span
            className={cn("size-1.5 rounded-full", priorityDotClass(ticket.priority))}
            aria-hidden
          />
          <select
            aria-label={`Priority for #${ticket.id}`}
            value={ticket.priority}
            onChange={(e) => onUpdate(ticket.id, { priority: e.target.value })}
            className="cursor-pointer appearance-none bg-transparent pr-3.5 text-[11px] font-medium outline-none"
          >
            {(["low", "normal", "high"] as TicketPriority[]).map((p) => (
              <option key={p} value={p} className="bg-card text-card-foreground">
                {priorityLabel(p)}
              </option>
            ))}
          </select>
          <ChevronDownIcon
            className="pointer-events-none absolute right-1.5 size-3 opacity-70"
            aria-hidden
          />
        </label>
      </div>

      {/* Title + timestamp */}
      <button
        type="button"
        onClick={() => onEdit(ticket)}
        className="mt-2.5 block w-full text-left text-[15px] font-semibold leading-5 text-card-foreground line-clamp-2 hover:text-primary"
      >
        {ticket.title || ticket.description || ticket.name || `Issue #${ticket.id}`}
      </button>

      <p className="mt-1.5 text-[11px] text-muted-foreground">
        <Link
          to={`/tickets/${ticket.id}`}
          onClick={(e) => e.stopPropagation()}
          className="font-mono hover:text-primary hover:underline"
          title="Open issue in full page"
        >
          #{String(ticket.id).padStart(4, "0")}
        </Link>
        {" · "}
        {formatTimestamp(ticket.created_at)}
      </p>

      {/* Status + quick actions row */}
      <div className="mt-3 flex items-center gap-1.5 border-t border-border/70 pt-2.5">
        <div
          onPointerDown={(event) => event.stopPropagation()}
          className="relative inline-flex items-center"
        >
          <select
            aria-label={`Status for #${ticket.id}`}
            value={String(ticket.status_id)}
            onChange={(e) =>
              onUpdate(ticket.id, { status_id: Number(e.target.value) })
            }
            className="h-6 cursor-pointer appearance-none rounded-md border border-border bg-background pl-2 pr-6 text-[11px] font-medium text-card-foreground outline-none hover:border-ring/60"
          >
            {statuses.map((s) => (
              <option key={s.id} value={String(s.id)} className="bg-card text-card-foreground">
                {s.name}
              </option>
            ))}
          </select>
          <ChevronDownIcon
            className="pointer-events-none absolute right-1.5 size-3 text-muted-foreground"
            aria-hidden
          />
        </div>

        <span className="flex-1" />

        <div className="flex shrink-0 items-center gap-0.5 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:focus-within:opacity-100">
          <button
            type="button"
            aria-label={`Edit issue #${ticket.id}`}
            onClick={() => onEdit(ticket)}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <PencilIcon className="size-3.5" aria-hidden />
          </button>
          <button
            type="button"
            aria-label={`Delete issue #${ticket.id}`}
            disabled={!canDelete}
            title={
              canDelete ? "Delete issue" : "Only project owners can delete issues"
            }
            onClick={() => onDelete(ticket.id)}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-alert-soft hover:text-alert-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2Icon className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>

    </article>
  );
});

function KanbanCardPreview({ ticket }: { ticket: Ticket }) {
  return (
    <div className="w-74 rotate-1 cursor-grabbing rounded-md border border-primary/40 bg-card p-3 shadow-xl ring-2 ring-primary/20">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex max-w-[60%] items-center truncate rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] font-medium text-card-foreground">
          {ticket.kind_name}
        </span>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
            priorityPillClass(ticket.priority),
          )}
        >
          <span
            className={cn("size-1.5 rounded-full", priorityDotClass(ticket.priority))}
            aria-hidden
          />
          {priorityLabel(ticket.priority)}
        </span>
      </div>
      <p className="mt-3 line-clamp-2 text-sm font-semibold leading-snug text-card-foreground">
        {ticket.title || ticket.description || ticket.name || `Issue #${ticket.id}`}
      </p>
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        <span className="font-mono">#{String(ticket.id).padStart(4, "0")}</span>
        {" · "}
        {formatTimestamp(ticket.created_at)}
      </p>
      <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-border/70 bg-background/80 px-2.5 py-2 text-xs font-medium text-card-foreground">
        <FolderIcon
          className={cn("size-3.5 shrink-0", projectFolderColor(ticket.project_id))}
          aria-hidden
        />
        <span className="truncate">{ticket.project_name}</span>
      </div>
    </div>
  );
}

function statusDotClass(statusKey: string) {
  const k = statusKey.toLowerCase();
  if (k === "done") return "bg-done-500";
  if (k === "in_progress") return "bg-primary";
  if (k === "review" || k === "qa_watch" || k === "taste_test") return "bg-warn-fg";
  if (k === "rejected") return "bg-destructive";
  return "bg-muted-foreground/60";
}

function priorityPillClass(priority: string) {
  switch (priority) {
    case "high":
      return "bg-alert-soft text-alert-400";
    case "normal":
      return "bg-warn-soft text-warn-fg";
    case "low":
      return "bg-done-soft text-done-400";
    default:
      return "bg-secondary text-secondary-foreground";
  }
}

function priorityDotClass(priority: string) {
  switch (priority) {
    case "high":
      return "bg-alert-500";
    case "normal":
      return "bg-warn-fg";
    case "low":
      return "bg-done-500";
    default:
      return "bg-muted-foreground";
  }
}

const FOLDER_COLORS = [
  "text-emerald-500",
  "text-sky-500",
  "text-violet-500",
  "text-amber-500",
  "text-rose-500",
  "text-indigo-500",
  "text-teal-500",
];

function projectFolderColor(projectId: number) {
  return FOLDER_COLORS[Math.abs(projectId) % FOLDER_COLORS.length];
}

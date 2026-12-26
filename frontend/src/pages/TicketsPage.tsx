import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CircleDashedIcon,
  Columns3Icon,
  ListIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { TicketEditDialog } from "@/components/TicketEditDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  ProjectRecord,
  ProjectStatus,
  Ticket,
  TicketPatch,
  TicketPriority,
} from "@/types";

export function TicketsPage({
  secret,
  projects,
}: {
  secret: string;
  projects: ProjectRecord[];
}) {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const projectParam = params.get("project_id");
  const activeProjectId = projectParam ? Number(projectParam) : null;
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  const [editing, setEditing] = useState<Ticket | null>(null);

  const ticketsQuery = useQuery({
    queryKey: ["tickets", activeProjectId, null, secret],
    queryFn: () => api.listTickets({ project_id: activeProjectId }),
    enabled: secret !== "",
  });

  const allTickets = useMemo(() => ticketsQuery.data ?? [], [ticketsQuery.data]);

  // Automatic swimlane columns ordered by weight ASC.
  const columns = useMemo<ProjectStatus[]>(() => {
    if (activeProject) return activeProject.statuses;
    const map = new Map<number, ProjectStatus>();
    for (const project of projects) {
      for (const s of project.statuses) {
        const existing = map.get(s.id);
        if (!existing || s.weight < existing.weight) {
          map.set(s.id, s);
        }
      }
    }
    return [...map.values()].sort((a, b) => a.weight - b.weight || a.id - b.id);
  }, [activeProject, projects]);

  const updateTicket = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: TicketPatch }) =>
      api.updateTicket(id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: ["tickets"] });
      const snap = qc.getQueriesData<Ticket[]>({ queryKey: ["tickets"] });
      const nextProject =
        patch.project_id != null
          ? projects.find((p) => p.id === patch.project_id)
          : undefined;
      for (const [key, data] of snap) {
        if (!data) continue;
        qc.setQueryData<Ticket[]>(
          key,
          data.map((t) => {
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
          }),
        );
      }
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
      const snap = qc.getQueriesData<Ticket[]>({ queryKey: ["tickets"] });
      qc.setQueriesData<Ticket[]>({ queryKey: ["tickets"] }, (prev) =>
        prev ? prev.filter((t) => t.id !== id) : prev,
      );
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

  const issuesHref = activeProjectId
    ? `/issues?project_id=${activeProjectId}`
    : "/issues";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="Issue views"
            className="flex items-center gap-1 rounded-lg border border-ink-800 bg-ink-900 p-1"
          >
            <Link
              to={activeProjectId ? `/tickets?project_id=${activeProjectId}` : "/tickets"}
              role="tab"
              aria-selected="true"
              className="inline-flex items-center gap-1.5 rounded-md bg-ink-100 px-3 py-1.5 text-xs font-medium text-ink-900"
            >
              <Columns3Icon className="size-3.5" aria-hidden />
              Board
            </Link>
            <Link
              to={issuesHref}
              role="tab"
              aria-selected="false"
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-ink-300 transition-colors hover:bg-ink-850 hover:text-ink-100"
            >
              <ListIcon className="size-3.5" aria-hidden />
              All Issues
            </Link>
          </div>
          {activeProject && (
            <Badge variant="primary" className="ml-1">
              {activeProject.name}
            </Badge>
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

      {ticketsQuery.isLoading ? (
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-64 animate-pulse rounded-xl border border-ink-800 bg-ink-850"
            />
          ))}
        </div>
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
        <div className="flex gap-4 overflow-x-auto pb-2" data-testid="kanban-board">
          {columns.map((col) => {
            const items = allTickets.filter((t) => t.status_id === col.id);
            return (
              <section
                key={col.id}
                aria-label={col.name}
                className="flex min-h-[24rem] w-72 shrink-0 flex-col rounded-xl border border-ink-800 bg-ink-850/75 p-3 lg:flex-1"
              >
                <header className="mb-3 flex items-center gap-2 px-1">
                  <CircleDashedIcon className="size-4 text-ink-400" aria-hidden />
                  <h2 className="text-sm font-semibold text-ink-100">{col.name}</h2>
                  <span className="font-mono text-xs text-ink-400">{items.length}</span>
                  <span className="flex-1" />
                  <Link
                    to={
                      activeProjectId
                        ? `/tickets/new?project_id=${activeProjectId}`
                        : "/tickets/new"
                    }
                    aria-label={`Add issue to ${col.name}`}
                    className="flex size-6 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-ink-800 hover:text-ink-100"
                  >
                    <PlusIcon className="size-3.5" aria-hidden />
                  </Link>
                </header>

                {items.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-ink-700/80 bg-ink-900/60 px-4 py-10 text-center">
                    <p className="text-xs font-medium text-ink-400">
                      No issues here yet
                    </p>
                    <Button asChild variant="outline" size="sm" className="mt-3 h-7 text-xs">
                      <Link to="/tickets/new">+ Add issue</Link>
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {items.map((ticket) => {
                      const projectStatuses =
                        projects.find((p) => p.id === ticket.project_id)?.statuses ??
                        [];
                      return (
                        <KanbanCard
                          key={ticket.id}
                          ticket={ticket}
                          statuses={projectStatuses}
                          onUpdate={(id, patch) => updateTicket.mutate({ id, patch })}
                          onDelete={(id) => deleteTicket.mutate(id)}
                          onEdit={setEditing}
                        />
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {editing && (
        <TicketEditDialog
          key={editing.id}
          ticket={editing}
          projects={projects}
          open
          onOpenChange={(o) => !o && setEditing(null)}
          onSave={(id, patch) => {
            updateTicket.mutate(
              { id, patch },
              { onSuccess: () => toast.success("Issue updated.") },
            );
          }}
        />
      )}
    </div>
  );
}

function KanbanCard({
  ticket,
  statuses,
  onUpdate,
  onDelete,
  onEdit,
}: {
  ticket: Ticket;
  statuses: ProjectStatus[];
  onUpdate: (id: number, patch: TicketPatch) => void;
  onDelete: (id: number) => void;
  onEdit: (ticket: Ticket) => void;
}) {
  const isDone = ticket.status_key.toLowerCase() === "done";

  return (
    <article
      data-testid="ticket-card"
      className="group rounded-lg border border-ink-800 bg-ink-900 p-3.5 shadow-xs transition-shadow hover:shadow-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onEdit(ticket)}
          className="text-left text-sm font-medium leading-snug text-ink-50 hover:text-signal-500"
        >
          {ticket.message || ticket.name || `Issue #${ticket.id}`}
        </button>
        <div className="flex shrink-0 items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
          <button
            type="button"
            aria-label={`Edit issue #${ticket.id}`}
            onClick={() => onEdit(ticket)}
            className="flex size-6 items-center justify-center rounded text-ink-400 hover:bg-ink-850 hover:text-ink-100"
          >
            <PencilIcon className="size-3" aria-hidden />
          </button>
          <button
            type="button"
            aria-label={`Delete issue #${ticket.id}`}
            disabled={!isDone}
            title={!isDone ? "Mark issue as Done before deleting" : "Delete issue"}
            onClick={() => onDelete(ticket.id)}
            className="flex size-6 items-center justify-center rounded text-ink-400 hover:bg-alert-soft hover:text-alert-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2Icon className="size-3" aria-hidden />
          </button>
        </div>
      </div>

      <p className="mt-1.5 text-[11px] text-ink-400">
        <span className="font-mono">#{String(ticket.id).padStart(4, "0")}</span>
        {" · "}
        {formatTimestamp(ticket.created_at)}
        {" · "}
        <span className="text-ink-300">{ticket.project_name}</span>
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-ink-800/70 pt-2.5">
        <Select
          value={ticket.priority}
          onValueChange={(v) => onUpdate(ticket.id, { priority: v })}
        >
          <SelectTrigger
            aria-label={`Priority for #${ticket.id}`}
            className={cn(
              "h-6 w-auto gap-1 border-0 px-2 text-[11px] font-medium",
              priorityPillClass(ticket.priority),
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

        <Badge className="text-[11px]">{ticket.kind_name}</Badge>

        <span className="flex-1" />

        <Select
          value={String(ticket.status_id)}
          onValueChange={(v) => onUpdate(ticket.id, { status_id: Number(v) })}
        >
          <SelectTrigger
            aria-label={`Status for #${ticket.id}`}
            className="h-6 w-auto gap-1 border-ink-800 bg-ink-850 px-2 text-[11px] text-ink-300"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {statuses.map((s) => (
              <SelectItem key={s.id} value={String(s.id)}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </article>
  );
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
      return "bg-ink-850 text-ink-300";
  }
}

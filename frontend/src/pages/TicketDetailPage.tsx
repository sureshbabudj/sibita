import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { IssueDetailContent } from "@/components/IssueDetailContent";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api } from "@/lib/api";
import type { AuthUser, ProjectRecord, Ticket } from "@/types";

export function TicketDetailPage({
  user,
  projects,
}: {
  user: AuthUser;
  projects: ProjectRecord[];
}) {
  const { id } = useParams();
  const ticketId = Number(id);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const cachedTicket = useMemo(() => {
    const queries = qc.getQueriesData<unknown>({ queryKey: ["tickets"] });
    for (const [, list] of queries) {
      if (!Array.isArray(list)) continue;
      const hit = (list as Ticket[]).find((t) => t.id === ticketId);
      if (hit) return hit;
    }
    return undefined;
  }, [qc, ticketId]);

  const ticketQuery = useQuery({
    queryKey: ["ticket", ticketId],
    queryFn: () => api.getTicket(ticketId),
    enabled: Number.isFinite(ticketId) && ticketId > 0,
    initialData: cachedTicket,
  });

  if (!Number.isFinite(ticketId) || ticketId <= 0) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-border bg-card p-8 text-center">
        <p className="text-sm font-medium text-foreground">Invalid issue ID.</p>
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link to="/tickets">Back to board</Link>
        </Button>
      </div>
    );
  }

  if (ticketQuery.isLoading) {
    return (
      <div
        role="status"
        aria-label="Loading issue"
        className="mx-auto max-w-6xl space-y-4"
      >
        <div className="flex items-center justify-between gap-4 border-b border-border pb-4">
          <div className="space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-7 w-72 sm:w-96" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-8 w-24 rounded-full" />
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-8 w-20" />
          </div>
        </div>
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <div className="space-y-5">
            <div className="space-y-2.5 rounded-xl border border-border bg-card p-5">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-2/3" />
            </div>
            <div className="space-y-3 rounded-xl border border-border bg-card p-5">
              <div className="flex gap-3 border-b border-border pb-2">
                <Skeleton className="h-4 w-12" />
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-16" />
              </div>
              <Skeleton className="h-24 w-full" />
              <div className="flex justify-end">
                <Skeleton className="h-8 w-28" />
              </div>
            </div>
          </div>
          <div className="space-y-4 rounded-xl border border-border bg-card p-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-3">
                <Skeleton className="h-3.5 w-20" />
                <Skeleton className="h-5 w-24 rounded-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (ticketQuery.isError || !ticketQuery.data) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-alert-500/30 bg-alert-soft p-8 text-center">
        <p className="text-sm font-medium text-alert-400">
          {ticketQuery.error instanceof ApiError
            ? ticketQuery.error.message
            : "Issue not found."}
        </p>
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link to="/tickets">Back to board</Link>
        </Button>
      </div>
    );
  }

  const ticket = ticketQuery.data;
  const canEdit =
    user.is_superadmin ||
    user.memberships.some(
      (m) =>
        m.project_id === ticket.project_id &&
        (m.role === "owner" || m.role === "editor"),
    );
  const canDelete =
    user.is_superadmin ||
    user.memberships.some(
      (m) => m.project_id === ticket.project_id && m.role === "owner",
    );

  return (
    <IssueDetailContent
      key={ticket.id}
      ticket={ticket}
      user={user}
      projects={projects}
      canEdit={canEdit}
      canDelete={canDelete}
      layout="page"
      onDeleted={() => {
        void qc.invalidateQueries({ queryKey: ["tickets"] });
        navigate(`/tickets?project_id=${ticket.project_id}`);
      }}
    />
  );
}

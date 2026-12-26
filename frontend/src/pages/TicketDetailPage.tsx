import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { IssueDetailContent } from "@/components/IssueDetailContent";
import { Button } from "@/components/ui/button";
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
    const queries = qc.getQueriesData<Ticket[]>({ queryKey: ["tickets"] });
    for (const [, list] of queries) {
      const hit = list?.find((t) => t.id === ticketId);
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
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="h-12 w-72 animate-pulse rounded-lg bg-secondary" />
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <div className="h-96 animate-pulse rounded-xl border border-border bg-card" />
          <div className="h-64 animate-pulse rounded-xl border border-border bg-card" />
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

import type {
  AppSettings,
  AuditEventView,
  AuthUser,
  CreatedInvitation,
  IngestKey,
  IngestPayload,
  IntegrationRecord,
  InvitationView,
  KindRecord,
  LocalKindInput,
  LocalStatusInput,
  MemberSearchPage,
  PreviewInvitation,
  ProjectCardsResponse,
  ProjectMember,
  ProjectRecord,
  ProjectRole,
  ProjectStatus,
  ProjectStatusInput,
  StatusRecord,
  Ticket,
  TicketPage,
  TicketAttachment,
  TicketComment,
  TicketCounts,
  TicketDetails,
  TicketPatch,
  TicketWorkLog,
  UserView,
} from "@/types";

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function send(url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, {
    credentials: "same-origin",
    ...init,
  });
  if (!res.ok) {
    let message = `${init.method ?? "GET"} ${url} failed`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // Non-JSON error body; keep fallback message.
    }
    throw new ApiError(message, res.status);
  }
  return res;
}

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await send(url, init);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const jsonHeaders = () => ({ "Content-Type": "application/json" });

export interface TicketListParams {
  project_id?: number | null;
  kind_id?: number | null;
  status_id?: number | null;
  priority?: string | null;
  assignee_id?: number | null;
  q?: string;
  limit?: number;
  sort?: "priority" | "newest" | "oldest" | "project";
  view?: "triage" | null;
  cursor?: string | null;
}

function ticketQuery(params: TicketListParams): URLSearchParams {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== "") q.set(key, String(value));
  }
  return q;
}

export const api = {
  // --- Auth ---
  me(): Promise<AuthUser> {
    return request<AuthUser>("/api/auth/me");
  },

  updateMe(patch: { username?: string; email?: string }): Promise<AuthUser> {
    return request<AuthUser>("/api/auth/me", {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteMe(currentPassword: string): Promise<void> {
    return request<void>("/api/auth/me", {
      method: "DELETE",
      headers: jsonHeaders(),
      body: JSON.stringify({ current_password: currentPassword }),
    });
  },

  login(email: string, password: string): Promise<AuthUser> {
    return request<AuthUser>("/api/auth/login", {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify({ email, password }),
    });
  },

  logout(): Promise<void> {
    return request<void>("/api/auth/logout", { method: "POST" });
  },

  logoutAll(): Promise<void> {
    return request<void>("/api/auth/logout-all", { method: "POST" });
  },

  changePassword(currentPassword: string, newPassword: string): Promise<void> {
    return request<void>("/api/auth/password", {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    });
  },

  forgotPassword(email: string): Promise<{ message: string }> {
    return request<{ message: string }>("/api/auth/forgot-password", {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify({ email }),
    });
  },

  resetPassword(token: string, newPassword: string): Promise<void> {
    return request<void>("/api/auth/reset-password", {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify({ token, new_password: newPassword }),
    });
  },

  // --- Users & Audit (superadmin) ---
  listUsers(): Promise<UserView[]> {
    return request<UserView[]>("/api/users");
  },

  disableUser(id: number): Promise<void> {
    return request<void>(`/api/users/${id}/disable`, { method: "POST" });
  },

  enableUser(id: number): Promise<void> {
    return request<void>(`/api/users/${id}/enable`, { method: "POST" });
  },

  setSuperadmin(id: number, isSuperadmin: boolean): Promise<void> {
    return request<void>(`/api/users/${id}/superadmin`, {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify({ is_superadmin: isSuperadmin }),
    });
  },

  updateUser(id: number, patch: { username?: string; email?: string }): Promise<void> {
    return request<void>(`/api/users/${id}`, {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteUser(id: number): Promise<void> {
    return request<void>(`/api/users/${id}`, { method: "DELETE" });
  },

  listAuditEvents(limit = 100): Promise<AuditEventView[]> {
    return request<AuditEventView[]>(`/api/audit?limit=${limit}`);
  },

  // --- Members & Invitations ---
  listProjectMembers(projectId: number): Promise<ProjectMember[]> {
    return request<ProjectMember[]>(`/api/projects/${projectId}/members`);
  },

  searchProjectMembers(
    projectId: number,
    params: { q: string; limit?: number; offset?: number; signal?: AbortSignal },
  ): Promise<MemberSearchPage> {
    const qs = new URLSearchParams({
      q: params.q,
      limit: String(params.limit ?? 10),
      offset: String(params.offset ?? 0),
    });
    return request<MemberSearchPage>(
      `/api/projects/${projectId}/members/search?${qs.toString()}`,
      { signal: params.signal },
    );
  },

  addProjectMember(
    projectId: number,
    payload: { email: string; role: ProjectRole },
  ): Promise<ProjectMember> {
    return request<ProjectMember>(`/api/projects/${projectId}/members`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateProjectMemberRole(
    projectId: number,
    userId: number,
    role: ProjectRole,
  ): Promise<void> {
    return request<void>(`/api/projects/${projectId}/members/${userId}`, {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify({ role }),
    });
  },

  removeProjectMember(projectId: number, userId: number): Promise<void> {
    return request<void>(`/api/projects/${projectId}/members/${userId}`, {
      method: "DELETE",
    });
  },

  listInvitations(projectId: number): Promise<InvitationView[]> {
    return request<InvitationView[]>(`/api/projects/${projectId}/invitations`);
  },

  createInvitation(
    projectId: number,
    payload: { email: string; role: ProjectRole },
  ): Promise<CreatedInvitation> {
    return request<CreatedInvitation>(`/api/projects/${projectId}/invitations`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  revokeInvitation(projectId: number, inviteId: number): Promise<void> {
    return request<void>(`/api/projects/${projectId}/invitations/${inviteId}`, {
      method: "DELETE",
    });
  },

  previewInvitation(token: string): Promise<PreviewInvitation> {
    return request<PreviewInvitation>("/api/invitations/preview", {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify({ token }),
    });
  },

  acceptInvitation(payload: {
    token: string;
    username?: string;
    password?: string;
  }): Promise<{ project_id: number; role: ProjectRole; requires_login: boolean }> {
    return request("/api/invitations/accept", {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  // --- Tickets ---
  getTicketCounts(params: {
    project_id?: number | null;
    kind_id?: number | null;
    status_id?: number | null;
    priority?: string | null;
    assignee_id?: number | null;
    q?: string;
  }): Promise<TicketCounts> {
    const q = new URLSearchParams();
    if (params.project_id != null) q.set("project_id", String(params.project_id));
    if (params.kind_id != null) q.set("kind_id", String(params.kind_id));
    if (params.status_id != null) q.set("status_id", String(params.status_id));
    if (params.priority) q.set("priority", params.priority);
    if (params.assignee_id != null) q.set("assignee_id", String(params.assignee_id));
    if (params.q) q.set("q", params.q);
    return request<TicketCounts>(`/api/tickets/counts?${q}`);
  },

  listTickets(params: TicketListParams): Promise<Ticket[]> {
    return request<Ticket[]>(`/api/tickets?${ticketQuery(params)}`);
  },

  async listTicketPage(params: TicketListParams): Promise<TicketPage> {
    const res = await send(`/api/tickets?${ticketQuery(params)}`);
    return {
      items: (await res.json()) as Ticket[],
      next: res.headers.get("x-next-cursor"),
    };
  },

  listAssignees(projectId: number | null): Promise<{ id: number; username: string }[]> {
    const query = projectId != null ? `?project_id=${projectId}` : "";
    return request(`/api/tickets/assignees${query}`);
  },

  getTicket(id: number): Promise<Ticket> {
    return request<Ticket>(`/api/tickets/${id}`);
  },

  getTicketDetails(id: number): Promise<TicketDetails> {
    return request<TicketDetails>(`/api/tickets/${id}/details`);
  },

  createComment(id: number, body: string): Promise<TicketComment> {
    return request<TicketComment>(`/api/tickets/${id}/comments`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify({ body }),
    });
  },

  updateComment(id: number, commentId: number, body: string): Promise<TicketComment> {
    return request<TicketComment>(`/api/tickets/${id}/comments/${commentId}`, {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify({ body }),
    });
  },

  deleteComment(id: number, commentId: number): Promise<void> {
    return request<void>(`/api/tickets/${id}/comments/${commentId}`, {
      method: "DELETE",
    });
  },

  createWorkLog(id: number, payload: { minutes: number; note: string }): Promise<TicketWorkLog> {
    return request<TicketWorkLog>(`/api/tickets/${id}/work-logs`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateWorkLog(
    id: number,
    logId: number,
    payload: { minutes?: number; note?: string },
  ): Promise<TicketWorkLog> {
    return request<TicketWorkLog>(`/api/tickets/${id}/work-logs/${logId}`, {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  deleteWorkLog(id: number, logId: number): Promise<void> {
    return request<void>(`/api/tickets/${id}/work-logs/${logId}`, {
      method: "DELETE",
    });
  },

  createAttachment(
    id: number,
    payload: { name: string; url: string },
  ): Promise<TicketAttachment> {
    return request<TicketAttachment>(`/api/tickets/${id}/attachments`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  deleteAttachment(id: number, attId: number): Promise<void> {
    return request<void>(`/api/tickets/${id}/attachments/${attId}`, {
      method: "DELETE",
    });
  },

  toggleVote(id: number): Promise<{ votes_count: number; has_voted: boolean }> {
    return request(`/api/tickets/${id}/vote`, { method: "POST" });
  },

  toggleWatch(id: number): Promise<{ watchers_count: number; is_watching: boolean }> {
    return request(`/api/tickets/${id}/watch`, { method: "POST" });
  },

  createTicket(payload: {
    project_id: number;
    kind_id: number;
    title: string;
    description?: string;
    name?: string;
    email?: string;
    priority?: string;
  }): Promise<Ticket> {
    return request<Ticket>("/api/tickets", {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateTicket(id: number, patch: TicketPatch): Promise<unknown> {
    return request(`/api/tickets/${id}`, {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteTicket(id: number): Promise<void> {
    return request<void>(`/api/tickets/${id}`, { method: "DELETE" });
  },

  ingestTicket(payload: IngestPayload, ingestKey: string): Promise<unknown> {
    return request(`/ingest`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-app-key": ingestKey,
      },
      body: JSON.stringify(payload),
    });
  },

  // --- Global Settings ---
  getSettings(): Promise<AppSettings> {
    return request<AppSettings>("/api/settings");
  },

  updateSettings(settings: AppSettings): Promise<AppSettings> {
    return request<AppSettings>("/api/settings", {
      method: "PUT",
      headers: jsonHeaders(),
      body: JSON.stringify(settings),
    });
  },

  // --- Integrations ---
  listGlobalIntegrations(): Promise<IntegrationRecord[]> {
    return request<IntegrationRecord[]>("/api/integrations");
  },

  updateGlobalIntegration(
    provider: string,
    patch: { enabled: boolean; mode?: string; config: Record<string, unknown> },
  ): Promise<void> {
    return request<void>(`/api/integrations/${provider}`, {
      method: "PUT",
      headers: jsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  listIngestKeys(projectId: number): Promise<IngestKey[]> {
    return request<IngestKey[]>(`/api/projects/${projectId}/ingest-keys`);
  },

  createIngestKey(projectId: number): Promise<void> {
    return request<void>(`/api/projects/${projectId}/ingest-keys`, { method: "POST" });
  },

  revokeIngestKey(projectId: number, keyId: number): Promise<void> {
    return request<void>(`/api/projects/${projectId}/ingest-keys/${keyId}`, {
      method: "DELETE",
    });
  },

  listProjectIntegrations(projectId: number): Promise<IntegrationRecord[]> {
    return request<IntegrationRecord[]>(
      `/api/projects/${projectId}/integrations`,
    );
  },

  updateProjectIntegration(
    projectId: number,
    provider: string,
    patch: { enabled: boolean; mode: string; config: Record<string, unknown> },
  ): Promise<void> {
    return request<void>(
      `/api/projects/${projectId}/integrations/${provider}`,
      {
        method: "PUT",
        headers: jsonHeaders(),
        body: JSON.stringify(patch),
      },
    );
  },

  testProjectIntegration(
    projectId: number,
    provider: string,
    patch: { enabled: boolean; mode: string; config: Record<string, unknown> },
  ): Promise<void> {
    return request<void>(
      `/api/projects/${projectId}/integrations/${provider}/test`,
      {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify(patch),
      },
    );
  },

  // --- Projects ---
  listProjects(): Promise<ProjectRecord[]> {
    return request<ProjectRecord[]>("/api/projects");
  },

  listProjectCards(params: {
    limit?: number;
    offset?: number;
    q?: string;
    recentIds?: number[];
  }): Promise<ProjectCardsResponse> {
    const qs = new URLSearchParams();
    if (params.limit != null) qs.set("limit", String(params.limit));
    if (params.offset != null) qs.set("offset", String(params.offset));
    if (params.q?.trim()) qs.set("q", params.q.trim());
    if (params.recentIds && params.recentIds.length > 0) {
      qs.set("recent_ids", params.recentIds.slice(0, 100).join(","));
    }
    return request<ProjectCardsResponse>(`/api/projects/cards?${qs.toString()}`);
  },

  createProject(payload: {
    name: string;
    global_kind_ids: number[];
    local_kinds: LocalKindInput[];
    statuses?: ProjectStatusInput[];
    local_statuses?: LocalStatusInput[];
  }): Promise<ProjectRecord> {
    return request<ProjectRecord>("/api/projects", {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateProject(
    id: number,
    patch: {
      name?: string;
      global_kind_ids?: number[];
      statuses?: ProjectStatusInput[];
    },
  ): Promise<ProjectRecord> {
    return request<ProjectRecord>(`/api/projects/${id}`, {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteProject(id: number): Promise<void> {
    return request<void>(`/api/projects/${id}`, { method: "DELETE" });
  },

  // --- Statuses ---
  listStatuses(): Promise<StatusRecord[]> {
    return request<StatusRecord[]>("/api/statuses");
  },

  createGlobalStatus(payload: {
    name: string;
    key: string;
    default_weight: number;
  }): Promise<StatusRecord> {
    return request<StatusRecord>("/api/statuses", {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateGlobalStatus(
    id: number,
    patch: { name?: string; key?: string; default_weight?: number },
  ): Promise<StatusRecord> {
    return request<StatusRecord>(`/api/statuses/${id}`, {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteGlobalStatus(id: number): Promise<void> {
    return request<void>(`/api/statuses/${id}`, { method: "DELETE" });
  },

  createProjectStatus(
    projectId: number,
    payload: { name: string; key: string; weight: number },
  ): Promise<ProjectStatus> {
    return request<ProjectStatus>(`/api/projects/${projectId}/statuses`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateProjectStatus(
    projectId: number,
    statusId: number,
    patch: { name?: string; key?: string; weight?: number },
  ): Promise<ProjectStatus> {
    return request<ProjectStatus>(`/api/projects/${projectId}/statuses/${statusId}`, {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteProjectStatus(projectId: number, statusId: number): Promise<void> {
    return request<void>(`/api/projects/${projectId}/statuses/${statusId}`, {
      method: "DELETE",
    });
  },

  updateProjectStatuses(
    projectId: number,
    statuses: ProjectStatusInput[],
  ): Promise<ProjectStatus[]> {
    return request<ProjectStatus[]>(`/api/projects/${projectId}/statuses`, {
      method: "PUT",
      headers: jsonHeaders(),
      body: JSON.stringify({ statuses }),
    });
  },

  // --- Kinds ---
  listGlobalKinds(): Promise<KindRecord[]> {
    return request<KindRecord[]>("/api/kinds");
  },

  createGlobalKind(payload: { name: string; key: string }): Promise<KindRecord> {
    return request<KindRecord>("/api/kinds", {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateGlobalKind(
    id: number,
    patch: { name?: string; key?: string },
  ): Promise<KindRecord> {
    return request<KindRecord>(`/api/kinds/${id}`, {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteGlobalKind(id: number): Promise<void> {
    return request<void>(`/api/kinds/${id}`, { method: "DELETE" });
  },

  createProjectKind(
    projectId: number,
    payload: { name: string; key: string },
  ): Promise<KindRecord> {
    return request<KindRecord>(`/api/projects/${projectId}/kinds`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateProjectKind(
    projectId: number,
    kindId: number,
    patch: { name?: string; key?: string },
  ): Promise<KindRecord> {
    return request<KindRecord>(`/api/projects/${projectId}/kinds/${kindId}`, {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteProjectKind(projectId: number, kindId: number): Promise<void> {
    return request<void>(`/api/projects/${projectId}/kinds/${kindId}`, {
      method: "DELETE",
    });
  },
};

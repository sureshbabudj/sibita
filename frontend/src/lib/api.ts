import type {
  AuditEventView,
  AuthUser,
  CreatedInvitation,
  IngestPayload,
  InvitationView,
  KindRecord,
  LocalKindInput,
  LocalStatusInput,
  PreviewInvitation,
  ProjectMember,
  ProjectRecord,
  ProjectRole,
  ProjectStatus,
  ProjectStatusInput,
  StatusRecord,
  Ticket,
  TicketPatch,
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

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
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
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const jsonHeaders = () => ({ "Content-Type": "application/json" });

export const api = {
  // --- Auth ---
  me(): Promise<AuthUser> {
    return request<AuthUser>("/api/auth/me");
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
  listTickets(params: {
    project_id?: number | null;
    kind_id?: number | null;
    status_id?: number | null;
  }): Promise<Ticket[]> {
    const q = new URLSearchParams();
    if (params.project_id != null) q.set("project_id", String(params.project_id));
    if (params.kind_id != null) q.set("kind_id", String(params.kind_id));
    if (params.status_id != null) q.set("status_id", String(params.status_id));
    return request<Ticket[]>(`/api/tickets?${q}`);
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

  // --- Projects ---
  listProjects(): Promise<ProjectRecord[]> {
    return request<ProjectRecord[]>("/api/projects");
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

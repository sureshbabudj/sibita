import type {
  AppRecord,
  AppStatus,
  AppStatusInput,
  IngestPayload,
  KindRecord,
  LocalKindInput,
  LocalStatusInput,
  StatusRecord,
  Ticket,
  TicketPatch,
} from "@/types";

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, init);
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

const secret = () => localStorage.getItem("admin_secret") ?? "";

const adminHeaders = () => ({ "x-admin-secret": secret() });
const adminJsonHeaders = () => ({
  "Content-Type": "application/json",
  "x-admin-secret": secret(),
});

export const api = {
  listTickets(params: {
    app_id?: number | null;
    kind_id?: number | null;
    status_id?: number | null;
  }): Promise<Ticket[]> {
    const q = new URLSearchParams();
    if (params.app_id != null) q.set("app_id", String(params.app_id));
    if (params.kind_id != null) q.set("kind_id", String(params.kind_id));
    if (params.status_id != null) q.set("status_id", String(params.status_id));
    return request<Ticket[]>(`/api/tickets?${q}`, { headers: adminHeaders() });
  },

  updateTicket(id: number, patch: TicketPatch): Promise<unknown> {
    return request(`/api/tickets/${id}`, {
      method: "PATCH",
      headers: adminJsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteTicket(id: number): Promise<void> {
    return request<void>(`/api/tickets/${id}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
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

  listApps(): Promise<AppRecord[]> {
    return request<AppRecord[]>("/api/apps", { headers: adminHeaders() });
  },

  createApp(payload: {
    name: string;
    global_kind_ids: number[];
    local_kinds: LocalKindInput[];
    statuses?: AppStatusInput[];
    local_statuses?: LocalStatusInput[];
  }): Promise<AppRecord> {
    return request<AppRecord>("/api/apps", {
      method: "POST",
      headers: adminJsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateApp(
    id: number,
    patch: {
      name?: string;
      global_kind_ids?: number[];
      statuses?: AppStatusInput[];
    },
  ): Promise<AppRecord> {
    return request<AppRecord>(`/api/apps/${id}`, {
      method: "PATCH",
      headers: adminJsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteApp(id: number): Promise<void> {
    return request<void>(`/api/apps/${id}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  },

  listStatuses(): Promise<StatusRecord[]> {
    return request<StatusRecord[]>("/api/statuses", { headers: adminHeaders() });
  },

  createGlobalStatus(payload: {
    name: string;
    key: string;
    default_weight: number;
  }): Promise<StatusRecord> {
    return request<StatusRecord>("/api/statuses", {
      method: "POST",
      headers: adminJsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateGlobalStatus(
    id: number,
    patch: { name?: string; key?: string; default_weight?: number },
  ): Promise<StatusRecord> {
    return request<StatusRecord>(`/api/statuses/${id}`, {
      method: "PATCH",
      headers: adminJsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteGlobalStatus(id: number): Promise<void> {
    return request<void>(`/api/statuses/${id}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  },

  createAppStatus(
    appId: number,
    payload: { name: string; key: string; weight: number },
  ): Promise<AppStatus> {
    return request<AppStatus>(`/api/apps/${appId}/statuses`, {
      method: "POST",
      headers: adminJsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateAppStatus(
    appId: number,
    statusId: number,
    patch: { name?: string; key?: string; weight?: number },
  ): Promise<AppStatus> {
    return request<AppStatus>(`/api/apps/${appId}/statuses/${statusId}`, {
      method: "PATCH",
      headers: adminJsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteAppStatus(appId: number, statusId: number): Promise<void> {
    return request<void>(`/api/apps/${appId}/statuses/${statusId}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  },

  updateAppStatuses(appId: number, statuses: AppStatusInput[]): Promise<AppStatus[]> {
    return request<AppStatus[]>(`/api/apps/${appId}/statuses`, {
      method: "PUT",
      headers: adminJsonHeaders(),
      body: JSON.stringify({ statuses }),
    });
  },

  listGlobalKinds(): Promise<KindRecord[]> {
    return request<KindRecord[]>("/api/kinds", { headers: adminHeaders() });
  },

  createGlobalKind(payload: { name: string; key: string }): Promise<KindRecord> {
    return request<KindRecord>("/api/kinds", {
      method: "POST",
      headers: adminJsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateGlobalKind(
    id: number,
    patch: { name?: string; key?: string },
  ): Promise<KindRecord> {
    return request<KindRecord>(`/api/kinds/${id}`, {
      method: "PATCH",
      headers: adminJsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteGlobalKind(id: number): Promise<void> {
    return request<void>(`/api/kinds/${id}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  },

  createAppKind(
    appId: number,
    payload: { name: string; key: string },
  ): Promise<KindRecord> {
    return request<KindRecord>(`/api/apps/${appId}/kinds`, {
      method: "POST",
      headers: adminJsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateAppKind(
    appId: number,
    kindId: number,
    patch: { name?: string; key?: string },
  ): Promise<KindRecord> {
    return request<KindRecord>(`/api/apps/${appId}/kinds/${kindId}`, {
      method: "PATCH",
      headers: adminJsonHeaders(),
      body: JSON.stringify(patch),
    });
  },

  deleteAppKind(appId: number, kindId: number): Promise<void> {
    return request<void>(`/api/apps/${appId}/kinds/${kindId}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  },
};

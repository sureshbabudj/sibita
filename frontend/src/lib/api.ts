import type { AppRecord, IngestPayload, KindRecord, Ticket, TicketPatch } from "@/types";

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
  // PATCH/DELETE return 200 or 204 with an empty body; only parse when present.
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Secrets are read at call time so the login gate always uses fresh values. */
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
    status?: string;
  }): Promise<Ticket[]> {
    const q = new URLSearchParams();
    if (params.app_id != null) q.set("app_id", String(params.app_id));
    if (params.kind_id != null) q.set("kind_id", String(params.kind_id));
    if (params.status) q.set("status", params.status);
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
    local_kinds: string[];
  }): Promise<AppRecord> {
    return request<AppRecord>("/api/apps", {
      method: "POST",
      headers: adminJsonHeaders(),
      body: JSON.stringify(payload),
    });
  },

  updateApp(
    id: number,
    patch: { name?: string; global_kind_ids?: number[] },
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

  listGlobalKinds(): Promise<KindRecord[]> {
    return request<KindRecord[]>("/api/kinds", { headers: adminHeaders() });
  },

  createGlobalKind(name: string): Promise<KindRecord> {
    return request<KindRecord>("/api/kinds", {
      method: "POST",
      headers: adminJsonHeaders(),
      body: JSON.stringify({ name }),
    });
  },

  updateGlobalKind(id: number, name: string): Promise<KindRecord> {
    return request<KindRecord>(`/api/kinds/${id}`, {
      method: "PATCH",
      headers: adminJsonHeaders(),
      body: JSON.stringify({ name }),
    });
  },

  deleteGlobalKind(id: number): Promise<void> {
    return request<void>(`/api/kinds/${id}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  },

  createAppKind(appId: number, name: string): Promise<KindRecord> {
    return request<KindRecord>(`/api/apps/${appId}/kinds`, {
      method: "POST",
      headers: adminJsonHeaders(),
      body: JSON.stringify({ name }),
    });
  },

  updateAppKind(appId: number, kindId: number, name: string): Promise<KindRecord> {
    return request<KindRecord>(`/api/apps/${appId}/kinds/${kindId}`, {
      method: "PATCH",
      headers: adminJsonHeaders(),
      body: JSON.stringify({ name }),
    });
  },

  deleteAppKind(appId: number, kindId: number): Promise<void> {
    return request<void>(`/api/apps/${appId}/kinds/${kindId}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  },
};

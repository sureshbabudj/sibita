import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "./api";
import type { IngestPayload } from "@/types";

function mockFetch(status: number, body?: unknown) {
  const fn = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(status === 204 ? null : JSON.stringify(body ?? {}), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}

const payload: IngestPayload = {
  project_id: 1,
  kind_id: 3,
  name: "Ada",
  email: "ada@example.com",
  message: "Crash on launch",
  website: "",
};

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api", () => {
  it("listTickets encodes filters and sends the stored admin secret", async () => {
    localStorage.setItem("admin_secret", "top-secret");
    const fetchMock = mockFetch(200, []);

    await api.listTickets({ project_id: 1, kind_id: 3, status_id: 2 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/tickets?project_id=1&kind_id=3&status_id=2");
    expect(init?.method).toBeUndefined();
    expect(init?.headers).toEqual({ "x-admin-secret": "top-secret" });
  });

  it("listTickets omits empty filters", async () => {
    const fetchMock = mockFetch(200, []);
    await api.listTickets({});
    expect(fetchMock.mock.calls[0][0]).toBe("/api/tickets?");
  });

  it("throws ApiError carrying the status and backend error message on failure", async () => {
    mockFetch(409, { error: "still referenced by existing records" });
    await expect(api.deleteProject(1)).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      message: "still referenced by existing records",
    });
  });

  it("updateTicket PATCHes JSON with the admin secret", async () => {
    localStorage.setItem("admin_secret", "s");
    const fetchMock = mockFetch(200, { ok: true });

    await api.updateTicket(7, { status_id: 4 });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/tickets/7");
    expect(init?.method).toBe("PATCH");
    expect(init?.headers).toEqual({
      "Content-Type": "application/json",
      "x-admin-secret": "s",
    });
    expect(init?.body).toBe(JSON.stringify({ status_id: 4 }));
  });

  it("updateTicket accepts a 200 with an empty body", async () => {
    localStorage.setItem("admin_secret", "s");
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(null, { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(api.updateTicket(7, { status_id: 4 })).resolves.toBeUndefined();
  });

  it("deleteTicket resolves without parsing a 204 body", async () => {
    const fetchMock = mockFetch(204);
    await expect(api.deleteTicket(9)).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][1]?.method).toBe("DELETE");
  });

  it("ingestTicket sends the ingest key and ID-based payload", async () => {
    const fetchMock = mockFetch(201, {});

    await api.ingestTicket(payload, "ingest-key");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/ingest");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({
      "Content-Type": "application/json",
      "x-app-key": "ingest-key",
    });
    expect(JSON.parse(String(init?.body))).toEqual(payload);
  });

  it("manages projects, kinds, and statuses via admin routes", async () => {
    localStorage.setItem("admin_secret", "s");
    const fetchMock = mockFetch(201, { id: 1 });

    await api.createProject({
      name: "FitTrack",
      global_kind_ids: [1, 3],
      local_kinds: [{ name: "Billing", key: "billing" }],
      statuses: [{ status_id: 1, weight: 0 }],
    });
    await api.createProjectKind(1, { name: "Crash", key: "crash" });
    await api.createGlobalKind({ name: "Billing", key: "billing" });
    await api.updateProjectStatuses(1, [{ status_id: 1, weight: 0 }]);

    expect(fetchMock.mock.calls[0][0]).toBe("/api/projects");
    expect(fetchMock.mock.calls[1][0]).toBe("/api/projects/1/kinds");
    expect(fetchMock.mock.calls[2][0]).toBe("/api/kinds");
    expect(fetchMock.mock.calls[3][0]).toBe("/api/projects/1/statuses");
    expect(fetchMock.mock.calls[3][1]?.method).toBe("PUT");
  });

  it("surfaces a 429 ingest rejection as ApiError", async () => {
    mockFetch(429);
    const error = await api.ingestTicket(payload, "k").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(429);
  });
});

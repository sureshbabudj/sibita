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
  app_id: 1,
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

    await api.listTickets({ app_id: 1, kind_id: 3, status: "new" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/tickets?app_id=1&kind_id=3&status=new");
    expect(init?.method).toBeUndefined();
    expect(init?.headers).toEqual({ "x-admin-secret": "top-secret" });
  });

  it("listTickets omits empty filters", async () => {
    const fetchMock = mockFetch(200, []);
    await api.listTickets({});
    expect(fetchMock.mock.calls[0][0]).toBe("/api/tickets?");
  });

  it("throws ApiError carrying the status and backend error message on failure", async () => {
    mockFetch(409, { error: "still referenced by existing tickets" });
    await expect(api.deleteApp(1)).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      message: "still referenced by existing tickets",
    });
  });

  it("updateTicket PATCHes JSON with the admin secret", async () => {
    localStorage.setItem("admin_secret", "s");
    const fetchMock = mockFetch(200, { ok: true });

    await api.updateTicket(7, { status: "done" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/tickets/7");
    expect(init?.method).toBe("PATCH");
    expect(init?.headers).toEqual({
      "Content-Type": "application/json",
      "x-admin-secret": "s",
    });
    expect(init?.body).toBe(JSON.stringify({ status: "done" }));
  });

  it("updateTicket accepts a 200 with an empty body", async () => {
    localStorage.setItem("admin_secret", "s");
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(null, { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(api.updateTicket(7, { status: "done" })).resolves.toBeUndefined();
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

  it("manages apps and kinds via admin routes", async () => {
    localStorage.setItem("admin_secret", "s");
    const fetchMock = mockFetch(201, { id: 1 });

    await api.createApp({
      name: "FitTrack",
      global_kind_ids: [1, 3],
      local_kinds: ["billing"],
    });
    await api.createAppKind(1, "crash");
    await api.createGlobalKind("billing");

    expect(fetchMock.mock.calls[0][0]).toBe("/api/apps");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      name: "FitTrack",
      global_kind_ids: [1, 3],
      local_kinds: ["billing"],
    });
    expect(fetchMock.mock.calls[1][0]).toBe("/api/apps/1/kinds");
    expect(fetchMock.mock.calls[2][0]).toBe("/api/kinds");
  });

  it("surfaces a 429 ingest rejection as ApiError", async () => {
    mockFetch(429);
    const error = await api.ingestTicket(payload, "k").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(429);
  });
});

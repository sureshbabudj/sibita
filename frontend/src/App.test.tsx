import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { AppRecord, KindRecord, Ticket } from "@/types";

const globalKinds: KindRecord[] = [
  {
    id: 1,
    app_id: null,
    name: "bug",
    scope: "global",
    created_at: "2026-03-01 00:00:00",
  },
  {
    id: 2,
    app_id: null,
    name: "feedback",
    scope: "global",
    created_at: "2026-03-01 00:00:00",
  },
];

const apps: AppRecord[] = [
  {
    id: 1,
    name: "FitTrack",
    global_kind_ids: [1, 2],
    kinds: globalKinds,
    created_at: "2026-03-01 00:00:00",
  },
  {
    id: 2,
    name: "MealLoop",
    global_kind_ids: [],
    kinds: [
      {
        id: 10,
        app_id: 2,
        name: "recipe_bug",
        scope: "app",
        created_at: "2026-03-01 00:00:00",
      },
    ],
    created_at: "2026-03-01 00:00:00",
  },
  {
    id: 3,
    name: "ZeroTickets",
    global_kind_ids: [1],
    kinds: [globalKinds[0]],
    created_at: "2026-03-01 00:00:00",
  },
];

const tickets: Ticket[] = [
  {
    id: 7,
    app_id: 1,
    app_name: "FitTrack",
    kind_id: 1,
    kind_name: "bug",
    name: "Ada Lovelace",
    email: "ada@example.com",
    message: "Crash on launch",
    status: "new",
    priority: "high",
    created_at: "2026-03-05 08:07:09",
  },
  {
    id: 8,
    app_id: 2,
    app_name: "MealLoop",
    kind_id: 10,
    kind_name: "recipe_bug",
    name: "Grace Hopper",
    email: "",
    message: "Love the meal plans",
    status: "in_progress",
    priority: "normal",
    created_at: "2026-03-04 10:00:00",
  },
];

function mockFetch(status = 200, ticketBody: Ticket[] = tickets) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";

    if (status !== 200) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.pathname === "/api/apps" && method === "GET") {
      return new Response(JSON.stringify(apps), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.pathname === "/api/apps" && method === "POST") {
      const body = JSON.parse(String(init?.body)) as {
        name: string;
        global_kind_ids: number[];
      };
      return new Response(
        JSON.stringify({
          id: 99,
          name: body.name,
          global_kind_ids: body.global_kind_ids,
          kinds: [],
          created_at: "2026-03-01 00:00:00",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.pathname === "/api/kinds" && method === "GET") {
      return new Response(JSON.stringify(globalKinds), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.pathname === "/api/kinds" && method === "POST") {
      return new Response(
        JSON.stringify({
          id: 101,
          app_id: null,
          name: "feature",
          scope: "global",
          created_at: "2026-03-01 00:00:00",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.pathname === "/ingest" && method === "POST") {
      return new Response(null, { status: 201 });
    }
    const params = url.searchParams;
    const filtered = ticketBody.filter(
      (t) =>
        (!params.get("app_id") || String(t.app_id) === params.get("app_id")) &&
        (!params.get("status") || t.status === params.get("status")),
    );
    return new Response(JSON.stringify(filtered), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("App workspace", () => {
  it("gates the workspace until the admin secret is saved, then renders the Kanban board and sidebar", async () => {
    const fetchMock = mockFetch(200);
    const user = userEvent.setup();
    render(<App initialEntries={["/tickets"]} />);

    const unlock = screen.getByRole("button", { name: /unlock board/i });
    expect(unlock).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/admin secret/i), "test-secret");
    await user.click(unlock);

    expect(localStorage.getItem("admin_secret")).toBe("test-secret");

    const board = await screen.findByTestId("kanban-board");
    const todoCol = within(board).getByRole("region", { name: "To do" });
    const inProgressCol = within(board).getByRole("region", { name: "In Progress" });
    const doneCol = within(board).getByRole("region", { name: "Done" });

    expect(await within(todoCol).findByText("Crash on launch")).toBeInTheDocument();
    expect(within(inProgressCol).getByText("Love the meal plans")).toBeInTheDocument();
    expect(within(doneCol).getByText("No issues here yet")).toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: "Primary" });
    expect(within(nav).getByRole("link", { name: /^board$/i })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: /all issues/i })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: /^apps/i })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: /^kinds/i })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: /zerotickets/i })).toBeInTheDocument();
  });

  it("toggles between light and dark theme", async () => {
    localStorage.setItem("admin_secret", "test-secret");
    mockFetch(200);
    const user = userEvent.setup();
    render(<App initialEntries={["/tickets"]} />);

    await screen.findByTestId("kanban-board");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    await user.click(screen.getByRole("button", { name: /switch to dark theme/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem("sibita_theme")).toBe("dark");

    await user.click(screen.getByRole("button", { name: /switch to light theme/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("supports global search via the header trigger", async () => {
    localStorage.setItem("admin_secret", "test-secret");
    mockFetch(200);
    const user = userEvent.setup();
    render(<App initialEntries={["/tickets"]} />);

    await screen.findByTestId("kanban-board");
    await user.click(screen.getByRole("button", { name: /search/i }));

    const input = await screen.findByRole("searchbox", { name: "Global search" });
    await user.type(input, "meal");
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Love the meal plans")).toBeInTheDocument();
    expect(within(dialog).queryByText("Crash on launch")).not.toBeInTheDocument();
  });

  it("renders the All Issues table with Jira-style text and popover filters", async () => {
    localStorage.setItem("admin_secret", "test-secret");
    mockFetch(200);
    const user = userEvent.setup();
    render(<App initialEntries={["/issues"]} />);

    expect(await screen.findByText("Crash on launch")).toBeInTheDocument();
    expect(screen.getByText("Love the meal plans")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Filter issues"), "crash");
    expect(screen.getByText("Crash on launch")).toBeInTheDocument();
    expect(screen.queryByText("Love the meal plans")).not.toBeInTheDocument();
  });

  it("enforces at least 1 kind and supports select-all/deselect-all when creating an app", async () => {
    localStorage.setItem("admin_secret", "test-secret");
    const fetchMock = mockFetch(200);
    const user = userEvent.setup();
    render(<App initialEntries={["/apps/new"]} />);

    await user.type(await screen.findByLabelText(/app name/i), "BillingApp");
    await user.click(screen.getByRole("button", { name: /^next$/i }));

    const nextBtn = screen.getByRole("button", { name: /^next$/i });
    expect(nextBtn).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /^select all$/i }));
    expect(nextBtn).toBeEnabled();
    await user.click(screen.getByRole("button", { name: /^deselect all$/i }));
    expect(nextBtn).toBeDisabled();

    await user.click(screen.getByRole("checkbox", { name: /^bug$/i }));
    await user.type(screen.getByLabelText(/app-specific kinds/i), "billing");
    await user.click(screen.getByRole("button", { name: /^add$/i }));
    await user.click(nextBtn);

    await user.click(screen.getByRole("button", { name: /create app/i }));

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([input, init]) =>
            String(input) === "/api/apps" && init?.method === "POST",
        ),
      ).toBe(true),
    );
    const postCall = fetchMock.mock.calls.find(
      ([input, init]) => String(input) === "/api/apps" && init?.method === "POST",
    );
    expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({
      name: "BillingApp",
      global_kind_ids: [1],
      local_kinds: ["billing"],
    });
    expect(await screen.findByRole("heading", { name: "Apps", level: 2 })).toBeInTheDocument();
  });

  it("shows the rejected-secret notice when the API answers 401", async () => {
    localStorage.setItem("admin_secret", "wrong");
    mockFetch(401);
    render(<App initialEntries={["/tickets"]} />);

    expect(await screen.findByText(/that secret was rejected/i)).toBeInTheDocument();
  });
});

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { AuthUser, KindRecord, ProjectRecord, StatusRecord, Ticket } from "@/types";

const adminUser: AuthUser = {
  id: 1,
  email: "admin@example.com",
  username: "admin",
  is_superadmin: true,
  memberships: [{ project_id: 1, project_name: "FitTrack", role: "owner" }],
};

const globalStatuses: StatusRecord[] = [
  { id: 1, project_id: null, name: "New", key: "new", default_weight: 0, scope: "global" },
  {
    id: 2,
    project_id: null,
    name: "In Progress",
    key: "in_progress",
    default_weight: 1,
    scope: "global",
  },
  {
    id: 3,
    project_id: null,
    name: "Review",
    key: "review",
    default_weight: 1,
    scope: "global",
  },
  { id: 4, project_id: null, name: "Done", key: "done", default_weight: 3, scope: "global" },
];

const globalKinds: KindRecord[] = [
  {
    id: 1,
    project_id: null,
    name: "Bug",
    key: "bug",
    scope: "global",
    created_at: "2026-03-01 00:00:00",
  },
  {
    id: 2,
    project_id: null,
    name: "Feature Request",
    key: "feature",
    scope: "global",
    created_at: "2026-03-01 00:00:00",
  },
];

const projects: ProjectRecord[] = [
  {
    id: 1,
    name: "FitTrack",
    global_kind_ids: [1, 2],
    kinds: globalKinds,
    statuses: [
      { id: 1, project_id: null, name: "New", key: "new", weight: 0, scope: "global" },
      {
        id: 2,
        project_id: null,
        name: "In Progress",
        key: "in_progress",
        weight: 1,
        scope: "global",
      },
      { id: 4, project_id: null, name: "Done", key: "done", weight: 3, scope: "global" },
    ],
    created_at: "2026-03-01 00:00:00",
  },
  {
    id: 2,
    name: "MealLoop",
    global_kind_ids: [],
    kinds: [
      {
        id: 10,
        project_id: 2,
        name: "Recipe Bug",
        key: "recipe_bug",
        scope: "project",
        created_at: "2026-03-01 00:00:00",
      },
    ],
    statuses: [
      { id: 1, project_id: null, name: "New", key: "new", weight: 0, scope: "global" },
      {
        id: 2,
        project_id: null,
        name: "In Progress",
        key: "in_progress",
        weight: 1,
        scope: "global",
      },
      { id: 4, project_id: null, name: "Done", key: "done", weight: 3, scope: "global" },
    ],
    created_at: "2026-03-01 00:00:00",
  },
];

const tickets: Ticket[] = [
  {
    id: 7,
    project_id: 1,
    project_name: "FitTrack",
    kind_id: 1,
    kind_name: "Bug",
    kind_key: "bug",
    status_id: 1,
    status_name: "New",
    status_key: "new",
    name: "Ada Lovelace",
    email: "ada@example.com",
    title: "Crash on launch",
    description: "",
    priority: "high",
    created_at: "2026-03-05 08:07:09",
  },
  {
    id: 8,
    project_id: 2,
    project_name: "MealLoop",
    kind_id: 10,
    kind_name: "Recipe Bug",
    kind_key: "recipe_bug",
    status_id: 2,
    status_name: "In Progress",
    status_key: "in_progress",
    name: "Grace Hopper",
    email: "",
    title: "Love the meal plans",
    description: "",
    priority: "normal",
    created_at: "2026-03-04 10:00:00",
  },
];

function mockFetch({
  authed = true,
  loginStatus = 200,
}: {
  authed?: boolean;
  loginStatus?: number;
} = {}) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";

    if (url.pathname === "/api/auth/me" && method === "GET") {
      return authed
        ? new Response(JSON.stringify(adminUser), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        : new Response(JSON.stringify({ error: "unauthorized" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
    }
    if (url.pathname === "/api/auth/login" && method === "POST") {
      return loginStatus === 200
        ? new Response(JSON.stringify(adminUser), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        : new Response(JSON.stringify({ error: "unauthorized" }), {
            status: loginStatus,
            headers: { "Content-Type": "application/json" },
          });
    }
    if (url.pathname === "/api/statuses" && method === "GET") {
      return new Response(JSON.stringify(globalStatuses), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.pathname === "/api/projects/cards" && method === "GET") {
      return new Response(
        JSON.stringify({
          items: projects.map((p) => ({
            id: p.id,
            name: p.name,
            created_at: p.created_at,
            kind_count: p.kinds.length,
            status_count: p.statuses.length,
            open_count: 1,
            done_count: 0,
            active_count: 0,
            new_count: 1,
            high_open_count: 0,
            total_tickets: 1,
            resolved_pct: 0,
            health: "triage",
            member_count: 1,
            member_samples: ["admin"],
          })),
          total: projects.length,
          has_more: false,
          portfolio: {
            total_projects: projects.length,
            on_track: 0,
            needs_triage: projects.length,
            high_priority: 0,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.pathname === "/api/projects" && method === "GET") {
      return new Response(JSON.stringify(projects), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.pathname === "/api/projects" && method === "POST") {
      const body = JSON.parse(String(init?.body)) as { name: string };
      return new Response(
        JSON.stringify({
          id: 99,
          name: body.name,
          global_kind_ids: [1],
          kinds: [],
          statuses: [],
          created_at: "2026-03-01 00:00:00",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.pathname === "/api/tickets/counts" && method === "GET") {
      return new Response(
        JSON.stringify({
          all: tickets.length,
          triage: 1,
          mine: 0,
          open_by_project: projects.map((p) => ({
            project_id: p.id,
            open: tickets.filter((t) => t.project_id === p.id).length,
          })),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (/^\/api\/tickets\/\d+$/.test(url.pathname) && (method === "PATCH" || method === "DELETE")) {
      return new Response(null, { status: method === "DELETE" ? 204 : 200 });
    }
    if (url.pathname === "/api/kinds" && method === "GET") {
      return new Response(JSON.stringify(globalKinds), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    const params = url.searchParams;
    const filtered = tickets.filter(
      (t) =>
        (!params.get("project_id") ||
          String(t.project_id) === params.get("project_id")) &&
        (!params.get("status_id") || String(t.status_id) === params.get("status_id")) &&
        (!params.get("q") ||
          `${t.title} ${t.project_name}`
            .toLowerCase()
            .includes(params.get("q")!.toLowerCase())),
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
  it("gates the workspace until login succeeds, then renders dynamic swimlanes", async () => {
    mockFetch({ authed: false, loginStatus: 200 });
    const user = userEvent.setup();
    render(<App initialEntries={["/tickets"]} />);

    const emailInput = await screen.findByLabelText(/email/i);
    await user.type(emailInput, "admin@example.com");
    await user.type(screen.getByLabelText(/password/i), "correct-horse-battery");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    const board = await screen.findByTestId("kanban-board");
    const newCol = within(board).getByRole("region", { name: "New" });
    const inProgressCol = within(board).getByRole("region", { name: "In Progress" });
    const doneCol = within(board).getByRole("region", { name: "Done" });

    expect(await within(newCol).findByText("Crash on launch")).toBeInTheDocument();
    // Only the default (first) project's issues appear on the board.
    expect(within(board).queryByText("Love the meal plans")).not.toBeInTheDocument();
    expect(within(inProgressCol).getByText("No issues here yet")).toBeInTheDocument();
    expect(within(doneCol).getByText("No issues here yet")).toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: "Primary" });
    expect(within(nav).getByRole("link", { name: /^statuses/i })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: /^team & access/i })).toBeInTheDocument();
  });

  it("toggles between light and dark theme and collapses/expands the sidebar", async () => {
    mockFetch();
    const user = userEvent.setup();
    render(<App initialEntries={["/tickets"]} />);

    await screen.findByTestId("kanban-board");
    await user.click(screen.getByRole("button", { name: /switch to dark theme/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    await user.click(screen.getByRole("button", { name: /collapse sidebar/i }));
    const expand = screen.getByRole("button", { name: /expand sidebar/i });
    expect(expand).toBeInTheDocument();
    await user.click(expand);
    expect(screen.queryByRole("button", { name: /expand sidebar/i })).not.toBeInTheDocument();
  });

  it("detects duplicate status weights live and blocks saving until resolved", async () => {
    const fetchMock = mockFetch();
    const user = userEvent.setup();
    render(<App initialEntries={["/projects/new"]} />);

    await user.type(await screen.findByLabelText(/project name/i), "WorkflowProject");
    await user.click(screen.getByRole("button", { name: /^next$/i }));

    await user.click(screen.getByRole("checkbox", { name: /bug/i }));
    await user.click(screen.getByRole("button", { name: /^next$/i }));

    const nextBtn = screen.getByRole("button", { name: /^next$/i });
    expect(nextBtn).toBeEnabled();
    await user.click(screen.getByRole("checkbox", { name: /enable review/i }));

    expect(
      screen.getByText(
        "In Progress and Review have the same weight (1). Assign different weights to control their order.",
      ),
    ).toBeInTheDocument();
    expect(nextBtn).toBeDisabled();

    const reviewWeight = screen.getByLabelText("Weight for Review");
    await user.clear(reviewWeight);
    await user.type(reviewWeight, "2");
    expect(nextBtn).toBeEnabled();

    await user.click(nextBtn);
    await user.click(screen.getByRole("button", { name: /create project/i }));

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([input, init]) =>
            String(input) === "/api/projects" && init?.method === "POST",
        ),
      ).toBe(true),
    );
    const postCall = fetchMock.mock.calls.find(
      ([input, init]) => String(input) === "/api/projects" && init?.method === "POST",
    );
    expect(JSON.parse(String(postCall?.[1]?.body))).toMatchObject({
      name: "WorkflowProject",
      global_kind_ids: [1],
      statuses: [
        { status_id: 1, weight: 0 },
        { status_id: 2, weight: 1 },
        { status_id: 4, weight: 3 },
        { status_id: 3, weight: 2 },
      ],
    });
  });

  it("opens the last used project's board when the URL names none", async () => {
    localStorage.setItem("sibita_recent_projects_1", "[2]");
    mockFetch();
    render(<App initialEntries={["/tickets"]} />);

    const board = await screen.findByTestId("kanban-board");
    expect(await within(board).findByText("Love the meal plans")).toBeInTheDocument();
    expect(within(board).queryByText("Crash on launch")).not.toBeInTheDocument();
  });

  it("supports All Issues text filtering", async () => {
    mockFetch();
    const user = userEvent.setup();
    render(<App initialEntries={["/issues"]} />);

    expect((await screen.findAllByText("Crash on launch")).length).toBeGreaterThan(0);
    await user.type(screen.getByLabelText("Filter issues"), "meal");
    // Search runs on the server after a short debounce.
    await waitFor(() =>
      expect(screen.queryAllByText("Crash on launch")).toHaveLength(0),
    );
    expect((await screen.findAllByText("Love the meal plans")).length).toBeGreaterThan(0);
  });

  it("shows a uniform error on failed login", async () => {
    mockFetch({ authed: false, loginStatus: 401 });
    const user = userEvent.setup();
    render(<App initialEntries={["/tickets"]} />);

    await user.type(await screen.findByLabelText(/email/i), "wrong@example.com");
    await user.type(screen.getByLabelText(/password/i), "bad-password");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByText(/invalid email or password/i)).toBeInTheDocument();
  });

  it("dispatches PATCH and DELETE on the board even with ticket counts cached under ['tickets']", async () => {
    const fetchMock = mockFetch();
    const user = userEvent.setup();
    render(<App initialEntries={["/tickets"]} />);

    const board = await screen.findByTestId("kanban-board");
    await within(board).findByText("Crash on launch");

    // Ensure the non-array counts query is populated under the ["tickets"] prefix.
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([input]) =>
          String(input).startsWith("/api/tickets/counts"),
        ),
      ).toBe(true),
    );

    const statusSelect = screen.getByLabelText("Status for #7");
    await user.selectOptions(statusSelect, "2");
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([input, init]) =>
            String(input) === "/api/tickets/7" && init?.method === "PATCH",
        ),
      ).toBe(true),
    );

    await user.click(screen.getByRole("button", { name: "Delete issue #7" }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([input, init]) =>
            String(input) === "/api/tickets/7" && init?.method === "DELETE",
        ),
      ).toBe(true),
    );
  });
});

import { describe, expect, it } from "vitest";
import { formatTimestamp, isOpen, openCount, parseUtc } from "./tickets";
import type { Ticket } from "@/types";

const base: Ticket = {
  id: 1,
  project_id: 10,
  project_name: "FitTrack",
  kind_id: 3,
  kind_name: "Bug",
  kind_key: "bug",
  status_id: 1,
  status_name: "New",
  status_key: "new",
  name: "Ada",
  email: "",
  title: "Sample issue",
  description: "",
  priority: "normal",
  created_at: "2026-03-05 08:07:09",
};

const make = (overrides: Partial<Ticket>): Ticket => ({ ...base, ...overrides });

describe("ticket helpers", () => {
  it("parses backend UTC timestamps with a space separator", () => {
    expect(parseUtc("2026-03-05 08:07:09")).toBe(Date.UTC(2026, 2, 5, 8, 7, 9));
  });

  it("returns null for an unparseable timestamp", () => {
    expect(parseUtc("not-a-date")).toBeNull();
  });

  it("formats timestamps in UTC so the desk reads one clock", () => {
    expect(formatTimestamp("2026-03-05 08:07:09")).toBe("Mar 5, 08:07");
  });

  it("falls back to the raw string for a bad timestamp", () => {
    expect(formatTimestamp("nope")).toBe("nope");
  });

  it("treats everything whose status_key is not done as open", () => {
    expect(isOpen(make({ status_key: "new" }))).toBe(true);
    expect(isOpen(make({ status_key: "in_progress" }))).toBe(true);
    expect(isOpen(make({ status_key: "done", status_name: "Completed" }))).toBe(false);
  });

  it("counts open tickets globally and per project ID", () => {
    const tickets = [
      make({ id: 1, project_id: 10, status_key: "new" }),
      make({ id: 2, project_id: 10, status_key: "done" }),
      make({
        id: 3,
        project_id: 20,
        project_name: "MealLoop",
        status_key: "in_progress",
      }),
    ];
    expect(openCount(tickets)).toBe(2);
    expect(openCount(tickets, 10)).toBe(1);
    expect(openCount(tickets, 99)).toBe(0);
  });
});

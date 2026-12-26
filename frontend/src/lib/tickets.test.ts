import { describe, expect, it } from "vitest";
import { formatTimestamp, isOpen, openCount, parseUtc } from "./tickets";
import type { Ticket } from "@/types";

const base: Ticket = {
  id: 1,
  app_id: 10,
  app_name: "FitTrack",
  kind_id: 3,
  kind_name: "bug",
  name: "Ada",
  email: "",
  message: "",
  status: "new",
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

  it("treats everything but done as open", () => {
    expect(isOpen(make({ status: "new" }))).toBe(true);
    expect(isOpen(make({ status: "in_progress" }))).toBe(true);
    expect(isOpen(make({ status: "done" }))).toBe(false);
  });

  it("counts open tickets globally and per app ID", () => {
    const tickets = [
      make({ id: 1, app_id: 10, status: "new" }),
      make({ id: 2, app_id: 10, status: "done" }),
      make({ id: 3, app_id: 20, app_name: "MealLoop", status: "in_progress" }),
    ];
    expect(openCount(tickets)).toBe(2);
    expect(openCount(tickets, 10)).toBe(1);
    expect(openCount(tickets, 99)).toBe(0);
  });
});

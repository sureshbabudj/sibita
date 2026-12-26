import type { Ticket } from "@/types";

/** Open signal = anything whose status key is not `done`. */
export function isOpen(t: Ticket): boolean {
  return t.status_key.toLowerCase() !== "done";
}

/** Open count for one project ID, or for all projects when omitted. */
export function openCount(tickets: Ticket[], projectId?: number | null): number {
  return tickets.filter(
    (t) => isOpen(t) && (projectId == null || t.project_id === projectId),
  ).length;
}

/** Backend emits SQLite UTC "YYYY-MM-DD HH:MM:SS" strings. */
export function parseUtc(createdAt: string): number | null {
  const ms = Date.parse(createdAt.replace(" ", "T") + "Z");
  return Number.isNaN(ms) ? null : ms;
}

export function formatTimestamp(createdAt: string): string {
  const ms = parseUtc(createdAt);
  if (ms === null) return createdAt;
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });
}

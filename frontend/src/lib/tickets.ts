import type { Ticket } from "@/types";

/** Open signal = anything whose status key is not `done`. */
export function isOpen(t: Ticket): boolean {
  return t.status_key.toLowerCase() !== "done";
}

/** Open count for one app ID, or for all apps when omitted. */
export function openCount(tickets: Ticket[], appId?: number | null): number {
  return tickets.filter((t) => isOpen(t) && (appId == null || t.app_id === appId))
    .length;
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

import type { InfiniteData } from "@tanstack/react-query";
import type { Ticket, TicketPage } from "@/types";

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

// The ["tickets"] cache holds plain arrays, paged lists, and counts.
function isPaged(data: unknown): data is InfiniteData<TicketPage> {
  return Array.isArray((data as InfiniteData<TicketPage> | undefined)?.pages);
}

export function cachedTickets(data: unknown): Ticket[] {
  if (isPaged(data)) return data.pages.flatMap((page) => page.items);
  return Array.isArray(data) ? (data as Ticket[]) : [];
}

export function mapCachedTickets(
  data: unknown,
  map: (tickets: Ticket[]) => Ticket[],
): unknown {
  if (isPaged(data)) {
    return {
      ...data,
      pages: data.pages.map((page) => ({ ...page, items: map(page.items) })),
    };
  }
  return Array.isArray(data) ? map(data as Ticket[]) : data;
}

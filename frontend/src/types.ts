/** Mirrors backend `App`, `Kind`, and `Ticket` models. */
export type KindScope = "global" | "app";

export interface KindRecord {
  id: number;
  app_id: number | null;
  name: string;
  scope: KindScope;
  created_at: string;
}

export interface AppRecord {
  id: number;
  name: string;
  global_kind_ids: number[];
  kinds: KindRecord[];
  created_at: string;
}

export interface Ticket {
  id: number;
  app_id: number;
  app_name: string;
  kind_id: number;
  kind_name: string;
  name: string;
  email: string;
  message: string;
  status: TicketStatus | string;
  priority: TicketPriority | string;
  created_at: string;
}

export type TicketStatus = "new" | "in_progress" | "done";
export type TicketPriority = "low" | "normal" | "high";

export const STATUSES: TicketStatus[] = ["new", "in_progress", "done"];
export const PRIORITIES: TicketPriority[] = ["low", "normal", "high"];

export interface TicketPatch {
  app_id?: number;
  kind_id?: number;
  name?: string;
  email?: string;
  message?: string;
  status?: string;
  priority?: string;
}

export interface IngestPayload {
  app_id: number;
  kind_id: number;
  name: string;
  email: string;
  message: string;
  website: "";
}

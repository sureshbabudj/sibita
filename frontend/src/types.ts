/** Mirrors backend `App`, `Kind`, `Status`, and `Ticket` models. */
export type Scope = "global" | "app";

export interface KindRecord {
  id: number;
  app_id: number | null;
  name: string;
  key: string;
  scope: Scope;
  created_at: string;
}

export interface StatusRecord {
  id: number;
  app_id: number | null;
  name: string;
  key: string;
  default_weight: number;
  scope: Scope;
}

export interface AppStatus {
  id: number;
  app_id: number | null;
  name: string;
  key: string;
  weight: number;
  scope: Scope;
}

export interface AppStatusInput {
  status_id: number;
  weight: number;
}

export interface LocalKindInput {
  name: string;
  key: string;
}

export interface LocalStatusInput {
  name: string;
  key: string;
  weight: number;
}

export interface AppRecord {
  id: number;
  name: string;
  global_kind_ids: number[];
  kinds: KindRecord[];
  statuses: AppStatus[];
  created_at: string;
}

export interface Ticket {
  id: number;
  app_id: number;
  app_name: string;
  kind_id: number;
  kind_name: string;
  kind_key: string;
  status_id: number;
  status_name: string;
  status_key: string;
  name: string;
  email: string;
  message: string;
  priority: TicketPriority | string;
  created_at: string;
}

export type TicketPriority = "low" | "normal" | "high";

export const PRIORITIES: TicketPriority[] = ["low", "normal", "high"];

export interface TicketPatch {
  app_id?: number;
  kind_id?: number;
  status_id?: number;
  name?: string;
  email?: string;
  message?: string;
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

export function slugifyKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

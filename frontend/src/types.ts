/** Mirrors backend `Project`, `Kind`, `Status`, and `Ticket` models. */
export type Scope = "global" | "project";

export interface KindRecord {
  id: number;
  project_id: number | null;
  name: string;
  key: string;
  scope: Scope;
  created_at: string;
}

export interface StatusRecord {
  id: number;
  project_id: number | null;
  name: string;
  key: string;
  default_weight: number;
  scope: Scope;
}

export interface ProjectStatus {
  id: number;
  project_id: number | null;
  name: string;
  key: string;
  weight: number;
  scope: Scope;
}

export interface ProjectStatusInput {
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

export interface ProjectRecord {
  id: number;
  name: string;
  global_kind_ids: number[];
  kinds: KindRecord[];
  statuses: ProjectStatus[];
  created_at: string;
}

export interface Ticket {
  id: number;
  project_id: number;
  project_name: string;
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
  project_id?: number;
  kind_id?: number;
  status_id?: number;
  name?: string;
  email?: string;
  message?: string;
  priority?: string;
}

export interface IngestPayload {
  project_id: number;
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

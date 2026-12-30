/** Mirrors backend `Project`, `Kind`, `Status`, `Ticket`, and auth models. */
export type Scope = "global" | "project";
export type ProjectRole = "owner" | "editor" | "viewer";

export type IntegrationProvider = "discord" | "slack" | "webhook" | "email";
export type IntegrationMode = "inherit" | "override" | "disabled";

export interface IntegrationRecord {
  provider: IntegrationProvider;
  enabled: boolean;
  mode: "global" | IntegrationMode;
  inherited: boolean;
  config: Record<string, unknown>;
}

export interface AppSettings {
  ingest_rate_period_seconds: number;
  ingest_rate_burst_size: number;
  ingest_dedupe_minutes: number;
  session_ttl_days: number;
  invite_ttl_days: number;
  login_rate_max_per_min: number;
  max_list_limit: number;
  webhook_timeout_secs: number;
}

export interface MembershipView {
  project_id: number;
  project_name: string;
  role: ProjectRole;
}

export interface AuthUser {
  id: number;
  email: string;
  username: string;
  is_superadmin: boolean;
  memberships: MembershipView[];
}

export interface ProjectMember {
  user_id: number;
  email: string;
  username: string;
  is_active: boolean;
  role: ProjectRole;
}

export interface MemberSearchItem {
  user_id: number;
  username: string;
  email: string;
}

export interface MemberSearchPage {
  items: MemberSearchItem[];
  total: number;
  has_more: boolean;
}

export interface InvitationView {
  id: number;
  project_id: number;
  email: string;
  role: ProjectRole;
  expires_at: number;
  created_at: number;
}

export interface CreatedInvitation {
  invitation: InvitationView;
  invite_token?: string;
  email_sent?: boolean;
}

export interface PreviewInvitation {
  email: string;
  project_name: string;
  role: ProjectRole;
  expires_at: number;
  existing_user: boolean;
}

export interface UserView {
  id: number;
  email: string;
  username: string;
  is_active: boolean;
  is_superadmin: boolean;
  created_at: number;
  active_sessions: number;
  memberships: MembershipView[];
}

export interface AuditEventView {
  id: number;
  ts: number;
  actor_user_id: number | null;
  target_user_id: number | null;
  project_id: number | null;
  action: string;
  outcome: "allowed" | "denied";
  request_id: string | null;
  detail: string | null;
}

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

export interface ProjectCardRecord {
  id: number;
  name: string;
  created_at: string;
  kind_count: number;
  status_count: number;
  open_count: number;
  done_count: number;
  active_count: number;
  new_count: number;
  high_open_count: number;
  total_tickets: number;
  resolved_pct: number;
  health: "on_track" | "triage" | "high";
  member_count: number;
  member_samples: string[];
}

export interface PortfolioHealth {
  total_projects: number;
  on_track: number;
  needs_triage: number;
  high_priority: number;
}

export interface ProjectCardsResponse {
  items: ProjectCardRecord[];
  total: number;
  has_more: boolean;
  portfolio: PortfolioHealth;
}

export interface ProjectOpenCount {
  project_id: number;
  open: number;
}

export interface TicketCounts {
  all: number;
  triage: number;
  mine: number;
  open_by_project: ProjectOpenCount[];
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
  title: string;
  description: string;
  priority: TicketPriority | string;
  assignee_id?: number | null;
  assignee_username?: string | null;
  labels?: string;
  created_at: string;
  updated_at?: string;
}

export interface TicketComment {
  id: number;
  ticket_id: number;
  user_id: number | null;
  username: string;
  body: string;
  created_at: string;
}

export interface TicketWorkLog {
  id: number;
  ticket_id: number;
  user_id: number | null;
  username: string;
  minutes: number;
  note: string;
  created_at: string;
}

export interface TicketAttachment {
  id: number;
  ticket_id: number;
  user_id: number | null;
  username: string;
  name: string;
  url: string;
  created_at: string;
}

export interface TicketHistoryEntry {
  id: number;
  ticket_id: number;
  user_id: number | null;
  username: string;
  field: string;
  old_value: string;
  new_value: string;
  created_at: string;
}

export interface TicketAssignee {
  id: number;
  username: string;
}

export interface TicketDetails {
  comments: TicketComment[];
  work_logs: TicketWorkLog[];
  attachments: TicketAttachment[];
  history: TicketHistoryEntry[];
  assignees: TicketAssignee[];
  votes_count: number;
  has_voted: boolean;
  watchers_count: number;
  is_watching: boolean;
}

export type TicketPriority = "low" | "normal" | "high";

export const PRIORITIES: TicketPriority[] = ["low", "normal", "high"];

export interface TicketPatch {
  project_id?: number;
  kind_id?: number;
  status_id?: number;
  name?: string;
  email?: string;
  title?: string;
  description?: string;
  priority?: string;
  assignee_id?: number;
  clear_assignee?: boolean;
  labels?: string;
}

export interface IngestPayload {
  project_id: number;
  kind_id: number;
  name: string;
  email: string;
  title?: string;
  description?: string;
  website: "";
}

export function slugifyKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export interface IngestKey {
  id: number;
  secret: string;
  created_at: string;
  last_used_at: string | null;
}

export interface TicketPage {
  items: Ticket[];
  /** Cursor for the following page, or null on the last one. */
  next: string | null;
}

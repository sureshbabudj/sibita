import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckIcon,
  CopyIcon,
  FolderPlusIcon,
  HistoryIcon,
  MailIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  ShieldCheckIcon,
  Trash2Icon,
  UserPlusIcon,
  UsersIcon,
} from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogActionDanger,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { AuthUser, ProjectRecord, ProjectRole, Ticket, UserView } from "@/types";

const ROLE_META: Record<ProjectRole, { label: string; hint: string }> = {
  owner: {
    label: "Owner",
    hint: "Full control: settings, members, invites, delete tickets.",
  },
  editor: {
    label: "Editor",
    hint: "Create and edit tickets, update statuses and priority.",
  },
  viewer: {
    label: "Viewer",
    hint: "Read-only access to tickets and board views.",
  },
};

function initials(name: string): string {
  const clean = name.trim();
  if (!clean) return "?";
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function formatEpoch(ts: number): string {
  return new Date(ts * 1000).toISOString().slice(0, 16).replace("T", " ");
}

export function TeamPage({
  user,
  projects,
  tickets = [],
}: {
  user: AuthUser;
  projects: ProjectRecord[];
  tickets?: Ticket[];
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"members" | "users" | "audit">("members");
  const [roleFilter, setRoleFilter] = useState<"all" | ProjectRole>("all");
  const ownedProjects = useMemo(
    () =>
      user.is_superadmin
        ? projects
        : projects.filter((p) =>
            user.memberships.some((m) => m.project_id === p.id && m.role === "owner"),
          ),
    [user, projects],
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string>(() =>
    ownedProjects[0] ? String(ownedProjects[0].id) : "",
  );
  const activeProjectId = Number(
    ownedProjects.some((p) => String(p.id) === selectedProjectId)
      ? selectedProjectId
      : (ownedProjects[0]?.id ?? 0),
  );
  const activeProject = ownedProjects.find((p) => p.id === activeProjectId) ?? null;

  const [inviteOpen, setInviteOpen] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [userSearch, setUserSearch] = useState("");
  const [auditOutcome, setAuditOutcome] = useState<"all" | "allowed" | "denied">("all");

  const membersQuery = useQuery({
    queryKey: ["members", activeProjectId],
    queryFn: () => api.listProjectMembers(activeProjectId),
    enabled: activeProjectId > 0,
  });

  const invitesQuery = useQuery({
    queryKey: ["invitations", activeProjectId],
    queryFn: () => api.listInvitations(activeProjectId),
    enabled: activeProjectId > 0,
  });

  const usersQuery = useQuery({
    queryKey: ["users"],
    queryFn: () => api.listUsers(),
    enabled: user.is_superadmin,
  });

  const auditQuery = useQuery({
    queryKey: ["audit"],
    queryFn: () => api.listAuditEvents(100),
    enabled: user.is_superadmin && tab === "audit",
  });

  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);
  const invites = invitesQuery.data ?? [];
  const users = useMemo(() => usersQuery.data ?? [], [usersQuery.data]);
  const selectedUser =
    selectedUserId !== null
      ? (users.find((u) => u.id === selectedUserId) ?? null)
      : null;
  const auditEvents = useMemo(() => auditQuery.data ?? [], [auditQuery.data]);

  const roleCounts = useMemo(() => {
    let owner = 0;
    let editor = 0;
    let viewer = 0;
    for (const m of members) {
      if (m.role === "owner") owner++;
      else if (m.role === "editor") editor++;
      else viewer++;
    }
    return { owner, editor, viewer };
  }, [members]);

  const filteredMembers = useMemo(() => {
    if (roleFilter === "all") return members;
    return members.filter((m) => m.role === roleFilter);
  }, [members, roleFilter]);

  const workloadByUser = useMemo(() => {
    const counts = new Map<number, number>();
    for (const t of tickets) {
      if (activeProjectId > 0 && t.project_id !== activeProjectId) continue;
      if (!t.assignee_id) continue;
      const k = t.status_key.toLowerCase();
      if (k === "done" || k === "resolved" || k === "rejected" || k === "canceled" || k === "cancelled") {
        continue;
      }
      counts.set(t.assignee_id, (counts.get(t.assignee_id) ?? 0) + 1);
    }
    return counts;
  }, [tickets, activeProjectId]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
    );
  }, [users, userSearch]);

  const filteredAudit = useMemo(() => {
    if (auditOutcome === "all") return auditEvents;
    return auditEvents.filter((ev) => ev.outcome === auditOutcome);
  }, [auditEvents, auditOutcome]);

  const run = async (fn: () => Promise<unknown>, okMsg: string) => {
    try {
      await fn();
      toast.success(okMsg);
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["invitations"] });
      void qc.invalidateQueries({ queryKey: ["users"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
      void qc.invalidateQueries({ queryKey: ["auth", "me"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Request failed.");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary shadow-2xs">
            <UsersIcon className="size-5" aria-hidden />
          </div>
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Team &amp; Access
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Manage project roles, single-use invitations, accounts, and audit activity.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {activeProject ? (
            <>
              <Button
                variant="outline"
                onClick={() => setAddMemberOpen(true)}
                className="gap-1.5"
              >
                <UsersIcon className="size-4" aria-hidden />
                Add member
              </Button>
              <Button onClick={() => setInviteOpen(true)} className="gap-1.5">
                <UserPlusIcon className="size-4" aria-hidden />
                Invite link
              </Button>
            </>
          ) : user.is_superadmin ? (
            <Button asChild className="gap-1.5">
              <Link to="/projects/new">
                <FolderPlusIcon className="size-4" aria-hidden />
                Create project
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Access Health Strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard
          icon={UsersIcon}
          tone="primary"
          label="Active Collaborators"
          value={String(
            tab === "users" && user.is_superadmin ? users.length : members.length,
          )}
          hint={
            tab === "users" && user.is_superadmin
              ? "Total workspace accounts"
              : activeProject
                ? activeProject.name
                : "No project selected"
          }
        />
        <MetricCard
          icon={ShieldCheckIcon}
          tone="neutral"
          label="Least-Privilege Mix"
          value={`${roleCounts.owner} · ${roleCounts.editor} · ${roleCounts.viewer}`}
          hint={`${roleCounts.owner} Owners · ${roleCounts.editor} Editors · ${roleCounts.viewer} Viewers`}
        />
        <MetricCard
          icon={MailIcon}
          tone="done"
          label="Pending Single-Use Invites"
          value={String(invites.length)}
          hint="Single-use · 7-day expiry"
        />
      </div>

      {/* Segmented tabs */}
      <div className="border-b border-border">
        <div
          role="tablist"
          aria-label="Team sections"
          className="-mb-px flex items-center gap-1 overflow-x-auto"
        >
          <UnderlineTab
            active={tab === "members"}
            icon={UsersIcon}
            count={members.length}
            onClick={() => setTab("members")}
          >
            Members &amp; Invites
          </UnderlineTab>
          {user.is_superadmin && (
            <>
              <UnderlineTab
                active={tab === "users"}
                icon={ShieldCheckIcon}
                count={users.length}
                onClick={() => setTab("users")}
              >
                Users
              </UnderlineTab>
              <UnderlineTab
                active={tab === "audit"}
                icon={HistoryIcon}
                count={auditEvents.length || undefined}
                onClick={() => setTab("audit")}
              >
                Audit Log
              </UnderlineTab>
            </>
          )}
        </div>
      </div>

      {/* Tab: Members & Invites */}
      {tab === "members" && (
        <div className="space-y-5">
          {ownedProjects.length === 0 ? (
            <EmptyCard
              icon={user.is_superadmin ? FolderPlusIcon : UsersIcon}
              title={
                user.is_superadmin
                  ? "No projects created yet"
                  : "Owner permission required"
              }
              description={
                user.is_superadmin
                  ? "Create your first project to assign roles and generate single-use invite links."
                  : "You need to be an owner of at least one project to manage its members."
              }
              action={
                user.is_superadmin ? (
                  <Button asChild size="sm" className="gap-1.5">
                    <Link to="/projects/new">
                      <PlusIcon className="size-4" aria-hidden />
                      Create your first project
                    </Link>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              {/* Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Label htmlFor="team-project" className="text-xs text-muted-foreground">
                    Project
                  </Label>
                  <Select
                    value={String(activeProjectId)}
                    onValueChange={setSelectedProjectId}
                  >
                    <SelectTrigger
                      id="team-project"
                      aria-label="Select project"
                      className="h-9 w-auto min-w-52 bg-card"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ownedProjects.map((p) => (
                        <SelectItem key={p.id} value={String(p.id)}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setAddMemberOpen(true)}
                    className="gap-1.5"
                  >
                    <PlusIcon className="size-3.5" aria-hidden />
                    Add existing user
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setInviteOpen(true)}
                    className="gap-1.5"
                  >
                    <MailIcon className="size-3.5" aria-hidden />
                    New invite link
                  </Button>
                </div>
              </div>

              {/* Members table card */}
              <section className="overflow-hidden rounded-lg border border-border bg-card shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">Members</h3>
                    <p className="text-xs text-muted-foreground">
                      Each project must retain at least one active owner.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter by role">
                    {(
                      [
                        ["all", `All (${members.length})`],
                        ["owner", `Owners (${roleCounts.owner})`],
                        ["editor", `Editors (${roleCounts.editor})`],
                        ["viewer", `Viewers (${roleCounts.viewer})`],
                      ] as ["all" | ProjectRole, string][]
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setRoleFilter(key)}
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                          roleFilter === key
                            ? "border-primary/30 bg-primary-soft text-primary"
                            : "border-border bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {membersQuery.isLoading ? (
                  <div
                    role="status"
                    aria-label="Loading members"
                    className="divide-y divide-border"
                  >
                    {Array.from({ length: 5 }).map((_, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-4 px-4 py-3"
                      >
                        <Skeleton className="size-8 shrink-0 rounded-full" />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <Skeleton className="h-3.5 w-32" />
                          <Skeleton className="h-3 w-44" />
                        </div>
                        <Skeleton className="h-5 w-16 rounded-full" />
                        <Skeleton className="h-3.5 w-16" />
                        <Skeleton className="h-8 w-24" />
                        <Skeleton className="size-8" />
                      </div>
                    ))}
                  </div>
                ) : filteredMembers.length === 0 ? (
                  <div className="px-4 py-10 text-center text-xs text-muted-foreground">
                    {members.length === 0
                      ? "No members assigned yet."
                      : "No members match the selected role filter."}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-border bg-secondary/45 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          <th className="px-4 py-2.5">Member</th>
                          <th className="w-28 px-4 py-2.5">Status</th>
                          <th className="w-28 px-4 py-2.5">Workload</th>
                          <th className="w-40 px-4 py-2.5">Role</th>
                          <th className="w-24 px-4 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {filteredMembers.map((m) => (
                          <tr
                            key={m.user_id}
                            className="transition-colors hover:bg-secondary/35"
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-xs font-semibold text-foreground">
                                  {initials(m.username)}
                                </span>
                                <div className="min-w-0">
                                  <div className="truncate font-medium text-foreground">
                                    {m.username}
                                  </div>
                                  <div className="truncate font-mono text-xs text-muted-foreground">
                                    {m.email}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <StatusPill active={m.is_active} />
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                              {workloadByUser.get(m.user_id) ?? 0} open
                            </td>
                            <td className="px-4 py-3">
                              <Select
                                value={m.role}
                                onValueChange={(v) =>
                                  run(
                                    () =>
                                      api.updateProjectMemberRole(
                                        activeProjectId,
                                        m.user_id,
                                        v as ProjectRole,
                                      ),
                                    "Role updated.",
                                  )
                                }
                              >
                                <SelectTrigger
                                  aria-label={`Role for ${m.username}`}
                                  className="h-8 w-auto min-w-28 text-xs"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {(["owner", "editor", "viewer"] as ProjectRole[]).map(
                                    (r) => (
                                      <SelectItem key={r} value={r}>
                                        {ROLE_META[r].label}
                                      </SelectItem>
                                    ),
                                  )}
                                </SelectContent>
                              </Select>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <ConfirmAction
                                trigger={
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Remove ${m.username}`}
                                    className="size-8 text-muted-foreground hover:bg-alert-soft hover:text-destructive"
                                  >
                                    <Trash2Icon className="size-3.5" aria-hidden />
                                  </Button>
                                }
                                title={`Remove ${m.username}?`}
                                description={`They will lose access to ${activeProject?.name ?? "this project"}. Projects must keep at least one active owner.`}
                                confirmLabel="Remove member"
                                onConfirm={() =>
                                  run(
                                    () =>
                                      api.removeProjectMember(activeProjectId, m.user_id),
                                    "Member removed.",
                                  )
                                }
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Pending invitations card */}
              <section className="overflow-hidden rounded-xl border border-border bg-card shadow-2xs">
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      Pending invitations
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Raw tokens are never stored; revoke any unused link immediately.
                    </p>
                  </div>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {invites.length}
                  </Badge>
                </div>

                {invites.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
                    <MailIcon className="mb-2 size-5 text-muted-foreground/70" aria-hidden />
                    <p className="text-xs text-muted-foreground">
                      No pending invitations for {activeProject?.name}.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[500px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-border bg-secondary/40 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          <th className="px-4 py-2">Email</th>
                          <th className="w-28 px-4 py-2">Role</th>
                          <th className="w-40 px-4 py-2">Expires (UTC)</th>
                          <th className="w-24 px-4 py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {invites.map((inv) => (
                          <tr key={inv.id} className="hover:bg-secondary/30">
                            <td className="px-4 py-2.5 font-mono text-xs text-foreground">
                              {inv.email}
                            </td>
                            <td className="px-4 py-2.5">
                              <Badge variant="outline">{ROLE_META[inv.role].label}</Badge>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                              {formatEpoch(inv.expires_at)}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 text-xs text-destructive hover:bg-alert-soft hover:text-destructive"
                                onClick={() =>
                                  run(
                                    () => api.revokeInvitation(activeProjectId, inv.id),
                                    "Invitation revoked.",
                                  )
                                }
                              >
                                Revoke
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* Tab: Users (superadmin) */}
      {tab === "users" && user.is_superadmin && (
        <section className="overflow-hidden rounded-xl border border-border bg-card shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">All accounts</h3>
              <p className="text-xs text-muted-foreground">
                Disabling an account revokes all its sessions immediately; re-enabling
                requires fresh login.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <SearchIcon
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Filter by username or email…"
                aria-label="Filter users"
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/40 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-2.5">Account</th>
                  <th className="w-28 px-4 py-2.5">Status</th>
                  <th className="w-24 px-4 py-2.5">Sessions</th>
                  <th className="px-4 py-2.5">Memberships</th>
                  <th className="w-60 px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-10 text-center text-xs text-muted-foreground"
                    >
                      No matching accounts.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-secondary/30">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setSelectedUserId(u.id)}
                          className="flex items-center gap-3 text-left transition-colors hover:text-primary"
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-xs font-semibold text-foreground">
                            {initials(u.username)}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-medium text-foreground">
                              <span className="truncate">{u.username}</span>
                              {u.is_superadmin && (
                                <Badge variant="primary" className="gap-1 text-[10px]">
                                  <ShieldCheckIcon className="size-3" aria-hidden />
                                  Admin
                                </Badge>
                              )}
                            </div>
                            <div className="truncate font-mono text-xs text-muted-foreground">
                              {u.email}
                            </div>
                          </div>
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill active={u.is_active} />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-foreground">
                        {u.active_sessions}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {u.memberships.length === 0 ? (
                            <span className="text-xs text-muted-foreground">—</span>
                          ) : (
                            u.memberships.map((m) => (
                              <Badge
                                key={m.project_id}
                                variant="outline"
                                className="text-[10px]"
                              >
                                {m.project_name} · {m.role}
                              </Badge>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Edit ${u.username}`}
                            title="User details & edit"
                            onClick={() => setSelectedUserId(u.id)}
                            className="size-7 text-muted-foreground hover:text-foreground"
                          >
                            <PencilIcon className="size-3.5" aria-hidden />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() =>
                              run(
                                () => api.setSuperadmin(u.id, !u.is_superadmin),
                                "Superadmin flag updated.",
                              )
                            }
                          >
                            {u.is_superadmin ? "Revoke admin" : "Make admin"}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() =>
                              run(
                                () =>
                                  u.is_active
                                    ? api.disableUser(u.id)
                                    : api.enableUser(u.id),
                                u.is_active
                                  ? "User disabled and sessions revoked."
                                  : "User re-enabled (fresh login required).",
                              )
                            }
                          >
                            {u.is_active ? "Disable" : "Enable"}
                          </Button>
                          <ConfirmAction
                            trigger={
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Delete ${u.username}`}
                                className="size-7 text-muted-foreground hover:bg-alert-soft hover:text-destructive"
                              >
                                <Trash2Icon className="size-3.5" aria-hidden />
                              </Button>
                            }
                            title={`Delete ${u.username}?`}
                            description="This permanently removes the account and revokes all sessions. Blocked if they are the last active superadmin or project owner."
                            confirmLabel="Delete user"
                            onConfirm={() =>
                              run(() => api.deleteUser(u.id), "User deleted.")
                            }
                          />
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Tab: Audit log (superadmin) */}
      {tab === "audit" && user.is_superadmin && (
        <section className="overflow-hidden rounded-xl border border-border bg-card shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Audit events</h3>
              <p className="text-xs text-muted-foreground">
                Latest 100 allowed and denied administrative actions. Secrets are never
                recorded.
              </p>
            </div>
            <div className="inline-flex items-center gap-1 rounded-md border border-border bg-background p-0.5">
              {(["all", "allowed", "denied"] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setAuditOutcome(opt)}
                  className={cn(
                    "rounded-sm px-2.5 py-1 text-[11px] font-medium capitalize transition-colors",
                    auditOutcome === opt
                      ? "bg-card text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-secondary/40 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-2.5">Time (UTC)</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="w-24 px-4 py-2.5">Outcome</th>
                  <th className="w-20 px-4 py-2.5">Actor</th>
                  <th className="w-20 px-4 py-2.5">Target</th>
                  <th className="w-20 px-4 py-2.5">Project</th>
                  <th className="px-4 py-2.5">Request ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono">
                {filteredAudit.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-10 text-center font-sans text-xs text-muted-foreground"
                    >
                      No audit events match this filter.
                    </td>
                  </tr>
                ) : (
                  filteredAudit.map((ev) => (
                    <tr key={ev.id} className="hover:bg-secondary/30">
                      <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                        {formatEpoch(ev.ts)}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-foreground">
                        {ev.action}
                      </td>
                      <td className="px-4 py-2.5 font-sans">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
                            ev.outcome === "denied"
                              ? "bg-alert-soft text-destructive"
                              : "bg-done-soft text-done-400",
                          )}
                        >
                          <span
                            className={cn(
                              "size-1.5 rounded-full",
                              ev.outcome === "denied" ? "bg-destructive" : "bg-done-500",
                            )}
                            aria-hidden
                          />
                          {ev.outcome}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">
                        {ev.actor_user_id != null ? `#${ev.actor_user_id}` : "system"}
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">
                        {ev.target_user_id != null ? `#${ev.target_user_id}` : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">
                        {ev.project_id != null ? `#${ev.project_id}` : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">
                        {ev.request_id ?? "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Slide-over Add Existing Member Sheet */}
      <Sheet open={addMemberOpen} onOpenChange={setAddMemberOpen}>
        <SheetContent>
          {activeProject && (
            <AddMemberSheetForm
              key={activeProject.id}
              project={activeProject}
              isSuperadmin={user.is_superadmin}
              allUsers={users}
              existingMemberIds={new Set(members.map((m) => m.user_id))}
              onAdded={() => {
                void qc.invalidateQueries({ queryKey: ["members", activeProject.id] });
                void qc.invalidateQueries({ queryKey: ["users"] });
                void qc.invalidateQueries({ queryKey: ["audit"] });
                setAddMemberOpen(false);
              }}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* Slide-over User Details & Edit Sheet */}
      <Sheet
        open={selectedUser !== null}
        onOpenChange={(o) => !o && setSelectedUserId(null)}
      >
        <SheetContent className="w-full max-w-lg overflow-y-auto p-6">
          {selectedUser && (
            <UserDetailsSheetContent
              key={`${selectedUser.id}-${selectedUser.username}-${selectedUser.email}`}
              target={selectedUser}
              projects={projects}
              run={run}
              onDeleted={() => setSelectedUserId(null)}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* Slide-over Invite Sheet */}
      <Sheet open={inviteOpen} onOpenChange={setInviteOpen}>
        <SheetContent>
          {activeProject && (
            <InviteSheetForm
              key={activeProject.id}
              project={activeProject}
              onCreated={() => {
                void qc.invalidateQueries({ queryKey: ["invitations", activeProject.id] });
                void qc.invalidateQueries({ queryKey: ["audit"] });
              }}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function AddMemberSheetForm({
  project,
  isSuperadmin,
  allUsers,
  existingMemberIds,
  onAdded,
}: {
  project: ProjectRecord;
  isSuperadmin: boolean;
  allUsers: UserView[];
  existingMemberIds: Set<number>;
  onAdded: () => void;
}) {
  const candidates = allUsers.filter(
    (u) => u.is_active && !existingMemberIds.has(u.id),
  );
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ProjectRole>("editor");
  const [submitting, setSubmitting] = useState(false);

  const selectedEmail =
    isSuperadmin && candidates.length > 0
      ? email || candidates[0].email
      : email;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmail.trim()) return;
    setSubmitting(true);
    try {
      await api.addProjectMember(project.id, {
        email: selectedEmail.trim(),
        role,
      });
      toast.success(`Added user to ${project.name} as ${ROLE_META[role].label}.`);
      onAdded();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to add member.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex h-full flex-col">
      <SheetHeader>
        <SheetTitle>Add existing user</SheetTitle>
        <SheetDescription>
          Assign an existing active account directly to{" "}
          <span className="font-medium text-foreground">{project.name}</span>.
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-4">
        {isSuperadmin && candidates.length > 0 ? (
          <div className="space-y-1.5">
            <Label>User</Label>
            <Select value={selectedEmail} onValueChange={setEmail}>
              <SelectTrigger aria-label="Existing user">
                <SelectValue placeholder="Select user" />
              </SelectTrigger>
              <SelectContent>
                {candidates.map((u) => (
                  <SelectItem key={u.id} value={u.email}>
                    {u.username} ({u.email})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="add-member-email">User email (ASCII)</Label>
            <Input
              id="add-member-email"
              type="email"
              placeholder="teammate@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
              required
            />
            {isSuperadmin && candidates.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Every active user is already in this project — use an invite link to add
                someone new.
              </p>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <Label>Role</Label>
          <Select value={role} onValueChange={(v) => setRole(v as ProjectRole)}>
            <SelectTrigger aria-label="Member role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(["owner", "editor", "viewer"] as ProjectRole[]).map((r) => (
                <SelectItem key={r} value={r}>
                  {ROLE_META[r].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{ROLE_META[role].hint}</p>
        </div>
      </div>

      <SheetFooter>
        <SheetClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </SheetClose>
        <Button type="submit" disabled={!selectedEmail.trim() || submitting}>
          {submitting ? "Adding…" : "Add to project"}
        </Button>
      </SheetFooter>
    </form>
  );
}

function InviteSheetForm({
  project,
  onCreated,
}: {
  project: ProjectRecord;
  onCreated: () => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ProjectRole>("editor");
  const [submitting, setSubmitting] = useState(false);
  const [createdLink, setCreatedLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    try {
      const res = await api.createInvitation(project.id, {
        email: email.trim(),
        role,
      });
      const link = `${window.location.origin}/invite#${res.invite_token}`;
      setCreatedLink(link);
      setCopied(false);
      setEmail("");
      toast.success("Invitation created.");
      onCreated();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to create invite.");
    } finally {
      setSubmitting(false);
    }
  };

  const copyLink = async () => {
    if (!createdLink) return;
    await navigator.clipboard.writeText(createdLink);
    setCopied(true);
    toast.success("Invite link copied.");
  };

  return (
    <form onSubmit={submit} className="flex h-full flex-col">
      <SheetHeader>
        <SheetTitle>Invite member</SheetTitle>
        <SheetDescription>
          Generate a single-use, 7-day link for{" "}
          <span className="font-medium text-foreground">{project.name}</span>.
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="sheet-invite-email">Email (ASCII)</Label>
          <Input
            id="sheet-invite-email"
            type="email"
            placeholder="teammate@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoFocus
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label>Role</Label>
          <Select value={role} onValueChange={(v) => setRole(v as ProjectRole)}>
            <SelectTrigger aria-label="Invite role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(["owner", "editor", "viewer"] as ProjectRole[]).map((r) => (
                <SelectItem key={r} value={r}>
                  {ROLE_META[r].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{ROLE_META[role].hint}</p>
        </div>

        {createdLink && (
          <div className="space-y-2 rounded-lg border border-border bg-secondary/50 p-3">
            <p className="text-xs font-medium text-foreground">
              Copy this link now — it is only shown once.
            </p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-card px-2 py-1.5 font-mono text-[11px] text-foreground">
                {createdLink}
              </code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={copyLink}
                className="shrink-0 gap-1"
              >
                {copied ? (
                  <CheckIcon className="size-3.5 text-done-500" aria-hidden />
                ) : (
                  <CopyIcon className="size-3.5" aria-hidden />
                )}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        )}
      </div>

      <SheetFooter>
        <SheetClose asChild>
          <Button type="button" variant="outline">
            {createdLink ? "Done" : "Cancel"}
          </Button>
        </SheetClose>
        <Button type="submit" disabled={!email.trim() || submitting}>
          {submitting ? "Creating…" : "Create invite"}
        </Button>
      </SheetFooter>
    </form>
  );
}

function MetricCard({
  icon: IconComp,
  tone,
  label,
  value,
  hint,
}: {
  icon: typeof UsersIcon;
  tone: "primary" | "neutral" | "done";
  label: string;
  value: string;
  hint: string;
}) {
  const iconCls =
    tone === "primary"
      ? "bg-primary-soft text-primary"
      : tone === "done"
        ? "bg-done-soft text-done-400"
        : "bg-secondary text-muted-foreground";
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3.5 shadow-2xs">
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-foreground">
          {value}
        </p>
        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{hint}</p>
      </div>
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-full",
          iconCls,
        )}
        aria-hidden
      >
        <IconComp className="size-4" />
      </span>
    </div>
  );
}

function UnderlineTab({
  active,
  icon: IconComp,
  count,
  onClick,
  children,
}: {
  active: boolean;
  icon: typeof UsersIcon;
  count?: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
        active
          ? "border-primary text-foreground"
          : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
      )}
    >
      <IconComp className="size-4 shrink-0" aria-hidden />
      <span>{children}</span>
      {count != null && (
        <span className="rounded-full bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
          {count}
        </span>
      )}
    </button>
  );
}

function StatusPill({ active }: { active: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
        active
          ? "bg-done-soft text-done-400"
          : "bg-secondary text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          active ? "bg-done-500" : "bg-muted-foreground/60",
        )}
        aria-hidden
      />
      {active ? "Active" : "Disabled"}
    </span>
  );
}

function EmptyCard({
  icon: IconComp,
  title,
  description,
  action,
}: {
  icon: typeof UsersIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/70 px-6 py-14 text-center">
      <span className="mb-3 flex size-10 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
        <IconComp className="size-5" aria-hidden />
      </span>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

function ConfirmAction({
  trigger,
  title,
  description,
  confirmLabel,
  onConfirm,
}: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="outline">Cancel</Button>
          </AlertDialogCancel>
          <AlertDialogActionDanger onClick={onConfirm}>
            {confirmLabel}
          </AlertDialogActionDanger>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function UserDetailsSheetContent({
  target,
  projects,
  run,
  onDeleted,
}: {
  target: UserView;
  projects: ProjectRecord[];
  run: (fn: () => Promise<unknown>, okMsg: string) => Promise<void>;
  onDeleted: () => void;
}) {
  const [username, setUsername] = useState(target.username);
  const [email, setEmail] = useState(target.email);
  const [saving, setSaving] = useState(false);

  const memberProjectIds = new Set(target.memberships.map((m) => m.project_id));
  const unassignedProjects = projects.filter((p) => !memberProjectIds.has(p.id));
  const [assignProjectId, setAssignProjectId] = useState<string>("");
  const [assignRole, setAssignRole] = useState<ProjectRole>("editor");

  const effectiveProjectId =
    assignProjectId && unassignedProjects.some((p) => String(p.id) === assignProjectId)
      ? assignProjectId
      : unassignedProjects[0]
        ? String(unassignedProjects[0].id)
        : "";

  const isDirty =
    username.trim() !== target.username ||
    email.trim().toLowerCase() !== target.email.toLowerCase();

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDirty) return;
    setSaving(true);
    try {
      const patch: { username?: string; email?: string } = {};
      if (username.trim() !== target.username) patch.username = username.trim();
      if (email.trim().toLowerCase() !== target.email.toLowerCase()) {
        patch.email = email.trim();
      }
      await run(() => api.updateUser(target.id, patch), "User updated.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SheetHeader className="mb-0 pr-8">
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-sm font-semibold text-foreground">
            {initials(target.username)}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <SheetTitle className="truncate text-base">
                {target.username}
              </SheetTitle>
              <span className="font-mono text-xs text-muted-foreground">
                #{target.id}
              </span>
              <StatusPill active={target.is_active} />
              {target.is_superadmin && (
                <Badge variant="primary" className="gap-1 text-[10px]">
                  <ShieldCheckIcon className="size-3" aria-hidden />
                  Admin
                </Badge>
              )}
            </div>
            <SheetDescription className="truncate font-mono text-xs">
              {target.email}
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-border bg-secondary/40 px-3 py-2">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            Sessions
          </p>
          <p className="mt-0.5 font-mono text-sm font-semibold text-foreground">
            {target.active_sessions}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-secondary/40 px-3 py-2">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            Projects
          </p>
          <p className="mt-0.5 font-mono text-sm font-semibold text-foreground">
            {target.memberships.length}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-secondary/40 px-3 py-2">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            Created
          </p>
          <p className="mt-0.5 font-mono text-[11px] font-semibold text-foreground">
            {formatEpoch(target.created_at).slice(0, 10)}
          </p>
        </div>
      </div>

      {/* Profile edit */}
      <form
        onSubmit={saveProfile}
        className="space-y-3 rounded-xl border border-border bg-background/50 p-4"
      >
        <div>
          <h4 className="text-sm font-semibold text-foreground">Profile</h4>
          <p className="text-xs text-muted-foreground">
            ASCII-only username and email (must be unique).
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="user-edit-username">Username</Label>
          <Input
            id="user-edit-username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="user-edit-email">Email</Label>
          <Input
            id="user-edit-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="font-mono text-xs"
          />
        </div>
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={!isDirty || saving}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>

      {/* Project memberships */}
      <div className="space-y-3 rounded-xl border border-border bg-background/50 p-4">
        <h4 className="text-sm font-semibold text-foreground">Project access</h4>

        {target.memberships.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Not assigned to any project yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {target.memberships.map((m) => (
              <li
                key={m.project_id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
              >
                <span className="truncate text-xs font-medium text-foreground">
                  {m.project_name}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Select
                    value={m.role}
                    onValueChange={(v) =>
                      void run(
                        () =>
                          api.updateProjectMemberRole(
                            m.project_id,
                            target.id,
                            v as ProjectRole,
                          ),
                        `Updated role on ${m.project_name}.`,
                      )
                    }
                  >
                    <SelectTrigger
                      aria-label={`Role on ${m.project_name}`}
                      className="h-7 w-24 text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="owner">Owner</SelectItem>
                      <SelectItem value="editor">Editor</SelectItem>
                      <SelectItem value="viewer">Viewer</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove from ${m.project_name}`}
                    onClick={() =>
                      void run(
                        () => api.removeProjectMember(m.project_id, target.id),
                        `Removed from ${m.project_name}.`,
                      )
                    }
                    className="size-7 text-muted-foreground hover:bg-alert-soft hover:text-destructive"
                  >
                    <Trash2Icon className="size-3.5" aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {unassignedProjects.length > 0 && target.is_active && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <Select value={effectiveProjectId} onValueChange={setAssignProjectId}>
              <SelectTrigger
                aria-label="Assign project"
                className="h-8 min-w-36 flex-1 text-xs"
              >
                <SelectValue placeholder="Project" />
              </SelectTrigger>
              <SelectContent>
                {unassignedProjects.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={assignRole}
              onValueChange={(v) => setAssignRole(v as ProjectRole)}
            >
              <SelectTrigger aria-label="Assign role" className="h-8 w-24 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="owner">Owner</SelectItem>
                <SelectItem value="editor">Editor</SelectItem>
                <SelectItem value="viewer">Viewer</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1"
              onClick={() =>
                void run(
                  () =>
                    api.addProjectMember(Number(effectiveProjectId), {
                      email: target.email,
                      role: assignRole,
                    }),
                  "Assigned to project.",
                )
              }
            >
              <PlusIcon className="size-3.5" aria-hidden />
              Assign
            </Button>
          </div>
        )}
      </div>

      {/* Controls & Danger zone */}
      <div className="space-y-2 rounded-xl border border-border bg-background/50 p-4">
        <h4 className="text-sm font-semibold text-foreground">Account controls</h4>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              void run(
                () => api.setSuperadmin(target.id, !target.is_superadmin),
                "Superadmin flag updated.",
              )
            }
          >
            {target.is_superadmin ? "Revoke admin" : "Make admin"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              void run(
                () =>
                  target.is_active
                    ? api.disableUser(target.id)
                    : api.enableUser(target.id),
                target.is_active
                  ? "User disabled and sessions revoked."
                  : "User re-enabled (fresh login required).",
              )
            }
          >
            {target.is_active ? "Disable account" : "Enable account"}
          </Button>
          <ConfirmAction
            trigger={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 border-alert-500/40 text-destructive hover:bg-alert-soft hover:text-destructive"
              >
                <Trash2Icon className="size-3.5" aria-hidden />
                Delete user
              </Button>
            }
            title={`Delete ${target.username}?`}
            description="This permanently removes the account and revokes all sessions. Blocked if they are the last active superadmin or project owner."
            confirmLabel="Delete user"
            onConfirm={() => {
              void run(async () => {
                await api.deleteUser(target.id);
                onDeleted();
              }, "User deleted.");
            }}
          />
        </div>
      </div>
    </div>
  );
}

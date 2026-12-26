import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CopyIcon, PlusIcon, ShieldIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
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
import { ApiError, api } from "@/lib/api";
import type { AuthUser, ProjectRecord, ProjectRole } from "@/types";

export function TeamPage({
  user,
  projects,
}: {
  user: AuthUser;
  projects: ProjectRecord[];
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"members" | "users" | "audit">("members");
  const ownedProjects = user.is_superadmin
    ? projects
    : projects.filter((p) =>
        user.memberships.some((m) => m.project_id === p.id && m.role === "owner"),
      );
  const [selectedProjectId, setSelectedProjectId] = useState<string>(() =>
    ownedProjects[0] ? String(ownedProjects[0].id) : "",
  );
  const activeProjectId = Number(
    ownedProjects.some((p) => String(p.id) === selectedProjectId)
      ? selectedProjectId
      : (ownedProjects[0]?.id ?? 0),
  );

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<ProjectRole>("editor");
  const [lastInviteLink, setLastInviteLink] = useState<string | null>(null);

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
    enabled: user.is_superadmin && tab === "users",
  });

  const auditQuery = useQuery({
    queryKey: ["audit"],
    queryFn: () => api.listAuditEvents(100),
    enabled: user.is_superadmin && tab === "audit",
  });

  const run = async (fn: () => Promise<unknown>, okMsg: string) => {
    try {
      await fn();
      toast.success(okMsg);
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["invitations"] });
      void qc.invalidateQueries({ queryKey: ["users"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Request failed.");
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !inviteEmail.trim()) return;
    try {
      const created = await api.createInvitation(activeProjectId, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      const link = `${window.location.origin}/invite#${created.invite_token}`;
      setLastInviteLink(link);
      setInviteEmail("");
      toast.success("Invitation created. Copy the link now — it won't be shown again.");
      void qc.invalidateQueries({ queryKey: ["invitations"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to create invite.");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Team &amp; Access
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage project members, single-use invitations, accounts, and audit logs.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-1">
          <TabButton active={tab === "members"} onClick={() => setTab("members")}>
            Members &amp; Invites
          </TabButton>
          {user.is_superadmin && (
            <>
              <TabButton active={tab === "users"} onClick={() => setTab("users")}>
                Users
              </TabButton>
              <TabButton active={tab === "audit"} onClick={() => setTab("audit")}>
                Audit
              </TabButton>
            </>
          )}
        </div>
      </div>

      {tab === "members" && (
        <div className="space-y-5">
          {ownedProjects.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              You must be a project owner or superadmin to manage members.
            </p>
          ) : (
            <>
              <div className="w-64 space-y-1.5">
                <Label>Project</Label>
                <Select
                  value={String(activeProjectId)}
                  onValueChange={(v) => {
                    setSelectedProjectId(v);
                    setLastInviteLink(null);
                  }}
                >
                  <SelectTrigger aria-label="Select project">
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

              {/* Create invitation */}
              <form
                onSubmit={handleCreateInvite}
                className="space-y-3 rounded-xl border border-border bg-card p-4"
              >
                <p className="text-sm font-semibold text-foreground">
                  Invite someone
                </p>
                <div className="flex flex-wrap items-end gap-2.5">
                  <div className="min-w-56 flex-1 space-y-1">
                    <Label htmlFor="invite-email">Email (ASCII)</Label>
                    <Input
                      id="invite-email"
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="teammate@example.com"
                      required
                    />
                  </div>
                  <div className="w-36 space-y-1">
                    <Label>Role</Label>
                    <Select
                      value={inviteRole}
                      onValueChange={(v) => setInviteRole(v as ProjectRole)}
                    >
                      <SelectTrigger aria-label="Invite role">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="owner">owner</SelectItem>
                        <SelectItem value="editor">editor</SelectItem>
                        <SelectItem value="viewer">viewer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Button type="submit" className="gap-1.5">
                    <PlusIcon className="size-4" aria-hidden />
                    Create invite
                  </Button>
                </div>

                {lastInviteLink && (
                  <div className="flex items-center gap-2 rounded-md border border-border bg-secondary/50 p-2.5">
                    <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                      {lastInviteLink}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(lastInviteLink);
                        toast.success("Copied invite link.");
                      }}
                      className="gap-1"
                    >
                      <CopyIcon className="size-3.5" aria-hidden />
                      Copy
                    </Button>
                  </div>
                )}
              </form>

              {/* Members table */}
              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      <th className="px-4 py-2.5">User</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="w-40 px-4 py-2.5">Role</th>
                      <th className="w-24 px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(membersQuery.data ?? []).map((m) => (
                      <tr key={m.user_id}>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-foreground">{m.username}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {m.email}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge variant={m.is_active ? "outline" : "default"}>
                            {m.is_active ? "active" : "disabled"}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5">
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
                            <SelectTrigger className="h-8 w-32 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="owner">owner</SelectItem>
                              <SelectItem value="editor">editor</SelectItem>
                              <SelectItem value="viewer">viewer</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Remove ${m.username}`}
                            className="text-destructive hover:bg-alert-soft hover:text-destructive"
                            onClick={() =>
                              run(
                                () =>
                                  api.removeProjectMember(activeProjectId, m.user_id),
                                "Member removed.",
                              )
                            }
                          >
                            <Trash2Icon className="size-3.5" aria-hidden />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pending invitations */}
              {(invitesQuery.data ?? []).length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-border bg-card">
                  <div className="border-b border-border px-4 py-2.5 text-xs font-semibold text-foreground">
                    Pending invitations
                  </div>
                  <table className="w-full border-collapse text-left text-sm">
                    <tbody className="divide-y divide-border">
                      {(invitesQuery.data ?? []).map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-4 py-2.5 font-mono text-xs">{inv.email}</td>
                          <td className="px-4 py-2.5">
                            <Badge variant="outline">{inv.role}</Badge>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:bg-alert-soft"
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
            </>
          )}
        </div>
      )}

      {tab === "users" && user.is_superadmin && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-secondary/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2.5">User</th>
                <th className="px-4 py-2.5">Access</th>
                <th className="px-4 py-2.5">Sessions</th>
                <th className="px-4 py-2.5">Projects</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(usersQuery.data ?? []).map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                      {u.username}
                      {u.is_superadmin && (
                        <ShieldIcon className="size-3.5 text-primary" aria-hidden />
                      )}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {u.email}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge variant={u.is_active ? "outline" : "default"}>
                      {u.is_active ? "active" : "disabled"}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs">{u.active_sessions}</td>
                  <td className="px-4 py-2.5 text-xs text-muted-foreground">
                    {u.memberships.map((m) => `${m.project_name} (${m.role})`).join(", ") ||
                      "—"}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="sm"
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
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:bg-alert-soft"
                        onClick={() => run(() => api.deleteUser(u.id), "User deleted.")}
                      >
                        <Trash2Icon className="size-3.5" aria-hidden />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "audit" && user.is_superadmin && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-secondary/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2">Time (UTC)</th>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Outcome</th>
                <th className="px-3 py-2">Actor</th>
                <th className="px-3 py-2">Target</th>
                <th className="px-3 py-2">Project</th>
                <th className="px-3 py-2">Request</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono">
              {(auditQuery.data ?? []).map((ev) => (
                <tr key={ev.id}>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                    {new Date(ev.ts * 1000).toISOString().slice(0, 19).replace("T", " ")}
                  </td>
                  <td className="px-3 py-2 text-foreground">{ev.action}</td>
                  <td className="px-3 py-2">
                    <Badge
                      variant={ev.outcome === "denied" ? "default" : "outline"}
                      className="text-[10px]"
                    >
                      {ev.outcome}
                    </Badge>
                  </td>
                  <td className="px-3 py-2">{ev.actor_user_id ?? "system"}</td>
                  <td className="px-3 py-2">{ev.target_user_id ?? "—"}</td>
                  <td className="px-3 py-2">{ev.project_id ?? "—"}</td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {ev.request_id ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:bg-secondary hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckIcon,
  CopyIcon,
  MailIcon,
  PlusIcon,
  Trash2Icon,
  UserPlusIcon,
} from "lucide-react";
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
import type { AuthUser, ProjectRecord, ProjectRole, UserView } from "@/types";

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

export function AssignedUsersSection({
  user,
  project,
}: {
  user: AuthUser;
  project: ProjectRecord;
}) {
  const qc = useQueryClient();
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);

  const membersQuery = useQuery({
    queryKey: ["members", project.id],
    queryFn: () => api.listProjectMembers(project.id),
  });

  const usersQuery = useQuery({
    queryKey: ["users"],
    queryFn: () => api.listUsers(),
    enabled: user.is_superadmin,
  });

  const members = membersQuery.data ?? [];
  const allUsers = usersQuery.data ?? [];

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["members", project.id] });
    void qc.invalidateQueries({ queryKey: ["invitations", project.id] });
    void qc.invalidateQueries({ queryKey: ["users"] });
    void qc.invalidateQueries({ queryKey: ["audit"] });
    void qc.invalidateQueries({ queryKey: ["auth", "me"] });
    void qc.invalidateQueries({ queryKey: ["projects", "cards"] });
  };

  const run = async (fn: () => Promise<unknown>, okMsg: string) => {
    try {
      await fn();
      toast.success(okMsg);
      invalidate();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Request failed.");
    }
  };

  return (
    <section className="overflow-hidden rounded-lg border border-border bg-card shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            Assigned users
            {!membersQuery.isLoading && (
              <span className="ml-2 rounded-full bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                {members.length}
              </span>
            )}
          </h3>
          <p className="text-xs text-muted-foreground">
            Members with access to {project.name}. At least one active owner is
            required.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            size="sm"
            onClick={() => setInviteOpen(true)}
            className="gap-1.5"
          >
            <UserPlusIcon className="size-3.5" aria-hidden />
            Invite link
          </Button>
        </div>
      </div>

      {membersQuery.isLoading ? (
        <div
          role="status"
          aria-label="Loading assigned users"
          className="divide-y divide-border"
        >
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-6 py-3">
              <Skeleton className="size-8 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-3 w-40" />
              </div>
              <Skeleton className="h-5 w-16 rounded-full" />
              <Skeleton className="h-8 w-24" />
              <Skeleton className="size-8" />
            </div>
          ))}
        </div>
      ) : members.length === 0 ? (
        <div className="px-6 py-10 text-center text-xs text-muted-foreground">
          No users assigned yet. Add an existing user or create an invite link.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-secondary/45 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-6 py-2.5">User</th>
                <th className="w-24 px-4 py-2.5">Status</th>
                <th className="w-36 px-4 py-2.5">Role</th>
                <th className="w-20 px-6 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {members.map((m) => (
                <tr
                  key={m.user_id}
                  className="transition-colors hover:bg-secondary/35"
                >
                  <td className="px-6 py-3">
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
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
                        m.is_active
                          ? "bg-done-soft text-done-400"
                          : "bg-secondary text-muted-foreground",
                      )}
                    >
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          m.is_active
                            ? "bg-done-500"
                            : "bg-muted-foreground/60",
                        )}
                        aria-hidden
                      />
                      {m.is_active ? "Active" : "Disabled"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <Select
                      value={m.role}
                      onValueChange={(v) =>
                        void run(
                          () =>
                            api.updateProjectMemberRole(
                              project.id,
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
                  <td className="px-6 py-3 text-right">
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove ${m.username}`}
                          className="size-8 text-muted-foreground hover:bg-alert-soft hover:text-destructive"
                        >
                          <Trash2Icon className="size-3.5" aria-hidden />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogTitle>
                          Remove {m.username}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          They will lose access to {project.name}. Projects must
                          keep at least one active owner.
                        </AlertDialogDescription>
                        <AlertDialogFooter>
                          <AlertDialogCancel asChild>
                            <Button variant="outline">Cancel</Button>
                          </AlertDialogCancel>
                          <AlertDialogActionDanger
                            onClick={() =>
                              void run(
                                () =>
                                  api.removeProjectMember(
                                    project.id,
                                    m.user_id,
                                  ),
                                "Member removed.",
                              )
                            }
                          >
                            Remove member
                          </AlertDialogActionDanger>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Sheet open={addMemberOpen} onOpenChange={setAddMemberOpen}>
        <SheetContent>
          <AddMemberSheetForm
            key={project.id}
            project={project}
            isSuperadmin={user.is_superadmin}
            allUsers={allUsers}
            existingMemberIds={new Set(members.map((m) => m.user_id))}
            onAdded={() => {
              invalidate();
              setAddMemberOpen(false);
            }}
          />
        </SheetContent>
      </Sheet>

      <Sheet open={inviteOpen} onOpenChange={setInviteOpen}>
        <SheetContent>
          <InviteSheetForm
            key={project.id}
            project={project}
            onCreated={invalidate}
          />
        </SheetContent>
      </Sheet>
    </section>
  );
}

export function AddMemberSheetForm({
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

export function InviteSheetForm({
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
  const [sentToEmail, setSentToEmail] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    try {
      const targetEmail = email.trim();
      const res = await api.createInvitation(project.id, {
        email: targetEmail,
        role,
      });
      if (res.email_sent) {
        setCreatedLink(null);
        setSentToEmail(targetEmail);
        toast.success(`Invitation email sent to ${targetEmail}.`);
      } else if (res.invite_token) {
        const link = `${window.location.origin}/invite#${res.invite_token}`;
        setSentToEmail(null);
        setCreatedLink(link);
        setCopied(false);
        toast.success("Invitation created.");
      } else {
        setCreatedLink(null);
        setSentToEmail(targetEmail);
        toast.success("Invitation created.");
      }
      setEmail("");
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

        {sentToEmail && (
          <div className="rounded-lg border border-done-500/30 bg-done-soft/50 p-3 text-xs text-foreground">
            <div className="flex items-center gap-1.5 font-medium">
              <MailIcon className="size-3.5 text-done-500" aria-hidden />
              Invitation email sent to{" "}
              <span className="font-mono">{sentToEmail}</span>.
            </div>
            <p className="mt-1 text-muted-foreground">
              The recipient can accept the single-use link directly from their
              inbox.
            </p>
          </div>
        )}

        {createdLink && (
          <div className="space-y-2 rounded-lg border border-border bg-secondary/50 p-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <MailIcon className="size-3.5 text-primary" aria-hidden />
              Copy this link now — it is only shown once.
            </div>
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
            {createdLink || sentToEmail ? "Done" : "Cancel"}
          </Button>
        </SheetClose>
        <Button type="submit" disabled={!email.trim() || submitting}>
          {submitting ? "Creating…" : "Create invite"}
        </Button>
      </SheetFooter>
    </form>
  );
}

import { useState } from "react";
import {
  KeyRoundIcon,
  KeyboardIcon,
  LogOutIcon,
  ShieldCheckIcon,
  Trash2Icon,
  UserIcon,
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, api } from "@/lib/api";
import type { AuthUser } from "@/types";

function initials(name: string): string {
  const clean = name.trim();
  if (!clean) return "?";
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function AccountPage({
  user,
  onUpdated,
  onSignedOut,
}: {
  user: AuthUser;
  onUpdated: (next: AuthUser) => void;
  onSignedOut: () => void;
}) {
  const [username, setUsername] = useState(user.username);
  const [email, setEmail] = useState(user.email);
  const [savingProfile, setSavingProfile] = useState(false);

  const [curPassword, setCurPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);

  const profileDirty =
    username.trim() !== user.username ||
    email.trim().toLowerCase() !== user.email.toLowerCase();

  const passwordValid =
    Boolean(curPassword) &&
    newPassword.length >= 8 &&
    newPassword === confirmPassword;

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileDirty) return;
    setSavingProfile(true);
    try {
      const patch: { username?: string; email?: string } = {};
      if (username.trim() !== user.username) patch.username = username.trim();
      if (email.trim().toLowerCase() !== user.email.toLowerCase()) {
        patch.email = email.trim();
      }
      const next = await api.updateMe(patch);
      onUpdated(next);
      toast.success("Profile updated.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not update profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordValid) return;
    setSavingPassword(true);
    try {
      await api.changePassword(curPassword, newPassword);
      setCurPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Password updated. Please sign in again.");
      onSignedOut();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Password change failed.");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogout = async (all: boolean) => {
    try {
      if (all) await api.logoutAll();
      else await api.logout();
      onSignedOut();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Sign out failed.");
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword) return;
    setDeleting(true);
    try {
      await api.deleteMe(deletePassword);
      toast.success("Your account has been deleted.");
      onSignedOut();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Could not delete account.",
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary-soft text-lg font-semibold text-primary">
            {initials(user.username)}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-xl font-semibold tracking-tight text-foreground">
                {user.username}
              </h2>
              <span className="font-mono text-xs text-muted-foreground">#{user.id}</span>
              {user.is_superadmin && (
                <Badge variant="primary" className="gap-1 text-[10px]">
                  <ShieldCheckIcon className="size-3" aria-hidden />
                  Admin
                </Badge>
              )}
            </div>
            <p className="truncate font-mono text-xs text-muted-foreground">
              {user.email}
            </p>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Press{" "}
          <kbd className="rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-[10px]">
            ⌘K
          </kbd>{" "}
          anywhere to jump
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="space-y-5">

      {/* Profile */}
      <section className="rounded-xl border border-border bg-card p-6 shadow-2xs">
        <div className="mb-4 flex items-center gap-2">
          <UserIcon className="size-4 text-primary" aria-hidden />
          <div>
            <h3 className="text-sm font-semibold text-foreground">Profile</h3>
            <p className="text-xs text-muted-foreground">
              ASCII-only username and email. Both must be unique across Sibita.
            </p>
          </div>
        </div>

        <form onSubmit={saveProfile} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="acct-username">Username</Label>
              <Input
                id="acct-username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="acct-email">Email</Label>
              <Input
                id="acct-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={!profileDirty || savingProfile}>
              {savingProfile ? "Saving…" : "Save profile"}
            </Button>
          </div>
        </form>
      </section>

      {/* Project memberships */}
      <section className="rounded-xl border border-border bg-card p-6 shadow-2xs">
        <h3 className="text-sm font-semibold text-foreground">Project memberships</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Your current roles across Sibita projects.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {user.memberships.length === 0 ? (
            <span className="text-xs text-muted-foreground">
              You are not assigned to any project yet.
            </span>
          ) : (
            user.memberships.map((m) => (
              <Badge key={m.project_id} variant="outline" className="text-xs">
                {m.project_name} · {m.role}
              </Badge>
            ))
          )}
        </div>
      </section>

      {/* Password */}
      <section className="rounded-xl border border-border bg-card p-6 shadow-2xs">
        <div className="mb-4 flex items-center gap-2">
          <KeyRoundIcon className="size-4 text-primary" aria-hidden />
          <div>
            <h3 className="text-sm font-semibold text-foreground">Change password</h3>
            <p className="text-xs text-muted-foreground">
              Updating your password signs out all active sessions.
            </p>
          </div>
        </div>

        <form onSubmit={savePassword} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="acct-cur-password">Current password</Label>
            <Input
              id="acct-cur-password"
              type="password"
              required
              autoComplete="current-password"
              value={curPassword}
              onChange={(e) => setCurPassword(e.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="acct-new-password">New password</Label>
              <Input
                id="acct-new-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="8+ characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="acct-confirm-password">Confirm new password</Label>
              <Input
                id="acct-confirm-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
          </div>
          {confirmPassword && newPassword !== confirmPassword && (
            <p className="text-xs text-destructive">New passwords do not match.</p>
          )}
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={!passwordValid || savingPassword}>
              {savingPassword ? "Updating…" : "Update password"}
            </Button>
          </div>
        </form>
      </section>

      {/* Sessions */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-6 shadow-2xs">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Sessions</h3>
          <p className="text-xs text-muted-foreground">
            Sign out of this browser or revoke every active session.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => void handleLogout(false)}
          >
            <LogOutIcon className="size-3.5" aria-hidden />
            Sign out
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-destructive hover:bg-alert-soft hover:text-destructive"
            onClick={() => void handleLogout(true)}
          >
            Sign out all
          </Button>
        </div>
      </section>

      {/* Danger zone: self-delete */}
      <section className="space-y-4 rounded-xl border border-alert-500/40 bg-alert-soft/30 p-6">
        <div>
          <h3 className="text-sm font-semibold text-destructive">Delete account</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Permanently deletes your account and revokes all sessions. Blocked if you are
            the last active superadmin or the last active owner of any project.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1 space-y-1.5">
            <Label htmlFor="acct-delete-password">Confirm with current password</Label>
            <Input
              id="acct-delete-password"
              type="password"
              autoComplete="current-password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="Enter current password"
            />
          </div>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={!deletePassword || deleting}
                className="gap-1.5"
              >
                <Trash2Icon className="size-3.5" aria-hidden />
                {deleting ? "Deleting…" : "Delete my account"}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogTitle>Delete your account?</AlertDialogTitle>
              <AlertDialogDescription>
                This permanently removes <strong>{user.email}</strong> and signs you out
                everywhere. This action cannot be undone.
              </AlertDialogDescription>
              <AlertDialogFooter>
                <AlertDialogCancel asChild>
                  <Button variant="outline">Cancel</Button>
                </AlertDialogCancel>
                <AlertDialogActionDanger onClick={() => void handleDeleteAccount()}>
                  Permanently delete
                </AlertDialogActionDanger>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </section>
        </div>

        {/* Right rail: real keyboard shortcuts */}
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <section className="rounded-lg border border-border bg-card p-5 shadow-2xs">
            <div className="mb-3 flex items-center gap-2">
              <KeyboardIcon className="size-4 text-primary" aria-hidden />
              <h3 className="text-sm font-semibold text-foreground">
                Triage Shortcuts
              </h3>
            </div>
            <ul className="space-y-2.5 text-xs">
              {(
                [
                  ["Command Palette", ["⌘K"]],
                  ["Next / Prev Issue", ["J", "K"]],
                  ["Assign to Me", ["A"]],
                  ["Focus Comment Box", ["M"]],
                ] as const
              ).map(([label, keys]) => (
                <li
                  key={label}
                  className="flex items-center justify-between gap-2 text-muted-foreground"
                >
                  <span>{label}</span>
                  <span className="inline-flex items-center gap-1">
                    {keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded-sm border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground"
                      >
                        {k}
                      </kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 border-t border-border pt-3 text-[11px] leading-relaxed text-muted-foreground">
              Issue shortcuts (<code className="font-mono">J</code>,{" "}
              <code className="font-mono">K</code>,{" "}
              <code className="font-mono">A</code>,{" "}
              <code className="font-mono">M</code>) are active in{" "}
              <strong className="font-medium text-foreground">
                All Issues → Triage
              </strong>
              .
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

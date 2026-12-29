import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, api } from "@/lib/api";

export function ResetPasswordPage({ onReset }: { onReset: () => void }) {
  const navigate = useNavigate();
  const [token] = useState(() => {
    const raw = window.location.hash.replace(/^#/, "").trim();
    if (raw) {
      // Strip the fragment immediately so it doesn't linger in browser history.
      window.history.replaceState(null, "", window.location.pathname);
    }
    return raw;
  });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(() =>
    token ? "" : "Missing or invalid password reset link.",
  );
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await api.resetPassword(token, password);
      onReset();
      toast.success("Password updated. Please sign in.");
      navigate("/tickets");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not reset password. The link may have expired.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight text-foreground">
          Reset Password
        </h1>

        {!token ? (
          <div className="mt-4 space-y-4">
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-alert-soft px-3 py-2 text-xs text-destructive"
            >
              {error}
            </p>
            <Button asChild variant="outline" className="w-full">
              <Link to="/tickets">Back to sign in</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-4">
            <p className="text-xs text-muted-foreground">
              Choose a new password (minimum 8 characters). All existing sessions
              will be signed out.
            </p>
            {error && (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-alert-soft px-3 py-2 text-xs text-destructive"
              >
                {error}
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="reset-password">New password</Label>
              <Input
                id="reset-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
                autoFocus
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reset-password-confirm">Confirm password</Label>
              <Input
                id="reset-password-confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                minLength={8}
                required
              />
            </div>
            <Button
              type="submit"
              className="w-full"
              disabled={password.length < 8 || confirm.length < 8 || submitting}
            >
              {submitting ? "Updating password…" : "Update password"}
            </Button>
            <Button asChild variant="ghost" className="w-full">
              <Link to="/tickets">Back to sign in</Link>
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

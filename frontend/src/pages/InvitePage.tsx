import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, api } from "@/lib/api";
import type { AuthUser, PreviewInvitation } from "@/types";

export function InvitePage({
  currentUser,
  onAccepted,
}: {
  currentUser: AuthUser | null;
  onAccepted: () => void;
}) {
  const navigate = useNavigate();
  const [token] = useState(() => {
    const raw = window.location.hash.replace(/^#/, "").trim();
    if (raw) {
      // Strip the fragment immediately so it doesn't linger in browser history.
      window.history.replaceState(null, "", window.location.pathname);
    }
    return raw;
  });
  const [preview, setPreview] = useState<PreviewInvitation | null>(null);
  const [error, setError] = useState(() => (token ? "" : "Missing invitation token."));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api
      .previewInvitation(token)
      .then((data) => {
        if (!cancelled) setPreview(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : "Invalid or expired invitation.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!preview || !token) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await api.acceptInvitation(
        preview.existing_user ? { token } : { token, username, password },
      );
      onAccepted();
      if (res.requires_login) {
        toast.success("Account created. Please sign in.");
        navigate("/tickets");
      } else {
        toast.success("Invitation accepted.");
        navigate(`/tickets?project_id=${res.project_id}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not accept invitation.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight text-foreground">
          Project Invitation
        </h1>

        {error && !preview && (
          <div className="mt-4 space-y-4">
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-alert-soft px-3 py-2 text-xs text-destructive"
            >
              {error}
            </p>
            <Button asChild variant="outline" className="w-full">
              <Link to="/tickets">Back to Sibita</Link>
            </Button>
          </div>
        )}

        {!error && !preview && (
          <p className="mt-4 text-sm text-muted-foreground">Validating invitation…</p>
        )}

        {preview && (
          <form onSubmit={submit} className="mt-4 space-y-4">
            <div className="rounded-lg border border-border bg-secondary/50 p-3 text-sm">
              <p className="text-foreground">
                Join <span className="font-semibold">{preview.project_name}</span> as{" "}
                <Badge variant="outline">{preview.role}</Badge>
              </p>
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                {preview.email}
              </p>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-alert-soft px-3 py-2 text-xs text-destructive"
              >
                {error}
              </p>
            )}

            {preview.existing_user ? (
              currentUser?.email.toLowerCase() === preview.email.toLowerCase() ? (
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? "Joining…" : "Accept invitation"}
                </Button>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    An account already exists for <strong>{preview.email}</strong>. Sign
                    in with that exact email address to accept.
                  </p>
                  <Button asChild variant="outline" className="w-full">
                    <Link to="/tickets">Go to sign in</Link>
                  </Button>
                </div>
              )
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="invite-username">Username (ASCII)</Label>
                  <Input
                    id="invite-username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. alice_01"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="invite-password">Password</Label>
                  <Input
                    id="invite-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={8}
                    required
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={!username.trim() || password.length < 8 || submitting}
                >
                  {submitting ? "Creating account…" : "Create account & join"}
                </Button>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

import { useState } from "react";
import { KeyRoundIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, api } from "@/lib/api";
import type { AuthUser } from "@/types";

export function AccessGate({
  onAuthenticated,
  notice,
}: {
  onAuthenticated: (user: AuthUser) => void;
  notice?: string;
}) {
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(notice ?? "");
  const [info, setInfo] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submitLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setError("");
    setInfo("");
    setSubmitting(true);
    try {
      const user = await api.login(email.trim(), password);
      onAuthenticated(user);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Invalid email or password.");
      } else if (err instanceof ApiError && err.status === 429) {
        setError("Too many login attempts. Please wait a minute.");
      } else if (err instanceof ApiError && err.status === 503) {
        setError("Authentication is busy. Please try again.");
      } else {
        setError(err instanceof ApiError ? err.message : "Sign-in failed.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const submitForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setError("");
    setInfo("");
    setSubmitting(true);
    try {
      const res = await api.forgotPassword(email.trim());
      setInfo(res.message);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError("Too many requests. Please wait a minute.");
      } else {
        setError(
          err instanceof ApiError
            ? err.message
            : "Could not request a password reset.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div
            className="flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground"
            aria-hidden
          >
            <KeyRoundIcon className="size-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-foreground">Sibita</h1>
            <p className="text-xs text-muted-foreground">
              {mode === "login"
                ? "Project intake & triage board"
                : "Reset your password"}
            </p>
          </div>
        </div>
        {mode === "login" ? (
          <form onSubmit={submitLogin} className="space-y-4">
            {error && (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-alert-soft px-3 py-2 text-xs text-destructive"
              >
                {error}
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="login-email">Email</Label>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
                required
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="login-password">Password</Label>
                <button
                  type="button"
                  onClick={() => {
                    setMode("forgot");
                    setError("");
                    setInfo("");
                  }}
                  className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <Button
              type="submit"
              className="w-full"
              disabled={!email.trim() || !password || submitting}
            >
              {submitting ? "Signing in…" : "Sign in"}
            </Button>
          </form>
        ) : (
          <form onSubmit={submitForgot} className="space-y-4">
            {error && (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-alert-soft px-3 py-2 text-xs text-destructive"
              >
                {error}
              </p>
            )}
            {info && (
              <p
                role="status"
                className="rounded-md border border-border bg-secondary/60 px-3 py-2 text-xs text-foreground"
              >
                {info}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Enter your account email and we&apos;ll send you a single-use link to
              choose a new password.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="forgot-email">Email</Label>
              <Input
                id="forgot-email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
                required
              />
            </div>
            <Button
              type="submit"
              className="w-full"
              disabled={!email.trim() || submitting}
            >
              {submitting ? "Sending link…" : "Send reset link"}
            </Button>
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError("");
                setInfo("");
              }}
              className="w-full text-center text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Back to sign in
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

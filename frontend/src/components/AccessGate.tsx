import { useState } from "react";
import { KeyRoundIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Login gate. Reuses the incumbent localStorage mechanism verbatim
 * (interim auth — the owner plans to redesign it).
 */
export function AccessGate({
  onUnlock,
  notice,
}: {
  onUnlock: (secret: string) => void;
  notice?: string;
}) {
  const [value, setValue] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (value.trim()) onUnlock(value.trim());
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          <div
            className="flex size-10 items-center justify-center rounded-[8px] bg-signal-500 font-bold text-white"
            aria-hidden
          >
            <KeyRoundIcon className="size-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Sibita</h1>
            <p className="text-xs text-ink-400">Project intake &amp; triage board</p>
          </div>
        </div>
        <form onSubmit={submit} className="space-y-4">
          {notice && (
            <p
              role="alert"
              className="rounded-[6px] border border-alert-500/40 bg-alert-500/10 px-3 py-2 text-xs text-alert-400"
            >
              {notice}
            </p>
          )}
          <div className="space-y-2">
            <label
              htmlFor="gate-secret"
              className="block text-xs font-semibold tracking-wide text-ink-300"
            >
              Admin secret
            </label>
            <Input
              id="gate-secret"
              type="password"
              autoComplete="current-password"
              placeholder="ADMIN_SECRET"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="font-mono"
              autoFocus
            />
            <p className="text-xs text-ink-400">Saved in this browser on this device.</p>
          </div>
          <Button type="submit" className="w-full" disabled={!value.trim()}>
            Unlock board
          </Button>
        </form>
      </div>
    </div>
  );
}

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  InfoIcon,
  SaveIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  ZapIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api } from "@/lib/api";
import type { AppSettings, AuthUser } from "@/types";

export function SettingsPage({ user }: { user: AuthUser }) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.getSettings(),
    enabled: user.is_superadmin,
  });

  if (!user.is_superadmin) {
    return (
      <div className="mx-auto max-w-2xl rounded-lg border border-dashed border-border bg-card p-10 text-center">
        <p className="text-sm font-semibold text-foreground">
          Superadmin access required
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Global runtime settings can only be viewed and updated by superadmins.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary shadow-2xs">
            <SlidersHorizontalIcon className="size-5" aria-hidden />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold tracking-tight text-foreground">
                Settings
              </h2>
              <Badge variant="outline" className="font-mono text-[10px]">
                global runtime
              </Badge>
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Tune rate limits, TTLs, and operational caps without restarting the
              server.
            </p>
          </div>
        </div>
      </div>

      {query.isLoading ? (
        <SettingsSkeleton />
      ) : query.isError || !query.data ? (
        <div className="rounded-lg border border-alert-500/30 bg-alert-soft px-6 py-10 text-center">
          <p className="text-sm font-medium text-alert-400">
            Could not load global settings.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => query.refetch()}
            className="mt-4"
          >
            Retry
          </Button>
        </div>
      ) : (
        <SettingsForm
          key={JSON.stringify(query.data)}
          initial={query.data}
          onSaved={(saved) => {
            qc.setQueryData(["settings"], saved);
            toast.success("Global settings saved and applied live.");
          }}
        />
      )}
    </div>
  );
}

function SettingsForm({
  initial,
  onSaved,
}: {
  initial: AppSettings;
  onSaved: (next: AppSettings) => void;
}) {
  const [draft, setDraft] = useState<AppSettings>(initial);

  const mutation = useMutation({
    mutationFn: (next: AppSettings) => api.updateSettings(next),
    onSuccess: onSaved,
    onError: (err) => {
      toast.error(
        err instanceof ApiError ? err.message : "Could not save settings.",
      );
    },
  });

  const setNum = (key: keyof AppSettings, raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    setDraft((prev) => ({
      ...prev,
      [key]: Number.isNaN(parsed) ? 0 : parsed,
    }));
  };

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const rateChanged =
    draft.ingest_rate_period_seconds !== initial.ingest_rate_period_seconds ||
    draft.ingest_rate_burst_size !== initial.ingest_rate_burst_size ||
    draft.login_rate_max_per_min !== initial.login_rate_max_per_min;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    mutation.mutate(draft);
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      {/* Ingest & Rate Limits */}
      <section className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-2xs">
        <div className="flex items-center gap-2">
          <ZapIcon className="size-4 text-primary" aria-hidden />
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Ingest &amp; Rate Limits
            </h3>
            <p className="text-xs text-muted-foreground">
              Lock-free per-key GCRA limiters backed by <code>governor</code>.
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <NumberField
            id="set-ingest-period"
            label="Ingest refill period (s)"
            hint="1–3600s per token"
            min={1}
            max={3600}
            value={draft.ingest_rate_period_seconds}
            onChange={(v) => setNum("ingest_rate_period_seconds", v)}
          />
          <NumberField
            id="set-ingest-burst"
            label="Ingest burst size"
            hint="1–1000 requests"
            min={1}
            max={1000}
            value={draft.ingest_rate_burst_size}
            onChange={(v) => setNum("ingest_rate_burst_size", v)}
          />
          <NumberField
            id="set-ingest-dedupe"
            label="Dedupe window (min)"
            hint="0 disables, max 1440"
            min={0}
            max={1440}
            value={draft.ingest_dedupe_minutes}
            onChange={(v) => setNum("ingest_dedupe_minutes", v)}
          />
        </div>

        <div className="flex items-start gap-2 rounded-md border border-border bg-secondary/45 px-3.5 py-2.5 text-xs text-muted-foreground">
          <InfoIcon className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
          <p>
            Saving a changed rate or burst value swaps the underlying{" "}
            <code className="font-mono">governor</code> limiter under{" "}
            <code className="font-mono">RwLock</code>, which resets active per-key
            buckets. Stale entries are cleaned every 300s via{" "}
            <code className="font-mono">retain_recent()</code> on ingest, auth, and
            invite limiters.
          </p>
        </div>
      </section>

      {/* Auth & Security */}
      <section className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-2xs">
        <div className="flex items-center gap-2">
          <ShieldCheckIcon className="size-4 text-primary" aria-hidden />
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Auth &amp; Security
            </h3>
            <p className="text-xs text-muted-foreground">
              Applies to new sessions, new invitations, and auth/invite rate checks.
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <NumberField
            id="set-session-ttl"
            label="Session TTL (days)"
            hint="1–90 days"
            min={1}
            max={90}
            value={draft.session_ttl_days}
            onChange={(v) => setNum("session_ttl_days", v)}
          />
          <NumberField
            id="set-invite-ttl"
            label="Invite TTL (days)"
            hint="1–90 days"
            min={1}
            max={90}
            value={draft.invite_ttl_days}
            onChange={(v) => setNum("invite_ttl_days", v)}
          />
          <NumberField
            id="set-login-rate"
            label="Auth / invite limit (per min)"
            hint="1–1000 req/min per key"
            min={1}
            max={1000}
            value={draft.login_rate_max_per_min}
            onChange={(v) => setNum("login_rate_max_per_min", v)}
          />
        </div>
      </section>

      {/* Limits & Delivery */}
      <section className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-2xs">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            Limits &amp; Delivery
          </h3>
          <p className="text-xs text-muted-foreground">
            API list caps and outbound test webhook timeout.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField
            id="set-max-list"
            label="Max tickets per list request"
            hint="10–5000 rows"
            min={10}
            max={5000}
            value={draft.max_list_limit}
            onChange={(v) => setNum("max_list_limit", v)}
          />
          <NumberField
            id="set-webhook-timeout"
            label="Webhook test timeout (s)"
            hint="1–60 seconds"
            min={1}
            max={60}
            value={draft.webhook_timeout_secs}
            onChange={(v) => setNum("webhook_timeout_secs", v)}
          />
        </div>
      </section>

      {/* Footer actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <p className="text-xs text-muted-foreground">
          {rateChanged
            ? "Rate/burst change pending — saving will reset affected limiter buckets."
            : "Infrastructure vars (DB path, port, origins, ingest key, SQLite cache_size) remain env-only."}
        </p>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!dirty || mutation.isPending}
            onClick={() => setDraft(initial)}
          >
            Reset
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={!dirty || mutation.isPending}
            className="gap-1.5"
          >
            <SaveIcon className="size-3.5" aria-hidden />
            {mutation.isPending ? "Saving…" : "Save settings"}
          </Button>
        </div>
      </div>
    </form>
  );
}

function NumberField({
  id,
  label,
  hint,
  min,
  max,
  value,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        required
        value={String(value)}
        onChange={(e) => onChange(e.target.value)}
        className="font-mono"
      />
      <p className="text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}

function SettingsSkeleton() {
  return (
    <div role="status" aria-label="Loading settings" className="space-y-5">
      {[3, 3, 2].map((cols, idx) => (
        <div
          key={idx}
          className="space-y-4 rounded-lg border border-border bg-card p-6"
        >
          <Skeleton className="h-4 w-40" />
          <div
            className={
              cols === 3 ? "grid gap-4 sm:grid-cols-3" : "grid gap-4 sm:grid-cols-2"
            }
          >
            {Array.from({ length: cols }).map((__, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-9 w-full" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

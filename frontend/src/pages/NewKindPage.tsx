import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { WizardShell } from "@/components/WizardShell";
import { Badge } from "@/components/ui/badge";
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
import { cn } from "@/lib/utils";
import type { AppRecord } from "@/types";

export function NewKindPage({
  apps,
  onCreated,
}: {
  apps: AppRecord[];
  onCreated: () => void;
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const preselectedAppId = params.get("app_id");

  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [scope, setScope] = useState<"global" | "app">(
    preselectedAppId ? "app" : "global",
  );
  const [appId, setAppId] = useState(
    preselectedAppId ?? (apps[0] ? String(apps[0].id) : ""),
  );
  const [name, setName] = useState("");

  const selectedApp = apps.find((a) => String(a.id) === appId) ?? apps[0];
  const canNext =
    step === 0
      ? scope === "global" || Boolean(selectedApp)
      : name.trim().length > 0;

  const backTo =
    scope === "app" && selectedApp ? `/kinds?app_id=${selectedApp.id}` : "/kinds";

  const submit = async () => {
    setSubmitting(true);
    try {
      if (scope === "app" && selectedApp) {
        await api.createAppKind(selectedApp.id, name.trim());
      } else {
        await api.createGlobalKind(name.trim());
      }
      onCreated();
      toast.success("Kind created.");
      navigate(backTo);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to create kind.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WizardShell
      title="New kind"
      subtitle="Add a global default kind or scope it strictly to one app."
      backTo={backTo}
      backLabel="Back to kinds"
      steps={["Scope", "Details", "Review"]}
      step={step}
      canNext={canNext}
      submitting={submitting}
      submitLabel="Create kind"
      onBack={() => setStep((s) => s - 1)}
      onNext={() => setStep((s) => s + 1)}
      onSubmit={submit}
    >
      {step === 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setScope("global")}
              aria-pressed={scope === "global"}
              className={cn(
                "rounded-lg border p-4 text-left transition-colors",
                scope === "global"
                  ? "border-signal-500 bg-signal-500/10"
                  : "border-ink-700 bg-ink-950/60 hover:border-ink-600",
              )}
            >
              <p className="text-sm font-medium text-ink-100">Global default</p>
              <p className="mt-1 text-xs text-ink-400">
                Available to every app that inherits global kinds.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setScope("app")}
              aria-pressed={scope === "app"}
              className={cn(
                "rounded-lg border p-4 text-left transition-colors",
                scope === "app"
                  ? "border-signal-500 bg-signal-500/10"
                  : "border-ink-700 bg-ink-950/60 hover:border-ink-600",
              )}
            >
              <p className="text-sm font-medium text-ink-100">App-specific</p>
              <p className="mt-1 text-xs text-ink-400">
                Scoped to one app. Overrides a global kind with the same name.
              </p>
            </button>
          </div>

          {scope === "app" &&
            (apps.length === 0 ? (
              <p className="text-xs text-alert-400">
                No apps exist yet.{" "}
                <Link to="/apps/new" className="underline">
                  Create an app first
                </Link>
                .
              </p>
            ) : (
              <div className="space-y-1.5">
                <Label>App</Label>
                <Select
                  value={selectedApp ? String(selectedApp.id) : ""}
                  onValueChange={setAppId}
                >
                  <SelectTrigger aria-label="Target app">
                    <SelectValue placeholder="Select app" />
                  </SelectTrigger>
                  <SelectContent>
                    {apps.map((a) => (
                      <SelectItem key={a.id} value={String(a.id)}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
        </>
      )}

      {step === 1 && (
        <div className="space-y-1.5">
          <Label htmlFor="wizard-kind-name">Kind name</Label>
          <Input
            id="wizard-kind-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. billing"
            autoFocus
            required
          />
          {name.trim() && (
            <div className="pt-2">
              <span className="mr-2 text-xs text-ink-400">Preview:</span>
              <Badge variant={scope === "app" ? "default" : "outline"}>
                {name.trim()}
              </Badge>
            </div>
          )}
        </div>
      )}

      {step === 2 && (
        <dl className="space-y-3 text-sm">
          <div className="flex items-center justify-between border-b border-ink-800 pb-2">
            <dt className="text-ink-400">Scope</dt>
            <dd>
              <Badge variant={scope === "app" ? "default" : "outline"}>{scope}</Badge>
            </dd>
          </div>
          {scope === "app" && selectedApp && (
            <div className="flex items-center justify-between border-b border-ink-800 pb-2">
              <dt className="text-ink-400">App</dt>
              <dd className="font-medium text-ink-100">{selectedApp.name}</dd>
            </div>
          )}
          <div className="flex items-center justify-between">
            <dt className="text-ink-400">Kind name</dt>
            <dd className="font-medium text-ink-100">{name.trim()}</dd>
          </div>
        </dl>
      )}
    </WizardShell>
  );
}

import { useState } from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { GlobalKindsPicker } from "@/components/GlobalKindsPicker";
import { WizardShell } from "@/components/WizardShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, api } from "@/lib/api";
import { kindLabel } from "@/lib/constants";
import type { KindRecord } from "@/types";

export function NewAppPage({
  globalKinds,
  onCreated,
}: {
  globalKinds: KindRecord[];
  onCreated: () => void;
}) {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState("");
  const [selectedGlobalIds, setSelectedGlobalIds] = useState<number[]>([]);
  const [kindInput, setKindInput] = useState("");
  const [localKinds, setLocalKinds] = useState<string[]>([]);

  const addKind = () => {
    const trimmed = kindInput.trim();
    if (!trimmed) return;
    if (localKinds.some((k) => k.toLowerCase() === trimmed.toLowerCase())) {
      setKindInput("");
      return;
    }
    setLocalKinds((prev) => [...prev, trimmed]);
    setKindInput("");
  };

  const totalSelected = selectedGlobalIds.length + localKinds.length;
  const canNext = step === 0 ? name.trim().length > 0 : totalSelected >= 1;

  const selectedGlobals = globalKinds.filter((k) =>
    selectedGlobalIds.includes(k.id),
  );

  const submit = async () => {
    if (totalSelected < 1) return;
    setSubmitting(true);
    try {
      const app = await api.createApp({
        name: name.trim(),
        global_kind_ids: selectedGlobalIds,
        local_kinds: localKinds,
      });
      onCreated();
      toast.success(`Created ${app.name}.`);
      navigate("/apps");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to create app.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WizardShell
      title="New app"
      subtitle="Name the app and pick at least one global or app-specific kind."
      backTo="/apps"
      backLabel="Back to apps"
      steps={["Identity", "Kinds", "Review"]}
      step={step}
      canNext={canNext}
      submitting={submitting}
      submitLabel="Create app"
      onBack={() => setStep((s) => s - 1)}
      onNext={() => setStep((s) => s + 1)}
      onSubmit={submit}
    >
      {step === 0 && (
        <div className="space-y-1.5">
          <Label htmlFor="wizard-app-name">App name</Label>
          <Input
            id="wizard-app-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. FitTrack"
            autoFocus
            required
          />
          <p className="text-xs text-ink-400">
            You can rename it later without breaking existing tickets or `/ingest`.
          </p>
        </div>
      )}

      {step === 1 && (
        <>
          <GlobalKindsPicker
            globalKinds={globalKinds}
            selectedIds={selectedGlobalIds}
            onChange={setSelectedGlobalIds}
          />

          <div className="space-y-2 border-t border-ink-800 pt-4">
            <Label htmlFor="wizard-init-kind">App-specific kinds (optional)</Label>
            <div className="flex gap-2">
              <Input
                id="wizard-init-kind"
                value={kindInput}
                onChange={(e) => setKindInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addKind();
                  }
                }}
                placeholder="e.g. billing"
              />
              <Button type="button" variant="outline" onClick={addKind} className="gap-1">
                <PlusIcon className="size-3.5" aria-hidden />
                Add
              </Button>
            </div>
            {localKinds.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {localKinds.map((k) => (
                  <Badge key={k} className="gap-1 pr-1">
                    {k}
                    <button
                      type="button"
                      aria-label={`Remove ${k}`}
                      onClick={() =>
                        setLocalKinds((prev) => prev.filter((item) => item !== k))
                      }
                      className="rounded hover:bg-ink-950/30"
                    >
                      <XIcon className="size-3" aria-hidden />
                    </button>
                  </Badge>
                ))}
              </div>
            )}
          </div>

          {totalSelected < 1 && (
            <p className="text-xs text-alert-400">
              Select at least 1 global kind or add an app-specific kind to continue.
            </p>
          )}
        </>
      )}

      {step === 2 && (
        <dl className="space-y-3 text-sm">
          <div className="flex items-center justify-between border-b border-ink-800 pb-2">
            <dt className="text-ink-400">App name</dt>
            <dd className="font-medium text-ink-100">{name.trim()}</dd>
          </div>
          <div className="border-b border-ink-800 pb-2">
            <dt className="mb-1.5 text-ink-400">Selected global kinds</dt>
            <dd className="flex flex-wrap gap-1.5">
              {selectedGlobals.length === 0 ? (
                <span className="text-xs text-ink-400">None</span>
              ) : (
                selectedGlobals.map((k) => (
                  <Badge key={k.id} variant="outline">
                    {kindLabel(k.name)}
                  </Badge>
                ))
              )}
            </dd>
          </div>
          <div>
            <dt className="mb-1.5 text-ink-400">App-specific kinds to create</dt>
            <dd className="flex flex-wrap gap-1.5">
              {localKinds.length === 0 ? (
                <span className="text-xs text-ink-400">None</span>
              ) : (
                localKinds.map((k) => <Badge key={k}>{k}</Badge>)
              )}
            </dd>
          </div>
        </dl>
      )}
    </WizardShell>
  );
}

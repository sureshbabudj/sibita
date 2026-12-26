import { useState } from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { GlobalKindsPicker } from "@/components/GlobalKindsPicker";
import {
  ProjectStatusesPicker,
  validateStatusWeights,
} from "@/components/ProjectStatusesPicker";
import { WizardShell } from "@/components/WizardShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, api } from "@/lib/api";
import {
  slugifyKey,
  type KindRecord,
  type LocalKindInput,
  type LocalStatusInput,
  type ProjectStatusInput,
  type StatusRecord,
} from "@/types";

export function NewProjectPage({
  globalKinds,
  globalStatuses,
  onCreated,
}: {
  globalKinds: KindRecord[];
  globalStatuses: StatusRecord[];
  onCreated: () => void;
}) {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState("");
  const [selectedGlobalIds, setSelectedGlobalIds] = useState<number[]>([]);
  const [kindName, setKindName] = useState("");
  const [kindKey, setKindKey] = useState("");
  const [localKinds, setLocalKinds] = useState<LocalKindInput[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<
    ProjectStatusInput[] | null
  >(null);
  const [statusName, setStatusName] = useState("");
  const [statusKey, setStatusKey] = useState("");
  const [statusWeight, setStatusWeight] = useState("10");
  const [localStatuses, setLocalStatuses] = useState<LocalStatusInput[]>([]);

  const activeStatuses: ProjectStatusInput[] =
    selectedStatuses ??
    globalStatuses
      .filter((s) => ["new", "in_progress", "done"].includes(s.key.toLowerCase()))
      .map((s) => ({ status_id: s.id, weight: s.default_weight }));

  const addLocalKind = () => {
    const n = kindName.trim();
    const k = (kindKey.trim() || slugifyKey(n)).toLowerCase();
    if (!n || !k) return;
    if (localKinds.some((x) => x.name.toLowerCase() === n.toLowerCase() || x.key === k)) {
      toast.error("Duplicate local kind name or key.");
      return;
    }
    setLocalKinds((prev) => [...prev, { name: n, key: k }]);
    setKindName("");
    setKindKey("");
  };

  const addLocalStatus = () => {
    const n = statusName.trim();
    const k = (statusKey.trim() || slugifyKey(n)).toLowerCase();
    const w = Number.parseInt(statusWeight, 10);
    if (!n || !k || Number.isNaN(w)) return;
    if (
      localStatuses.some((x) => x.name.toLowerCase() === n.toLowerCase() || x.key === k)
    ) {
      toast.error("Duplicate local status name or key.");
      return;
    }
    setLocalStatuses((prev) => [...prev, { name: n, key: k, weight: w }]);
    setStatusName("");
    setStatusKey("");
    setStatusWeight(String(w + 10));
  };

  const totalKinds = selectedGlobalIds.length + localKinds.length;
  const statusValidation = validateStatusWeights(
    activeStatuses,
    globalStatuses,
    localStatuses,
  );

  const canNext =
    step === 0
      ? name.trim().length > 0
      : step === 1
        ? totalKinds >= 1
        : step === 2
          ? !statusValidation.hasErrors
          : totalKinds >= 1 && !statusValidation.hasErrors;

  const selectedGlobals = globalKinds.filter((k) => selectedGlobalIds.includes(k.id));
  const orderedStatusNames = [
    ...activeStatuses.map((item) => ({
      name:
        globalStatuses.find((s) => s.id === item.status_id)?.name ??
        `#${item.status_id}`,
      weight: item.weight,
    })),
    ...localStatuses.map((l) => ({ name: l.name, weight: l.weight })),
  ]
    .sort((a, b) => a.weight - b.weight)
    .map((s) => s.name);

  const submit = async () => {
    if (totalKinds < 1 || statusValidation.hasErrors) return;
    setSubmitting(true);
    try {
      const project = await api.createProject({
        name: name.trim(),
        global_kind_ids: selectedGlobalIds,
        local_kinds: localKinds,
        statuses: activeStatuses,
        local_statuses: localStatuses,
      });
      onCreated();
      toast.success(`Created ${project.name}.`);
      navigate("/projects");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to create project.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WizardShell
      title="New project"
      subtitle="Name the project, pick its kinds, and configure its weighted swimlanes."
      backTo="/projects"
      backLabel="Back to projects"
      steps={["Identity", "Kinds", "Statuses", "Review"]}
      step={step}
      canNext={canNext}
      submitting={submitting}
      submitLabel="Create project"
      onBack={() => setStep((s) => s - 1)}
      onNext={() => setStep((s) => s + 1)}
      onSubmit={submit}
    >
      {step === 0 && (
        <div className="space-y-1.5">
          <Label htmlFor="wizard-project-name">Project name</Label>
          <Input
            id="wizard-project-name"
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
            <Label htmlFor="wizard-init-kind">Project-specific kinds (optional)</Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id="wizard-init-kind"
                value={kindName}
                onChange={(e) => {
                  setKindName(e.target.value);
                  setKindKey(slugifyKey(e.target.value));
                }}
                placeholder="Name (e.g. Billing Issue)"
                className="min-w-40 flex-1"
              />
              <Input
                aria-label="Local kind key"
                value={kindKey}
                onChange={(e) => setKindKey(e.target.value)}
                placeholder="key (e.g. billing_issue)"
                className="w-40 font-mono text-xs"
              />
              <Button type="button" variant="outline" onClick={addLocalKind} className="gap-1">
                <PlusIcon className="size-3.5" aria-hidden />
                Add
              </Button>
            </div>
            {localKinds.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {localKinds.map((k) => (
                  <Badge key={k.key} className="gap-1 pr-1">
                    {k.name}
                    <span className="font-mono text-[10px] opacity-75">({k.key})</span>
                    <button
                      type="button"
                      aria-label={`Remove ${k.name}`}
                      onClick={() =>
                        setLocalKinds((prev) => prev.filter((item) => item.key !== k.key))
                      }
                      className="rounded hover:bg-black/15"
                    >
                      <XIcon className="size-3" aria-hidden />
                    </button>
                  </Badge>
                ))}
              </div>
            )}
          </div>

          {totalKinds < 1 && (
            <p className="text-xs text-alert-400">
              Select at least 1 global kind or add a project-specific kind to continue.
            </p>
          )}
        </>
      )}

      {step === 2 && (
        <>
          <ProjectStatusesPicker
            globalStatuses={globalStatuses}
            draftLocalStatuses={localStatuses}
            selected={activeStatuses}
            onChange={setSelectedStatuses}
          />

          <div className="space-y-2 border-t border-ink-800 pt-4">
            <Label htmlFor="wizard-init-status">
              Project-specific statuses (optional)
            </Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id="wizard-init-status"
                value={statusName}
                onChange={(e) => {
                  setStatusName(e.target.value);
                  setStatusKey(slugifyKey(e.target.value));
                }}
                placeholder="Name (e.g. QA Check)"
                className="min-w-36 flex-1"
              />
              <Input
                aria-label="Local status key"
                value={statusKey}
                onChange={(e) => setStatusKey(e.target.value)}
                placeholder="key"
                className="w-32 font-mono text-xs"
              />
              <Input
                type="number"
                aria-label="Local status weight"
                value={statusWeight}
                onChange={(e) => setStatusWeight(e.target.value)}
                className="w-20 font-mono text-xs"
              />
              <Button
                type="button"
                variant="outline"
                onClick={addLocalStatus}
                className="gap-1"
              >
                <PlusIcon className="size-3.5" aria-hidden />
                Add
              </Button>
            </div>
            {localStatuses.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {localStatuses.map((s) => (
                  <Badge key={s.key} className="gap-1 pr-1">
                    {s.name}
                    <span className="font-mono text-[10px] opacity-75">
                      w:{s.weight}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${s.name}`}
                      onClick={() =>
                        setLocalStatuses((prev) =>
                          prev.filter((item) => item.key !== s.key),
                        )
                      }
                      className="rounded hover:bg-black/15"
                    >
                      <XIcon className="size-3" aria-hidden />
                    </button>
                  </Badge>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {step === 3 && (
        <dl className="space-y-3 text-sm">
          <div className="flex items-center justify-between border-b border-ink-800 pb-2">
            <dt className="text-ink-400">Project name</dt>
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
                    {k.name}
                  </Badge>
                ))
              )}
            </dd>
          </div>
          <div className="border-b border-ink-800 pb-2">
            <dt className="mb-1.5 text-ink-400">Project-specific kinds to create</dt>
            <dd className="flex flex-wrap gap-1.5">
              {localKinds.length === 0 ? (
                <span className="text-xs text-ink-400">None</span>
              ) : (
                localKinds.map((k) => <Badge key={k.key}>{k.name}</Badge>)
              )}
            </dd>
          </div>
          <div>
            <dt className="mb-1 text-ink-400">Swimlane order</dt>
            <dd className="font-medium text-ink-100">
              {orderedStatusNames.join(" → ")}
            </dd>
          </div>
        </dl>
      )}
    </WizardShell>
  );
}

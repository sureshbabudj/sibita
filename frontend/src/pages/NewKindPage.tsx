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
import { slugifyKey, type ProjectRecord } from "@/types";

export function NewKindPage({
  projects,
  onCreated,
}: {
  projects: ProjectRecord[];
  onCreated: () => void;
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const preselectedProjectId = params.get("project_id");

  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [scope, setScope] = useState<"global" | "project">(
    preselectedProjectId ? "project" : "global",
  );
  const [projectId, setProjectId] = useState(
    preselectedProjectId ?? (projects[0] ? String(projects[0].id) : ""),
  );
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);

  const selectedProject =
    projects.find((p) => String(p.id) === projectId) ?? projects[0];
  const canNext =
    step === 0
      ? scope === "global" || Boolean(selectedProject)
      : name.trim().length > 0 && key.trim().length > 0;

  const backTo =
    scope === "project" && selectedProject
      ? `/kinds?project_id=${selectedProject.id}`
      : "/kinds";

  const submit = async () => {
    setSubmitting(true);
    try {
      const payload = { name: name.trim(), key: key.trim() };
      if (scope === "project" && selectedProject) {
        await api.createProjectKind(selectedProject.id, payload);
      } else {
        await api.createGlobalKind(payload);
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
      subtitle="Add a global default kind or scope it strictly to one project."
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
                Reusable across any project that selects it.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setScope("project")}
              aria-pressed={scope === "project"}
              className={cn(
                "rounded-lg border p-4 text-left transition-colors",
                scope === "project"
                  ? "border-signal-500 bg-signal-500/10"
                  : "border-ink-700 bg-ink-950/60 hover:border-ink-600",
              )}
            >
              <p className="text-sm font-medium text-ink-100">Project-specific</p>
              <p className="mt-1 text-xs text-ink-400">
                Scoped strictly to one project.
              </p>
            </button>
          </div>

          {scope === "project" &&
            (projects.length === 0 ? (
              <p className="text-xs text-alert-400">
                No projects exist yet.{" "}
                <Link to="/projects/new" className="underline">
                  Create a project first
                </Link>
                .
              </p>
            ) : (
              <div className="space-y-1.5">
                <Label>Project</Label>
                <Select
                  value={selectedProject ? String(selectedProject.id) : ""}
                  onValueChange={setProjectId}
                >
                  <SelectTrigger aria-label="Target project">
                    <SelectValue placeholder="Select project" />
                  </SelectTrigger>
                  <SelectContent>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
        </>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="wizard-kind-name">Name</Label>
            <Input
              id="wizard-kind-name"
              value={name}
              onChange={(e) => {
                const v = e.target.value;
                setName(v);
                if (!keyTouched) setKey(slugifyKey(v));
              }}
              placeholder="e.g. Billing Issue"
              autoFocus
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wizard-kind-key">Key</Label>
            <Input
              id="wizard-kind-key"
              value={key}
              onChange={(e) => {
                setKeyTouched(true);
                setKey(e.target.value);
              }}
              placeholder="e.g. billing_issue"
              className="font-mono"
              required
            />
          </div>
        </div>
      )}

      {step === 2 && (
        <dl className="space-y-3 text-sm">
          <div className="flex items-center justify-between border-b border-ink-800 pb-2">
            <dt className="text-ink-400">Scope</dt>
            <dd>
              <Badge variant={scope === "project" ? "default" : "outline"}>
                {scope}
              </Badge>
            </dd>
          </div>
          {scope === "project" && selectedProject && (
            <div className="flex items-center justify-between border-b border-ink-800 pb-2">
              <dt className="text-ink-400">Project</dt>
              <dd className="font-medium text-ink-100">{selectedProject.name}</dd>
            </div>
          )}
          <div className="flex items-center justify-between border-b border-ink-800 pb-2">
            <dt className="text-ink-400">Name</dt>
            <dd className="font-medium text-ink-100">{name.trim()}</dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-ink-400">Key</dt>
            <dd className="font-mono text-xs text-ink-200">{key.trim()}</dd>
          </div>
        </dl>
      )}
    </WizardShell>
  );
}

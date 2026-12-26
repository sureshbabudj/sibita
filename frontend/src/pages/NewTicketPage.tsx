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
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api } from "@/lib/api";
import type { ProjectRecord } from "@/types";

export function NewTicketPage({
  projects,
  onCreated,
}: {
  projects: ProjectRecord[];
  onCreated: () => void;
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [projectId, setProjectId] = useState(() => params.get("project_id") ?? "");
  const [kindId, setKindId] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  const activeProject =
    projects.find((p) => String(p.id) === projectId) ?? projects[0];
  const kinds = activeProject?.kinds ?? [];
  const activeKind = kinds.find((k) => String(k.id) === kindId) ?? kinds[0];

  const handleProjectChange = (nextId: string) => {
    setProjectId(nextId);
    const nextProject = projects.find((p) => String(p.id) === nextId);
    setKindId(nextProject?.kinds[0] ? String(nextProject.kinds[0].id) : "");
  };

  const canNext =
    step === 0
      ? Boolean(activeProject && activeKind)
      : Boolean(activeProject && activeKind);

  const submit = async () => {
    if (!activeProject || !activeKind) return;
    setSubmitting(true);
    try {
      await api.ingestTicket(
        {
          project_id: activeProject.id,
          kind_id: activeKind.id,
          name,
          email,
          message,
          website: "",
        },
        localStorage.getItem("app_ingest_key") ?? "",
      );
      onCreated();
      toast.success("Ticket created.");
      navigate("/tickets");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          toast.error("Invalid APP_INGEST_KEY — check it in access settings.");
        } else if (err.status === 429) {
          toast.error("Rate limited or duplicate submission (wait 5 minutes).");
        } else {
          toast.error(err.message || `Failed to create ticket (${err.status}).`);
        }
      } else {
        toast.error("Could not reach the server.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WizardShell
      title="New ticket"
      subtitle="Submits through /ingest just like a landing page integration."
      backTo="/tickets"
      backLabel="Back to tickets"
      steps={["Project & kind", "Details", "Review"]}
      step={step}
      canNext={canNext}
      submitting={submitting}
      submitLabel="Create ticket"
      onBack={() => setStep((s) => s - 1)}
      onNext={() => setStep((s) => s + 1)}
      onSubmit={submit}
    >
      {step === 0 && (
        <>
          {projects.length === 0 ? (
            <p className="text-sm text-ink-300">
              No projects exist yet.{" "}
              <Link to="/projects/new" className="text-signal-300 underline">
                Create a project first
              </Link>
              .
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Project</Label>
                <Select
                  value={activeProject ? String(activeProject.id) : ""}
                  onValueChange={handleProjectChange}
                >
                  <SelectTrigger aria-label="Project">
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
              <div className="space-y-1.5">
                <Label>Kind</Label>
                <Select
                  value={activeKind ? String(activeKind.id) : ""}
                  onValueChange={setKindId}
                  disabled={kinds.length === 0}
                >
                  <SelectTrigger aria-label="Kind">
                    <SelectValue placeholder="No kinds configured" />
                  </SelectTrigger>
                  <SelectContent>
                    {kinds.map((k) => (
                      <SelectItem key={k.id} value={String(k.id)}>
                        {k.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          {activeProject && kinds.length === 0 && (
            <p className="text-xs text-alert-400">
              {activeProject.name} has no kinds yet.{" "}
              <Link
                to={`/kinds/new?project_id=${activeProject.id}`}
                className="underline hover:text-alert-300"
              >
                Create a kind for {activeProject.name}
              </Link>
              .
            </p>
          )}
        </>
      )}

      {step === 1 && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ticket-name">Name</Label>
              <Input
                id="ticket-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Optional"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ticket-email">Email</Label>
              <Input
                id="ticket-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Optional"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ticket-message">Message</Label>
            <Textarea
              id="ticket-message"
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe the request or issue…"
            />
          </div>
        </>
      )}

      {step === 2 && activeProject && activeKind && (
        <dl className="space-y-3 text-sm">
          <div className="flex items-center justify-between border-b border-ink-800 pb-2">
            <dt className="text-ink-400">Project</dt>
            <dd className="font-medium text-ink-100">
              {activeProject.name}{" "}
              <span className="font-mono text-xs text-ink-400">
                #{activeProject.id}
              </span>
            </dd>
          </div>
          <div className="flex items-center justify-between border-b border-ink-800 pb-2">
            <dt className="text-ink-400">Kind</dt>
            <dd className="flex items-center gap-2">
              <Badge>{activeKind.name}</Badge>
              <Badge variant="outline" className="text-[10px]">
                {activeKind.scope}
              </Badge>
            </dd>
          </div>
          <div className="flex items-center justify-between border-b border-ink-800 pb-2">
            <dt className="text-ink-400">From</dt>
            <dd className="text-ink-100">
              {name || "Anonymous"}
              {email ? ` (${email})` : ""}
            </dd>
          </div>
          <div>
            <dt className="mb-1 text-ink-400">Message</dt>
            <dd className="rounded-md bg-ink-950 p-3 text-ink-200">
              {message || "—"}
            </dd>
          </div>
        </dl>
      )}
    </WizardShell>
  );
}

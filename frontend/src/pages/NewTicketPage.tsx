import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { RichTextEditor, RichTextViewer } from "@/components/RichTextEditor";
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
import type { AuthUser, ProjectRecord } from "@/types";

export function NewTicketPage({
  user,
  projects,
  onCreated,
}: {
  user: AuthUser;
  projects: ProjectRecord[];
  onCreated: () => void;
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  // Only projects where the signed-in user holds explicit owner/editor membership.
  const writableProjects = projects.filter((p) =>
    user.memberships.some(
      (m) => m.project_id === p.id && (m.role === "owner" || m.role === "editor"),
    ),
  );

  const [projectId, setProjectId] = useState(() => params.get("project_id") ?? "");
  const [kindId, setKindId] = useState("");
  const [name, setName] = useState(user.username);
  const [email, setEmail] = useState(user.email);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  const activeProject =
    writableProjects.find((p) => String(p.id) === projectId) ?? writableProjects[0];
  const kinds = activeProject?.kinds ?? [];
  const activeKind = kinds.find((k) => String(k.id) === kindId) ?? kinds[0];

  const handleProjectChange = (nextId: string) => {
    setProjectId(nextId);
    const nextProject = writableProjects.find((p) => String(p.id) === nextId);
    setKindId(nextProject?.kinds[0] ? String(nextProject.kinds[0].id) : "");
  };

  const canNext =
    step === 0
      ? Boolean(activeProject && activeKind)
      : step === 1
        ? Boolean(title.trim())
        : true;

  const submit = async () => {
    if (!activeProject || !activeKind || !title.trim()) return;
    setSubmitting(true);
    try {
      await api.createTicket({
        project_id: activeProject.id,
        kind_id: activeKind.id,
        title: title.trim(),
        description,
        name: name.trim(),
        email: email.trim(),
      });
      onCreated();
      toast.success("Issue created.");
      navigate(`/tickets?project_id=${activeProject.id}`);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Could not reach the server.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WizardShell
      title="New issue"
      subtitle="Creates an issue directly in a project where you are an owner or editor."
      backTo="/tickets"
      backLabel="Back to board"
      steps={["Project & kind", "Details", "Review"]}
      step={step}
      canNext={canNext}
      submitting={submitting}
      submitLabel="Create issue"
      onBack={() => setStep((s) => s - 1)}
      onNext={() => setStep((s) => s + 1)}
      onSubmit={submit}
    >
      {step === 0 && (
        <>
          {writableProjects.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              You must be an <strong>owner</strong> or <strong>editor</strong> on a
              project to create an issue.{" "}
              {user.is_superadmin ? (
                <Link to="/team" className="text-primary underline">
                  Assign yourself in Team &amp; Access
                </Link>
              ) : (
                "Ask a project owner to grant access."
              )}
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
                    {writableProjects.map((p) => (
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
            <p className="text-xs text-destructive">
              {activeProject.name} has no kinds yet.{" "}
              <Link
                to={`/kinds/new?project_id=${activeProject.id}`}
                className="underline"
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
          <div className="space-y-1.5">
            <Label htmlFor="ticket-title">
              Title <span className="text-destructive">*</span>
            </Label>
            <Input
              id="ticket-title"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Short summary of the issue…"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ticket-name">Reporter name</Label>
              <Input
                id="ticket-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ticket-email">Reporter email</Label>
              <Input
                id="ticket-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ticket-description">
              Description{" "}
              <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <RichTextEditor
              id="ticket-description"
              rows={5}
              maxLength={2000}
              value={description}
              onChange={setDescription}
              placeholder="Add steps to reproduce, context, or details (supports Markdown)…"
              ariaLabel="Description"
            />
          </div>
        </>
      )}

      {step === 2 && activeProject && activeKind && (
        <dl className="space-y-3 text-sm">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <dt className="text-muted-foreground">Project</dt>
            <dd className="font-medium text-foreground">
              {activeProject.name}{" "}
              <span className="font-mono text-xs text-muted-foreground">
                #{activeProject.id}
              </span>
            </dd>
          </div>
          <div className="flex items-center justify-between border-b border-border pb-2">
            <dt className="text-muted-foreground">Kind</dt>
            <dd className="flex items-center gap-2">
              <Badge>{activeKind.name}</Badge>
              <Badge variant="outline" className="text-[10px]">
                {activeKind.scope}
              </Badge>
            </dd>
          </div>
          <div className="flex items-center justify-between border-b border-border pb-2">
            <dt className="text-muted-foreground">From</dt>
            <dd className="text-foreground">
              {name || user.username}
              {email ? ` (${email})` : ""}
            </dd>
          </div>
          <div className="border-b border-border pb-2">
            <dt className="mb-1 text-muted-foreground">Title</dt>
            <dd className="font-semibold text-foreground">{title.trim()}</dd>
          </div>
          <div>
            <dt className="mb-1 text-muted-foreground">Description</dt>
            <dd className="rounded-md bg-secondary/50 p-3 text-foreground">
              {description.trim() ? <RichTextViewer content={description} /> : "—"}
            </dd>
          </div>
        </dl>
      )}
    </WizardShell>
  );
}

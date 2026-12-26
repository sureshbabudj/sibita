import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ProjectRecord, Ticket, TicketPatch } from "@/types";

export function TicketEditDialog({
  ticket,
  projects,
  open,
  onOpenChange,
  onSave,
}: {
  ticket: Ticket;
  projects: ProjectRecord[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (id: number, patch: TicketPatch) => void;
}) {
  const [draft, setDraft] = useState<Ticket>(ticket);
  const selectedProject = projects.find((p) => p.id === draft.project_id);
  const kinds = selectedProject?.kinds ?? [];
  const statuses = selectedProject?.statuses ?? [];

  const handleProjectChange = (rawId: string) => {
    const nextProjectId = Number(rawId);
    const nextProject = projects.find((p) => p.id === nextProjectId);
    const keepKind = nextProject?.kinds.some((k) => k.id === draft.kind_id);
    const fallbackKind = nextProject?.kinds[0];
    const keepStatus = nextProject?.statuses.some((s) => s.id === draft.status_id);
    const fallbackStatus = nextProject?.statuses[0];
    setDraft({
      ...draft,
      project_id: nextProjectId,
      project_name: nextProject?.name ?? draft.project_name,
      kind_id: keepKind ? draft.kind_id : (fallbackKind?.id ?? 0),
      kind_name: keepKind ? draft.kind_name : (fallbackKind?.name ?? ""),
      kind_key: keepKind ? draft.kind_key : (fallbackKind?.key ?? ""),
      status_id: keepStatus ? draft.status_id : (fallbackStatus?.id ?? 0),
      status_name: keepStatus ? draft.status_name : (fallbackStatus?.name ?? ""),
      status_key: keepStatus ? draft.status_key : (fallbackStatus?.key ?? ""),
    });
  };

  const handleKindChange = (rawId: string) => {
    const nextKindId = Number(rawId);
    const nextKind = kinds.find((k) => k.id === nextKindId);
    setDraft({
      ...draft,
      kind_id: nextKindId,
      kind_name: nextKind?.name ?? draft.kind_name,
      kind_key: nextKind?.key ?? draft.kind_key,
    });
  };

  const handleStatusChange = (rawId: string) => {
    const nextStatusId = Number(rawId);
    const nextStatus = statuses.find((s) => s.id === nextStatusId);
    setDraft({
      ...draft,
      status_id: nextStatusId,
      status_name: nextStatus?.name ?? draft.status_name,
      status_key: nextStatus?.key ?? draft.status_key,
    });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.kind_id || !draft.status_id) return;
    onSave(draft.id, {
      project_id: draft.project_id,
      kind_id: draft.kind_id,
      status_id: draft.status_id,
      name: draft.name,
      email: draft.email,
      title: draft.title,
      description: draft.description,
      priority: draft.priority,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit issue #{ticket.id}</DialogTitle>
          <DialogDescription>
            {ticket.kind_name} · {ticket.project_name}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Project</Label>
              <Select
                value={String(draft.project_id)}
                onValueChange={handleProjectChange}
              >
                <SelectTrigger aria-label="Project">
                  <SelectValue />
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
                value={draft.kind_id ? String(draft.kind_id) : ""}
                onValueChange={handleKindChange}
                disabled={kinds.length === 0}
              >
                <SelectTrigger aria-label="Kind">
                  <SelectValue placeholder="No kinds" />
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
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select
                value={draft.status_id ? String(draft.status_id) : ""}
                onValueChange={handleStatusChange}
                disabled={statuses.length === 0}
              >
                <SelectTrigger aria-label="Status">
                  <SelectValue placeholder="No statuses" />
                </SelectTrigger>
                <SelectContent>
                  {statuses.map((s) => (
                    <SelectItem key={s.id} value={String(s.id)}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Field label="Name" htmlFor="edit-name">
              <Input
                id="edit-name"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Field>
            <Field label="Email" htmlFor="edit-email">
              <Input
                id="edit-email"
                type="email"
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Description" htmlFor="edit-description">
            <Textarea
              id="edit-description"
              rows={4}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!draft.kind_id || !draft.status_id}>
              Save changes
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

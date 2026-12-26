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
import type { AppRecord, Ticket, TicketPatch } from "@/types";

export function TicketEditDialog({
  ticket,
  apps,
  open,
  onOpenChange,
  onSave,
}: {
  ticket: Ticket;
  apps: AppRecord[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (id: number, patch: TicketPatch) => void;
}) {
  const [draft, setDraft] = useState<Ticket>(ticket);
  const selectedApp = apps.find((a) => a.id === draft.app_id);
  const kinds = selectedApp?.kinds ?? [];
  const statuses = selectedApp?.statuses ?? [];

  const handleAppChange = (rawId: string) => {
    const nextAppId = Number(rawId);
    const nextApp = apps.find((a) => a.id === nextAppId);
    const keepKind = nextApp?.kinds.some((k) => k.id === draft.kind_id);
    const fallbackKind = nextApp?.kinds[0];
    const keepStatus = nextApp?.statuses.some((s) => s.id === draft.status_id);
    const fallbackStatus = nextApp?.statuses[0];
    setDraft({
      ...draft,
      app_id: nextAppId,
      app_name: nextApp?.name ?? draft.app_name,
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
      app_id: draft.app_id,
      kind_id: draft.kind_id,
      status_id: draft.status_id,
      name: draft.name,
      email: draft.email,
      message: draft.message,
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
            {ticket.kind_name} · {ticket.app_name}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>App</Label>
              <Select value={String(draft.app_id)} onValueChange={handleAppChange}>
                <SelectTrigger aria-label="App">
                  <SelectValue />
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
          <Field label="Message" htmlFor="edit-message">
            <Textarea
              id="edit-message"
              rows={4}
              value={draft.message}
              onChange={(e) => setDraft({ ...draft, message: e.target.value })}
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

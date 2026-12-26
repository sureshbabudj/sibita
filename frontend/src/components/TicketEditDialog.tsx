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
import { kindLabel } from "@/lib/constants";
import type { AppRecord, Ticket, TicketPatch } from "@/types";

/**
 * Caller mounts this with `key={ticket.id}` so local draft state resets
 * whenever a different ticket is opened.
 */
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

  const handleAppChange = (rawId: string) => {
    const nextAppId = Number(rawId);
    const nextApp = apps.find((a) => a.id === nextAppId);
    const keepKind = nextApp?.kinds.some((k) => k.id === draft.kind_id);
    const fallbackKind = nextApp?.kinds[0];
    setDraft({
      ...draft,
      app_id: nextAppId,
      app_name: nextApp?.name ?? draft.app_name,
      kind_id: keepKind ? draft.kind_id : (fallbackKind?.id ?? 0),
      kind_name: keepKind ? draft.kind_name : (fallbackKind?.name ?? ""),
    });
  };

  const handleKindChange = (rawId: string) => {
    const nextKindId = Number(rawId);
    const nextKind = kinds.find((k) => k.id === nextKindId);
    setDraft({
      ...draft,
      kind_id: nextKindId,
      kind_name: nextKind?.name ?? draft.kind_name,
    });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.kind_id) return;
    onSave(draft.id, {
      app_id: draft.app_id,
      kind_id: draft.kind_id,
      name: draft.name,
      email: draft.email,
      message: draft.message,
      status: draft.status,
      priority: draft.priority,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit ticket #{ticket.id}</DialogTitle>
          <DialogDescription>
            {kindLabel(ticket.kind_name)} · {ticket.app_name}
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
                      {kindLabel(k.name)}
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
            <Button type="submit" disabled={!draft.kind_id}>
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

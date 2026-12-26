import { useState } from "react";
import { PencilIcon, Trash2Icon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogActionDanger,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { priorityLabel } from "@/lib/constants";
import { formatTimestamp } from "@/lib/tickets";
import type { Ticket, TicketPriority } from "@/types";

export function TicketRow({
  ticket,
  onUpdate,
  onDelete,
  onEdit,
  fresh,
}: {
  ticket: Ticket;
  onUpdate: (id: number, patch: Partial<Ticket>) => void;
  onDelete: (id: number) => void;
  onEdit: (t: Ticket) => void;
  fresh?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const isDone = ticket.status_key.toLowerCase() === "done";

  return (
    <li className={cnRow(isDone, fresh)} data-testid="ticket-row">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="font-mono text-xs text-ink-400">
          {String(ticket.id).padStart(4, "0")}
        </span>
        <PriorityLamp priority={ticket.priority} />
        <Badge variant="outline" className="font-mono text-[11px]">
          {ticket.project_name}
        </Badge>
        <Badge>{ticket.kind_name}</Badge>
        <Badge variant="outline">{ticket.status_name}</Badge>
        <span className="min-w-0 truncate text-sm font-medium text-ink-100">
          {ticket.name || "Anonymous"}
        </span>
        {ticket.email && (
          <span className="truncate text-xs text-ink-400">{ticket.email}</span>
        )}
      </div>

      {ticket.title && (
        <p className="mt-1.5 text-sm font-medium text-ink-100">{ticket.title}</p>
      )}
      {ticket.description && (
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-300">
          {ticket.description}
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Select
          value={ticket.priority}
          onValueChange={(v) => onUpdate(ticket.id, { priority: v })}
        >
          <SelectTrigger
            className="h-9 w-[8.5rem] text-xs sm:h-7"
            aria-label={`Priority for ${ticket.project_name} #${ticket.id}`}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(["low", "normal", "high"] as TicketPriority[]).map((p) => (
              <SelectItem key={p} value={p}>
                {priorityLabel(p)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <span className="flex-1" />

        <span className="font-mono text-[11px] text-ink-400">
          {formatTimestamp(ticket.created_at)}
        </span>

        <Button
          variant="ghost"
          size="sm"
          onClick={() => onEdit(ticket)}
          className="gap-1.5 text-xs max-sm:h-9"
        >
          <PencilIcon className="size-3.5" aria-hidden />
          Edit
        </Button>

        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 text-xs text-alert-400 hover:bg-alert-soft hover:text-alert-400 max-sm:h-9"
            >
              <Trash2Icon className="size-3.5" aria-hidden />
              Delete
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogTitle>Delete ticket #{ticket.id}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the {ticket.project_name} ticket from{" "}
              {ticket.name || "Anonymous"}. This action cannot be undone.
            </AlertDialogDescription>
            <AlertDialogFooter>
              <AlertDialogCancel asChild>
                <Button variant="outline">Cancel</Button>
              </AlertDialogCancel>
              <AlertDialogActionDanger onClick={() => onDelete(ticket.id)}>
                Delete ticket
              </AlertDialogActionDanger>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </li>
  );
}

function cnRow(isDone: boolean, fresh?: boolean) {
  return [
    "group relative rounded-lg border px-4 py-3 transition-colors",
    isDone ? "border-ink-800/70 bg-ink-900/40" : "border-ink-800 bg-ink-900",
    fresh ? "signal-sweep" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function PriorityLamp({ priority }: { priority: string }) {
  return (
    <span
      title={priorityLabel(priority)}
      aria-label={`Priority: ${priorityLabel(priority)}`}
      className={cnLamp(priority)}
    />
  );
}

function cnLamp(priority: string) {
  const base = "size-2 shrink-0 rounded-full";
  switch (priority) {
    case "high":
      return `${base} bg-alert-500`;
    case "normal":
      return `${base} bg-signal-400`;
    case "low":
      return `${base} bg-done-500`;
    default:
      return `${base} bg-ink-500`;
  }
}

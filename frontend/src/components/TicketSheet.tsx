import { IssueDetailContent } from "@/components/IssueDetailContent";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import type { AuthUser, ProjectRecord, Ticket } from "@/types";

export function TicketSheet({
  ticket,
  user,
  projects,
  open,
  canEdit,
  canDelete,
  onOpenChange,
}: {
  ticket: Ticket;
  user: AuthUser;
  projects: ProjectRecord[];
  open: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full max-w-2xl overflow-y-auto p-6">
        <SheetTitle className="sr-only">
          Issue #{String(ticket.id).padStart(4, "0")}
        </SheetTitle>
        <IssueDetailContent
          key={ticket.id}
          ticket={ticket}
          user={user}
          projects={projects}
          canEdit={canEdit}
          canDelete={canDelete}
          layout="sheet"
          onNavigateFullPage={() => onOpenChange(false)}
          onDeleted={() => onOpenChange(false)}
        />
      </SheetContent>
    </Sheet>
  );
}

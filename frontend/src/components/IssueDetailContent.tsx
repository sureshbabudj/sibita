import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderIcon,
  LinkIcon,
  MessageSquareIcon,
  PaperclipIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  Share2Icon,
  TagIcon,
  Trash2Icon,
  UserIcon,
  UserPlusIcon,
  XIcon,
} from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { RichTextEditor, RichTextViewer } from "@/components/RichTextEditor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ApiError, api } from "@/lib/api";
import { priorityLabel } from "@/lib/constants";
import { formatTimestamp } from "@/lib/tickets";
import { cn } from "@/lib/utils";
import type {
  AuthUser,
  ProjectRecord,
  Ticket,
  TicketAssignee,
  TicketPatch,
  TicketPriority,
} from "@/types";

type ActivityTab = "all" | "comments" | "worklog" | "history" | "activity";

const FOLDER_BG = [
  "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  "bg-sky-500/15 text-sky-600 dark:text-sky-400",
  "bg-violet-500/15 text-violet-600 dark:text-violet-400",
  "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  "bg-rose-500/15 text-rose-600 dark:text-rose-400",
  "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400",
  "bg-teal-500/15 text-teal-600 dark:text-teal-400",
];

function relativeTime(raw: string): string {
  const normalized = raw.includes("T") ? raw : raw.replace(" ", "T") + "Z";
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) return raw;
  const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (sec < 60) return "Just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hour${hr === 1 ? "" : "s"} ago`;
  const days = Math.floor(hr / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  return formatTimestamp(raw);
}

function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function issueHeadline(ticket: Ticket): string {
  if (ticket.title.trim()) return ticket.title.trim();
  const firstLine = ticket.description
    .split("\n")[0]
    ?.replace(/^[#>*\-\s]+/, "")
    .replace(/(\*\*|~~|`|\*)/g, "")
    .trim();
  if (firstLine) return firstLine.length > 96 ? `${firstLine.slice(0, 96)}…` : firstLine;
  return ticket.name || `Issue #${ticket.id}`;
}

function issueResolution(statusKey: string): string {
  const k = statusKey.toLowerCase();
  if (k === "done") return "Resolved";
  if (k === "rejected") return "Won't fix";
  return "Unresolved";
}

function parseLabels(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function IssueDetailContent({
  ticket,
  user,
  projects,
  canEdit,
  canDelete,
  layout = "page",
  onNavigateFullPage,
  onDeleted,
}: {
  ticket: Ticket;
  user: AuthUser;
  projects: ProjectRecord[];
  canEdit: boolean;
  canDelete: boolean;
  layout?: "page" | "sheet";
  onNavigateFullPage?: () => void;
  onDeleted: () => void;
}) {
  const qc = useQueryClient();
  const isSheet = layout === "sheet";
  const commentInputId = `comment-composer-${layout}-${ticket.id}`;

  const [isEditing, setIsEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(ticket.title);
  const [draftDescription, setDraftDescription] = useState(ticket.description);
  const [draftName, setDraftName] = useState(ticket.name);
  const [draftEmail, setDraftEmail] = useState(ticket.email);

  const [editingTitle, setEditingTitle] = useState(false);
  const [inlineTitle, setInlineTitle] = useState(ticket.title);

  const [editingReporter, setEditingReporter] = useState(false);
  const [reporterName, setReporterName] = useState(ticket.name);
  const [reporterEmail, setReporterEmail] = useState(ticket.email);

  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [editingCommentBody, setEditingCommentBody] = useState("");

  const [editingLogId, setEditingLogId] = useState<number | null>(null);
  const [editingLogMinutes, setEditingLogMinutes] = useState("");
  const [editingLogNote, setEditingLogNote] = useState("");

  const [activityTab, setActivityTab] = useState<ActivityTab>("comments");
  const [commentBody, setCommentBody] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const [showLabelInput, setShowLabelInput] = useState(false);

  const [workMinutes, setWorkMinutes] = useState("30");
  const [workNote, setWorkNote] = useState("");

  const [moreOpen, setMoreOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const detailsQuery = useQuery({
    queryKey: ["ticket-details", ticket.id],
    queryFn: () => api.getTicketDetails(ticket.id),
  });

  const details = detailsQuery.data;
  const project = projects.find((p) => p.id === ticket.project_id);
  const statuses = project?.statuses ?? [];
  const kinds = project?.kinds ?? [];
  const labels = parseLabels(ticket.labels);
  const isMemberOfProject = Boolean(
    details?.assignees.some((a) => a.id === user.id),
  );

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ["ticket", ticket.id] });
    void qc.invalidateQueries({ queryKey: ["ticket-details", ticket.id] });
    void qc.invalidateQueries({ queryKey: ["tickets"] });
  };

  const updateMutation = useMutation({
    mutationFn: (patch: TicketPatch) => api.updateTicket(ticket.id, patch),
    onSuccess: refreshAll,
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Update failed.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.deleteTicket(ticket.id),
    onSuccess: () => {
      toast.success("Issue deleted.");
      onDeleted();
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Delete failed.");
    },
  });

  const commentMutation = useMutation({
    mutationFn: (body: string) => api.createComment(ticket.id, body),
    onSuccess: () => {
      setCommentBody("");
      refreshAll();
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Could not add comment.");
    },
  });

  const updateCommentMutation = useMutation({
    mutationFn: ({ commentId, body }: { commentId: number; body: string }) =>
      api.updateComment(ticket.id, commentId, body),
    onSuccess: () => {
      setEditingCommentId(null);
      refreshAll();
      toast.success("Comment updated.");
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Could not update comment.");
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId: number) => api.deleteComment(ticket.id, commentId),
    onSuccess: refreshAll,
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Could not delete comment.");
    },
  });

  const workLogMutation = useMutation({
    mutationFn: (payload: { minutes: number; note: string }) =>
      api.createWorkLog(ticket.id, payload),
    onSuccess: () => {
      setWorkNote("");
      refreshAll();
      toast.success("Work logged.");
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Could not log work.");
    },
  });

  const updateWorkLogMutation = useMutation({
    mutationFn: ({
      logId,
      minutes,
      note,
    }: {
      logId: number;
      minutes: number;
      note: string;
    }) => api.updateWorkLog(ticket.id, logId, { minutes, note }),
    onSuccess: () => {
      setEditingLogId(null);
      refreshAll();
      toast.success("Work log updated.");
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Could not update work log.");
    },
  });

  const deleteWorkLogMutation = useMutation({
    mutationFn: (logId: number) => api.deleteWorkLog(ticket.id, logId),
    onSuccess: refreshAll,
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Could not delete work log.");
    },
  });

  const voteMutation = useMutation({
    mutationFn: () => api.toggleVote(ticket.id),
    onSuccess: refreshAll,
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Could not update vote.");
    },
  });

  const watchMutation = useMutation({
    mutationFn: () => api.toggleWatch(ticket.id),
    onSuccess: refreshAll,
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Could not update watcher.");
    },
  });

  const focusComment = () => {
    setActivityTab("comments");
    requestAnimationFrame(() => document.getElementById(commentInputId)?.focus());
  };

  // Pro tip: press `m` outside editable fields to jump to the comment editor.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "m" && e.key !== "M") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      setActivityTab("comments");
      requestAnimationFrame(() => document.getElementById(commentInputId)?.focus());
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commentInputId]);

  const issueUrl = `${window.location.origin}/tickets/${ticket.id}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(issueUrl);
      toast.success("Issue link copied.");
    } catch {
      toast.error("Could not copy link.");
    }
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ ticket, details }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `issue-${ticket.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setExportOpen(false);
  };

  const copyMarkdown = async () => {
    const md = [
      `# #${String(ticket.id).padStart(4, "0")} — ${issueHeadline(ticket)}`,
      `- **Project:** ${ticket.project_name}`,
      `- **Type:** ${ticket.kind_name}`,
      `- **Status:** ${ticket.status_name}`,
      `- **Priority:** ${priorityLabel(ticket.priority)}`,
      `- **Reporter:** ${ticket.name || "Anonymous"}${ticket.email ? ` (${ticket.email})` : ""}`,
      `- **Assignee:** ${ticket.assignee_username ?? "Unassigned"}`,
      labels.length > 0 ? `- **Labels:** ${labels.join(", ")}` : null,
      "",
      ticket.description,
    ]
      .filter((line) => line !== null)
      .join("\n");
    try {
      await navigator.clipboard.writeText(md);
      toast.success("Markdown copied.");
    } catch {
      toast.error("Could not copy Markdown.");
    }
    setExportOpen(false);
  };

  const addLabel = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = labelInput.trim();
    if (!cleaned) return;
    const next = [...new Set([...labels, cleaned])].join(",");
    updateMutation.mutate(
      { labels: next },
      {
        onSuccess: () => {
          setLabelInput("");
          setShowLabelInput(false);
        },
      },
    );
  };

  const removeLabel = (target: string) => {
    const next = labels.filter((l) => l !== target).join(",");
    updateMutation.mutate({ labels: next });
  };

  const saveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim()) return;
    updateMutation.mutate(
      {
        title: draftTitle.trim(),
        description: draftDescription,
        name: draftName,
        email: draftEmail,
      },
      {
        onSuccess: () => {
          setIsEditing(false);
          toast.success("Issue updated.");
        },
      },
    );
  };

  const totalMinutes = (details?.work_logs ?? []).reduce((sum, w) => sum + w.minutes, 0);

  const combinedActivity = useMemo(() => {
    if (!details) return [];
    const items: {
      key: string;
      created_at: string;
      username: string;
      kind: "comment" | "worklog" | "history";
      text: string;
    }[] = [];
    for (const c of details.comments) {
      items.push({
        key: `c-${c.id}`,
        created_at: c.created_at,
        username: c.username,
        kind: "comment",
        text: c.body,
      });
    }
    for (const w of details.work_logs) {
      items.push({
        key: `w-${w.id}`,
        created_at: w.created_at,
        username: w.username,
        kind: "worklog",
        text: `Logged ${formatMinutes(w.minutes)}${w.note ? ` — ${w.note}` : ""}`,
      });
    }
    for (const h of details.history) {
      items.push({
        key: `h-${h.id}`,
        created_at: h.created_at,
        username: h.username,
        kind: "history",
        text: `Changed ${h.field} from "${h.old_value}" to "${h.new_value}"`,
      });
    }
    return items.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [details]);

  const folderTone = FOLDER_BG[Math.abs(ticket.project_id) % FOLDER_BG.length];
  const issueCode = `#${String(ticket.id).padStart(4, "0")}`;

  return (
    <div className={cn("space-y-5", !isSheet && "mx-auto max-w-6xl")}>
      {/* Header */}
      <div className={cn("flex items-start gap-3", isSheet && "pr-8")}>
        <div
          className={cn(
            "flex shrink-0 items-center justify-center rounded-xl border border-border",
            isSheet ? "size-10" : "size-12",
            folderTone,
          )}
        >
          <FolderIcon className={isSheet ? "size-5" : "size-6"} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <Link
              to={`/tickets?project_id=${ticket.project_id}`}
              onClick={onNavigateFullPage}
              className="font-medium text-primary hover:underline"
            >
              {ticket.project_name}
            </Link>
            <span>/</span>
            {isSheet ? (
              <Link
                to={`/tickets/${ticket.id}`}
                onClick={onNavigateFullPage}
                className="inline-flex items-center gap-1 font-mono font-medium text-primary hover:underline"
                title="Open issue in full page"
              >
                {issueCode}
                <ExternalLinkIcon className="size-3" aria-hidden />
              </Link>
            ) : (
              <span className="font-mono font-medium text-primary">{issueCode}</span>
            )}
          </div>
          {editingTitle && canEdit ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const next = inlineTitle.trim();
                if (!next) return;
                updateMutation.mutate(
                  { title: next },
                  {
                    onSuccess: () => {
                      setEditingTitle(false);
                      toast.success("Title updated.");
                    },
                  },
                );
              }}
              className="mt-1 flex flex-wrap items-center gap-2"
            >
              <Input
                autoFocus
                required
                maxLength={160}
                value={inlineTitle}
                onChange={(e) => setInlineTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setEditingTitle(false);
                }}
                aria-label="Issue title"
                className="min-w-56 flex-1 text-base font-semibold"
              />
              <Button
                type="submit"
                size="sm"
                disabled={updateMutation.isPending || !inlineTitle.trim()}
              >
                Save
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditingTitle(false)}
              >
                Cancel
              </Button>
            </form>
          ) : (
            <h2
              onClick={() => {
                if (!canEdit) return;
                setInlineTitle(ticket.title);
                setEditingTitle(true);
              }}
              title={canEdit ? "Click to edit title" : undefined}
              className={cn(
                "mt-0.5 font-bold tracking-tight text-foreground",
                isSheet ? "text-lg leading-snug" : "text-2xl",
                canEdit &&
                  "-mx-1.5 cursor-pointer rounded-md px-1.5 py-0.5 transition-colors hover:bg-secondary/50",
              )}
            >
              {issueHeadline(ticket)}
            </h2>
          )}
        </div>
      </div>

      {/* Action toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canEdit}
          onClick={() => {
            setDraftTitle(ticket.title);
            setDraftDescription(ticket.description);
            setDraftName(ticket.name);
            setDraftEmail(ticket.email);
            setIsEditing((v) => !v);
          }}
          className="gap-1.5 bg-secondary"
        >
          <PencilIcon className="size-3.5" aria-hidden />
          Edit
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={focusComment}
          className="gap-1.5 bg-secondary"
        >
          <MessageSquareIcon className="size-3.5" aria-hidden />
          Add comment
        </Button>

        <AssigneeCombobox
          assignees={details?.assignees ?? []}
          selectedId={ticket.assignee_id ?? null}
          disabled={!canEdit}
          onSelect={(assigneeId) =>
            assigneeId === null
              ? updateMutation.mutate({ clear_assignee: true })
              : updateMutation.mutate({ assignee_id: assigneeId })
          }
          trigger={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canEdit}
              className="gap-1.5 bg-secondary"
            >
              <UserPlusIcon className="size-3.5" aria-hidden />
              Assign
            </Button>
          }
        />

        <Popover open={moreOpen} onOpenChange={setMoreOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1 bg-secondary"
            >
              More
              <ChevronDownIcon className="size-3.5" aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-44 space-y-1 p-1.5">
            <button
              type="button"
              onClick={() => {
                void copyLink();
                setMoreOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-secondary"
            >
              <LinkIcon className="size-3.5" aria-hidden />
              Copy link
            </button>
            {canDelete && (
              <button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() => {
                  setMoreOpen(false);
                  deleteMutation.mutate();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-destructive hover:bg-alert-soft"
              >
                <Trash2Icon className="size-3.5" aria-hidden />
                Delete issue
              </button>
            )}
          </PopoverContent>
        </Popover>

        <Select
          value={String(ticket.status_id)}
          disabled={!canEdit || statuses.length === 0}
          onValueChange={(v) => updateMutation.mutate({ status_id: Number(v) })}
        >
          <SelectTrigger
            aria-label="Status"
            className="h-8 w-auto min-w-32 bg-secondary text-xs font-semibold"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {statuses.map((s) => (
              <SelectItem key={s.id} value={String(s.id)}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {!isSheet && <span className="flex-1" />}

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void copyLink()}
          aria-label="Copy issue link"
          className="px-2.5"
        >
          <Share2Icon className="size-3.5" aria-hidden />
        </Button>

        <Popover open={exportOpen} onOpenChange={setExportOpen}>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="gap-1.5">
              <DownloadIcon className="size-3.5" aria-hidden />
              Export
              <ChevronDownIcon className="size-3.5" aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-44 space-y-1 p-1.5">
            <button
              type="button"
              onClick={exportJson}
              className="flex w-full rounded-md px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-secondary"
            >
              Download JSON
            </button>
            <button
              type="button"
              onClick={() => void copyMarkdown()}
              className="flex w-full rounded-md px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-secondary"
            >
              Copy Markdown
            </button>
          </PopoverContent>
        </Popover>
      </div>

      {/* Main layout: two columns on page, stacked on sidebar sheet */}
      <div
        className={cn("grid gap-6", !isSheet && "lg:grid-cols-[1fr_20rem] lg:gap-8")}
      >
        <div className="min-w-0 space-y-6">
          {/* Details */}
          <Section title="Details">
            <div className="grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
              <DetailRow label="Project">
                {canEdit && projects.length > 0 ? (
                  <Select
                    value={String(ticket.project_id)}
                    onValueChange={(rawId) => {
                      const nextProjectId = Number(rawId);
                      const nextProject = projects.find((p) => p.id === nextProjectId);
                      if (!nextProject) return;
                      const kindId = nextProject.kinds.some(
                        (k) => k.id === ticket.kind_id,
                      )
                        ? ticket.kind_id
                        : nextProject.kinds[0]?.id;
                      const statusId = nextProject.statuses.some(
                        (s) => s.id === ticket.status_id,
                      )
                        ? ticket.status_id
                        : nextProject.statuses[0]?.id;
                      if (!kindId || !statusId) {
                        toast.error(
                          `${nextProject.name} needs at least one kind and status first.`,
                        );
                        return;
                      }
                      updateMutation.mutate({
                        project_id: nextProjectId,
                        kind_id: kindId,
                        status_id: statusId,
                        clear_assignee: true,
                      });
                    }}
                  >
                    <SelectTrigger
                      aria-label="Project"
                      className="h-7 w-auto gap-2 border-transparent bg-transparent px-1.5 text-sm font-medium hover:border-border hover:bg-secondary/50"
                    >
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
                ) : (
                  <span className="font-medium text-foreground">
                    {ticket.project_name}
                  </span>
                )}
              </DetailRow>

              <DetailRow label="Type">
                {canEdit && kinds.length > 0 ? (
                  <Select
                    value={String(ticket.kind_id)}
                    onValueChange={(v) => updateMutation.mutate({ kind_id: Number(v) })}
                  >
                    <SelectTrigger
                      aria-label="Type"
                      className="h-7 w-auto gap-2 border-transparent bg-transparent px-1.5 text-sm font-medium hover:border-border hover:bg-secondary/50"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <TagIcon className="size-3.5 text-primary" aria-hidden />
                        <SelectValue />
                      </span>
                    </SelectTrigger>
                    <SelectContent>
                      {kinds.map((k) => (
                        <SelectItem key={k.id} value={String(k.id)}>
                          {k.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Badge variant="outline" className="gap-1">
                    <TagIcon className="size-3 text-primary" aria-hidden />
                    {ticket.kind_name}
                  </Badge>
                )}
              </DetailRow>

              <DetailRow label="Resolution">
                <span
                  className="font-medium text-foreground"
                  title="Updates automatically from Status"
                >
                  {issueResolution(ticket.status_key)}
                </span>
              </DetailRow>

              <DetailRow label="Priority">
                {canEdit ? (
                  <Select
                    value={ticket.priority}
                    onValueChange={(v) => updateMutation.mutate({ priority: v })}
                  >
                    <SelectTrigger
                      aria-label="Priority"
                      className={cn(
                        "h-7 w-auto gap-1.5 rounded-full border-transparent px-2.5 text-xs font-semibold",
                        ticket.priority === "high"
                          ? "bg-danger-soft text-danger-fg"
                          : ticket.priority === "normal"
                            ? "bg-warn-soft text-warn-fg"
                            : "bg-done-soft text-done-400",
                      )}
                    >
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          ticket.priority === "high"
                            ? "bg-danger-fg"
                            : ticket.priority === "normal"
                              ? "bg-amber-500"
                              : "bg-done-500",
                        )}
                        aria-hidden
                      />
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
                ) : (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                      ticket.priority === "high"
                        ? "bg-danger-soft text-danger-fg"
                        : ticket.priority === "normal"
                          ? "bg-warn-soft text-warn-fg"
                          : "bg-done-soft text-done-400",
                    )}
                  >
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        ticket.priority === "high"
                          ? "bg-danger-fg"
                          : ticket.priority === "normal"
                            ? "bg-amber-500"
                            : "bg-done-500",
                      )}
                      aria-hidden
                    />
                    {priorityLabel(ticket.priority)}
                  </span>
                )}
              </DetailRow>

              <DetailRow label="Labels">
                <div className="flex flex-wrap items-center gap-1.5">
                  {labels.length === 0 && !showLabelInput && (
                    <span className="text-muted-foreground">None</span>
                  )}
                  {labels.map((lbl) => (
                    <Badge key={lbl} variant="outline" className="gap-1 pr-1 text-[11px]">
                      {lbl}
                      {canEdit && (
                        <button
                          type="button"
                          aria-label={`Remove label ${lbl}`}
                          onClick={() => removeLabel(lbl)}
                          className="rounded hover:bg-secondary"
                        >
                          <XIcon className="size-3" aria-hidden />
                        </button>
                      )}
                    </Badge>
                  ))}
                  {canEdit && !showLabelInput && (
                    <button
                      type="button"
                      onClick={() => setShowLabelInput(true)}
                      aria-label="Add label"
                      className="inline-flex size-5 items-center justify-center rounded border border-dashed border-border text-muted-foreground hover:border-primary hover:text-primary"
                    >
                      <PlusIcon className="size-3" aria-hidden />
                    </button>
                  )}
                  {showLabelInput && (
                    <form onSubmit={addLabel} className="flex items-center gap-1">
                      <Input
                        autoFocus
                        value={labelInput}
                        onChange={(e) => setLabelInput(e.target.value)}
                        placeholder="label"
                        className="h-6 w-24 px-2 text-xs"
                      />
                      <Button type="submit" size="sm" className="h-6 px-2 text-[11px]">
                        Add
                      </Button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowLabelInput(false);
                          setLabelInput("");
                        }}
                        className="text-muted-foreground hover:text-foreground"
                        aria-label="Cancel label"
                      >
                        <XIcon className="size-3.5" aria-hidden />
                      </button>
                    </form>
                  )}
                </div>
              </DetailRow>
            </div>
          </Section>

          {/* Description */}
          <Section title="Description">
            {isEditing ? (
              <form onSubmit={saveEdit} className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor={`edit-title-${layout}`}>
                    Title <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id={`edit-title-${layout}`}
                    required
                    maxLength={160}
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`edit-desc-${layout}-${ticket.id}`}>
                    Description{" "}
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <RichTextEditor
                    id={`edit-desc-${layout}-${ticket.id}`}
                    rows={5}
                    maxLength={2000}
                    value={draftDescription}
                    onChange={setDraftDescription}
                    placeholder="Describe the issue (supports Markdown)…"
                    ariaLabel="Description"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor={`edit-reporter-name-${layout}`}>Reporter name</Label>
                    <Input
                      id={`edit-reporter-name-${layout}`}
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`edit-reporter-email-${layout}`}>
                      Reporter email
                    </Label>
                    <Input
                      id={`edit-reporter-email-${layout}`}
                      type="email"
                      value={draftEmail}
                      onChange={(e) => setDraftEmail(e.target.value)}
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={updateMutation.isPending || !draftTitle.trim()}
                  >
                    Save
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsEditing(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            ) : canEdit ? (
              <div
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("a")) return;
                  setDraftTitle(ticket.title);
                  setDraftDescription(ticket.description);
                  setDraftName(ticket.name);
                  setDraftEmail(ticket.email);
                  setIsEditing(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setDraftTitle(ticket.title);
                    setDraftDescription(ticket.description);
                    setDraftName(ticket.name);
                    setDraftEmail(ticket.email);
                    setIsEditing(true);
                  }
                }}
                title="Click to edit description"
                className="group -mx-2 cursor-pointer rounded-md border border-transparent px-2 py-1.5 transition-colors hover:border-border hover:bg-secondary/40"
              >
                {ticket.description.trim() ? (
                  <RichTextViewer content={ticket.description} />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Add a description…
                  </p>
                )}
              </div>
            ) : ticket.description.trim() ? (
              <RichTextViewer content={ticket.description} />
            ) : (
              <p className="text-sm text-muted-foreground">No description provided.</p>
            )}
          </Section>

          {/* Attachments — explicitly unavailable for now */}
          <Section
            title="Attachments"
            defaultOpen={false}
            badge={
              <Badge variant="outline" className="text-[10px] font-medium">
                Coming soon
              </Badge>
            }
          >
            <div className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-secondary/30 px-3 py-3 text-xs text-muted-foreground">
              <PaperclipIcon className="size-3.5 shrink-0" aria-hidden />
              <span>File attachments are not available yet.</span>
            </div>
          </Section>

          {/* Activity */}
          <Section title="Activity">
            <div
              role="tablist"
              aria-label="Issue activity tabs"
              className="mb-4 flex gap-4 overflow-x-auto border-b border-border"
            >
              {(
                [
                  ["all", "All"],
                  ["comments", "Comments"],
                  ["worklog", "Work Log"],
                  ["history", "History"],
                  ["activity", "Activity"],
                ] as [ActivityTab, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={activityTab === key}
                  onClick={() => setActivityTab(key)}
                  className={cn(
                    "-mb-px whitespace-nowrap border-b-2 pb-2 text-xs font-medium transition-colors",
                    activityTab === key
                      ? "border-primary text-primary"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {activityTab === "comments" && (
              <div className="space-y-4">
                {(details?.comments.length ?? 0) === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    There are no comments yet on this issue.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {(details?.comments ?? []).map((c) => (
                      <li key={c.id} className="flex gap-3">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-foreground">
                          {initials(c.username)}
                        </span>
                        <div className="min-w-0 flex-1 rounded-lg border border-border bg-card px-3.5 py-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-foreground">
                              {c.username}
                            </span>
                            <div className="flex items-center gap-2 text-muted-foreground">
                              <span title={formatTimestamp(c.created_at)}>
                                {relativeTime(c.created_at)}
                              </span>
                              {(c.user_id === user.id || canDelete) && (
                                <>
                                  <button
                                    type="button"
                                    aria-label="Edit comment"
                                    onClick={() => {
                                      setEditingCommentId(c.id);
                                      setEditingCommentBody(c.body);
                                    }}
                                    className="rounded p-0.5 hover:bg-secondary hover:text-foreground"
                                  >
                                    <PencilIcon className="size-3" aria-hidden />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="Delete comment"
                                    onClick={() => deleteCommentMutation.mutate(c.id)}
                                    className="rounded p-0.5 hover:bg-alert-soft hover:text-destructive"
                                  >
                                    <Trash2Icon className="size-3" aria-hidden />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                          {editingCommentId === c.id ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (!editingCommentBody.trim()) return;
                                updateCommentMutation.mutate({
                                  commentId: c.id,
                                  body: editingCommentBody,
                                });
                              }}
                              className="mt-2 space-y-2"
                            >
                              <RichTextEditor
                                compact
                                rows={2}
                                maxLength={2000}
                                value={editingCommentBody}
                                onChange={setEditingCommentBody}
                                ariaLabel="Edit comment"
                              />
                              <div className="flex gap-2">
                                <Button
                                  type="submit"
                                  size="sm"
                                  className="h-7 text-xs"
                                  disabled={
                                    updateCommentMutation.isPending ||
                                    !editingCommentBody.trim()
                                  }
                                >
                                  Save
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-xs"
                                  onClick={() => setEditingCommentId(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </form>
                          ) : (
                            <RichTextViewer content={c.body} className="mt-1.5" />
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {activityTab === "worklog" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <ClockIcon className="size-3.5" aria-hidden />
                    Total logged:{" "}
                    <strong className="font-mono text-foreground">
                      {formatMinutes(totalMinutes)}
                    </strong>
                  </span>
                </div>

                {canEdit && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const mins = Number(workMinutes);
                      if (!Number.isFinite(mins) || mins <= 0) return;
                      workLogMutation.mutate({ minutes: mins, note: workNote });
                    }}
                    className="grid gap-2 rounded-lg border border-border bg-secondary/40 p-3 sm:grid-cols-[6rem_1fr_auto]"
                  >
                    <Input
                      type="number"
                      min={1}
                      max={10080}
                      value={workMinutes}
                      onChange={(e) => setWorkMinutes(e.target.value)}
                      placeholder="Mins"
                      aria-label="Minutes logged"
                      className="h-8 text-xs"
                    />
                    <Input
                      value={workNote}
                      onChange={(e) => setWorkNote(e.target.value)}
                      placeholder="What did you work on?"
                      aria-label="Work log note"
                      className="h-8 text-xs"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      className="h-8"
                      disabled={workLogMutation.isPending}
                    >
                      Log work
                    </Button>
                  </form>
                )}

                {(details?.work_logs.length ?? 0) === 0 ? (
                  <p className="text-sm text-muted-foreground">No work logged yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {(details?.work_logs ?? []).map((w) => (
                      <li
                        key={w.id}
                        className="rounded-lg border border-border bg-card px-3 py-2 text-xs"
                      >
                        {editingLogId === w.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const mins = Number(editingLogMinutes);
                              if (!Number.isFinite(mins) || mins <= 0) return;
                              updateWorkLogMutation.mutate({
                                logId: w.id,
                                minutes: mins,
                                note: editingLogNote,
                              });
                            }}
                            className="grid gap-2 sm:grid-cols-[5.5rem_1fr_auto_auto]"
                          >
                            <Input
                              type="number"
                              min={1}
                              max={10080}
                              value={editingLogMinutes}
                              onChange={(e) => setEditingLogMinutes(e.target.value)}
                              aria-label="Edit minutes"
                              className="h-7 text-xs"
                            />
                            <Input
                              value={editingLogNote}
                              onChange={(e) => setEditingLogNote(e.target.value)}
                              placeholder="Note"
                              aria-label="Edit work log note"
                              className="h-7 text-xs"
                            />
                            <Button
                              type="submit"
                              size="sm"
                              className="h-7 text-xs"
                              disabled={updateWorkLogMutation.isPending}
                            >
                              Save
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => setEditingLogId(null)}
                            >
                              Cancel
                            </Button>
                          </form>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-semibold text-foreground">
                                {w.username}
                              </span>{" "}
                              <span className="text-muted-foreground">logged</span>{" "}
                              <span className="font-mono font-semibold text-foreground">
                                {formatMinutes(w.minutes)}
                              </span>
                              {w.note && (
                                <span className="text-muted-foreground"> — {w.note}</span>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-2 text-muted-foreground">
                              <span title={formatTimestamp(w.created_at)}>
                                {relativeTime(w.created_at)}
                              </span>
                              {(w.user_id === user.id || canDelete) && (
                                <>
                                  <button
                                    type="button"
                                    aria-label="Edit work log"
                                    onClick={() => {
                                      setEditingLogId(w.id);
                                      setEditingLogMinutes(String(w.minutes));
                                      setEditingLogNote(w.note);
                                    }}
                                    className="rounded p-0.5 hover:bg-secondary hover:text-foreground"
                                  >
                                    <PencilIcon className="size-3" aria-hidden />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="Delete work log"
                                    onClick={() => deleteWorkLogMutation.mutate(w.id)}
                                    className="rounded p-0.5 hover:bg-alert-soft hover:text-destructive"
                                  >
                                    <Trash2Icon className="size-3" aria-hidden />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {activityTab === "history" && (
              <div className="space-y-2">
                {(details?.history.length ?? 0) === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No field changes recorded yet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {(details?.history ?? []).map((h) => (
                      <li
                        key={h.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                      >
                        <span>
                          <strong className="text-foreground">{h.username}</strong>{" "}
                          <span className="text-muted-foreground">changed</span>{" "}
                          <strong className="text-foreground">{h.field}</strong>{" "}
                          <span className="text-muted-foreground">from</span>{" "}
                          <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[11px]">
                            {h.old_value}
                          </code>{" "}
                          <span className="text-muted-foreground">to</span>{" "}
                          <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[11px]">
                            {h.new_value}
                          </code>
                        </span>
                        <span
                          className="text-muted-foreground"
                          title={formatTimestamp(h.created_at)}
                        >
                          {relativeTime(h.created_at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {(activityTab === "all" || activityTab === "activity") && (
              <div className="space-y-2">
                {combinedActivity.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No activity recorded yet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {combinedActivity.map((item) => (
                      <li
                        key={item.key}
                        className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-foreground">
                            {item.username}
                          </span>{" "}
                          <span className="text-muted-foreground">({item.kind})</span>{" "}
                          <span className="text-foreground">{item.text}</span>
                        </div>
                        <span
                          className="shrink-0 text-muted-foreground"
                          title={formatTimestamp(item.created_at)}
                        >
                          {relativeTime(item.created_at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Comment composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!commentBody.trim()) return;
                commentMutation.mutate(commentBody);
              }}
              className="mt-5 border-t border-border pt-4"
            >
              <RichTextEditor
                id={commentInputId}
                compact
                rows={2}
                maxLength={2000}
                value={commentBody}
                onChange={setCommentBody}
                placeholder="Add a comment…"
                ariaLabel="Add a comment"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-[11px] text-muted-foreground">
                  Pro tip: press{" "}
                  <kbd className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                    m
                  </kbd>{" "}
                  to comment
                </p>
                {commentBody.trim() && (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setCommentBody("")}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={commentMutation.isPending}
                    >
                      Comment
                    </Button>
                  </div>
                )}
              </div>
            </form>
          </Section>
        </div>

        {/* People / Dates / Agile column */}
        <aside className="space-y-6">
          <Section title="People">
            <dl className="space-y-3 text-sm">
              <div className="grid grid-cols-[6rem_1fr] items-start gap-2">
                <dt className="pt-1 text-xs text-muted-foreground">Assignee:</dt>
                <dd className="space-y-1">
                  {canEdit ? (
                    <AssigneeCombobox
                      assignees={details?.assignees ?? []}
                      selectedId={ticket.assignee_id ?? null}
                      onSelect={(assigneeId) =>
                        assigneeId === null
                          ? updateMutation.mutate({ clear_assignee: true })
                          : updateMutation.mutate({ assignee_id: assigneeId })
                      }
                      trigger={
                        <button
                          type="button"
                          aria-label="Assignee"
                          className="flex h-7 w-full items-center gap-2 rounded-md border border-transparent bg-transparent px-1.5 text-left text-xs font-medium text-foreground transition-colors hover:border-border hover:bg-secondary/50"
                        >
                          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[10px] font-semibold text-muted-foreground">
                            {ticket.assignee_username ? (
                              initials(ticket.assignee_username)
                            ) : (
                              <UserIcon className="size-3" aria-hidden />
                            )}
                          </span>
                          <span className="flex-1 truncate">
                            {ticket.assignee_username ?? "Unassigned"}
                          </span>
                          <ChevronDownIcon
                            className="size-3.5 shrink-0 text-muted-foreground"
                            aria-hidden
                          />
                        </button>
                      }
                    />
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="flex size-6 items-center justify-center rounded-full bg-secondary text-[10px] font-semibold text-muted-foreground">
                        {ticket.assignee_username ? (
                          initials(ticket.assignee_username)
                        ) : (
                          <UserIcon className="size-3.5" aria-hidden />
                        )}
                      </span>
                      <span className="truncate text-xs font-medium text-foreground">
                        {ticket.assignee_username ?? "Unassigned"}
                      </span>
                    </div>
                  )}
                  {canEdit && isMemberOfProject && ticket.assignee_id !== user.id && (
                    <button
                      type="button"
                      onClick={() => updateMutation.mutate({ assignee_id: user.id })}
                      className="px-1.5 text-xs font-medium text-primary hover:underline"
                    >
                      Assign to me
                    </button>
                  )}
                </dd>
              </div>

              <div className="grid grid-cols-[6rem_1fr] items-start gap-2">
                <dt className="pt-1 text-xs text-muted-foreground">Reporter:</dt>
                <dd className="min-w-0">
                  {editingReporter && canEdit ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        updateMutation.mutate(
                          { name: reporterName, email: reporterEmail },
                          {
                            onSuccess: () => {
                              setEditingReporter(false);
                              toast.success("Reporter updated.");
                            },
                          },
                        );
                      }}
                      className="space-y-1.5"
                    >
                      <Input
                        autoFocus
                        value={reporterName}
                        onChange={(e) => setReporterName(e.target.value)}
                        placeholder="Reporter name"
                        aria-label="Reporter name"
                        className="h-7 text-xs"
                      />
                      <Input
                        type="email"
                        value={reporterEmail}
                        onChange={(e) => setReporterEmail(e.target.value)}
                        placeholder="reporter@example.com"
                        aria-label="Reporter email"
                        className="h-7 text-xs"
                      />
                      <div className="flex gap-1.5">
                        <Button
                          type="submit"
                          size="sm"
                          className="h-6 px-2 text-[11px]"
                          disabled={updateMutation.isPending}
                        >
                          Save
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => setEditingReporter(false)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => {
                        setReporterName(ticket.name);
                        setReporterEmail(ticket.email);
                        setEditingReporter(true);
                      }}
                      title={canEdit ? "Click to edit reporter" : ticket.email || undefined}
                      className={cn(
                        "flex min-w-0 items-center gap-2 rounded-md px-1 py-0.5 text-left",
                        canEdit && "transition-colors hover:bg-secondary/50",
                      )}
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary">
                        {initials(ticket.name || "Anonymous")}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-medium text-foreground">
                          {ticket.name || "Anonymous"}
                        </span>
                        {ticket.email && (
                          <span className="block truncate font-mono text-[10px] text-muted-foreground">
                            {ticket.email}
                          </span>
                        )}
                      </span>
                    </button>
                  )}
                </dd>
              </div>

              <div className="grid grid-cols-[6rem_1fr] items-center gap-2">
                <dt className="text-xs text-muted-foreground">Votes:</dt>
                <dd className="flex items-center gap-2">
                  <span className="inline-flex min-w-6 justify-center rounded-full bg-secondary px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                    {details?.votes_count ?? 0}
                  </span>
                  <button
                    type="button"
                    disabled={voteMutation.isPending}
                    onClick={() => voteMutation.mutate()}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    {details?.has_voted ? "Remove vote" : "Vote for this issue"}
                  </button>
                </dd>
              </div>

              <div className="grid grid-cols-[6rem_1fr] items-center gap-2">
                <dt className="text-xs text-muted-foreground">Watchers:</dt>
                <dd className="flex items-center gap-2">
                  <span
                    className={cn(
                      "inline-flex min-w-6 justify-center rounded-full px-1.5 py-0.5 font-mono text-[11px] font-medium",
                      details?.is_watching
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-foreground",
                    )}
                  >
                    {details?.watchers_count ?? 0}
                  </span>
                  <button
                    type="button"
                    disabled={watchMutation.isPending}
                    onClick={() => watchMutation.mutate()}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    {details?.is_watching
                      ? "Stop watching this issue"
                      : "Watch this issue"}
                  </button>
                </dd>
              </div>
            </dl>
          </Section>

          <Section title="Dates">
            <dl className="space-y-2 text-xs">
              <div className="grid grid-cols-[6rem_1fr] gap-2">
                <dt className="text-muted-foreground">Created:</dt>
                <dd
                  className="text-foreground"
                  title={formatTimestamp(ticket.created_at)}
                >
                  {relativeTime(ticket.created_at)}
                </dd>
              </div>
              <div className="grid grid-cols-[6rem_1fr] gap-2">
                <dt className="text-muted-foreground">Updated:</dt>
                <dd
                  className="text-foreground"
                  title={formatTimestamp(ticket.updated_at ?? ticket.created_at)}
                >
                  {relativeTime(ticket.updated_at ?? ticket.created_at)}
                </dd>
              </div>
            </dl>
          </Section>

          <Section title="Agile">
            <Link
              to={`/tickets?project_id=${ticket.project_id}`}
              onClick={onNavigateFullPage}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
            >
              <SearchIcon className="size-3.5" aria-hidden />
              Find on a board
            </Link>
          </Section>
        </aside>
      </div>
    </div>
  );
}

function AssigneeCombobox({
  assignees,
  selectedId,
  disabled = false,
  trigger,
  onSelect,
}: {
  assignees: TicketAssignee[];
  selectedId: number | null;
  disabled?: boolean;
  trigger: React.ReactNode;
  onSelect: (id: number | null) => void;
}) {
  const MAX_VISIBLE = 50;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const showUnassigned = !q || "unassigned".includes(q);
  const matches = useMemo(
    () =>
      q ? assignees.filter((m) => m.username.toLowerCase().includes(q)) : assignees,
    [assignees, q],
  );
  const visible = matches.slice(0, MAX_VISIBLE);

  const pick = (id: number | null) => {
    onSelect(id);
    setOpen(false);
    setQuery("");
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (disabled) return;
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="w-64 p-0">
        <div className="flex items-center gap-2 border-b border-border px-2.5 py-2">
          <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (visible.length > 0) pick(visible[0].id);
                else if (showUnassigned) pick(null);
              }
            }}
            placeholder="Search user or unassigned…"
            aria-label="Search assignee"
            className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery("")}
              className="rounded text-muted-foreground hover:text-foreground"
            >
              <XIcon className="size-3" aria-hidden />
            </button>
          )}
        </div>

        <ul role="listbox" aria-label="Assignees" className="max-h-60 overflow-y-auto p-1.5">
          {showUnassigned && (
            <li>
              <button
                type="button"
                role="option"
                aria-selected={selectedId === null}
                onClick={() => pick(null)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-secondary",
                  selectedId === null
                    ? "bg-primary/10 font-medium text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary">
                  <UserIcon className="size-3" aria-hidden />
                </span>
                <span className="flex-1">Unassigned</span>
                {selectedId === null && (
                  <CheckIcon className="size-3.5 shrink-0" aria-hidden />
                )}
              </button>
            </li>
          )}

          {visible.map((member) => (
            <li key={member.id}>
              <button
                type="button"
                role="option"
                aria-selected={selectedId === member.id}
                onClick={() => pick(member.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-secondary",
                  selectedId === member.id
                    ? "bg-primary/10 font-medium text-primary"
                    : "text-foreground",
                )}
              >
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[10px] font-semibold">
                  {initials(member.username)}
                </span>
                <span className="flex-1 truncate">{member.username}</span>
                {selectedId === member.id && (
                  <CheckIcon className="size-3.5 shrink-0" aria-hidden />
                )}
              </button>
            </li>
          ))}

          {!showUnassigned && visible.length === 0 && (
            <li className="px-2 py-4 text-center text-xs text-muted-foreground">
              No matching users.
            </li>
          )}
        </ul>

        {matches.length > MAX_VISIBLE && (
          <p className="border-t border-border px-2.5 py-1.5 text-[11px] text-muted-foreground">
            Showing {MAX_VISIBLE} of {matches.length} — type to narrow.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

function Section({
  title,
  defaultOpen = true,
  badge,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  badge?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section>
      <div className="mb-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="inline-flex items-center gap-1 text-sm font-semibold text-foreground hover:text-primary"
        >
          {open ? (
            <ChevronDownIcon className="size-4 text-muted-foreground" aria-hidden />
          ) : (
            <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
          )}
          {title}
        </button>
        {badge}
      </div>
      {open && <div className="pl-5">{children}</div>}
    </section>
  );
}

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[6rem_1fr] items-center gap-2">
      <span className="text-xs text-muted-foreground">{label}:</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

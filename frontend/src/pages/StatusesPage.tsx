import { useState } from "react";
import { ArrowRightIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  slugifyKey,
  type ProjectRecord,
  type ProjectStatus,
  type StatusRecord,
  type Ticket,
} from "@/types";

interface StatusRow {
  id: number;
  project_id: number | null;
  name: string;
  key: string;
  weight: number;
  scope: "global" | "project";
}

function statusTone(key: string): { pill: string; dot: string } {
  const k = key.toLowerCase();
  if (k === "done" || k === "resolved") {
    return { pill: "bg-done-soft text-done-400", dot: "bg-done-500" };
  }
  if (k === "in_progress" || k === "review" || k === "active") {
    return { pill: "bg-warn-soft text-warn-fg", dot: "bg-amber-500" };
  }
  if (k === "rejected" || k === "canceled" || k === "cancelled") {
    return { pill: "bg-secondary text-muted-foreground", dot: "bg-zinc-400" };
  }
  return { pill: "bg-primary-soft text-primary", dot: "bg-primary" };
}

export function StatusesPage({
  projects,
  tickets = [],
  statuses,
  loading = false,
  onChanged,
}: {
  projects: ProjectRecord[];
  tickets?: Ticket[];
  statuses: StatusRecord[];
  loading?: boolean;
  onChanged: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const scope = params.get("project_id") ?? "global";
  const selectedProject =
    scope === "global"
      ? null
      : (projects.find((p) => String(p.id) === scope) ?? null);

  const [sheetOpen, setSheetOpen] = useState(false);

  const rows: StatusRow[] = (
    selectedProject
      ? selectedProject.statuses.map((s: ProjectStatus) => ({
          id: s.id,
          project_id: s.project_id,
          name: s.name,
          key: s.key,
          weight: s.weight,
          scope: s.scope,
        }))
      : statuses.map((s) => ({
          id: s.id,
          project_id: null,
          name: s.name,
          key: s.key,
          weight: s.default_weight,
          scope: "global" as const,
        }))
  ).sort((a, b) => a.weight - b.weight || a.id - b.id);

  const [selectedStatusId, setSelectedStatusId] = useState<number | null>(null);
  const selectedStatus =
    rows.find((row) => row.id === selectedStatusId) ?? rows[0] ?? null;

  const issueCounts = new Map<number, number>();
  for (const t of tickets) {
    if (selectedProject && t.project_id !== selectedProject.id) continue;
    issueCounts.set(t.status_id, (issueCounts.get(t.status_id) ?? 0) + 1);
  }

  const setScope = (next: string) => {
    if (next === "global") setParams({});
    else setParams({ project_id: next });
  };

  const nextWeight =
    rows.length > 0 ? Math.max(...rows.map((r) => r.weight)) + 1 : 0;

  return (
    <div className="-mx-4 -my-6 flex min-h-[calc(100vh-3.5rem)] flex-col bg-card lg:-mx-6">
      {/* Compact top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 lg:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            Statuses
          </h2>
          <Select
            value={selectedProject ? String(selectedProject.id) : "global"}
            onValueChange={setScope}
          >
            <SelectTrigger
              aria-label="Status scope"
              className="h-8 w-auto min-w-44 bg-background text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="global">Global defaults</SelectItem>
              {projects.map((p) => (
                <SelectItem key={p.id} value={String(p.id)}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selectedProject && (
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {rows.filter((r) => r.scope === "global").length} global +{" "}
              {rows.filter((r) => r.scope === "project").length} project-local
            </span>
          )}
        </div>

        <Button size="sm" onClick={() => setSheetOpen(true)} className="gap-1.5">
          <PlusIcon className="size-4" aria-hidden />
          New status
        </Button>
      </div>

      {/* Cohesive full-bleed split pane */}
      {loading ? (
        <StatusSplitSkeleton />
      ) : (
        <div className="grid flex-1 lg:grid-cols-[340px_minmax(0,1fr)]">
          {/* Left list */}
          <aside className="border-b border-border lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5 text-[11px]">
              <span className="font-mono font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {rows.length} configured status{rows.length === 1 ? "" : "es"}
              </span>
              <span className="text-muted-foreground">Ordered by weight</span>
            </div>

            {rows.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-muted-foreground">
                No statuses in this scope yet.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {rows.map((row) => {
                  const tone = statusTone(row.key);
                  const active = selectedStatus?.id === row.id;
                  const count = issueCounts.get(row.id) ?? 0;
                  return (
                    <button
                      key={`${row.scope}-${row.id}`}
                      type="button"
                      onClick={() => setSelectedStatusId(row.id)}
                      className={cn(
                        "block w-full border-l-2 px-4 py-3.5 text-left transition-colors",
                        active
                          ? "border-l-primary bg-primary-soft/65"
                          : "border-l-transparent hover:bg-secondary/40",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={cn(
                              "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
                              tone.pill,
                            )}
                          >
                            <span
                              className={cn("size-1.5 rounded-full", tone.dot)}
                              aria-hidden
                            />
                            {row.name}
                          </span>
                          <span className="truncate font-mono text-xs text-muted-foreground">
                            {row.key}
                          </span>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 font-mono text-xs font-medium",
                            active ? "text-primary" : "text-muted-foreground",
                          )}
                        >
                          {count} issue{count === 1 ? "" : "s"}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[11px] text-muted-foreground">
                          ID #{row.id} · {selectedProject ? "weight" : "default wt"}{" "}
                          {row.weight}
                        </span>
                        <span className="shrink-0 rounded-sm border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {row.scope}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Right detail pane */}
          <StatusDetailPane
            key={
              selectedStatus
                ? `${selectedStatus.scope}-${selectedStatus.id}-${selectedStatus.name}-${selectedStatus.key}-${selectedStatus.weight}`
                : "empty"
            }
            status={selectedStatus}
            allRows={rows}
            issueCount={selectedStatus ? (issueCounts.get(selectedStatus.id) ?? 0) : 0}
            projects={projects}
            selectedProject={selectedProject}
            onSaved={onChanged}
            onDeleted={() => {
              onChanged();
              setSelectedStatusId(null);
            }}
            onEditGlobal={() => setScope("global")}
          />
        </div>
      )}

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent>
          <StatusCreateSheetForm
            key={`create-${scope}`}
            projects={projects}
            initialProjectId={selectedProject?.id ?? null}
            nextWeight={nextWeight}
            onSaved={() => {
              onChanged();
              setSheetOpen(false);
            }}
          />
        </SheetContent>
      </Sheet>
    </div>
  );
}

function StatusDetailPane({
  status,
  allRows,
  issueCount,
  projects,
  selectedProject,
  onSaved,
  onDeleted,
  onEditGlobal,
}: {
  status: StatusRow | null;
  allRows: StatusRow[];
  issueCount: number;
  projects: ProjectRecord[];
  selectedProject: ProjectRecord | null;
  onSaved: () => void;
  onDeleted: () => void;
  onEditGlobal: () => void;
}) {
  const [name, setName] = useState(status?.name ?? "");
  const [key, setKey] = useState(status?.key ?? "");
  const [weight, setWeight] = useState(String(status?.weight ?? 0));
  const [submitting, setSubmitting] = useState(false);

  if (!status) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">
        Select a status to inspect and edit it.
      </div>
    );
  }

  const inherited = selectedProject !== null && status.scope === "global";
  const parsedWeight = Number.parseInt(weight, 10);
  const valid =
    name.trim().length > 0 && key.trim().length > 0 && !Number.isNaN(parsedWeight);
  const dirty =
    name.trim() !== status.name ||
    key.trim() !== status.key ||
    parsedWeight !== status.weight;
  const tone = statusTone(status.key);
  const usedByProjects =
    status.scope === "global"
      ? projects.filter((p) => p.statuses.some((s) => s.id === status.id))
      : selectedProject
        ? [selectedProject]
        : [];

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || !dirty) return;
    setSubmitting(true);
    try {
      if (status.project_id != null) {
        await api.updateProjectStatus(status.project_id, status.id, {
          name: name.trim(),
          key: key.trim(),
          weight: parsedWeight,
        });
      } else {
        await api.updateGlobalStatus(status.id, {
          name: name.trim(),
          key: key.trim(),
          default_weight: parsedWeight,
        });
      }
      toast.success("Status updated.");
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Update failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async () => {
    try {
      if (status.project_id != null) {
        await api.deleteProjectStatus(status.project_id, status.id);
      } else {
        await api.deleteGlobalStatus(status.id);
      }
      toast.success("Status deleted.");
      onDeleted();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Delete failed.");
    }
  };

  return (
    <form onSubmit={save} className="flex min-w-0 flex-col bg-background/40">
      {/* Right header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
              tone.pill,
            )}
          >
            <span className={cn("size-1.5 rounded-full", tone.dot)} aria-hidden />
            {status.name}
          </span>
          <span className="font-mono text-xs text-muted-foreground">
            key: {status.key} · wt: {status.weight}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {inherited ? (
            <Button type="button" variant="outline" size="sm" onClick={onEditGlobal}>
              Open in Global scope
            </Button>
          ) : (
            <>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5 border-border text-danger-fg hover:bg-danger-soft hover:text-danger-fg"
                  >
                    <Trash2Icon className="size-3.5" aria-hidden />
                    Delete status
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogTitle>Delete {status.name}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Deletion is blocked while any projects or tickets reference this
                    status.
                  </AlertDialogDescription>
                  <AlertDialogFooter>
                    <AlertDialogCancel asChild>
                      <Button variant="outline">Cancel</Button>
                    </AlertDialogCancel>
                    <AlertDialogActionDanger onClick={remove}>
                      Delete status
                    </AlertDialogActionDanger>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>

              <Button type="submit" size="sm" disabled={!valid || !dirty || submitting}>
                {submitting ? "Saving…" : "Save changes"}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Detail cards */}
      <div className="space-y-4 p-6">
        <section className="rounded-lg border border-border bg-card p-5 shadow-2xs">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Status Settings
              </h3>
              <p className="text-xs text-muted-foreground">
                {inherited
                  ? "Inherited from global defaults. Edit in Global scope to rename or change default weight."
                  : "Weight controls column order left to right across the Board (gaps like 0, 10, 20 are allowed)."}
              </p>
            </div>
            <Badge variant={status.scope === "project" ? "default" : "outline"}>
              {status.scope}
            </Badge>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="detail-status-name">Name</Label>
              <Input
                id="detail-status-name"
                value={name}
                disabled={inherited}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="detail-status-key">Key</Label>
              <Input
                id="detail-status-key"
                value={key}
                disabled={inherited}
                onChange={(event) => setKey(event.target.value)}
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="detail-status-weight">
                {selectedProject ? "Weight" : "Default weight"}
              </Label>
              <Input
                id="detail-status-weight"
                type="number"
                value={weight}
                disabled={inherited}
                onChange={(event) => setWeight(event.target.value)}
                className="font-mono"
              />
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-card p-5 shadow-2xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Swimlane Flow &amp; Usage
              </h3>
              <p className="text-xs text-muted-foreground">
                Current column order and live ticket counts in this scope.
              </p>
            </div>
            <span className="rounded-full bg-primary-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-primary">
              {issueCount} issue{issueCount === 1 ? "" : "s"}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-md border border-border bg-background/60 px-3.5 py-2.5">
              <p className="text-[11px] text-muted-foreground">ID</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-foreground">
                #{status.id}
              </p>
            </div>
            <div className="rounded-md border border-border bg-background/60 px-3.5 py-2.5">
              <p className="text-[11px] text-muted-foreground">Scope</p>
              <p className="mt-0.5 text-sm font-semibold capitalize text-foreground">
                {status.scope}
              </p>
            </div>
            <div className="rounded-md border border-border bg-background/60 px-3.5 py-2.5">
              <p className="text-[11px] text-muted-foreground">Projects enabled</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-foreground">
                {usedByProjects.length}
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-md border border-dashed border-border bg-background/40 p-3.5">
            <p className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Board swimlane order
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {allRows.map((row, idx) => {
                const rowTone = statusTone(row.key);
                const isSelected = row.id === status.id;
                return (
                  <span key={`${row.scope}-${row.id}`} className="inline-flex items-center gap-1.5">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
                        rowTone.pill,
                        isSelected && "ring-2 ring-primary/40",
                      )}
                    >
                      <span
                        className={cn("size-1.5 rounded-full", rowTone.dot)}
                        aria-hidden
                      />
                      {row.name}
                    </span>
                    {idx < allRows.length - 1 && (
                      <ArrowRightIcon
                        className="size-3.5 text-muted-foreground/60"
                        aria-hidden
                      />
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </form>
  );
}

function StatusSplitSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading statuses"
      className="grid flex-1 lg:grid-cols-[340px_minmax(0,1fr)]"
    >
      <div className="border-b border-border lg:border-b-0 lg:border-r">
        <div className="flex justify-between border-b border-border px-4 py-2.5">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3.5 w-20" />
        </div>
        <div className="divide-y divide-border">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-2 px-4 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-5 w-24 rounded-full" />
                <Skeleton className="h-3.5 w-14" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-3 w-36" />
                <Skeleton className="h-4 w-12" />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="bg-background/40">
        <div className="flex items-center justify-between border-b border-border bg-card px-6 py-3.5">
          <Skeleton className="h-6 w-48 rounded-full" />
          <div className="flex gap-2">
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-8 w-28" />
          </div>
        </div>
        <div className="space-y-4 p-6">
          <div className="space-y-4 rounded-lg border border-border bg-card p-5">
            <Skeleton className="h-4 w-32" />
            <div className="grid gap-4 sm:grid-cols-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          </div>
          <div className="space-y-3 rounded-lg border border-border bg-card p-5">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-16 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusCreateSheetForm({
  projects,
  initialProjectId,
  nextWeight,
  onSaved,
}: {
  projects: ProjectRecord[];
  initialProjectId: number | null;
  nextWeight: number;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [weight, setWeight] = useState(String(nextWeight));
  const [targetScope, setTargetScope] = useState<string>(
    initialProjectId != null ? String(initialProjectId) : "global",
  );
  const [submitting, setSubmitting] = useState(false);

  const parsedWeight = Number.parseInt(weight, 10);
  const valid =
    name.trim().length > 0 && key.trim().length > 0 && !Number.isNaN(parsedWeight);
  const projectId = targetScope === "global" ? null : Number(targetScope);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSubmitting(true);
    try {
      if (projectId != null) {
        await api.createProjectStatus(projectId, {
          name: name.trim(),
          key: key.trim(),
          weight: parsedWeight,
        });
      } else {
        await api.createGlobalStatus({
          name: name.trim(),
          key: key.trim(),
          default_weight: parsedWeight,
        });
      }
      toast.success("Status created.");
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Save failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex h-full flex-col">
      <SheetHeader>
        <SheetTitle>New status</SheetTitle>
        <SheetDescription>
          Create a global default status or scope it strictly to one project.
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label>Scope</Label>
          <Select value={targetScope} onValueChange={setTargetScope}>
            <SelectTrigger aria-label="Target scope">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="global">Global default</SelectItem>
              {projects.map((p) => (
                <SelectItem key={p.id} value={String(p.id)}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="sheet-status-name">Name</Label>
          <Input
            id="sheet-status-name"
            value={name}
            onChange={(e) => {
              const v = e.target.value;
              setName(v);
              if (!keyTouched) setKey(slugifyKey(v));
            }}
            placeholder="e.g. Blocked"
            autoFocus
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="sheet-status-key">Key</Label>
          <Input
            id="sheet-status-key"
            value={key}
            onChange={(e) => {
              setKeyTouched(true);
              setKey(e.target.value);
            }}
            placeholder="e.g. blocked"
            className="font-mono"
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="sheet-status-weight">
            {projectId != null ? "Weight" : "Default weight"}
          </Label>
          <Input
            id="sheet-status-weight"
            type="number"
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            className="font-mono"
            required
          />
          <p className="text-xs text-muted-foreground">
            Determines swimlane column order (gaps like 0, 10, 20 are allowed).
          </p>
        </div>
      </div>

      <SheetFooter>
        <SheetClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </SheetClose>
        <Button type="submit" disabled={!valid || submitting}>
          {submitting ? "Saving…" : "Create status"}
        </Button>
      </SheetFooter>
    </form>
  );
}

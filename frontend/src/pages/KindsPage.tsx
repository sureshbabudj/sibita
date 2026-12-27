import { useState } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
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
import { slugifyKey, type KindRecord, type ProjectRecord, type Ticket } from "@/types";

function kindTone(key: string): { pill: string; dot: string } {
  const k = key.toLowerCase();
  if (k.includes("bug") || k.includes("error")) {
    return { pill: "bg-danger-soft text-danger-fg", dot: "bg-danger-fg" };
  }
  if (k.includes("support") || k.includes("help")) {
    return { pill: "bg-primary-soft text-primary", dot: "bg-primary" };
  }
  if (k.includes("feature")) {
    return {
      pill: "bg-violet-500/12 text-violet-700 dark:text-violet-300",
      dot: "bg-violet-500",
    };
  }
  if (k.includes("feedback") || k.includes("improv")) {
    return { pill: "bg-done-soft text-done-400", dot: "bg-done-500" };
  }
  if (k.includes("question") || k.includes("wait")) {
    return { pill: "bg-warn-soft text-warn-fg", dot: "bg-amber-500" };
  }
  return { pill: "bg-secondary text-secondary-foreground", dot: "bg-zinc-400" };
}

export function KindsPage({
  projects,
  tickets = [],
  globalKinds,
  loading = false,
  onChanged,
}: {
  projects: ProjectRecord[];
  tickets?: Ticket[];
  globalKinds: KindRecord[];
  loading?: boolean;
  onChanged: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const scope = params.get("project_id") ?? "global";
  const selectedProject =
    scope === "global"
      ? null
      : (projects.find((p) => String(p.id) === scope) ?? null);
  const kinds = selectedProject ? selectedProject.kinds : globalKinds;

  const [selectedKindId, setSelectedKindId] = useState<number | null>(null);
  const selectedKind =
    kinds.find((kind) => kind.id === selectedKindId) ?? kinds[0] ?? null;

  const issueCounts = new Map<number, number>();
  for (const t of tickets) {
    if (selectedProject && t.project_id !== selectedProject.id) continue;
    issueCounts.set(t.kind_id, (issueCounts.get(t.kind_id) ?? 0) + 1);
  }

  const [sheetOpen, setSheetOpen] = useState(false);

  const setScope = (next: string) => {
    if (next === "global") setParams({});
    else setParams({ project_id: next });
  };

  return (
    <div className="-mx-4 -my-6 flex min-h-[calc(100vh-3.5rem)] flex-col bg-card lg:-mx-6">
      {/* Compact top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 lg:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            Kinds
          </h2>
          <Select
            value={selectedProject ? String(selectedProject.id) : "global"}
            onValueChange={setScope}
          >
            <SelectTrigger
              aria-label="Kind scope"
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
              {selectedProject.global_kind_ids.length} global +{" "}
              {kinds.filter((k) => k.scope === "project").length} project-local
            </span>
          )}
        </div>

        <Button size="sm" onClick={() => setSheetOpen(true)} className="gap-1.5">
          <PlusIcon className="size-4" aria-hidden />
          New kind
        </Button>
      </div>

      {/* Cohesive full-bleed split pane */}
      {loading ? (
        <SplitPaneSkeleton rows={6} fields={2} />
      ) : (
        <div className="grid flex-1 lg:grid-cols-[340px_minmax(0,1fr)]">
          {/* Left list */}
          <aside className="border-b border-border lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5 text-[11px]">
              <span className="font-mono font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {kinds.length} configured kind{kinds.length === 1 ? "" : "s"}
              </span>
              <span className="text-muted-foreground">Click to edit</span>
            </div>

            {kinds.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-muted-foreground">
                No kinds in this scope yet.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {kinds.map((kind) => {
                  const tone = kindTone(kind.key);
                  const active = selectedKind?.id === kind.id;
                  const count = issueCounts.get(kind.id) ?? 0;
                  return (
                    <button
                      key={`${kind.scope}-${kind.id}`}
                      type="button"
                      onClick={() => setSelectedKindId(kind.id)}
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
                            {kind.name}
                          </span>
                          <span className="truncate font-mono text-xs text-muted-foreground">
                            {kind.key}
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
                        <span className="truncate text-xs text-muted-foreground">
                          ID #{kind.id}
                          {kind.scope === "global"
                            ? " · Reusable across projects"
                            : ` · Scoped to ${selectedProject?.name ?? "project"}`}
                        </span>
                        <span className="shrink-0 rounded-sm border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {kind.scope}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Right detail pane */}
          <KindDetailPane
            key={selectedKind ? `${selectedKind.scope}-${selectedKind.id}-${selectedKind.name}-${selectedKind.key}` : "empty"}
            kind={selectedKind}
            issueCount={selectedKind ? (issueCounts.get(selectedKind.id) ?? 0) : 0}
            projects={projects}
            selectedProject={selectedProject}
            onSaved={onChanged}
            onDeleted={() => {
              onChanged();
              setSelectedKindId(null);
            }}
            onEditGlobal={() => setScope("global")}
          />
        </div>
      )}

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent>
          <KindCreateSheetForm
            key={`create-${scope}`}
            projects={projects}
            initialProjectId={selectedProject?.id ?? null}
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

function KindDetailPane({
  kind,
  issueCount,
  projects,
  selectedProject,
  onSaved,
  onDeleted,
  onEditGlobal,
}: {
  kind: KindRecord | null;
  issueCount: number;
  projects: ProjectRecord[];
  selectedProject: ProjectRecord | null;
  onSaved: () => void;
  onDeleted: () => void;
  onEditGlobal: () => void;
}) {
  const [name, setName] = useState(kind?.name ?? "");
  const [key, setKey] = useState(kind?.key ?? "");
  const [submitting, setSubmitting] = useState(false);

  if (!kind) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">
        Select a kind to inspect and edit it.
      </div>
    );
  }

  const inherited = selectedProject !== null && kind.scope === "global";
  const dirty = name.trim() !== kind.name || key.trim() !== kind.key;
  const valid = name.trim().length > 0 && key.trim().length > 0;
  const tone = kindTone(kind.key);
  const usedByProjects =
    kind.scope === "global"
      ? projects.filter((p) => p.global_kind_ids.includes(kind.id))
      : selectedProject
        ? [selectedProject]
        : [];

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || !dirty) return;
    setSubmitting(true);
    try {
      const payload = { name: name.trim(), key: key.trim() };
      if (kind.project_id != null) {
        await api.updateProjectKind(kind.project_id, kind.id, payload);
      } else {
        await api.updateGlobalKind(kind.id, payload);
      }
      toast.success("Kind updated.");
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Update failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async () => {
    try {
      if (kind.project_id != null) {
        await api.deleteProjectKind(kind.project_id, kind.id);
      } else {
        await api.deleteGlobalKind(kind.id);
      }
      toast.success("Kind deleted.");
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
            {kind.name}
          </span>
          <span className="font-mono text-xs text-muted-foreground">
            key: {kind.key}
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
                    Delete kind
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogTitle>Delete {kind.name}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Deletion is blocked while any tickets are assigned to this kind.
                  </AlertDialogDescription>
                  <AlertDialogFooter>
                    <AlertDialogCancel asChild>
                      <Button variant="outline">Cancel</Button>
                    </AlertDialogCancel>
                    <AlertDialogActionDanger onClick={remove}>
                      Delete kind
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
                Kind Settings
              </h3>
              <p className="text-xs text-muted-foreground">
                {inherited
                  ? "Inherited from global defaults. Edit in Global scope to rename or update."
                  : "Name and key must be unique within this scope."}
              </p>
            </div>
            <Badge variant={kind.scope === "project" ? "default" : "outline"}>
              {kind.scope}
            </Badge>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="detail-kind-name">Name</Label>
              <Input
                id="detail-kind-name"
                value={name}
                disabled={inherited}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="detail-kind-key">Key</Label>
              <Input
                id="detail-kind-key"
                value={key}
                disabled={inherited}
                onChange={(event) => setKey(event.target.value)}
                className="font-mono"
              />
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-card p-5 shadow-2xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Usage &amp; Scope
              </h3>
              <p className="text-xs text-muted-foreground">
                Live references across tickets and projects in this workspace.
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
                #{kind.id}
              </p>
            </div>
            <div className="rounded-md border border-border bg-background/60 px-3.5 py-2.5">
              <p className="text-[11px] text-muted-foreground">Scope</p>
              <p className="mt-0.5 text-sm font-semibold capitalize text-foreground">
                {kind.scope}
              </p>
            </div>
            <div className="rounded-md border border-border bg-background/60 px-3.5 py-2.5">
              <p className="text-[11px] text-muted-foreground">Projects enabled</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-foreground">
                {usedByProjects.length}
              </p>
            </div>
          </div>

          {usedByProjects.length > 0 && (
            <div className="mt-4 rounded-md border border-dashed border-border bg-background/40 p-3.5">
              <p className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                Enabled in projects
              </p>
              <div className="flex flex-wrap gap-1.5">
                {usedByProjects.slice(0, 18).map((p) => (
                  <Badge key={p.id} variant="outline" className="text-[11px]">
                    {p.name}
                  </Badge>
                ))}
                {usedByProjects.length > 18 && (
                  <Badge
                    variant="outline"
                    className="font-mono text-[10px] text-muted-foreground"
                  >
                    +{usedByProjects.length - 18} more
                  </Badge>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </form>
  );
}

function SplitPaneSkeleton({ rows, fields }: { rows: number; fields: number }) {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="grid flex-1 lg:grid-cols-[340px_minmax(0,1fr)]"
    >
      <div className="border-b border-border lg:border-b-0 lg:border-r">
        <div className="flex justify-between border-b border-border px-4 py-2.5">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-3.5 w-16" />
        </div>
        <div className="divide-y divide-border">
          {Array.from({ length: rows }).map((_, i) => (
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
          <Skeleton className="h-6 w-40 rounded-full" />
          <div className="flex gap-2">
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-8 w-28" />
          </div>
        </div>
        <div className="space-y-4 p-6">
          <div className="space-y-4 rounded-lg border border-border bg-card p-5">
            <Skeleton className="h-4 w-32" />
            <div className={cn("grid gap-4", fields === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
              {Array.from({ length: fields }).map((_, i) => (
                <Skeleton key={i} className="h-9 w-full" />
              ))}
            </div>
          </div>
          <div className="space-y-3 rounded-lg border border-border bg-card p-5">
            <Skeleton className="h-4 w-32" />
            <div className="grid gap-3 sm:grid-cols-3">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function KindCreateSheetForm({
  projects,
  initialProjectId,
  onSaved,
}: {
  projects: ProjectRecord[];
  initialProjectId: number | null;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [targetScope, setTargetScope] = useState<string>(
    initialProjectId != null ? String(initialProjectId) : "global",
  );
  const [submitting, setSubmitting] = useState(false);

  const valid = name.trim().length > 0 && key.trim().length > 0;
  const projectId = targetScope === "global" ? null : Number(targetScope);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSubmitting(true);
    try {
      const payload = { name: name.trim(), key: key.trim() };
      if (projectId != null) {
        await api.createProjectKind(projectId, payload);
      } else {
        await api.createGlobalKind(payload);
      }
      toast.success("Kind created.");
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
        <SheetTitle>New kind</SheetTitle>
        <SheetDescription>
          Create a global default kind or scope it strictly to one project.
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
          <Label htmlFor="sheet-kind-name">Name</Label>
          <Input
            id="sheet-kind-name"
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
          <Label htmlFor="sheet-kind-key">Key</Label>
          <Input
            id="sheet-kind-key"
            value={key}
            onChange={(e) => {
              setKeyTouched(true);
              setKey(e.target.value);
            }}
            placeholder="e.g. billing_issue"
            className="font-mono"
            required
          />
          <p className="text-xs text-muted-foreground">
            Lowercase letters, numbers, <code>_</code> or <code>-</code>.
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
          {submitting ? "Saving…" : "Create kind"}
        </Button>
      </SheetFooter>
    </form>
  );
}

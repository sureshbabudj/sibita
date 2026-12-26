import { useMemo, useState } from "react";
import {
  ArrowRightIcon,
  FolderIcon,
  LayersIcon,
  PlusIcon,
  SearchIcon,
  Settings2Icon,
  Trash2Icon,
} from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { GlobalKindsPicker } from "@/components/GlobalKindsPicker";
import {
  ProjectStatusesPicker,
  validateStatusWeights,
} from "@/components/ProjectStatusesPicker";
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
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  KindRecord,
  ProjectRecord,
  ProjectStatusInput,
  StatusRecord,
} from "@/types";

const FOLDER_COLORS = [
  "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
  "bg-sky-500/12 text-sky-600 dark:text-sky-400",
  "bg-violet-500/12 text-violet-600 dark:text-violet-400",
  "bg-amber-500/12 text-amber-600 dark:text-amber-400",
  "bg-rose-500/12 text-rose-600 dark:text-rose-400",
  "bg-indigo-500/12 text-indigo-600 dark:text-indigo-400",
  "bg-teal-500/12 text-teal-600 dark:text-teal-400",
];

function folderTone(projectId: number) {
  return FOLDER_COLORS[Math.abs(projectId) % FOLDER_COLORS.length];
}

export function ProjectsPage({
  projects,
  globalKinds,
  globalStatuses,
  loading,
  onChanged,
}: {
  projects: ProjectRecord[];
  globalKinds: KindRecord[];
  globalStatuses: StatusRecord[];
  loading: boolean;
  onChanged: () => void;
}) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<ProjectRecord | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        String(p.id).includes(q) ||
        p.kinds.some((k) => k.name.toLowerCase().includes(q)),
    );
  }, [projects, query]);

  const run = async (fn: () => Promise<unknown>, okMsg: string): Promise<boolean> => {
    try {
      await fn();
      toast.success(okMsg);
      onChanged();
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Request failed.");
      return false;
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary shadow-2xs">
            <LayersIcon className="size-5" aria-hidden />
          </div>
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Projects
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Configure kinds, weighted swimlanes, and access for each project.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {projects.length > 1 && (
            <div className="relative w-52">
              <SearchIcon
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter projects…"
                aria-label="Filter projects"
                className="h-9 bg-card pl-8 text-xs"
              />
            </div>
          )}
          <Button asChild className="gap-1.5">
            <Link to="/projects/new">
              <PlusIcon className="size-4" aria-hidden />
              New project
            </Link>
          </Button>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-52 animate-pulse rounded-xl border border-border bg-card"
            />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/70 px-6 py-16 text-center">
          <span className="mb-3 flex size-10 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
            <LayersIcon className="size-5" aria-hidden />
          </span>
          <p className="text-sm font-semibold text-foreground">
            No projects registered yet
          </p>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Create a project to configure its kinds, weighted swimlane statuses, and
            start triaging tickets.
          </p>
          <Button asChild size="sm" className="mt-4 gap-1.5">
            <Link to="/projects/new">
              <PlusIcon className="size-4" aria-hidden />
              Create your first project
            </Link>
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-border bg-card px-6 py-12 text-center text-xs text-muted-foreground">
          No projects match "{query}".
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              onManage={() => setEditing(project)}
            />
          ))}
        </div>
      )}

      {/* Slide-over Project Settings Sheet */}
      <Sheet open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <SheetContent className="w-full max-w-xl">
          {editing && (
            <ProjectSettingsSheet
              key={`${editing.id}-${editing.name}-${editing.global_kind_ids.join(",")}-${editing.statuses.map((s) => `${s.id}:${s.weight}`).join(",")}`}
              project={editing}
              globalKinds={globalKinds}
              globalStatuses={globalStatuses}
              run={run}
              onClose={() => setEditing(null)}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function ProjectCard({
  project,
  onManage,
}: {
  project: ProjectRecord;
  onManage: () => void;
}) {
  const shownKinds = project.kinds.slice(0, 5);
  const extraKinds = Math.max(0, project.kinds.length - shownKinds.length);

  return (
    <article className="flex flex-col rounded-xl border border-border bg-card shadow-2xs transition-shadow hover:shadow-sm">
      <div className="flex items-start justify-between gap-3 p-4 pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-lg",
              folderTone(project.id),
            )}
            aria-hidden
          >
            <FolderIcon className="size-4" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-foreground">
              {project.name}
            </h3>
            <p className="font-mono text-[11px] text-muted-foreground">
              #{project.id} · {project.kinds.length} kinds · {project.statuses.length}{" "}
              statuses
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={onManage}
          aria-label={`Manage ${project.name}`}
          className="h-8 shrink-0 gap-1.5 text-xs"
        >
          <Settings2Icon className="size-3.5" aria-hidden />
          Manage
        </Button>
      </div>

      {/* Swimlane preview */}
      <div className="space-y-1.5 px-4 pb-3">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Workflow
        </p>
        <div className="flex flex-wrap items-center gap-1 text-xs">
          {project.statuses.length === 0 ? (
            <span className="text-muted-foreground">No statuses</span>
          ) : (
            project.statuses.map((s, idx) => (
              <span key={s.id} className="inline-flex items-center gap-1">
                <span className="rounded-sm border border-border bg-secondary/50 px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                  {s.name}
                </span>
                {idx < project.statuses.length - 1 && (
                  <ArrowRightIcon
                    className="size-3 text-muted-foreground/60"
                    aria-hidden
                  />
                )}
              </span>
            ))
          )}
        </div>
      </div>

      {/* Kinds preview */}
      <div className="flex-1 space-y-1.5 px-4 pb-4">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Kinds
        </p>
        <div className="flex flex-wrap gap-1.5">
          {shownKinds.map((k) => (
            <Badge
              key={k.id}
              variant={k.scope === "project" ? "default" : "outline"}
              className="text-[11px]"
            >
              {k.name}
            </Badge>
          ))}
          {extraKinds > 0 && (
            <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
              +{extraKinds} more
            </Badge>
          )}
        </div>
      </div>

      {/* Footer quick links */}
      <div className="flex items-center gap-1 border-t border-border bg-secondary/30 px-2.5 py-2">
        <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
          <Link to={`/tickets?project_id=${project.id}`}>Board</Link>
        </Button>
        <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
          <Link to={`/kinds?project_id=${project.id}`}>Kinds</Link>
        </Button>
        <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
          <Link to={`/statuses?project_id=${project.id}`}>Statuses</Link>
        </Button>
        <span className="flex-1" />
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
        >
          <Link to="/team">Members</Link>
        </Button>
      </div>
    </article>
  );
}

function ProjectSettingsSheet({
  project,
  globalKinds,
  globalStatuses,
  run,
  onClose,
}: {
  project: ProjectRecord;
  globalKinds: KindRecord[];
  globalStatuses: StatusRecord[];
  run: (fn: () => Promise<unknown>, okMsg: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [section, setSection] = useState<"general" | "kinds" | "statuses">("general");
  const [draftName, setDraftName] = useState(project.name);
  const [selectedGlobals, setSelectedGlobals] = useState<number[]>(
    project.global_kind_ids,
  );
  const [draftStatuses, setDraftStatuses] = useState<ProjectStatusInput[]>(() =>
    project.statuses.map((s) => ({ status_id: s.id, weight: s.weight })),
  );

  const localKindsCount = project.kinds.filter((k) => k.scope === "project").length;
  const localStatuses = project.statuses.filter((s) => s.scope === "project");
  const allSelectableStatuses = [
    ...globalStatuses.map((s) => ({ id: s.id, name: s.name })),
    ...localStatuses.map((s) => ({ id: s.id, name: s.name })),
  ];
  const dirtyName = draftName.trim() !== "" && draftName.trim() !== project.name;
  const validGlobals = selectedGlobals.length + localKindsCount >= 1;
  const statusValidation = validateStatusWeights(draftStatuses, allSelectableStatuses);

  return (
    <div className="flex h-full flex-col">
      <SheetHeader>
        <SheetTitle>{project.name}</SheetTitle>
        <SheetDescription>
          Project #{project.id} settings, enabled global kinds, and swimlane weights.
        </SheetDescription>
      </SheetHeader>

      <div className="mb-4 inline-flex items-center gap-1 rounded-lg border border-border bg-secondary/50 p-1">
        {(
          [
            ["general", "General"],
            ["kinds", "Global kinds"],
            ["statuses", "Swimlanes"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSection(key)}
            className={cn(
              "flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
              section === key
                ? "bg-card text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto pr-1">
        {section === "general" && (
          <>
            <div className="space-y-2">
              <Label htmlFor={`project-name-${project.id}`}>Project name</Label>
              <Input
                id={`project-name-${project.id}`}
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
              />
              <Button
                size="sm"
                disabled={!dirtyName}
                onClick={async () => {
                  const ok = await run(
                    () => api.updateProject(project.id, { name: draftName.trim() }),
                    "Project renamed.",
                  );
                  if (ok) onClose();
                }}
              >
                Save name
              </Button>
            </div>

            <div className="rounded-lg border border-destructive/30 bg-alert-soft/50 p-4">
              <p className="text-sm font-semibold text-destructive">Danger zone</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Deleting removes this project, its memberships, and its invitations.
                Blocked while any tickets exist.
              </p>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="destructive"
                    size="sm"
                    aria-label={`Delete project ${project.name}`}
                    className="mt-3 gap-1.5"
                  >
                    <Trash2Icon className="size-3.5" aria-hidden />
                    Delete project
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogTitle>Delete {project.name}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This permanently deletes the project and removes its members and
                    invitations. Projects with tickets cannot be deleted.
                  </AlertDialogDescription>
                  <AlertDialogFooter>
                    <AlertDialogCancel asChild>
                      <Button variant="outline">Cancel</Button>
                    </AlertDialogCancel>
                    <AlertDialogActionDanger
                      onClick={async () => {
                        const ok = await run(
                          () => api.deleteProject(project.id),
                          "Project deleted.",
                        );
                        if (ok) onClose();
                      }}
                    >
                      Delete project
                    </AlertDialogActionDanger>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </>
        )}

        {section === "kinds" && (
          <div className="space-y-3">
            <GlobalKindsPicker
              globalKinds={globalKinds}
              selectedIds={selectedGlobals}
              onChange={setSelectedGlobals}
            />
            {!validGlobals && (
              <p className="text-xs text-destructive">
                Select at least 1 global kind or keep a project-specific kind.
              </p>
            )}
            <div className="flex justify-end">
              <Button
                size="sm"
                disabled={!validGlobals}
                onClick={async () => {
                  const ok = await run(
                    () =>
                      api.updateProject(project.id, {
                        global_kind_ids: selectedGlobals,
                      }),
                    "Global kinds updated.",
                  );
                  if (ok) onClose();
                }}
              >
                Save kinds
              </Button>
            </div>
          </div>
        )}

        {section === "statuses" && (
          <div className="space-y-3">
            <ProjectStatusesPicker
              globalStatuses={globalStatuses}
              existingLocalStatuses={localStatuses}
              selected={draftStatuses}
              onChange={setDraftStatuses}
            />
            <div className="flex justify-end">
              <Button
                size="sm"
                disabled={statusValidation.hasErrors}
                onClick={async () => {
                  const ok = await run(
                    () => api.updateProjectStatuses(project.id, draftStatuses),
                    "Project statuses updated.",
                  );
                  if (ok) onClose();
                }}
              >
                Save statuses
              </Button>
            </div>
          </div>
        )}
      </div>

      <SheetFooter>
        <SheetClose asChild>
          <Button type="button" variant="outline">
            Close
          </Button>
        </SheetClose>
      </SheetFooter>
    </div>
  );
}

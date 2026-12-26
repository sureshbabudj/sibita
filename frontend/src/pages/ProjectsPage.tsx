import { useState } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { GlobalKindsPicker } from "@/components/GlobalKindsPicker";
import {
  ProjectStatusesPicker,
  validateStatusWeights,
} from "@/components/ProjectStatusesPicker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api";
import type {
  KindRecord,
  ProjectRecord,
  ProjectStatusInput,
  StatusRecord,
} from "@/types";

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
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-ink-50">
            Projects
          </h2>
          <p className="mt-1 text-sm text-ink-400">
            Configure kinds and weighted status swimlanes for each project.
          </p>
        </div>
        <Button asChild className="gap-1.5">
          <Link to="/projects/new">
            <PlusIcon className="size-4" aria-hidden />
            New project
          </Link>
        </Button>
      </div>

      {loading ? (
        <div className="h-32 animate-pulse rounded-lg border border-ink-800 bg-ink-900" />
      ) : projects.length === 0 ? (
        <div className="rounded-lg border border-ink-800 bg-ink-900 px-6 py-12 text-center">
          <p className="text-sm font-medium text-ink-200">
            No projects registered yet.
          </p>
          <p className="mt-1 text-xs text-ink-400">
            Create a project to configure its kinds, statuses, and start collecting
            tickets.
          </p>
          <Button asChild variant="outline" size="sm" className="mt-4">
            <Link to="/projects/new">Create your first project</Link>
          </Button>
        </div>
      ) : (
        <ul className="space-y-3">
          {projects.map((project) => (
            <ProjectCard
              key={`${project.id}-${project.name}-${project.global_kind_ids.join(",")}-${project.statuses.map((s) => `${s.id}:${s.weight}`).join(",")}`}
              project={project}
              globalKinds={globalKinds}
              globalStatuses={globalStatuses}
              run={run}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function ProjectCard({
  project,
  globalKinds,
  globalStatuses,
  run,
}: {
  project: ProjectRecord;
  globalKinds: KindRecord[];
  globalStatuses: StatusRecord[];
  run: (fn: () => Promise<unknown>, okMsg: string) => Promise<boolean>;
}) {
  const [draftName, setDraftName] = useState(project.name);
  const [editingPanel, setEditingPanel] = useState<"none" | "globals" | "statuses">(
    "none",
  );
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
    <li className="rounded-lg border border-ink-800 bg-ink-900 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant="outline" className="font-mono text-[11px]">
          #{project.id}
        </Badge>
        <Input
          aria-label={`Project name for #${project.id}`}
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          className="h-9 min-w-44 max-w-xs flex-1 text-sm"
        />

        <span className="flex-1" />

        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setDraftStatuses(
              project.statuses.map((s) => ({ status_id: s.id, weight: s.weight })),
            );
            setEditingPanel((p) => (p === "statuses" ? "none" : "statuses"));
          }}
        >
          {editingPanel === "statuses" ? "Close statuses" : "Edit statuses"}
        </Button>

        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setSelectedGlobals(project.global_kind_ids);
            setEditingPanel((p) => (p === "globals" ? "none" : "globals"));
          }}
        >
          {editingPanel === "globals" ? "Close globals" : "Edit globals"}
        </Button>

        <Button variant="outline" size="sm" asChild>
          <Link to={`/kinds?project_id=${project.id}`}>Kinds</Link>
        </Button>

        <Button variant="outline" size="sm" asChild>
          <Link to={`/statuses?project_id=${project.id}`}>Statuses</Link>
        </Button>

        <Button
          variant="outline"
          size="sm"
          disabled={!dirtyName}
          onClick={() =>
            run(
              () => api.updateProject(project.id, { name: draftName.trim() }),
              "Project renamed.",
            )
          }
        >
          Save
        </Button>

        <Button
          variant="ghost"
          size="sm"
          aria-label={`Delete project ${project.name}`}
          className="gap-1.5 text-alert-400 hover:bg-alert-soft hover:text-alert-400"
          onClick={() => run(() => api.deleteProject(project.id), "Project deleted.")}
        >
          <Trash2Icon className="size-3.5" aria-hidden />
          Delete
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-400">
          Kinds ({project.kinds.length}):
        </span>
        {project.kinds.map((k) => (
          <Badge key={k.id} variant={k.scope === "project" ? "default" : "outline"}>
            {k.name}
          </Badge>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-ink-400">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
          Swimlanes:
        </span>
        <span className="font-medium text-ink-200">
          {project.statuses.map((s) => s.name).join(" → ") || "none"}
        </span>
      </div>

      {editingPanel === "globals" && (
        <div className="mt-4 space-y-3 border-t border-ink-800 pt-4">
          <GlobalKindsPicker
            globalKinds={globalKinds}
            selectedIds={selectedGlobals}
            onChange={setSelectedGlobals}
          />
          {!validGlobals && (
            <p className="text-xs text-alert-400">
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
                if (ok) setEditingPanel("none");
              }}
            >
              Save selection
            </Button>
          </div>
        </div>
      )}

      {editingPanel === "statuses" && (
        <div className="mt-4 space-y-3 border-t border-ink-800 pt-4">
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
                if (ok) setEditingPanel("none");
              }}
            >
              Save statuses
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

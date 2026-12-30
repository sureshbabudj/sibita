import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftIcon,
  CableIcon,
  CircleDotIcon,
  KeyRoundIcon,
  Settings2Icon,
  TagIcon,
  Trash2Icon,
  UsersIcon,
} from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { GlobalKindsPicker } from "@/components/GlobalKindsPicker";
import {
  INTEGRATION_PROVIDERS,
  IntegrationDetailPanel,
  IntegrationProviderList,
  IntegrationSplitSkeleton,
  type IntegrationSavePatch,
} from "@/components/IntegrationConfigPanel";
import { ProjectIngestKeys } from "@/components/ProjectIngestKeys";
import { ProjectFolderIcon } from "@/components/ProjectFolderIcon";
import { AssignedUsersSection } from "@/components/ProjectMemberSheets";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  AuthUser,
  IntegrationProvider,
  IntegrationRecord,
  KindRecord,
  ProjectRecord,
  ProjectStatusInput,
  StatusRecord,
  Ticket,
} from "@/types";

type ProjectTab =
  | "general"
  | "users"
  | "kinds"
  | "statuses"
  | "integrations"
  | "ingest-keys";

function parseTab(raw: string | null): ProjectTab {
  if (
    raw === "users" ||
    raw === "kinds" ||
    raw === "statuses" ||
    raw === "integrations" ||
    raw === "ingest-keys"
  ) {
    return raw;
  }
  return "general";
}

export function ProjectDetailPage({
  user,
  projects,
  tickets = [],
  globalKinds,
  globalStatuses,
  loading = false,
  onSelectProject,
  onChanged,
}: {
  user: AuthUser;
  projects: ProjectRecord[];
  tickets?: Ticket[];
  globalKinds: KindRecord[];
  globalStatuses: StatusRecord[];
  loading?: boolean;
  onSelectProject?: (projectId: number) => void;
  onChanged: () => void;
}) {
  const { id } = useParams();
  const projectId = Number(id);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = parseTab(params.get("tab"));

  const project = projects.find((p) => p.id === projectId) ?? null;

  useEffect(() => {
    if (project) onSelectProject?.(project.id);
  }, [project, onSelectProject]);

  const setTab = (next: ProjectTab) => {
    const updated = new URLSearchParams(params);
    if (next === "general") updated.delete("tab");
    else updated.set("tab", next);
    setParams(updated, { replace: true });
  };

  if (loading) {
    return (
      <div
        role="status"
        aria-label="Loading project"
        className="mx-auto max-w-6xl space-y-6"
      >
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-lg" />
          <div className="space-y-1.5">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-3.5 w-60" />
          </div>
        </div>
        <div className="flex gap-4 border-b border-border pb-2">
          <Skeleton className="h-5 w-20" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-5 w-28" />
        </div>
        <div className="space-y-4 rounded-lg border border-border bg-card p-6">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-9 max-w-md" />
          <Skeleton className="h-8 w-24" />
        </div>
      </div>
    );
  }

  if (!Number.isFinite(projectId) || projectId <= 0 || !project) {
    return (
      <div className="mx-auto max-w-xl rounded-lg border border-dashed border-border bg-card p-10 text-center">
        <p className="text-sm font-semibold text-foreground">Project not found</p>
        <p className="mt-1 text-xs text-muted-foreground">
          This project may have been deleted or you may not have access.
        </p>
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link to="/projects">Back to projects</Link>
        </Button>
      </div>
    );
  }

  const projectTickets = tickets.filter((t) => t.project_id === project.id);
  const doneCount = projectTickets.filter((t) => {
    const k = t.status_key.toLowerCase();
    return k === "done" || k === "resolved";
  }).length;
  const openCount = projectTickets.filter((t) => {
    const k = t.status_key.toLowerCase();
    return (
      k !== "done" &&
      k !== "resolved" &&
      k !== "rejected" &&
      k !== "canceled" &&
      k !== "cancelled"
    );
  }).length;
  const resolvedPct =
    projectTickets.length === 0
      ? 0
      : Math.round((doneCount / projectTickets.length) * 100);

  const canManageIntegrations =
    user.is_superadmin ||
    user.memberships.some((m) => m.project_id === project.id && m.role === "owner");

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
      <div className="space-y-4">
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3.5" aria-hidden />
          All projects
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <ProjectFolderIcon
              name={project.name}
              projectId={project.id}
              className="h-10 w-12"
            />
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-foreground">
                {project.name}
              </h2>
              <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                #{project.id} · {openCount} open · {resolvedPct}% resolved ·{" "}
                {project.kinds.length} kinds · {project.statuses.length} statuses
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button asChild variant="outline" size="sm" className="h-8 text-xs">
              <Link to={`/tickets?project_id=${project.id}`}>Board</Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="h-8 text-xs">
              <Link to={`/kinds?project_id=${project.id}`}>Kinds</Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="h-8 text-xs">
              <Link to={`/statuses?project_id=${project.id}`}>Statuses</Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="h-8 text-xs">
              <Link to={`/projects/${project.id}?tab=users`}>Members</Link>
            </Button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-border">
        <div
          role="tablist"
          aria-label="Project sections"
          className="-mb-px flex items-center gap-1 overflow-x-auto"
        >
          {(
            [
              ["general", "General", Settings2Icon],
              ["users", "Users", UsersIcon],
              ["kinds", "Kinds", TagIcon],
              ["statuses", "Swimlanes", CircleDotIcon],
              ["integrations", "Integrations", CableIcon],
              ["ingest-keys", "Ingest keys", KeyRoundIcon],
            ] as const
          ).map(([key, label, Icon]) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(key)}
                className={cn(
                  "inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab content */}
      {tab === "general" && (
        <GeneralTab
          key={`${project.id}-${project.name}`}
          project={project}
          run={run}
          onDeleted={() => navigate("/projects")}
        />
      )}

      {tab === "users" && (
        <div className="max-w-3xl">
          {canManageIntegrations ? (
            <AssignedUsersSection user={user} project={project} />
          ) : (
            <div className="rounded-lg border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
              Project owner access is required to view and manage assigned users.
            </div>
          )}
        </div>
      )}

      {tab === "kinds" && (
        <KindsTab
          key={`${project.id}-${project.global_kind_ids.join(",")}-${project.kinds.map((k) => k.id).join(",")}`}
          project={project}
          projectTickets={projectTickets}
          globalKinds={globalKinds}
          canManage={canManageIntegrations}
          run={run}
        />
      )}

      {tab === "statuses" && (
        <StatusesTab
          key={`${project.id}-${project.statuses.map((s) => `${s.id}:${s.weight}`).join(",")}`}
          project={project}
          globalStatuses={globalStatuses}
          run={run}
        />
      )}

      {tab === "integrations" && (
        <ProjectIntegrationsTab project={project} canManage={canManageIntegrations} />
      )}

      {tab === "ingest-keys" && (
        <ProjectIngestKeys project={project} canManage={canManageIntegrations} />
      )}
    </div>
  );
}

function GeneralTab({
  project,
  run,
  onDeleted,
}: {
  project: ProjectRecord;
  run: (fn: () => Promise<unknown>, okMsg: string) => Promise<boolean>;
  onDeleted: () => void;
}) {
  const [draftName, setDraftName] = useState(project.name);
  const dirtyName = draftName.trim() !== "" && draftName.trim() !== project.name;

  return (
    <div className="max-w-2xl space-y-5">
      <section className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-2xs">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Project name</h3>
          <p className="text-xs text-muted-foreground">
            Shown across boards, issue lists, and navigation.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`project-name-${project.id}`}>Name</Label>
          <Input
            id={`project-name-${project.id}`}
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            className="max-w-md"
          />
        </div>
        <Button
          size="sm"
          disabled={!dirtyName}
          onClick={() =>
            void run(
              () => api.updateProject(project.id, { name: draftName.trim() }),
              "Project renamed.",
            )
          }
        >
          Save name
        </Button>
      </section>

      <section className="rounded-lg border border-destructive/30 bg-alert-soft/40 p-6">
        <h3 className="text-sm font-semibold text-destructive">Danger zone</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Deleting removes this project, its memberships, and its invitations. Blocked
          while any tickets exist.
        </p>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="destructive"
              size="sm"
              aria-label={`Delete project ${project.name}`}
              className="mt-4 gap-1.5"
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
                  if (ok) onDeleted();
                }}
              >
                Delete project
              </AlertDialogActionDanger>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </section>
    </div>
  );
}

function KindsTab({
  project,
  projectTickets,
  globalKinds,
  canManage,
  run,
}: {
  project: ProjectRecord;
  projectTickets: Ticket[];
  globalKinds: KindRecord[];
  canManage: boolean;
  run: (fn: () => Promise<unknown>, okMsg: string) => Promise<boolean>;
}) {
  const [selectedGlobals, setSelectedGlobals] = useState<number[]>(
    project.global_kind_ids,
  );
  const localKinds = project.kinds.filter((k) => k.scope === "project");
  const validGlobals = selectedGlobals.length + localKinds.length >= 1;
  const totalKinds = project.kinds.length;

  return (
    <div className="max-w-3xl space-y-5">
      <section className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-2xs">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Enabled global kinds</h3>
          <p className="text-xs text-muted-foreground">
            Choose which global kinds are available in {project.name}.
          </p>
        </div>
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
        <div className="flex justify-end border-t border-border pt-4">
          <Button
            size="sm"
            disabled={!validGlobals}
            onClick={() =>
              void run(
                () =>
                  api.updateProject(project.id, {
                    global_kind_ids: selectedGlobals,
                  }),
                "Global kinds updated.",
              )
            }
          >
            Save kinds
          </Button>
        </div>
      </section>

      <section className="overflow-hidden rounded-lg border border-border bg-card shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Project-local kinds
              <span className="ml-2 rounded-full bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                {localKinds.length}
              </span>
            </h3>
            <p className="text-xs text-muted-foreground">
              Kinds created specifically for {project.name}. Cannot be deleted while
              assigned to issues or if it is the last remaining kind.
            </p>
          </div>
          <Button asChild variant="outline" size="sm" className="h-8 text-xs">
            <Link to={`/kinds?project_id=${project.id}`}>Manage in Kinds</Link>
          </Button>
        </div>

        {localKinds.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-muted-foreground">
            No project-local kinds configured for {project.name}.
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {localKinds.map((kind) => {
              const issueCount = projectTickets.filter(
                (t) => t.kind_id === kind.id,
              ).length;
              const isLastKind = totalKinds <= 1;
              const blockedReason = !canManage
                ? "Only project owners can delete kinds"
                : issueCount > 0
                  ? `Cannot delete: assigned to ${issueCount} issue${issueCount === 1 ? "" : "s"}`
                  : isLastKind
                    ? "Project must keep at least 1 kind"
                    : null;

              return (
                <li
                  key={kind.id}
                  className="flex items-center justify-between gap-3 px-6 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium text-foreground">
                        {kind.name}
                      </span>
                      <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                        {kind.key}
                      </span>
                      <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-medium text-primary">
                        local
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {issueCount} issue{issueCount === 1 ? "" : "s"}
                    </p>
                  </div>

                  {blockedReason ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled
                      title={blockedReason}
                      aria-label={`Delete kind ${kind.name}`}
                      className="size-8 text-muted-foreground opacity-40"
                    >
                      <Trash2Icon className="size-3.5" aria-hidden />
                    </Button>
                  ) : (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          title={`Delete ${kind.name}`}
                          aria-label={`Delete kind ${kind.name}`}
                          className="size-8 text-muted-foreground hover:bg-alert-soft hover:text-destructive"
                        >
                          <Trash2Icon className="size-3.5" aria-hidden />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogTitle>Delete {kind.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          This permanently deletes the local kind{" "}
                          <span className="font-mono">{kind.key}</span> from{" "}
                          {project.name}. Deletion is blocked by the server if any issues
                          use it.
                        </AlertDialogDescription>
                        <AlertDialogFooter>
                          <AlertDialogCancel asChild>
                            <Button variant="outline">Cancel</Button>
                          </AlertDialogCancel>
                          <AlertDialogActionDanger
                            onClick={() =>
                              void run(
                                () => api.deleteProjectKind(project.id, kind.id),
                                `Deleted kind ${kind.name}.`,
                              )
                            }
                          >
                            Delete kind
                          </AlertDialogActionDanger>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function StatusesTab({
  project,
  globalStatuses,
  run,
}: {
  project: ProjectRecord;
  globalStatuses: StatusRecord[];
  run: (fn: () => Promise<unknown>, okMsg: string) => Promise<boolean>;
}) {
  const [draftStatuses, setDraftStatuses] = useState<ProjectStatusInput[]>(() =>
    project.statuses.map((s) => ({ status_id: s.id, weight: s.weight })),
  );
  const localStatuses = project.statuses.filter((s) => s.scope === "project");
  const allSelectableStatuses = [
    ...globalStatuses.map((s) => ({ id: s.id, name: s.name })),
    ...localStatuses.map((s) => ({ id: s.id, name: s.name })),
  ];
  const statusValidation = validateStatusWeights(draftStatuses, allSelectableStatuses);

  return (
    <section className="max-w-3xl space-y-4 rounded-lg border border-border bg-card p-6 shadow-2xs">
      <div>
        <h3 className="text-sm font-semibold text-foreground">
          Swimlane statuses &amp; weights
        </h3>
        <p className="text-xs text-muted-foreground">
          Select enabled statuses and assign unique weights to control board column order
          for {project.name}.
        </p>
      </div>
      <ProjectStatusesPicker
        globalStatuses={globalStatuses}
        existingLocalStatuses={localStatuses}
        selected={draftStatuses}
        onChange={setDraftStatuses}
      />
      <div className="flex justify-end border-t border-border pt-4">
        <Button
          size="sm"
          disabled={statusValidation.hasErrors}
          onClick={() =>
            void run(
              () => api.updateProjectStatuses(project.id, draftStatuses),
              "Project statuses updated.",
            )
          }
        >
          Save statuses
        </Button>
      </div>
    </section>
  );
}

function ProjectIntegrationsTab({
  project,
  canManage,
}: {
  project: ProjectRecord;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [selectedProvider, setSelectedProvider] =
    useState<IntegrationProvider>("discord");

  const query = useQuery({
    queryKey: ["integrations", "project", project.id],
    queryFn: () => api.listProjectIntegrations(project.id),
    enabled: canManage,
  });

  const membersQuery = useQuery({
    queryKey: ["members", project.id],
    queryFn: () => api.listProjectMembers(project.id),
    enabled: canManage,
  });

  const saveMutation = useMutation({
    mutationFn: (patch: IntegrationSavePatch) =>
      api.updateProjectIntegration(project.id, selectedProvider, patch),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["integrations", "project", project.id] });
      toast.success("Project integration saved.");
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Could not save integration.");
    },
  });

  const testMutation = useMutation({
    mutationFn: (patch: IntegrationSavePatch) =>
      api.testProjectIntegration(project.id, selectedProvider, patch),
    onSuccess: () => toast.success("Test notification sent."),
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Test delivery failed.");
    },
  });

  if (!canManage) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
        Project owner access is required to configure integrations for {project.name}.
      </div>
    );
  }

  const records = query.data ?? [];
  const selected: IntegrationRecord = records.find(
    (record) => record.provider === selectedProvider,
  ) ?? {
    provider: selectedProvider,
    enabled: false,
    mode: "inherit",
    inherited: true,
    config: {},
  };
  const providerMeta = INTEGRATION_PROVIDERS.find(
    (item) => item.provider === selectedProvider,
  )!;

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card shadow-2xs">
      {query.isLoading ? (
        <IntegrationSplitSkeleton />
      ) : (
        <div className="grid lg:grid-cols-[300px_minmax(0,1fr)]">
          <IntegrationProviderList
            records={records}
            selectedProvider={selectedProvider}
            projectMode
            onSelect={setSelectedProvider}
          />
          <IntegrationDetailPanel
            key={`${project.id}-${selectedProvider}-${selected.mode}-${selected.enabled}-${JSON.stringify(selected.config)}`}
            provider={providerMeta}
            record={selected}
            projectMode
            project={project}
            projectMembers={membersQuery.data ?? []}
            onSave={saveMutation.mutate}
            onTest={testMutation.mutate}
            saving={saveMutation.isPending}
            testing={testMutation.isPending}
          />
        </div>
      )}
    </div>
  );
}

import { useState } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  AppStatusesPicker,
  validateStatusWeights,
} from "@/components/AppStatusesPicker";
import { GlobalKindsPicker } from "@/components/GlobalKindsPicker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api";
import type { AppRecord, AppStatusInput, KindRecord, StatusRecord } from "@/types";

export function AppsPage({
  apps,
  globalKinds,
  globalStatuses,
  loading,
  onChanged,
}: {
  apps: AppRecord[];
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
          <h2 className="text-xl font-semibold tracking-tight text-ink-50">Apps</h2>
          <p className="mt-1 text-sm text-ink-400">
            Configure kinds and weighted status swimlanes for each app.
          </p>
        </div>
        <Button asChild className="gap-1.5">
          <Link to="/apps/new">
            <PlusIcon className="size-4" aria-hidden />
            New app
          </Link>
        </Button>
      </div>

      {loading ? (
        <div className="h-32 animate-pulse rounded-lg border border-ink-800 bg-ink-900" />
      ) : apps.length === 0 ? (
        <div className="rounded-lg border border-ink-800 bg-ink-900 px-6 py-12 text-center">
          <p className="text-sm font-medium text-ink-200">No apps registered yet.</p>
          <p className="mt-1 text-xs text-ink-400">
            Create an app to configure its kinds, statuses, and start collecting tickets.
          </p>
          <Button asChild variant="outline" size="sm" className="mt-4">
            <Link to="/apps/new">Create your first app</Link>
          </Button>
        </div>
      ) : (
        <ul className="space-y-3">
          {apps.map((app) => (
            <AppCard
              key={`${app.id}-${app.name}-${app.global_kind_ids.join(",")}-${app.statuses.map((s) => `${s.id}:${s.weight}`).join(",")}`}
              app={app}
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

function AppCard({
  app,
  globalKinds,
  globalStatuses,
  run,
}: {
  app: AppRecord;
  globalKinds: KindRecord[];
  globalStatuses: StatusRecord[];
  run: (fn: () => Promise<unknown>, okMsg: string) => Promise<boolean>;
}) {
  const [draftName, setDraftName] = useState(app.name);
  const [editingPanel, setEditingPanel] = useState<"none" | "globals" | "statuses">(
    "none",
  );
  const [selectedGlobals, setSelectedGlobals] = useState<number[]>(app.global_kind_ids);
  const [draftStatuses, setDraftStatuses] = useState<AppStatusInput[]>(() =>
    app.statuses.map((s) => ({ status_id: s.id, weight: s.weight })),
  );

  const localKindsCount = app.kinds.filter((k) => k.scope === "app").length;
  const localStatuses = app.statuses.filter((s) => s.scope === "app");
  const allSelectableStatuses = [
    ...globalStatuses.map((s) => ({ id: s.id, name: s.name })),
    ...localStatuses.map((s) => ({ id: s.id, name: s.name })),
  ];
  const dirtyName = draftName.trim() !== "" && draftName.trim() !== app.name;
  const validGlobals = selectedGlobals.length + localKindsCount >= 1;
  const statusValidation = validateStatusWeights(draftStatuses, allSelectableStatuses);

  return (
    <li className="rounded-lg border border-ink-800 bg-ink-900 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant="outline" className="font-mono text-[11px]">
          #{app.id}
        </Badge>
        <Input
          aria-label={`App name for #${app.id}`}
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
              app.statuses.map((s) => ({ status_id: s.id, weight: s.weight })),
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
            setSelectedGlobals(app.global_kind_ids);
            setEditingPanel((p) => (p === "globals" ? "none" : "globals"));
          }}
        >
          {editingPanel === "globals" ? "Close globals" : "Edit globals"}
        </Button>

        <Button variant="outline" size="sm" asChild>
          <Link to={`/kinds?app_id=${app.id}`}>Kinds</Link>
        </Button>

        <Button variant="outline" size="sm" asChild>
          <Link to={`/statuses?app_id=${app.id}`}>Statuses</Link>
        </Button>

        <Button
          variant="outline"
          size="sm"
          disabled={!dirtyName}
          onClick={() =>
            run(
              () => api.updateApp(app.id, { name: draftName.trim() }),
              "App renamed.",
            )
          }
        >
          Save
        </Button>

        <Button
          variant="ghost"
          size="sm"
          aria-label={`Delete app ${app.name}`}
          className="gap-1.5 text-alert-400 hover:bg-alert-soft hover:text-alert-400"
          onClick={() => run(() => api.deleteApp(app.id), "App deleted.")}
        >
          <Trash2Icon className="size-3.5" aria-hidden />
          Delete
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-400">
          Kinds ({app.kinds.length}):
        </span>
        {app.kinds.map((k) => (
          <Badge key={k.id} variant={k.scope === "app" ? "default" : "outline"}>
            {k.name}
          </Badge>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-ink-400">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
          Swimlanes:
        </span>
        <span className="font-medium text-ink-200">
          {app.statuses.map((s) => s.name).join(" → ") || "none"}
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
              Select at least 1 global kind or keep an app-specific kind.
            </p>
          )}
          <div className="flex justify-end">
            <Button
              size="sm"
              disabled={!validGlobals}
              onClick={async () => {
                const ok = await run(
                  () => api.updateApp(app.id, { global_kind_ids: selectedGlobals }),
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
          <AppStatusesPicker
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
                  () => api.updateAppStatuses(app.id, draftStatuses),
                  "App statuses updated.",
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

import { useState } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { GlobalKindsPicker } from "@/components/GlobalKindsPicker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api";
import { kindLabel } from "@/lib/constants";
import type { AppRecord, KindRecord } from "@/types";

export function AppsPage({
  apps,
  globalKinds,
  loading,
  onChanged,
}: {
  apps: AppRecord[];
  globalKinds: KindRecord[];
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
            Pick which global kinds apply to each app and add app-specific kinds.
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
            Create an app to configure its kinds and start collecting tickets.
          </p>
          <Button asChild variant="outline" size="sm" className="mt-4">
            <Link to="/apps/new">Create your first app</Link>
          </Button>
        </div>
      ) : (
        <ul className="space-y-3">
          {apps.map((app) => (
            <AppCard
              key={`${app.id}-${app.name}-${app.global_kind_ids.join(",")}`}
              app={app}
              globalKinds={globalKinds}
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
  run,
}: {
  app: AppRecord;
  globalKinds: KindRecord[];
  run: (fn: () => Promise<unknown>, okMsg: string) => Promise<boolean>;
}) {
  const [draftName, setDraftName] = useState(app.name);
  const [editingGlobals, setEditingGlobals] = useState(false);
  const [selectedGlobals, setSelectedGlobals] = useState<number[]>(app.global_kind_ids);

  const localCount = app.kinds.filter((k) => k.scope === "app").length;
  const dirtyName = draftName.trim() !== "" && draftName.trim() !== app.name;
  const totalAfterEdit = selectedGlobals.length + localCount;
  const validGlobals = totalAfterEdit >= 1;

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
            setSelectedGlobals(app.global_kind_ids);
            setEditingGlobals((open) => !open);
          }}
        >
          {editingGlobals ? "Close globals" : "Edit globals"}
        </Button>

        <Button variant="outline" size="sm" asChild>
          <Link to={`/kinds?app_id=${app.id}`}>Manage kinds</Link>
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
          className="gap-1.5 text-alert-400 hover:bg-alert-500/10 hover:text-alert-400"
          onClick={() => run(() => api.deleteApp(app.id), "App deleted.")}
        >
          <Trash2Icon className="size-3.5" aria-hidden />
          Delete
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-400">
          Active kinds ({app.kinds.length}):
        </span>
        {app.kinds.map((k) => (
          <Badge key={k.id} variant={k.scope === "app" ? "default" : "outline"}>
            {kindLabel(k.name)}
          </Badge>
        ))}
      </div>

      {editingGlobals && (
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
                  () =>
                    api.updateApp(app.id, { global_kind_ids: selectedGlobals }),
                  "Global kinds updated.",
                );
                if (ok) setEditingGlobals(false);
              }}
            >
              Save selection
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

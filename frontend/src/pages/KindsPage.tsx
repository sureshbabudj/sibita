import { useState } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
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
import { ApiError, api } from "@/lib/api";
import type { AppRecord, KindRecord } from "@/types";

export function KindsPage({
  apps,
  globalKinds,
  onChanged,
}: {
  apps: AppRecord[];
  globalKinds: KindRecord[];
  onChanged: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const scope = params.get("app_id") ?? "global";
  const selectedApp =
    scope === "global" ? null : (apps.find((a) => String(a.id) === scope) ?? null);
  const kinds = selectedApp ? selectedApp.kinds : globalKinds;

  const setScope = (next: string) => {
    if (next === "global") {
      setParams({});
    } else {
      setParams({ app_id: next });
    }
  };

  const run = async (fn: () => Promise<unknown>, okMsg: string) => {
    try {
      await fn();
      toast.success(okMsg);
      onChanged();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Request failed.");
    }
  };

  const newKindTo = selectedApp ? `/kinds/new?app_id=${selectedApp.id}` : "/kinds/new";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-ink-50">Kinds</h2>
          <p className="mt-1 text-sm text-ink-400">
            Manage global default kinds or kinds scoped to a single app.
          </p>
        </div>
        <Button asChild className="gap-1.5">
          <Link to={newKindTo}>
            <PlusIcon className="size-4" aria-hidden />
            New kind
          </Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="w-60 space-y-1.5">
          <Label>Scope</Label>
          <Select value={selectedApp ? String(selectedApp.id) : "global"} onValueChange={setScope}>
            <SelectTrigger aria-label="Kind scope">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="global">Global defaults</SelectItem>
              {apps.map((a) => (
                <SelectItem key={a.id} value={String(a.id)}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {selectedApp && (
          <p className="pb-2 text-xs text-ink-400">
            Showing {selectedApp.global_kind_ids.length} selected global kind(s) plus
            kinds scoped to {selectedApp.name}.{" "}
            <Link to="/apps" className="text-signal-300 underline">
              Change globals
            </Link>
          </p>
        )}
      </div>

      {kinds.length === 0 ? (
        <div className="rounded-lg border border-ink-800 bg-ink-900 px-6 py-12 text-center">
          <p className="text-sm font-medium text-ink-200">No kinds in this scope yet.</p>
          <Button asChild variant="outline" size="sm" className="mt-4">
            <Link to={newKindTo}>Create a kind</Link>
          </Button>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {kinds.map((kind) => (
            <KindCard
              key={`${kind.id}-${kind.name}`}
              kind={kind}
              selectedAppId={selectedApp?.id ?? null}
              onEditGlobal={() => setScope("global")}
              run={run}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function KindCard({
  kind,
  selectedAppId,
  onEditGlobal,
  run,
}: {
  kind: KindRecord;
  selectedAppId: number | null;
  onEditGlobal: () => void;
  run: (fn: () => Promise<unknown>, okMsg: string) => Promise<void>;
}) {
  const [draftName, setDraftName] = useState(kind.name);
  const inherited = selectedAppId !== null && kind.scope === "global";
  const dirty = draftName.trim() !== "" && draftName.trim() !== kind.name;

  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border border-ink-800 bg-ink-900 px-4 py-3">
      <Badge variant="outline" className="font-mono text-[11px]">
        #{kind.id}
      </Badge>
      <Input
        aria-label={`Kind name for #${kind.id}`}
        value={draftName}
        onChange={(e) => setDraftName(e.target.value)}
        disabled={inherited}
        className="h-9 min-w-40 max-w-xs flex-1 text-sm"
      />
      <Badge variant={kind.scope === "app" ? "default" : "outline"}>{kind.scope}</Badge>

      <span className="flex-1" />

      {inherited ? (
        <Button variant="ghost" size="sm" onClick={onEditGlobal} className="text-xs">
          Edit in Global
        </Button>
      ) : (
        <>
          <Button
            variant="outline"
            size="sm"
            disabled={!dirty}
            onClick={() =>
              run(
                () =>
                  selectedAppId !== null
                    ? api.updateAppKind(selectedAppId, kind.id, draftName.trim())
                    : api.updateGlobalKind(kind.id, draftName.trim()),
                "Kind updated.",
              )
            }
          >
            Save
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Delete kind ${kind.name}`}
            className="gap-1.5 text-alert-400 hover:bg-alert-500/10 hover:text-alert-400"
            onClick={() =>
              run(
                () =>
                  selectedAppId !== null
                    ? api.deleteAppKind(selectedAppId, kind.id)
                    : api.deleteGlobalKind(kind.id),
                "Kind deleted.",
              )
            }
          >
            <Trash2Icon className="size-3.5" aria-hidden />
            Delete
          </Button>
        </>
      )}
    </li>
  );
}

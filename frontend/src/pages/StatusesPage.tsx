import { useState } from "react";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useSearchParams } from "react-router-dom";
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
import {
  slugifyKey,
  type ProjectRecord,
  type ProjectStatus,
  type StatusRecord,
} from "@/types";

export function StatusesPage({
  projects,
  statuses,
  onChanged,
}: {
  projects: ProjectRecord[];
  statuses: StatusRecord[];
  onChanged: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const scope = params.get("project_id") ?? "global";
  const selectedProject =
    scope === "global"
      ? null
      : (projects.find((p) => String(p.id) === scope) ?? null);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<{
    id: number;
    project_id: number | null;
    name: string;
    key: string;
    weight: number;
    scope: "global" | "project";
  } | null>(null);

  const rows = selectedProject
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
      }));

  const setScope = (next: string) => {
    if (next === "global") setParams({});
    else setParams({ project_id: next });
  };

  const openCreate = () => {
    setEditing(null);
    setSheetOpen(true);
  };

  const handleDelete = async (row: (typeof rows)[number]) => {
    try {
      if (selectedProject && row.scope === "project") {
        await api.deleteProjectStatus(selectedProject.id, row.id);
      } else {
        await api.deleteGlobalStatus(row.id);
      }
      toast.success("Status deleted.");
      onChanged();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Delete failed.");
    }
  };

  const nextWeight =
    rows.length > 0 ? Math.max(...rows.map((r) => r.weight)) + 1 : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-ink-50">
            Statuses
          </h2>
          <p className="mt-1 text-sm text-ink-400">
            Create global statuses reusable across projects, or local statuses scoped
            to one project. Enabled statuses ordered by weight form the swimlanes.
          </p>
        </div>
        <Button onClick={openCreate} className="gap-1.5">
          <PlusIcon className="size-4" aria-hidden />
          New status
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="w-60 space-y-1.5">
          <Label>Scope</Label>
          <Select
            value={selectedProject ? String(selectedProject.id) : "global"}
            onValueChange={setScope}
          >
            <SelectTrigger aria-label="Status scope">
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
        </div>

        {selectedProject && (
          <p className="pb-2 text-xs text-ink-400">
            Swimlanes:{" "}
            {selectedProject.statuses.map((s) => s.name).join(" → ") || "none"}
          </p>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-ink-800 bg-ink-900">
        <table className="w-full min-w-[600px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-ink-800 bg-ink-850/70 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
              <th className="w-20 px-4 py-2.5">ID</th>
              <th className="px-4 py-2.5">Name</th>
              <th className="px-4 py-2.5">Key</th>
              <th className="w-28 px-4 py-2.5">
                {selectedProject ? "Weight" : "Default wt"}
              </th>
              <th className="w-24 px-4 py-2.5">Scope</th>
              <th className="w-32 px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-800">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-xs text-ink-400">
                  No statuses in this scope yet.
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const inherited = selectedProject !== null && row.scope === "global";
                return (
                  <tr
                    key={`${row.scope}-${row.id}`}
                    className="transition-colors hover:bg-ink-850/40"
                  >
                    <td className="px-4 py-3">
                      <Badge variant="outline" className="font-mono text-[11px]">
                        #{row.id}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 font-medium text-ink-100">
                      {row.name}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-ink-300">
                      {row.key}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-ink-300">
                      {row.weight}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={row.scope === "project" ? "default" : "outline"}>
                        {row.scope}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {inherited ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setScope("global")}
                          className="h-7 text-xs"
                        >
                          Edit in Global
                        </Button>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Edit status ${row.name}`}
                            onClick={() => {
                              setEditing(row);
                              setSheetOpen(true);
                            }}
                            className="flex size-7 items-center justify-center rounded text-ink-400 hover:bg-ink-850 hover:text-ink-100"
                          >
                            <PencilIcon className="size-3.5" aria-hidden />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete status ${row.name}`}
                            onClick={() => handleDelete(row)}
                            className="flex size-7 items-center justify-center rounded text-ink-400 hover:bg-alert-soft hover:text-alert-400"
                          >
                            <Trash2Icon className="size-3.5" aria-hidden />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent>
          <StatusSheetForm
            key={editing ? `edit-${editing.id}` : `create-${scope}`}
            editing={editing}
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

function StatusSheetForm({
  editing,
  projects,
  initialProjectId,
  nextWeight,
  onSaved,
}: {
  editing: {
    id: number;
    project_id: number | null;
    name: string;
    key: string;
    weight: number;
    scope: "global" | "project";
  } | null;
  projects: ProjectRecord[];
  initialProjectId: number | null;
  nextWeight: number;
  onSaved: () => void;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [key, setKey] = useState(editing?.key ?? "");
  const [keyTouched, setKeyTouched] = useState(Boolean(editing));
  const [weight, setWeight] = useState(String(editing?.weight ?? nextWeight));
  const [targetScope, setTargetScope] = useState<string>(
    editing
      ? editing.project_id != null
        ? String(editing.project_id)
        : "global"
      : initialProjectId != null
        ? String(initialProjectId)
        : "global",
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
      if (editing) {
        if (editing.project_id != null) {
          await api.updateProjectStatus(editing.project_id, editing.id, {
            name: name.trim(),
            key: key.trim(),
            weight: parsedWeight,
          });
        } else {
          await api.updateGlobalStatus(editing.id, {
            name: name.trim(),
            key: key.trim(),
            default_weight: parsedWeight,
          });
        }
        toast.success("Status updated.");
      } else if (projectId != null) {
        await api.createProjectStatus(projectId, {
          name: name.trim(),
          key: key.trim(),
          weight: parsedWeight,
        });
        toast.success("Status created.");
      } else {
        await api.createGlobalStatus({
          name: name.trim(),
          key: key.trim(),
          default_weight: parsedWeight,
        });
        toast.success("Status created.");
      }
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
        <SheetTitle>{editing ? `Edit ${editing.name}` : "New status"}</SheetTitle>
        <SheetDescription>
          {editing
            ? "Name and key must be unique within this scope."
            : "Create a global default status or scope it strictly to one project."}
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-4">
        {!editing && (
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
        )}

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
          <p className="text-xs text-ink-400">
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
          {submitting ? "Saving…" : editing ? "Save changes" : "Create status"}
        </Button>
      </SheetFooter>
    </form>
  );
}

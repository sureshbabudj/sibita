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
import { slugifyKey, type KindRecord, type ProjectRecord } from "@/types";

export function KindsPage({
  projects,
  globalKinds,
  onChanged,
}: {
  projects: ProjectRecord[];
  globalKinds: KindRecord[];
  onChanged: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const scope = params.get("project_id") ?? "global";
  const selectedProject =
    scope === "global"
      ? null
      : (projects.find((p) => String(p.id) === scope) ?? null);
  const kinds = selectedProject ? selectedProject.kinds : globalKinds;

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<KindRecord | null>(null);

  const setScope = (next: string) => {
    if (next === "global") setParams({});
    else setParams({ project_id: next });
  };

  const openCreate = () => {
    setEditing(null);
    setSheetOpen(true);
  };

  const openEdit = (kind: KindRecord) => {
    setEditing(kind);
    setSheetOpen(true);
  };

  const handleDelete = async (kind: KindRecord) => {
    try {
      if (selectedProject && kind.scope === "project") {
        await api.deleteProjectKind(selectedProject.id, kind.id);
      } else {
        await api.deleteGlobalKind(kind.id);
      }
      toast.success("Kind deleted.");
      onChanged();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Delete failed.");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-ink-50">Kinds</h2>
          <p className="mt-1 text-sm text-ink-400">
            Create global kinds reusable across projects, or local kinds scoped to one
            project.
          </p>
        </div>
        <Button onClick={openCreate} className="gap-1.5">
          <PlusIcon className="size-4" aria-hidden />
          New kind
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="w-60 space-y-1.5">
          <Label>Scope</Label>
          <Select
            value={selectedProject ? String(selectedProject.id) : "global"}
            onValueChange={setScope}
          >
            <SelectTrigger aria-label="Kind scope">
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
            Showing {selectedProject.global_kind_ids.length} selected global kind(s)
            plus kinds scoped to {selectedProject.name}.
          </p>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-ink-800 bg-ink-900">
        <table className="w-full min-w-[560px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-ink-800 bg-ink-850/70 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
              <th className="w-20 px-4 py-2.5">ID</th>
              <th className="px-4 py-2.5">Name</th>
              <th className="px-4 py-2.5">Key</th>
              <th className="w-24 px-4 py-2.5">Scope</th>
              <th className="w-32 px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-800">
            {kinds.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-xs text-ink-400">
                  No kinds in this scope yet.
                </td>
              </tr>
            ) : (
              kinds.map((kind) => {
                const inherited = selectedProject !== null && kind.scope === "global";
                return (
                  <tr
                    key={`${kind.scope}-${kind.id}`}
                    className="transition-colors hover:bg-ink-850/40"
                  >
                    <td className="px-4 py-3">
                      <Badge variant="outline" className="font-mono text-[11px]">
                        #{kind.id}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 font-medium text-ink-100">
                      {kind.name}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-ink-300">
                      {kind.key}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={kind.scope === "project" ? "default" : "outline"}>
                        {kind.scope}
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
                            aria-label={`Edit kind ${kind.name}`}
                            onClick={() => openEdit(kind)}
                            className="flex size-7 items-center justify-center rounded text-ink-400 hover:bg-ink-850 hover:text-ink-100"
                          >
                            <PencilIcon className="size-3.5" aria-hidden />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete kind ${kind.name}`}
                            onClick={() => handleDelete(kind)}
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
          <KindSheetForm
            key={editing ? `edit-${editing.id}` : `create-${scope}`}
            editing={editing}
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

function KindSheetForm({
  editing,
  projects,
  initialProjectId,
  onSaved,
}: {
  editing: KindRecord | null;
  projects: ProjectRecord[];
  initialProjectId: number | null;
  onSaved: () => void;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [key, setKey] = useState(editing?.key ?? "");
  const [keyTouched, setKeyTouched] = useState(Boolean(editing));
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

  const valid = name.trim().length > 0 && key.trim().length > 0;
  const projectId = targetScope === "global" ? null : Number(targetScope);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSubmitting(true);
    try {
      const payload = { name: name.trim(), key: key.trim() };
      if (editing) {
        if (editing.project_id != null) {
          await api.updateProjectKind(editing.project_id, editing.id, payload);
        } else {
          await api.updateGlobalKind(editing.id, payload);
        }
        toast.success("Kind updated.");
      } else if (projectId != null) {
        await api.createProjectKind(projectId, payload);
        toast.success("Kind created.");
      } else {
        await api.createGlobalKind(payload);
        toast.success("Kind created.");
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
        <SheetTitle>{editing ? `Edit ${editing.name}` : "New kind"}</SheetTitle>
        <SheetDescription>
          {editing
            ? "Name and key must be unique within this scope."
            : "Create a global default kind or scope it strictly to one project."}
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
          <p className="text-xs text-ink-400">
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
          {submitting ? "Saving…" : editing ? "Save changes" : "Create kind"}
        </Button>
      </SheetFooter>
    </form>
  );
}

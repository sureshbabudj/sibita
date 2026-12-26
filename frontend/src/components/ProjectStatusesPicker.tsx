import { AlertTriangleIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type {
  LocalStatusInput,
  ProjectStatus,
  ProjectStatusInput,
  StatusRecord,
} from "@/types";

export interface WeightValidation {
  conflictedIds: Set<number>;
  conflictedLocalKeys: Set<string>;
  messages: string[];
  hasErrors: boolean;
}

function formatNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Validates enabled global + local statuses: >=1 and unique weights. */
export function validateStatusWeights(
  selected: ProjectStatusInput[],
  availableStatuses: { id: number; name: string }[],
  localStatuses: LocalStatusInput[] = [],
): WeightValidation {
  const namesById = new Map(availableStatuses.map((s) => [s.id, s.name]));
  const byWeight = new Map<
    number,
    { label: string; id?: number; localKey?: string }[]
  >();

  for (const item of selected) {
    const bucket = byWeight.get(item.weight) ?? [];
    bucket.push({
      label: namesById.get(item.status_id) ?? `#${item.status_id}`,
      id: item.status_id,
    });
    byWeight.set(item.weight, bucket);
  }
  for (const local of localStatuses) {
    const bucket = byWeight.get(local.weight) ?? [];
    bucket.push({ label: local.name, localKey: local.key });
    byWeight.set(local.weight, bucket);
  }

  const conflictedIds = new Set<number>();
  const conflictedLocalKeys = new Set<string>();
  const messages: string[] = [];

  for (const [weight, items] of byWeight) {
    if (items.length > 1) {
      for (const item of items) {
        if (item.id != null) conflictedIds.add(item.id);
        if (item.localKey != null) conflictedLocalKeys.add(item.localKey);
      }
      messages.push(
        `${formatNames(items.map((i) => i.label))} have the same weight (${weight}). Assign different weights to control their order.`,
      );
    }
  }

  return {
    conflictedIds,
    conflictedLocalKeys,
    messages,
    hasErrors: selected.length + localStatuses.length === 0 || messages.length > 0,
  };
}

export function ProjectStatusesPicker({
  globalStatuses,
  existingLocalStatuses = [],
  draftLocalStatuses = [],
  selected,
  onChange,
}: {
  globalStatuses: StatusRecord[];
  existingLocalStatuses?: ProjectStatus[];
  draftLocalStatuses?: LocalStatusInput[];
  selected: ProjectStatusInput[];
  onChange: (next: ProjectStatusInput[]) => void;
}) {
  const selectedMap = new Map(selected.map((s) => [s.status_id, s.weight]));
  const allRows = [
    ...globalStatuses.map((s) => ({
      id: s.id,
      name: s.name,
      key: s.key,
      defaultWeight: s.default_weight,
      scope: "global" as const,
    })),
    ...existingLocalStatuses.map((s) => ({
      id: s.id,
      name: s.name,
      key: s.key,
      defaultWeight: s.weight,
      scope: "project" as const,
    })),
  ];

  const validation = validateStatusWeights(selected, allRows, draftLocalStatuses);

  const toggle = (statusId: number, defaultWeight: number) => {
    if (selectedMap.has(statusId)) {
      onChange(selected.filter((s) => s.status_id !== statusId));
    } else {
      // Keep the default weight as-is so conflicts highlight immediately.
      onChange([...selected, { status_id: statusId, weight: defaultWeight }]);
    }
  };

  const setWeight = (statusId: number, raw: string) => {
    const parsed = raw === "" ? 0 : Number.parseInt(raw, 10);
    if (Number.isNaN(parsed)) return;
    onChange(
      selected.map((s) =>
        s.status_id === statusId ? { ...s, weight: parsed } : s,
      ),
    );
  };

  const orderedPreview = [
    ...selected.map((item) => ({
      name: allRows.find((s) => s.id === item.status_id)?.name ?? `#${item.status_id}`,
      weight: item.weight,
      id: item.status_id,
    })),
    ...draftLocalStatuses.map((l, idx) => ({
      name: l.name,
      weight: l.weight,
      id: 1_000_000 + idx,
    })),
  ]
    .sort((a, b) => a.weight - b.weight || a.id - b.id)
    .map((s) => s.name);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-200">
          Statuses &amp; swimlane order{" "}
          <span className="font-mono text-ink-400">
            ({selected.length + draftLocalStatuses.length} enabled)
          </span>
        </span>
      </div>

      <div className="overflow-hidden rounded-lg border border-ink-800">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-ink-800 bg-ink-850/70 text-[10px] font-semibold uppercase tracking-wide text-ink-400">
              <th className="w-16 px-3 py-2">Enabled</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Scope</th>
              <th className="w-28 px-3 py-2">Weight</th>
              <th className="w-28 px-3 py-2">Validation</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-800 bg-ink-900">
            {allRows.map((status) => {
              const enabled = selectedMap.has(status.id);
              const weight = selectedMap.get(status.id) ?? status.defaultWeight;
              const duplicate = enabled && validation.conflictedIds.has(status.id);

              return (
                <tr key={status.id} className={cn(!enabled && "opacity-65")}>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={`Enable ${status.name}`}
                      checked={enabled}
                      disabled={status.scope === "project"}
                      onChange={() => toggle(status.id, status.defaultWeight)}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <span className="font-medium text-ink-100">{status.name}</span>{" "}
                    <span className="font-mono text-[10px] text-ink-400">
                      {status.key}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <Badge
                      variant={status.scope === "project" ? "default" : "outline"}
                      className="text-[10px]"
                    >
                      {status.scope}
                    </Badge>
                  </td>
                  <td className="px-3 py-2">
                    <Input
                      type="number"
                      aria-label={`Weight for ${status.name}`}
                      disabled={!enabled}
                      value={enabled ? String(weight) : ""}
                      placeholder={String(status.defaultWeight)}
                      onChange={(e) => setWeight(status.id, e.target.value)}
                      className={cn(
                        "h-7 w-20 font-mono text-xs",
                        duplicate &&
                          "border-alert-500 bg-alert-soft text-alert-400 focus-visible:border-alert-500",
                      )}
                    />
                  </td>
                  <td className="px-3 py-2">
                    {!enabled ? (
                      <span className="text-ink-400">—</span>
                    ) : duplicate ? (
                      <span className="inline-flex items-center gap-1 font-medium text-alert-400">
                        <AlertTriangleIcon className="size-3.5" aria-hidden />
                        Duplicate
                      </span>
                    ) : (
                      <span className="text-done-400">OK</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {selected.length + draftLocalStatuses.length === 0 && (
        <p role="alert" className="text-xs text-alert-400">
          Select at least 1 status for this project.
        </p>
      )}

      {validation.messages.map((msg) => (
        <p
          key={msg}
          role="alert"
          className="flex items-start gap-1.5 rounded-md border border-alert-500/30 bg-alert-soft px-3 py-2 text-xs text-alert-400"
        >
          <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{msg}</span>
        </p>
      ))}

      {orderedPreview.length > 0 && validation.messages.length === 0 && (
        <p className="text-xs text-ink-400">
          Swimlanes:{" "}
          <span className="font-medium text-ink-100">
            {orderedPreview.join(" → ")}
          </span>
        </p>
      )}
    </div>
  );
}

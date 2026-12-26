import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { KindRecord } from "@/types";

export function GlobalKindsPicker({
  globalKinds,
  selectedIds,
  onChange,
}: {
  globalKinds: KindRecord[];
  selectedIds: number[];
  onChange: (nextIds: number[]) => void;
}) {
  const allIds = globalKinds.map((k) => k.id);
  const allSelected = allIds.length > 0 && selectedIds.length === allIds.length;

  const toggle = (id: number) => {
    onChange(
      selectedIds.includes(id)
        ? selectedIds.filter((item) => item !== id)
        : [...selectedIds, id],
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-200">
          Global kinds{" "}
          <span className="font-mono text-ink-400">
            ({selectedIds.length}/{globalKinds.length} selected)
          </span>
        </span>
        <div className="flex gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-[11px]"
            disabled={allSelected || globalKinds.length === 0}
            onClick={() => onChange(allIds)}
          >
            Select all
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-[11px]"
            disabled={selectedIds.length === 0}
            onClick={() => onChange([])}
          >
            Deselect all
          </Button>
        </div>
      </div>

      {globalKinds.length === 0 ? (
        <p className="text-xs text-ink-400">No global kinds configured.</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {globalKinds.map((kind) => {
            const checked = selectedIds.includes(kind.id);
            return (
              <label
                key={kind.id}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm transition-colors",
                  checked
                    ? "border-signal-500/70 bg-signal-500/10 text-ink-100"
                    : "border-ink-700 bg-ink-950/60 text-ink-300 hover:border-ink-600",
                )}
              >
                <span className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(kind.id)}
                  />
                  <span>{kind.name}</span>
                </span>
                <span className="font-mono text-[10px] text-ink-400">{kind.key}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

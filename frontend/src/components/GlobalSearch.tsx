import { useEffect, useMemo, useState } from "react";
import {
  FolderIcon,
  LayersIcon,
  MoonIcon,
  PlusIcon,
  SearchIcon,
  SunIcon,
  TagIcon,
  TicketIcon,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Theme } from "@/hooks/useTheme";
import type { AppRecord, KindRecord, Ticket } from "@/types";

export function GlobalSearch({
  open,
  onOpenChange,
  apps,
  globalKinds,
  tickets,
  theme,
  onToggleTheme,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apps: AppRecord[];
  globalKinds: KindRecord[];
  tickets: Ticket[];
  theme: Theme;
  onToggleTheme: () => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const handleOpenChange = (next: boolean) => {
    if (!next) setQuery("");
    onOpenChange(next);
  };

  const q = query.trim().toLowerCase();

  const matchedTickets = useMemo(() => {
    const list = !q
      ? tickets.slice(0, 5)
      : tickets.filter((t) =>
          [
            String(t.id),
            t.app_name,
            t.kind_name,
            t.kind_key,
            t.status_name,
            t.status_key,
            t.name,
            t.email,
            t.message,
            t.priority,
          ].some((v) => v.toLowerCase().includes(q)),
        );
    return list.slice(0, 6);
  }, [tickets, q]);

  const matchedApps = useMemo(
    () =>
      !q
        ? apps.slice(0, 4)
        : apps.filter((a) => a.name.toLowerCase().includes(q)).slice(0, 5),
    [apps, q],
  );

  const matchedKinds = useMemo(() => {
    const all: { id: number; name: string; key: string; scopeLabel: string; appId: number | null }[] =
      globalKinds.map((k) => ({
        id: k.id,
        name: k.name,
        key: k.key,
        scopeLabel: "global",
        appId: null,
      }));
    for (const app of apps) {
      for (const k of app.kinds) {
        if (k.scope === "app") {
          all.push({ id: k.id, name: k.name, key: k.key, scopeLabel: app.name, appId: app.id });
        }
      }
    }
    return !q
      ? all.slice(0, 4)
      : all
          .filter(
            (k) =>
              k.name.toLowerCase().includes(q) ||
              k.key.toLowerCase().includes(q) ||
              k.scopeLabel.toLowerCase().includes(q),
          )
          .slice(0, 5);
  }, [apps, globalKinds, q]);

  const go = (to: string) => {
    handleOpenChange(false);
    navigate(to);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Global search</DialogTitle>
        <div className="flex items-center gap-2.5 border-b border-ink-800 px-4 py-3">
          <SearchIcon className="size-4 shrink-0 text-ink-400" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tickets, apps, kinds…"
            aria-label="Global search"
            autoFocus
            className="w-full bg-transparent text-sm text-ink-50 placeholder:text-ink-400 focus:outline-none"
          />
          <kbd className="hidden rounded border border-ink-800 bg-ink-850 px-1.5 py-0.5 font-mono text-[10px] text-ink-400 sm:inline">
            ESC
          </kbd>
        </div>

        <div className="max-h-[26rem] space-y-4 overflow-y-auto p-3">
          <Section title="Issues">
            {matchedTickets.length === 0 ? (
              <p className="px-2 py-2 text-xs text-ink-400">No matches</p>
            ) : (
              matchedTickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() =>
                    go(`/issues?q=${encodeURIComponent(t.message || t.name || String(t.id))}`)
                  }
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-ink-850"
                >
                  <TicketIcon className="size-4 shrink-0 text-ink-400" aria-hidden />
                  <span className="font-mono text-xs text-ink-400">
                    #{String(t.id).padStart(4, "0")}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-ink-100">
                    {t.message || t.name || "Untitled issue"}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {t.app_name}
                  </Badge>
                </button>
              ))
            )}
          </Section>

          <Section title="Apps">
            {matchedApps.length === 0 ? (
              <p className="px-2 py-2 text-xs text-ink-400">No matches</p>
            ) : (
              matchedApps.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => go(`/tickets?app_id=${app.id}`)}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-ink-850"
                >
                  <FolderIcon className="size-4 shrink-0 text-ink-400" aria-hidden />
                  <span className="flex-1 text-ink-100">{app.name}</span>
                  <span className="font-mono text-[11px] text-ink-400">
                    {app.kinds.length} kinds
                  </span>
                </button>
              ))
            )}
          </Section>

          <Section title="Kinds">
            {matchedKinds.length === 0 ? (
              <p className="px-2 py-2 text-xs text-ink-400">No matches</p>
            ) : (
              matchedKinds.map((k) => (
                <button
                  key={`${k.appId ?? "g"}-${k.id}`}
                  type="button"
                  onClick={() =>
                    go(k.appId ? `/kinds?app_id=${k.appId}` : "/kinds")
                  }
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-ink-850"
                >
                  <TagIcon className="size-4 shrink-0 text-ink-400" aria-hidden />
                  <span className="flex-1 text-ink-100">{k.name}</span>
                  <Badge variant={k.appId ? "default" : "outline"} className="text-[10px]">
                    {k.scopeLabel}
                  </Badge>
                </button>
              ))
            )}
          </Section>

          <Section title="Quick actions">
            <button
              type="button"
              onClick={() => go("/tickets/new")}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-ink-100 transition-colors hover:bg-ink-850"
            >
              <PlusIcon className="size-4 text-signal-500" aria-hidden />
              New ticket
            </button>
            <button
              type="button"
              onClick={() => go("/apps/new")}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-ink-100 transition-colors hover:bg-ink-850"
            >
              <LayersIcon className="size-4 text-signal-500" aria-hidden />
              New app
            </button>
            <button
              type="button"
              onClick={() => go("/kinds/new")}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-ink-100 transition-colors hover:bg-ink-850"
            >
              <TagIcon className="size-4 text-signal-500" aria-hidden />
              New kind
            </button>
            <button
              type="button"
              onClick={() => {
                onToggleTheme();
                handleOpenChange(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-ink-100 transition-colors hover:bg-ink-850"
            >
              {theme === "dark" ? (
                <SunIcon className="size-4 text-ink-400" aria-hidden />
              ) : (
                <MoonIcon className="size-4 text-ink-400" aria-hidden />
              )}
              Switch to {theme === "dark" ? "light" : "dark"} theme
            </button>
          </Section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-400">
        {title}
      </p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

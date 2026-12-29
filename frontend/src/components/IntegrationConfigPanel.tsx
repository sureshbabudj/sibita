import { useState } from "react";
import {
  CableIcon,
  CheckIcon,
  MailIcon,
  MessageSquareTextIcon,
  PlusIcon,
  SaveIcon,
  SearchIcon,
  SendIcon,
  Trash2Icon,
  WebhookIcon,
  XIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type {
  IntegrationMode,
  IntegrationProvider,
  IntegrationRecord,
  ProjectMember,
  ProjectRecord,
} from "@/types";

export const INTEGRATION_PROVIDERS: {
  provider: IntegrationProvider;
  label: string;
  description: string;
  icon: typeof CableIcon;
}[] = [
  {
    provider: "discord",
    label: "Discord",
    description: "Send ticket notifications to a Discord channel.",
    icon: MessageSquareTextIcon,
  },
  {
    provider: "slack",
    label: "Slack",
    description: "Send ticket notifications to a Slack webhook.",
    icon: MessageSquareTextIcon,
  },
  {
    provider: "webhook",
    label: "Generic webhook",
    description: "Post a JSON ticket payload to an external endpoint.",
    icon: WebhookIcon,
  },
  {
    provider: "email",
    label: "Email",
    description: "Send ticket notifications through SMTP.",
    icon: MailIcon,
  },
];

export interface IntegrationSavePatch {
  enabled: boolean;
  mode: "global" | IntegrationMode;
  config: Record<string, unknown>;
}

export function IntegrationProviderList({
  records,
  selectedProvider,
  projectMode,
  onSelect,
}: {
  records: IntegrationRecord[];
  selectedProvider: IntegrationProvider;
  projectMode: boolean;
  onSelect: (provider: IntegrationProvider) => void;
}) {
  return (
    <aside className="border-b border-border lg:border-b-0 lg:border-r">
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5 text-[11px]">
        <span className="font-mono font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          {INTEGRATION_PROVIDERS.length} providers
        </span>
        <span className="text-muted-foreground">Click to configure</span>
      </div>
      <div className="divide-y divide-border">
        {INTEGRATION_PROVIDERS.map((provider) => {
          const record = records.find((item) => item.provider === provider.provider);
          const Icon = provider.icon;
          const active = selectedProvider === provider.provider;
          return (
            <button
              key={provider.provider}
              type="button"
              onClick={() => onSelect(provider.provider)}
              className={cn(
                "block w-full border-l-2 px-4 py-3.5 text-left transition-colors",
                active
                  ? "border-l-primary bg-primary-soft/65"
                  : "border-l-transparent hover:bg-secondary/40",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Icon className="size-4 shrink-0 text-primary" aria-hidden />
                  <span className="truncate text-sm font-medium text-foreground">
                    {provider.label}
                  </span>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium",
                    record?.enabled
                      ? "bg-done-soft text-done-400"
                      : "bg-secondary text-muted-foreground",
                  )}
                >
                  {projectMode
                    ? record?.enabled
                      ? "on"
                      : "off"
                    : record?.enabled
                      ? "configured"
                      : "not set"}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 pl-6">
                <span className="truncate font-mono text-[11px] text-muted-foreground">
                  {provider.provider}
                </span>
                {projectMode && record && (
                  <span className="shrink-0 rounded-sm border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] capitalize text-muted-foreground">
                    {record.mode === "override" ? "override" : "inherit"}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}

export function IntegrationDetailPanel({
  provider,
  record,
  projectMode,
  project,
  projectMembers = [],
  onSave,
  onTest,
  saving,
  testing = false,
}: {
  provider: (typeof INTEGRATION_PROVIDERS)[number];
  record: IntegrationRecord;
  projectMode: boolean;
  project?: ProjectRecord;
  projectMembers?: ProjectMember[];
  onSave: (patch: IntegrationSavePatch) => void;
  onTest?: (patch: IntegrationSavePatch) => void;
  saving: boolean;
  testing?: boolean;
}) {
  const [enabled, setEnabled] = useState(
    record.mode === "disabled" ? false : record.enabled,
  );
  const [mode, setMode] = useState<IntegrationMode>(
    record.mode === "override" ? "override" : "inherit",
  );
  const [config, setConfig] = useState<Record<string, unknown>>(record.config ?? {});

  const setConfigValue = (key: string, value: unknown) =>
    setConfig((current) => ({ ...current, [key]: value }));

  const globalConfigured =
    provider.provider === "email"
      ? Boolean(String(config.smtp_host ?? "").trim())
      : Boolean(String(config.webhook_url ?? "").trim());

  const patch: IntegrationSavePatch = {
    enabled: projectMode ? enabled : globalConfigured,
    mode: projectMode ? mode : "global",
    config,
  };

  const inherited = projectMode && mode === "inherit";
  const Icon = provider.icon;

  return (
    <div className="flex min-w-0 flex-col bg-background/40">
      {/* Right header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary">
            <Icon className="size-3.5" aria-hidden />
            {provider.label}
          </span>
          <span className="font-mono text-xs text-muted-foreground">
            provider: {provider.provider}
          </span>
          <Badge
            variant={
              (projectMode ? enabled : globalConfigured) ? "default" : "outline"
            }
          >
            {projectMode
              ? enabled
                ? "on"
                : "off"
              : globalConfigured
                ? "configured"
                : "not set"}
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          {projectMode && onTest && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={testing}
              onClick={() => onTest(patch)}
            >
              <SendIcon className="size-3.5" aria-hidden />
              {testing ? "Sending…" : "Send test"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            disabled={saving}
            onClick={() => onSave(patch)}
          >
            <SaveIcon className="size-3.5" aria-hidden />
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>

      {/* Cards */}
      <div className="space-y-4 p-6">
        <section className="rounded-lg border border-border bg-card p-5 shadow-2xs">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-foreground">
              {provider.label} Configuration
            </h3>
            <p className="text-xs text-muted-foreground">{provider.description}</p>
          </div>

          <div className="space-y-4">
            {projectMode && (
              <>
                <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-background/60 px-3.5 py-2.5">
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      Notifications enabled
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Turn {provider.label} notifications on or off for this
                      project (applies in both Inherit and Override).
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant={enabled ? "default" : "outline"}
                    size="sm"
                    onClick={() => setEnabled((current) => !current)}
                  >
                    {enabled ? "On" : "Off"}
                  </Button>
                </div>

                <div className="space-y-1.5">
                  <Label>Connection source</Label>
                  <Select
                    value={mode}
                    onValueChange={(value) => setMode(value as IntegrationMode)}
                  >
                    <SelectTrigger
                      aria-label={`${provider.label} behavior`}
                      className="max-w-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="inherit">
                        Inherit from global
                      </SelectItem>
                      <SelectItem value="override">
                        Use project override
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}

            {!projectMode && (
              <p className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
                Leaving {provider.provider === "email" ? "SMTP host" : "webhook URL"}{" "}
                empty disables global inheritance. Projects using their own
                override keep working.
              </p>
            )}

            {inherited && (
              <p className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
                {provider.provider === "email" ? (
                  <>
                    SMTP settings are inherited from global defaults. Configure
                    this project&apos;s notification rules and branding below,
                    or switch to <strong>Use project override</strong> for
                    custom SMTP credentials.
                  </>
                ) : (
                  <>
                    The {provider.label} webhook URL is inherited from global
                    defaults. Configure which statuses trigger posts below, or
                    switch to <strong>Use project override</strong> for a custom
                    endpoint.
                  </>
                )}
              </p>
            )}

            {!inherited && (
              <>
                {(provider.provider === "discord" ||
                  provider.provider === "slack" ||
                  provider.provider === "webhook") && (
                  <div className="space-y-1.5">
                    <Label htmlFor={`${provider.provider}-url`}>
                      {provider.provider === "discord"
                        ? "Discord webhook URL"
                        : provider.provider === "slack"
                          ? "Slack webhook URL"
                          : "Endpoint URL"}
                    </Label>
                    <Input
                      id={`${provider.provider}-url`}
                      type="url"
                      value={String(config.webhook_url ?? "")}
                      onChange={(event) =>
                        setConfigValue("webhook_url", event.target.value)
                      }
                      placeholder="https://..."
                    />
                  </div>
                )}

                {provider.provider === "email" && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="smtp-host">SMTP host</Label>
                      <Input
                        id="smtp-host"
                        value={String(config.smtp_host ?? "")}
                        onChange={(event) =>
                          setConfigValue("smtp_host", event.target.value)
                        }
                        placeholder="smtp.example.com"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="smtp-port">SMTP port</Label>
                      <Input
                        id="smtp-port"
                        type="number"
                        value={String(config.smtp_port ?? 465)}
                        onChange={(event) =>
                          setConfigValue(
                            "smtp_port",
                            Number.parseInt(event.target.value, 10) || 465,
                          )
                        }
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="smtp-tls-mode">Security</Label>
                      <Select
                        value={String(config.tls_mode ?? "tls")}
                        onValueChange={(value) => {
                          const currentPort = Number(config.smtp_port);
                          const isDefaultPort =
                            !currentPort ||
                            currentPort === 465 ||
                            currentPort === 587 ||
                            currentPort === 1025;
                          const nextPort =
                            value === "starttls" ? 587 : value === "none" ? 1025 : 465;
                          setConfig((prev) => ({
                            ...prev,
                            tls_mode: value,
                            ...(isDefaultPort ? { smtp_port: nextPort } : {}),
                          }));
                        }}
                      >
                        <SelectTrigger id="smtp-tls-mode">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="tls">TLS (implicit, port 465)</SelectItem>
                          <SelectItem value="starttls">STARTTLS (port 587)</SelectItem>
                          <SelectItem value="none">
                            None — local only (port 1025)
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      {String(config.tls_mode ?? "tls") === "none" && (
                        <p className="text-xs text-muted-foreground">
                          Plaintext SMTP is restricted to local hosts (localhost,
                          127.0.0.1, ::1, host.docker.internal).
                        </p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="smtp-username">Username</Label>
                      <Input
                        id="smtp-username"
                        value={String(config.smtp_username ?? "")}
                        onChange={(event) =>
                          setConfigValue("smtp_username", event.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="smtp-password">Password</Label>
                      <Input
                        id="smtp-password"
                        type="password"
                        value={String(config.smtp_password ?? "")}
                        onChange={(event) =>
                          setConfigValue("smtp_password", event.target.value)
                        }
                        placeholder="Leave blank to keep existing"
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="smtp-from">From email</Label>
                      <Input
                        id="smtp-from"
                        value={String(config.from_email ?? "")}
                        onChange={(event) =>
                          setConfigValue("from_email", event.target.value)
                        }
                        placeholder="Sibita <notifications@example.com>"
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {provider.provider !== "email" && projectMode && (
          <WebhookEventRulesSection
            config={config}
            project={project}
            setConfigValue={setConfigValue}
          />
        )}

        {provider.provider === "email" && projectMode && (
          <>
            <EmailRulesSection
              config={config}
              project={project}
              projectMembers={projectMembers}
              setConfigValue={setConfigValue}
            />

            <section className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-2xs">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Email Template &amp; Branding
                </h3>
                <p className="text-xs text-muted-foreground">
                  Customize the HTML and plain-text email layout. All dynamic values are
                  escaped safely.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="email-brand-name">Brand name</Label>
                  <Input
                    id="email-brand-name"
                    value={String(config.brand_name ?? "")}
                    onChange={(event) => setConfigValue("brand_name", event.target.value)}
                    placeholder={project?.name ?? "Sibita"}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="email-brand-color">Accent color</Label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="Pick accent color"
                      value={
                        /^#[0-9a-fA-F]{6}$/.test(String(config.brand_color ?? ""))
                          ? String(config.brand_color)
                          : "#3525CD"
                      }
                      onChange={(event) =>
                        setConfigValue("brand_color", event.target.value)
                      }
                      className="h-9 w-12 cursor-pointer rounded border border-border bg-background p-0.5"
                    />
                    <Input
                      id="email-brand-color"
                      value={String(config.brand_color ?? "")}
                      onChange={(event) =>
                        setConfigValue("brand_color", event.target.value)
                      }
                      placeholder="#3525CD"
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="email-logo-url">Logo URL (optional)</Label>
                  <Input
                    id="email-logo-url"
                    value={String(config.logo_url ?? "")}
                    onChange={(event) => setConfigValue("logo_url", event.target.value)}
                    placeholder="https://example.com/logo.png"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="email-intro-text">Intro text</Label>
                  <textarea
                    id="email-intro-text"
                    rows={2}
                    value={String(config.intro_text ?? "")}
                    onChange={(event) => setConfigValue("intro_text", event.target.value)}
                    placeholder="A new issue was logged for your team. Please review when you have a moment."
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-2xs outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="email-footer-text">Footer text</Label>
                  <Input
                    id="email-footer-text"
                    value={String(config.footer_text ?? "")}
                    onChange={(event) =>
                      setConfigValue("footer_text", event.target.value)
                    }
                    placeholder={`Sent by ${String(config.brand_name ?? "").trim() || project?.name || "Sibita"}`}
                  />
                </div>
              </div>

              {/* Safe JSX live preview */}
              <div className="overflow-hidden rounded-lg border border-border bg-secondary/40 p-4">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Email preview
                </p>
                <div className="mx-auto max-w-md overflow-hidden rounded-md border border-border bg-white text-zinc-900 shadow-2xs">
                  <div
                    className="h-1"
                    style={{
                      backgroundColor: /^#[0-9a-fA-F]{6}$/.test(
                        String(config.brand_color ?? ""),
                      )
                        ? String(config.brand_color)
                        : "#3525CD",
                    }}
                  />
                  <div className="space-y-2.5 p-4">
                    {/^https?:\/\//i.test(String(config.logo_url ?? "").trim()) && (
                      <img
                        src={String(config.logo_url).trim()}
                        alt=""
                        className="max-h-7 object-contain"
                      />
                    )}
                    <div>
                      <div className="text-sm font-bold">
                        {String(config.brand_name ?? "").trim() ||
                          project?.name ||
                          "Sibita"}
                      </div>
                      <div
                        className="text-[10px] font-semibold uppercase tracking-wide"
                        style={{
                          color: /^#[0-9a-fA-F]{6}$/.test(
                            String(config.brand_color ?? ""),
                          )
                            ? String(config.brand_color)
                            : "#3525CD",
                        }}
                      >
                        New issue created
                      </div>
                    </div>
                    {String(config.intro_text ?? "").trim() && (
                      <p className="whitespace-pre-line text-xs text-zinc-600">
                        {String(config.intro_text)}
                      </p>
                    )}
                    <div className="rounded border border-zinc-200 bg-zinc-50 p-3 text-xs">
                      <div className="font-semibold text-zinc-900">Crash on checkout</div>
                      <div className="mt-1 text-zinc-500">
                        Type: Bug · Status: New · Priority: normal
                      </div>
                    </div>
                  </div>
                  <div className="border-t border-zinc-200 bg-zinc-50 px-4 py-2 text-[11px] text-zinc-500">
                    {String(config.footer_text ?? "").trim() ||
                      `Sent by ${String(config.brand_name ?? "").trim() || project?.name || "Sibita"} via Sibita`}
                  </div>
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

type StatusEmailRule = {
  status_key: string;
  recipient_user_ids: number[];
};

function readNumberList(raw: unknown): number[] {
  return Array.isArray(raw)
    ? raw.map(Number).filter((id) => Number.isFinite(id) && id > 0)
    : [];
}

function readStatusRules(raw: unknown): StatusEmailRule[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === "object" && item !== null,
    )
    .map((item) => ({
      status_key: String(item.status_key ?? "").toLowerCase(),
      recipient_user_ids: readNumberList(item.recipient_user_ids),
    }));
}

function MemberMultiCombobox({
  members,
  selectedIds,
  onChange,
  placeholder = "Search members by name or email…",
}: {
  members: ProjectMember[];
  selectedIds: number[];
  onChange: (nextIds: number[]) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const activeMembers = members.filter((m) => m.is_active);
  const selectedMembers = activeMembers.filter((m) => selectedIds.includes(m.user_id));
  const q = query.trim().toLowerCase();
  const filtered = q
    ? activeMembers.filter(
        (m) => m.username.toLowerCase().includes(q) || m.email.toLowerCase().includes(q),
      )
    : activeMembers;

  const toggle = (userId: number) => {
    onChange(
      selectedIds.includes(userId)
        ? selectedIds.filter((id) => id !== userId)
        : [...selectedIds, userId],
    );
  };

  return (
    <div className="space-y-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1.5 text-left text-xs shadow-2xs transition-colors hover:border-ring/60"
          >
            {selectedMembers.length === 0 ? (
              <span className="text-muted-foreground">{placeholder}</span>
            ) : (
              selectedMembers.map((member) => (
                <span
                  key={member.user_id}
                  className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary"
                >
                  {member.username}
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={`Remove ${member.username}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggle(member.user_id);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        event.stopPropagation();
                        toggle(member.user_id);
                      }
                    }}
                    className="rounded-full p-0.5 hover:bg-primary/15"
                  >
                    <XIcon className="size-2.5" aria-hidden />
                  </span>
                </span>
              ))
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 p-2">
          <div className="relative mb-2">
            <SearchIcon
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name or email…"
              className="h-8 pl-8 text-xs"
              autoFocus
            />
          </div>
          <div className="max-h-56 overflow-y-auto">
            {filtered.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                No matching project members.
              </p>
            ) : (
              filtered.map((member) => {
                const checked = selectedIds.includes(member.user_id);
                return (
                  <button
                    key={member.user_id}
                    type="button"
                    onClick={() => toggle(member.user_id)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors hover:bg-secondary",
                      checked && "bg-primary-soft/50",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-4 shrink-0 items-center justify-center rounded border",
                        checked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input",
                      )}
                    >
                      {checked && <CheckIcon className="size-3" aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-foreground">
                        {member.username}{" "}
                        <span className="font-mono text-[10px] font-normal text-muted-foreground">
                          ({member.role})
                        </span>
                      </span>
                      <span className="block truncate font-mono text-[11px] text-muted-foreground">
                        {member.email}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

const FALLBACK_STATUS_SUGGESTIONS = [
  { key: "new", name: "New" },
  { key: "in_progress", name: "In Progress" },
  { key: "review", name: "Review" },
  { key: "done", name: "Done" },
  { key: "rejected", name: "Rejected" },
];

function StatusBadgeAutocomplete({
  statuses,
  selectedKeys,
  onChange,
}: {
  statuses: { key: string; name: string }[];
  selectedKeys: string[];
  onChange: (nextKeys: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const labelByKey = new Map<string, string>();
  for (const s of statuses) labelByKey.set(s.key.toLowerCase(), s.name);

  const addKey = (raw: string) => {
    const key = raw.trim().toLowerCase().replace(/\s+/g, "_");
    if (!key) return;
    if (!selectedKeys.includes(key)) {
      onChange([...selectedKeys, key]);
    }
    setQuery("");
  };

  const removeKey = (key: string) => {
    onChange(selectedKeys.filter((k) => k !== key));
  };

  const q = query.trim().toLowerCase();
  const suggestions = statuses.filter((s) => {
    const key = s.key.toLowerCase();
    if (selectedKeys.includes(key)) return false;
    if (!q) return true;
    return key.includes(q) || s.name.toLowerCase().includes(q);
  });

  return (
    <Popover open={open && suggestions.length > 0} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <div
          onClick={() => setOpen(true)}
          className="flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1.5 shadow-2xs focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/40"
        >
          {selectedKeys.map((key) => (
            <Badge
              key={key}
              variant="primary"
              className="gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
            >
              {labelByKey.get(key) ?? key}
              <button
                type="button"
                aria-label={`Remove status ${labelByKey.get(key) ?? key}`}
                onClick={(e) => {
                  e.stopPropagation();
                  removeKey(key);
                }}
                className="rounded-full p-0.5 hover:bg-primary/15"
              >
                <XIcon className="size-2.5" aria-hidden />
              </button>
            </Badge>
          ))}
          <input
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                if (suggestions.length > 0 && q) {
                  addKey(suggestions[0].key);
                } else if (q) {
                  addKey(q);
                }
              } else if (
                e.key === "Backspace" &&
                !query &&
                selectedKeys.length > 0
              ) {
                removeKey(selectedKeys[selectedKeys.length - 1]);
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
            placeholder={
              selectedKeys.length === 0
                ? "Type status name to add…"
                : "Add another…"
            }
            className="min-w-36 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
          />
        </div>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="max-h-56 w-[var(--radix-popover-trigger-width)] overflow-y-auto p-1"
      >
        <div role="listbox" aria-label="Status suggestions">
          {suggestions.map((s) => (
            <button
              key={s.key}
              type="button"
              role="option"
              aria-selected="false"
              onMouseDown={(e) => {
                e.preventDefault();
                addKey(s.key);
              }}
              className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-secondary"
            >
              <span className="font-medium">{s.name}</span>
              <span className="font-mono text-[11px] text-muted-foreground">
                {s.key}
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function WebhookEventRulesSection({
  config,
  project,
  setConfigValue,
}: {
  config: Record<string, unknown>;
  project?: ProjectRecord;
  setConfigValue: (key: string, value: unknown) => void;
}) {
  const selectedKeys = Array.isArray(config.notify_status_keys)
    ? config.notify_status_keys
        .map((k) => String(k).trim().toLowerCase())
        .filter(Boolean)
    : [];
  const baseStatuses =
    project && project.statuses.length > 0
      ? project.statuses.map((s) => ({ key: s.key, name: s.name }))
      : FALLBACK_STATUS_SUGGESTIONS;
  const hasDeleted = baseStatuses.some((s) => s.key.toLowerCase() === "deleted");
  const statuses = hasDeleted
    ? baseStatuses
    : [...baseStatuses, { key: "deleted", name: "Deleted (on delete)" }];

  return (
    <section className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-2xs">
      <div>
        <h3 className="text-sm font-semibold text-foreground">
          Statuses to notify
        </h3>
        <p className="text-xs text-muted-foreground">
          Applies when an issue is created in, moved to, or deleted with a
          matching status. Leave empty to turn off all channel posts.
        </p>
      </div>

      <StatusBadgeAutocomplete
        statuses={statuses}
        selectedKeys={selectedKeys}
        onChange={(keys) => setConfigValue("notify_status_keys", keys)}
      />
    </section>
  );
}

function EmailRulesSection({
  config,
  project,
  projectMembers,
  setConfigValue,
}: {
  config: Record<string, unknown>;
  project?: ProjectRecord;
  projectMembers: ProjectMember[];
  setConfigValue: (key: string, value: unknown) => void;
}) {
  const statusRules = readStatusRules(config.status_rules);
  const assignEnabled =
    typeof config.notify_on_assign === "boolean" ? config.notify_on_assign : true;
  const commentEnabled =
    typeof config.notify_on_comment === "boolean" ? config.notify_on_comment : true;
  const mentionEnabled =
    typeof config.notify_on_mention === "boolean" ? config.notify_on_mention : true;
  const statuses = project?.statuses ?? [];
  const hasDeletedStatus = statuses.some(
    (st) => st.key.toLowerCase() === "deleted",
  );
  const statusOptions = [
    ...statuses.map((st) => ({
      value: st.key.toLowerCase(),
      label: st.name,
    })),
    ...(hasDeletedStatus
      ? []
      : [{ value: "deleted", label: "Deleted (on delete)" }]),
  ];

  const updateRule = (index: number, patch: Partial<StatusEmailRule>) => {
    setConfigValue(
      "status_rules",
      statusRules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)),
    );
  };

  const addRule = () => {
    const used = new Set(statusRules.map((r) => r.status_key));
    const nextStatus =
      statusOptions.find((s) => !used.has(s.value)) ?? statusOptions[0];
    setConfigValue("status_rules", [
      ...statusRules,
      {
        status_key: nextStatus ? nextStatus.value : "deleted",
        recipient_user_ids: [],
      },
    ]);
  };

  const removeRule = (index: number) => {
    setConfigValue(
      "status_rules",
      statusRules.filter((_, i) => i !== index),
    );
  };

  return (
    <section className="space-y-5 rounded-lg border border-border bg-card p-5 shadow-2xs">
      <div>
        <h3 className="text-sm font-semibold text-foreground">
          Email Rules &amp; Recipients
        </h3>
        <p className="text-xs text-muted-foreground">
          Choose which project members receive each email. No email is sent unless
          recipients are selected.
        </p>
      </div>

      {/* Assigned & comment notifications */}
      <div className="space-y-2">
        <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border bg-background/50 px-3 py-2.5">
          <input
            type="checkbox"
            checked={assignEnabled}
            onChange={(event) => setConfigValue("notify_on_assign", event.target.checked)}
            className="mt-0.5 size-4 accent-primary"
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium text-foreground">
              When an issue is assigned
            </span>
            <span className="block text-xs text-muted-foreground">
              Sent directly to the assigned user.
            </span>
          </span>
        </label>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border bg-background/50 px-3 py-2.5">
          <input
            type="checkbox"
            checked={commentEnabled}
            onChange={(event) => setConfigValue("notify_on_comment", event.target.checked)}
            className="mt-0.5 size-4 accent-primary"
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium text-foreground">
              When a comment is added
            </span>
            <span className="block text-xs text-muted-foreground">
              Sent to the assignee (skipped when the assignee comments).
            </span>
          </span>
        </label>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border bg-background/50 px-3 py-2.5">
          <input
            type="checkbox"
            checked={mentionEnabled}
            onChange={(event) => setConfigValue("notify_on_mention", event.target.checked)}
            className="mt-0.5 size-4 accent-primary"
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium text-foreground">
              When someone is @mentioned in a comment
            </span>
            <span className="block text-xs text-muted-foreground">
              Sent to tagged project members (skipped for self-mentions).
            </span>
          </span>
        </label>
      </div>

      {/* Status rules (covers both newly created issues and status changes) */}
      <div className="space-y-2.5 border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Label className="text-xs font-semibold text-foreground">
              Status notification rules
            </Label>
            <p className="text-xs text-muted-foreground">
              Applies when an issue is created in, moved to, or deleted with a
              matching status.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1 text-xs"
            onClick={addRule}
          >
            <PlusIcon className="size-3.5" aria-hidden />
            Add status rule
          </Button>
        </div>

        {statusRules.length === 0 ? (
          <p className="rounded-md border border-dashed border-border bg-secondary/40 px-3 py-3 text-center text-xs text-muted-foreground">
            No status rules configured — create and status emails are off.
          </p>
        ) : (
          <div className="space-y-2">
            {statusRules.map((rule, index) => (
              <div
                key={index}
                className="grid gap-2 rounded-md border border-border bg-background/50 p-3 sm:grid-cols-[170px_minmax(0,1fr)_auto] sm:items-start"
              >
                <Select
                  value={rule.status_key}
                  onValueChange={(value) => updateRule(index, { status_key: value })}
                >
                  <SelectTrigger
                    aria-label={`Status rule ${index + 1}`}
                    className="h-9 bg-background text-xs"
                  >
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <MemberMultiCombobox
                  members={projectMembers}
                  selectedIds={rule.recipient_user_ids}
                  onChange={(ids) => updateRule(index, { recipient_user_ids: ids })}
                  placeholder="Select recipients for this status…"
                />

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove status rule ${index + 1}`}
                  onClick={() => removeRule(index)}
                  className="size-9 text-muted-foreground hover:bg-alert-soft hover:text-destructive"
                >
                  <Trash2Icon className="size-3.5" aria-hidden />
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function IntegrationSplitSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading integrations"
      className="grid flex-1 lg:grid-cols-[300px_minmax(0,1fr)]"
    >
      <div className="border-b border-border lg:border-b-0 lg:border-r">
        <div className="flex justify-between border-b border-border px-4 py-2.5">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3.5 w-20" />
        </div>
        <div className="divide-y divide-border">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-2 px-4 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-4 w-12 rounded-full" />
              </div>
              <Skeleton className="ml-6 h-3 w-16" />
            </div>
          ))}
        </div>
      </div>
      <div className="bg-background/40">
        <div className="flex items-center justify-between border-b border-border bg-card px-6 py-3.5">
          <Skeleton className="h-6 w-40 rounded-full" />
          <Skeleton className="h-8 w-28" />
        </div>
        <div className="p-6">
          <div className="space-y-4 rounded-lg border border-border bg-card p-5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

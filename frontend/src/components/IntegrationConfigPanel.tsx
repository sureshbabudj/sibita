import { useState } from "react";
import {
  CableIcon,
  MailIcon,
  MessageSquareTextIcon,
  SaveIcon,
  SendIcon,
  WebhookIcon,
} from "lucide-react";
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
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type {
  IntegrationMode,
  IntegrationProvider,
  IntegrationRecord,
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
                  {record?.enabled ? "enabled" : "off"}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 pl-6">
                <span className="truncate font-mono text-[11px] text-muted-foreground">
                  {provider.provider}
                </span>
                {projectMode && record && (
                  <span className="shrink-0 rounded-sm border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] capitalize text-muted-foreground">
                    {record.mode === "inherit" ? "inherit" : record.mode}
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
  onSave,
  onTest,
  saving,
  testing = false,
}: {
  provider: (typeof INTEGRATION_PROVIDERS)[number];
  record: IntegrationRecord;
  projectMode: boolean;
  onSave: (patch: IntegrationSavePatch) => void;
  onTest?: (patch: IntegrationSavePatch) => void;
  saving: boolean;
  testing?: boolean;
}) {
  const [enabled, setEnabled] = useState(record.enabled);
  const [mode, setMode] = useState<IntegrationMode>(
    record.mode === "global" ? "inherit" : record.mode,
  );
  const [config, setConfig] = useState<Record<string, unknown>>(
    record.config ?? {},
  );

  const setConfigValue = (key: string, value: unknown) =>
    setConfig((current) => ({ ...current, [key]: value }));

  const patch: IntegrationSavePatch = {
    enabled,
    mode: projectMode ? mode : "global",
    config,
  };

  const inherited = projectMode && mode === "inherit";
  const disabledForProject = projectMode && mode === "disabled";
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
          <Badge variant={enabled && !disabledForProject ? "default" : "outline"}>
            {disabledForProject
              ? "disabled"
              : enabled
                ? "enabled"
                : "off"}
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          {projectMode && onTest && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={testing || disabledForProject || inherited}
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
              <div className="space-y-1.5">
                <Label>Behavior</Label>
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
                    <SelectItem value="inherit">Inherit from global</SelectItem>
                    <SelectItem value="override">Use project override</SelectItem>
                    <SelectItem value="disabled">Disable for this project</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {inherited && (
              <p className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
                This project inherits global {provider.label} defaults. Switch behavior
                to <strong>Use project override</strong> to customize credentials or
                send a test notification.
              </p>
            )}

            {disabledForProject && (
              <p className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
                {provider.label} notifications are disabled for this project.
              </p>
            )}

            {!inherited && !disabledForProject && (
              <>
                <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-background/60 px-3.5 py-2.5">
                  <div>
                    <p className="text-sm font-medium text-foreground">Enabled</p>
                    <p className="text-xs text-muted-foreground">
                      {projectMode
                        ? "Deliver notifications for this project."
                        : "Deliver notifications globally unless a project overrides it."}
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
                        type="email"
                        value={String(config.from_email ?? "")}
                        onChange={(event) =>
                          setConfigValue("from_email", event.target.value)
                        }
                        placeholder="Sibita <notifications@example.com>"
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="smtp-recipients">Recipients</Label>
                      <Input
                        id="smtp-recipients"
                        value={
                          Array.isArray(config.recipients)
                            ? config.recipients.join(", ")
                            : String(config.recipients ?? "")
                        }
                        onChange={(event) =>
                          setConfigValue(
                            "recipients",
                            event.target.value
                              .split(",")
                              .map((recipient) => recipient.trim())
                              .filter(Boolean),
                          )
                        }
                        placeholder="team@example.com, owner@example.com"
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </div>
    </div>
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

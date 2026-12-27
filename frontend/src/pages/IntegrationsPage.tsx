import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CableIcon,
  MailIcon,
  MessageSquareTextIcon,
  SaveIcon,
  SendIcon,
  WebhookIcon,
} from "lucide-react";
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
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  AuthUser,
  IntegrationMode,
  IntegrationProvider,
  IntegrationRecord,
  ProjectRecord,
} from "@/types";

const PROVIDERS: {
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

export function IntegrationsPage({
  user,
  projects,
}: {
  user: AuthUser;
  projects: ProjectRecord[];
}) {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const projectParam = params.get("project_id");
  const initialProject =
    projectParam && projects.some((project) => String(project.id) === projectParam)
      ? projectParam
      : projects[0]
        ? String(projects[0].id)
        : "global";
  const [scope, setScope] = useState(initialProject);
  const [selectedProvider, setSelectedProvider] =
    useState<IntegrationProvider>("discord");

  useEffect(() => {
    const projectId = projectParam
      ? projects.find((project) => String(project.id) === projectParam)?.id
      : projects[0]?.id;
    if (projectId && scope === "global") {
      setScope(String(projectId));
    }
  }, [projectParam, projects, scope]);

  const projectId = scope === "global" ? null : Number(scope);
  const canManageGlobal = user.is_superadmin;
  const effectiveProject =
    projectId && projects.find((project) => project.id === projectId);
  const canManageProject =
    effectiveProject &&
    (user.is_superadmin ||
      user.memberships.some(
        (membership) =>
          membership.project_id === effectiveProject.id &&
          membership.role === "owner",
      ));

  const globalQuery = useQuery({
    queryKey: ["integrations", "global"],
    queryFn: () => api.listGlobalIntegrations(),
    enabled: canManageGlobal,
  });
  const projectQuery = useQuery({
    queryKey: ["integrations", "project", projectId],
    queryFn: () => api.listProjectIntegrations(projectId as number),
    enabled: projectId !== null && Boolean(canManageProject),
  });

  const records = projectId
    ? (projectQuery.data ?? [])
    : (globalQuery.data ?? []);
  const selected =
    records.find((record) => record.provider === selectedProvider) ??
    ({ provider: selectedProvider, enabled: false, mode: "global", inherited: false, config: {} } as IntegrationRecord);

  const setScopeValue = (value: string) => {
    setScope(value);
    const next = new URLSearchParams(params);
    if (value === "global") next.delete("project_id");
    else next.set("project_id", value);
    setParams(next);
  };

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["integrations"] });
  };

  const saveMutation = useMutation({
    mutationFn: async (patch: {
      enabled: boolean;
      mode: IntegrationMode;
      config: Record<string, unknown>;
    }) => {
      if (projectId) {
        await api.updateProjectIntegration(projectId, selectedProvider, {
          ...patch,
          mode: patch.mode,
        });
      } else {
        await api.updateGlobalIntegration(selectedProvider, {
          enabled: patch.enabled,
          mode: "global",
          config: patch.config,
        });
      }
    },
    onSuccess: () => {
      refresh();
      toast.success("Integration settings saved.");
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : "Could not save integration.");
    },
  });

  const testMutation = useMutation({
    mutationFn: async (patch: {
      enabled: boolean;
      mode: IntegrationMode;
      config: Record<string, unknown>;
    }) => {
      if (!projectId) {
        throw new Error("Select a project to send a test notification.");
      }
      await api.testProjectIntegration(projectId, selectedProvider, {
        ...patch,
        mode: patch.mode,
      });
    },
    onSuccess: () => toast.success("Test notification sent."),
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Test delivery failed."),
  });

  const scopeOptions = useMemo(
    () =>
      [
        ...(canManageGlobal ? [{ id: "global", name: "Global defaults" }] : []),
        ...projects
          .filter((project) =>
            user.is_superadmin ||
            user.memberships.some(
              (membership) =>
                membership.project_id === project.id &&
                membership.role === "owner",
            ),
          )
          .map((project) => ({ id: String(project.id), name: project.name })),
      ],
    [canManageGlobal, projects, user],
  );

  if (scopeOptions.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
        Project owner access is required to configure integrations.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary">
            <CableIcon className="size-5" aria-hidden />
          </div>
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Integrations
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Configure global defaults or inherit and override notifications per project.
            </p>
          </div>
        </div>
        <div className="w-60 space-y-1.5">
          <Label>Scope</Label>
          <Select value={scope} onValueChange={setScopeValue}>
            <SelectTrigger aria-label="Integration scope">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {scopeOptions.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid min-h-[560px] gap-0 overflow-hidden rounded-lg border border-border bg-card lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="border-b border-border lg:border-r lg:border-b-0">
          <div className="border-b border-border px-3 py-2.5">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Providers
            </p>
          </div>
          <div className="divide-y divide-border">
            {PROVIDERS.map((provider) => {
              const record = records.find((item) => item.provider === provider.provider);
              const Icon = provider.icon;
              return (
                <button
                  key={provider.provider}
                  type="button"
                  onClick={() => setSelectedProvider(provider.provider)}
                  className={cn(
                    "w-full border-l-2 px-3 py-3 text-left transition-colors",
                    selectedProvider === provider.provider
                      ? "border-l-primary bg-primary-soft/60"
                      : "border-l-transparent hover:bg-secondary/40",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <Icon className="size-4 shrink-0 text-primary" aria-hidden />
                    <span className="flex-1 text-sm font-medium text-foreground">
                      {provider.label}
                    </span>
                    <Badge
                      variant={record?.enabled ? "default" : "outline"}
                      className="font-mono text-[10px]"
                    >
                      {record?.enabled ? "enabled" : "off"}
                    </Badge>
                  </div>
                  {projectId && record && (
                    <p className="mt-1 pl-6 text-[11px] capitalize text-muted-foreground">
                      {record.mode === "inherit" ? "Inherited" : record.mode}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        <IntegrationDetail
          provider={PROVIDERS.find((provider) => provider.provider === selectedProvider)!}
          record={selected}
          projectMode={Boolean(projectId)}
          onSave={saveMutation.mutate}
          onTest={testMutation.mutate}
          saving={saveMutation.isPending}
          testing={testMutation.isPending}
        />
      </div>
    </div>
  );
}

function IntegrationDetail({
  provider,
  record,
  projectMode,
  onSave,
  onTest,
  saving,
  testing,
}: {
  provider: (typeof PROVIDERS)[number];
  record: IntegrationRecord;
  projectMode: boolean;
  onSave: (patch: {
    enabled: boolean;
    mode: IntegrationMode;
    config: Record<string, unknown>;
  }) => void;
  onTest: (patch: {
    enabled: boolean;
    mode: IntegrationMode;
    config: Record<string, unknown>;
  }) => void;
  saving: boolean;
  testing: boolean;
}) {
  const [enabled, setEnabled] = useState(record.enabled);
  const [mode, setMode] = useState<IntegrationMode>(
    record.mode === "global" ? "inherit" : record.mode,
  );
  const [config, setConfig] = useState<Record<string, unknown>>(record.config ?? {});

  useEffect(() => {
    setEnabled(record.enabled);
    setMode(record.mode === "global" ? "inherit" : record.mode);
    setConfig(record.config ?? {});
  }, [record]);

  const setConfigValue = (key: string, value: unknown) =>
    setConfig((current) => ({ ...current, [key]: value }));

  const patch = {
    enabled,
    mode,
    config,
  };

  const inherited = projectMode && mode === "inherit";

  return (
    <div className="flex min-h-[560px] flex-col p-6">
      <div className="flex items-start justify-between gap-4 border-b border-border pb-5">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {provider.provider}
          </p>
          <h3 className="mt-1 text-xl font-semibold text-foreground">
            {provider.label}
          </h3>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            {provider.description}
          </p>
        </div>
        <Badge variant={enabled ? "default" : "outline"}>
          {enabled ? "enabled" : "disabled"}
        </Badge>
      </div>

      <div className="space-y-5 py-5">
        {projectMode && (
          <div className="space-y-1.5">
            <Label>Behavior</Label>
            <Select value={mode} onValueChange={(value) => setMode(value as IntegrationMode)}>
              <SelectTrigger aria-label={`${provider.label} behavior`}>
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

        {!inherited && mode !== "disabled" && (
          <>
            <div className="flex items-center justify-between rounded-md border border-border bg-background/50 px-3 py-2">
              <div>
                <p className="text-sm font-medium text-foreground">Enabled</p>
                <p className="text-xs text-muted-foreground">
                  Deliver notifications for this scope.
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
                  onChange={(event) => setConfigValue("webhook_url", event.target.value)}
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
                    onChange={(event) => setConfigValue("smtp_host", event.target.value)}
                    placeholder="smtp.example.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="smtp-port">SMTP port</Label>
                  <Input
                    id="smtp-port"
                    type="number"
                    value={String(config.smtp_port ?? 587)}
                    onChange={(event) =>
                      setConfigValue("smtp_port", Number.parseInt(event.target.value, 10) || 587)
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="smtp-username">Username</Label>
                  <Input
                    id="smtp-username"
                    value={String(config.smtp_username ?? "")}
                    onChange={(event) => setConfigValue("smtp_username", event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="smtp-password">Password</Label>
                  <Input
                    id="smtp-password"
                    type="password"
                    value={String(config.smtp_password ?? "")}
                    onChange={(event) => setConfigValue("smtp_password", event.target.value)}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="smtp-from">From email</Label>
                  <Input
                    id="smtp-from"
                    type="email"
                    value={String(config.from_email ?? "")}
                    onChange={(event) => setConfigValue("from_email", event.target.value)}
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

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-5">
        {projectMode ? (
          <Button
            type="button"
            variant="outline"
            className="gap-1.5"
            disabled={testing || mode === "disabled" || inherited}
            onClick={() => onTest(patch)}
          >
            <SendIcon className="size-4" aria-hidden />
            {testing ? "Sending…" : "Send test"}
          </Button>
        ) : (
          <span />
        )}
        <Button
          type="button"
          className="gap-1.5"
          disabled={saving}
          onClick={() => onSave(patch)}
        >
          <SaveIcon className="size-4" aria-hidden />
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </div>
  );
}

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  INTEGRATION_PROVIDERS,
  IntegrationDetailPanel,
  IntegrationProviderList,
  IntegrationSplitSkeleton,
  type IntegrationSavePatch,
} from "@/components/IntegrationConfigPanel";
import { Badge } from "@/components/ui/badge";
import { ApiError, api } from "@/lib/api";
import type { AuthUser, IntegrationProvider, IntegrationRecord } from "@/types";

export function IntegrationsPage({ user }: { user: AuthUser }) {
  const qc = useQueryClient();
  const [selectedProvider, setSelectedProvider] =
    useState<IntegrationProvider>("discord");

  const globalQuery = useQuery({
    queryKey: ["integrations", "global"],
    queryFn: () => api.listGlobalIntegrations(),
    enabled: user.is_superadmin,
  });

  const saveMutation = useMutation({
    mutationFn: async (patch: IntegrationSavePatch) => {
      await api.updateGlobalIntegration(selectedProvider, {
        enabled: patch.enabled,
        mode: "global",
        config: patch.config,
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["integrations"] });
      toast.success("Global integration saved.");
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError ? error.message : "Could not save integration.",
      );
    },
  });

  if (!user.is_superadmin) {
    return (
      <div className="mx-auto max-w-2xl rounded-lg border border-dashed border-border bg-card p-10 text-center">
        <p className="text-sm font-semibold text-foreground">
          Superadmin access required
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Integrations on this page are global defaults. Project owners can override
          or test notifications inside each project&apos;s Integrations tab.
        </p>
      </div>
    );
  }

  const records = globalQuery.data ?? [];
  const selected: IntegrationRecord =
    records.find((record) => record.provider === selectedProvider) ?? {
      provider: selectedProvider,
      enabled: false,
      mode: "global",
      inherited: false,
      config: {},
    };
  const providerMeta = INTEGRATION_PROVIDERS.find(
    (item) => item.provider === selectedProvider,
  )!;

  return (
    <div className="-mx-4 -my-6 flex min-h-[calc(100vh-3.5rem)] flex-col bg-card lg:-mx-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 lg:px-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            Integrations
          </h2>
          <Badge variant="outline" className="font-mono text-[10px]">
            global scope
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          Global defaults · override or test per project inside Project Details
        </p>
      </div>

      {globalQuery.isLoading ? (
        <IntegrationSplitSkeleton />
      ) : (
        <div className="grid flex-1 lg:grid-cols-[300px_minmax(0,1fr)]">
          <IntegrationProviderList
            records={records}
            selectedProvider={selectedProvider}
            projectMode={false}
            onSelect={setSelectedProvider}
          />
          <IntegrationDetailPanel
            key={`${selectedProvider}-${selected.enabled}-${JSON.stringify(selected.config)}`}
            provider={providerMeta}
            record={selected}
            projectMode={false}
            onSave={saveMutation.mutate}
            saving={saveMutation.isPending}
          />
        </div>
      )}
    </div>
  );
}

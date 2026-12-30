import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CopyIcon, EyeIcon, EyeOffIcon } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogActionDanger,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api } from "@/lib/api";
import { formatTimestamp } from "@/lib/tickets";
import type { IngestKey, ProjectRecord } from "@/types";

export function ProjectIngestKeys({
  project,
  canManage,
}: {
  project: ProjectRecord;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const queryKey = ["ingest-keys", project.id];

  const query = useQuery({
    queryKey,
    queryFn: () => api.listIngestKeys(project.id),
    enabled: canManage,
  });

  const onError = (err: unknown) => {
    toast.error(err instanceof ApiError ? err.message : "Request failed.");
  };
  const onSettled = () => qc.invalidateQueries({ queryKey });

  const create = useMutation({
    mutationFn: () => api.createIngestKey(project.id),
    onSuccess: () => toast.success("New key created."),
    onError,
    onSettled,
  });

  const revoke = useMutation({
    mutationFn: (keyId: number) => api.revokeIngestKey(project.id, keyId),
    onSuccess: () => toast.success("Key revoked."),
    onError,
    onSettled,
  });

  if (!canManage) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
        Project owner access is required to view ingest keys for {project.name}.
      </div>
    );
  }

  const keys = query.data ?? [];

  return (
    <section className="max-w-3xl space-y-4 rounded-lg border border-border bg-card p-6 shadow-2xs">
      <div>
        <h3 className="text-sm font-semibold text-foreground">Ingest keys</h3>
        <p className="text-xs text-muted-foreground">
          Apps send this as the <code className="font-mono">x-app-key</code> header to{" "}
          <code className="font-mono">POST /ingest</code> with{" "}
          <code className="font-mono">project_id: {project.id}</code>. It only works for
          this project.
        </p>
      </div>

      {query.isLoading ? (
        <Skeleton className="h-9 w-full" />
      ) : query.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Could not load ingest keys.
        </p>
      ) : (
        <>
          {keys.map((key, index) => (
            <KeyRow
              key={key.id}
              ingestKey={key}
              label={keys.length === 1 ? "Key" : index === 0 ? "New key" : "Old key"}
              onRevoke={() => revoke.mutate(key.id)}
            />
          ))}

          {keys.length === 0 && (
            <Button size="sm" disabled={create.isPending} onClick={() => create.mutate()}>
              Generate key
            </Button>
          )}

          {keys.length === 1 && (
            <div className="border-t border-border pt-4">
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm" disabled={create.isPending}>
                    Rotate key
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogTitle>Rotate the ingest key?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This creates a new key. The old one keeps working until you revoke it,
                    so update every app that uses it first. If the key leaked, revoke the
                    old one right away.
                  </AlertDialogDescription>
                  <AlertDialogFooter>
                    <AlertDialogCancel asChild>
                      <Button variant="outline">Cancel</Button>
                    </AlertDialogCancel>
                    <AlertDialogActionDanger onClick={() => create.mutate()}>
                      Create new key
                    </AlertDialogActionDanger>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}

          {keys.length > 1 && (
            <p className="text-xs text-muted-foreground">
              Both keys work. Move your apps to the new key, check that the old key’s
              “last used” time stops changing, then revoke it.
            </p>
          )}
        </>
      )}
    </section>
  );
}

function KeyRow({
  ingestKey,
  label,
  onRevoke,
}: {
  ingestKey: IngestKey;
  label: string;
  onRevoke: () => void;
}) {
  const [visible, setVisible] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ingestKey.secret);
      toast.success("Key copied.");
    } catch {
      toast.error("Could not copy. Show the key and copy it by hand.");
    }
  };

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-foreground">{label}</p>
      <div className="flex items-center gap-1.5">
        <Input
          readOnly
          type={visible ? "text" : "password"}
          value={ingestKey.secret}
          aria-label={label}
          autoComplete="off"
          className="font-mono text-xs"
        />
        <Button
          variant="outline"
          size="icon"
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? (
            <EyeOffIcon className="size-4" aria-hidden />
          ) : (
            <EyeIcon className="size-4" aria-hidden />
          )}
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label={`Copy ${label}`}
          onClick={() => void copy()}
        >
          <CopyIcon className="size-4" aria-hidden />
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" size="sm" aria-label={`Revoke ${label}`}>
              Revoke
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogTitle>Revoke this key?</AlertDialogTitle>
            <AlertDialogDescription>
              Every app still using it will be rejected immediately, and its submissions
              will be lost unless it retries. This cannot be undone.
            </AlertDialogDescription>
            <AlertDialogFooter>
              <AlertDialogCancel asChild>
                <Button variant="outline">Cancel</Button>
              </AlertDialogCancel>
              <AlertDialogActionDanger onClick={onRevoke}>
                Revoke key
              </AlertDialogActionDanger>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Created {formatTimestamp(ingestKey.created_at)} UTC · Last used{" "}
        {ingestKey.last_used_at
          ? `${formatTimestamp(ingestKey.last_used_at)} UTC`
          : "never"}
      </p>
    </div>
  );
}

import { ArrowLeftIcon, CheckIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function WizardShell({
  title,
  subtitle,
  backTo,
  backLabel,
  steps,
  step,
  canNext,
  submitting,
  submitLabel,
  onBack,
  onNext,
  onSubmit,
  children,
}: {
  title: string;
  subtitle: string;
  backTo: string;
  backLabel: string;
  steps: string[];
  step: number;
  canNext: boolean;
  submitting?: boolean;
  submitLabel: string;
  onBack: () => void;
  onNext: () => void;
  onSubmit: () => void;
  children: React.ReactNode;
}) {
  const isLast = step === steps.length - 1;

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        to={backTo}
        className="mb-4 inline-flex items-center gap-1.5 text-xs text-ink-400 transition-colors hover:text-ink-100"
      >
        <ArrowLeftIcon className="size-3.5" aria-hidden />
        {backLabel}
      </Link>

      <div className="mb-6">
        <h2 className="text-xl font-semibold tracking-tight text-ink-50">{title}</h2>
        <p className="mt-1 text-sm text-ink-400">{subtitle}</p>
      </div>

      {/* Stepper */}
      <ol
        aria-label="Steps"
        className="mb-6 flex items-center gap-2 rounded-lg border border-ink-800 bg-ink-900/60 px-4 py-3"
      >
        {steps.map((label, idx) => {
          const done = idx < step;
          const active = idx === step;
          return (
            <li
              key={label}
              aria-current={active ? "step" : undefined}
              className="flex min-w-0 flex-1 items-center gap-2"
            >
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold",
                  done
                    ? "bg-signal-500/15 text-signal-300"
                    : active
                      ? "bg-signal-500 text-white"
                      : "bg-ink-800 text-ink-400",
                )}
              >
                {done ? <CheckIcon className="size-3.5" aria-hidden /> : idx + 1}
              </span>
              <span
                className={cn(
                  "truncate text-xs font-medium",
                  active ? "text-ink-50" : done ? "text-ink-200" : "text-ink-400",
                )}
              >
                {label}
              </span>
              {idx < steps.length - 1 && (
                <span className="ml-auto hidden h-px flex-1 bg-ink-800 sm:block" />
              )}
            </li>
          );
        })}
      </ol>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (isLast) {
            onSubmit();
          } else if (canNext) {
            onNext();
          }
        }}
        className="rounded-lg border border-ink-800 bg-ink-900 p-6"
      >
        <div className="space-y-5">{children}</div>

        <div className="mt-6 flex items-center justify-between border-t border-ink-800 pt-5">
          {step === 0 ? (
            <Button type="button" variant="outline" asChild>
              <Link to={backTo}>Cancel</Link>
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={onBack}>
              Back
            </Button>
          )}

          {isLast ? (
            <Button type="submit" disabled={submitting || !canNext}>
              {submitting ? "Saving…" : submitLabel}
            </Button>
          ) : (
            <Button type="submit" disabled={!canNext}>
              Next
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

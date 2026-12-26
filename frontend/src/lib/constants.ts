import type { TicketPriority } from "@/types";

export const PRIORITY_LABELS: Record<string, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
};

export const KIND_LABELS: Record<string, string> = {
  bug: "Bug",
  feature: "Feature Request",
  improvement: "Improvement",
  feedback: "Feedback",
  question: "Question",
  support: "Support",
  task: "Task",
  waitlist: "Waitlist",
};

export function priorityLabel(p: string): string {
  return PRIORITY_LABELS[p] ?? p;
}

export function kindLabel(k: string): string {
  return KIND_LABELS[k] ?? k;
}

export const PRIORITY_ORDER: TicketPriority[] = ["low", "normal", "high"];

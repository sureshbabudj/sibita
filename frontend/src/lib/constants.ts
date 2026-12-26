import type { TicketPriority, TicketStatus } from "@/types";

export const STATUS_LABELS: Record<string, string> = {
  new: "New",
  in_progress: "In Progress",
  done: "Done",
};

export const PRIORITY_LABELS: Record<string, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
};

export const KIND_LABELS: Record<string, string> = {
  waitlist_ios: "iOS Waitlist",
  waitlist_android: "Android Waitlist",
  bug: "Bug",
  feedback: "Feedback",
};

export function statusLabel(s: string): string {
  return STATUS_LABELS[s] ?? s;
}

export function priorityLabel(p: string): string {
  return PRIORITY_LABELS[p] ?? p;
}

export function kindLabel(k: string): string {
  return KIND_LABELS[k] ?? k;
}

export const STATUS_ORDER: TicketStatus[] = ["new", "in_progress", "done"];
export const PRIORITY_ORDER: TicketPriority[] = ["low", "normal", "high"];

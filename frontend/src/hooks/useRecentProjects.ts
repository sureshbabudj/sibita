import { useCallback, useState } from "react";
import type { ProjectRecord } from "@/types";

export const MAX_SIDEBAR_PROJECTS = 8;
const MAX_STORED = 100;

function storageKey(userId: number): string {
  return `sibita_recent_projects_${userId}`;
}

function readRecentIds(userId: number | null): number[] {
  if (userId == null) return [];
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  } catch {
    return [];
  }
}

function writeRecentIds(userId: number, ids: number[]): void {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(ids));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function sortProjectsByRecent(
  projects: ProjectRecord[],
  recentIds: number[],
): ProjectRecord[] {
  if (recentIds.length === 0) return projects;
  const rank = new Map<number, number>();
  recentIds.forEach((id, idx) => {
    if (!rank.has(id)) rank.set(id, idx);
  });
  return [...projects].sort((a, b) => {
    const ra = rank.get(a.id);
    const rb = rank.get(b.id);
    if (ra != null && rb != null) return ra - rb;
    if (ra != null) return -1;
    if (rb != null) return 1;
    return 0;
  });
}

export function useRecentProjects(userId: number | null) {
  const [state, setState] = useState<{ userId: number | null; ids: number[] }>(() => ({
    userId,
    ids: readRecentIds(userId),
  }));

  const recentIds = state.userId === userId ? state.ids : readRecentIds(userId);

  const recordProject = useCallback(
    (projectId: number) => {
      if (userId == null || !Number.isFinite(projectId) || projectId <= 0) return;
      setState((prev) => {
        const base = prev.userId === userId ? prev.ids : readRecentIds(userId);
        if (base[0] === projectId) return prev.userId === userId ? prev : { userId, ids: base };
        const next = [projectId, ...base.filter((id) => id !== projectId)].slice(
          0,
          MAX_STORED,
        );
        writeRecentIds(userId, next);
        return { userId, ids: next };
      });
    },
    [userId],
  );

  return { recentIds, recordProject };
}

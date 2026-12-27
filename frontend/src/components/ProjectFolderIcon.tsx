import { cn } from "@/lib/utils";

const FOLDER_TONES = [
  "text-emerald-600 dark:text-emerald-400",
  "text-sky-600 dark:text-sky-400",
  "text-violet-600 dark:text-violet-400",
  "text-amber-600 dark:text-amber-400",
  "text-rose-600 dark:text-rose-400",
  "text-indigo-600 dark:text-indigo-400",
  "text-teal-600 dark:text-teal-400",
];

function projectMonogram(name: string): string {
  const clean = name.trim();
  if (!clean) return "?";
  const words = clean.split(/[\s_-]+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function ProjectFolderIcon({
  name,
  projectId,
  className,
}: {
  name: string;
  projectId: number;
  className?: string;
}) {
  const tone = FOLDER_TONES[Math.abs(projectId) % FOLDER_TONES.length];
  const label = projectMonogram(name);

  return (
    <svg
      viewBox="0 0 40 34"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", tone, className)}
    >
      <path
        d="M2.5 7.5A3.5 3.5 0 0 1 6 4h8.1a3.5 3.5 0 0 1 2.7 1.28L18.9 7.8a1.5 1.5 0 0 0 1.15.54H34a3.5 3.5 0 0 1 3.5 3.5V27.5A3.5 3.5 0 0 1 34 31H6a3.5 3.5 0 0 1-3.5-3.5v-20Z"
        fill="currentColor"
        fillOpacity="0.12"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <text
        x="20"
        y="21"
        textAnchor="middle"
        dominantBaseline="middle"
        fill="currentColor"
        fontSize="12.5"
        fontWeight="700"
        letterSpacing="0.02em"
        className="font-sans select-none"
      >
        {label}
      </text>
    </svg>
  );
}

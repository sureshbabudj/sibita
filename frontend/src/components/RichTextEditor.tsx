import { useRef, useState, type ReactNode } from "react";
import {
  BoldIcon,
  CodeIcon,
  EyeIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  PencilLineIcon,
  QuoteIcon,
  SquareCodeIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

type FormatAction =
  | { label: string; icon: typeof BoldIcon; kind: "wrap"; before: string; after: string; fallback: string }
  | { label: string; icon: typeof BoldIcon; kind: "prefix"; prefix: string };

const FORMAT_ACTIONS: FormatAction[] = [
  { label: "Bold (⌘B)", icon: BoldIcon, kind: "wrap", before: "**", after: "**", fallback: "bold text" },
  { label: "Italic (⌘I)", icon: ItalicIcon, kind: "wrap", before: "*", after: "*", fallback: "italic text" },
  { label: "Inline code (⌘E)", icon: CodeIcon, kind: "wrap", before: "`", after: "`", fallback: "code" },
  { label: "Code block", icon: SquareCodeIcon, kind: "wrap", before: "\n```\n", after: "\n```\n", fallback: "code" },
  { label: "Bullet list", icon: ListIcon, kind: "prefix", prefix: "- " },
  { label: "Numbered list", icon: ListOrderedIcon, kind: "prefix", prefix: "1. " },
  { label: "Quote", icon: QuoteIcon, kind: "prefix", prefix: "> " },
  { label: "Link (⌘K)", icon: LinkIcon, kind: "wrap", before: "[", after: "](https://)", fallback: "link text" },
];

/**
 * Lightweight zero-dependency Markdown editor using a native <textarea>.
 * Stores compact plain text (friendly to SQLite, search, and Copy Markdown)
 * with safe React-element preview rendering (no dangerouslySetInnerHTML).
 */
export function RichTextEditor({
  id,
  value,
  onChange,
  placeholder,
  ariaLabel,
  rows = 4,
  compact = false,
  disabled = false,
  maxLength,
  className,
}: {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  rows?: number;
  compact?: boolean;
  disabled?: boolean;
  maxLength?: number;
  className?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);

  const applyWrap = (before: string, after: string, fallback: string) => {
    const el = ref.current;
    if (!el || disabled) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || fallback;
    const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
    onChange(next);
    setPreview(false);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  const applyLinePrefix = (prefix: string) => {
    const el = ref.current;
    if (!el || disabled) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const nextNewline = value.indexOf("\n", end);
    const lineEnd = nextNewline === -1 ? value.length : nextNewline;
    const block = value.slice(lineStart, lineEnd);
    const prefixed = block
      .split("\n")
      .map((line, idx) =>
        prefix === "1. " ? `${idx + 1}. ${line}` : `${prefix}${line}`,
      )
      .join("\n");
    const next = `${value.slice(0, lineStart)}${prefixed}${value.slice(lineEnd)}`;
    onChange(next);
    setPreview(false);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(lineStart, lineStart + prefixed.length);
    });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "b") {
      e.preventDefault();
      applyWrap("**", "**", "bold text");
    } else if (key === "i") {
      e.preventDefault();
      applyWrap("*", "*", "italic text");
    } else if (key === "k") {
      e.preventDefault();
      applyWrap("[", "](https://)", "link text");
    } else if (key === "e") {
      e.preventDefault();
      applyWrap("`", "`", "code");
    }
  };

  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-input bg-card focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/40",
        disabled && "opacity-60",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-border bg-secondary/40 px-1.5 py-1">
        <div className="flex flex-wrap items-center gap-0.5">
          {FORMAT_ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.label}
                type="button"
                disabled={disabled || preview}
                onClick={() =>
                  action.kind === "wrap"
                    ? applyWrap(action.before, action.after, action.fallback)
                    : applyLinePrefix(action.prefix)
                }
                title={action.label}
                aria-label={action.label}
                className="flex size-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
              >
                <Icon className="size-3.5" aria-hidden />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setPreview((v) => !v)}
          className="inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
        >
          {preview ? (
            <>
              <PencilLineIcon className="size-3" aria-hidden />
              Write
            </>
          ) : (
            <>
              <EyeIcon className="size-3" aria-hidden />
              Preview
            </>
          )}
        </button>
      </div>

      {preview ? (
        <div
          className={cn(
            "overflow-y-auto px-3 py-2.5 text-sm",
            compact ? "min-h-16" : "min-h-28",
          )}
        >
          {value.trim() ? (
            <RichTextViewer content={value} />
          ) : (
            <p className="text-xs text-muted-foreground">Nothing to preview.</p>
          )}
        </div>
      ) : (
        <textarea
          ref={ref}
          id={id}
          rows={rows}
          value={value}
          maxLength={maxLength}
          disabled={disabled}
          onKeyDown={onKeyDown}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className={cn(
            "block w-full resize-y bg-transparent px-3 py-2 text-sm leading-relaxed text-card-foreground placeholder:text-muted-foreground focus:outline-none",
            compact ? "min-h-16" : "min-h-28",
          )}
        />
      )}
    </div>
  );
}

/** Safe React-element Markdown renderer (zero dangerouslySetInnerHTML). */
export function RichTextViewer({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  const blocks = parseBlocks(content);
  return (
    <div className={cn("space-y-2 text-sm leading-relaxed text-foreground", className)}>
      {blocks.map((block, i) => {
        if (block.type === "code") {
          return (
            <pre
              key={i}
              className="overflow-x-auto rounded-md border border-border bg-secondary/60 px-3 py-2 font-mono text-xs text-foreground"
            >
              <code>{block.text}</code>
            </pre>
          );
        }
        if (block.type === "heading") {
          const Tag = block.level === 1 ? "h3" : block.level === 2 ? "h4" : "h5";
          return (
            <Tag
              key={i}
              className={cn(
                "font-semibold tracking-tight text-foreground",
                block.level === 1 ? "text-base" : "text-sm",
              )}
            >
              {renderInline(block.text)}
            </Tag>
          );
        }
        if (block.type === "quote") {
          return (
            <blockquote
              key={i}
              className="border-l-2 border-primary/50 pl-3 text-muted-foreground italic"
            >
              {block.lines.map((line, j) => (
                <p key={j}>{renderInline(line)}</p>
              ))}
            </blockquote>
          );
        }
        if (block.type === "ul") {
          return (
            <ul key={i} className="list-disc space-y-0.5 pl-5">
              {block.items.map((item, j) => (
                <li key={j}>{renderInline(item)}</li>
              ))}
            </ul>
          );
        }
        if (block.type === "ol") {
          return (
            <ol key={i} className="list-decimal space-y-0.5 pl-5">
              {block.items.map((item, j) => (
                <li key={j}>{renderInline(item)}</li>
              ))}
            </ol>
          );
        }
        return (
          <p key={i} className="whitespace-pre-wrap">
            {renderInline(block.text)}
          </p>
        );
      })}
    </div>
  );
}

type Block =
  | { type: "code"; text: string }
  | { type: "heading"; level: number; text: string }
  | { type: "quote"; lines: string[] }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "p"; text: string };

function parseBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        code.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      blocks.push({ type: "code", text: code.join("\n") });
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }

    if (line.startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith("> ")) {
        quoteLines.push(lines[i].slice(2));
        i++;
      }
      blocks.push({ type: "quote", lines: quoteLines });
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^[-*]\s+/, ""));
        i++;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\d+\.\s+/, ""));
        i++;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !lines[i].startsWith("> ") &&
      !/^[-*]\s+/.test(lines[i]) &&
      !/^\d+\.\s+/.test(lines[i])
    ) {
      para.push(lines[i]);
      i++;
    }
    blocks.push({ type: "p", text: para.join("\n") });
  }

  return blocks;
}

const INLINE_RE =
  /(`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\n]+\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;

function renderInline(text: string): ReactNode[] {
  const parts = text.split(INLINE_RE);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return (
        <code
          key={idx}
          className="rounded bg-secondary px-1 py-0.5 font-mono text-[12px] text-foreground"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("~~") && part.endsWith("~~") && part.length >= 4) {
      return (
        <del key={idx} className="text-muted-foreground line-through">
          {part.slice(2, -2)}
        </del>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length >= 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    if (link) {
      return (
        <a
          key={idx}
          href={link[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline underline-offset-2 hover:opacity-80"
        >
          {link[1]}
        </a>
      );
    }
    return part;
  });
}

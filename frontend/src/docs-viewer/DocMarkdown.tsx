import { useState, type ReactNode } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { MermaidDiagram } from "./MermaidDiagram";

/**
 * Zero-dependency Markdown + GFM table renderer producing React elements only
 * (zero dangerouslySetInnerHTML, zero heavy parser dependencies).
 */
export function DocMarkdown({
  content,
  onInternalLink,
  resolveInternalHref,
}: {
  content: string;
  onInternalLink: (href: string) => void;
  resolveInternalHref?: (href: string) => string;
}) {
  const blocks = parseBlocks(content);
  return (
    <div className="space-y-4 text-sm leading-7 text-foreground/90">
      {blocks.map((block, i) => {
        if (block.type === "hr") {
          return <hr key={i} className="my-6 border-border" />;
        }
        if (block.type === "code") {
          if (block.lang === "mermaid-svg") {
            return <MermaidDiagram key={i} svg={block.text} />;
          }
          return (
            <CodeBlock key={i} code={block.text} language={block.lang} />
          );
        }
        if (block.type === "heading") {
          const id = slugifyHeading(block.text);
          const inner = renderInline(block.text, onInternalLink, resolveInternalHref);
          if (block.level === 1) {
            return (
              <h1
                key={i}
                id={id}
                className="mb-4 scroll-mt-20 text-3xl font-bold tracking-tight text-foreground"
              >
                {inner}
              </h1>
            );
          }
          if (block.level === 2) {
            return (
              <h2
                key={i}
                id={id}
                className="mt-10 mb-3 scroll-mt-20 border-b border-border pb-2 text-xl font-semibold tracking-tight text-foreground"
              >
                {inner}
              </h2>
            );
          }
          return (
            <h3
              key={i}
              id={id}
              className="mt-6 mb-2 scroll-mt-20 text-base font-semibold text-foreground"
            >
              {inner}
            </h3>
          );
        }
        if (block.type === "quote") {
          return (
            <blockquote
              key={i}
              className="my-4 rounded-r-md border-l-2 border-primary bg-secondary/40 px-4 py-2 text-muted-foreground"
            >
              {block.lines.map((line, j) => (
                <p key={j}>
                  {renderInline(line, onInternalLink, resolveInternalHref)}
                </p>
              ))}
            </blockquote>
          );
        }
        if (block.type === "ul") {
          return (
            <ul key={i} className="my-3 list-disc space-y-1 pl-6">
              {block.items.map((item, j) => (
                <li key={j}>
                  {renderInline(item, onInternalLink, resolveInternalHref)}
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === "ol") {
          return (
            <ol key={i} className="my-3 list-decimal space-y-1 pl-6">
              {block.items.map((item, j) => (
                <li key={j}>
                  {renderInline(item, onInternalLink, resolveInternalHref)}
                </li>
              ))}
            </ol>
          );
        }
        if (block.type === "table") {
          return (
            <div
              key={i}
              className="my-5 overflow-x-auto rounded-lg border border-border"
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-secondary/70 text-foreground">
                  <tr className="border-b border-border">
                    {block.headers.map((h, j) => (
                      <th
                        key={j}
                        className="px-3 py-2.5 font-semibold whitespace-nowrap"
                      >
                        {renderInline(h, onInternalLink, resolveInternalHref)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {block.rows.map((row, r) => (
                    <tr key={r} className="hover:bg-secondary/25">
                      {row.map((cell, c) => (
                        <td key={c} className="px-3 py-2 align-top">
                          {renderInline(cell, onInternalLink, resolveInternalHref)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={i} className={cn("whitespace-pre-wrap")}>
            {renderInline(block.text, onInternalLink, resolveInternalHref)}
          </p>
        );
      })}
    </div>
  );
}

function CodeBlock({
  code,
  language,
}: {
  code: string;
  language?: string;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = code;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        textarea.remove();
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="group my-4 overflow-hidden rounded-lg border border-white/10 bg-black shadow-sm">
      <div className="flex h-10 items-center justify-between border-b border-white/10 px-3">
        <span className="font-mono text-[11px] font-medium uppercase tracking-wide text-white/50">
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 text-xs text-white/70 transition-colors hover:border-white/20 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          aria-label={copied ? "Copied" : "Copy code"}
        >
          {copied ? (
            <CheckIcon className="size-3.5" aria-hidden />
          ) : (
            <CopyIcon className="size-3.5" aria-hidden />
          )}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-6 text-white">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function slugifyHeading(raw: string): string {
  return raw
    .replace(/[`*_~[\]()]/g, "")
    .toLowerCase()
    .replace(/[^\w]+/g, "-")
    .replace(/^-|-$/g, "");
}

type Block =
  | { type: "hr" }
  | { type: "code"; lang?: string; text: string }
  | { type: "heading"; level: number; text: string }
  | { type: "quote"; lines: string[] }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "p"; text: string };

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(line.trim());
}

function parseBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim().toLowerCase() || undefined;
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        code.push(lines[i]);
        i++;
      }
      i++;
      blocks.push({ type: "code", lang, text: code.join("\n") });
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }

    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|")) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      blocks.push({ type: "table", headers, rows });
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
      !/^---+$/.test(lines[i].trim()) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !lines[i].startsWith("> ") &&
      !/^[-*]\s+/.test(lines[i]) &&
      !/^\d+\.\s+/.test(lines[i]) &&
      !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      para.push(lines[i]);
      i++;
    }
    blocks.push({ type: "p", text: para.join("\n") });
  }

  return blocks;
}

const INLINE_RE =
  /(`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\n]+\*|\[[^\]]+\]\([^)\s]+\))/g;

function renderInline(
  text: string,
  onInternalLink: (href: string) => void,
  resolveInternalHref?: (href: string) => string,
): ReactNode[] {
  return text.split(INLINE_RE).map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return (
        <code
          key={idx}
          className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[12px] text-foreground"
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
    const link = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (link) {
      const [, label, href] = link;
      const isInternal =
        href.startsWith("/docs/") || href.startsWith("./") || href.startsWith("../");
      if (isInternal) {
        const resolvedHref = resolveInternalHref ? resolveInternalHref(href) : href;
        return (
          <a
            key={idx}
            href={resolvedHref}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                return;
              }
              e.preventDefault();
              onInternalLink(href);
            }}
            className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
          >
            {label}
          </a>
        );
      }
      if (href.startsWith("https://") || href.startsWith("http://")) {
        return (
          <a
            key={idx}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
          >
            {label}
          </a>
        );
      }
      return label;
    }
    return part;
  });
}

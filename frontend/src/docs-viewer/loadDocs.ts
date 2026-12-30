import type { DocPage } from "./types";

const rawModules = import.meta.glob<string>(
  ["../../../docs/**/*.md", "../../../CONTRIBUTING.md", "../../../SECURITY.md"],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);

const SECTION_ORDER: Record<string, number> = {
  Overview: 1,
  "Getting Started": 2,
  Architecture: 3,
  Operations: 4,
  Reference: 5,
  Community: 6,
};

const ROOT_PAGES: Record<
  string,
  Pick<DocPage, "slug" | "section" | "title" | "order">
> = {
  "CONTRIBUTING.md": {
    slug: "community/contributing",
    section: "Community",
    title: "Contributing",
    order: 1,
  },
  "SECURITY.md": {
    slug: "community/security",
    section: "Community",
    title: "Security Policy",
    order: 2,
  },
};

function formatLabel(raw: string): string {
  return raw
    .replace(/^\d+-/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function parseFrontmatter(content: string): {
  metadata: Record<string, string>;
  body: string;
} {
  if (!content.startsWith("---\n")) return { metadata: {}, body: content };
  const end = content.indexOf("\n---", 4);
  if (end === -1) return { metadata: {}, body: content };

  const metadata: Record<string, string> = {};
  for (const line of content.slice(4, end).split("\n")) {
    const separator = line.indexOf(":");
    if (separator > 0) {
      metadata[line.slice(0, separator).trim()] = line
        .slice(separator + 1)
        .trim()
        .replace(/^['"]|['"]$/g, "");
    }
  }
  return { metadata, body: content.slice(end + 4).replace(/^\n/, "") };
}

export const ALL_DOCS: DocPage[] = Object.entries(rawModules)
  .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
  .map(([filePath, content]) => {
    const sourcePath = filePath.startsWith("../../../docs/")
      ? filePath.slice("../../../docs/".length)
      : filePath.replace(/^\.\.\/\.\.\/\.\.\//, "");
    const relative = sourcePath.replace(/\.md$/, "");
    const parts = relative.split("/");
    const rootPage = ROOT_PAGES[sourcePath];
    const section = parts.length > 1 ? formatLabel(parts[0]) : "Reference";
    const fileSlug = parts[parts.length - 1];
    const { metadata, body } = parseFrontmatter(content);
    const headingMatch = body.match(/^#\s+(.+)$/m);
    const title =
      rootPage?.title ??
      metadata.title ??
      (headingMatch ? headingMatch[1].trim() : formatLabel(fileSlug));
    const slug =
      rootPage?.slug ??
      metadata.slug ??
      relative
        .split("/")
        .map((part) => part.replace(/^\d+-/, "").replace(/[\s_]+/g, "-").toLowerCase())
        .join("/");

    return {
      id: relative,
      sourcePath,
      slug,
      section: rootPage?.section ?? metadata.section ?? section,
      title,
      content: body,
      order: rootPage?.order ?? (Number.parseInt(metadata.order ?? "", 10) || 0),
    };
  })
  .sort((a, b) => {
    const sa = SECTION_ORDER[a.section] ?? 99;
    const sb = SECTION_ORDER[b.section] ?? 99;
    if (sa !== sb) return sa - sb;
    if (a.section !== b.section) return a.section.localeCompare(b.section);
    return a.order - b.order || a.title.localeCompare(b.title);
  });

export function resolveDocHref(
  docs: DocPage[],
  currentDoc: DocPage,
  href: string,
): string | null {
  if (href.startsWith("/docs/")) return href;
  if (!href.startsWith("./") && !href.startsWith("../")) return null;

  const sourceParts = currentDoc.sourcePath.split("/");
  sourceParts.pop();
  const hash = href.includes("#") ? href.slice(href.indexOf("#")) : "";
  const relativeParts = href.replace(/(?:\.md)?(?:#.*)?$/, "").split("/");

  for (const part of relativeParts) {
    if (part === "..") sourceParts.pop();
    else if (part !== "." && part !== "") sourceParts.push(part);
  }

  const targetSource = `${sourceParts.join("/")}.md`;
  const target =
    docs.find((doc) => doc.sourcePath === targetSource) ??
    docs.find((doc) => doc.sourcePath === targetSource.replace(/^docs\//, ""));
  return target ? `/docs/${target.slug}/${hash}` : null;
}

export function searchDocs(docs: DocPage[], rawQuery: string): DocPage[] {
  const terms = rawQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return docs;

  return docs
    .map((doc) => {
      const title = doc.title.toLowerCase();
      const section = doc.section.toLowerCase();
      const slug = doc.slug.toLowerCase();
      const content = doc.content.replace(/[#*_`[\](){}>]/g, " ").toLowerCase();

      if (!terms.every((t) => `${title} ${section} ${slug} ${content}`.includes(t))) {
        return null;
      }

      let score = 0;
      for (const t of terms) {
        if (title === t) score += 100;
        if (title.startsWith(t)) score += 60;
        if (title.includes(t)) score += 40;
        if (section.includes(t)) score += 20;
        if (slug.includes(t)) score += 20;
        if (content.includes(t)) score += 10;
      }
      return { doc, score };
    })
    .filter((r): r is { doc: DocPage; score: number } => r !== null)
    .sort((a, b) => b.score - a.score || a.doc.title.localeCompare(b.doc.title))
    .map(({ doc }) => doc);
}

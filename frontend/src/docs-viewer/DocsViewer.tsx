import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FileTextIcon,
  SearchIcon,
  MoonIcon,
  SunIcon,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Logo } from "@/components/Logo";
import { cn } from "@/lib/utils";
import { DocMarkdown } from "./DocMarkdown";
import { ALL_DOCS, resolveDocHref, searchDocs } from "./loadDocs";
import type { DocPage } from "./types";
import { useTheme } from "@/hooks/useTheme";

function docPath(doc: DocPage): string {
  return `/docs/${doc.slug}/`;
}

export function DocsViewer({
  isAuthed,
  standalone = false,
}: {
  isAuthed: boolean;
  standalone?: boolean;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const { theme, toggle: toggleTheme } = useTheme();

  const routeSlug = decodeURIComponent(
    location.pathname.replace(/^\/docs\/?/, "").replace(/\/$/, ""),
  );
  const activeId =
    ALL_DOCS.find((doc) => doc.slug === routeSlug)?.id ??
    ALL_DOCS.find((doc) => doc.id === routeSlug)?.id ??
    ALL_DOCS[0]?.id ??
    "";

  useEffect(() => {
    if (ALL_DOCS.length && !routeSlug) {
      navigate(docPath(ALL_DOCS[0]), { replace: true });
    }
  }, [navigate, routeSlug]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape" && document.activeElement === searchRef.current) {
        setQuery("");
        searchRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const filteredDocs = useMemo(() => searchDocs(ALL_DOCS, query), [query]);

  const groupedDocs = useMemo(() => {
    const map = new Map<string, DocPage[]>();
    for (const doc of ALL_DOCS) {
      const list = map.get(doc.section) ?? [];
      list.push(doc);
      map.set(doc.section, list);
    }
    return [...map.entries()];
  }, []);

  const currentIndex = ALL_DOCS.findIndex((d) => d.id === activeId);
  const currentDoc = currentIndex >= 0 ? ALL_DOCS[currentIndex] : ALL_DOCS[0];
  const prevDoc = currentIndex > 0 ? ALL_DOCS[currentIndex - 1] : null;
  const nextDoc =
    currentIndex >= 0 && currentIndex < ALL_DOCS.length - 1
      ? ALL_DOCS[currentIndex + 1]
      : null;

  useEffect(() => {
    if (!currentDoc) return;
    document.title = `${currentDoc.title} · Sibita Documentation`;
  }, [currentDoc]);

  const openDoc = (doc: DocPage) => {
    setQuery("");
    navigate(docPath(doc));
    window.scrollTo({ top: 0 });
  };

  const handleInternalLink = (href: string) => {
    if (!currentDoc) return;
    const target = resolveDocHref(ALL_DOCS, currentDoc, href) ?? href;
    const [path, hash] = target.split("#");
    navigate(path);
    if (hash) {
      window.setTimeout(
        () => document.getElementById(hash)?.scrollIntoView({ behavior: "smooth" }),
        50,
      );
    } else {
      window.scrollTo({ top: 0 });
    }
  };

  const resolveInternalHref = (href: string) => {
    if (!currentDoc) return href;
    const target = resolveDocHref(ALL_DOCS, currentDoc, href);
    if (!target) return href;
    return `${import.meta.env.BASE_URL}${target.replace(/^\/+/, "")}`;
  };

  if (!currentDoc) {
    return (
      <div className="p-8 text-sm text-muted-foreground">
        No Markdown files found under <code>docs/</code>.
      </div>
    );
  }

  return (
    <div className="grid min-h-screen grid-cols-1 bg-background text-foreground md:grid-cols-[270px_minmax(0,1fr)]">
      <aside className="flex flex-col border-b border-border bg-sidebar px-5 py-5 md:sticky md:top-0 md:h-screen md:overflow-y-auto md:border-r md:border-b-0">
        <div className="mb-5 flex items-center gap-2">
          <Logo className="size-6" />
          <span className="text-sm font-bold tracking-tight text-foreground">
            Sibita Docs
          </span>
          <span className="ml-auto rounded-full border border-border bg-card px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
            {ALL_DOCS.length}
          </span>
        </div>

        <div className="relative mb-5">
          <SearchIcon
            className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground"
            aria-hidden
          />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && filteredDocs[0]) {
                openDoc(filteredDocs[0]);
              }
            }}
            placeholder="Search docs…"
            aria-label="Search docs"
            className="h-8 w-full rounded-md border border-input bg-card pr-10 pl-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
          />
          <kbd className="pointer-events-none absolute top-1.5 right-2 rounded border border-border bg-secondary px-1 py-0.5 font-mono text-[9px] text-muted-foreground">
            ⌘K
          </kbd>
        </div>

        <nav aria-label="Documentation" className="flex-1 space-y-5">
          {groupedDocs.length === 0 ? (
            <p className="px-2 text-xs text-muted-foreground">No matching pages.</p>
          ) : (
            groupedDocs.map(([section, docs]) => (
              <div key={section}>
                <p className="mb-1.5 px-2 font-mono text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  {section}
                </p>
                <ul className="space-y-0.5">
                  {docs.map((doc) => (
                    <li key={doc.id}>
                      <Link
                        to={docPath(doc)}
                        onClick={() => {
                          setQuery("");
                          window.scrollTo({ top: 0 });
                        }}
                        className={cn(
                          "block w-full rounded-md px-2.5 py-1.5 text-left text-xs transition-colors",
                          doc.id === currentDoc.id
                            ? "bg-primary/12 font-semibold text-primary"
                            : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                        )}
                      >
                        {doc.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </nav>

        <div className="mt-6 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-3">
            {!standalone ? (
              <Link
                to="/tickets"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                <ArrowLeftIcon className="size-3.5" aria-hidden />
                {isAuthed ? "Back to workspace" : "Sign in to workspace"}
              </Link>
            ) : (
              <a
                href="https://github.com/sureshbabudj/sibita"
                target="_blank"
                rel="noreferrer"
                className="text-xs font-medium text-primary hover:underline"
              >
                GitHub repository
              </a>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex size-8 items-center justify-center rounded-md border border-border bg-card text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >
              {theme === "dark" ? (
                <SunIcon className="size-4" aria-hidden />
              ) : (
                <MoonIcon className="size-4" aria-hidden />
              )}
            </button>
          </div>
        </div>
      </aside>

      <main className="mx-auto w-full max-w-4xl px-6 py-10 md:px-12 md:py-14">
        <p className="mb-2 font-mono text-[11px] font-semibold tracking-[0.16em] text-primary uppercase">
          {currentDoc.section}
        </p>

        {query.trim() ? (
          <section aria-label="Documentation search results">
            <div className="mb-6 flex items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-foreground">
                  Search results
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  {filteredDocs.length} {filteredDocs.length === 1 ? "page" : "pages"} matching
                  {" "}
                  <span className="font-medium text-foreground">“{query.trim()}”</span>
                </p>
              </div>
            </div>

            {filteredDocs.length === 0 ? (
              <div className="rounded-xl border border-border bg-card px-6 py-10 text-center">
                <SearchIcon className="mx-auto mb-3 size-5 text-muted-foreground" aria-hidden />
                <p className="font-medium text-foreground">No matching pages</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Try a title, section, or shorter keyword.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredDocs.map((doc) => (
                  <Link
                    key={doc.id}
                    to={docPath(doc)}
                    onClick={() => {
                      setQuery("");
                      window.scrollTo({ top: 0 });
                    }}
                    className="block w-full rounded-xl border border-border bg-card p-5 text-left transition-colors hover:border-primary/40 hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <div className="mb-2 flex items-center gap-2">
                      <FileTextIcon className="size-4 shrink-0 text-primary" aria-hidden />
                      <span className="font-mono text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                        {doc.section}
                      </span>
                    </div>
                    <h2 className="text-base font-semibold text-foreground">
                      <HighlightedText text={doc.title} query={query} />
                    </h2>
                    <p className="mt-2 line-clamp-3 text-sm leading-6 text-muted-foreground">
                      <HighlightedText
                        text={getSearchSnippet(doc.content, query)}
                        query={query}
                      />
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </section>
        ) : (
          <article>
            <DocMarkdown
              content={currentDoc.content}
              onInternalLink={handleInternalLink}
              resolveInternalHref={resolveInternalHref}
            />
          </article>
        )}

        {!query.trim() && (
        <div className="mt-12 flex items-stretch justify-between gap-4 border-t border-border pt-6">
          {prevDoc ? (
            <Link
              to={docPath(prevDoc)}
              onClick={() => window.scrollTo({ top: 0 })}
              className="flex max-w-[48%] items-center gap-2 rounded-lg border border-transparent px-2 py-2 text-left text-xs transition-colors hover:border-border hover:bg-card"
            >
              <ChevronLeftIcon className="size-4 shrink-0 text-primary" aria-hidden />
              <div>
                <div className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                  Previous
                </div>
                <div className="mt-0.5 font-semibold text-foreground">
                  {prevDoc.title}
                </div>
              </div>
            </Link>
          ) : (
            <span />
          )}

          {nextDoc ? (
            <Link
              to={docPath(nextDoc)}
              onClick={() => window.scrollTo({ top: 0 })}
              className="flex max-w-[48%] items-center justify-end gap-2 rounded-lg border border-transparent px-2 py-2 text-right text-xs transition-colors hover:border-border hover:bg-card"
            >
              <div>
                <div className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                  Next
                </div>
                <div className="mt-0.5 font-semibold text-foreground">
                  {nextDoc.title}
                </div>
              </div>
              <ChevronRightIcon className="size-4 shrink-0 text-primary" aria-hidden />
            </Link>
          ) : (
            <span />
          )}
        </div>
        )}
        <footer className="mt-10 border-t border-border pt-6 text-center text-xs text-muted-foreground">
          Crafted by{" "}
          <a
            href="https://sureshbabudj.blogspot.com/"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-primary hover:underline"
          >
            Suresh
          </a>
        </footer>
      </main>
    </div>
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const terms = [...new Set(
    query.trim().toLowerCase().split(/\s+/).filter(Boolean),
  )].sort((a, b) => b.length - a.length);

  if (terms.length === 0) return <>{text}</>;

  const pattern = new RegExp(`(${terms.map(escapeRegex).join("|")})`, "gi");
  const parts = text.split(pattern);
  return (
    <>
      {parts.map((part, index) =>
        terms.some((term) => part.toLowerCase() === term) ? (
          <mark
            key={index}
            className="rounded-[2px] bg-yellow-300/75 px-0.5 text-inherit dark:bg-yellow-500/35"
          >
            {part}
          </mark>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}

function getSearchSnippet(content: string, query: string): string {
  const plain = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_`[\](){}>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!plain) return "No text preview available.";

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const lower = plain.toLowerCase();
  const matchIndex = terms.reduce((first, term) => {
    const found = lower.indexOf(term);
    return first < 0 ? found : found >= 0 && found < first ? found : first;
  }, -1);

  if (matchIndex < 0) {
    return `${plain.slice(0, 220)}${plain.length > 220 ? "…" : ""}`;
  }

  const start = Math.max(0, matchIndex - 90);
  const end = Math.min(plain.length, matchIndex + 230);
  return `${start > 0 ? "…" : ""}${plain.slice(start, end)}${end < plain.length ? "…" : ""}`;
}

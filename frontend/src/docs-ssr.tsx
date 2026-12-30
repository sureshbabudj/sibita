import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { DocsViewer } from "@/docs-viewer/DocsViewer";
import { ALL_DOCS } from "@/docs-viewer/loadDocs";

const DEFAULT_TITLE = "Sibita Documentation";

function pageTitle(title?: string): string {
  return title ? `${title} · ${DEFAULT_TITLE}` : DEFAULT_TITLE;
}

const firstDoc = ALL_DOCS[0];

export const pages = [
  { path: "/", title: pageTitle(firstDoc?.title) },
  { path: "/docs/", title: pageTitle(firstDoc?.title) },
  ...ALL_DOCS.map((doc) => ({
    path: `/docs/${doc.slug}/`,
    title: pageTitle(doc.title),
  })),
];

export function render(path: string): string {
  const basename = import.meta.env.BASE_URL;
  const initialEntry = `${basename}${path.replace(/^\/+/, "")}`;

  return renderToString(
    <StrictMode>
      <MemoryRouter basename={basename} initialEntries={[initialEntry]}>
        <DocsViewer isAuthed={false} standalone />
      </MemoryRouter>
    </StrictMode>,
  );
}

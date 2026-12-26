import { DocsViewer } from "@/docs-viewer/DocsViewer";

export default function DocsPage({ isAuthed }: { isAuthed: boolean }) {
  return <DocsViewer isAuthed={isAuthed} />;
}

import { useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

/**
 * Displays a Mermaid diagram that was pre-rendered to SVG at build time by
 * `vite-plugin-mermaid-svg.ts` using Pele. No diagram renderer ships to the client.
 */
export function MermaidDiagram({ svg }: { svg: string }) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <figure className="pele-diagram my-6 overflow-x-auto rounded-xl border border-border bg-card p-4 shadow-2xs">
        <button
          type="button"
          className="block w-full cursor-zoom-in rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          onClick={() => setOpen(true)}
          aria-label="Open diagram"
        >
          <div
            className="[&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </button>
      </figure>
      <DialogContent className="pele-diagram max-w-[calc(100vw-2rem)] overflow-auto bg-card p-4 sm:p-6">
        <DialogTitle className="mb-4 text-foreground">Diagram</DialogTitle>
        <div
          className="[&_svg]:mx-auto [&_svg]:h-auto [&_svg]:w-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </DialogContent>
    </Dialog>
  );
}

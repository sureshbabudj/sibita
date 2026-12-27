/**
 * Zero-dependency, theme-aware SVG renderer for Mermaid `flowchart`, `graph`, and `erDiagram` blocks
 * (supports LR/TB/TD directions, labeled edges, box/rounded/cylinder nodes, subgraphs, and ER relationships).
 * Keeps total docs compressed size well under the 0.5 MB cap without bundling mermaid.js (~1.1 MB gzip).
 * Falls back cleanly to a formatted <pre> block for unsupported Mermaid syntax.
 */

import { cloneElement, useState, type ReactElement, type SVGProps } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

type NodeShape = "rect" | "round" | "cylinder";

interface FlowNode {
  id: string;
  label: string;
  shape: NodeShape;
  subgraphId?: string;
}

interface FlowEdge {
  from: string;
  to: string;
  label?: string;
}

interface Subgraph {
  id: string;
  title: string;
  direction: "LR" | "TB";
  nodeIds: string[];
}

interface ParsedFlow {
  direction: "LR" | "TB";
  nodes: FlowNode[];
  edges: FlowEdge[];
  subgraphs: Subgraph[];
}

interface SequenceParticipant {
  id: string;
  label: string;
}

interface SequenceMessage {
  from: string;
  to: string;
  label: string;
  dashed: boolean;
}

interface ParsedSequence {
  participants: SequenceParticipant[];
  messages: SequenceMessage[];
}

const NODE_W = 164;
const NODE_H = 54;
const GAP_X = 48;
const GAP_Y = 42;
const PAD = 24;
const SG_PAD_X = 20;
const SG_PAD_TOP = 34;
const SG_PAD_BOT = 18;

function cleanLabel(raw: string): string {
  return raw.trim().replace(/^["']|["']$/g, "");
}

function splitLines(label: string): string[] {
  return label
    .split(/<br\s*\/?>|\n/i)
    .map((l) => l.trim())
    .filter(Boolean);
}

function parseNodeToken(token: string): FlowNode | null {
  const t = token.trim();
  if (!t) return null;

  let m = t.match(/^([A-Za-z0-9_-]+)\[\((.+)\)\]$/);
  if (m) return { id: m[1], label: cleanLabel(m[2]), shape: "cylinder" };

  m = t.match(/^([A-Za-z0-9_-]+)\[(.+)\]$/);
  if (m) return { id: m[1], label: cleanLabel(m[2]), shape: "rect" };

  m = t.match(/^([A-Za-z0-9_-]+)\((.+)\)$/);
  if (m) return { id: m[1], label: cleanLabel(m[2]), shape: "round" };

  m = t.match(/^([A-Za-z0-9_-]+)$/);
  if (m) return { id: m[1], label: m[1], shape: "rect" };

  return null;
}

function parseFlowchart(source: string): ParsedFlow | null {
  const lines = source
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("%%"));

  if (lines.length === 0) return null;
  const header = lines[0].match(/^(?:flowchart|graph)\s+(LR|RL|TB|TD|BT)$/i);
  if (!header) return null;

  const dirRaw = header[1].toUpperCase();
  const direction: "LR" | "TB" = dirRaw === "LR" || dirRaw === "RL" ? "LR" : "TB";

  const nodeMap = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  const subgraphs: Subgraph[] = [];
  let activeSubgraph: Subgraph | null = null;

  const upsertNode = (raw: string, subgraphId?: string): string | null => {
    const parsed = parseNodeToken(raw);
    if (!parsed) return null;
    const existing = nodeMap.get(parsed.id);
    if (existing) {
      if (parsed.label !== parsed.id) existing.label = parsed.label;
      if (parsed.shape !== "rect") existing.shape = parsed.shape;
      if (subgraphId && !existing.subgraphId) existing.subgraphId = subgraphId;
    } else {
      nodeMap.set(parsed.id, { ...parsed, subgraphId });
    }
    if (subgraphId && activeSubgraph && !activeSubgraph.nodeIds.includes(parsed.id)) {
      activeSubgraph.nodeIds.push(parsed.id);
    }
    return parsed.id;
  };

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];

    if (line === "end") {
      activeSubgraph = null;
      continue;
    }

    const sgMatch = line.match(/^subgraph\s+([A-Za-z0-9_-]+)(?:\[(.+)\])?$/i);
    if (sgMatch) {
      const sg: Subgraph = {
        id: sgMatch[1],
        title: sgMatch[2] ? cleanLabel(sgMatch[2]) : sgMatch[1],
        direction,
        nodeIds: [],
      };
      subgraphs.push(sg);
      activeSubgraph = sg;
      continue;
    }

    const dirMatch = line.match(/^direction\s+(LR|RL|TB|TD|BT)$/i);
    if (dirMatch && activeSubgraph) {
      const d = dirMatch[1].toUpperCase();
      activeSubgraph.direction = d === "LR" || d === "RL" ? "LR" : "TB";
      continue;
    }

    // Edge with optional label: A -->|"label"| B  or  A --> B
    const edgeMatch = line.match(/^(.+?)\s*-->\s*(?:\|([^|]+)\|\s*)?(.+)$/);
    if (edgeMatch) {
      const fromId = upsertNode(edgeMatch[1], activeSubgraph?.id);
      const toId = upsertNode(edgeMatch[3], activeSubgraph?.id);
      if (fromId && toId) {
        edges.push({
          from: fromId,
          to: toId,
          label: edgeMatch[2] ? cleanLabel(edgeMatch[2]) : undefined,
        });
      }
      continue;
    }

    // Standalone node declaration
    upsertNode(line, activeSubgraph?.id);
  }

  if (nodeMap.size === 0) return null;
  const sgIds = new Set(subgraphs.map((s) => s.id));
  const nodes = [...nodeMap.values()].filter((n) => !sgIds.has(n.id));
  return { direction, nodes, edges, subgraphs };
}

function parseErDiagram(source: string): ParsedFlow | null {
  const lines = source
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("%%"));

  if (lines.length === 0 || !/^erDiagram$/i.test(lines[0])) return null;

  const nodeMap = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];

  const upsertNode = (id: string) => {
    if (!nodeMap.has(id)) {
      nodeMap.set(id, { id, label: id, shape: "rect" });
    }
  };

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line === "{" || line === "}" || line.endsWith("{")) continue;

    const relation = line.match(
      /^([A-Za-z0-9_-]+)\s+([|o}{-]+)\s+([A-Za-z0-9_-]+)\s*(?::\s*(.*))?$/,
    );
    if (!relation || !relation[2].includes("--")) continue;

    const [, from, relationToken, to, relationshipLabel] = relation;
    upsertNode(from);
    upsertNode(to);

    const cardinals = relationToken.split("--");
    const detail = [
      cardinals[0] ? `${cardinals[0]} side` : "",
      relationshipLabel?.trim() ?? "",
      cardinals[1] ? `${cardinals[1]} side` : "",
    ]
      .filter(Boolean)
      .join(" · ");

    edges.push({
      from,
      to,
      label: detail || undefined,
    });
  }

  if (nodeMap.size === 0) return null;
  return {
    direction: "LR",
    nodes: [...nodeMap.values()],
    edges,
    subgraphs: [],
  };
}

function parseSequenceDiagram(source: string): ParsedSequence | null {
  const lines = source
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("%%"));

  if (lines.length === 0 || !/^sequenceDiagram$/i.test(lines[0])) return null;

  const participants: SequenceParticipant[] = [];
  const participantIds = new Map<string, string>();

  const addParticipant = (id: string, label: string = id) => {
    if (!participantIds.has(id)) {
      participantIds.set(id, label);
      participants.push({ id, label });
    }
  };

  const messages: SequenceMessage[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];

    const participant = line.match(/^participant\s+([A-Za-z0-9_-]+)(?:\s+as\s+(.+))?$/i);
    if (participant) {
      addParticipant(participant[1], participant[2]?.trim() ?? participant[1]);
      continue;
    }

    const actor = line.match(/^actor\s+([A-Za-z0-9_-]+)(?:\s+as\s+(.+))?$/i);
    if (actor) {
      addParticipant(actor[1], actor[2]?.trim() ?? actor[1]);
      continue;
    }

    const message = line.match(
      /^([A-Za-z0-9_-]+)\s*(-->>|->>|-->|->)\s*([A-Za-z0-9_-]+)\s*:\s*(.+)$/,
    );
    if (message) {
      const [, from, arrow, to, label] = message;
      addParticipant(from);
      addParticipant(to);
      messages.push({
        from,
        to,
        label: label.trim(),
        dashed: arrow.startsWith("--"),
      });
    }
  }

  if (participants.length === 0) return null;
  return { participants, messages };
}

interface PlacedNode {
  node: FlowNode;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PlacedBox {
  id: string;
  title?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  isSubgraph: boolean;
}

function layoutRank(
  ids: string[],
  edges: FlowEdge[],
): Map<string, number> {
  const idSet = new Set(ids);
  const rank = new Map<string, number>();
  for (const id of ids) rank.set(id, 0);

  // Longest-path relaxation bounded to prevent cycles.
  for (let pass = 0; pass < ids.length; pass++) {
    let changed = false;
    for (const e of edges) {
      if (!idSet.has(e.from) || !idSet.has(e.to)) continue;
      const next = (rank.get(e.from) ?? 0) + 1;
      if (next > (rank.get(e.to) ?? 0)) {
        rank.set(e.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return rank;
}

function measureNode(node: FlowNode): { w: number; h: number } {
  const lines = splitLines(node.label);
  const maxChars = Math.max(8, ...lines.map((l) => l.length));
  const w = Math.max(NODE_W, Math.min(240, maxChars * 7.2 + 28));
  const h = Math.max(NODE_H, lines.length * 16 + (node.shape === "cylinder" ? 30 : 22));
  return { w, h };
}

function computeLayout(flow: ParsedFlow) {
  const placedNodes = new Map<string, PlacedNode>();
  const boxes: PlacedBox[] = [];
  const sgMap = new Map(flow.subgraphs.map((s) => [s.id, s]));
  const nodeToSg = new Map(flow.nodes.map((n) => [n.id, n.subgraphId]));

  // Group top-level items: standalone nodes + subgraphs treated as single super-nodes.
  const topIds: string[] = [];
  const topSizes = new Map<string, { w: number; h: number }>();
  const sgInner = new Map<string, { nodes: Map<string, PlacedNode>; w: number; h: number }>();

  for (const sg of flow.subgraphs) {
    const innerNodes = sg.nodeIds
      .map((id) => flow.nodes.find((n) => n.id === id))
      .filter((n): n is FlowNode => Boolean(n));
    const ranks = layoutRank(sg.nodeIds, flow.edges);
    const cols = new Map<number, FlowNode[]>();
    for (const n of innerNodes) {
      const r = ranks.get(n.id) ?? 0;
      const list = cols.get(r) ?? [];
      list.push(n);
      cols.set(r, list);
    }
    // If all nodes have rank 0 (no internal edges), lay them out in a clean 2-column grid.
    const allZero = cols.size === 1 && innerNodes.length > 2;
    const localPlaced = new Map<string, PlacedNode>();
    let maxW = 0;
    let maxH = 0;

    if (allZero) {
      const perRow = 2;
      let y = SG_PAD_TOP;
      for (let i = 0; i < innerNodes.length; i += perRow) {
        const row = innerNodes.slice(i, i + perRow);
        let x = SG_PAD_X;
        let rowH = 0;
        for (const n of row) {
          const { w, h } = measureNode(n);
          localPlaced.set(n.id, { node: n, x, y, w, h });
          x += w + 24;
          rowH = Math.max(rowH, h);
          maxW = Math.max(maxW, x - 24);
        }
        y += rowH + 24;
        maxH = Math.max(maxH, y - 24);
      }
    } else {
      const sortedRanks = [...cols.keys()].sort((a, b) => a - b);
      const colWidths = sortedRanks.map((r) =>
        Math.max(...(cols.get(r) ?? []).map((n) => measureNode(n).w)),
      );
      const rowHeights = sortedRanks.map((r) =>
        Math.max(...(cols.get(r) ?? []).map((n) => measureNode(n).h)),
      );

      if (sg.direction === "TB") {
        let y = SG_PAD_TOP;
        const maxRowW = Math.max(
          ...sortedRanks.map((r) => {
            const items = cols.get(r) ?? [];
            return items.reduce((s, n) => s + measureNode(n).w, 0) + Math.max(0, items.length - 1) * 24;
          }),
        );
        maxW = SG_PAD_X + maxRowW;
        sortedRanks.forEach((r, ri) => {
          const items = cols.get(r) ?? [];
          const rowW =
            items.reduce((s, n) => s + measureNode(n).w, 0) + Math.max(0, items.length - 1) * 24;
          let x = SG_PAD_X + (maxRowW - rowW) / 2;
          for (const n of items) {
            const { w, h } = measureNode(n);
            localPlaced.set(n.id, { node: n, x, y, w, h });
            x += w + 24;
          }
          y += rowHeights[ri] + GAP_Y;
          maxH = Math.max(maxH, y - GAP_Y);
        });
      } else {
        let x = SG_PAD_X;
        const maxColH = Math.max(
          ...sortedRanks.map((r) => {
            const items = cols.get(r) ?? [];
            return items.reduce((s, n) => s + measureNode(n).h, 0) + Math.max(0, items.length - 1) * 24;
          }),
        );
        maxH = SG_PAD_TOP + maxColH;
        sortedRanks.forEach((r, ri) => {
          const items = cols.get(r) ?? [];
          const colH =
            items.reduce((s, n) => s + measureNode(n).h, 0) + Math.max(0, items.length - 1) * 24;
          let y = SG_PAD_TOP + (maxColH - colH) / 2;
          for (const n of items) {
            const { w, h } = measureNode(n);
            localPlaced.set(n.id, { node: n, x, y, w, h });
            y += h + 24;
          }
          x += colWidths[ri] + GAP_X;
          maxW = Math.max(maxW, x - GAP_X);
        });
      }
    }

    const titleMinW = sg.title.length * 7.2 + SG_PAD_X * 2 + 12;
    const totalW = Math.max(maxW + SG_PAD_X, titleMinW);
    const totalH = maxH + SG_PAD_BOT;
    sgInner.set(sg.id, { nodes: localPlaced, w: totalW, h: totalH });
    topIds.push(sg.id);
    topSizes.set(sg.id, { w: totalW, h: totalH });
  }

  for (const n of flow.nodes) {
    if (n.subgraphId) continue;
    topIds.push(n.id);
    topSizes.set(n.id, measureNode(n));
  }

  const topEdges: FlowEdge[] = flow.edges.map((e) => ({
    from: nodeToSg.get(e.from) ?? e.from,
    to: nodeToSg.get(e.to) ?? e.to,
    label: e.label,
  }));

  const topRanks = layoutRank(topIds, topEdges);
  const layers = new Map<number, string[]>();
  for (const id of topIds) {
    const r = topRanks.get(id) ?? 0;
    const list = layers.get(r) ?? [];
    list.push(id);
    layers.set(r, list);
  }
  const sortedLayers = [...layers.keys()].sort((a, b) => a - b);

  let canvasW = 0;
  let canvasH = 0;
  const topPos = new Map<string, { x: number; y: number; w: number; h: number }>();

  // Add extra gap between layers when any crossing edge has a multiline label.
  const labelExtraGap = (fromLayer: number, toLayer: number) => {
    let extra = 0;
    for (const e of topEdges) {
      if (!e.label) continue;
      if (topRanks.get(e.from) === fromLayer && topRanks.get(e.to) === toLayer) {
        extra = Math.max(extra, splitLines(e.label).length * 14 + 28);
      }
    }
    return extra;
  };

  if (flow.direction === "TB") {
    const maxLayerW = Math.max(
      ...sortedLayers.map((r) => {
        const items = layers.get(r) ?? [];
        return (
          items.reduce((s, id) => s + (topSizes.get(id)?.w ?? NODE_W), 0) +
          Math.max(0, items.length - 1) * GAP_X
        );
      }),
    );
    let y = PAD;
    sortedLayers.forEach((r, idx) => {
      const items = layers.get(r) ?? [];
      const layerW =
        items.reduce((s, id) => s + (topSizes.get(id)?.w ?? NODE_W), 0) +
        Math.max(0, items.length - 1) * GAP_X;
      let x = PAD + (maxLayerW - layerW) / 2;
      let maxH = 0;
      for (const id of items) {
        const sz = topSizes.get(id) ?? { w: NODE_W, h: NODE_H };
        topPos.set(id, { x, y, w: sz.w, h: sz.h });
        x += sz.w + GAP_X;
        maxH = Math.max(maxH, sz.h);
      }
      const nextR = sortedLayers[idx + 1];
      const gap = nextR !== undefined ? Math.max(GAP_Y + 12, labelExtraGap(r, nextR)) : 0;
      y += maxH + gap;
      canvasH = Math.max(canvasH, y);
    });
    canvasW = maxLayerW + PAD * 2;
    canvasH += PAD;
  } else {
    const maxLayerH = Math.max(
      ...sortedLayers.map((r) => {
        const items = layers.get(r) ?? [];
        return (
          items.reduce((s, id) => s + (topSizes.get(id)?.h ?? NODE_H), 0) +
          Math.max(0, items.length - 1) * 24
        );
      }),
    );
    let x = PAD;
    for (const r of sortedLayers) {
      const items = layers.get(r) ?? [];
      const layerH =
        items.reduce((s, id) => s + (topSizes.get(id)?.h ?? NODE_H), 0) +
        Math.max(0, items.length - 1) * 24;
      let y = PAD + (maxLayerH - layerH) / 2;
      let maxW = 0;
      for (const id of items) {
        const sz = topSizes.get(id) ?? { w: NODE_W, h: NODE_H };
        topPos.set(id, { x, y, w: sz.w, h: sz.h });
        y += sz.h + 24;
        maxW = Math.max(maxW, sz.w);
      }
      x += maxW + GAP_X;
      canvasW = Math.max(canvasW, x - GAP_X);
    }
    canvasW += PAD;
    canvasH = maxLayerH + PAD * 2;
  }

  // Ensure inner nodes never sit off-center when subgraph width expanded for its title.
  for (const id of topIds) {
    const pos = topPos.get(id);
    if (!pos) continue;
    const sg = sgMap.get(id);
    if (sg) {
      boxes.push({ id: sg.id, title: sg.title, ...pos, isSubgraph: true });
      const inner = sgInner.get(sg.id);
      if (inner) {
        let minX = Infinity;
        let maxX = -Infinity;
        for (const pn of inner.nodes.values()) {
          minX = Math.min(minX, pn.x);
          maxX = Math.max(maxX, pn.x + pn.w);
        }
        const contentW = maxX > minX ? maxX - minX : 0;
        const offsetX =
          contentW > 0 ? Math.max(0, (pos.w - contentW) / 2 - minX) : 0;
        for (const [nid, pn] of inner.nodes) {
          placedNodes.set(nid, {
            ...pn,
            x: pos.x + pn.x + offsetX,
            y: pos.y + pn.y,
          });
        }
      }
    } else {
      const node = flow.nodes.find((n) => n.id === id);
      if (node) placedNodes.set(id, { node, ...pos });
    }
  }

  return { placedNodes, boxes, width: canvasW, height: canvasH, sgPos: topPos };
}

export function MermaidDiagram({ chart }: { chart: string }) {
  const [open, setOpen] = useState(false);
  const firstLine = chart.trimStart().split("\n")[0]?.trim() ?? "";
  if (/^sequenceDiagram$/i.test(firstLine)) {
    const sequence = parseSequenceDiagram(chart);
    if (!sequence) {
      return (
        <pre className="my-4 overflow-x-auto rounded-lg border border-border bg-secondary/70 p-4 font-mono text-xs leading-6 text-foreground">
          <code>{chart}</code>
        </pre>
      );
    }

    const participantW = 120;
    const participantGap = 170;
    const left = 70;
    const top = 28;
    const bottomPadding = 54;
    const messageGap = 58;
    const width =
      left * 2 +
      participantW +
      Math.max(0, sequence.participants.length - 1) * participantGap;
    const height =
      top + 70 + sequence.messages.length * messageGap + bottomPadding;
    const xFor = (id: string) => {
      const index = sequence.participants.findIndex((participant) => participant.id === id);
      return left + participantW / 2 + index * participantGap;
    };
    const markerId = `sequence-arrow-${Math.abs(hashStr(chart))}`;

    const svgElement: ReactElement<SVGProps<SVGSVGElement>> = (
      <svg
          role="img"
          aria-label="Sequence diagram"
          viewBox={`0 0 ${width} ${height}`}
          className="mx-auto h-auto max-w-full"
          style={{ minWidth: Math.min(width, 520) }}
        >
          <defs>
            <marker
              id={markerId}
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--primary)" />
            </marker>
          </defs>

          {sequence.participants.map((participant) => {
            const x = xFor(participant.id);
            return (
              <g key={participant.id}>
                <rect
                  x={x - participantW / 2}
                  y={top}
                  width={participantW}
                  height={42}
                  rx={8}
                  fill="var(--card)"
                  stroke="var(--border)"
                  strokeWidth={1.4}
                />
                <text
                  x={x}
                  y={top + 26}
                  textAnchor="middle"
                  fill="var(--foreground)"
                  fontSize={12}
                  fontWeight={600}
                  fontFamily="var(--font-sans)"
                >
                  {participant.label}
                </text>
                <line
                  x1={x}
                  y1={top + 42}
                  x2={x}
                  y2={height - bottomPadding}
                  stroke="var(--border)"
                  strokeWidth={1}
                  strokeDasharray="5 5"
                />
              </g>
            );
          })}

          {sequence.messages.map((message, index) => {
            const y = top + 42 + 38 + index * messageGap;
            const x1 = xFor(message.from);
            const x2 = xFor(message.to);
            const mid = (x1 + x2) / 2;
            return (
              <g key={`${message.from}-${message.to}-${index}`}>
                <line
                  x1={x1}
                  y1={y}
                  x2={x2}
                  y2={y}
                  stroke="var(--primary)"
                  strokeWidth={1.5}
                  strokeOpacity={0.85}
                  strokeDasharray={message.dashed ? "7 5" : undefined}
                  markerEnd={`url(#${markerId})`}
                />
                <text
                  x={mid}
                  y={y - 9}
                  textAnchor="middle"
                  fill="var(--muted-foreground)"
                  fontSize={10.5}
                  fontFamily="var(--font-mono)"
                >
                  {message.label}
                </text>
              </g>
            );
          })}
      </svg>
    );

    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <figure className="my-6 overflow-x-auto rounded-xl border border-border bg-card p-4 shadow-2xs">
          <button
            type="button"
            className="block w-full cursor-zoom-in rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            onClick={() => setOpen(true)}
            aria-label="Open sequence diagram"
          >
            {svgElement}
          </button>
        </figure>
        <DialogContent className="max-w-[calc(100vw-2rem)] overflow-auto bg-card p-4 sm:p-6">
          <DialogTitle className="mb-4 text-foreground">Sequence diagram</DialogTitle>
          {cloneElement(svgElement, {
            className: "mx-auto h-auto w-full",
            style: { minWidth: 720 },
          })}
        </DialogContent>
      </Dialog>
    );
  }

  const flow = firstLine.toLowerCase().startsWith("erdiagram")
    ? parseErDiagram(chart)
    : parseFlowchart(chart);
  if (!flow) {
    return (
      <pre className="my-4 overflow-x-auto rounded-lg border border-border bg-secondary/70 p-4 font-mono text-xs leading-6 text-foreground">
        <code>{chart}</code>
      </pre>
    );
  }

  const { placedNodes, boxes, width, height, sgPos } = computeLayout(flow);
  const markerId = `arrow-${Math.abs(hashStr(chart))}`;

  // Prefer outer subgraph box when an edge targets a subgraph id directly.
  const anchorFor = (id: string) =>
    sgPos.get(id) ?? placedNodes.get(id) ?? null;

  const svgElement: ReactElement<SVGProps<SVGSVGElement>> = (
    <svg
        role="img"
        aria-label="Architecture diagram"
        viewBox={`0 0 ${width} ${height}`}
        className="mx-auto h-auto max-w-full"
        style={{ minWidth: Math.min(width, 520) }}
      >
        <defs>
          <marker
            id={markerId}
            viewBox="0 0 10 10"
            refX="8.5"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--primary)" />
          </marker>
        </defs>

        {boxes.map((b) => (
          <g key={b.id}>
            <rect
              x={b.x}
              y={b.y}
              width={b.w}
              height={b.h}
              rx={12}
              fill="var(--secondary)"
              fillOpacity={0.45}
              stroke="var(--border)"
              strokeWidth={1.25}
              strokeDasharray="4 3"
            />
            {b.title && (
              <text
                x={b.x + 14}
                y={b.y + 20}
                fill="var(--muted-foreground)"
                fontSize={11}
                fontWeight={600}
                fontFamily="var(--font-sans)"
              >
                {b.title}
              </text>
            )}
          </g>
        ))}

        {flow.edges.map((e, i) => {
          const from = anchorFor(e.from);
          const to = anchorFor(e.to);
          if (!from || !to) return null;

          const dx = to.x + to.w / 2 - (from.x + from.w / 2);
          const dy = to.y + to.h / 2 - (from.y + from.h / 2);
          const vertical = Math.abs(dy) >= Math.abs(dx);

          let x1 = from.x + from.w / 2;
          let y1 = from.y + from.h / 2;
          let x2 = to.x + to.w / 2;
          let y2 = to.y + to.h / 2;

          if (vertical) {
            if (dy >= 0) {
              y1 = from.y + from.h;
              y2 = to.y - 2;
            } else {
              y1 = from.y;
              y2 = to.y + to.h + 2;
            }
          } else if (dx >= 0) {
            x1 = from.x + from.w;
            x2 = to.x - 2;
          } else {
            x1 = from.x;
            x2 = to.x + to.w + 2;
          }

          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const d = vertical
            ? `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`
            : `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;

          const labelLines = e.label ? splitLines(e.label) : [];
          const lw = labelLines.length
            ? Math.max(...labelLines.map((l) => l.length)) * 6.2 + 16
            : 0;
          const lh = labelLines.length * 13 + 8;

          return (
            <g key={i}>
              <path
                d={d}
                fill="none"
                stroke="var(--primary)"
                strokeWidth={1.5}
                strokeOpacity={0.75}
                markerEnd={`url(#${markerId})`}
              />
              {labelLines.length > 0 && (
                <g>
                  <rect
                    x={mx - lw / 2}
                    y={my - lh / 2}
                    width={lw}
                    height={lh}
                    rx={6}
                    fill="var(--card)"
                    stroke="var(--border)"
                    strokeWidth={1}
                  />
                  {labelLines.map((ln, li) => (
                    <text
                      key={li}
                      x={mx}
                      y={my - lh / 2 + 14 + li * 13}
                      textAnchor="middle"
                      fill="var(--muted-foreground)"
                      fontSize={10.5}
                      fontFamily="var(--font-mono)"
                    >
                      {ln}
                    </text>
                  ))}
                </g>
              )}
            </g>
          );
        })}

        {[...placedNodes.values()].map(({ node, x, y, w, h }) => {
          const lines = splitLines(node.label);
          const rx = node.shape === "round" ? h / 2 : 8;
          const textStartY =
            y + h / 2 - ((lines.length - 1) * 15) / 2 + (node.shape === "cylinder" ? 7 : 4);

          return (
            <g key={node.id}>
              {node.shape === "cylinder" ? (
                <>
                  <path
                    d={`M ${x} ${y + 9} V ${y + h - 9} A ${w / 2} 9 0 0 0 ${x + w} ${y + h - 9} V ${y + 9}`}
                    fill="var(--card)"
                    stroke="var(--border)"
                    strokeWidth={1.4}
                  />
                  <ellipse
                    cx={x + w / 2}
                    cy={y + 9}
                    rx={w / 2}
                    ry={9}
                    fill="var(--secondary)"
                    stroke="var(--border)"
                    strokeWidth={1.4}
                  />
                </>
              ) : (
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  rx={rx}
                  fill="var(--card)"
                  stroke="var(--border)"
                  strokeWidth={1.4}
                />
              )}
              {lines.map((line, idx) => (
                <text
                  key={idx}
                  x={x + w / 2}
                  y={textStartY + idx * 15}
                  textAnchor="middle"
                  fill="var(--foreground)"
                  fontSize={12}
                  fontWeight={500}
                  fontFamily="var(--font-sans)"
                >
                  {line}
                </text>
              ))}
            </g>
          );
        })}
    </svg>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <figure className="my-6 overflow-x-auto rounded-xl border border-border bg-card p-4 shadow-2xs">
        <button
          type="button"
          className="block w-full cursor-zoom-in rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          onClick={() => setOpen(true)}
          aria-label="Open architecture diagram"
        >
          {svgElement}
        </button>
      </figure>
      <DialogContent className="max-w-[calc(100vw-2rem)] overflow-auto bg-card p-4 sm:p-6">
        <DialogTitle className="mb-4 text-foreground">Architecture diagram</DialogTitle>
        {cloneElement(svgElement, {
          className: "mx-auto h-auto w-full",
          style: { minWidth: 720 },
        })}
      </DialogContent>
    </Dialog>
  );
}

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return h;
}

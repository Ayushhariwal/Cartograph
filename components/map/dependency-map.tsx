"use client";

import {
  BaseEdge,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  getViewportForBounds,
  useReactFlow,
  useStore,
  type Edge as FlowEdge,
  type EdgeProps,
  type EdgeTypes,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { useEffect, useMemo, useRef } from "react";
import type { Folding } from "@/lib/graph/fold";
import {
  categoryFocus,
  endpointKey,
  highlight as highlightFor,
  hoverEndpoint,
  type Selection,
} from "@/lib/graph/highlight";
import { buildView } from "@/lib/graph/view";
import { UNCLASSIFIED, type ModelRole } from "@/lib/roles";
import type { Edge, ParsedFile } from "@/lib/parser/types";
import { layout, type Box } from "./layout";
import { CategorySwatch } from "./swatch";
import {
  FoldedNodeView,
  MapActions,
  MapSelection,
  PanelNodeView,
  type FoldedNode,
  type PanelNode,
} from "./nodes";

const nodeTypes: NodeTypes = { folded: FoldedNodeView, panel: PanelNodeView };
const edgeTypes: EdgeTypes = { import: ImportEdge };
const FIT_PADDING = 0.06;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2;
/** Initial fit may enlarge a small graph a little, never to poster size. */
const INITIAL_MAX_ZOOM = 1.25;

/** What the map draws and what it reports back. State lives with the caller, so the detail pane can drive the same selection. */
export type MapControl = {
  files: ParsedFile[];
  edges: Edge[];
  /** Roles the model gave files convention left unclassified, for the category focus. */
  modelRoles: ReadonlyMap<string, ModelRole>;
  folding: Folding;
  /** Open groups and how far each has been scrolled. */
  open: ReadonlyMap<string, number>;
  selection: Selection;
  /** Whatever the pointer is over, here or in the pane. */
  hover: Selection;
  /** Changes whenever an open should refit the view to the new layout. */
  refit: number;
  /** The rail category (a role, or unclassified) left bright, or null for all of them. */
  category: string | null;
  onOpen: (id: string) => void;
  onClose: (id: string) => void;
  onSelectFile: (path: string) => void;
  onScroll: (id: string, offset: number) => void;
  onHover: (hover: Selection) => void;
  onDeselect: () => void;
};

export function DependencyMap(props: MapControl) {
  return (
    <ReactFlowProvider>
      <MapCanvas {...props} />
    </ReactFlowProvider>
  );
}

function MapCanvas({
  files,
  edges,
  modelRoles,
  folding,
  open,
  selection,
  hover,
  refit,
  category,
  onOpen,
  onClose,
  onSelectFile,
  onScroll,
  onHover,
  onDeselect,
}: MapControl) {
  const view = useMemo(() => buildView(files, edges, folding, open), [files, edges, folding, open]);
  const boxes = useMemo(() => layout(view.objects, view.edges), [view]);
  const lit = useMemo(() => highlightFor(view, edges, selection), [view, edges, selection]);
  const hovered = useMemo(() => hoverEndpoint(view, hover), [view, hover]);
  const railKeys = useMemo(
    () => new Map(files.map((f) => [f.path, f.role ?? modelRoles.get(f.path) ?? UNCLASSIFIED])),
    [files, modelRoles],
  );
  const focus = useMemo(() => categoryFocus(view, category, railKeys), [view, category, railKeys]);

  const nodes = useMemo(
    () =>
      view.objects.map((o): FoldedNode | PanelNode => {
        const box = boxes.get(o.id);
        if (!box) throw new Error(`No layout box for ${o.id}`);
        const base = { id: o.id, position: { x: box.x, y: box.y }, width: box.width, height: box.height };
        return o.kind === "folded" ? { ...base, type: "folded", data: o } : { ...base, type: "panel", data: o };
      }),
    [view, boxes],
  );

  const flowEdges = useMemo(
    () => {
      const dim: FlowEdge[] = [];
      const bright: FlowEdge[] = [];
      for (const e of view.edges) {
        // Direction only gets colour once there's a selection for it to be
        // relative to: green flows into it, amber flows out of it.
        const stroke = lit?.incoming.has(e.id) ? "var(--incoming)" : lit?.outgoing.has(e.id) ? "var(--outgoing)" : undefined;
        // Under a category, a line stays bright only when both of its ends do.
        const outOfFocus =
          focus !== null &&
          !(focus.endpoints.has(endpointKey(e.source, e.sourceHandle)) && focus.endpoints.has(endpointKey(e.target, e.targetHandle)));
        (stroke ? bright : dim).push({
          id: e.id,
          type: "import",
          source: e.source,
          sourceHandle: e.sourceHandle,
          target: e.target,
          targetHandle: e.targetHandle,
          style: {
            // Thickness says how many imports one line stands for, gently.
            strokeWidth: Math.min(2.5, 0.75 + Math.log2(e.count) / 3),
            stroke,
            opacity: (lit && !stroke) || outOfFocus ? 0.15 : 1,
          },
        });
      }
      // Bright edges are drawn last so they cross over the dim ones. Order,
      // not zIndex: a raised edge would also draw over the nodes.
      return [...dim, ...bright];
    },
    [view, lit, focus],
  );

  // Refit after an open, against the layout that open produced. The caller
  // changes `refit` in the same update as `open`, so by the time this sees a
  // new value the boxes are already the new ones, never the state before.
  const refitted = useRef(refit);
  const { getZoom, setViewport } = useReactFlow();
  const width = useStore((s) => s.width);
  const height = useStore((s) => s.height);
  useEffect(() => {
    if (refitted.current === refit) return;
    refitted.current = refit;
    // Capping at the current zoom means this can only ever zoom out: fitting
    // everything including the new panel, never zooming into the panel.
    setViewport(getViewportForBounds(boundsOf(boxes), width, height, MIN_ZOOM, getZoom(), FIT_PADDING));
  }, [refit, boxes, width, height, getZoom, setViewport]);

  // When the map's own size changes (a side column hidden or shown, or the
  // window resized) the same fit runs again, so what was in view stays in
  // view. It's the Fit button's fit, so a map given more room grows into it.
  // The first measurement is the initial fit's job, not this.
  const latestBoxes = useRef(boxes);
  useEffect(() => {
    latestBoxes.current = boxes;
  }, [boxes]);
  const measured = useRef<{ width: number; height: number } | null>(null);
  useEffect(() => {
    if (!width || !height) return;
    const before = measured.current;
    measured.current = { width, height };
    if (!before || (before.width === width && before.height === height)) return;
    setViewport(getViewportForBounds(boundsOf(latestBoxes.current), width, height, MIN_ZOOM, INITIAL_MAX_ZOOM, FIT_PADDING));
  }, [width, height, setViewport]);

  const actions = useMemo(
    () => ({ close: onClose, selectFile: onSelectFile, scroll: onScroll, hover: onHover }),
    [onClose, onSelectFile, onScroll, onHover],
  );
  const selectionValue = useMemo(
    () => ({ selection, highlight: lit, hovered, focus, category }),
    [selection, lit, hovered, focus, category],
  );

  return (
    <MapActions.Provider value={actions}>
      <MapSelection.Provider value={selectionValue}>
        <ReactFlow
          nodes={nodes}
          edges={flowEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          fitView
          fitViewOptions={{ padding: FIT_PADDING, maxZoom: INITIAL_MAX_ZOOM }}
          // Folded nodes open here. Panels handle their own header and row
          // clicks, which bubble up to this too and are ignored.
          onNodeClick={(_, node) => {
            if (node.type === "folded") onOpen(node.id);
          }}
          onPaneClick={onDeselect}
        >
          <Panel position="top-right" className="!m-2">
            <ZoomControls />
          </Panel>
          <Panel position="bottom-left" className="!m-2">
            <Legend />
          </Panel>
        </ReactFlow>
      </MapSelection.Provider>
    </MapActions.Provider>
  );
}

function boundsOf(boxes: ReadonlyMap<string, Box>): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes.values()) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

// For anyone without a scroll wheel, or who has lost the map off-screen.
// Fit uses the same bounds as the first view.
function ZoomControls() {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const button = "flex size-6 items-center justify-center text-fg-muted hover:bg-raised hover:text-fg";
  return (
    <div className="flex flex-col divide-y divide-line overflow-hidden rounded border border-line bg-surface">
      <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomIn()} className={button}>
        <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true">
          <path d="M5 1 V9 M1 5 H9" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </button>
      <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomOut()} className={button}>
        <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true">
          <path d="M1 5 H9" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </button>
      <button
        type="button"
        aria-label="Fit the whole map"
        title="Fit the whole map"
        onClick={() => fitView({ padding: FIT_PADDING, maxZoom: INITIAL_MAX_ZOOM })}
        className={button}
      >
        <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true">
          <path d="M1 3.5 V1 H3.5 M6.5 1 H9 V3.5 M9 6.5 V9 H6.5 M3.5 9 H1 V6.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </button>
    </div>
  );
}

// What each colour on the map means, said once where the colours are.
function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded border border-line bg-surface px-2 py-1 text-[10px] text-fg-muted">
      {["ts", "tsx", "js", "jsx"].map((ext) => (
        <span key={ext} className="flex items-center gap-1 font-mono">
          <CategorySwatch category={ext} />.{ext}
        </span>
      ))}
      <span className="text-incoming">←in</span>
      <span className="text-outgoing">out→</span>
      <span>
        <kbd className="font-mono">Esc</kbd> clears
      </span>
    </div>
  );
}

// Every import line leaves a box on its right and enters the next on its left.
// An import that points back against the left-to-right flow (part of a loop,
// or between boxes in one column) would otherwise curl out around both boxes
// and off the edge of the map. Drawn the other way round, it runs straight
// between them instead, and the stretch under each box is hidden by the box.
function ImportEdge({ sourceX, sourceY, targetX, targetY, style }: EdgeProps) {
  const backward = sourceX > targetX;
  const [path] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition: backward ? Position.Left : Position.Right,
    targetPosition: backward ? Position.Right : Position.Left,
  });
  return <BaseEdge path={path} style={style} />;
}

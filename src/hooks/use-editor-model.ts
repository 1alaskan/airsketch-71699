import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyNodeChanges, useReactFlow, type NodeChange } from "@xyflow/react";
import { toast } from "sonner";
import { preloadEquipmentImages } from "@/lib/airsketch/config";
import { removeNode, renumber } from "@/lib/airsketch/apply";
import { computeLayout, COL_W } from "@/lib/airsketch/layout";
import type { Diagram, NodeType } from "@/lib/airsketch/types";
import { useHistory } from "./use-diagram-history";
import { useDiagramLibrary } from "./use-diagram-library";
import { useDiagramFiles } from "./use-diagram-files";
import { useAiCommands } from "./use-ai-commands";
import { usePipeConnections } from "./use-pipe-connections";
import { useSelectionClipboard } from "./use-selection-clipboard";
import { useCanvasAnnotations } from "./use-canvas-annotations";
import { useCanvasNodes } from "./use-canvas-nodes";
import { useManualPipe } from "./use-manual-pipe";
import { createNodeDragHandler } from "./canvas-node-drag";
import type { Sel } from "./canvas-types";

function pipeColor(token = "--pipe") {
  if (typeof window === "undefined") return "currentColor";
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim() || "currentColor";
}

export function useEditorModel() {
  const h = useHistory();
  const { diagram } = h;
  const rf = useReactFlow();
  const [eraseMode, setEraseMode] = useState(false);
  // Whether the number badges show on the cards. Numbers keep counting either
  // way, so "add a tank after component 6" still works with the badges hidden.
  const [showNums, setShowNums] = useState(true);
  const eraseSel = useRef<string[]>([]);
  const [sel, setSel] = useState<Sel>(null);
  const [addingFrom, setAddingFrom] = useState<string | null>(null);
  const [edgeDialog, setEdgeDialog] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Warm the browser cache with every stock photo on first open.
  useEffect(() => {
    preloadEquipmentImages();
  }, []);

  const { library, setLibrary, currentId, libOpen, setLibOpen, saveCurrent, saveNow, openDiagram, newDiagram, duplicateDiagram, deleteDiagram } = useDiagramLibrary(h, diagram, setShowNums, setSel);

  // React Flow nodes derived from the diagram
  const color = useMemo(() => pipeColor(), []);
  // Filled in below (after `update` exists): join two pipes via a dragged pipe dot.
  const joinPipesRef = useRef<(edgeId: string, sx: number, sy: number, fx: number, fy: number) => void>(() => {});
  const dotStartRef = useRef<(edgeId: string, fx: number, fy: number) => void>(() => {});
  const dotTapRef = useRef<(edgeId: string, fx: number, fy: number) => void>(() => {});
  const [runCounts, setRunCounts] = useState<Record<string, number>>({});
  const reportRuns = useCallback((id: string, n: number) => setRunCounts((m) => (m[id] === n ? m : { ...m, [id]: n })), []);
  const routeRef = useRef<(edgeId: string, pts: { x: number; y: number }[]) => void>(() => {});
  const moveRef = useRef<(edgeId: string, dx: number, dy: number) => void>(() => {});
  const nitrogenColor = useMemo(() => pipeColor("--pipe-nitrogen"), []);
  const { built, rfNodes, setRfNodes } = useCanvasNodes({ diagram, color, nitrogenColor, sel, addingFrom, showNums, reportRuns, changeText: (id, text) => updateRef.current((d) => { const x = d.texts?.find((y) => y.id === id); if (x) x.text = text; return d; }), joinPipesRef, dotStartRef, dotTapRef, routeRef, moveRef });
  // manual edits
  const update = (fn: (d: Diagram) => Diagram) => h.commit(renumber(fn(structuredClone(h.ref.current))));
  const updateRef = useRef(update);
  updateRef.current = update;
  // Removes equipment or text boxes by id.
  // A loose pipe end means nothing once its pipe is gone.
  // Removing pipes changes the flow graph, so pin cards where they are drawn now.
  const dropLooseEnds = (d: Diagram): Diagram => ({
    ...d,
    nodes: d.nodes
      .filter((n) => !n.open || d.edges.some((e) => e.source === n.id || e.target === n.id))
      .map((n) => {
        const live = n.locked ? undefined : rf.getNode(n.id);
        return live ? { ...n, x: live.position.x, y: live.position.y, locked: true } : n;
      }),
  });
  const removeAny = (d: Diagram, id: string) => (d.texts?.some((t) => t.id === id) ? { ...d, texts: d.texts.filter((t) => t.id !== id) } : removeNode(d, id));
  const { addText, addLine, changeLine, deleteLine, straightenLine, lineSel, setLineSel } = useCanvasAnnotations({ h, rf, update, updateRef, setSel });
  // Pipe: a standalone pipe with two loose ends, placed like a dotted line.
  // Drag either end onto equipment, a pipe, or another loose end to snap it.
  const addPipe = () => {
    const d = structuredClone(h.ref.current);
    const { pos } = computeLayout(d);
    let maxX = 0;
    let maxY = 0;
    for (const n of d.nodes) {
      const p = n.locked && n.x !== undefined ? { x: n.x, y: n.y ?? 0 } : pos.get(n.id);
      if (p) { maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    }
    const x = d.nodes.length ? maxX + COL_W : 0;
    const y = d.nodes.length ? maxY + 300 : 0;
    const a = `n${d.seq++}`, b = `n${d.seq++}`, id = `e${d.seq++}`;
    d.nodes.push({ id: a, type: "junction", model: null, label: "", notes: "", locked: true, open: true, x, y });
    d.nodes.push({ id: b, type: "junction", model: null, label: "", notes: "", locked: true, open: true, x: x + 200, y });
    d.edges.push({ id, source: a, target: b, size: null, sourceHandle: "s1", targetHandle: "t1", userHandles: true, orthogonal: true });
    d.lastRef = id;
    h.commit(d);
    setLineSel(null);
    setSel({ kind: "edge", id });
    toast("Pipe added — drag either end onto equipment or another pipe.");
  };
  const onNodesChange = useCallback(
    (c: NodeChange[]) => {
      setRfNodes((n) => applyNodeChanges(c, n));
      // A finished corner-drag (resizing flips to false) is one undo step.
      const done = c.filter((ch): ch is Extract<NodeChange, { type: "dimensions" }> => ch.type === "dimensions" && ch.resizing === false && !!ch.dimensions);
      if (done.length)
        update((d) => {
          for (const ch of done) {
            const n = d.nodes.find((x) => x.id === ch.id);
            if (n && ch.dimensions) {
              n.w = Math.round(ch.dimensions.width);
              n.h = Math.round(ch.dimensions.height);
            }
          }
          return d;
        });
    },
    [update],
  );

  // fit view as diagram grows
  const count = diagram.nodes.length;
  useEffect(() => {
    const t = setTimeout(() => rf.fitView({ padding: 0.25, duration: 400, maxZoom: 1.2 }), 60);
    return () => clearTimeout(t);
  }, [count, rf]);

  const { log, text, setText, busy, runCommand, speech, send, runSample } = useAiCommands(h);

  // manual edits
  const onDragStop = createNodeDragHandler({ h, rf, update, setDragging, nearestPipeAt: (...args) => nearestPipeAt(...args), spliceJunction: (...args) => spliceJunction(...args) });
  const { dragFrom, connectedRef, dragStartPt, snapHint, setSnapHint, snapActive, joinFrom, joinFromRef, setJoinFrom, cursor, setCursor, nearestPipeAt, startSnap, spliceJunction, onConnect, onReconnect, onConnectEnd, onReconnectEnd } = usePipeConnections({ rf, update, setSel, setAddingFrom, joinPipesRef, dotStartRef, dotTapRef, routeRef, moveRef });
  const manual = useManualPipe({ h, rf, setSel });
  const startBranch = (id: string) => {
    setJoinFrom(null); setCursor(null); snapActive.current = false; setSnapHint(null);
    setEraseMode(false); setAddingFrom(null); setLineSel(null);
    manual.start(id);
  };
  const addNode = (type: NodeType = "compressor", label = "") => {
    const d = structuredClone(h.ref.current);
    const id = `n${d.seq++}`;
    // stand alone: no pipes, dropped just right of the flow line, pinned so it never joins it
    const { pos } = computeLayout(d);
    let maxX = 0;
    let maxY = 0;
    for (const n of d.nodes) {
      const p = n.locked && n.x !== undefined ? { x: n.x, y: n.y ?? 0 } : pos.get(n.id);
      if (p) { maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    }
    d.nodes.push({ id, type, model: null, label, notes: "", locked: true, x: maxX + COL_W, y: maxY });
    d.lastRef = id;
    h.commit(renumber(d));
    setSel({ kind: "node", id });
  };
  // "Add pipe": close the editor and reveal this machine's dots so the user can drag from one
  const startAddPipe = (nodeId: string) => {
    setSel(null);
    setAddingFrom(nodeId);
    toast("Drag from a blue dot to another machine.");
  };

  const { fileRef, saveJson, loadJson, exportPng, doPdf } = useDiagramFiles(h, diagram, rfNodes);

  // keyboard undo/redo
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) h.redo(); else h.undo();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [h]);

  const { pasteAt, boxEdges, markBoxEdges, onSelectionStart, onSelectionEnd } = useSelectionClipboard({ h, rf, sel, setSel, dropLooseEnds, eraseSel, eraseMode, setEraseMode, update, removeAny });

  // Enter closes an open Equipment/Pipe panel even when nothing was edited —
  // unless a field, button, dropdown or dialog is the thing that owns the keypress.
  useEffect(() => {
    if (!sel) return;
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (t.closest('input, textarea, select, button, a[href], [role="combobox"], [role="listbox"], [role="menuitem"], [data-radix-popper-content-wrapper]')) return;
      if (document.querySelector('[role="listbox"], [data-radix-popper-content-wrapper], [role="dialog"]')) return;
      e.preventDefault();
      setSel(null);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [sel]);


  const selNode = sel?.kind === "node" ? diagram.nodes.find((n) => n.id === sel.id) : undefined;
  const selEdge = sel?.kind === "edge" ? diagram.edges.find((e) => e.id === sel.id) : undefined;

  return { manual, startBranch, diagram, h, setLibrary, saveCurrent, setLibOpen, library, saveNow, libOpen, currentId, openDiagram, newDiagram, duplicateDiagram, deleteDiagram, showNums, setShowNums, saveJson, fileRef, loadJson, exportPng, doPdf, dragging, eraseMode, rfNodes, built, onNodesChange, setDragging, dragStartPt, startSnap, onDragStop, connectedRef, dragFrom, onConnect, onConnectEnd, onReconnect, onReconnectEnd, setSel, joinFromRef, setJoinFrom, setCursor, snapActive, setSnapHint, joinPipesRef, update, dropLooseEnds, pasteAt, rf, boxEdges, markBoxEdges, setAddingFrom, setLineSel, eraseSel, onSelectionStart, onSelectionEnd, removeAny, lineSel, changeLine, deleteLine, joinFrom, cursor, snapHint, addNode, addPipe, addLine, addText, setEraseMode, runSample, selNode, selEdge, startAddPipe, runCounts, straightenLine, speech, busy, text, setText, send, log, runCommand, edgeDialog, setEdgeDialog };
}


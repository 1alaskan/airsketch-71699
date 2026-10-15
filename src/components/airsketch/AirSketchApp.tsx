import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  Background,
  ConnectionMode,
  Controls,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  BoxSelect, Download, FolderOpen, Eraser, FileText, Image as ImageIcon, Mic, MicOff, MoveHorizontal, Plus, Redo2, RotateCcw, Save, Send, Spline, Trash2, Type, Minus, Undo2, Upload, X, Sparkles, Loader2, ListOrdered,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { isNitrogenEquipment, KNOWN_MODELS, NODE_TYPES, TYPE_LABELS } from "@/lib/airsketch/config";
import { applyToolCalls, formatSize, nodeName, normalizeDiagram, removeNode, renumber, SAMPLE_CALLS } from "@/lib/airsketch/apply";
import { computeLayout, COL_W } from "@/lib/airsketch/layout";
import { facingHandle, repairSplitJunctions } from "@/lib/airsketch/pipe-routing";
import { interpret, type InterpretResult } from "@/lib/airsketch/interpret.functions";
import { download, exportPdf, renderDiagramPng } from "@/lib/airsketch/export";
import { emptyDiagram, type Diagram, type DEdge, type DNode, type NodeType, type ToolCall } from "@/lib/airsketch/types";
import { useSpeech } from "@/hooks/use-speech";
import { edgeTypes, nodeTypes, type PipeEdgeT } from "./flow-parts";
import { DottedLines } from "./dotted-lines";
import { DiagramLibrary } from "./DiagramLibrary";
import { newId, readCurrentId, readLibrary, upsert, writeCurrentId, writeLibrary, type SavedDiagram } from "@/lib/airsketch/library";
import type { DLineEnd } from "@/lib/airsketch/types";

const STORAGE = "airsketch:diagram:v1";
const NUMS = "airsketch:numbers:v1";

// Pipes keep the exact dots they were dragged between. Every spot on a card has
// an "in" and an "out" dot stacked together; a pipe's start must be an "out" dot
// or React Flow refuses to draw it, so we swap to the out dot at the same spot.
const SOURCE_AT: Record<string, string> = { t: "ls", rt: "s", tt: "st", tb: "sb" };
const toSourceHandle = (h: string | null | undefined) => {
  const m = /^([a-z]+)(\d)$/.exec(h ?? "");
  if (!m) return "s1";
  const side = m[1] ?? "s";
  return (SOURCE_AT[side] ?? side) + (m[2] ?? "1");
};
const TARGET_AT: Record<string, string> = { ls: "t", s: "rt", st: "tt", sb: "tb" };
const toTargetHandle = (h: string | null | undefined) => {
  const m = /^([a-z]+)(\d)$/.exec(h ?? "");
  if (!m) return "t1";
  const side = m[1] ?? "t";
  return (TARGET_AT[side] ?? side) + (m[2] ?? "1");
};

interface LogEntry {
  id: number;
  text: string;
  status: "pending" | "ok" | "nochange" | "error";
  summary: string[];
  error?: string | undefined;
}

type Sel = { kind: "node" | "edge"; id: string } | null;

function useHistory() {
  const [state, setState] = useState<{ past: Diagram[]; present: Diagram; future: Diagram[] }>({
    past: [], present: emptyDiagram(), future: [],
  });
  const ref = useRef(state.present);
  ref.current = state.present;
  const commit = useCallback((next: Diagram) => {
    ref.current = next;
    setState((s) => ({ past: [...s.past.slice(-99), s.present], present: next, future: [] }));
  }, []);
  const replace = useCallback((next: Diagram) => {
    ref.current = next;
    setState((s) => ({ ...s, present: next }));
  }, []);
  const undo = useCallback(() => setState((s) => {
    if (!s.past.length) return s;
    const prev = s.past[s.past.length - 1]!;
    ref.current = prev;
    return { past: s.past.slice(0, -1), present: prev, future: [s.present, ...s.future] };
  }), []);
  const redo = useCallback(() => setState((s) => {
    if (!s.future.length) return s;
    const next = s.future[0]!; const rest = s.future.slice(1);
    ref.current = next;
    return { past: [...s.past, s.present], present: next, future: rest };
  }), []);
  const reset = useCallback((next: Diagram) => {
    ref.current = next;
    setState({ past: [], present: next, future: [] });
  }, []);
  return { diagram: state.present, ref, commit, replace, reset, undo, redo, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}

function pipeColor(token = "--pipe") {
  if (typeof window === "undefined") return "currentColor";
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim() || "currentColor";
}

function Editor() {
  const h = useHistory();
  const { diagram } = h;
  const rf = useReactFlow();
  const [eraseMode, setEraseMode] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  // Whether the number badges show on the cards. Numbers keep counting either
  // way, so "add a tank after component 6" still works with the badges hidden.
  const [showNums, setShowNums] = useState(true);
  const [lineSel, setLineSel] = useState<string | null>(null);
  const eraseSel = useRef<string[]>([]);
  const interpretFn = useServerFn(interpret);
  const [sel, setSel] = useState<Sel>(null);
  const [addingFrom, setAddingFrom] = useState<string | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [text, setText] = useState("");
  const [edgeDialog, setEdgeDialog] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(0);
  const loaded = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const logId = useRef(1);
  const fileRef = useRef<HTMLInputElement>(null);

  const [library, setLibrary] = useState<SavedDiagram[]>([]);
  const [currentId, setCurrentId] = useState("");
  const [libOpen, setLibOpen] = useState(false);
  const prepare = (data: Partial<Diagram>) => {
    const saved = normalizeDiagram({ ...emptyDiagram(), ...data });
    const { pos } = computeLayout(saved);
    const boxes = new Map(saved.nodes.map((n) => {
      const p = n.locked && n.x !== undefined ? { x: n.x, y: n.y ?? 0 } : pos.get(n.id) ?? { x: 0, y: 0 };
      return [n.id, { ...p, w: n.w ?? 176, h: n.h ?? 168 }] as const;
    }));
    return repairSplitJunctions(saved, boxes);
  };

  // load + autosave
  useEffect(() => {
    setShowNums(localStorage.getItem(NUMS) !== "off");
    let start = emptyDiagram();
    try {
      const raw = localStorage.getItem(STORAGE);
      if (raw) start = prepare(JSON.parse(raw));
    } catch { /* ignore */ }
    let list = readLibrary();
    let id = readCurrentId();
    if (!id || !list.some((x) => x.id === id)) {
      id = newId();
      list = upsert(list, id, start);
    } else {
      const entry = list.find((x) => x.id === id);
      if (entry && !localStorage.getItem(STORAGE)) start = prepare(entry.diagram);
    }
    h.reset(start);
    setLibrary(list);
    setCurrentId(id);
    writeCurrentId(id);
    loaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!loaded.current || !currentId) return;
    localStorage.setItem(STORAGE, JSON.stringify(diagram));
    const t = setTimeout(() => {
      setLibrary((list) => {
        const next = upsert(list, currentId, diagram);
        writeLibrary(next);
        return next;
      });
    }, 400);
    return () => clearTimeout(t);
  }, [diagram, currentId]);

  const switchTo = (id: string, d: Diagram, list: SavedDiagram[]) => {
    writeLibrary(list);
    setLibrary(list);
    setCurrentId(id);
    writeCurrentId(id);
    setSel(null);
    h.reset(d);
  };
  const saveCurrent = () => upsert(library, currentId, h.ref.current);
  // Explicit save to My diagrams (diagrams also autosave).
  const saveNow = () => {
    const next = saveCurrent();
    writeLibrary(next);
    setLibrary(next);
    toast.success(`Saved "${h.ref.current.title || "Untitled system"}"`);
  };
  const openDiagram = (id: string) => {
    if (id === currentId) return setLibOpen(false);
    const list = saveCurrent();
    const entry = list.find((x) => x.id === id);
    if (!entry) return;
    switchTo(id, prepare(entry.diagram), list);
    setLibOpen(false);
    toast.success(`Opened "${entry.title}"`);
  };
  const newDiagram = () => {
    const id = newId();
    const d = emptyDiagram();
    switchTo(id, d, upsert(saveCurrent(), id, d));
    setLibOpen(false);
    toast.success("New diagram started");
  };
  const duplicateDiagram = (id: string) => {
    const list = saveCurrent();
    const src = list.find((x) => x.id === id);
    if (!src) return;
    const copy = { ...structuredClone(src.diagram), title: `${src.title} (copy)` };
    const next = upsert(list, newId(), copy);
    writeLibrary(next);
    setLibrary(next);
    toast.success("Diagram duplicated");
  };
  const deleteDiagram = (id: string) => {
    const list = saveCurrent().filter((x) => x.id !== id);
    if (id !== currentId) { writeLibrary(list); setLibrary(list); return; }
    const nextEntry = [...list].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (nextEntry) switchTo(nextEntry.id, prepare(nextEntry.diagram), list);
    else { const nid = newId(); const d = emptyDiagram(); switchTo(nid, d, upsert(list, nid, d)); }
  };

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
  const built = useMemo(() => {
    const { pos } = computeLayout(diagram);
    const nodes: Node[] = diagram.nodes.map((n, i) => ({
      id: n.id,
      type: n.type === "junction" ? "junction" : "equipment",
      // A pipe union is plumbing, not an item: it can't be clicked, dragged,
      // box-selected or copied — only the pipes running through it can.
      ...(n.type === "junction" && !n.open ? { selectable: false, draggable: false } : {}),
      position: n.locked && n.x !== undefined ? { x: n.x, y: n.y ?? 0 } : pos.get(n.id)!,
      data: { node: n, num: showNums ? n.num ?? i + 1 : undefined },
      className: cn(addingFrom === n.id && "adding-from", sel?.kind === "edge" && diagram.edges.some((e) => e.id === sel.id && (e.source === n.id || e.target === n.id)) && "pipe-end-edit"),
      ...(n.w ? { width: n.w, ...(n.h ? { height: n.h } : {}) } : {}),
    }));
    for (const t of diagram.texts ?? [])
      nodes.push({
        id: t.id,
        type: "textbox",
        position: { x: t.x, y: t.y },
        data: { text: t.text, onChange: (text: string) => updateRef.current((d) => { const x = d.texts?.find((y) => y.id === t.id); if (x) x.text = text; return d; }) },
      });
    const marker = { type: MarkerType.ArrowClosed, color, width: 18, height: 18 };
    // Nitrogen propagates downstream: anything fed by a nitrogen source (e.g. a
    // tank with nitrogen going in) also outputs nitrogen, so its pipes stay green.
    const nitrogenSources = new Set(diagram.nodes.filter((n) => n.type === "nitrogen" || isNitrogenEquipment(`${n.model ?? ""} ${n.label} ${n.notes}`)).map((n) => n.id));
    for (let changed = true; changed; ) {
      changed = false;
      for (const e of diagram.edges)
        if (nitrogenSources.has(e.source) && !nitrogenSources.has(e.target)) {
          nitrogenSources.add(e.target);
          changed = true;
        }
    }
    const pipeAppearance = (source: string) => {
      const nitrogen = nitrogenSources.has(source);
      return { nitrogen, className: nitrogen ? "nitrogen-pipe" : "", markerEnd: nitrogen ? { ...marker, color: nitrogenColor } : marker };
    };
    // Pipes stay on their dots. Only pipes that share the very same two spots
    // would overlap; those get their middle run nudged apart (ends stay put).
    const spot = (h: string | undefined, fb: string) => (h ?? fb).replace(/^(ls|t)(\d)$/, "L$2").replace(/^(s|rt)(\d)$/, "R$2").replace(/^(st|tt)(\d)$/, "T$2").replace(/^(sb|tb)(\d)$/, "B$2");
    const keyOf = (e: (typeof diagram.edges)[number]) => {
      const a = `${e.source}:${spot(e.sourceHandle, "s1")}`;
      const b = `${e.target}:${spot(e.targetHandle, "t1")}`;
      return a < b ? `${a}|${b}` : `${b}|${a}`;
    };
    const laneOf = (e: (typeof diagram.edges)[number]) => {
      if (e.straight) return 0;
      const k = keyOf(e);
      return diagram.edges.filter((r) => keyOf(r) === k && !r.straight).findIndex((r) => r.id === e.id) * 24;
    };
    const edges: PipeEdgeT[] = diagram.edges.map((e) => {
      const appearance = pipeAppearance(e.source);
      const offset = laneOf(e);
      const source = nodes.find((n) => n.id === e.source);
      const target = nodes.find((n) => n.id === e.target);
      let sourceHandle = toSourceHandle(e.sourceHandle);
      let targetHandle = toTargetHandle(e.targetHandle);
      // Straightened pipes keep their chosen dots; old ones without dots must still face each
      // other, including return pipes, rather than using left-to-right defaults.
      if (e.straight && source && target && (!e.sourceHandle || !e.targetHandle)) {
        const a = { ...source.position, w: source.width ?? 176, h: source.height ?? 168 };
        const b = { ...target.position, w: target.width ?? 176, h: target.height ?? 168 };
        sourceHandle = facingHandle(a, b, true);
        targetHandle = facingHandle(b, a, false);
      }
      // A pipe that ends at a pipe union gets no arrowhead — it simply meets the
      // other pipe there, so an arrow would point at nothing.
      const endsAtJunction = target?.type === "junction" && !diagram.nodes.find((n) => n.id === e.target)?.open;
      const { markerEnd, ...rest } = appearance;
      return { id: e.id, source: e.source, target: e.target, sourceHandle, targetHandle, type: "pipe" as const, ...rest, ...(endsAtJunction ? {} : { markerEnd }), data: { size: e.size, dashed: !!e.dashed, nitrogen: appearance.nitrogen, offset, straight: !!e.straight, orthogonal: !!e.orthogonal, route: e.route, segmentSizes: e.segmentSizes, onRuns: reportRuns, onRoute: (id: string, pts: { x: number; y: number }[]) => routeRef.current(id, pts), onMove: (id: string, dx: number, dy: number) => moveRef.current(id, dx, dy), onDotDrop: (...args: [string, number, number, number, number]) => joinPipesRef.current(...args), onDotStart: (id: string, fx: number, fy: number) => dotStartRef.current(id, fx, fy), onDotTap: (id: string, fx: number, fy: number) => dotTapRef.current(id, fx, fy) }, selected: sel?.kind === "edge" && sel.id === e.id, reconnectable: sel?.kind === "edge" && sel.id === e.id };
    });
    // Pipes carrying nitrogen, so a dotted line grounded on one can match its colour.
    const nitrogenEdgeIds = new Set(edges.filter((e) => e.data?.nitrogen).map((e) => e.id));
    return { nodes, edges, nitrogenEdgeIds };
  }, [diagram, color, nitrogenColor, sel, addingFrom, showNums]);

  const [rfNodes, setRfNodes] = useState<Node[]>([]);
  useEffect(() => {
    setRfNodes((prev) => {
      const selected = new Set(prev.filter((n) => n.selected).map((n) => n.id));
      return built.nodes.map((n) => ({ ...n, selected: selected.has(n.id) }));
    });
  }, [built.nodes]);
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
  const addText = () => {
    const vp = rf.screenToFlowPosition({ x: window.innerWidth * 0.35, y: window.innerHeight * 0.35 });
    let newId = "";
    update((d) => { newId = `tx${d.seq++}`; d.texts = [...(d.texts ?? []), { id: newId, text: "", x: vp.x, y: vp.y }]; return d; });
  };
  // Dotted line: a standalone line dropped where a new node would go; its two
  // grounding dots attach to any point on a pipe or to equipment dots.
  const addLine = () => {
    const d = structuredClone(h.ref.current);
    const { pos } = computeLayout(d);
    let maxX = 0;
    let maxY = 0;
    for (const n of d.nodes) {
      const p = n.locked && n.x !== undefined ? { x: n.x, y: n.y ?? 0 } : pos.get(n.id);
      if (p) { maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    }
    const id = `ln${d.seq++}`;
    const x = d.nodes.length ? maxX + COL_W : 0;
    const y = d.nodes.length ? maxY + 230 : 0;
    d.lines = [...(d.lines ?? []), { id, a: { x, y }, b: { x: x + 160, y } }];
    h.commit(d);
    setSel(null);
    setLineSel(id);
    toast("Dotted line added — drag either end dot onto a pipe.");
  };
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
  const changeLine = useCallback((id: string, a: DLineEnd, b: DLineEnd) => {
    updateRef.current((d) => { const l = d.lines?.find((x) => x.id === id); if (l) { l.a = a; l.b = b; } return d; });
  }, []);
  const deleteLine = useCallback((id: string) => {
    updateRef.current((d) => ({ ...d, lines: (d.lines ?? []).filter((x) => x.id !== id) }));
    setLineSel(null);
    toast("Dotted line deleted. Undo to restore.");
  }, []);
  // Straighten a dotted line: snap it to horizontal/vertical. A docked end keeps
  // its docking but slides along its pipe (or to a better dot) to line up.
  const straightenLine = useCallback((id: string) => {
    const l = h.ref.current.lines?.find((x) => x.id === id);
    if (!l) return;
    const toFlow = (s: { x: number; y: number }) => rf.screenToFlowPosition(s);
    const edgePath = (edgeId: string) =>
      document.querySelector<SVGPathElement>(`.react-flow__edge[data-id="${CSS.escape(edgeId)}"] .react-flow__edge-path`);
    const nodeHandles = (nodeId: string) =>
      Array.from(document.querySelectorAll<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(nodeId)}"] .react-flow__handle`));
    const handlePos = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return toFlow({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    };
    const resolve = (e: DLineEnd): { x: number; y: number } => {
      if (e.edge && e.t !== undefined) {
        const path = edgePath(e.edge);
        if (path) { const p = path.getPointAtLength(path.getTotalLength() * e.t); return { x: p.x, y: p.y }; }
      }
      if (e.node) {
        const hEl = nodeHandles(e.node).find((x) => !e.handle || x.getAttribute("data-handleid") === e.handle);
        if (hEl) return handlePos(hEl);
      }
      return { x: e.x, y: e.y };
    };
    const pa = resolve(l.a);
    const pb = resolve(l.b);
    const horiz = Math.abs(pb.x - pa.x) >= Math.abs(pb.y - pa.y);
    // off-axis distance from the anchor line we want the end on
    const off = (p: { x: number; y: number }, anchor: { x: number; y: number }) => (horiz ? Math.abs(p.y - anchor.y) : Math.abs(p.x - anchor.x));
    // Slide a docked end to the spot on its pipe/dot closest to the anchor line.
    const slide = (e: DLineEnd, anchor: { x: number; y: number }): DLineEnd => {
      if (e.edge && e.t !== undefined) {
        const path = edgePath(e.edge);
        if (path) {
          const len = path.getTotalLength();
          const steps = Math.max(80, Math.ceil(len / 2));
          let bestT = e.t;
          let bestD = Infinity;
          for (let i = 0; i <= steps; i++) {
            const q = path.getPointAtLength((len * i) / steps);
            const d = off(q, anchor);
            if (d < bestD - 0.5) { bestD = d; bestT = i / steps; }
          }
          const q = path.getPointAtLength(len * bestT);
          return { ...e, x: q.x, y: q.y, t: bestT };
        }
      }
      if (e.node) {
        const hs = nodeHandles(e.node);
        let bestH: HTMLElement | null = null;
        let bestD = Infinity;
        for (const hEl of hs) {
          const d = off(handlePos(hEl), anchor);
          if (d < bestD - 0.5) { bestD = d; bestH = hEl; }
        }
        if (bestH) {
          const q = handlePos(bestH);
          return { ...e, x: q.x, y: q.y, handle: bestH.getAttribute("data-handleid") ?? undefined };
        }
      }
      // free end: move it onto the anchor line
      return horiz ? { ...e, y: anchor.y } : { ...e, x: anchor.x };
    };
    // Slide b onto a's line; if b can't reach it (both docked), try sliding a instead.
    let a: DLineEnd = { ...l.a, ...pa };
    let b: DLineEnd = slide({ ...l.b, ...pb }, pa);
    let residual = off(resolve(b), pa);
    if (residual > 4) {
      const a2 = slide({ ...l.a, ...pa }, resolve(b));
      if (off(resolve(a2), resolve(b)) < residual) { a = a2; residual = off(resolve(a2), resolve(b)); }
    }
    // Both ends docked and no docking point lines up: free the end that moves
    // least and place it exactly on the anchor line so the line is straight.
    if (residual > 4) {
      const freeB: DLineEnd = horiz ? { x: pb.x, y: pa.y } : { x: pa.x, y: pb.y };
      const freeA: DLineEnd = horiz ? { x: pa.x, y: pb.y } : { x: pb.x, y: pa.y };
      const moveB = Math.hypot(freeB.x - pb.x, freeB.y - pb.y);
      const moveA = Math.hypot(freeA.x - pa.x, freeA.y - pa.y);
      if (moveB <= moveA) b = freeB; else a = freeA;
    }
    changeLine(id, a, b);
  }, [h, rf, changeLine]);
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

  // commands
  const runCommand = useCallback((utter: string, existingId?: number) => {
    const id = existingId ?? logId.current++;
    if (existingId) setLog((l) => l.map((e) => (e.id === id ? { ...e, status: "pending", error: undefined } : e)));
    else setLog((l) => [{ id, text: utter, status: "pending", summary: [] }, ...l]);
    setBusy((b) => b + 1);
    return (queue.current = queue.current.then(async () => {
      try {
        const res = (await interpretFn({ data: { utterance: utter, diagram: h.ref.current } })) as InterpretResult;
        if (!res.ok) throw new Error(res.error);
        const calls = JSON.parse(res.callsJson) as ToolCall[];
        if (calls.length === 0) {
          setLog((l) => l.map((e) => (e.id === id ? { ...e, status: "nochange", summary: ["No change made"] } : e)));
          return;
        }
        const { diagram: next, summary } = applyToolCalls(h.ref.current, calls);
        h.commit(next);
        setLog((l) => l.map((e) => (e.id === id ? { ...e, status: "ok", summary } : e)));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Request failed";
        toast.error("Couldn't apply that command", { description: msg });
        setLog((l) => l.map((e) => (e.id === id ? { ...e, status: "error", error: msg } : e)));
      } finally {
        setBusy((b) => b - 1);
      }
    }));
  }, [h, interpretFn]);

  const onUtterance = (utter: string) => runCommand(utter);
  const speech = useSpeech(onUtterance);

  const send = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    runCommand(t);
  };

  const runSample = () => {
    const { diagram: next, summary } = applyToolCalls(h.ref.current, SAMPLE_CALLS);
    h.commit(next);
    setLog((l) => [{ id: logId.current++, text: "Sample system", status: "ok", summary }, ...l]);
  };

  // manual edits
  const onDragStop = (_: unknown, node: Node, dragged: Node[] = [node]) => {
    setDragging(false);
    const dn = h.ref.current.nodes.find((n) => n.id === node.id);
    if (dn?.open && dragged.length <= 1) {
      const cx = node.position.x + 7, cy = node.position.y + 7;
      const onto = rf.getNodes().find((m) => m.id !== node.id && m.type === "equipment" && cx >= m.position.x - 10 && cx <= m.position.x + (m.measured?.width ?? 176) + 10 && cy >= m.position.y - 10 && cy <= m.position.y + (m.measured?.height ?? 168) + 10);
      update((d) => {
        const me = d.nodes.find((n) => n.id === node.id);
        if (!me) return d;
        if (!onto) {
          // Snap onto another loose pipe end: the two ends become one joint.
          const other = d.nodes.find((m) => m.id !== me.id && m.open && Math.hypot((m.x ?? 0) + 7 - cx, (m.y ?? 0) + 7 - cy) < 24);
          let into: string | null = other?.id ?? null;
          if (!into) {
            // Snap onto a pipe: splice a union there.
            const mine = d.edges.filter((e) => e.source === me.id || e.target === me.id).map((e) => e.id);
            const sp = rf.flowToScreenPosition({ x: cx, y: cy });
            const hit = nearestPipeAt(sp.x, sp.y, mine[0]);
            if (hit && !mine.includes(hit.id)) into = spliceJunction(d, hit.id, rf.screenToFlowPosition({ x: hit.x, y: hit.y }));
          }
          if (!into) { Object.assign(me, { x: node.position.x, y: node.position.y }); return d; }
          for (const e of d.edges) {
            if (e.source === me.id) e.source = into;
            if (e.target === me.id) e.target = into;
          }
          const j = d.nodes.find((m) => m.id === into);
          if (j) j.open = undefined;
          d.edges = d.edges.filter((e) => e.source !== e.target);
          d.nodes = d.nodes.filter((n) => n.id !== me.id);
          return d;
        }
        // Weld: the loose end becomes a connection on that equipment.
        const obox = { ...onto.position, w: onto.measured?.width ?? 176, h: onto.measured?.height ?? 168 };
        for (const e of d.edges) {
          if (e.target === me.id) {
            const other = rf.getNode(e.source);
            const ob = other ? { ...other.position, w: other.measured?.width ?? 176, h: other.measured?.height ?? 168 } : obox;
            e.target = onto.id; e.targetHandle = facingHandle(obox, ob, false); e.userHandles = true;
          }
          if (e.source === me.id) {
            const other = rf.getNode(e.target);
            const ob = other ? { ...other.position, w: other.measured?.width ?? 176, h: other.measured?.height ?? 168 } : obox;
            e.source = onto.id; e.sourceHandle = facingHandle(obox, ob, true); e.userHandles = true;
          }
        }
        d.edges = d.edges.filter((e) => e.source !== e.target);
        d.nodes = d.nodes.filter((n) => n.id !== me.id);
        return d;
      });
      return;
    }
    // Group drag: save every moved item at its new spot together, so nothing snaps back.
    if (dragged.length > 1) {
      const moved = new Set(dragged.map((m) => m.id));
      update((d) => {
        for (const m of dragged) {
          const t = d.texts?.find((x) => x.id === m.id);
          if (t) { t.x = m.position.x; t.y = m.position.y; continue; }
          const n = d.nodes.find((x) => x.id === m.id);
          if (n) Object.assign(n, { locked: true, x: m.position.x, y: m.position.y });
        }
        for (const other of d.nodes) {
          if (moved.has(other.id) || (other.locked && other.x !== undefined)) continue;
          const live = rf.getNode(other.id);
          if (live) Object.assign(other, { locked: true, x: live.position.x, y: live.position.y });
        }
        const boxOf = (id: string) => {
          const m = dragged.find((x) => x.id === id) ?? rf.getNode(id);
          return m ? { x: m.position.x, y: m.position.y, w: m.measured?.width ?? m.width ?? 176, h: m.measured?.height ?? m.height ?? 168 } : null;
        };
        for (const e of d.edges) {
          if (e.userHandles || e.straight) continue;
          if (!moved.has(e.source) && !moved.has(e.target)) continue;
          if (moved.has(e.source) && moved.has(e.target)) continue; // moved together: keep as is
          const a = boxOf(e.source), b = boxOf(e.target);
          if (!a || !b) continue;
          e.sourceHandle = facingHandle(a, b, true);
          e.targetHandle = facingHandle(b, a, false);
        }
        return d;
      });
      return;
    }
    if (node.type === "textbox") {
      update((d) => { const t = d.texts?.find((x) => x.id === node.id); if (t) { t.x = node.position.x; t.y = node.position.y; } return d; });
      return;
    }
    // Find the pipe actually touched: measure each rendered pipe path against
    // the dropped node's whole box (not just its center), so the pipe that
    // touches any part of the machine wins and parallel pipes are told apart.
    let hitId: string | null = null;
    let hitDist = Infinity;
    const nodeEl = document.querySelector(`.react-flow__node[data-id="${node.id}"]`);
    const rect = nodeEl?.getBoundingClientRect();
    if (rect) {
      for (const el of Array.from(document.querySelectorAll<SVGGElement>(".react-flow__edge"))) {
        const id = el.getAttribute("data-id");
        const path = el.querySelector<SVGPathElement>(".react-flow__edge-path");
        if (!id || !path) continue;
        const matrix = path.getScreenCTM();
        if (!matrix) continue;
        const len = path.getTotalLength();
        for (let i = 0; i <= 60; i++) {
          const pt = path.getPointAtLength((len * i) / 60);
          const sp = pt.matrixTransform(matrix);
          const dx = Math.max(rect.left - sp.x, 0, sp.x - rect.right);
          const dy = Math.max(rect.top - sp.y, 0, sp.y - rect.bottom);
          const boxDist = Math.hypot(dx, dy);
          // When several pipes touch the box (parallel runs), the one closest
          // to the machine's center is the one it was dropped on.
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          const dist = boxDist === 0 ? Math.hypot(cx - sp.x, cy - sp.y) / 1000 : boxDist;
          if (dist < hitDist) {
            hitDist = dist;
            hitId = id;
          }
        }
      }
      // Only split when the pipe actually runs under the dropped box
      // (distance 0 = the path is inside the card's rectangle); a couple of
      // pixels of slack covers the card border. Dropping near a pipe must
      // never cut it.
      if (hitDist > 4) hitId = null;
    }
    let splitMsg = "";
    update((d) => {
      const n = d.nodes.find((x) => x.id === node.id);
      if (!n) return d;
      // Freeze every machine where it sits now, so moving one box can never
      // make the auto-layout shuffle the others into new columns.
      for (const other of d.nodes) {
        if (other.locked && other.x !== undefined) continue;
        const live = rf.getNode(other.id);
        if (live) Object.assign(other, { locked: true, x: live.position.x, y: live.position.y });
      }
      Object.assign(n, { locked: true, x: node.position.x, y: node.position.y });
      // Dropping a node onto a pipe splits the pipe: the pipe is removed and
      // replaced by two pipes through the dropped node, keeping the size.
      // Only a machine with no pipes yet can be spliced into a line; moving an
      // already-connected machine must never cut other pipes.
      const connected = d.edges.some((x) => x.source === node.id || x.target === node.id);
      const e = hitId && !connected ? d.edges.find((x) => x.id === hitId) : undefined;
      if (e && e.source !== node.id && e.target !== node.id) {
        const box = { ...node.position, w: node.measured?.width ?? node.width ?? 176, h: node.measured?.height ?? node.height ?? 168 };
        const boxFor = (id: string) => {
          const end = rf.getNode(id);
          return end ? { ...end.position, w: end.measured?.width ?? end.width ?? 176, h: end.measured?.height ?? end.height ?? 168 } : box;
        };
        const input = facingHandle(box, boxFor(e.source), false);
        const output = facingHandle(box, boxFor(e.target), true);
        d.edges = d.edges.filter((x) => x.id !== e.id);
        d.edges.push({ id: `e${d.seq++}`, source: e.source, target: node.id, size: e.size, sourceHandle: e.sourceHandle ?? "s1", targetHandle: input, orthogonal: true });
        d.edges.push({ id: `e${d.seq++}`, source: node.id, target: e.target, size: e.size, sourceHandle: output, targetHandle: e.targetHandle ?? "t1", orthogonal: true });
        splitMsg = "Pipe split — the machine now sits in the line.";
      }
      // Re-aim the pipes of the moved machine: each pipe that was not hand-drawn
      // gets connection dots facing its neighbor, so moving a box never leaves
      // giant loops crossing the drawing.
      const movedBox = { x: n.x ?? 0, y: n.y ?? 0, w: node.measured?.width ?? node.width ?? 176, h: node.measured?.height ?? node.height ?? 168 };
      const boxOf = (id: string) => {
        if (id === node.id) return movedBox;
        const end = rf.getNode(id);
        return end ? { x: end.position.x, y: end.position.y, w: end.measured?.width ?? end.width ?? 176, h: end.measured?.height ?? end.height ?? 168 } : movedBox;
      };
      for (const e of d.edges) {
        if (e.userHandles || e.straight) continue;
        if (e.source !== node.id && e.target !== node.id) continue;
        e.sourceHandle = facingHandle(boxOf(e.source), boxOf(e.target), true);
        e.targetHandle = facingHandle(boxOf(e.target), boxOf(e.source), false);
      }
      return d;
    });
    if (splitMsg) toast.success(splitMsg);
  };
  // Remember which machine the drag started on: in loose mode, a drag that starts on an "in" dot
  // comes back flipped, so we flip it again — the pipe always flows from where you started.
  const dragFrom = useRef<{ nodeId: string; handleId: string | null } | null>(null);
  // Set when a drag actually lands on a dot; otherwise the drop may be on a pipe.
  const connectedRef = useRef(false);
  /** Find the rendered pipe path nearest to a screen point (within 40px). When
   *  `align` is given (the dot the dragged pipe starts from), the join slides
   *  along that pipe to line up with it so the branch meets as a square tee. */
  const nearestPipeAt = (sx: number, sy: number, excludeEdgeId?: string, align?: { x: number; y: number }) => {
    let hit: { id: string; x: number; y: number } | null = null;
    let best = 40;
    const pts: { id: string; x: number; y: number }[] = [];
    for (const el of Array.from(document.querySelectorAll<SVGGElement>(".react-flow__edge"))) {
      const id = el.getAttribute("data-id");
      const path = el.querySelector<SVGPathElement>(".react-flow__edge-path");
      if (!id || !path || id === excludeEdgeId || id.startsWith("__")) continue;
      const matrix = path.getScreenCTM();
      if (!matrix) continue;
      const len = path.getTotalLength();
      const steps = Math.max(80, Math.ceil(len / 2));
      for (let i = 0; i <= steps; i++) {
        const pt = path.getPointAtLength((len * i) / steps).matrixTransform(matrix);
        pts.push({ id, x: pt.x, y: pt.y });
        const dist = Math.hypot(pt.x - sx, pt.y - sy);
        if (dist < best) { best = dist; hit = { id, x: pt.x, y: pt.y }; }
      }
    }
    if (hit && align) {
      // Prefer a point on the same pipe straight across from the starting dot.
      let snap: { id: string; x: number; y: number } | null = null;
      let snapD = 160;
      for (const p of pts) {
        if (p.id !== hit.id) continue;
        if (Math.abs(p.x - align.x) > 3 && Math.abs(p.y - align.y) > 3) continue;
        const dd = Math.hypot(p.x - sx, p.y - sy);
        if (dd < snapD) { snapD = dd; snap = p; }
      }
      if (snap) hit = snap;
    }
    return hit;
  };
  // Screen point where the current pipe drag started.
  const dragStartPt = useRef<{ x: number; y: number } | null>(null);
  // Live snap preview: while dragging a pipe end, ring the spot it would join and glow that pipe.
  const [snapHint, setSnapHint] = useState<{ x: number; y: number } | null>(null);
  const snapExclude = useRef<string | undefined>(undefined);
  const snapActive = useRef(false);
  const [joinFrom, setJoinFromState] = useState<{ edgeId: string; fx: number; fy: number; click: boolean } | null>(null);
  const joinFromRef = useRef(joinFrom);
  const setJoinFrom = (v: typeof joinFrom) => { joinFromRef.current = v; setJoinFromState(v); };
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const nearestRef = useRef(nearestPipeAt);
  nearestRef.current = nearestPipeAt;
  const startSnap = (exclude?: string) => { snapExclude.current = exclude; snapActive.current = true; };
  useEffect(() => {
    let raf = 0;
    let lit: Element | null = null;
    const clear = () => { lit?.classList.remove("pipe-snap-target"); lit = null; setSnapHint(null); };
    const move = (e: PointerEvent | MouseEvent | TouchEvent) => {
      if (!snapActive.current) return;
      const t = "touches" in e ? e.touches[0] : e;
      if (!t) return;
      const x = t.clientX, y = t.clientY;
      if (joinFromRef.current) setCursor({ x, y });
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const overHandle = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest?.(".react-flow__node-equipment");
        const hit = overHandle ? null : nearestRef.current(x, y, snapExclude.current, dragStartPt.current ?? undefined);
        lit?.classList.remove("pipe-snap-target");
        lit = hit ? document.querySelector(`.react-flow__edge[data-id="${CSS.escape(hit.id)}"]`) : null;
        lit?.classList.add("pipe-snap-target");
        setSnapHint(hit ? { x: hit.x, y: hit.y } : null);
      });
    };
    const up = () => {
      // Click-to-join keeps the preview alive until the second click.
      if (joinFromRef.current?.click) return;
      if (joinFromRef.current) { joinFromRef.current = null; setJoinFromState(null); setCursor(null); }
      snapActive.current = false; cancelAnimationFrame(raf); clear();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !joinFromRef.current) return;
      joinFromRef.current = null; setJoinFromState(null); setCursor(null);
      snapActive.current = false; clear();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointermove", move);
    window.addEventListener("touchmove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("touchend", up);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("touchmove", move); window.removeEventListener("pointerup", up); window.removeEventListener("touchend", up); window.removeEventListener("keydown", key); clear(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Splice a pipe union into pipe `edgeId` at flow position `fp`. Returns the junction id. */
  const spliceJunction = (d: Diagram, edgeId: string, fp: { x: number; y: number }) => {
    const e = d.edges.find((x) => x.id === edgeId);
    if (!e) return null;
    // Splitting a pipe changes the flow graph; pin every auto-placed card where
    // it is drawn now so the join never reshuffles the equipment.
    for (const n of d.nodes) {
      if (n.locked) continue;
      const live = rf.getNode(n.id);
      if (live) { n.x = live.position.x; n.y = live.position.y; n.locked = true; }
    }
    const jid = `n${d.seq++}`;
    d.nodes.push({ id: jid, type: "junction", model: null, label: "", notes: "", locked: true, x: fp.x - 7, y: fp.y - 7 });
    const jbox = { x: fp.x - 7, y: fp.y - 7, w: 14, h: 14 };
    const boxFor = (id: string) => {
      const end = rf.getNode(id);
      return end ? { ...end.position, w: end.measured?.width ?? end.width ?? 176, h: end.measured?.height ?? end.height ?? 168 } : jbox;
    };
    d.edges = d.edges.filter((x) => x.id !== e.id);
    d.edges.push({ id: `e${d.seq++}`, source: e.source, target: jid, size: e.size, sourceHandle: e.sourceHandle ?? "s1", targetHandle: facingHandle(jbox, boxFor(e.source), false), orthogonal: true });
    d.edges.push({ id: `e${d.seq++}`, source: jid, target: e.target, size: e.size, sourceHandle: facingHandle(jbox, boxFor(e.target), true), targetHandle: e.targetHandle ?? "t1", orthogonal: true });
    return jid;
  };
  // Dragging one straight section of a pipe saves the pipe's hand-shaped route.
  routeRef.current = (edgeId, pts) => update((d) => {
    const e = d.edges.find((x) => x.id === edgeId);
    if (e) { e.route = pts; e.straight = false; }
    return d;
  });
  // Dragging the body of a pipe whose both ends are loose moves the whole pipe.
  moveRef.current = (edgeId, dx, dy) => update((d) => {
    const e = d.edges.find((x) => x.id === edgeId);
    if (!e) return d;
    for (const n of d.nodes) if (n.open && (n.id === e.source || n.id === e.target)) { n.x = (n.x ?? 0) + dx; n.y = (n.y ?? 0) + dy; n.locked = true; }
    if (e.route) e.route = e.route.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    return d;
  });
  // Dragging a pipe's midpoint dot onto another pipe joins them: both pipes get
  // a pipe union at the drag start and drop points, linked by a new pipe.
  joinPipesRef.current = (edgeId, sx, sy, fx, fy) => {
    // Slide the join along the target pipe so it lines up straight with the
    // start point: a square 90° tee, never a diagonal link.
    const align = rf.flowToScreenPosition({ x: fx, y: fy });
    const hit = nearestPipeAt(sx, sy, edgeId, align);
    if (!hit) return;
    const fp = rf.screenToFlowPosition({ x: hit.x, y: hit.y });
    if (Math.abs(fp.x - fx) < 4) fp.x = fx;
    if (Math.abs(fp.y - fy) < 4) fp.y = fy;
    let msg = "";
    update((d) => {
      if (hit.id === edgeId) return d;
      const a = spliceJunction(d, edgeId, { x: fx, y: fy });
      if (!a) return d;
      const b = spliceJunction(d, hit.id, fp);
      if (!b) return d;
      const newId = `e${d.seq++}`;
      d.edges.push({ id: newId, source: a, target: b, size: null, orthogonal: true, userHandles: true });
      d.lastRef = newId;
      msg = "Pipes joined.";
      return d;
    });
    if (msg) toast.success(msg);
  };
  // Live join preview: a dashed line from the pipe dot to the cursor, used both
  // while dragging the dot and after clicking it (click-then-click to join).
  dotStartRef.current = (edgeId, fx, fy) => {
    dragStartPt.current = rf.flowToScreenPosition({ x: fx, y: fy });
    startSnap(edgeId);
    setJoinFrom({ edgeId, fx, fy, click: false });
  };
  dotTapRef.current = (edgeId, fx, fy) => {
    dragStartPt.current = rf.flowToScreenPosition({ x: fx, y: fy });
    startSnap(edgeId);
    setJoinFrom({ edgeId, fx, fy, click: true });
    toast("Now click the pipe to join to. Esc to cancel.");
  };
  const onConnect = (raw: Connection) => {
    connectedRef.current = true;
    const from = dragFrom.current;
    dragFrom.current = null;
    const c: Connection =
      from && from.nodeId === raw.target && from.nodeId !== raw.source
        ? { source: raw.target, sourceHandle: raw.targetHandle, target: raw.source, targetHandle: raw.sourceHandle }
        : raw;
    if (!c.source || !c.target || c.source === c.target) return;
    let newId = "";
    update((d) => {
      // Parallel pipes are allowed: any number of edges may run between the same pair,
      // each on exactly the dots it was dragged between.
      for (const n of d.nodes) if (n.open && (n.id === c.source || n.id === c.target)) n.open = undefined;
      newId = `e${d.seq++}`;
      d.edges.push({
        id: newId,
        source: c.source!,
        target: c.target!,
        size: null,
        sourceHandle: toSourceHandle(c.sourceHandle ?? "s1"),
        targetHandle: toTargetHandle(c.targetHandle),
        userHandles: true,
      });
      d.lastRef = newId;
      return d;
    });
    setAddingFrom(null);
    setSel({ kind: "edge", id: newId });
    toast("Pipe added — set its size in the editor.");
  };
  const onReconnect = (old: { id: string }, c: Connection) => {
    connectedRef.current = true;
    dragFrom.current = null;
    if (old.id.startsWith("__") || !c.source || !c.target || c.source === c.target) return;
    update((d) => {
      const e = d.edges.find((x) => x.id === old.id);
      if (e)
        Object.assign(e, {
          source: c.source,
          target: c.target,
          sourceHandle: toSourceHandle(c.sourceHandle ?? "s1"),
          targetHandle: toTargetHandle(c.targetHandle),
          straight: undefined,
          userHandles: true,
        });
      return d;
    });
  };
  /** Screen point from a mouse/touch event ending a connection drag. */
  const eventPoint = (event: MouseEvent | TouchEvent) => {
    const t = "changedTouches" in event ? event.changedTouches[0] : null;
    return t ? { x: t.clientX, y: t.clientY } : { x: (event as MouseEvent).clientX, y: (event as MouseEvent).clientY };
  };
  // Dropping a new pipe's loose end onto another pipe joins them at a pipe union.
  const onConnectEnd = (event: MouseEvent | TouchEvent) => {
    const from = dragFrom.current;
    const landed = connectedRef.current;
    connectedRef.current = false;
    dragFrom.current = null;
    if (landed || !from) return;
    const p = eventPoint(event);
    const hit = nearestPipeAt(p.x, p.y, undefined, dragStartPt.current ?? undefined);
    if (!hit) {
      // Released on open canvas: leave a loose pipe end there, squared up with the start.
      const fp = rf.screenToFlowPosition(p);
      if (dragStartPt.current) {
        const sp = rf.screenToFlowPosition(dragStartPt.current);
        if (Math.abs(fp.x - sp.x) > Math.abs(fp.y - sp.y)) fp.y = sp.y; else fp.x = sp.x;
      }
      let newId = "";
      update((d) => {
        if (!d.nodes.some((n) => n.id === from.nodeId)) return d;
        const src = d.nodes.find((n) => n.id === from.nodeId);
        if (src?.open) src.open = undefined;
        const jid = `n${d.seq++}`;
        d.nodes.push({ id: jid, type: "junction", model: null, label: "", notes: "", locked: true, open: true, x: fp.x - 7, y: fp.y - 7 });
        const srcNode = rf.getNode(from.nodeId);
        const sbox = srcNode ? { ...srcNode.position, w: srcNode.measured?.width ?? srcNode.width ?? 176, h: srcNode.measured?.height ?? srcNode.height ?? 168 } : { x: fp.x, y: fp.y, w: 14, h: 14 };
        const jbox = { x: fp.x - 7, y: fp.y - 7, w: 14, h: 14 };
        newId = `e${d.seq++}`;
        d.edges.push({ id: newId, source: from.nodeId, target: jid, size: null, sourceHandle: src?.type === "junction" ? facingHandle(sbox, jbox, true) : toSourceHandle(from.handleId ?? "s1"), targetHandle: facingHandle(jbox, sbox, false), userHandles: true, orthogonal: true });
        d.lastRef = newId;
        return d;
      });
      if (newId) setSel({ kind: "edge", id: newId });
      return;
    }
    const fp = rf.screenToFlowPosition({ x: hit.x, y: hit.y });
    let msg = "";
    update((d) => {
      const e = d.edges.find((x) => x.id === hit.id);
      if (!e || e.source === from.nodeId || e.target === from.nodeId) return d;
      const jid = spliceJunction(d, hit.id, fp);
      if (!jid) return d;
      const srcBox = (() => { const n = rf.getNode(from.nodeId); return n ? { ...n.position, w: n.measured?.width ?? n.width ?? 176, h: n.measured?.height ?? n.height ?? 168 } : { x: fp.x, y: fp.y, w: 14, h: 14 }; })();
      const jbox = { x: fp.x - 7, y: fp.y - 7, w: 14, h: 14 };
      const newId = `e${d.seq++}`;
      d.edges.push({ id: newId, source: from.nodeId, target: jid, size: null, sourceHandle: toSourceHandle(from.handleId ?? "s1"), targetHandle: facingHandle(jbox, srcBox, false), userHandles: true, orthogonal: true });
      d.lastRef = newId;
      msg = "Pipes joined.";
      return d;
    });
    if (msg) toast.success(msg);
  };
  // Dropping a reconnected pipe end onto another pipe joins them at a pipe union.
  const onReconnectEnd = (event: MouseEvent | TouchEvent, edge: { id: string }, handleType: "source" | "target") => {
    const landed = connectedRef.current;
    connectedRef.current = false;
    dragFrom.current = null;
    if (landed || edge.id.startsWith("__")) return;
    const p = eventPoint(event);
    const hit = nearestPipeAt(p.x, p.y, edge.id);
    if (!hit) return;
    const fp = rf.screenToFlowPosition({ x: hit.x, y: hit.y });
    let msg = "";
    update((d) => {
      const e = d.edges.find((x) => x.id === edge.id);
      const hitEdge = d.edges.find((x) => x.id === hit.id);
      if (!e || !hitEdge) return d;
      const jid = spliceJunction(d, hit.id, fp);
      if (!jid) return d;
      const jbox = { x: fp.x - 7, y: fp.y - 7, w: 14, h: 14 };
      const otherEnd = rf.getNode(handleType === "source" ? e.target : e.source);
      const obox = otherEnd ? { ...otherEnd.position, w: otherEnd.measured?.width ?? otherEnd.width ?? 176, h: otherEnd.measured?.height ?? otherEnd.height ?? 168 } : jbox;
      if (handleType === "source") {
        e.source = jid;
        e.sourceHandle = facingHandle(jbox, obox, true);
      } else {
        e.target = jid;
        e.targetHandle = facingHandle(jbox, obox, false);
      }
      e.straight = undefined;
      e.userHandles = true;
      msg = "Pipes joined.";
      return d;
    });
    if (msg) toast.success(msg);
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

  // save / load / export
  const fileBase = (diagram.title || "airsketch").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "airsketch";
  const saveJson = () => {
    const blob = new Blob([JSON.stringify(diagram, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    download(url, `${fileBase}.json`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const loadJson = async (f: File) => {
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.nodes) || !Array.isArray(data.edges)) throw new Error("Not an AirSketch file");
      const saved = normalizeDiagram({ ...emptyDiagram(), ...data });
      const { pos } = computeLayout(saved);
      const boxes = new Map(saved.nodes.map((n) => {
        const p = n.locked && n.x !== undefined ? { x: n.x, y: n.y ?? 0 } : pos.get(n.id) ?? { x: 0, y: 0 };
        return [n.id, { ...p, w: n.w ?? 176, h: n.h ?? 168 }] as const;
      }));
      h.commit(repairSplitJunctions(saved, boxes));
      toast.success("Diagram loaded");
    } catch (e) {
      toast.error("Couldn't load file", { description: e instanceof Error ? e.message : undefined });
    }
  };
  const exportPng = async () => {
    try {
      const { url } = await renderDiagramPng(rfNodes, diagram.title);
      download(url, `${fileBase}.png`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Export failed"); }
  };
  const doPdf = async () => {
    try { await exportPdf(rfNodes, diagram.title, `${fileBase}.pdf`); } catch (e) { toast.error(e instanceof Error ? e.message : "Export failed"); }
  };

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

  // Ctrl/Cmd+C copies, Ctrl/Cmd+X cuts, Ctrl/Cmd+V pastes. Works for a single
  // selected component, a selected pipe, and a Select-area multi-selection.
  // Pipes between copied components come along; a pipe selected on its own can
  // be copied too, but it only pastes when both its components are in the copy.
  const clipboard = useRef<{ nodes: DNode[]; edges: DEdge[]; ends: Record<string, [{ x: number; y: number }, { x: number; y: number }]> }>({ nodes: [], edges: [], ends: {} });
  // Pipes caught by the last Select area box (pipes aren't React Flow selectable by box).
  const boxEdges = useRef<string[]>([]);
  const boxStart = useRef<{ x: number; y: number } | null>(null);
  const edgePathPoints = (id: string, samples = 40) => {
    const path = document.querySelector<SVGPathElement>(`.react-flow__edge[data-id="${CSS.escape(id)}"] path.react-flow__edge-path`)
      ?? document.querySelector<SVGPathElement>(`.react-flow__edge[data-id="${CSS.escape(id)}"] path`);
    const m = path?.getScreenCTM();
    if (!path || !m) return [];
    const len = path.getTotalLength();
    return Array.from({ length: samples + 1 }, (_, i) => {
      const p = path.getPointAtLength((len * i) / samples);
      return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
    });
  };
  const edgesInRect = (r: { x1: number; y1: number; x2: number; y2: number }) =>
    h.ref.current.edges.filter((e) => edgePathPoints(e.id).some((p) => p.x >= r.x1 && p.x <= r.x2 && p.y >= r.y1 && p.y <= r.y2)).map((e) => e.id);
  const markBoxEdges = (ids: string[]) => {
    document.querySelectorAll(".pipe-box-selected").forEach((el) => el.classList.remove("pipe-box-selected"));
    for (const id of ids) document.querySelector(`.react-flow__edge[data-id="${CSS.escape(id)}"]`)?.classList.add("pipe-box-selected");
  };
  // Last click on empty canvas: the spot where Ctrl+V drops the pasted copies.
  const pasteAt = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "c" || key === "x") {
        // everything highlighted via Select area, plus the panel-selected node
        const ids = new Set(rf.getNodes().filter((n) => n.selected && !n.id.startsWith("__")).map((n) => n.id));
        if (sel?.kind === "node") ids.add(sel.id);
        const nodes = h.ref.current.nodes.filter((x) => ids.has(x.id));
        // pipes: ones highlighted via Select area, the panel-selected pipe, and
        // every pipe whose two components are both being copied
        const edgeIds = new Set(rf.getEdges().filter((e2) => e2.selected).map((e2) => e2.id));
        if (sel?.kind === "edge") edgeIds.add(sel.id);
        for (const id of boxEdges.current) edgeIds.add(id);
        const edges = h.ref.current.edges.filter((e2) => edgeIds.has(e2.id) || (ids.has(e2.source) && ids.has(e2.target)));
        if (!nodes.length && !edges.length) return;
        e.preventDefault();
        const ends: Record<string, [{ x: number; y: number }, { x: number; y: number }]> = {};
        for (const e2 of edges) {
          const pts = edgePathPoints(e2.id, 1);
          if (pts.length === 2) ends[e2.id] = [rf.screenToFlowPosition(pts[0]!), rf.screenToFlowPosition(pts[1]!)];
        }
        clipboard.current = structuredClone({ nodes, edges, ends });
        const what = [
          nodes.length ? `${nodes.length} component${nodes.length > 1 ? "s" : ""}` : "",
          edges.length ? `${edges.length} pipe${edges.length > 1 ? "s" : ""}` : "",
        ].filter(Boolean).join(" and ");
        if (key === "x") {
          // cut: remove them (and their pipes) as one undo step
          const d = structuredClone(h.ref.current);
          let out = d;
          for (const n of nodes) out = removeNode(out, n.id);
          const gone = new Set(out.edges.map((e2) => e2.id));
          out.edges = out.edges.filter((e2) => !edgeIds.has(e2.id) || !gone.has(e2.id));
          h.commit(dropLooseEnds(out));
          setSel(null);
          boxEdges.current = []; markBoxEdges([]);
          rf.setNodes(rf.getNodes().map((n) => ({ ...n, selected: false })));
          rf.setEdges(rf.getEdges().map((e2) => ({ ...e2, selected: false })));
          toast(`Cut ${what} — Ctrl+V to paste`);
        } else {
          toast(`Copied ${what} — Ctrl+V to paste`);
        }
      } else if (key === "v") {
        const { nodes: srcs, edges: srcEdges, ends } = clipboard.current;
        if (!srcs.length && !srcEdges.length) return;
        e.preventDefault();
        const d = structuredClone(h.ref.current);
        const layoutPos = computeLayout(d).pos;
        const bases = srcs.map((src) => src.x !== undefined
          ? { x: src.x, y: src.y ?? 0 }
          : layoutPos.get(src.id) ?? { x: 0, y: 0 });
        // Pipe ends without a copied component become loose ends of the pasted pipe.
        const loose = Object.values(ends).flat();
        const all = [...bases, ...loose];
        // Drop at the last clicked canvas spot if there is one; otherwise next
        // to the originals. The group's top-left corner lands on the click.
        const anchor = pasteAt.current ?? {
          x: Math.min(...all.map((b) => b.x)) + 40,
          y: Math.min(...all.map((b) => b.y)) + 40,
        };
        const minX = Math.min(...all.map((b) => b.x));
        const minY = Math.min(...all.map((b) => b.y));
        const idMap = new Map<string, string>();
        const newIds: string[] = [];
        srcs.forEach((src, i) => {
          const id = `n${d.seq++}`;
          const base = bases[i]!;
          d.nodes.push({ ...structuredClone(src), id, locked: true, x: anchor.x + (base.x - minX), y: anchor.y + (base.y - minY) });
          idMap.set(src.id, id);
          newIds.push(id);
        });
        // recreate the copied pipes between the pasted components
        const looseEnd = (p: { x: number; y: number } | undefined) => {
          if (!p) return undefined;
          const id = `n${d.seq++}`;
          d.nodes.push({ id, type: "junction", model: null, label: "", notes: "", locked: true, open: true, x: anchor.x + (p.x - minX) - 7, y: anchor.y + (p.y - minY) - 7 });
          return id;
        };
        let pastedPipes = 0;
        for (const e2 of srcEdges) {
          const end = ends[e2.id];
          const source = idMap.get(e2.source) ?? looseEnd(end?.[0]);
          const target = idMap.get(e2.target) ?? looseEnd(end?.[1]);
          if (!source || !target) continue;
          const fresh: DEdge = { ...structuredClone(e2), id: `e${d.seq++}`, source, target, route: undefined };
          if (!idMap.has(e2.source)) fresh.sourceHandle = "s1";
          if (!idMap.has(e2.target)) fresh.targetHandle = "t1";
          d.edges.push(fresh);
          d.lastRef = fresh.id;
          pastedPipes++;
        }
        pasteAt.current = null;
        if (newIds.length) d.lastRef = newIds[newIds.length - 1]!;
        h.commit(renumber(d));
        setSel(newIds.length === 1 ? { kind: "node", id: newIds[0]! } : !newIds.length && pastedPipes === 1 && d.lastRef ? { kind: "edge", id: d.lastRef } : null);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [sel, h, rf]);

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

  return (
    <div className="flex h-dvh flex-col bg-background">
      {/* Top bar */}
      <header className="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2">
        <div className="flex items-center gap-2 pr-2">
          <div className="flex h-7 w-7 items-center justify-center rounded bg-primary font-mono text-xs font-bold text-primary-foreground">AS</div>
          <span className="hidden font-semibold tracking-tight sm:inline">AirSketch</span>
        </div>
        <Input
          aria-label="Diagram title"
          value={diagram.title}
          onChange={(e) => h.replace({ ...h.ref.current, title: e.target.value })}
          className="h-8 w-full min-w-0 flex-1 font-medium sm:max-w-xs"
        />
        <div className="flex flex-wrap items-center gap-1">
          <Button size="sm" variant="outline" onClick={() => { setLibrary(saveCurrent()); setLibOpen(true); }} aria-label="My diagrams"><FolderOpen /> <span className="hidden md:inline">Diagrams ({library.length})</span></Button>
          <Button size="sm" variant="outline" onClick={saveNow} aria-label="Save"><Save /> <span className="hidden md:inline">Save</span></Button>
          <DiagramLibrary open={libOpen} onOpenChange={setLibOpen} list={library} currentId={currentId} onOpen={openDiagram} onNew={newDiagram} onDuplicate={duplicateDiagram} onDelete={deleteDiagram} />
          <Button size="sm" variant="ghost" onClick={h.undo} disabled={!h.canUndo} aria-label="Undo"><Undo2 /> <span className="hidden lg:inline">Undo</span></Button>
          <Button size="sm" variant="ghost" onClick={h.redo} disabled={!h.canRedo} aria-label="Redo"><Redo2 /> <span className="hidden lg:inline">Redo</span></Button>
          <div className="mx-1 h-5 w-px bg-border" />
          {/* View option, kept in the top bar so the equipment panel can never
              cover it the way it covers the canvas toolbar's last buttons. */}
          <Button size="sm" variant={showNums ? "default" : "ghost"} onClick={() => { const next = !showNums; setShowNums(next); localStorage.setItem(NUMS, next ? "on" : "off"); }} aria-pressed={showNums} title="Show or hide the number badges on components">
            <ListOrdered /> <span className="hidden md:inline">Numbers</span>
          </Button>
          <Button size="sm" variant="outline" onClick={saveJson}><Download /> <span className="hidden md:inline">Save JSON</span></Button>
          <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}><Upload /> <span className="hidden md:inline">Load JSON</span></Button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) loadJson(f); e.target.value = ""; }} />
          <Button size="sm" variant="outline" onClick={exportPng}><ImageIcon /> <span className="hidden md:inline">PNG</span></Button>
          <Button size="sm" variant="outline" onClick={doPdf}><FileText /> <span className="hidden md:inline">PDF</span></Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Canvas */}
        <div className="relative h-[55dvh] min-h-0 bg-canvas md:h-auto md:flex-[7]">
          <ReactFlow
            className={cn(!dragging && "rf-auto", (eraseMode || selectMode) && "cursor-crosshair")}
            nodes={rfNodes}
            edges={built.edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onNodeDragStart={(_, n) => { setDragging(true); if (n.type === "junction") { dragStartPt.current = null; startSnap(built.edges.find((e) => e.source === n.id || e.target === n.id)?.id); } }}
            onNodeDragStop={onDragStop}
            onConnectStart={(ev, p) => { connectedRef.current = false; startSnap(); { const t = ev && "touches" in ev ? ev.touches[0] : (ev as MouseEvent | null); const hEl = (ev?.target as HTMLElement | null)?.closest?.(".react-flow__handle"); const r = hEl?.getBoundingClientRect(); dragStartPt.current = r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : t ? { x: t.clientX, y: t.clientY } : null; } dragFrom.current = p.nodeId ? { nodeId: p.nodeId, handleId: p.handleId } : null; }}
            onConnect={onConnect}
            onConnectEnd={onConnectEnd}
            onReconnect={onReconnect}
            onReconnectStart={(_, edge) => { connectedRef.current = false; dragStartPt.current = null; startSnap(edge.id); }}
            onReconnectEnd={onReconnectEnd}
            edgesReconnectable={!eraseMode}
            elevateEdgesOnSelect
            reconnectRadius={8}
            connectionMode={ConnectionMode.Loose}
            connectionRadius={40}
            connectionLineStyle={{ stroke: "var(--pipe)", strokeWidth: 3, strokeDasharray: "6 4" }}
            onNodeClick={(_, n) => !eraseMode && n.type !== "textbox" && n.type !== "junction" && setSel({ kind: "node", id: n.id })}
            onEdgeClick={(ev, e) => {
              const j = joinFromRef.current;
              if (j?.click) {
                setJoinFrom(null); setCursor(null); snapActive.current = false; setSnapHint(null);
                document.querySelectorAll(".pipe-snap-target").forEach((el) => el.classList.remove("pipe-snap-target"));
                if (e.id !== j.edgeId) joinPipesRef.current(j.edgeId, ev.clientX, ev.clientY, j.fx, j.fy);
                return;
              }
              if (e.id.startsWith("__")) return;
              if (eraseMode) {
                update((d) => dropLooseEnds({ ...d, edges: d.edges.filter((x) => x.id !== e.id) }));
                toast("Pipe deleted. Undo to restore.");
                return;
              }
              setSel({ kind: "edge", id: e.id });
            }}
            onPaneClick={(e) => {
              if (joinFromRef.current?.click) { setJoinFrom(null); setCursor(null); snapActive.current = false; setSnapHint(null); document.querySelectorAll(".pipe-snap-target").forEach((el) => el.classList.remove("pipe-snap-target")); return; } pasteAt.current = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }); boxEdges.current = []; markBoxEdges([]); setSel(null); setAddingFrom(null); setLineSel(null); }}
            selectionOnDrag={eraseMode || selectMode}
            panOnDrag={!eraseMode && !selectMode}
            nodesDraggable={!eraseMode}
            selectionKeyCode="Shift"
            multiSelectionKeyCode={["Meta", "Control"]}
            onSelectionChange={({ nodes }) => { eraseSel.current = nodes.map((n) => n.id).filter((id) => !id.startsWith("__")); }}
            onSelectionStart={(ev) => { boxStart.current = { x: ev.clientX, y: ev.clientY }; }}
            onSelectionEnd={(ev) => {
              const ids = eraseSel.current;
              const st = boxStart.current;
              boxStart.current = null;
              const pipes = st ? edgesInRect({ x1: Math.min(st.x, ev.clientX), y1: Math.min(st.y, ev.clientY), x2: Math.max(st.x, ev.clientX), y2: Math.max(st.y, ev.clientY) }) : [];
              if (eraseMode) {
                eraseSel.current = [];
                if (!ids.length && !pipes.length) return;
                update((d) => { const out = ids.reduce((acc, id) => removeAny(acc, id), d); return dropLooseEnds({ ...out, edges: out.edges.filter((x) => !pipes.includes(x.id)) }); });
                setSel(null);
                // One erase does the job: leave erase mode so the Done erasing button goes away.
                setEraseMode(false);
                rf.setNodes(rf.getNodes().map((n) => ({ ...n, selected: false })));
                const count = ids.length + pipes.length;
                toast(`Deleted ${count} item${count > 1 ? "s" : ""}. Undo to restore.`);
                return;
              }
              boxEdges.current = pipes;
              markBoxEdges(pipes);
              // One box does the job: flip the button back to "Select area", but keep the
              // items highlighted so any one of them can still drag the whole group.
              if (selectMode && (ids.length || pipes.length)) setSelectMode(false);
            }}
            deleteKeyCode={["Backspace", "Delete"]}
            onNodesDelete={(deleted) => {
              const ids = deleted.map((n) => n.id).filter((id) => !id.startsWith("__"));
              if (!ids.length) return;
              update((d) => ids.reduce((acc, id) => removeAny(acc, id), d));
              setSel((s) => (s && s.kind === "node" && ids.includes(s.id) ? null : s));
              toast(`Deleted ${ids.length} item${ids.length > 1 ? "s" : ""}. Undo to restore.`);
            }}
            onEdgesDelete={(deleted) => {
              const ids = deleted.map((e) => e.id).filter((id) => !id.startsWith("__"));
              if (!ids.length) return;
              update((d) => dropLooseEnds({ ...d, edges: d.edges.filter((e) => !ids.includes(e.id)) }));
              setSel((s) => (s && s.kind === "edge" && ids.includes(s.id) ? null : s));
              toast("Pipe deleted. Undo to restore.");
            }}
            minZoom={0.2}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={20} size={1.2} color="var(--grid)" />
            <Controls showInteractive={false} position="bottom-left" />
            <DottedLines lines={diagram.lines ?? []} nitrogenEdges={built.nitrogenEdgeIds} selectedId={lineSel} version={rfNodes} onSelect={(id) => { setLineSel(id); if (id) setSel(null); }} onChange={changeLine} onDelete={deleteLine} />
          </ReactFlow>
          {joinFrom && cursor && (() => {
            const a = rf.flowToScreenPosition({ x: joinFrom.fx, y: joinFrom.fy });
            const b = snapHint ?? cursor;
            return (
              <svg aria-hidden className="pointer-events-none fixed inset-0 z-40 h-screen w-screen">
                <path d={`M ${a.x} ${a.y} L ${b.x} ${a.y} L ${b.x} ${b.y}`} fill="none" stroke="var(--primary)" strokeWidth={2.5} strokeDasharray="6 4" />
                <circle cx={a.x} cy={a.y} r={5} fill="var(--primary)" />
              </svg>
            );
          })()}
          {snapHint && (
            <div
              aria-hidden
              className="pointer-events-none fixed z-50 h-5 w-5 -translate-x-1/2 -translate-y-1/2 animate-pulse rounded-full border-[3px] border-primary bg-primary/25 shadow-[0_0_10px_var(--primary)]"
              style={{ left: snapHint.x, top: snapHint.y }}
            />
          )}

          <div className="absolute left-3 top-3 flex max-w-[calc(100%-1.5rem)] flex-wrap gap-2">
            <Button size="sm" variant="secondary" className="shadow-sm" onClick={() => addNode()}><Plus /> Equipment</Button>
            <Button size="sm" variant="secondary" className="shadow-sm" onClick={addPipe} title="Add a pipe you can drag onto equipment or other pipes"><Spline /> Pipe</Button>
            <Button size="sm" variant="secondary" className="shadow-sm" onClick={addLine} title="Add a dotted line you can attach to pipes">
              <Minus className="[stroke-dasharray:3_3]" /> Dotted line
            </Button>
            <Button size="sm" variant="secondary" className="shadow-sm" onClick={addText}><Type /> Text</Button>
            <Button size="sm" variant={selectMode ? "default" : "secondary"} className="shadow-sm" onClick={() => { const off = selectMode; setSelectMode(!off); setEraseMode(false); if (off) rf.setNodes(rf.getNodes().map((n) => ({ ...n, selected: false }))); }} aria-pressed={selectMode}>
              <BoxSelect /> {selectMode ? "Done selecting" : "Select area"}
            </Button>
            <Button size="sm" variant={eraseMode ? "destructive" : "secondary"} className="shadow-sm" onClick={() => { setEraseMode((v) => !v); setSelectMode(false); rf.setNodes(rf.getNodes().map((n) => ({ ...n, selected: false }))); }} aria-pressed={eraseMode}>
              <Eraser /> {eraseMode ? "Done erasing" : "Erase area"}
            </Button>
          </div>
          {eraseMode && (
            <div className="pointer-events-none absolute left-1/2 top-14 -translate-x-1/2 rounded-md bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-sm">
              Drag a box over equipment to delete it
            </div>
          )}
          {selectMode && (
            <div className="pointer-events-none absolute left-1/2 top-14 -translate-x-1/2 rounded-md bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-sm">
              Drag a box over items to highlight them, then drag any one to move the group
            </div>
          )}

          {diagram.nodes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <Button size="sm" variant="outline" className="pointer-events-auto shadow-sm" onClick={runSample}><Sparkles /> Load sample system</Button>
            </div>
          )}

          {(selNode || selEdge) && (
            <div className="absolute right-3 top-3 w-72 max-w-[calc(100%-1.5rem)] rounded-md border bg-card p-4 shadow-lg">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold">{selNode ? "Equipment" : selEdge?.dashed ? "Dotted line" : "Pipe"}</h3>
                <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setSel(null)} aria-label="Close"><X /></Button>
              </div>
              {selNode && (
                <NodeEditor
                  key={selNode.id}
                  node={selNode}
                  onChange={(f) => update((d) => { const n = d.nodes.find((x) => x.id === selNode.id); if (n) Object.assign(n, f); d.lastRef = selNode.id; return d; })}
                  onDelete={() => { update((d) => removeNode(d, selNode.id)); setSel(null); }}
                  onUnlock={() => update((d) => { const n = d.nodes.find((x) => x.id === selNode.id); if (n) n.locked = false; return d; })}
                  onAddPipe={() => startAddPipe(selNode.id)}
                  onDone={() => setSel(null)}
                />
              )}
              {selEdge && (
                <EdgeEditor
                  key={selEdge.id}
                  label={`${nodeName(diagram.nodes.find((n) => n.id === selEdge.source)!)} → ${nodeName(diagram.nodes.find((n) => n.id === selEdge.target)!)}`}
                  size={selEdge.size}
                  runs={runCounts[selEdge.id] ?? 1}
                  segmentSizes={selEdge.segmentSizes ?? []}
                  onSegmentChange={(i, v) => update((d) => { const e = d.edges.find((x) => x.id === selEdge.id); if (e) { const a = [...(e.segmentSizes ?? [])]; while (a.length <= i) a.push(null); a[i] = v; e.segmentSizes = a.some((x) => x != null) ? a : undefined; } d.lastRef = selEdge.id; return d; })}
                  dashed={!!selEdge.dashed}
                  onToggleDashed={() => update((d) => { const e = d.edges.find((x) => x.id === selEdge.id); if (e) e.dashed = e.dashed ? undefined : true; return d; })}
                  onChange={(size) => update((d) => { const e = d.edges.find((x) => x.id === selEdge.id); if (e) { e.size = size; e.segmentSizes = undefined; } d.lastRef = selEdge.id; return d; })}
                  onStraighten={() => update((d) => { const e = d.edges.find((x) => x.id === selEdge.id); if (e) { e.straight = true; e.route = undefined; } return d; })}
                  onDelete={() => { update((d) => ({ ...d, edges: d.edges.filter((e) => e.id !== selEdge.id) })); setSel(null); }}
                  onDone={() => setSel(null)}
                />
              )}
            </div>
          )}

          {lineSel && !selNode && !selEdge && diagram.lines?.some((l) => l.id === lineSel) && (
            <div className="absolute right-3 top-3 w-72 max-w-[calc(100%-1.5rem)] rounded-md border bg-card p-4 shadow-lg">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold">Dotted line</h3>
                <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setLineSel(null)} aria-label="Close"><X /></Button>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" className="flex-1" onClick={() => straightenLine(lineSel)}>Straighten</Button>
                <Button size="sm" variant="destructive" className="flex-1" onClick={() => deleteLine(lineSel)}>Delete</Button>
              </div>
            </div>
          )}
        </div>

        {/* Command panel */}
        <aside className="flex min-h-0 flex-1 flex-col border-t bg-card md:flex-[3] md:border-l md:border-t-0">
          <div className="space-y-3 border-b p-4">
            <div className="flex items-center gap-3">
              <Button
                size="icon"
                variant={speech.listening || speech.intro ? "destructive" : "default"}
                className={cn("h-12 w-12 shrink-0 rounded-full", speech.listening && "animate-listening")}
                onClick={() => speech.toggle()}
                disabled={!speech.supported}
                aria-label={speech.listening || speech.intro ? "Stop listening" : "Start listening"}
              >
                {speech.listening || speech.intro ? <MicOff className="size-5" /> : <Mic className="size-5" />}
              </Button>
              <div className="min-w-0 flex-1 text-sm">
                {!speech.supported ? (
                  <span className="text-muted-foreground">Voice isn't supported in this browser. Type below.</span>
                ) : speech.intro ? (
                  <span className="flex items-center gap-2 font-medium text-live"><span className="h-2 w-2 animate-pulse rounded-full bg-live" /> Get ready…</span>
                ) : speech.listening ? (
                  <span className="flex items-center gap-2 font-medium text-live"><span className="h-2 w-2 animate-pulse rounded-full bg-live" /> Listening…</span>
                ) : (
                  <span className="text-muted-foreground">Tap the mic and talk through the setup.</span>
                )}
                {busy > 0 && <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Updating diagram…</span>}
              </div>
            </div>
            <div className={cn("min-h-12 rounded border bg-muted px-3 py-2 font-mono text-sm", !speech.interim && "text-muted-foreground")}>
              {speech.interim || "Live transcript appears here"}
            </div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
              <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a command and press Enter" />
              <Button type="submit" size="icon" aria-label="Send" disabled={!text.trim()}><Send /></Button>
            </form>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {diagram.questions.length > 0 && (
              <section className="border-b p-4">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Open questions</h4>
                <ul className="space-y-1.5">
                  {diagram.questions.map((q) => (
                    <li key={q.id} className="flex items-start gap-2 rounded border border-warning bg-warning-soft px-2 py-1.5 text-sm">
                      <span className="flex-1">{q.text}</span>
                      <button className="text-muted-foreground hover:text-foreground" aria-label="Dismiss" onClick={() => update((d) => ({ ...d, questions: d.questions.filter((x) => x.id !== q.id) }))}><X className="size-4" /></button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="p-4">
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Command log</h4>
              {log.length === 0 && <p className="text-sm text-muted-foreground">No commands yet.</p>}
              <ul className="space-y-2">
                {log.map((e) => (
                  <li key={e.id} className="rounded border p-2.5 text-sm">
                    <div className="flex items-start gap-2">
                      <span className="flex-1 font-medium">“{e.text}”</span>
                      {e.status === "pending" && <Loader2 className="mt-0.5 size-4 animate-spin text-muted-foreground" />}
                    </div>
                    {e.status === "error" && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-destructive">
                        <span className="text-xs">{e.error}</span>
                        <Button size="sm" variant="outline" className="h-7" onClick={() => runCommand(e.text, e.id)}><RotateCcw /> Retry</Button>
                      </div>
                    )}
                    {e.summary.length > 0 && (
                      <p className={cn("mt-1 text-xs", e.status === "nochange" ? "italic text-muted-foreground" : "text-steel")}>{e.summary.join(" ")}</p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </aside>
      </div>

      <AddEdgeDialog
        open={edgeDialog}
        onOpenChange={setEdgeDialog}
        nodes={[...diagram.nodes].sort((a, b) => (a.num ?? 0) - (b.num ?? 0)).map((n) => ({ id: n.id, num: n.num, type: TYPE_LABELS[n.type] ?? n.type }))}
        onAdd={(source, target, size, dashed) => update((d) => { const id = `e${d.seq++}`; d.edges.push({ id, source, target, size, ...(dashed ? { dashed: true } : {}) }); d.lastRef = id; return d; })}
      />
    </div>
  );
}

function NodeEditor({ node, onChange, onDelete, onUnlock, onAddPipe, onDone }: {
  node: Diagram["nodes"][number];
  onChange: (f: Partial<Diagram["nodes"][number]>) => void;
  onDelete: () => void;
  onUnlock: () => void;
  onAddPipe: () => void;
  onDone: () => void;
}) {
  const [model, setModel] = useState(node.model ?? "");
  const [notes, setNotes] = useState(node.notes);

  // Enter saves what you typed and closes the Equipment panel.
  // In Notes, Enter starts a new line — press Cmd/Ctrl+Enter there to save and close.
  const save = () => {
    const m = model.trim();
    const f: Partial<Diagram["nodes"][number]> = {};
    if (m !== (node.model ?? "")) f.model = m || null;
    if (notes !== node.notes) f.notes = notes;
    if (Object.keys(f).length > 0) onChange(f);
  };
  const finish = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    const t = e.target as HTMLElement;
    // Enter inside the Type dropdown opens or picks from it — don't close the panel.
    if (t.matches('button[role="combobox"]') || t.closest('[role="listbox"], [data-radix-popper-content-wrapper]')) return;
    if (t.tagName === "TEXTAREA" && !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    save();
    onDone();
  };
  return (
    <div className="space-y-3" onKeyDown={finish}>
      <div className="space-y-1">
        <Label className="text-xs">Type</Label>
        <Select value={node.type} onValueChange={(v) => onChange(v === "valve" && !node.label.trim() ? { type: v as NodeType, label: "Valve" } : { type: v as NodeType })}>
          <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            {NODE_TYPES.map((t) => <SelectItem key={t} value={t}>{TYPE_LABELS[t] ?? t}</SelectItem>)}
            {!NODE_TYPES.includes(node.type) && <SelectItem value={node.type}>{TYPE_LABELS[node.type] ?? node.type}</SelectItem>}
          </SelectContent>
        </Select>
        {node.type === "compressor" && (
          <div className="flex gap-1.5 pt-1.5">
            {([["tank-mounted", "Tank mounted"], ["piston", "Piston"]] as const).map(([v, label]) => (
              <button
                key={v}
                className={cn("flex-1 rounded border px-2 py-1 text-xs hover:bg-accent", node.variant === v ? "border-primary bg-accent font-medium" : "bg-background")}
                onClick={() => onChange({ variant: node.variant === v ? undefined : v })}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Model</Label>
        <Input
          value={model}
          placeholder="Unknown"
          onChange={(e) => setModel(e.target.value)}
          onBlur={() => model.trim() !== (node.model ?? "") && onChange({ model: model.trim() || null })}
          className="font-mono"
        />
        <div className="flex flex-wrap gap-1 pt-1">
          {KNOWN_MODELS.map((m) => (
            <button key={m.model} className={cn("rounded border px-1.5 py-0.5 font-mono text-[11px] hover:bg-accent", node.model === m.model && "border-primary bg-accent")}
              onClick={() => { setModel(m.model); onChange({ model: m.model, type: m.type }); }}>{m.model}</button>
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Notes</Label>
        <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== node.notes && onChange({ notes })} />
      </div>
      <div className="space-y-1">

        <div className="flex items-center justify-between">
          <Label className="text-xs">Size</Label>
          <span className="font-mono text-xs text-muted-foreground">
            {node.w ? `${Math.round(node.w)} × ${Math.round(node.h ?? 0)} px` : "Default"}
          </span>
        </div>
        <Button size="sm" variant="outline" className="w-full" disabled={!node.w}
          onClick={() => onChange({ w: undefined, h: undefined })}>
          <RotateCcw /> Reset size
        </Button>
      </div>
      <Button size="sm" variant="outline" className="w-full" onClick={onAddPipe}><Plus /> Add pipe — drag to another machine</Button>
      <div className="flex justify-between gap-2">
        {node.locked ? <Button size="sm" variant="ghost" onClick={onUnlock}>Auto-position</Button> : <span />}
        <Button size="sm" variant="destructive" onClick={onDelete}><Trash2 /> Delete</Button>
      </div>
    </div>
  );
}

const SIZES = ["1/4", "3/8", "1/2", "3/4", "1", "1-1/4", "1-1/2", "2", "2-1/2", "3", "4"];

function EdgeEditor({ label, size, runs, segmentSizes, onSegmentChange, dashed, onToggleDashed, onChange, onDelete, onDone, onStraighten }: { label: string; size: string | null; runs: number; segmentSizes: (string | null)[]; onSegmentChange: (i: number, s: string | null) => void; dashed: boolean; onToggleDashed: () => void; onChange: (s: string | null) => void; onDelete: () => void; onDone: () => void; onStraighten: () => void }) {
  const [v, setV] = useState(size ?? "");

  // Enter saves the size you typed (or picks the size you're sitting on) and closes the Pipe panel.
  const save = () => {
    const m = v.trim();
    if (m !== (size ?? "")) onChange(m || null);
  };
  const finish = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    const t = e.target as HTMLElement;
    const chip = t.closest("button[data-size]");
    // Enter while sitting on a size chip: apply that size, then close.
    if (chip) {
      e.preventDefault();
      const s = chip.getAttribute("data-size");
      if (s) { setV(s); onChange(s); }
      onDone();
      return;
    }
    // Other buttons (Delete pipe) keep their normal Enter behaviour.
    if (t.tagName === "BUTTON") return;
    e.preventDefault();
    save();
    onDone();
  };
  return (
    <div className="space-y-3" onKeyDown={finish}>
      <p className="font-mono text-xs text-muted-foreground">{label}</p>
      <div className="space-y-1">
        <Label className="text-xs">Pipe size (inches)</Label>
        <Input value={v} placeholder="Unknown" className="font-mono" onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() !== (size ?? "") && onChange(v.trim() || null)} />
        <div className="flex flex-wrap gap-1 pt-1">
          {SIZES.map((s) => (
            <button key={s} data-size={s} className={cn("rounded border px-1.5 py-0.5 font-mono text-[11px] hover:bg-accent", size === s && "border-primary bg-accent")} onClick={() => { setV(s); onChange(s); }}>{formatSize(s)}</button>
          ))}
        </div>
      </div>
      {runs > 1 && (
        <div className="space-y-1.5">
          <Label className="text-xs">Each straight length</Label>
          {Array.from({ length: runs }, (_, i) => {
            const cur = segmentSizes[i] ?? null;
            return (
              <div key={i} className="flex items-center gap-2">
                <span className="w-14 shrink-0 text-xs text-muted-foreground">Length {i + 1}</span>
                <select className="h-7 flex-1 rounded border bg-background px-1 font-mono text-xs" value={cur ?? ""}
                  onChange={(e) => onSegmentChange(i, e.target.value || null)}>
                  <option value="">Same as pipe{size ? ` (${formatSize(size)})` : ""}</option>
                  {SIZES.map((s) => <option key={s} value={s}>{formatSize(s)}</option>)}
                </select>
              </div>
            );
          })}
        </div>
      )}
      <div className="flex justify-between gap-2">
        <Button size="sm" variant="outline" onClick={onStraighten}><MoveHorizontal /> Straighten</Button>
        <Button size="sm" variant="destructive" onClick={onDelete}><Trash2 /> Delete</Button>
      </div>
    </div>
  );
}

function AddEdgeDialog({ open, onOpenChange, nodes, onAdd }: {
  open: boolean; onOpenChange: (o: boolean) => void; nodes: { id: string; num: number | undefined; type: string }[]; onAdd: (s: string, t: string, size: string | null, dashed: boolean) => void;
}) {
  const [s, setS] = useState("");
  const [t, setT] = useState("");
  const [size, setSize] = useState("");
  const [dashed, setDashed] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Add pipe</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {[["From", s, setS], ["To", t, setT]].map(([l, v, set]) => (
            <div key={l as string} className="space-y-1">
              <Label className="text-xs">{l as string}</Label>
              <Select value={v as string} onValueChange={set as (v: string) => void}>
                <SelectTrigger><SelectValue placeholder="Choose equipment" /></SelectTrigger>
                <SelectContent>
                  {nodes.map((n) => (
                    <SelectItem key={n.id} value={n.id}>
                      <span className="font-mono text-xs text-muted-foreground">{n.num ?? "?"}</span>
                      <span className="ml-2">{n.type}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
          <div className="space-y-1">
            <Label className="text-xs">Pipe size (inches, optional)</Label>
            <Input value={size} onChange={(e) => setSize(e.target.value)} placeholder="e.g. 1" className="font-mono" />
          </div>
        </div>
        <DialogFooter>
          <Button disabled={!s || !t || s === t} onClick={() => { onAdd(s, t, size.trim() || null, dashed); onOpenChange(false); setS(""); setT(""); setSize(""); setDashed(false); }}>{dashed ? "Add dotted line" : "Add pipe"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AirSketchApp() {
  return (
    <ReactFlowProvider>
      <Editor />
    </ReactFlowProvider>
  );
}


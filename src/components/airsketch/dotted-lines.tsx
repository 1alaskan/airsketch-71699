import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReactFlow, useStore, ViewportPortal } from "@xyflow/react";
import type { DLine, DLineEnd } from "@/lib/airsketch/types";

type Pt = { x: number; y: number };
const SNAP_PX = 26;

/** Position of an end: grounded ends follow their pipe's drawn path or their equipment dot. */
function resolveEnd(end: DLineEnd, toFlow: (s: Pt) => Pt): Pt {
  if (end.edge && end.t !== undefined) {
    const path = document.querySelector<SVGPathElement>(`.react-flow__edge[data-id="${CSS.escape(end.edge)}"] .react-flow__edge-path`);
    if (path) {
      const p = path.getPointAtLength(path.getTotalLength() * end.t);
      return { x: p.x, y: p.y };
    }
  }
  if (end.node) {
    const sel = `.react-flow__node[data-id="${CSS.escape(end.node)}"] .react-flow__handle${end.handle ? `[data-handleid="${CSS.escape(end.handle)}"]` : ""}`;
    const h = document.querySelector<HTMLElement>(sel);
    if (h) {
      const r = h.getBoundingClientRect();
      return toFlow({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    }
  }
  return { x: end.x, y: end.y };
}

/** Ground an end on the nearest pipe point or equipment dot, if close enough. */
function snapEnd(p: Pt, zoom: number, toFlow: (s: Pt) => Pt): DLineEnd {
  const limit = SNAP_PX / zoom;
  let best: DLineEnd | null = null;
  let bestD = limit;
  for (const el of Array.from(document.querySelectorAll<SVGGElement>(".react-flow__edge"))) {
    const id = el.getAttribute("data-id");
    const path = el.querySelector<SVGPathElement>(".react-flow__edge-path");
    if (!id || id.startsWith("__") || !path) continue;
    const len = path.getTotalLength();
    const steps = Math.max(40, Math.ceil(len / 4));
    for (let i = 0; i <= steps; i++) {
      const q = path.getPointAtLength((len * i) / steps);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bestD) { bestD = d; best = { x: q.x, y: q.y, edge: id, t: i / steps }; }
    }
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(".react-flow__node-equipment .react-flow__handle"))) {
    const r = el.getBoundingClientRect();
    const q = toFlow({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bestD) {
      bestD = d;
      const node = el.closest(".react-flow__node")?.getAttribute("data-id") ?? undefined;
      const handle = el.getAttribute("data-handleid") ?? undefined;
      best = { x: q.x, y: q.y, node, handle };
    }
  }
  return best ?? { x: p.x, y: p.y };
}

type Drag = { id: string; part: "a" | "b" | "body"; start: Pt; a: DLineEnd; b: DLineEnd };

export function DottedLines({ lines, nitrogenEdges, selectedId, version, onSelect, onChange, onDelete }: {
  lines: DLine[];
  /** Ids of pipes carrying nitrogen, so a line grounded on one is drawn green too. */
  nitrogenEdges: Set<string>;
  selectedId: string | null;
  version: unknown;
  onSelect: (id: string | null) => void;
  onChange: (id: string, a: DLineEnd, b: DLineEnd) => void;
  onDelete: (id: string) => void;
}) {
  const rf = useReactFlow();
  const zoom = useStore((s) => s.transform[2]);
  const [pos, setPos] = useState<Record<string, { a: Pt; b: Pt }>>({});
  const [drag, setDrag] = useState<(Drag & { cur: { a: DLineEnd; b: DLineEnd } }) | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;

  // Re-read grounded ends from the drawn pipes after every change.
  useLayoutEffect(() => {
    let raf = 0;
    const run = () => {
      const toFlow = (s: Pt) => rf.screenToFlowPosition(s);
      const next: Record<string, { a: Pt; b: Pt }> = {};
      for (const l of lines) next[l.id] = { a: resolveEnd(l.a, toFlow), b: resolveEnd(l.b, toFlow) };
      setPos(next);
    };
    run();
    raf = requestAnimationFrame(() => { run(); raf = requestAnimationFrame(run); });
    const t = setTimeout(run, 400);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [lines, version]);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const dx = p.x - d.start.x;
      const dy = p.y - d.start.y;
      const shift = (end: DLineEnd): DLineEnd => ({ x: end.x + dx, y: end.y + dy });
      const cur = d.part === "body" ? { a: shift(d.a), b: shift(d.b) } : d.part === "a" ? { a: { x: p.x, y: p.y }, b: d.b } : { a: d.a, b: { x: p.x, y: p.y } };
      setDrag({ ...d, cur });
    };
    const up = () => {
      const d = dragRef.current;
      setDrag(null);
      if (!d) return;
      let { a, b } = d.cur;
      const toFlow = (s: Pt) => rf.screenToFlowPosition(s);
      if (d.part === "a") a = snapEnd(a, zoom, toFlow);
      if (d.part === "b") b = snapEnd(b, zoom, toFlow);
      if (d.part === "body") { a = snapEnd(a, zoom, toFlow); b = snapEnd(b, zoom, toFlow); }
      const moved = a.x !== d.a.x || a.y !== d.a.y || b.x !== d.b.x || b.y !== d.b.y || a.edge !== d.a.edge || b.edge !== d.b.edge;
      if (moved) onChange(d.id, a, b);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
  }, [drag !== null, rf, zoom, onChange]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!selectedId) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); onDelete(selectedId); }
      if (e.key === "Escape") onSelect(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [selectedId, onDelete, onSelect]);

  const begin = (l: DLine, part: Drag["part"], e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect(l.id);
    const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const shown = pos[l.id] ?? { a: l.a, b: l.b };
    const a = { x: shown.a.x, y: shown.a.y };
    const b = { x: shown.b.x, y: shown.b.y };
    // Keep grounding on the pipe unless that end is moved.
    const keepA = part === "b" ? { ...l.a, ...a } : a;
    const keepB = part === "a" ? { ...l.b, ...b } : b;
    setDrag({ id: l.id, part, start: p, a: keepA, b: keepB, cur: { a: keepA, b: keepB } });
  };

  const r = 3.5 / Math.max(zoom, 0.4);
  return (
    <ViewportPortal>
      <svg className="dotted-lines-layer" style={{ position: "absolute", left: 0, top: 0, width: 1, height: 1, overflow: "visible", pointerEvents: "none", zIndex: 5 }}>
        {lines.map((l) => {
          const live = drag?.id === l.id ? drag.cur : null;
          const a = live ? live.a : pos[l.id]?.a ?? l.a;
          const b = live ? live.b : pos[l.id]?.b ?? l.b;
          const sel = selectedId === l.id;
          // An end resting on a nitrogen pipe makes the whole line green.
          const green = (!!l.a.edge && nitrogenEdges.has(l.a.edge)) || (!!l.b.edge && nitrogenEdges.has(l.b.edge));
          const ink = green ? "var(--pipe-nitrogen)" : "var(--pipe)";
          const end = (p: Pt, part: "a" | "b", grounded: boolean) => (
            <circle
              key={part}
              data-end={part}
              cx={p.x}
              cy={p.y}
              r={r}
              fill={grounded ? ink : "var(--card)"}
              stroke={sel ? "var(--primary)" : ink}
              strokeWidth={1.5}
              style={{ pointerEvents: "all", cursor: "grab" }}
              onPointerDown={(e) => begin(l, part, e)}
            />
          );
          return (
            <g key={l.id} data-line-id={l.id}>
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={14} style={{ pointerEvents: "stroke", cursor: "move" }} onPointerDown={(e) => begin(l, "body", e)} />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={sel ? "var(--primary)" : ink} strokeWidth={2.5} strokeDasharray="6 5" strokeLinecap="round" />
              {end(a, "a", !live && (!!l.a.edge || !!l.a.node))}
              {end(b, "b", !live && (!!l.b.edge || !!l.b.node))}
            </g>
          );
        })}
      </svg>
    </ViewportPortal>
  );
}

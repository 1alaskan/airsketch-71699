import { useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { renumber } from "@/lib/airsketch/apply";
import type { Diagram } from "@/lib/airsketch/types";
import type { Flow, History, Point, Sel, Setter } from "./canvas-types";
import { addLooseJunction, addManualSection, pipePoints, projectOnPipe, splitManualPipe, squarePoint } from "./manual-pipe-geometry";

type Run = { edgeId: string; start: Point; points: Point[]; size: string | null };
type Target = { edgeId: string; points: Point[]; node?: string; handle?: string; corner?: Point };

function renderedPipes() {
  return Array.from(document.querySelectorAll<SVGGElement>(".react-flow__edge")).flatMap((el) => {
    const id = el.getAttribute("data-id"), path = el.querySelector(".react-flow__edge-path")?.getAttribute("d");
    return id && path && !id.startsWith("__") ? [{ edgeId: id, points: pipePoints(path) }] : [];
  });
}

export function useManualPipe({ h, rf, setSel }: { h: History; rf: Flow; setSel: Setter<Sel> }) {
  const [run, setRun] = useState<Run | null>(null);
  const runRef = useRef(run);
  const [tip, setTip] = useState<Point | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const picked = useRef<{ edgeId: string; point: Point } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setCurrent = (next: Run | null) => { runRef.current = next; setRun(next); };
  const cancel = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; setCurrent(null); setTip(null); setTarget(null); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") cancel(); };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); if (timer.current) clearTimeout(timer.current); };
  }, []);
  // Undo, imports and switching diagrams must not leave a stale branch in progress.
  useEffect(() => { cancel(); }, [h.diagram]);

  const pick = (edgeId: string, sx: number, sy: number) => {
    const pipe = renderedPipes().find((p) => p.edgeId === edgeId);
    if (pipe) picked.current = { edgeId, point: projectOnPipe(pipe.points, rf.screenToFlowPosition({ x: sx, y: sy })).point };
  };
  const start = (edgeId: string) => {
    const edge = h.ref.current.edges.find((e) => e.id === edgeId);
    const pipe = renderedPipes().find((p) => p.edgeId === edgeId);
    if (!edge || !pipe || pipe.points.length < 2) return;
    const point = picked.current?.edgeId === edgeId ? picked.current.point : pipe.points[Math.floor(pipe.points.length / 2)];
    if (!point) return;
    setCurrent({ edgeId, start: point, points: [point], size: edge.size });
    setTip(point); setTarget(null); setSel(null);
  };
  const locate = (sx: number, sy: number) => {
    const current = runRef.current, a = current?.points.at(-1);
    if (!current || !a) return null;
    let point = squarePoint(a, rf.screenToFlowPosition({ x: sx, y: sy }));
    let hit: Target | null = null;
    let best = 14 / rf.getZoom();
    for (const pipe of renderedPipes()) {
      if (pipe.edgeId === current.edgeId && current.points.length === 1) continue;
      pipe.points.slice(1).forEach((b, i) => {
        const p = pipe.points[i];
        if (!p) return;
        const horizontal = point.y === a.y;
        const crosses = horizontal ? (p.x === b.x && point.y >= Math.min(p.y, b.y) && point.y <= Math.max(p.y, b.y))
          : (p.y === b.y && point.x >= Math.min(p.x, b.x) && point.x <= Math.max(p.x, b.x));
        if (!crosses) return;
        const candidate = horizontal ? { x: p.x, y: point.y } : { x: point.x, y: p.y };
        const distance = Math.hypot(candidate.x - point.x, candidate.y - point.y);
        if (distance < best && Math.hypot(candidate.x - a.x, candidate.y - a.y) > 2) { best = distance; point = candidate; hit = pipe; }
      });
    }
    // Equipment "in" dots win: the pipe ends on the card with an arrow, like any other pipe.
    let dotBest = 22;
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(".react-flow__node-equipment .react-flow__handle[data-handleid]"))) {
      const handle = el.getAttribute("data-handleid") ?? "";
      if (!/^(t|rt|tt|tb)\d$/.test(handle)) continue;
      const node = el.closest(".react-flow__node")?.getAttribute("data-id");
      const r = el.getBoundingClientRect();
      const d = Math.hypot(r.x + r.width / 2 - sx, r.y + r.height / 2 - sy);
      if (!node || d >= dotBest) continue;
      dotBest = d;
      const dot = rf.screenToFlowPosition({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
      // Approach the dot square to its side, adding one elbow when not aligned.
      const sideways = /^(t|rt)\d$/.test(handle);
      const corner = sideways ? { x: a.x, y: dot.y } : { x: dot.x, y: a.y };
      const aligned = sideways ? Math.abs(a.y - dot.y) < 1 : Math.abs(a.x - dot.x) < 1;
      point = dot;
      hit = { edgeId: "", points: [], node, handle, ...(aligned ? {} : { corner }) };
    }
    return { point, hit };
  };
  const finish = (point?: Point, destination?: Target | null) => {
    const current = runRef.current;
    if (!current) return;
    const points = [...current.points];
    const last = points.at(-1);
    if (destination?.corner && last && Math.hypot(destination.corner.x - last.x, destination.corner.y - last.y) > 2) points.push(destination.corner);
    if (point && last && Math.hypot(point.x - last.x, point.y - last.y) > 2) points.push(point);
    if (points.length < 2) { cancel(); return; }
    const d: Diagram = structuredClone(h.ref.current);
    // Freeze live equipment positions before changing graph topology.
    for (const n of d.nodes) { const live = rf.getNode(n.id); if (live && !n.locked) Object.assign(n, { locked: true, x: live.position.x, y: live.position.y }); }
    const sourcePipe = renderedPipes().find((p) => p.edgeId === current.edgeId);
    let source = sourcePipe ? splitManualPipe(d, current.edgeId, sourcePipe.points, current.start) : null;
    if (!source) { cancel(); return; }
    let selected = "";
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (!a || !b) continue;
      let targetId: string | null = null;
      if (destination?.node && i === points.length - 1) {
        selected = addManualSection(d, source, destination.node, a, b, current.size);
        const e = d.edges.find((x) => x.id === selected);
        if (e) e.targetHandle = destination.handle;
        break;
      }
      if (destination && i === points.length - 1) {
        // A branch returning to its original pipe uses the already-split half.
        const pipe = d.edges.some((e) => e.id === destination.edgeId) ? destination : d.edges
          .filter((e) => e.route && e.source !== source).map((e) => ({ edgeId: e.id, points: e.route ?? [] }))
          .find((p) => projectOnPipe(p.points, b).distance < 1);
        if (pipe) targetId = splitManualPipe(d, pipe.edgeId, pipe.points, b);
      }
      targetId ??= addLooseJunction(d, b);
      selected = addManualSection(d, source, targetId, a, b, current.size);
      source = targetId;
    }
    cancel(); h.commit(renumber(d)); if (selected) setSel({ kind: "edge", id: selected });
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!runRef.current || (e.target as HTMLElement).closest("button")) return;
    const next = locate(e.clientX, e.clientY);
    if (next) { setTip(next.point); setTarget(next.hit); }
  };
  const click = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!runRef.current || (e.target as HTMLElement).closest("button")) return;
    e.preventDefault(); e.stopPropagation();
    if (timer.current) clearTimeout(timer.current);
    const next = locate(e.clientX, e.clientY);
    if (!next) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      const current = runRef.current, last = current?.points.at(-1);
      if (!current || !last || Math.hypot(next.point.x - last.x, next.point.y - last.y) < 2) return;
      if (next.hit) finish(next.point, next.hit);
      else { setCurrent({ ...current, points: [...current.points, next.point] }); setTip(next.point); }
    }, 240);
  };
  const doubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!runRef.current || (e.target as HTMLElement).closest("button")) return;
    e.preventDefault(); e.stopPropagation();
    if (timer.current) clearTimeout(timer.current);
    const next = locate(e.clientX, e.clientY);
    finish(next?.point, next?.hit);
  };
  return { run, tip, target, pick, start, cancel, move, click, doubleClick };
}
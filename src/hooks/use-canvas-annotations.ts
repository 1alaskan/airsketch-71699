import { useCallback, useState, type MutableRefObject } from "react";
import { toast } from "sonner";
import { computeLayout, COL_W } from "@/lib/airsketch/layout";
import type { DLineEnd } from "@/lib/airsketch/types";
import type { Flow, History, Sel, Setter, Update } from "./canvas-types";

export function useCanvasAnnotations({ h, rf, update, updateRef, setSel }: { h: History; rf: Flow; update: Update; updateRef: MutableRefObject<Update>; setSel: Setter<Sel> }) {
  const [lineSel, setLineSel] = useState<string | null>(null);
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
  return { addText, addLine, changeLine, deleteLine, straightenLine, lineSel, setLineSel };
}

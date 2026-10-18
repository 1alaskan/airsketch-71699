import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { removeNode, renumber } from "@/lib/airsketch/apply";
import { computeLayout } from "@/lib/airsketch/layout";
import type { DEdge, Diagram, DNode } from "@/lib/airsketch/types";
import type { Flow, History, Sel, Setter, Update } from "./canvas-types";

export function useSelectionClipboard({ h, rf, sel, setSel, dropLooseEnds, eraseSel, eraseMode, setEraseMode, update, removeAny }: { h: History; rf: Flow; sel: Sel; setSel: Setter<Sel>; dropLooseEnds: (d: Diagram) => Diagram; eraseSel: React.MutableRefObject<string[]>; eraseMode: boolean; setEraseMode: Setter<boolean>; update: Update; removeAny: (d: Diagram, id: string) => Diagram }) {
  // Ctrl/Cmd+C copies, Ctrl/Cmd+X cuts, Ctrl/Cmd+V pastes. Works for a single
  // selected component, a selected pipe, and a shift-dragged box multi-selection.
  // Pipes between copied components come along; a pipe selected on its own can
  // be copied too, but it only pastes when both its components are in the copy.
  const clipboard = useRef<{ nodes: DNode[]; edges: DEdge[]; ends: Record<string, [{ x: number; y: number }, { x: number; y: number }]> }>({ nodes: [], edges: [], ends: {} });
  // Pipes caught by the last box selection (pipes aren't React Flow selectable by box).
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
        // everything highlighted via a box selection, plus the panel-selected node
        const ids = new Set(rf.getNodes().filter((n) => n.selected && !n.id.startsWith("__")).map((n) => n.id));
        if (sel?.kind === "node") ids.add(sel.id);
        const nodes = h.ref.current.nodes.filter((x) => ids.has(x.id));
        // pipes: ones highlighted via a box selection, the panel-selected pipe, and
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
  const onSelectionStart = (ev: React.MouseEvent) => { boxStart.current = { x: ev.clientX, y: ev.clientY }; };
  const onSelectionEnd = (ev: React.MouseEvent) => {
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
            };
  return { clipboard, boxEdges, boxStart, pasteAt, edgePathPoints, edgesInRect, markBoxEdges, onSelectionStart, onSelectionEnd };
}

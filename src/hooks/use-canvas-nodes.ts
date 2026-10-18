import { useEffect, useMemo, useState } from "react";
import { MarkerType, type Node } from "@xyflow/react";
import { cn } from "@/lib/utils";
import { isNitrogenEquipment } from "@/lib/airsketch/config";
import { computeLayout } from "@/lib/airsketch/layout";
import { facingHandle } from "@/lib/airsketch/pipe-routing";
import type { Diagram } from "@/lib/airsketch/types";
import type { PipeEdgeT } from "@/components/airsketch/flow-parts";
import { toSourceHandle, toTargetHandle } from "./pipe-handles";
import type { PipeRefs, Sel } from "./canvas-types";

export function useCanvasNodes({ diagram, color, nitrogenColor, sel, addingFrom, showNums, reportRuns, changeText, joinPipesRef, dotStartRef, dotTapRef, routeRef, moveRef }: PipeRefs & { diagram: Diagram; color: string; nitrogenColor: string; sel: Sel; addingFrom: string | null; showNums: boolean; reportRuns: (id: string, n: number) => void; changeText: (id: string, text: string) => void }) {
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
        data: { text: t.text, onChange: (text: string) => changeText(t.id, text) },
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
  return { built, rfNodes, setRfNodes };
}

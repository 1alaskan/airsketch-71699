import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  NodeResizer,
  Position,
  useInternalNode,
  useNodeId,
  useStore,
  useUpdateNodeInternals,
  type EdgeProps,
  type InternalNode,
  type Node,
  type NodeProps,
  type Edge,
} from "@xyflow/react";
import { cn } from "@/lib/utils";
import { isTankText, modelImageUrl, photoIsTall, tankCapacity, TYPE_LABELS, withoutCapacity } from "@/lib/airsketch/config";
import { formatSize } from "@/lib/airsketch/apply";
import {
  AVOID_ROUTING_CONFIG,
  initAvoidRouter,
  isAvoidRouterReady,
  padEquipmentBoxesSafely,
  routePipesWithAvoid,
  simplifyOrthogonalPoints,
  waypointsFromSavedRoute,
  type AvoidPipeInput,
  type AvoidRouteResult,
  type Point,
} from "@/lib/airsketch/avoid-router";
import type { PipeBox } from "@/lib/airsketch/pipe-routing";
import type { DNode } from "@/lib/airsketch/types";
import { EquipmentIcon, PlantIcon } from "./icons";

// three connection dots per side, at 20% / 50% / 80% of the card height
export const HANDLE_SPOTS = ["20%", "50%", "80%"] as const;

/** Connection dots on all four sides so pipes can run in any direction.
 *  Dots sit just outside the card border so pipes and arrowheads end at the
 *  edge of the component instead of being hidden underneath it. */
function SideHandles() {
  return (
    <>
      {HANDLE_SPOTS.map((top, i) => (
        <Handle key={`t${i}`} id={`t${i}`} type="target" position={Position.Left} style={{ top, left: -8 }} />
      ))}
      {HANDLE_SPOTS.map((top, i) => (
        <Handle key={`ls${i}`} id={`ls${i}`} type="source" position={Position.Left} style={{ top, left: -8 }} />
      ))}
      {HANDLE_SPOTS.map((top, i) => (
        <Handle key={`s${i}`} id={`s${i}`} type="source" position={Position.Right} style={{ top, right: -8 }} />
      ))}
      {HANDLE_SPOTS.map((top, i) => (
        <Handle key={`rt${i}`} id={`rt${i}`} type="target" position={Position.Right} style={{ top, right: -8 }} />
      ))}
      {HANDLE_SPOTS.map((left, i) => (
        <Handle key={`tt${i}`} id={`tt${i}`} type="target" position={Position.Top} style={{ left, top: -8 }} />
      ))}
      {HANDLE_SPOTS.map((left, i) => (
        <Handle key={`st${i}`} id={`st${i}`} type="source" position={Position.Top} style={{ left, top: -8 }} />
      ))}
      {HANDLE_SPOTS.map((left, i) => (
        <Handle key={`tb${i}`} id={`tb${i}`} type="target" position={Position.Bottom} style={{ left, bottom: -8 }} />
      ))}
      {HANDLE_SPOTS.map((left, i) => (
        <Handle key={`sb${i}`} id={`sb${i}`} type="source" position={Position.Bottom} style={{ left, bottom: -8 }} />
      ))}
    </>
  );
}

export type EquipmentNodeT = Node<{ node: DNode; num?: number }, "equipment">;
export type PipeEdgeT = Edge<{ size: string | null; dashed?: boolean; nitrogen?: boolean; offset?: number; straight?: boolean; orthogonal?: boolean; route?: { x: number; y: number }[] | undefined; segmentSizes?: (string | null)[] | undefined; onRuns?: (edgeId: string, n: number) => void; onRoute?: (edgeId: string, pts: { x: number; y: number }[]) => void; onMove?: (edgeId: string, dx: number, dy: number) => void; onDotDrop?: (edgeId: string, sx: number, sy: number, fx: number, fy: number) => void; onDotStart?: (edgeId: string, fx: number, fy: number) => void; onDotTap?: (edgeId: string, fx: number, fy: number) => void }, "pipe">;

// Base (unresized) card footprint: min-w-44 = 176px wide, content ~168px tall.
const BASE_W = 176;
const BASE_H = 184;

/** Live scale factor: how much bigger (or smaller) the card is than default. */
function useCardScale() {
  const id = useNodeId();
  const w = useStore((st) => (id ? st.nodeLookup.get(id)?.measured?.width ?? 0 : 0));
  const h = useStore((st) => (id ? st.nodeLookup.get(id)?.measured?.height ?? 0 : 0));
  if (!w || !h) return 1;
  // min() keeps the scaled content inside the card even for one-sided drags.
  return Math.min(w / BASE_W, h / BASE_H);
}

/** How many times a failed photo request is retried before falling back to the icon. */
const IMAGE_RETRIES = 2;

function EquipmentImage({ node, hasNotes }: { node: DNode; hasNotes: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  // The photo variant chosen in the Equipment panel counts as description text
  // so it feeds the same PHOTO_RULES lookup ("tank mounted", "piston").
  const VARIANT_TEXT: Record<NonNullable<DNode["variant"]>, string> = {
    "tank-mounted": "tank mounted",
    piston: "piston",
  };
  const variantText = node.variant ? VARIANT_TEXT[node.variant] ?? "" : "";
  const src = modelImageUrl(node.model ?? "", `${node.label} ${node.notes} ${variantText}`, node.type) || null;
  // A new photo starts with a clean slate: no failure flag, no retry count.
  useEffect(() => {
    setFailed(null);
    setRetry(0);
  }, [src]);
  // A tall, narrow photo only fills a square box in height, so it gets a taller
  // box (and a slightly taller card) instead of drawing small and thin.
  const tall = photoIsTall(src ?? "");
  const size = tall ? (hasNotes ? "h-32 w-28" : "h-40 w-28") : hasNotes ? "h-20 w-28" : "h-28 w-28";
  if (src && failed !== src) {
    return (
      <img
        key={`${src}:${retry}`}
        // A retry busts the cache with a query so the browser re-requests the
        // photo instead of reusing the failed response.
        src={retry > 0 ? `${src}?retry=${retry}` : src}
        alt=""
        className={cn(size, "object-contain")}
        onError={() => {
          if (retry < IMAGE_RETRIES) {
            // Give a slow or flaky connection a moment, then try again.
            setTimeout(() => setRetry((r) => r + 1), 500 * (retry + 1));
          } else {
            setFailed(src);
          }
        }}
        draggable={false}
      />
    );
  }
  return <EquipmentIcon type={node.type} className={cn(size, "text-steel")} />;
}

export function EquipmentNode({ id, data, selected }: NodeProps<EquipmentNodeT>) {
  const n = data.node;
  // The pop-in animation scales the card while React Flow first measures the
  // dots, which leaves pipe ends (and arrowheads) inside the card. Re-measure
  // once the animation finishes so every pipe ends at the real dot.
  const updateNodeInternals = useUpdateNodeInternals();
  const isCustomer = n.type === "customer";
  const s = useCardScale();
  const hasNotes = !!n.notes?.trim();
  // A tank's model is always "Tank", the same word the type line already shows,
  // so repeating it under the type adds nothing.
  const typeLabel = TYPE_LABELS[n.type] ?? n.type;
  const showModel = !!n.model && n.model.trim().toLowerCase() !== typeLabel.trim().toLowerCase();
  // A size spoken with a tank ("70 Gallon Tank") belongs in the model area, so
  // the card prints "Tank" on top and "70 Gallon" underneath.
  const capacity = n.type === "receiver" || isTankText(`${n.label} ${n.notes}`) ? tankCapacity(n.label) : null;
  const cardLabel = capacity ? withoutCapacity(n.label) : n.label;
  // "Wet tank" already names its type, so the card shows it as written instead
  // of padding it out to "Wet tank · Tank" and truncating.
  const labelNamesType = !!cardLabel && cardLabel.trim().toLowerCase().endsWith(typeLabel.trim().toLowerCase());
  return (
    <div
      className={cn(
        "animate-node-pop relative flex h-full w-full min-w-44 flex-col items-center justify-center rounded-md border-2 bg-card px-2 pb-2 pt-3 shadow-sm",
        isCustomer ? "border-dashed border-steel/40 bg-muted" : "border-border",
        selected && "ring-2 ring-ring ring-offset-2",
      )}
      onAnimationEnd={() => updateNodeInternals(id)}
    >
      <NodeResizer isVisible={selected} minWidth={140} minHeight={140} lineClassName="!border-primary/40" handleClassName="!h-2.5 !w-2.5 !rounded-sm !border-primary !bg-card" />
      <SideHandles />
      {data.num !== undefined && (
        <div className="absolute left-1 top-1 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1 font-mono text-xs font-bold text-primary-foreground">
          {data.num}
        </div>
      )}
      {/* Content lives in a fixed base layout that scales with the card, so the
          picture, model and label text grow proportionally when resized. */}
      <div className="flex min-h-0 w-full flex-1 items-center justify-center">
        <div className="flex flex-col items-center gap-1" style={{ width: BASE_W - 16, transform: `scale(${s})` }}>
          {isCustomer ? <PlantIcon className={cn(hasNotes ? "h-20 w-28" : "h-28 w-28", "text-steel")} /> : <EquipmentImage node={n} hasNotes={hasNotes} />}
          {/* Type leads the card in black; the model sits under it in small grey. */}
          <div className="w-full truncate text-center text-lg font-semibold">
            {isCustomer
              ? TYPE_LABELS.customer
              : !cardLabel
                ? typeLabel
                : labelNamesType
                  ? cardLabel
                  : <>{cardLabel} · {typeLabel}</>}
          </div>
          <div className="w-full truncate text-center font-mono text-sm font-medium tracking-wider text-muted-foreground">
            {isCustomer
              ? n.label && n.label.trim().toLowerCase() !== TYPE_LABELS.customer.trim().toLowerCase()
                ? n.label
                : null
              : capacity ?? (showModel ? n.model : null)}
          </div>
          {hasNotes && (
            <div className="w-full line-clamp-2 text-center text-xs leading-snug text-muted-foreground">
              {n.notes}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Draggable dot at a pipe's midpoint, like the connection dots on a card's
 *  sides: drag it onto another pipe to join the two pipes there. */
function PipeDot({ edgeId, x, y, selected, onDrop, onStart, onTap }: { edgeId: string; x: number; y: number; selected?: boolean | undefined; onDrop?: ((edgeId: string, sx: number, sy: number, fx: number, fy: number) => void) | undefined; onStart?: ((edgeId: string, fx: number, fy: number) => void) | undefined; onTap?: ((edgeId: string, fx: number, fy: number) => void) | undefined }) {
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      className={cn(
        "nodrag nopan pointer-events-auto absolute flex h-8 w-8 cursor-crosshair items-center justify-center rounded-full transition-opacity",
        selected || drag ? "opacity-100" : "opacity-60 hover:opacity-100",
      )}
      style={{ transform: `translate(-50%, -50%) translate(${x + (drag?.dx ?? 0)}px, ${y + (drag?.dy ?? 0)}px)`, zIndex: 10 }}
      title="Drag onto another pipe to join them, or click then click another pipe"
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        start.current = { x: e.clientX, y: e.clientY };
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        setDrag({ dx: 0, dy: 0 });
        onStart?.(edgeId, x, y + 18);
      }}
      // The dot lives inside its pipe; keep the click from selecting/cancelling on that pipe.
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerMove={(e) => {
        if (start.current) setDrag({ dx: e.clientX - start.current.x, dy: e.clientY - start.current.y });
      }}
      onPointerUp={(e) => {
        const s = start.current;
        start.current = null;
        setDrag(null);
        // The dot sits 18px above the pipe; report the point on the pipe itself.
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 4) onDrop?.(edgeId, e.clientX, e.clientY, x, y + 18);
        else if (s) onTap?.(edgeId, x, y + 18);
      }}
    >
      <div className="h-4 w-4 rounded-full border border-pipe bg-card" />
    </div>
  );
}

type Pt = Point;

const HANDLE_FRACTIONS = [0.2, 0.5, 0.8] as const;

function boxOf(n: InternalNode | undefined): PipeBox | null {
  if (!n) return null;
  const w = n.measured?.width ?? n.width ?? 0;
  const h = n.measured?.height ?? n.height ?? 0;
  if (!w || !h) return null;
  return { x: n.internals.positionAbsolute.x, y: n.internals.positionAbsolute.y, w, h };
}

function handlePointOf(
  node: InternalNode | undefined,
  handleId: string | null | undefined,
  kind: "source" | "target",
): Pt | null {
  if (!node) return null;
  const pos = node.internals.positionAbsolute;
  const bounds = node.internals.handleBounds;
  const list = kind === "source" ? bounds?.source : bounds?.target;
  const hb = (handleId ? list?.find((h) => h.id === handleId) : undefined) ?? list?.[0];
  if (hb) {
    if (node.type === "junction") {
      return { x: pos.x + hb.x + hb.width / 2, y: pos.y + hb.y + hb.height / 2 };
    }
    switch (hb.position) {
      case Position.Left:
        return { x: pos.x + hb.x, y: pos.y + hb.y + hb.height / 2 };
      case Position.Right:
        return { x: pos.x + hb.x + hb.width, y: pos.y + hb.y + hb.height / 2 };
      case Position.Top:
        return { x: pos.x + hb.x + hb.width / 2, y: pos.y + hb.y };
      case Position.Bottom:
        return { x: pos.x + hb.x + hb.width / 2, y: pos.y + hb.y + hb.height };
    }
  }
  const w = node.measured?.width ?? node.width ?? (node.type === "junction" ? 14 : BASE_W);
  const h = node.measured?.height ?? node.height ?? (node.type === "junction" ? 14 : BASE_H);
  if (node.type === "junction") return { x: pos.x + w / 2, y: pos.y + h / 2 };

  const dot = AVOID_ROUTING_CONFIG.handleDotOffset;
  const id = handleId ?? (kind === "source" ? "s1" : "t1");
  const idx = Math.min(2, Math.max(0, Number(id.slice(-1)) || 1));
  const frac = HANDLE_FRACTIONS[idx] ?? 0.5;
  if (id.startsWith("ls") || id.startsWith("t") && !id.startsWith("tt") && !id.startsWith("tb")) {
    return { x: pos.x - dot, y: pos.y + h * frac };
  }
  if (id.startsWith("s") && !id.startsWith("st") && !id.startsWith("sb") || id.startsWith("rt")) {
    return { x: pos.x + w + dot, y: pos.y + h * frac };
  }
  if (id.startsWith("tt") || id.startsWith("st")) {
    return { x: pos.x + w * frac, y: pos.y - dot };
  }
  return { x: pos.x + w * frac, y: pos.y + h + dot };
}

type LiveDragOverride = {
  waypoints?: Pt[];
  shift?: Pt;
};

type PipeRoutingContextValue = {
  routes: Map<string, AvoidRouteResult>;
  setLiveOverride: (edgeId: string, override: LiveDragOverride | null) => void;
};

const PipeRoutingContext = createContext<PipeRoutingContextValue>({
  routes: new Map(),
  setLiveOverride: () => {},
});

/**
 * Routes every pipe in the diagram together in a single libavoid pass whenever
 * equipment positions/sizes or edges change. Must render inside ReactFlowProvider.
 */
export function PipeRoutingProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(() => isAvoidRouterReady());
  const [liveOverrides, setLiveOverrides] = useState<Record<string, LiveDragOverride>>({});

  useEffect(() => {
    if (ready) return;
    let alive = true;
    void initAvoidRouter().then(() => {
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, [ready]);

  const setLiveOverride = useCallback((edgeId: string, override: LiveDragOverride | null) => {
    setLiveOverrides((prev) => {
      if (!override) {
        if (!(edgeId in prev)) return prev;
        const next = { ...prev };
        delete next[edgeId];
        return next;
      }
      return { ...prev, [edgeId]: override };
    });
  }, []);

  const nodeLookup = useStore((state) => state.nodeLookup);
  const edges = useStore((state) => state.edges);

  // Narrow structural key so we only re-route when equipment geometry or edges
  // actually change (not on zoom, pan, or selection updates).
  const layoutKey = useStore((state) => {
    const nodeSig = [...state.nodeLookup.values()]
      .map((n) => {
        const p = n.internals.positionAbsolute;
        const w = n.measured?.width ?? n.width ?? 0;
        const h = n.measured?.height ?? n.height ?? 0;
        return `${n.id}:${n.type}:${p.x},${p.y},${w},${h}`;
      })
      .join(";");
    const edgeSig = state.edges
      .map((e) => {
        const r = (e.data as PipeEdgeT["data"] | undefined)?.route;
        const rSig = r?.map((pt) => `${pt.x},${pt.y}`).join(",") ?? "";
        return `${e.id}:${e.source}:${e.sourceHandle ?? ""}:${e.target}:${e.targetHandle ?? ""}:${rSig}`;
      })
      .join(";");
    return `${nodeSig}|${edgeSig}`;
  });

  const routes = useMemo(() => {
    void layoutKey;
    const map = new Map<string, AvoidRouteResult>();
    if (!ready || edges.length === 0) return map;

    const equipmentIds: string[] = [];
    const rawBoxes: PipeBox[] = [];
    const indexById = new Map<string, number>();

    for (const node of nodeLookup.values()) {
      if (node.type !== "equipment") continue;
      const box = boxOf(node);
      if (!box) continue;
      indexById.set(node.id, rawBoxes.length);
      equipmentIds.push(node.id);
      rawBoxes.push(box);
    }
    void equipmentIds;

    const paddedBoxes = padEquipmentBoxesSafely(rawBoxes, AVOID_ROUTING_CONFIG.handleDotOffset);

    const pipeEdgeIds: string[] = [];
    const pipeInputs: AvoidPipeInput[] = [];

    for (const edge of edges) {
      const sNode = nodeLookup.get(edge.source);
      const tNode = nodeLookup.get(edge.target);
      const sIdx = sNode?.type === "equipment" ? (indexById.get(edge.source) ?? null) : null;
      const tIdx = tNode?.type === "equipment" ? (indexById.get(edge.target) ?? null) : null;

      let sPt = handlePointOf(sNode, edge.sourceHandle, "source");
      let tPt = handlePointOf(tNode, edge.targetHandle, "target");
      if (!sPt || !tPt) continue;

      const override = liveOverrides[edge.id];
      if (override?.shift) {
        sPt = { x: sPt.x + override.shift.x, y: sPt.y + override.shift.y };
        tPt = { x: tPt.x + override.shift.x, y: tPt.y + override.shift.y };
      }

      const savedRoute = (edge.data as PipeEdgeT["data"] | undefined)?.route;
      const waypoints = override?.waypoints ?? waypointsFromSavedRoute(savedRoute);

      pipeEdgeIds.push(edge.id);
      pipeInputs.push({
        id: edge.id,
        sourceIdx: sIdx,
        targetIdx: tIdx,
        ends: { source: sPt, target: tPt },
        ...(waypoints.length > 0 ? { waypoints } : {}),
      });
    }

    if (pipeInputs.length === 0) return map;

    const routed = routePipesWithAvoid(paddedBoxes, pipeInputs);
    for (let i = 0; i < pipeEdgeIds.length; i++) {
      const res = routed[i];
      if (res) map.set(pipeEdgeIds[i]!, res);
    }
    return map;
  }, [ready, layoutKey, liveOverrides, nodeLookup, edges]);

  const value = useMemo(() => ({ routes, setLiveOverride }), [routes, setLiveOverride]);
  return <PipeRoutingContext.Provider value={value}>{children}</PipeRoutingContext.Provider>;
}

export function PipeEdge(props: EdgeProps<PipeEdgeT>) {
  const { routes, setLiveOverride } = useContext(PipeRoutingContext);
  const sNode = useInternalNode(props.source);
  const tNode = useInternalNode(props.target);
  const sUnion = sNode?.type === "junction";
  const tUnion = tNode?.type === "junction";
  const isOpen = (n: typeof sNode) => !!(n?.data as { node?: DNode } | undefined)?.node?.open;
  const bothOpen = isOpen(sNode) && isOpen(tNode);

  const routed = routes.get(props.id);
  const src = { x: props.sourceX, y: props.sourceY };
  const tgt = { x: props.targetX, y: props.targetY };
  const path = routed?.path ?? "";
  const pts: Pt[] = routed?.points ?? [];
  const lx = routed?.labelX ?? (src.x + tgt.x) / 2;
  const ly = routed?.labelY ?? (src.y + tgt.y) / 2;

  const zoom = useStore((st) => st.transform[2]);
  const [draggingSeg, setDraggingSeg] = useState(false);

  const startSegDrag = (i: number, e: React.PointerEvent<Element>) => {
    e.stopPropagation(); e.preventDefault();
    if (bothOpen) {
      // A pipe with two loose ends moves as one piece when its body is dragged.
      const sx0 = e.clientX, sy0 = e.clientY;
      let ddx = 0, ddy = 0;
      const el0 = e.currentTarget as Element;
      el0.setPointerCapture(e.pointerId);
      setDraggingSeg(true);
      const mv = (ev: Event) => {
        const pe = ev as PointerEvent;
        ddx = (pe.clientX - sx0) / zoom;
        ddy = (pe.clientY - sy0) / zoom;
        setLiveOverride(props.id, { shift: { x: ddx, y: ddy } });
      };
      const up0 = () => {
        el0.removeEventListener("pointermove", mv);
        el0.removeEventListener("pointerup", up0);
        setDraggingSeg(false);
        setLiveOverride(props.id, null);
        if (Math.abs(ddx) + Math.abs(ddy) > 1) props.data?.onMove?.(props.id, ddx, ddy);
      };
      el0.addEventListener("pointermove", mv); el0.addEventListener("pointerup", up0);
      return;
    }
    const base = pts.map((p) => ({ ...p }));
    if (base.length < 2) return;
    const horiz = Math.abs(base[i]!.y - base[i + 1]!.y) < 0.5;
    // Moving an end run would pull the pipe off its dot: add a short stub first.
    let k = i;
    if (k === 0) { const a = base[0]!, b = base[1]!; const st = horiz ? { x: a.x + Math.sign(b.x - a.x || 1) * 14, y: a.y } : { x: a.x, y: a.y + Math.sign(b.y - a.y || 1) * 14 }; base.splice(1, 0, st, { ...st }); k = 2; }
    if (k + 1 === base.length - 1) { const a = base[base.length - 1]!, b = base[base.length - 2]!; const st = horiz ? { x: a.x + Math.sign(b.x - a.x || 1) * 14, y: a.y } : { x: a.x, y: a.y + Math.sign(b.y - a.y || 1) * 14 }; base.splice(base.length - 1, 0, { ...st }, st); }
    const sx = e.clientX, sy = e.clientY;
    const orig = horiz ? base[k]!.y : base[k]!.x;
    const snaps = horiz ? [src.y, tgt.y] : [src.x, tgt.x];
    let latest = base;
    const el = e.currentTarget as Element;
    el.setPointerCapture(e.pointerId);
    setDraggingSeg(true);
    const move = (ev: Event) => {
      const pe = ev as PointerEvent;
      let v = orig + (horiz ? pe.clientY - sy : pe.clientX - sx) / zoom;
      const near = snaps.find((s2) => Math.abs(s2 - v) < 8);
      if (near !== undefined) v = near;
      latest = base.map((p, j) => (j === k || j === k + 1 ? (horiz ? { x: p.x, y: v } : { x: v, y: p.y }) : p));
      setLiveOverride(props.id, { waypoints: waypointsFromSavedRoute(latest) });
    };
    const up = () => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up);
      setDraggingSeg(false);
      setLiveOverride(props.id, null);
      if (latest !== base) props.data?.onRoute?.(props.id, simplifyOrthogonalPoints(latest));
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  };
  const size = props.data?.size ?? null;
  // Straight runs of the drawn pipe (start → end), each may carry its own diameter.
  const runs = pts.slice(1).map((p, i) => ({ a: pts[i]!, b: p })).filter((r) => Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y) > 0.5);
  const runCount = runs.length;
  const onRuns = props.data?.onRuns;
  useEffect(() => { onRuns?.(props.id, runCount); }, [onRuns, props.id, runCount]);
  const segSizes = props.data?.segmentSizes;
  const multi = runCount > 1 && !!segSizes?.some((s) => s != null && s !== size);
  return (
    <>
      <BaseEdge
        path={path}
        style={{
          stroke: props.data?.nitrogen ? "var(--pipe-nitrogen)" : "var(--pipe)",
          strokeWidth: 2.5,
          fill: "none",
          ...(props.style ?? {}),
          // Ends of a pipe that meets a union are rounded so the two halves
          // overlap at the join instead of leaving a hairline gap.
          ...(sUnion || tUnion ? { strokeLinecap: "round" as const } : {}),
          ...(props.data?.dashed ? { strokeDasharray: "8 6" } : {}),
        }}
        {...(props.markerEnd ? { markerEnd: props.markerEnd } : {})}
      />
      {(props.selected || draggingSeg) && pts.slice(1).map((b, j) => {
        const a = pts[j]!;
        const horiz = Math.abs(a.y - b.y) < 0.5;
        const len = horiz ? Math.abs(b.x - a.x) : Math.abs(b.y - a.y);
        if (len < 10) return null;
        const sh = (v: number, w: number) => (w > v ? v + 6 : v - 6);
        return (
          <line
            key={j}
            className="nodrag nopan"
            x1={horiz ? sh(a.x, b.x) : a.x} y1={horiz ? a.y : sh(a.y, b.y)}
            x2={horiz ? sh(b.x, a.x) : b.x} y2={horiz ? b.y : sh(b.y, a.y)}
            stroke="transparent" strokeWidth={14}
            style={{ pointerEvents: "stroke", cursor: bothOpen ? "move" : horiz ? "ns-resize" : "ew-resize" }}
            onPointerDown={(e) => startSegDrag(j, e)}
          ><title>{bothOpen ? "Drag to move this pipe" : "Drag to slide this section"}</title></line>
        );
      })}
      {(
        <EdgeLabelRenderer>
          {(multi
            ? runs.flatMap((r, i) => Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y) < 35 ? [] : [{ s: segSizes?.[i] ?? size, x: (r.a.x + r.b.x) / 2, y: (r.a.y + r.b.y) / 2, k: i }])
            : [{ s: size, x: lx, y: ly, k: -1 }]
          ).map((t) => (
            <div
              key={t.k}
              className={cn(
                "nodrag nopan pointer-events-auto absolute rounded border bg-card px-1.5 py-0.5 font-mono text-xs",
                t.s ? (props.data?.nitrogen ? "border-pipe-nitrogen/40 font-semibold text-pipe-nitrogen" : "border-pipe/40 font-semibold text-pipe") : "italic text-muted-foreground",
              )}
              style={{ transform: `translate(-50%, -50%) translate(${t.x}px, ${t.y}px)` }}
            >
              {formatSize(t.s)}
            </div>
          ))}
          {/* The join dot sits just above the size tag so neither covers the other. */}
          <PipeDot edgeId={props.id} x={lx} y={ly - 18} selected={props.selected} onDrop={props.data?.onDotDrop} onStart={props.data?.onDotStart} onTap={props.data?.onDotTap} />
        </EdgeLabelRenderer>
      )}
    </>
  );
}

/** Invisible marker where one pipe joins another. It holds the connection dots so
 *  the pipes meet at exactly that spot, but draws nothing — the join itself is the
 *  only mark on the drawing. Every dot sits on the same point (the union), and each
 *  is a pin rather than a disc, so pipe ends land on the union instead of stopping
 *  short of it and leaving a gap where the dot used to be. */
export function JunctionNode({ data }: NodeProps<Node<{ node?: DNode }>>) {
  const open = !!data?.node?.open;
  const at = {
    left: "50%",
    top: "50%",
    width: 0,
    height: 0,
    minWidth: 0,
    minHeight: 0,
    transform: "translate(-50%, -50%)",
  } as const;
  return (
    <div className="relative h-3.5 w-3.5">
      {open && <div className="absolute inset-0 rounded-full border-2 border-primary/60 bg-transparent" title="Loose pipe end — drag to move, drag from it to extend" />}
      <Handle id="t1" type="target" position={Position.Left} style={at} />
      <Handle id="ls1" type="source" position={Position.Left} style={at} />
      <Handle id="s1" type="source" position={Position.Right} style={at} />
      <Handle id="rt1" type="target" position={Position.Right} style={at} />
      <Handle id="tt1" type="target" position={Position.Top} style={at} />
      <Handle id="st1" type="source" position={Position.Top} style={at} />
      <Handle id="tb1" type="target" position={Position.Bottom} style={at} />
      <Handle id="sb1" type="source" position={Position.Bottom} style={at} />
    </div>
  );
}

export type TextBoxNodeT = Node<{ text: string; onChange: (text: string) => void }, "textbox">;

/** Free text box: drag by its border, type inside. */
export function TextBoxNode({ data, selected }: NodeProps<TextBoxNodeT>) {
  const [v, setV] = useState(data.text);
  return (
    <div className={cn("rounded-md border border-dashed bg-card/90 p-1.5 shadow-sm", selected ? "border-primary" : "border-border")}>
      <textarea
        className="nodrag nowheel block min-h-10 w-56 resize bg-transparent text-sm outline-none"
        value={v}
        placeholder="Type a note…"
        autoFocus={!data.text}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => v !== data.text && data.onChange(v)}
      />
    </div>
  );
}

export const nodeTypes = { equipment: EquipmentNode, textbox: TextBoxNode, junction: JunctionNode };
export const edgeTypes = { pipe: PipeEdge };

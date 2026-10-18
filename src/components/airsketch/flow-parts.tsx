import { useEffect, useRef, useState } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  Handle,
  NodeResizer,
  Position,
  useInternalNode,
  useNodeId,
  useReactFlow,
  useStore,
  useUpdateNodeInternals,
  type EdgeProps,
  type Node,
  type NodeProps,
  type Edge,
} from "@xyflow/react";
import { cn } from "@/lib/utils";
import { isTankText, modelImageUrl, photoIsTall, tankCapacity, TYPE_LABELS, withoutCapacity } from "@/lib/airsketch/config";
import { formatSize } from "@/lib/airsketch/apply";
import { pathHitsBoxes, straightPipeRoute } from "@/lib/airsketch/pipe-routing";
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
function PipeDot({ edgeId, x, y, selected, onDrop, onStart, onTap, lift = 18, plus, onEnter, onLeave }: { edgeId: string; x: number; y: number; selected?: boolean | undefined; onDrop?: ((edgeId: string, sx: number, sy: number, fx: number, fy: number) => void) | undefined; onStart?: ((edgeId: string, fx: number, fy: number) => void) | undefined; onTap?: ((edgeId: string, fx: number, fy: number) => void) | undefined; lift?: number; plus?: boolean; onEnter?: () => void; onLeave?: () => void }) {
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  // Freeze the spot where the drag began so the handle doesn't slide while dragging.
  const at = useRef({ x, y });
  if (!drag) at.current = { x, y };
  const px = at.current.x, py = at.current.y;
  return (
    <div
      className={cn(
        "nodrag nopan pointer-events-auto absolute flex h-8 w-8 cursor-crosshair items-center justify-center rounded-full transition-opacity",
        selected || drag ? "opacity-100" : "opacity-60 hover:opacity-100",
      )}
      style={{ transform: `translate(-50%, -50%) translate(${px + (drag?.dx ?? 0)}px, ${py + (drag?.dy ?? 0)}px)`, zIndex: 10 }}
      title="Drag onto another pipe to join them, or click then click another pipe"
      onPointerEnter={onEnter}
      onPointerLeave={() => { if (!start.current) onLeave?.(); }}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        start.current = { x: e.clientX, y: e.clientY };
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        setDrag({ dx: 0, dy: 0 });
        onStart?.(edgeId, px, py + lift);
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
        // Report the point on the pipe itself (the midpoint dot sits above it).
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 4) onDrop?.(edgeId, e.clientX, e.clientY, px, py + lift);
        else if (s) onTap?.(edgeId, px, py + lift);
        onLeave?.();
      }}
    >
      {plus ? (
        <div className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-pipe bg-card text-sm font-bold leading-none text-pipe shadow">+</div>
      ) : (
        <div className="h-4 w-4 rounded-full border border-pipe bg-card" />
      )}
    </div>
  );
}

type Box = { x: number; y: number; w: number; h: number };
type Pt = { x: number; y: number };
function polyOf(path: string): Pt[] {
  return [...path.matchAll(/[ML]\s*(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
}
function simplifyRoute(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1], prev = out[out.length - 2];
    if (last && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5) continue;
    if (last && prev && ((Math.abs(prev.x - last.x) < 0.5 && Math.abs(last.x - p.x) < 0.5) || (Math.abs(prev.y - last.y) < 0.5 && Math.abs(last.y - p.y) < 0.5))) out.pop();
    out.push({ ...p });
  }
  return out;
}
/** Keep a saved route square while its ends follow the live connection dots. */
function repinRoute(route: Pt[], s: Pt, t: Pt): Pt[] {
  const r = route.map((p) => ({ ...p }));
  if (r.length === 2) {
    if (Math.abs(s.x - t.x) < 0.5 || Math.abs(s.y - t.y) < 0.5) return [s, t];
    const horiz = Math.abs(r[0]!.y - r[1]!.y) < 0.5;
    return horiz ? [s, { x: (s.x + t.x) / 2, y: s.y }, { x: (s.x + t.x) / 2, y: t.y }, t] : [s, { x: s.x, y: (s.y + t.y) / 2 }, { x: t.x, y: (s.y + t.y) / 2 }, t];
  }
  const n = r.length;
  const h0 = Math.abs(r[0]!.y - r[1]!.y) < 0.5, hn = Math.abs(r[n - 1]!.y - r[n - 2]!.y) < 0.5;
  r[0] = { ...s }; r[n - 1] = { ...t };
  if (h0) r[1]!.y = s.y; else r[1]!.x = s.x;
  if (hn) r[n - 2]!.y = t.y; else r[n - 2]!.x = t.x;
  return r;
}
function polyPath(pts: Pt[]): [string, number, number] {
  let best = -1, lx = pts[0]?.x ?? 0, ly = pts[0]?.y ?? 0;
  pts.slice(1).forEach((b, i) => {
    const a = pts[i]!;
    const l = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (l > best) { best = l; lx = (a.x + b.x) / 2; ly = (a.y + b.y) / 2; }
  });
  return [pts.map((p, i) => `${i ? "L" : "M"} ${p.x} ${p.y}`).join(" "), lx, ly];
}
function boxOf(n: ReturnType<typeof useInternalNode>): Box | null {
  if (!n) return null;
  const w = n.measured?.width ?? n.width ?? 0;
  const h = n.measured?.height ?? n.height ?? 0;
  if (!w || !h) return null;
  return { x: n.internals.positionAbsolute.x, y: n.internals.positionAbsolute.y, w, h };
}

export function PipeEdge(props: EdgeProps<PipeEdgeT>) {
  const rf = useReactFlow();
  // Ends always sit on the dots; overlapping pipes get their middle run nudged
  // sideways (perpendicular to the pipe) so parallel pipes draw as separate lines.
  const off = props.data?.offset ?? 0;
  const sNode = useInternalNode(props.source);
  const tNode = useInternalNode(props.target);
  // A pipe union is an invisible join, not a card: routes must run to the join
  // itself, and no pipe should steer around something it can't see.
  const sUnion = sNode?.type === "junction";
  const isOpen = (n: typeof sNode) => !!(n?.data as { node?: DNode } | undefined)?.node?.open;
  const bothOpen = isOpen(sNode) && isOpen(tNode);
  const tUnion = tNode?.type === "junction";
  const joinPoint = (x: number, y: number): Box => ({ x: x - 1, y: y - 1, w: 2, h: 2 });
  const sBox = sUnion ? joinPoint(props.sourceX, props.sourceY) : boxOf(sNode);
  const tBox = tUnion ? joinPoint(props.targetX, props.targetY) : boxOf(tNode);
  const growBox = (b: Box): Box => ({ x: b.x - 8, y: b.y - 8, w: b.w + 16, h: b.h + 16 });
  const sRoute = sUnion || !sBox ? sBox : growBox(sBox);
  const tRoute = tUnion || !tBox ? tBox : growBox(tBox);
  const nodeLookup = useStore((state) => state.nodeLookup);
  // Subscribe to live geometry as other equipment moves or resizes.
  const geometry = useStore((state) => [...state.nodeLookup.values()].map((n) => `${n.id}:${n.internals.positionAbsolute.x},${n.internals.positionAbsolute.y},${n.measured?.width},${n.measured?.height}`).join(";"));
  void geometry;
  const obstacles = [...nodeLookup.values()].filter((n) => n.id !== props.source && n.id !== props.target && n.type !== "junction").flatMap((n) => {
    const box = boxOf(n);
    return box ? [box] : [];
  });
  let path: string;
  let lx: number;
  let ly: number;
  if (props.data?.straight && sRoute && tRoute) {
    // Grow end boxes by the dot offset so the arrowhead stops just outside the
    // card border (like normal pipes) instead of being hidden under the card.
    [path, lx, ly] = straightPipeRoute(sRoute, tRoute, obstacles, { source: { x: props.sourceX, y: props.sourceY }, target: { x: props.targetX, y: props.targetY } });
  } else if (props.data?.orthogonal) {
    [path, lx, ly] = getSmoothStepPath({
      ...props,
      borderRadius: 0,
      ...(off ? {
        centerX: (props.sourceX + props.targetX) / 2 + off,
        centerY: (props.sourceY + props.targetY) / 2 + off,
      } : {}),
    });
  } else if (off) {
    const dx = props.targetX - props.sourceX;
    const dy = props.targetY - props.sourceY;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * off;
    const ny = (dx / len) * off;
    const x1 = props.sourceX + dx * 0.35 + nx;
    const y1 = props.sourceY + dy * 0.35 + ny;
    const x2 = props.sourceX + dx * 0.65 + nx;
    const y2 = props.sourceY + dy * 0.65 + ny;
    path = `M ${props.sourceX} ${props.sourceY} L ${x1} ${y1} L ${x2} ${y2} L ${props.targetX} ${props.targetY}`;
    lx = (x1 + x2) / 2;
    ly = (y1 + y2) / 2;
  } else {
    [path, lx, ly] = getSmoothStepPath({ ...props, borderRadius: 10 });
  }
  // Never let a pipe cut through another card: detour around it instead.
  if (!props.data?.straight && sRoute && tRoute && pathHitsBoxes(path, obstacles)) {
    const [p2, x2, y2] = straightPipeRoute(sRoute, tRoute, obstacles, { source: { x: props.sourceX, y: props.sourceY }, target: { x: props.targetX, y: props.targetY } });
    if (p2 && !pathHitsBoxes(p2, obstacles)) { path = p2; lx = x2; ly = y2; }
  }
  // Hand-shaped routes and live segment drags draw as a square polyline.
  const zoom = useStore((st) => st.transform[2]);
  const [drag, setDrag] = useState<Pt[] | null>(null);
  const src = { x: props.sourceX, y: props.sourceY }, tgt = { x: props.targetX, y: props.targetY };
  const saved = props.data?.route;
  let pts: Pt[] = saved && saved.length >= 2 ? repinRoute(saved, src, tgt) : simplifyRoute(polyOf(path.includes("Q") ? getSmoothStepPath({ ...props, borderRadius: 0 })[0] : path));
  if (drag) pts = drag;
  if (drag || (saved && saved.length >= 2)) [path, lx, ly] = polyPath(pts);
  const startSegDrag = (i: number, e: React.PointerEvent<Element>) => {
    e.stopPropagation(); e.preventDefault();
    if (bothOpen) {
      // A pipe with two loose ends moves as one piece when its body is dragged.
      const base0 = pts.map((p) => ({ ...p }));
      const sx0 = e.clientX, sy0 = e.clientY;
      let ddx = 0, ddy = 0;
      const el0 = e.currentTarget as Element;
      el0.setPointerCapture(e.pointerId);
      const mv = (ev: Event) => { const pe = ev as PointerEvent; ddx = (pe.clientX - sx0) / zoom; ddy = (pe.clientY - sy0) / zoom; setDrag(base0.map((p) => ({ x: p.x + ddx, y: p.y + ddy }))); };
      const up0 = () => { el0.removeEventListener("pointermove", mv); el0.removeEventListener("pointerup", up0); setDrag(null); if (Math.abs(ddx) + Math.abs(ddy) > 1) props.data?.onMove?.(props.id, ddx, ddy); };
      el0.addEventListener("pointermove", mv); el0.addEventListener("pointerup", up0);
      return;
    }
    const base = pts.map((p) => ({ ...p }));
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
    const move = (ev: Event) => { const pe = ev as PointerEvent; {
      let v = orig + (horiz ? pe.clientY - sy : pe.clientX - sx) / zoom;
      const near = snaps.find((s2) => Math.abs(s2 - v) < 8);
      if (near !== undefined) v = near;
      latest = base.map((p, j) => (j === k || j === k + 1 ? (horiz ? { x: p.x, y: v } : { x: v, y: p.y }) : p));
      setDrag(latest);
    } };
    const up = () => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up);
      setDrag(null);
      if (latest !== base) props.data?.onRoute?.(props.id, simplifyRoute(latest));
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  };
  // Hover branch handle: project the cursor onto the nearest straight run.
  const [hover, setHover] = useState<Pt | null>(null);
  const leaveT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepHover = () => { if (leaveT.current) clearTimeout(leaveT.current); leaveT.current = null; };
  const dropHover = () => { keepHover(); leaveT.current = setTimeout(() => setHover(null), 250); };
  const onHoverMove = (e: { clientX: number; clientY: number }) => {
    keepHover();
    const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    let best: Pt | null = null, bd = Infinity;
    for (let j = 1; j < pts.length; j++) {
      const a = pts[j - 1]!, b = pts[j]!;
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      if (l2 < 1) continue;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
      const q = { x: a.x + dx * t, y: a.y + dy * t };
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bd) { bd = d; best = q; }
    }
    if (best) setHover(best);
  };
  useEffect(() => () => keepHover(), []);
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
      {!drag && (
        <path
          d={path}
          fill="none"
          stroke="transparent"
          strokeWidth={22}
          style={{ pointerEvents: "stroke" }}
          onPointerMove={onHoverMove}
          onPointerLeave={dropHover}
        />
      )}
      {(props.selected || drag) && pts.slice(1).map((b, j) => {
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
          {/* Branch handle: follows the cursor along the pipe; falls back to the midpoint. */}
          {hover ? (
            <PipeDot edgeId={props.id} x={hover.x} y={hover.y} lift={0} plus selected onDrop={props.data?.onDotDrop} onStart={props.data?.onDotStart} onTap={props.data?.onDotTap} onEnter={keepHover} onLeave={dropHover} />
          ) : (
            <PipeDot edgeId={props.id} x={lx} y={ly - 18} selected={props.selected} onDrop={props.data?.onDotDrop} onStart={props.data?.onDotStart} onTap={props.data?.onDotTap} />
          )}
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

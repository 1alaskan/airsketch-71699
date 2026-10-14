import { useState } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  Handle,
  NodeResizer,
  Position,
  useInternalNode,
  useNodeId,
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
export type PipeEdgeT = Edge<{ size: string | null; dashed?: boolean; nitrogen?: boolean; offset?: number; straight?: boolean; orthogonal?: boolean }, "pipe">;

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

function EquipmentImage({ node, hasNotes }: { node: DNode; hasNotes: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  // The photo variant chosen in the Equipment panel counts as description text
  // so it feeds the same PHOTO_RULES lookup ("tank mounted", "piston").
  const VARIANT_TEXT: Record<NonNullable<DNode["variant"]>, string> = {
    "tank-mounted": "tank mounted",
    piston: "piston",
    refrigerated: "refrigerated",
    desiccant: "desiccant",
  };
  const variantText = node.variant ? VARIANT_TEXT[node.variant] ?? "" : "";
  const src = modelImageUrl(node.model ?? "", `${node.label} ${node.notes} ${variantText}`, node.type) || null;
  // A tall, narrow photo only fills a square box in height, so it gets a taller
  // box (and a slightly taller card) instead of drawing small and thin.
  const tall = photoIsTall(src ?? "");
  const size = tall ? (hasNotes ? "h-32 w-28" : "h-40 w-28") : hasNotes ? "h-20 w-28" : "h-28 w-28";
  if (src && failed !== src) {
    return <img src={src} alt="" className={cn(size, "object-contain")} onError={() => setFailed(src)} draggable={false} />;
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
  const missing = !n.model && !isCustomer;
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
        isCustomer ? "border-dashed border-steel/40 bg-muted" : missing ? "border-warning bg-warning-soft" : "border-border",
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
              : capacity ?? (n.model ? (showModel ? n.model : null) : <span className="italic">model?</span>)}
          </div>
          {hasNotes && (
            <div className="w-full line-clamp-2 text-center text-xs leading-snug text-muted-foreground">
              {n.notes}
            </div>
          )}
        </div>
      </div>
      {n.locked && <div className="absolute right-1 top-1 z-10 h-1.5 w-1.5 rounded-full bg-steel" title="Position locked" />}
    </div>
  );
}

type Box = { x: number; y: number; w: number; h: number };
function boxOf(n: ReturnType<typeof useInternalNode>): Box | null {
  if (!n) return null;
  const w = n.measured?.width ?? n.width ?? 0;
  const h = n.measured?.height ?? n.height ?? 0;
  if (!w || !h) return null;
  return { x: n.internals.positionAbsolute.x, y: n.internals.positionAbsolute.y, w, h };
}

export function PipeEdge(props: EdgeProps<PipeEdgeT>) {
  // Ends always sit on the dots; overlapping pipes get their middle run nudged
  // sideways (perpendicular to the pipe) so parallel pipes draw as separate lines.
  const off = props.data?.offset ?? 0;
  const sBox = boxOf(useInternalNode(props.source));
  const tBox = boxOf(useInternalNode(props.target));
  const nodeLookup = useStore((state) => state.nodeLookup);
  // Subscribe to live geometry as other equipment moves or resizes.
  const geometry = useStore((state) => [...state.nodeLookup.values()].map((n) => `${n.id}:${n.internals.positionAbsolute.x},${n.internals.positionAbsolute.y},${n.measured?.width},${n.measured?.height}`).join(";"));
  void geometry;
  const obstacles = [...nodeLookup.values()].filter((n) => n.id !== props.source && n.id !== props.target).flatMap((n) => {
    const box = boxOf(n);
    return box ? [box] : [];
  });
  let path: string;
  let lx: number;
  let ly: number;
  if (props.data?.straight && sBox && tBox) {
    // Grow end boxes by the dot offset so the arrowhead stops just outside the
    // card border (like normal pipes) instead of being hidden under the card.
    const grow = (b: Box): Box => ({ x: b.x - 8, y: b.y - 8, w: b.w + 16, h: b.h + 16 });
    [path, lx, ly] = straightPipeRoute(grow(sBox), grow(tBox), obstacles, { source: { x: props.sourceX, y: props.sourceY }, target: { x: props.targetX, y: props.targetY } });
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
  if (!props.data?.straight && sBox && tBox && pathHitsBoxes(path, obstacles)) {
    const grow = (b: Box): Box => ({ x: b.x - 8, y: b.y - 8, w: b.w + 16, h: b.h + 16 });
    const [p2, x2, y2] = straightPipeRoute(grow(sBox), grow(tBox), obstacles, { source: { x: props.sourceX, y: props.sourceY }, target: { x: props.targetX, y: props.targetY } });
    if (p2 && !pathHitsBoxes(p2, obstacles)) { path = p2; lx = x2; ly = y2; }
  }
  const size = props.data?.size ?? null;
  return (
    <>
      <BaseEdge
        path={path}
        style={{
          stroke: props.data?.nitrogen ? "var(--pipe-nitrogen)" : "var(--pipe)",
          strokeWidth: 2.5,
          fill: "none",
          ...(props.style ?? {}),
          ...(props.data?.dashed ? { strokeDasharray: "8 6" } : {}),
        }}
        {...(props.markerEnd ? { markerEnd: props.markerEnd } : {})}
      />
      {(
        <EdgeLabelRenderer>
          <div
            className={cn(
              "nodrag nopan pointer-events-auto absolute rounded border bg-card px-1.5 py-0.5 font-mono text-xs",
              size ? (props.data?.nitrogen ? "border-pipe-nitrogen/40 font-semibold text-pipe-nitrogen" : "border-pipe/40 font-semibold text-pipe") : "italic text-muted-foreground",
            )}
            style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}
          >
            {formatSize(size)}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

/** Tiny dot where one pipe joins another. One in/out dot per side, centered. */
export function JunctionNode({ selected }: NodeProps) {
  const dot = "h-full w-full rounded-full border-2 border-pipe bg-pipe";
  return (
    <div className={cn("relative h-3.5 w-3.5", selected && "rounded-full ring-2 ring-ring ring-offset-1")}>
      <div className={dot} />
      <Handle id="t1" type="target" position={Position.Left} style={{ top: "50%", left: -4 }} />
      <Handle id="ls1" type="source" position={Position.Left} style={{ top: "50%", left: -4 }} />
      <Handle id="s1" type="source" position={Position.Right} style={{ top: "50%", right: -4 }} />
      <Handle id="rt1" type="target" position={Position.Right} style={{ top: "50%", right: -4 }} />
      <Handle id="tt1" type="target" position={Position.Top} style={{ left: "50%", top: -4 }} />
      <Handle id="st1" type="source" position={Position.Top} style={{ left: "50%", top: -4 }} />
      <Handle id="tb1" type="target" position={Position.Bottom} style={{ left: "50%", bottom: -4 }} />
      <Handle id="sb1" type="source" position={Position.Bottom} style={{ left: "50%", bottom: -4 }} />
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

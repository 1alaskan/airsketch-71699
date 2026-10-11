import { useState } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  Handle,
  NodeResizer,
  Position,
  useNodeId,
  useStore,
  type EdgeProps,
  type Node,
  type NodeProps,
  type Edge,
} from "@xyflow/react";
import { cn } from "@/lib/utils";
import { modelImageUrl } from "@/lib/airsketch/config";
import { formatSize } from "@/lib/airsketch/apply";
import type { DNode } from "@/lib/airsketch/types";
import { EquipmentIcon, PlantIcon } from "./icons";

// three connection dots per side, at 20% / 50% / 80% of the card height
export const HANDLE_SPOTS = ["20%", "50%", "80%"] as const;

/** Connection dots on all four sides so pipes can run in any direction. */
function SideHandles() {
  return (
    <>
      {HANDLE_SPOTS.map((top, i) => (
        <Handle key={`t${i}`} id={`t${i}`} type="target" position={Position.Left} style={{ top }} />
      ))}
      {HANDLE_SPOTS.map((top, i) => (
        <Handle key={`ls${i}`} id={`ls${i}`} type="source" position={Position.Left} style={{ top }} />
      ))}
      {HANDLE_SPOTS.map((top, i) => (
        <Handle key={`s${i}`} id={`s${i}`} type="source" position={Position.Right} style={{ top }} />
      ))}
      {HANDLE_SPOTS.map((top, i) => (
        <Handle key={`rt${i}`} id={`rt${i}`} type="target" position={Position.Right} style={{ top }} />
      ))}
      {HANDLE_SPOTS.map((left, i) => (
        <Handle key={`tt${i}`} id={`tt${i}`} type="target" position={Position.Top} style={{ left }} />
      ))}
      {HANDLE_SPOTS.map((left, i) => (
        <Handle key={`st${i}`} id={`st${i}`} type="source" position={Position.Top} style={{ left }} />
      ))}
      {HANDLE_SPOTS.map((left, i) => (
        <Handle key={`tb${i}`} id={`tb${i}`} type="target" position={Position.Bottom} style={{ left }} />
      ))}
      {HANDLE_SPOTS.map((left, i) => (
        <Handle key={`sb${i}`} id={`sb${i}`} type="source" position={Position.Bottom} style={{ left }} />
      ))}
    </>
  );
}

export type EquipmentNodeT = Node<{ node: DNode; num?: number }, "equipment">;
export type PipeEdgeT = Edge<{ size: string | null; nitrogen?: boolean; offset?: number }, "pipe">;

function EquipmentImage({ node }: { node: DNode }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = modelImageUrl(node.model ?? "", `${node.label} ${node.notes}`, node.type) || null;
  if (src && failed !== src) {
    return <img src={src} alt="" className="h-28 w-28 object-contain" onError={() => setFailed(src)} draggable={false} />;
  }
  return <EquipmentIcon type={node.type} className="h-28 w-28 text-steel" />;
}

export function EquipmentNode({ data, selected }: NodeProps<EquipmentNodeT>) {
  const n = data.node;
  const isCustomer = n.type === "customer";
  const missing = !n.model && !isCustomer;
  return (
    <div
      className={cn(
        "animate-node-pop relative flex h-full w-full min-w-44 flex-col items-center justify-center gap-1 rounded-md border-2 bg-card px-2 pb-2 pt-3 shadow-sm",
        isCustomer ? "border-dashed border-steel/40 bg-muted" : missing ? "border-warning bg-warning-soft" : "border-border",
        selected && "ring-2 ring-ring ring-offset-2",
      )}
    >
      <NodeResizer isVisible={selected} minWidth={140} minHeight={140} lineClassName="!border-primary/40" handleClassName="!h-2.5 !w-2.5 !rounded-sm !border-primary !bg-card" />
      <SideHandles />
      {data.num !== undefined && (
        <div className="absolute left-1 top-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1 font-mono text-xs font-bold text-primary-foreground">
          {data.num}
        </div>
      )}
      {isCustomer ? <PlantIcon className="h-28 w-28 text-steel" /> : <EquipmentImage node={n} />}
      <div className="w-full truncate text-center font-mono text-sm font-semibold">
        {n.model ?? (isCustomer ? (n.label || "To customer") : <span className="italic text-muted-foreground">model?</span>)}
      </div>
      <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        {isCustomer ? "customer" : n.label ? `${n.label} · ` : ""}
        {!isCustomer && n.type}
      </div>
      {n.locked && <div className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-steel" title="Position locked" />}
    </div>
  );
}

export function PipeEdge(props: EdgeProps<PipeEdgeT>) {
  // Ends always sit on the dots; overlapping pipes get their middle run nudged
  // sideways (perpendicular to the pipe) so parallel pipes draw as separate lines.
  const off = props.data?.offset ?? 0;
  let path: string;
  let lx: number;
  let ly: number;
  if (off) {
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
  const size = props.data?.size ?? null;
  return (
    <>
      <BaseEdge path={path} {...(props.markerEnd ? { markerEnd: props.markerEnd } : {})} />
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

export const nodeTypes = { equipment: EquipmentNode };
export const edgeTypes = { pipe: PipeEdge };

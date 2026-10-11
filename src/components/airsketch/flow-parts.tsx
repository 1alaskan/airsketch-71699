import { useState } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  Handle,
  Position,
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
export type PlantNodeT = Node<Record<string, never>, "plant">;
export type PipeEdgeT = Edge<{ size: string | null; plant?: boolean; nitrogen?: boolean; offset?: number }, "pipe">;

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
  const missing = !n.model;
  return (
    <div
      className={cn(
        "animate-node-pop relative flex w-44 flex-col items-center gap-1 rounded-md border-2 bg-card px-2 pb-2 pt-3 shadow-sm",
        missing ? "border-warning bg-warning-soft" : "border-border",
        selected && "ring-2 ring-ring ring-offset-2",
      )}
    >
      <SideHandles />
      {data.num !== undefined && (
        <div className="absolute left-1 top-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1 font-mono text-xs font-bold text-primary-foreground">
          {data.num}
        </div>
      )}
      <EquipmentImage node={n} />
      <div className="w-full truncate text-center font-mono text-sm font-semibold">
        {n.model ?? <span className="italic text-muted-foreground">model?</span>}
      </div>
      <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        {n.label ? `${n.label} · ` : ""}
        {n.type}
      </div>
      {n.locked && <div className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-steel" title="Position locked" />}
    </div>
  );
}

export function PlantNode() {
  return (
    <div className="flex w-28 cursor-grab flex-col items-center gap-1 rounded-md border-2 border-dashed border-steel/40 bg-muted px-2 py-3 active:cursor-grabbing">
      <SideHandles />
      <PlantIcon className="h-10 w-10 text-steel" />
      <div className="text-xs font-semibold uppercase tracking-wider text-steel">To plant</div>
    </div>
  );
}

export function PipeEdge(props: EdgeProps<PipeEdgeT>) {
  const off = props.data?.offset ?? 0;
  const [path, lx, ly] = getSmoothStepPath({ ...props, sourceY: props.sourceY + off, targetY: props.targetY + off, borderRadius: 10 });
  const size = props.data?.size ?? null;
  return (
    <>
      <BaseEdge path={path} {...(props.markerEnd ? { markerEnd: props.markerEnd } : {})} style={props.data?.plant ? { strokeDasharray: "6 4" } : undefined} />
      {!props.data?.plant && (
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

export const nodeTypes = { equipment: EquipmentNode, plant: PlantNode };
export const edgeTypes = { pipe: PipeEdge };

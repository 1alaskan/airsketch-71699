import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { ReactFlowInstance } from "@xyflow/react";
import type { Diagram } from "@/lib/airsketch/types";
import type { useHistory } from "@/hooks/use-diagram-history";

export type Sel = { kind: "node" | "edge"; id: string } | null;
export type Update = (fn: (d: Diagram) => Diagram) => void;
export type History = ReturnType<typeof useHistory>;
export type Flow = ReactFlowInstance;
export type Setter<T> = Dispatch<SetStateAction<T>>;
export type Point = { x: number; y: number };
export type PipeRefs = {
  joinPipesRef: MutableRefObject<(edgeId: string, sx: number, sy: number, fx: number, fy: number) => void>;
  dotStartRef: MutableRefObject<(edgeId: string, fx: number, fy: number) => void>;
  dotTapRef: MutableRefObject<(edgeId: string, fx: number, fy: number) => void>;
  routeRef: MutableRefObject<(edgeId: string, pts: Point[]) => void>;
  moveRef: MutableRefObject<(edgeId: string, dx: number, dy: number) => void>;
};

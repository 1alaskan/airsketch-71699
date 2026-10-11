export type NodeType =
  | "compressor"
  | "dryer"
  | "filter"
  | "separator"
  | "receiver"
  | "drain"
  | "other";

export interface DNode {
  id: string;
  type: NodeType;
  model: string | null;
  label: string;
  notes: string;
  locked: boolean;
  x?: number;
  y?: number;
}

export interface DEdge {
  id: string;
  source: string;
  target: string;
  size: string | null;
  sourceHandle?: string;
  targetHandle?: string;
}

export interface Question {
  id: string;
  text: string;
}

export interface Diagram {
  title: string;
  nodes: DNode[];
  edges: DEdge[];
  questions: Question[];
  seq: number;
  lastRef: string | null;
}

export interface ToolCall {
  name: string;
  input: Record<string, unknown>;
}

export const emptyDiagram = (): Diagram => ({
  title: "Untitled system",
  nodes: [],
  edges: [],
  questions: [],
  seq: 1,
  lastRef: null,
});

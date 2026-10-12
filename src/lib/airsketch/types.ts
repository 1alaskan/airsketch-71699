export type NodeType =
  | "compressor"
  | "dryer"
  | "filter"
  | "separator"
  | "receiver"
  | "drain"
  | "nitrogen"
  | "valve"
  | "customer"
  | "other";

export interface DNode {
  id: string;
  type: NodeType;
  model: string | null;
  label: string;
  notes: string;
  locked: boolean;
  /** Chronological number shown on the card; nodes can be referred to by it. */
  num?: number;
  x?: number;
  y?: number;
  /** User-chosen card size (drag the corner handles); undefined = default size. */
  w?: number | undefined;
  h?: number | undefined;
}

export interface DEdge {
  id: string;
  source: string;
  target: string;
  size: string | null;
  sourceHandle?: string | undefined;
  targetHandle?: string | undefined;
  straight?: boolean | undefined;
  /** Split pipes use only horizontal/vertical runs, never diagonal lanes. */
  orthogonal?: boolean | undefined;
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

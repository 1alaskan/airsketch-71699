export type NodeType =
  | "compressor"
  | "dryer"
  | "desiccant"
  | "filter"
  | "separator"
  | "receiver"
  | "drain"
  | "nitrogen"
  | "valve"
  | "customer"
  /** Tiny dot where one pipe joins another; not equipment, never numbered. */
  | "junction"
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
  /** Compressor photo style chosen in the Equipment panel. */
  variant?: "tank-mounted" | "piston" | undefined;
  /** Junction that is a pipe's loose, unattached end (draggable, shows a dot). */
  open?: boolean | undefined;
}

export interface DEdge {
  id: string;
  source: string;
  target: string;
  size: string | null;
  /** Per straight run diameters (start → end); missing entries use `size`. */
  segmentSizes?: (string | null)[] | undefined;
  sourceHandle?: string | undefined;
  targetHandle?: string | undefined;
  straight?: boolean | undefined;
  /** Split pipes use only horizontal/vertical runs, never diagonal lanes. */
  orthogonal?: boolean | undefined;
  /** Hand-shaped square route (corner points, ends re-pinned to live dots). */
  route?: { x: number; y: number }[] | undefined;
  /** Dotted line (e.g. signal/control or future line) instead of a solid pipe. */
  dashed?: boolean | undefined;
  /** The user picked these exact connection dots by hand; never re-aim them on drag. */
  userHandles?: boolean | undefined;
}

/** Free text box placed on the canvas; not equipment, never numbered. */
export interface DText {
  id: string;
  text: string;
  x: number;
  y: number;
}

/** End of a free dotted line: grounded on a pipe (edge + fraction t along it),
 *  docked on an equipment dot (node + handle), or free at x/y. */
export interface DLineEnd {
  x: number;
  y: number;
  edge?: string | undefined;
  t?: number | undefined;
  node?: string | undefined;
  handle?: string | undefined;
}

/** Standalone dotted line with two grounding points; not a pipe, not equipment. */
export interface DLine {
  id: string;
  a: DLineEnd;
  b: DLineEnd;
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
  texts?: DText[];
  lines?: DLine[];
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

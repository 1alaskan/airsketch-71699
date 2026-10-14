import { isNitrogenEquipment, isTankText, knownModelType, normalizeModel, NODE_TYPES, TANK_MODEL } from "./config";
import type { DEdge, Diagram, DNode, NodeType, ToolCall } from "./types";

export const nodeName = (n: DNode) => n.model || n.label || n.type;

export function formatSize(size: string | null): string {
  if (!size) return "?";
  return size.replace(/["”]|\s*(in|inch|inches)$/i, "").trim() + '"';
}

function cleanSize(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v).replace(/["”]|\s*(in|inch|inches)$/i, "").trim();
  return s || null;
}

function asType(v: unknown, fallback: NodeType): NodeType {
  const s = String(v ?? "").toLowerCase();
  return (NODE_TYPES as string[]).includes(s) ? (s as NodeType) : fallback;
}

/** A tank is always modelled as "Tank", whatever the AI or an older save file called it. */
function tankModel(n: { type: NodeType; model: string | null; label: string; notes: string }): string | null {
  if (n.type !== "receiver" && !isTankText(`${n.model ?? ""} ${n.label} ${n.notes}`)) return n.model;
  return TANK_MODEL;
}

/** A nitrogen generator is its own equipment type, whatever the AI or an older save file called it. */
function nitrogenType(n: { type: NodeType; model: string | null; label: string; notes: string }): NodeType {
  if (n.type !== "other") return n.type;
  return isNitrogenEquipment(`${n.model ?? ""} ${n.label} ${n.notes}`) ? "nitrogen" : n.type;
}

/** Number every node 1..n in diagram order, so numbers stay gap-free.
 *  Customers are always numbered last, so a customer is always the highest number. */
export function renumber(d: Diagram): Diagram {
  // A junction whose pipes have all been deleted is an invisible leftover fitting,
  // so drop it rather than leaving a stray point in the drawing.
  const joined = new Set(d.edges.flatMap((e) => [e.source, e.target]));
  d.nodes = d.nodes.filter((n) => n.type !== "junction" || joined.has(n.id));
  const ordered = [...d.nodes.filter((n) => n.type !== "customer" && n.type !== "junction"), ...d.nodes.filter((n) => n.type === "customer")];
  ordered.forEach((n, i) => (n.num = i + 1));
  // Junctions are pipe fittings, not equipment: never numbered.
  for (const n of d.nodes) if (n.type === "junction") delete n.num;
  return d;
}

/** Bring a diagram loaded from storage or a JSON file up to the current rules. */
export function normalizeDiagram(d: Diagram): Diagram {
  renumber(d);
  return {
    ...d,
    nodes: d.nodes.map((n) => {
      // Older saves stored the dryer style as a variant; the two dryers are
      // separate equipment types now, so lift the variant onto the type.
      const v = n.variant as string | undefined;
      const migrated =
        v === "desiccant"
          ? { ...n, type: "desiccant" as NodeType, variant: undefined }
          : v === "refrigerated"
            ? { ...n, variant: undefined }
            : n;
      return { ...migrated, type: nitrogenType(migrated), model: tankModel(migrated) };
    }),
  };
}

export function resolveNode(d: Diagram, ref: unknown): DNode | undefined {
  if (ref === null || ref === undefined) return undefined;
  const r = String(ref).trim();
  if (!r) return undefined;
  if (/^(it|that|this)$/i.test(r) && d.lastRef) return d.nodes.find((n) => n.id === d.lastRef);
  // A bare number — "connect 3 to the tank", "delete 2" — means the numbered component.
  const numMatch = r.match(/^(?:(?:node|component|unit|equipment|machine|number|item)s?\s*(?:number|no\.?|#)?|no\.?|#)?\s*(\d+)$/i);
  if (numMatch) {
    const byNum = d.nodes.find((n) => n.num === Number(numMatch[1]));
    if (byNum) return byNum;
  }
  const byId = d.nodes.find((n) => n.id === r);
  if (byId) return byId;
  const k = normalizeModel(r);
  const rev = [...d.nodes].reverse();
  return (
    rev.find((n) => n.model && normalizeModel(n.model) === k) ||
    rev.find((n) => normalizeModel(n.label) === k) ||
    rev.find((n) => n.type === k)
  );
}

function resolveEdge(d: Diagram, ref: unknown): DEdge | undefined {
  const r = String(ref ?? "").trim();
  const e = d.edges.find((x) => x.id === r);
  if (e) return e;
  if (d.lastRef) return d.edges.find((x) => x.id === d.lastRef);
  return undefined;
}

/** Apply tool calls in order. Returns the new diagram and plain-English summaries. */
export function applyToolCalls(start: Diagram, calls: ToolCall[]): { diagram: Diagram; summary: string[] } {
  let d: Diagram = renumber(structuredClone(start));
  const summary: string[] = [];

  for (const call of calls) {
    const name = call.name;
    const input = call.input as any;
    switch (name) {
      case "add_node": {
        const model = input.model ? String(input.model) : null;
        const label = String(input.label ?? "");
        const notes = String(input.notes ?? "");
        const base = asType(input.type, knownModelType(model) ?? "other");
        const type = nitrogenType({ type: base, model, label, notes });
        const id = `n${d.seq}`;
        d.nodes.push({ id, type, model: tankModel({ type, model, label, notes }), label, notes, locked: false, num: d.nodes.length + 1 });
        d.seq++;
        d.lastRef = id;
        summary.push(`Added ${model ?? "unknown-model"} ${type}.`);
        break;
      }
      case "connect": {
        const a = resolveNode(d, input.from);
        const b = resolveNode(d, input.to);
        if (!a || !b) {
          summary.push(`Couldn't connect ${input.from} to ${input.to} (not found).`);
          break;
        }
        const size = cleanSize(input.pipe_size_in);
        const dotted = input.dashed === true || String(input.dashed).toLowerCase() === "true";
        const existing = d.edges.find((e) => e.source === a.id && e.target === b.id);
        if (existing) {
          if (size) existing.size = size;
          if (dotted) existing.dashed = true;
          d.lastRef = existing.id;
        } else {
          const id = `e${d.seq++}`;
          d.edges.push({ id, source: a.id, target: b.id, size, ...(dotted ? { dashed: true } : {}) });
          d.lastRef = id;
        }
        summary.push(`Connected ${nodeName(a)} to ${nodeName(b)}${size ? ` at ${size} in` : " (size unknown)"}${dotted ? " as a dotted line" : ""}.`);
        break;
      }
      case "set_pipe_size": {
        const e = resolveEdge(d, input.edge_id);
        if (!e) {
          summary.push("Couldn't find that line.");
          break;
        }
        e.size = cleanSize(input.size);
        d.lastRef = e.id;
        const a = d.nodes.find((n) => n.id === e.source);
        const b = d.nodes.find((n) => n.id === e.target);
        summary.push(`Set ${a ? nodeName(a) : "?"} → ${b ? nodeName(b) : "?"} to ${formatSize(e.size)}.`);
        break;
      }
      case "set_line_style": {
        const e = resolveEdge(d, input.edge_id);
        if (!e) {
          summary.push("Couldn't find that line.");
          break;
        }
        const dotted = String(input.style ?? "").toLowerCase() !== "solid";
        e.dashed = dotted ? true : undefined;
        d.lastRef = e.id;
        const a = d.nodes.find((n) => n.id === e.source);
        const b = d.nodes.find((n) => n.id === e.target);
        summary.push(`${a ? nodeName(a) : "?"} → ${b ? nodeName(b) : "?"} is now ${dotted ? "a dotted line" : "a solid pipe"}.`);
        break;
      }
      case "update_node": {
        const n = resolveNode(d, input.id);
        if (!n) {
          summary.push(`Couldn't find ${input.id}.`);
          break;
        }
        const f = (input.fields ?? {}) as any;
        if ("model" in f) n.model = f.model ? String(f.model) : null;
        if ("type" in f) n.type = asType(f.type, n.type);
        if ("label" in f) n.label = String(f.label ?? "");
        if ("notes" in f) n.notes = String(f.notes ?? "");
        n.type = nitrogenType(n);
        n.model = tankModel(n);
        d.lastRef = n.id;
        summary.push(`Updated ${nodeName(n)}.`);
        break;
      }
      case "delete_node": {
        const n = resolveNode(d, input.id);
        if (!n) {
          summary.push(`Couldn't find ${input.id}.`);
          break;
        }
        d = removeNode(d, n.id);
        summary.push(`Removed ${nodeName(n)}.`);
        break;
      }
      case "delete_edge": {
        const e = resolveEdge(d, input.id);
        if (!e) {
          summary.push("Couldn't find that line.");
          break;
        }
        d.edges = d.edges.filter((x) => x.id !== e.id);
        summary.push("Removed a line.");
        break;
      }
      case "note_unknown": {
        const text = String(input.text ?? "").trim();
        if (text) {
          d.questions.push({ id: `q${d.seq++}`, text });
          summary.push(`Question: ${text}`);
        }
        break;
      }
      default:
        summary.push(`Ignored unknown action ${name}.`);
    }
  }
  return { diagram: d, summary };
}

export function removeNode(d: Diagram, id: string): Diagram {
  return renumber({
    ...d,
    nodes: d.nodes.filter((n) => n.id !== id),
    edges: d.edges.filter((e) => e.source !== id && e.target !== id),
    lastRef: d.lastRef === id ? null : d.lastRef,
  });
}

/** Hardcoded demo operations (no AI needed). */
export const SAMPLE_CALLS: ToolCall[] = [
  { name: "add_node", input: { type: "compressor", model: "GA20FF", label: "" } },
  { name: "add_node", input: { type: "receiver", model: "Tank", label: "70 Gallon Tank" } },
  { name: "add_node", input: { type: "dryer", model: "UD 50+", label: "" } },
  { name: "add_node", input: { type: "customer", model: null, label: "To customer" } },
  { name: "connect", input: { from: "GA20FF", to: "70 Gallon Tank", pipe_size_in: "1" } },
  { name: "connect", input: { from: "70 Gallon Tank", to: "UD 50+", pipe_size_in: null } },
  { name: "connect", input: { from: "UD 50+", to: "To customer", pipe_size_in: null } },
];

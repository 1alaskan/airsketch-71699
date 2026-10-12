import { createServerFn } from "@tanstack/react-start";
import { KNOWN_MODELS, SYSTEM_PROMPT } from "./config";
import type { Diagram, ToolCall } from "./types";

const MODEL = "anthropic/claude-haiku-4-5";

const nodeTypeEnum = ["compressor", "dryer", "filter", "separator", "receiver", "drain", "nitrogen", "valve", "customer", "other"];
const ref = { type: "string", description: "Existing node: its number (e.g. 3), node id (e.g. n3), or model name — including ones added earlier in this response." };

const TOOLS = [
  {
    name: "add_node",
    description: "Add a piece of equipment.",
    input_schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: nodeTypeEnum },
        model: { type: ["string", "null"], description: "Model name, or null if not stated." },
        label: { type: "string", description: "Optional short label." },
        notes: { type: "string", description: "Optional mounting or installation detail exactly as the user said it, e.g. 'tank mounted'." },
      },
      required: ["type", "model"],
    },
  },
  {
    name: "connect",
    description: "Connect two nodes with a pipe in the direction of air flow.",
    input_schema: {
      type: "object",
      properties: {
        from: ref,
        to: ref,
        pipe_size_in: { type: ["string", "null"], description: "Pipe size in inches as stated (e.g. '1', '1/2'), or null if not stated." },
        dashed: { type: "boolean", description: "true only when the user asked for a dotted, dashed, planned or future line instead of a real pipe." },
      },
      required: ["from", "to", "pipe_size_in"],
    },
  },
  {
    name: "set_line_style",
    description: "Make an existing line dotted (planned, future or signal line) or turn it back into a solid pipe.",
    input_schema: {
      type: "object",
      properties: {
        edge_id: { type: "string", description: "The line's id from the diagram context; use the most recent line when the user says 'that line' or 'it'." },
        style: { type: "string", enum: ["dotted", "solid"] },
      },
      required: ["edge_id", "style"],
    },
  },
  {
    name: "set_pipe_size",
    description: "Set the pipe size of an existing edge.",
    input_schema: {
      type: "object",
      properties: { edge_id: { type: "string" }, size: { type: "string" } },
      required: ["edge_id", "size"],
    },
  },
  {
    name: "update_node",
    description: "Change fields of an existing node.",
    input_schema: {
      type: "object",
      properties: {
        id: ref,
        fields: {
          type: "object",
          properties: {
            type: { type: "string", enum: nodeTypeEnum },
            model: { type: ["string", "null"] },
            label: { type: "string" },
            notes: { type: "string" },
          },
        },
      },
      required: ["id", "fields"],
    },
  },
  { name: "delete_node", description: "Delete a node and its pipes.", input_schema: { type: "object", properties: { id: ref }, required: ["id"] } },
  { name: "delete_edge", description: "Delete a pipe.", input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "note_unknown", description: "Record something unclear as an open question.", input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
];

export type InterpretResult = { ok: true; callsJson: string } | { ok: false; error: string };

export const interpret = createServerFn({ method: "POST" })
  .inputValidator((input: { utterance: string; diagram: Diagram }) => {
    if (typeof input?.utterance !== "string" || !input.utterance.trim()) throw new Error("Empty command");
    return { utterance: input.utterance.slice(0, 2000), diagram: input.diagram };
  })
  .handler(async ({ data }): Promise<InterpretResult> => {
    const key = process.env["LOVABLE_API_KEY"];
    if (!key) return { ok: false, error: "AI is not configured." };
    const d = data.diagram;
    const context = {
      nodes: (d?.nodes ?? []).map((n) => ({ number: n.num, id: n.id, type: n.type, model: n.model, label: n.label || undefined, notes: n.notes || undefined })),
      edges: (d?.edges ?? []).map((e) => ({ id: e.id, from: e.source, to: e.target, pipe_size_in: e.size, line_style: e.dashed ? "dotted" : "solid" })),
      most_recent_item: d?.lastRef ?? null,
    };
    const system = `${SYSTEM_PROMPT}\n\nKNOWN_MODELS:\n${KNOWN_MODELS.map((m) => `- ${m.model} (${m.type})`).join("\n")}`;

    const messages: any[] = [
      {
        role: "user",
        content: `Current diagram:\n${JSON.stringify(context)}\n\nUser said: "${data.utterance}"\n\nMake every tool call needed (add_node AND connect calls for any flow described). Reference nodes you add or that already exist by their number, model name, or id. If the user mentions how equipment is mounted or installed (e.g. "tank mounted"), put that in the node's notes. If the user does not name a model, still add the node with model null — never invent a model from KNOWN_MODELS that they did not mention.`,
      },
    ];
    const calls: ToolCall[] = [];
    for (let round = 0; round < 3; round++) {
      const r = await callOnce(key, system, messages);
      if ("error" in r) {
        if (calls.length) break;
        return { ok: false, error: r.error };
      }
      calls.push(...r.blocks.map((b) => ({ name: b.name, input: b.input })));
      if (r.stop !== "tool_use" || r.blocks.length === 0) break;
      messages.push({ role: "assistant", content: r.content });
      messages.push({
        role: "user",
        content: r.blocks.map((b) => ({ type: "tool_result", tool_use_id: b.id, content: "applied" })),
      });
    }
    return { ok: true, callsJson: JSON.stringify(calls) };
  });

async function callOnce(key: string, system: string, messages: unknown[]) {
  const res = await fetch("https://ai.gateway.lovable.dev/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "anthropic-version": "2023-06-01",
      "Lovable-API-Key": key,
      "X-Lovable-AIG-SDK": "fetch",
    },
    body: JSON.stringify({ model: MODEL, max_tokens: 1024, stream: true, system, tools: TOOLS, messages }),
  });
  if (!res.ok || !res.body) {
    const t = await res.text().catch(() => "");
    console.error("AI gateway error", res.status, t);
    let msg = `AI request failed (${res.status}).`;
    try {
      const j = JSON.parse(t);
      msg = j?.error?.message || j?.message || msg;
    } catch { /* ignore */ }
    return { error: msg };
  }
  const open = new Map<number, { id: string; name: string; json: string } | { text: string }>();
  const blocks: { id: string; name: string; input: Record<string, unknown> }[] = [];
  const content: unknown[] = [];
  let stop: string | null = null;
  let streamError: string | null = null;
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      for (const line of chunk.split("\n")) {
        if (!line.startsWith("data:")) continue;
        let ev: any;
        try { ev = JSON.parse(line.slice(5).trim()); } catch { continue; }
        if (ev.type === "content_block_start") {
          const cb = ev.content_block;
          if (cb?.type === "tool_use") open.set(ev.index, { id: cb.id, name: cb.name, json: "" });
          else if (cb?.type === "text") open.set(ev.index, { text: "" });
        } else if (ev.type === "content_block_delta") {
          const b = open.get(ev.index) as any;
          if (b && ev.delta?.type === "input_json_delta") b.json += ev.delta.partial_json ?? "";
          if (b && ev.delta?.type === "text_delta") b.text += ev.delta.text ?? "";
        } else if (ev.type === "content_block_stop") {
          const b = open.get(ev.index) as any;
          if (b && "name" in b) {
            let input: Record<string, unknown> = {};
            try { input = b.json ? JSON.parse(b.json) : {}; } catch { /* skip */ }
            blocks.push({ id: b.id, name: b.name, input });
            content.push({ type: "tool_use", id: b.id, name: b.name, input });
          } else if (b?.text) content.push({ type: "text", text: b.text });
          open.delete(ev.index);
        } else if (ev.type === "message_delta") {
          stop = ev.delta?.stop_reason ?? stop;
        } else if (ev.type === "error") {
          streamError = ev.error?.message ?? "AI stream error";
        }
      }
    }
  }
  if (streamError && blocks.length === 0) return { error: streamError };
  return { blocks, content, stop };
}

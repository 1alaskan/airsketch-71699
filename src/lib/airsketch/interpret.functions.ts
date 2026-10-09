import { createServerFn } from "@tanstack/react-start";
import { KNOWN_MODELS, SYSTEM_PROMPT } from "./config";
import type { Diagram, ToolCall } from "./types";

const MODEL = "anthropic/claude-haiku-4-5";

const nodeTypeEnum = ["compressor", "dryer", "filter", "separator", "receiver", "drain", "other"];
const ref = { type: "string", description: "Existing node id (e.g. n3) or model name of a node (including ones added earlier in this response)." };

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
      },
      required: ["from", "to", "pipe_size_in"],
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
      nodes: (d?.nodes ?? []).map((n) => ({ id: n.id, type: n.type, model: n.model, label: n.label || undefined })),
      edges: (d?.edges ?? []).map((e) => ({ id: e.id, from: e.source, to: e.target, pipe_size_in: e.size })),
      most_recent_item: d?.lastRef ?? null,
    };
    const system = `${SYSTEM_PROMPT}\n\nKNOWN_MODELS:\n${KNOWN_MODELS.map((m) => `- ${m.model} (${m.type})`).join("\n")}`;

    const res = await fetch("https://ai.gateway.lovable.dev/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "anthropic-version": "2023-06-01",
        "Lovable-API-Key": key,
        "X-Lovable-AIG-SDK": "fetch",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1024,
        stream: true,
        system,
        tools: TOOLS,
        messages: [
          {
            role: "user",
            content: `Current diagram:\n${JSON.stringify(context)}\n\nUser said: "${data.utterance}"\n\nMake every tool call needed in this single response (all add_node calls AND all connect calls for any flow described). You will not get another turn or see tool results. To connect nodes you add now, reference them by model name.`,
          },
        ],
      }),
    });
    if (!res.ok || !res.body) {
      const t = await res.text().catch(() => "");
      console.error("AI gateway error", res.status, t);
      let msg = `AI request failed (${res.status}).`;
      try {
        const j = JSON.parse(t);
        msg = j?.error?.message || j?.message || msg;
      } catch { /* ignore */ }
      return { ok: false, error: msg };
    }

    const blocks = new Map<number, { name: string; json: string }>();
    const calls: ToolCall[] = [];
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let streamError: string | null = null;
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
          if (ev.type === "content_block_start" && ev.content_block?.type === "tool_use") {
            blocks.set(ev.index, { name: ev.content_block.name, json: "" });
          } else if (ev.type === "content_block_delta" && ev.delta?.type === "input_json_delta") {
            const b = blocks.get(ev.index);
            if (b) b.json += ev.delta.partial_json ?? "";
          } else if (ev.type === "content_block_stop") {
            const b = blocks.get(ev.index);
            if (b) {
              try { calls.push({ name: b.name, input: b.json ? JSON.parse(b.json) : {} }); } catch { /* skip */ }
              blocks.delete(ev.index);
            }
          } else if (ev.type === "error") {
            streamError = ev.error?.message ?? "AI stream error";
          }
        }
      }
    }
    if (streamError && calls.length === 0) return { ok: false, error: streamError };
    return { ok: true, callsJson: JSON.stringify(calls) };
  });

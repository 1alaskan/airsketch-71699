import { useCallback, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import type { useHistory } from "@/hooks/use-diagram-history";
import { useSpeech } from "@/hooks/use-speech";
import { applyToolCalls, SAMPLE_CALLS } from "@/lib/airsketch/apply";
import { interpret, type InterpretResult } from "@/lib/airsketch/interpret.functions";
import type { ToolCall } from "@/lib/airsketch/types";

interface LogEntry {
  id: number;
  text: string;
  status: "pending" | "ok" | "nochange" | "error";
  summary: string[];
  error?: string | undefined;
}

export function useAiCommands(h: ReturnType<typeof useHistory>) {
  const interpretFn = useServerFn(interpret);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const logId = useRef(1);

  // commands
  const runCommand = useCallback((utter: string, existingId?: number) => {
    const id = existingId ?? logId.current++;
    if (existingId) setLog((l) => l.map((e) => (e.id === id ? { ...e, status: "pending", error: undefined } : e)));
    else setLog((l) => [{ id, text: utter, status: "pending", summary: [] }, ...l]);
    setBusy((b) => b + 1);
    return (queue.current = queue.current.then(async () => {
      try {
        const res = (await interpretFn({ data: { utterance: utter, diagram: h.ref.current } })) as InterpretResult;
        if (!res.ok) throw new Error(res.error);
        const calls = JSON.parse(res.callsJson) as ToolCall[];
        if (calls.length === 0) {
          setLog((l) => l.map((e) => (e.id === id ? { ...e, status: "nochange", summary: ["No change made"] } : e)));
          return;
        }
        const { diagram: next, summary } = applyToolCalls(h.ref.current, calls);
        h.commit(next);
        setLog((l) => l.map((e) => (e.id === id ? { ...e, status: "ok", summary } : e)));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Request failed";
        toast.error("Couldn't apply that command", { description: msg });
        setLog((l) => l.map((e) => (e.id === id ? { ...e, status: "error", error: msg } : e)));
      } finally {
        setBusy((b) => b - 1);
      }
    }));
  }, [h, interpretFn]);

  const onUtterance = (utter: string) => runCommand(utter);
  const speech = useSpeech(onUtterance);

  const send = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    runCommand(t);
  };

  const runSample = () => {
    const { diagram: next, summary } = applyToolCalls(h.ref.current, SAMPLE_CALLS);
    h.commit(next);
    setLog((l) => [{ id: logId.current++, text: "Sample system", status: "ok", summary }, ...l]);
  };

  return { log, text, setText, busy, runCommand, onUtterance, speech, send, runSample };
}

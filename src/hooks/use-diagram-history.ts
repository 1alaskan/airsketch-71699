import { useCallback, useRef, useState } from "react";
import { emptyDiagram, type Diagram } from "@/lib/airsketch/types";

export function useHistory() {
  const [state, setState] = useState<{ past: Diagram[]; present: Diagram; future: Diagram[] }>({
    past: [], present: emptyDiagram(), future: [],
  });
  const ref = useRef(state.present);
  ref.current = state.present;
  const commit = useCallback((next: Diagram) => {
    ref.current = next;
    setState((s) => ({ past: [...s.past.slice(-99), s.present], present: next, future: [] }));
  }, []);
  const replace = useCallback((next: Diagram) => {
    ref.current = next;
    setState((s) => ({ ...s, present: next }));
  }, []);
  const undo = useCallback(() => setState((s) => {
    if (!s.past.length) return s;
    const prev = s.past[s.past.length - 1]!;
    ref.current = prev;
    return { past: s.past.slice(0, -1), present: prev, future: [s.present, ...s.future] };
  }), []);
  const redo = useCallback(() => setState((s) => {
    if (!s.future.length) return s;
    const next = s.future[0]!; const rest = s.future.slice(1);
    ref.current = next;
    return { past: [...s.past, s.present], present: next, future: rest };
  }), []);
  const reset = useCallback((next: Diagram) => {
    ref.current = next;
    setState({ past: [], present: next, future: [] });
  }, []);
  return { diagram: state.present, ref, commit, replace, reset, undo, redo, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}

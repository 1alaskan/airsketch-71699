import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { useHistory } from "@/hooks/use-diagram-history";
import { normalizeDiagram } from "@/lib/airsketch/apply";
import { computeLayout } from "@/lib/airsketch/layout";
import { repairSplitJunctions } from "@/lib/airsketch/pipe-routing";
import { emptyDiagram, type Diagram } from "@/lib/airsketch/types";
import { newId, readCurrentId, readLibrary, upsert, writeCurrentId, writeLibrary, type SavedDiagram } from "@/lib/airsketch/library";

const STORAGE = "airsketch:diagram:v1";
export const NUMS = "airsketch:numbers:v1";

export function useDiagramLibrary(h: ReturnType<typeof useHistory>, diagram: Diagram, setShowNums: (value: boolean) => void, setSel: (value: null) => void) {
  const loaded = useRef(false);
  const [library, setLibrary] = useState<SavedDiagram[]>([]);
  const [currentId, setCurrentId] = useState("");
  const [libOpen, setLibOpen] = useState(false);
  const prepare = (data: Partial<Diagram>) => {
    const saved = normalizeDiagram({ ...emptyDiagram(), ...data });
    const { pos } = computeLayout(saved);
    const boxes = new Map(saved.nodes.map((n) => {
      const p = n.locked && n.x !== undefined ? { x: n.x, y: n.y ?? 0 } : pos.get(n.id) ?? { x: 0, y: 0 };
      return [n.id, { ...p, w: n.w ?? 176, h: n.h ?? 168 }] as const;
    }));
    return repairSplitJunctions(saved, boxes);
  };

  // load + autosave
  useEffect(() => {
    setShowNums(localStorage.getItem(NUMS) !== "off");
    let start = emptyDiagram();
    try {
      const raw = localStorage.getItem(STORAGE);
      if (raw) start = prepare(JSON.parse(raw));
    } catch { /* ignore */ }
    let list = readLibrary();
    let id = readCurrentId();
    if (!id || !list.some((x) => x.id === id)) {
      id = newId();
      list = upsert(list, id, start);
    } else {
      const entry = list.find((x) => x.id === id);
      if (entry && !localStorage.getItem(STORAGE)) start = prepare(entry.diagram);
    }
    h.reset(start);
    setLibrary(list);
    setCurrentId(id);
    writeCurrentId(id);
    loaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!loaded.current || !currentId) return;
    localStorage.setItem(STORAGE, JSON.stringify(diagram));
    const t = setTimeout(() => {
      setLibrary((list) => {
        const next = upsert(list, currentId, diagram);
        writeLibrary(next);
        return next;
      });
    }, 400);
    return () => clearTimeout(t);
  }, [diagram, currentId]);

  const switchTo = (id: string, d: Diagram, list: SavedDiagram[]) => {
    writeLibrary(list);
    setLibrary(list);
    setCurrentId(id);
    writeCurrentId(id);
    setSel(null);
    h.reset(d);
  };
  const saveCurrent = () => upsert(library, currentId, h.ref.current);
  // Explicit save to My diagrams (diagrams also autosave).
  const saveNow = () => {
    const next = saveCurrent();
    writeLibrary(next);
    setLibrary(next);
    toast.success(`Saved "${h.ref.current.title || "Untitled system"}"`);
  };
  const openDiagram = (id: string) => {
    if (id === currentId) return setLibOpen(false);
    const list = saveCurrent();
    const entry = list.find((x) => x.id === id);
    if (!entry) return;
    switchTo(id, prepare(entry.diagram), list);
    setLibOpen(false);
    toast.success(`Opened "${entry.title}"`);
  };
  const newDiagram = () => {
    const id = newId();
    const d = emptyDiagram();
    switchTo(id, d, upsert(saveCurrent(), id, d));
    setLibOpen(false);
    toast.success("New diagram started");
  };
  const duplicateDiagram = (id: string) => {
    const list = saveCurrent();
    const src = list.find((x) => x.id === id);
    if (!src) return;
    const copy = { ...structuredClone(src.diagram), title: `${src.title} (copy)` };
    const next = upsert(list, newId(), copy);
    writeLibrary(next);
    setLibrary(next);
    toast.success("Diagram duplicated");
  };
  const deleteDiagram = (id: string) => {
    const list = saveCurrent().filter((x) => x.id !== id);
    if (id !== currentId) { writeLibrary(list); setLibrary(list); return; }
    const nextEntry = [...list].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (nextEntry) switchTo(nextEntry.id, prepare(nextEntry.diagram), list);
    else { const nid = newId(); const d = emptyDiagram(); switchTo(nid, d, upsert(list, nid, d)); }
  };

  return { library, setLibrary, currentId, libOpen, setLibOpen, loaded, prepare, switchTo, saveCurrent, saveNow, openDiagram, newDiagram, duplicateDiagram, deleteDiagram };
}

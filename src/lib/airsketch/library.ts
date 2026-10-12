import type { Diagram } from "./types";

// Saved diagrams library, kept in browser storage alongside the active diagram.
const LIB = "airsketch:library:v1";
const CURRENT = "airsketch:current:v1";

export interface SavedDiagram {
  id: string;
  title: string;
  updatedAt: number;
  diagram: Diagram;
}

export function readLibrary(): SavedDiagram[] {
  try {
    const raw = localStorage.getItem(LIB);
    const list = raw ? (JSON.parse(raw) as SavedDiagram[]) : [];
    return Array.isArray(list) ? list.filter((x) => x && x.id && x.diagram) : [];
  } catch {
    return [];
  }
}

export function writeLibrary(list: SavedDiagram[]) {
  try {
    localStorage.setItem(LIB, JSON.stringify(list));
  } catch { /* storage full */ }
}

export const readCurrentId = () => localStorage.getItem(CURRENT);
export const writeCurrentId = (id: string) => localStorage.setItem(CURRENT, id);
export const newId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function upsert(list: SavedDiagram[], id: string, diagram: Diagram): SavedDiagram[] {
  const entry: SavedDiagram = { id, title: diagram.title || "Untitled system", updatedAt: Date.now(), diagram };
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return [entry, ...list];
  const next = list.slice();
  next[i] = entry;
  return next;
}

import { useRef } from "react";
import type { Node } from "@xyflow/react";
import { toast } from "sonner";
import type { useHistory } from "@/hooks/use-diagram-history";
import { normalizeDiagram } from "@/lib/airsketch/apply";
import { computeLayout } from "@/lib/airsketch/layout";
import { repairSplitJunctions } from "@/lib/airsketch/pipe-routing";
import { download, exportPdf, renderDiagramPng } from "@/lib/airsketch/export";
import { emptyDiagram, type Diagram } from "@/lib/airsketch/types";

export function useDiagramFiles(h: ReturnType<typeof useHistory>, diagram: Diagram, rfNodes: Node[]) {
  const fileRef = useRef<HTMLInputElement>(null);

  // save / load / export
  const fileBase = (diagram.title || "airsketch").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "airsketch";
  const saveJson = () => {
    const blob = new Blob([JSON.stringify(diagram, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    download(url, `${fileBase}.json`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const loadJson = async (f: File) => {
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.nodes) || !Array.isArray(data.edges)) throw new Error("Not an AirSketch file");
      const saved = normalizeDiagram({ ...emptyDiagram(), ...data });
      const { pos } = computeLayout(saved);
      const boxes = new Map(saved.nodes.map((n) => {
        const p = n.locked && n.x !== undefined ? { x: n.x, y: n.y ?? 0 } : pos.get(n.id) ?? { x: 0, y: 0 };
        return [n.id, { ...p, w: n.w ?? 176, h: n.h ?? 168 }] as const;
      }));
      h.commit(repairSplitJunctions(saved, boxes));
      toast.success("Diagram loaded");
    } catch (e) {
      toast.error("Couldn't load file", { description: e instanceof Error ? e.message : undefined });
    }
  };
  const exportPng = async () => {
    try {
      const { url } = await renderDiagramPng(rfNodes, diagram.title);
      download(url, `${fileBase}.png`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Export failed"); }
  };
  const doPdf = async () => {
    try { await exportPdf(rfNodes, diagram.title, `${fileBase}.pdf`); } catch (e) { toast.error(e instanceof Error ? e.message : "Export failed"); }
  };

  return { fileRef, fileBase, saveJson, loadJson, exportPng, doPdf };
}

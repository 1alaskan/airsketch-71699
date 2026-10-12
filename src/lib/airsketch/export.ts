import { getNodesBounds, getViewportForBounds, type Node } from "@xyflow/react";
import { toPng } from "html-to-image";

const css = (v: string, fb: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(v).trim() || fb;

/** Render the full diagram with a title header to a PNG data URL. */
export async function renderDiagramPng(nodes: Node[], title: string): Promise<{ url: string; w: number; h: number }> {
  const el = document.querySelector(".react-flow__viewport") as HTMLElement | null;
  if (!el || nodes.length === 0) throw new Error("Nothing to export");
  const b = getNodesBounds(nodes);
  // Tight padding and a minimum zoom of 1 so equipment and labels render
  // large instead of shrinking into a sea of white space.
  const w = Math.max(600, Math.ceil(b.width + 48));
  const h = Math.max(300, Math.ceil(b.height + 48));
  const vp = getViewportForBounds(b, w, h, 1, 2, 0.05);
  const bg = css("--canvas", "#fafbfc");
  const img = await toPng(el, {
    backgroundColor: bg,
    width: w,
    height: h,
    pixelRatio: 2,
    style: { width: `${w}px`, height: `${h}px`, transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})` },
  });
  const header = 110;
  const canvas = document.createElement("canvas");
  canvas.width = w * 2;
  canvas.height = (h + header) * 2;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(2, 2);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h + header);
  ctx.fillStyle = css("--foreground", "#222");
  ctx.font = "600 40px 'IBM Plex Sans', sans-serif";
  ctx.fillText(title || "Untitled system", 24, 52);
  ctx.fillStyle = css("--muted-foreground", "#777");
  ctx.font = "20px 'IBM Plex Mono', monospace";
  ctx.fillText(`AirSketch · ${new Date().toLocaleDateString(undefined, { dateStyle: "long" })}`, 24, 86);
  const image = new Image();
  image.src = img;
  await image.decode();
  ctx.drawImage(image, 0, header, w, h);
  return { url: canvas.toDataURL("image/png"), w, h: h + header };
}

export function download(url: string, filename: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
}

export async function exportPdf(nodes: Node[], title: string, filename: string) {
  const { jsPDF } = await import("jspdf");
  const { url, w, h } = await renderDiagramPng(nodes, title);
  const pdf = new jsPDF({ orientation: w >= h ? "landscape" : "portrait", unit: "pt", format: [w, h] });
  pdf.addImage(url, "PNG", 0, 0, w, h);
  pdf.save(filename);
}

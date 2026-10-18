import type { Node } from "@xyflow/react";
import { toast } from "sonner";
import { facingHandle } from "@/lib/airsketch/pipe-routing";
import type { Flow, History, Setter, Update } from "./canvas-types";
import type { usePipeConnections } from "./use-pipe-connections";

export function createNodeDragHandler({ h, rf, update, setDragging, nearestPipeAt, spliceJunction }: { h: History; rf: Flow; update: Update; setDragging: Setter<boolean>; nearestPipeAt: ReturnType<typeof usePipeConnections>["nearestPipeAt"]; spliceJunction: ReturnType<typeof usePipeConnections>["spliceJunction"] }) {
  const onDragStop = (_: unknown, node: Node, dragged: Node[] = [node]) => {
    setDragging(false);
    const dn = h.ref.current.nodes.find((n) => n.id === node.id);
    if (dn?.open && dragged.length <= 1) {
      const cx = node.position.x + 7, cy = node.position.y + 7;
      const onto = rf.getNodes().find((m) => m.id !== node.id && m.type === "equipment" && cx >= m.position.x - 10 && cx <= m.position.x + (m.measured?.width ?? 176) + 10 && cy >= m.position.y - 10 && cy <= m.position.y + (m.measured?.height ?? 168) + 10);
      update((d) => {
        const me = d.nodes.find((n) => n.id === node.id);
        if (!me) return d;
        if (!onto) {
          // Snap onto another loose pipe end: the two ends become one joint.
          const other = d.nodes.find((m) => m.id !== me.id && m.open && Math.hypot((m.x ?? 0) + 7 - cx, (m.y ?? 0) + 7 - cy) < 24);
          let into: string | null = other?.id ?? null;
          if (!into) {
            // Snap onto a pipe: splice a union there.
            const mine = d.edges.filter((e) => e.source === me.id || e.target === me.id).map((e) => e.id);
            const sp = rf.flowToScreenPosition({ x: cx, y: cy });
            const hit = nearestPipeAt(sp.x, sp.y, mine[0]);
            if (hit && !mine.includes(hit.id)) into = spliceJunction(d, hit.id, rf.screenToFlowPosition({ x: hit.x, y: hit.y }));
          }
          if (!into) { Object.assign(me, { x: node.position.x, y: node.position.y }); return d; }
          for (const e of d.edges) {
            if (e.source === me.id) e.source = into;
            if (e.target === me.id) e.target = into;
          }
          const j = d.nodes.find((m) => m.id === into);
          if (j) j.open = undefined;
          d.edges = d.edges.filter((e) => e.source !== e.target);
          d.nodes = d.nodes.filter((n) => n.id !== me.id);
          return d;
        }
        // Weld: the loose end becomes a connection on that equipment.
        const obox = { ...onto.position, w: onto.measured?.width ?? 176, h: onto.measured?.height ?? 168 };
        for (const e of d.edges) {
          if (e.target === me.id) {
            const other = rf.getNode(e.source);
            const ob = other ? { ...other.position, w: other.measured?.width ?? 176, h: other.measured?.height ?? 168 } : obox;
            e.target = onto.id; e.targetHandle = facingHandle(obox, ob, false); e.userHandles = true;
          }
          if (e.source === me.id) {
            const other = rf.getNode(e.target);
            const ob = other ? { ...other.position, w: other.measured?.width ?? 176, h: other.measured?.height ?? 168 } : obox;
            e.source = onto.id; e.sourceHandle = facingHandle(obox, ob, true); e.userHandles = true;
          }
        }
        d.edges = d.edges.filter((e) => e.source !== e.target);
        d.nodes = d.nodes.filter((n) => n.id !== me.id);
        return d;
      });
      return;
    }
    // Group drag: save every moved item at its new spot together, so nothing snaps back.
    if (dragged.length > 1) {
      const moved = new Set(dragged.map((m) => m.id));
      update((d) => {
        for (const m of dragged) {
          const t = d.texts?.find((x) => x.id === m.id);
          if (t) { t.x = m.position.x; t.y = m.position.y; continue; }
          const n = d.nodes.find((x) => x.id === m.id);
          if (n) Object.assign(n, { locked: true, x: m.position.x, y: m.position.y });
        }
        for (const other of d.nodes) {
          if (moved.has(other.id) || (other.locked && other.x !== undefined)) continue;
          const live = rf.getNode(other.id);
          if (live) Object.assign(other, { locked: true, x: live.position.x, y: live.position.y });
        }
        const boxOf = (id: string) => {
          const m = dragged.find((x) => x.id === id) ?? rf.getNode(id);
          return m ? { x: m.position.x, y: m.position.y, w: m.measured?.width ?? m.width ?? 176, h: m.measured?.height ?? m.height ?? 168 } : null;
        };
        for (const e of d.edges) {
          if (e.userHandles || e.straight) continue;
          if (!moved.has(e.source) && !moved.has(e.target)) continue;
          if (moved.has(e.source) && moved.has(e.target)) continue; // moved together: keep as is
          const a = boxOf(e.source), b = boxOf(e.target);
          if (!a || !b) continue;
          e.sourceHandle = facingHandle(a, b, true);
          e.targetHandle = facingHandle(b, a, false);
        }
        return d;
      });
      return;
    }
    if (node.type === "textbox") {
      update((d) => { const t = d.texts?.find((x) => x.id === node.id); if (t) { t.x = node.position.x; t.y = node.position.y; } return d; });
      return;
    }
    // Find the pipe actually touched: measure each rendered pipe path against
    // the dropped node's whole box (not just its center), so the pipe that
    // touches any part of the machine wins and parallel pipes are told apart.
    let hitId: string | null = null;
    let hitDist = Infinity;
    const nodeEl = document.querySelector(`.react-flow__node[data-id="${node.id}"]`);
    const rect = nodeEl?.getBoundingClientRect();
    if (rect) {
      for (const el of Array.from(document.querySelectorAll<SVGGElement>(".react-flow__edge"))) {
        const id = el.getAttribute("data-id");
        const path = el.querySelector<SVGPathElement>(".react-flow__edge-path");
        if (!id || !path) continue;
        const matrix = path.getScreenCTM();
        if (!matrix) continue;
        const len = path.getTotalLength();
        for (let i = 0; i <= 60; i++) {
          const pt = path.getPointAtLength((len * i) / 60);
          const sp = pt.matrixTransform(matrix);
          const dx = Math.max(rect.left - sp.x, 0, sp.x - rect.right);
          const dy = Math.max(rect.top - sp.y, 0, sp.y - rect.bottom);
          const boxDist = Math.hypot(dx, dy);
          // When several pipes touch the box (parallel runs), the one closest
          // to the machine's center is the one it was dropped on.
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          const dist = boxDist === 0 ? Math.hypot(cx - sp.x, cy - sp.y) / 1000 : boxDist;
          if (dist < hitDist) {
            hitDist = dist;
            hitId = id;
          }
        }
      }
      // Only split when the pipe actually runs under the dropped box
      // (distance 0 = the path is inside the card's rectangle); a couple of
      // pixels of slack covers the card border. Dropping near a pipe must
      // never cut it.
      if (hitDist > 4) hitId = null;
    }
    let splitMsg = "";
    update((d) => {
      const n = d.nodes.find((x) => x.id === node.id);
      if (!n) return d;
      // Freeze every machine where it sits now, so moving one box can never
      // make the auto-layout shuffle the others into new columns.
      for (const other of d.nodes) {
        if (other.locked && other.x !== undefined) continue;
        const live = rf.getNode(other.id);
        if (live) Object.assign(other, { locked: true, x: live.position.x, y: live.position.y });
      }
      Object.assign(n, { locked: true, x: node.position.x, y: node.position.y });
      // Dropping a node onto a pipe splits the pipe: the pipe is removed and
      // replaced by two pipes through the dropped node, keeping the size.
      // Only a machine with no pipes yet can be spliced into a line; moving an
      // already-connected machine must never cut other pipes.
      const connected = d.edges.some((x) => x.source === node.id || x.target === node.id);
      const e = hitId && !connected ? d.edges.find((x) => x.id === hitId) : undefined;
      if (e && e.source !== node.id && e.target !== node.id) {
        const box = { ...node.position, w: node.measured?.width ?? node.width ?? 176, h: node.measured?.height ?? node.height ?? 168 };
        const boxFor = (id: string) => {
          const end = rf.getNode(id);
          return end ? { ...end.position, w: end.measured?.width ?? end.width ?? 176, h: end.measured?.height ?? end.height ?? 168 } : box;
        };
        const input = facingHandle(box, boxFor(e.source), false);
        const output = facingHandle(box, boxFor(e.target), true);
        d.edges = d.edges.filter((x) => x.id !== e.id);
        d.edges.push({ id: `e${d.seq++}`, source: e.source, target: node.id, size: e.size, sourceHandle: e.sourceHandle ?? "s1", targetHandle: input, orthogonal: true });
        d.edges.push({ id: `e${d.seq++}`, source: node.id, target: e.target, size: e.size, sourceHandle: output, targetHandle: e.targetHandle ?? "t1", orthogonal: true });
        splitMsg = "Pipe split — the machine now sits in the line.";
      }
      // Re-aim the pipes of the moved machine: each pipe that was not hand-drawn
      // gets connection dots facing its neighbor, so moving a box never leaves
      // giant loops crossing the drawing.
      const movedBox = { x: n.x ?? 0, y: n.y ?? 0, w: node.measured?.width ?? node.width ?? 176, h: node.measured?.height ?? node.height ?? 168 };
      const boxOf = (id: string) => {
        if (id === node.id) return movedBox;
        const end = rf.getNode(id);
        return end ? { x: end.position.x, y: end.position.y, w: end.measured?.width ?? end.width ?? 176, h: end.measured?.height ?? end.height ?? 168 } : movedBox;
      };
      for (const e of d.edges) {
        if (e.userHandles || e.straight) continue;
        if (e.source !== node.id && e.target !== node.id) continue;
        e.sourceHandle = facingHandle(boxOf(e.source), boxOf(e.target), true);
        e.targetHandle = facingHandle(boxOf(e.target), boxOf(e.source), false);
      }
      return d;
    });
    if (splitMsg) toast.success(splitMsg);
  };
  return onDragStop;
}

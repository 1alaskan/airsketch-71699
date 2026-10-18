import { useEffect, useRef, useState } from "react";
import type { Connection } from "@xyflow/react";
import { toast } from "sonner";
import { facingHandle } from "@/lib/airsketch/pipe-routing";
import type { Diagram } from "@/lib/airsketch/types";
import { toSourceHandle, toTargetHandle } from "./pipe-handles";
import type { Flow, PipeRefs, Sel, Setter, Update } from "./canvas-types";

export function usePipeConnections({ rf, update, setSel, setAddingFrom, joinPipesRef, dotStartRef, dotTapRef, routeRef, moveRef }: PipeRefs & { rf: Flow; update: Update; setSel: Setter<Sel>; setAddingFrom: Setter<string | null> }) {
  // Remember which machine the drag started on: in loose mode, a drag that starts on an "in" dot
  // comes back flipped, so we flip it again — the pipe always flows from where you started.
  const dragFrom = useRef<{ nodeId: string; handleId: string | null } | null>(null);
  // Set when a drag actually lands on a dot; otherwise the drop may be on a pipe.
  const connectedRef = useRef(false);
  /** Find the rendered pipe path nearest to a screen point (within 40px). When
   *  `align` is given (the dot the dragged pipe starts from), the join slides
   *  along that pipe to line up with it so the branch meets as a square tee. */
  const nearestPipeAt = (sx: number, sy: number, excludeEdgeId?: string, align?: { x: number; y: number }) => {
    let hit: { id: string; x: number; y: number } | null = null;
    let best = 40;
    const pts: { id: string; x: number; y: number }[] = [];
    for (const el of Array.from(document.querySelectorAll<SVGGElement>(".react-flow__edge"))) {
      const id = el.getAttribute("data-id");
      const path = el.querySelector<SVGPathElement>(".react-flow__edge-path");
      if (!id || !path || id === excludeEdgeId || id.startsWith("__")) continue;
      const matrix = path.getScreenCTM();
      if (!matrix) continue;
      const len = path.getTotalLength();
      const steps = Math.max(80, Math.ceil(len / 2));
      for (let i = 0; i <= steps; i++) {
        const pt = path.getPointAtLength((len * i) / steps).matrixTransform(matrix);
        pts.push({ id, x: pt.x, y: pt.y });
        const dist = Math.hypot(pt.x - sx, pt.y - sy);
        if (dist < best) { best = dist; hit = { id, x: pt.x, y: pt.y }; }
      }
    }
    if (hit && align) {
      // Prefer a point on the same pipe straight across from the starting dot.
      let snap: { id: string; x: number; y: number } | null = null;
      let snapD = 160;
      for (const p of pts) {
        if (p.id !== hit.id) continue;
        if (Math.abs(p.x - align.x) > 3 && Math.abs(p.y - align.y) > 3) continue;
        const dd = Math.hypot(p.x - sx, p.y - sy);
        if (dd < snapD) { snapD = dd; snap = p; }
      }
      if (snap) hit = snap;
    }
    return hit;
  };
  // Screen point where the current pipe drag started.
  const dragStartPt = useRef<{ x: number; y: number } | null>(null);
  // Live snap preview: while dragging a pipe end, ring the spot it would join and glow that pipe.
  const [snapHint, setSnapHint] = useState<{ x: number; y: number } | null>(null);
  const snapExclude = useRef<string | undefined>(undefined);
  const snapActive = useRef(false);
  const [joinFrom, setJoinFromState] = useState<{ edgeId: string; fx: number; fy: number; click: boolean } | null>(null);
  const joinFromRef = useRef(joinFrom);
  const setJoinFrom = (v: typeof joinFrom) => { joinFromRef.current = v; setJoinFromState(v); };
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const nearestRef = useRef(nearestPipeAt);
  nearestRef.current = nearestPipeAt;
  const startSnap = (exclude?: string) => { snapExclude.current = exclude; snapActive.current = true; };
  useEffect(() => {
    let raf = 0;
    let lit: Element | null = null;
    const clear = () => { lit?.classList.remove("pipe-snap-target"); lit = null; setSnapHint(null); };
    const move = (e: PointerEvent | MouseEvent | TouchEvent) => {
      if (!snapActive.current) return;
      const t = "touches" in e ? e.touches[0] : e;
      if (!t) return;
      const x = t.clientX, y = t.clientY;
      if (joinFromRef.current) setCursor({ x, y });
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const overHandle = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest?.(".react-flow__node-equipment");
        const hit = overHandle ? null : nearestRef.current(x, y, snapExclude.current, dragStartPt.current ?? undefined);
        lit?.classList.remove("pipe-snap-target");
        lit = hit ? document.querySelector(`.react-flow__edge[data-id="${CSS.escape(hit.id)}"]`) : null;
        lit?.classList.add("pipe-snap-target");
        setSnapHint(hit ? { x: hit.x, y: hit.y } : null);
      });
    };
    const up = () => {
      // Click-to-join keeps the preview alive until the second click.
      if (joinFromRef.current?.click) return;
      if (joinFromRef.current) { joinFromRef.current = null; setJoinFromState(null); setCursor(null); }
      snapActive.current = false; cancelAnimationFrame(raf); clear();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !joinFromRef.current) return;
      joinFromRef.current = null; setJoinFromState(null); setCursor(null);
      snapActive.current = false; clear();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointermove", move);
    window.addEventListener("touchmove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("touchend", up);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("touchmove", move); window.removeEventListener("pointerup", up); window.removeEventListener("touchend", up); window.removeEventListener("keydown", key); clear(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Splice a pipe union into pipe `edgeId` at flow position `fp`. Returns the junction id. */
  const spliceJunction = (d: Diagram, edgeId: string, fp: { x: number; y: number }) => {
    const e = d.edges.find((x) => x.id === edgeId);
    if (!e) return null;
    // Splitting a pipe changes the flow graph; pin every auto-placed card where
    // it is drawn now so the join never reshuffles the equipment.
    for (const n of d.nodes) {
      if (n.locked) continue;
      const live = rf.getNode(n.id);
      if (live) { n.x = live.position.x; n.y = live.position.y; n.locked = true; }
    }
    const jid = `n${d.seq++}`;
    d.nodes.push({ id: jid, type: "junction", model: null, label: "", notes: "", locked: true, x: fp.x - 7, y: fp.y - 7 });
    const jbox = { x: fp.x - 7, y: fp.y - 7, w: 14, h: 14 };
    const boxFor = (id: string) => {
      const end = rf.getNode(id);
      return end ? { ...end.position, w: end.measured?.width ?? end.width ?? 176, h: end.measured?.height ?? end.height ?? 168 } : jbox;
    };
    d.edges = d.edges.filter((x) => x.id !== e.id);
    d.edges.push({ id: `e${d.seq++}`, source: e.source, target: jid, size: e.size, sourceHandle: e.sourceHandle ?? "s1", targetHandle: facingHandle(jbox, boxFor(e.source), false), orthogonal: true });
    d.edges.push({ id: `e${d.seq++}`, source: jid, target: e.target, size: e.size, sourceHandle: facingHandle(jbox, boxFor(e.target), true), targetHandle: e.targetHandle ?? "t1", orthogonal: true });
    return jid;
  };
  // Dragging one straight section of a pipe saves the pipe's hand-shaped route.
  routeRef.current = (edgeId, pts) => update((d) => {
    const e = d.edges.find((x) => x.id === edgeId);
    if (e) { e.route = pts; e.straight = false; }
    return d;
  });
  // Dragging the body of a pipe whose both ends are loose moves the whole pipe.
  moveRef.current = (edgeId, dx, dy) => update((d) => {
    const e = d.edges.find((x) => x.id === edgeId);
    if (!e) return d;
    for (const n of d.nodes) if (n.open && (n.id === e.source || n.id === e.target)) { n.x = (n.x ?? 0) + dx; n.y = (n.y ?? 0) + dy; n.locked = true; }
    if (e.route) e.route = e.route.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    return d;
  });
  // Dragging a pipe's midpoint dot onto another pipe joins them: both pipes get
  // a pipe union at the drag start and drop points, linked by a new pipe.
  joinPipesRef.current = (edgeId, sx, sy, fx, fy) => {
    // Slide the join along the target pipe so it lines up straight with the
    // start point: a square 90° tee, never a diagonal link.
    const align = rf.flowToScreenPosition({ x: fx, y: fy });
    const hit = nearestPipeAt(sx, sy, edgeId, align);
    if (!hit) return;
    const fp = rf.screenToFlowPosition({ x: hit.x, y: hit.y });
    if (Math.abs(fp.x - fx) < 4) fp.x = fx;
    if (Math.abs(fp.y - fy) < 4) fp.y = fy;
    let msg = "";
    update((d) => {
      if (hit.id === edgeId) return d;
      const a = spliceJunction(d, edgeId, { x: fx, y: fy });
      if (!a) return d;
      const b = spliceJunction(d, hit.id, fp);
      if (!b) return d;
      const newId = `e${d.seq++}`;
      d.edges.push({ id: newId, source: a, target: b, size: null, orthogonal: true, userHandles: true });
      d.lastRef = newId;
      msg = "Pipes joined.";
      return d;
    });
    if (msg) toast.success(msg);
  };
  // Live join preview: a dashed line from the pipe dot to the cursor, used both
  // while dragging the dot and after clicking it (click-then-click to join).
  dotStartRef.current = (edgeId, fx, fy) => {
    dragStartPt.current = rf.flowToScreenPosition({ x: fx, y: fy });
    startSnap(edgeId);
    setJoinFrom({ edgeId, fx, fy, click: false });
  };
  dotTapRef.current = (edgeId, fx, fy) => {
    dragStartPt.current = rf.flowToScreenPosition({ x: fx, y: fy });
    startSnap(edgeId);
    setJoinFrom({ edgeId, fx, fy, click: true });
    toast("Now click the pipe to join to. Esc to cancel.");
  };
  const onConnect = (raw: Connection) => {
    connectedRef.current = true;
    const from = dragFrom.current;
    dragFrom.current = null;
    const c: Connection =
      from && from.nodeId === raw.target && from.nodeId !== raw.source
        ? { source: raw.target, sourceHandle: raw.targetHandle, target: raw.source, targetHandle: raw.sourceHandle }
        : raw;
    if (!c.source || !c.target || c.source === c.target) return;
    let newId = "";
    update((d) => {
      // Parallel pipes are allowed: any number of edges may run between the same pair,
      // each on exactly the dots it was dragged between.
      for (const n of d.nodes) if (n.open && (n.id === c.source || n.id === c.target)) n.open = undefined;
      newId = `e${d.seq++}`;
      d.edges.push({
        id: newId,
        source: c.source!,
        target: c.target!,
        size: null,
        sourceHandle: toSourceHandle(c.sourceHandle ?? "s1"),
        targetHandle: toTargetHandle(c.targetHandle),
        userHandles: true,
      });
      d.lastRef = newId;
      return d;
    });
    setAddingFrom(null);
    setSel({ kind: "edge", id: newId });
    toast("Pipe added — set its size in the editor.");
  };
  const onReconnect = (old: { id: string }, c: Connection) => {
    connectedRef.current = true;
    dragFrom.current = null;
    if (old.id.startsWith("__") || !c.source || !c.target || c.source === c.target) return;
    update((d) => {
      const e = d.edges.find((x) => x.id === old.id);
      if (e)
        Object.assign(e, {
          source: c.source,
          target: c.target,
          sourceHandle: toSourceHandle(c.sourceHandle ?? "s1"),
          targetHandle: toTargetHandle(c.targetHandle),
          straight: undefined,
          userHandles: true,
        });
      return d;
    });
  };
  /** Screen point from a mouse/touch event ending a connection drag. */
  const eventPoint = (event: MouseEvent | TouchEvent) => {
    const t = "changedTouches" in event ? event.changedTouches[0] : null;
    return t ? { x: t.clientX, y: t.clientY } : { x: (event as MouseEvent).clientX, y: (event as MouseEvent).clientY };
  };
  // Dropping a new pipe's loose end onto another pipe joins them at a pipe union.
  const onConnectEnd = (event: MouseEvent | TouchEvent) => {
    const from = dragFrom.current;
    const landed = connectedRef.current;
    connectedRef.current = false;
    dragFrom.current = null;
    if (landed || !from) return;
    const p = eventPoint(event);
    const hit = nearestPipeAt(p.x, p.y, undefined, dragStartPt.current ?? undefined);
    if (!hit) {
      // Released on open canvas: leave a loose pipe end there, squared up with the start.
      const fp = rf.screenToFlowPosition(p);
      if (dragStartPt.current) {
        const sp = rf.screenToFlowPosition(dragStartPt.current);
        if (Math.abs(fp.x - sp.x) > Math.abs(fp.y - sp.y)) fp.y = sp.y; else fp.x = sp.x;
      }
      let newId = "";
      update((d) => {
        if (!d.nodes.some((n) => n.id === from.nodeId)) return d;
        const src = d.nodes.find((n) => n.id === from.nodeId);
        if (src?.open) src.open = undefined;
        const jid = `n${d.seq++}`;
        d.nodes.push({ id: jid, type: "junction", model: null, label: "", notes: "", locked: true, open: true, x: fp.x - 7, y: fp.y - 7 });
        const srcNode = rf.getNode(from.nodeId);
        const sbox = srcNode ? { ...srcNode.position, w: srcNode.measured?.width ?? srcNode.width ?? 176, h: srcNode.measured?.height ?? srcNode.height ?? 168 } : { x: fp.x, y: fp.y, w: 14, h: 14 };
        const jbox = { x: fp.x - 7, y: fp.y - 7, w: 14, h: 14 };
        newId = `e${d.seq++}`;
        d.edges.push({ id: newId, source: from.nodeId, target: jid, size: null, sourceHandle: src?.type === "junction" ? facingHandle(sbox, jbox, true) : toSourceHandle(from.handleId ?? "s1"), targetHandle: facingHandle(jbox, sbox, false), userHandles: true, orthogonal: true });
        d.lastRef = newId;
        return d;
      });
      if (newId) setSel({ kind: "edge", id: newId });
      return;
    }
    const fp = rf.screenToFlowPosition({ x: hit.x, y: hit.y });
    let msg = "";
    update((d) => {
      const e = d.edges.find((x) => x.id === hit.id);
      if (!e || e.source === from.nodeId || e.target === from.nodeId) return d;
      const jid = spliceJunction(d, hit.id, fp);
      if (!jid) return d;
      const srcBox = (() => { const n = rf.getNode(from.nodeId); return n ? { ...n.position, w: n.measured?.width ?? n.width ?? 176, h: n.measured?.height ?? n.height ?? 168 } : { x: fp.x, y: fp.y, w: 14, h: 14 }; })();
      const jbox = { x: fp.x - 7, y: fp.y - 7, w: 14, h: 14 };
      const newId = `e${d.seq++}`;
      d.edges.push({ id: newId, source: from.nodeId, target: jid, size: null, sourceHandle: toSourceHandle(from.handleId ?? "s1"), targetHandle: facingHandle(jbox, srcBox, false), userHandles: true, orthogonal: true });
      d.lastRef = newId;
      msg = "Pipes joined.";
      return d;
    });
    if (msg) toast.success(msg);
  };
  // Dropping a reconnected pipe end onto another pipe joins them at a pipe union.
  const onReconnectEnd = (event: MouseEvent | TouchEvent, edge: { id: string }, handleType: "source" | "target") => {
    const landed = connectedRef.current;
    connectedRef.current = false;
    dragFrom.current = null;
    if (landed || edge.id.startsWith("__")) return;
    const p = eventPoint(event);
    const hit = nearestPipeAt(p.x, p.y, edge.id);
    if (!hit) return;
    const fp = rf.screenToFlowPosition({ x: hit.x, y: hit.y });
    let msg = "";
    update((d) => {
      const e = d.edges.find((x) => x.id === edge.id);
      const hitEdge = d.edges.find((x) => x.id === hit.id);
      if (!e || !hitEdge) return d;
      const jid = spliceJunction(d, hit.id, fp);
      if (!jid) return d;
      const jbox = { x: fp.x - 7, y: fp.y - 7, w: 14, h: 14 };
      const otherEnd = rf.getNode(handleType === "source" ? e.target : e.source);
      const obox = otherEnd ? { ...otherEnd.position, w: otherEnd.measured?.width ?? otherEnd.width ?? 176, h: otherEnd.measured?.height ?? otherEnd.height ?? 168 } : jbox;
      if (handleType === "source") {
        e.source = jid;
        e.sourceHandle = facingHandle(jbox, obox, true);
      } else {
        e.target = jid;
        e.targetHandle = facingHandle(jbox, obox, false);
      }
      e.straight = undefined;
      e.userHandles = true;
      msg = "Pipes joined.";
      return d;
    });
    if (msg) toast.success(msg);
  };
  const addNode = (type: NodeType = "compressor", label = "") => {
  return { dragFrom, connectedRef, dragStartPt, snapHint, setSnapHint, snapExclude, snapActive, joinFrom, joinFromRef, setJoinFrom, cursor, setCursor, nearestPipeAt, nearestRef, startSnap, spliceJunction, onConnect, onReconnect, eventPoint, onConnectEnd, onReconnectEnd };
}

import { Background, ConnectionMode, Controls, ReactFlow } from "@xyflow/react";
import { toast } from "sonner";
import { Download, FolderOpen, Eraser, FileText, Image as ImageIcon, Mic, MicOff, Plus, Redo2, RotateCcw, Save, Send, Spline, Type, Minus, Undo2, Upload, X, Sparkles, Loader2, ListOrdered } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { TYPE_LABELS } from "@/lib/airsketch/config";
import { nodeName, removeNode } from "@/lib/airsketch/apply";
import { NUMS } from "@/hooks/use-diagram-library";
import { NodeEditor } from "./NodeEditor";
import { EdgeEditor } from "./EdgeEditor";
import { AddEdgeDialog } from "./AddEdgeDialog";
import { edgeTypes, nodeTypes, PipeRoutingProvider } from "./flow-parts";
import { DottedLines } from "./dotted-lines";
import { DiagramLibrary } from "./DiagramLibrary";
import type { useEditorModel } from "@/hooks/use-editor-model";

export function renderEditor({ manual, startBranch, diagram, h, setLibrary, saveCurrent, setLibOpen, library, saveNow, libOpen, currentId, openDiagram, newDiagram, duplicateDiagram, deleteDiagram, showNums, setShowNums, saveJson, fileRef, loadJson, exportPng, doPdf, dragging, eraseMode, rfNodes, built, onNodesChange, setDragging, dragStartPt, startSnap, onDragStop, connectedRef, dragFrom, onConnect, onConnectEnd, onReconnect, onReconnectEnd, setSel, joinFromRef, setJoinFrom, setCursor, snapActive, setSnapHint, joinPipesRef, update, dropLooseEnds, pasteAt, rf, boxEdges, markBoxEdges, setAddingFrom, setLineSel, eraseSel, onSelectionStart, onSelectionEnd, removeAny, lineSel, changeLine, deleteLine, joinFrom, cursor, snapHint, addNode, addPipe, addLine, addText, setEraseMode, runSample, selNode, selEdge, startAddPipe, runCounts, straightenLine, speech, busy, text, setText, send, log, runCommand, edgeDialog, setEdgeDialog }: ReturnType<typeof useEditorModel>) {
  return (
    <div className="flex h-dvh flex-col bg-background">
      {/* Top bar */}
      <header className="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2">
        <div className="flex items-center gap-2 pr-2">
          <div className="flex h-7 w-7 items-center justify-center rounded bg-primary font-mono text-xs font-bold text-primary-foreground">AS</div>
          <span className="hidden font-semibold tracking-tight sm:inline">AirSketch</span>
        </div>
        <Input
          aria-label="Diagram title"
          value={diagram.title}
          onChange={(e) => h.replace({ ...h.ref.current, title: e.target.value })}
          className="h-8 w-full min-w-0 flex-1 font-medium sm:max-w-xs"
        />
        <div className="flex flex-wrap items-center gap-1">
          <Button size="sm" variant="outline" onClick={() => { setLibrary(saveCurrent()); setLibOpen(true); }} aria-label="My diagrams"><FolderOpen /> <span className="hidden md:inline">Diagrams ({library.length})</span></Button>
          <Button size="sm" variant="outline" onClick={saveNow} aria-label="Save"><Save /> <span className="hidden md:inline">Save</span></Button>
          <DiagramLibrary open={libOpen} onOpenChange={setLibOpen} list={library} currentId={currentId} onOpen={openDiagram} onNew={newDiagram} onDuplicate={duplicateDiagram} onDelete={deleteDiagram} />
          <Button size="sm" variant="ghost" onClick={h.undo} disabled={!h.canUndo} aria-label="Undo"><Undo2 /> <span className="hidden lg:inline">Undo</span></Button>
          <Button size="sm" variant="ghost" onClick={h.redo} disabled={!h.canRedo} aria-label="Redo"><Redo2 /> <span className="hidden lg:inline">Redo</span></Button>
          <div className="mx-1 h-5 w-px bg-border" />
          {/* View option, kept in the top bar so the equipment panel can never
              cover it the way it covers the canvas toolbar's last buttons. */}
          <Button size="sm" variant={showNums ? "default" : "ghost"} onClick={() => { const next = !showNums; setShowNums(next); localStorage.setItem(NUMS, next ? "on" : "off"); }} aria-pressed={showNums} title="Show or hide the number badges on components">
            <ListOrdered /> <span className="hidden md:inline">Numbers</span>
          </Button>
          <Button size="sm" variant="outline" onClick={saveJson}><Download /> <span className="hidden md:inline">Save JSON</span></Button>
          <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}><Upload /> <span className="hidden md:inline">Load JSON</span></Button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) loadJson(f); e.target.value = ""; }} />
          <Button size="sm" variant="outline" onClick={exportPng}><ImageIcon /> <span className="hidden md:inline">PNG</span></Button>
          <Button size="sm" variant="outline" onClick={doPdf}><FileText /> <span className="hidden md:inline">PDF</span></Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Canvas */}
        <div className="relative h-[55dvh] min-h-0 bg-canvas md:h-auto md:flex-[7]"
          onPointerMoveCapture={manual.move} onClickCapture={manual.click} onDoubleClickCapture={manual.doubleClick}>
          <PipeRoutingProvider>
          <ReactFlow
            className={cn(!dragging && "rf-auto", (eraseMode || manual.run) && "cursor-crosshair")}
            nodes={rfNodes}
            edges={built.edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onNodeDragStart={(_, n) => { setDragging(true); if (n.type === "junction") { dragStartPt.current = null; startSnap(built.edges.find((e) => e.source === n.id || e.target === n.id)?.id); } }}
            onNodeDragStop={onDragStop}
            onConnectStart={(ev, p) => { connectedRef.current = false; startSnap(); { const t = ev && "touches" in ev ? ev.touches[0] : (ev as MouseEvent | null); const hEl = (ev?.target as HTMLElement | null)?.closest?.(".react-flow__handle"); const r = hEl?.getBoundingClientRect(); dragStartPt.current = r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : t ? { x: t.clientX, y: t.clientY } : null; } dragFrom.current = p.nodeId ? { nodeId: p.nodeId, handleId: p.handleId } : null; }}
            onConnect={onConnect}
            onConnectEnd={onConnectEnd}
            onReconnect={onReconnect}
            onReconnectStart={(_, edge) => { connectedRef.current = false; dragStartPt.current = null; startSnap(edge.id); }}
            onReconnectEnd={onReconnectEnd}
            edgesReconnectable={!eraseMode && !manual.run}
            elevateEdgesOnSelect
            reconnectRadius={8}
            connectionMode={ConnectionMode.Loose}
            connectionRadius={40}
            connectionLineStyle={{ stroke: "var(--pipe)", strokeWidth: 3, strokeDasharray: "6 4" }}
            onNodeClick={(_, n) => !eraseMode && n.type !== "textbox" && n.type !== "junction" && setSel({ kind: "node", id: n.id })}
            onEdgeClick={(ev, e) => {
              const j = joinFromRef.current;
              if (j?.click) {
                setJoinFrom(null); setCursor(null); snapActive.current = false; setSnapHint(null);
                document.querySelectorAll(".pipe-snap-target").forEach((el) => el.classList.remove("pipe-snap-target"));
                if (e.id !== j.edgeId) joinPipesRef.current(j.edgeId, ev.clientX, ev.clientY, j.fx, j.fy);
                return;
              }
              if (e.id.startsWith("__")) return;
              if (eraseMode) {
                update((d) => dropLooseEnds({ ...d, edges: d.edges.filter((x) => x.id !== e.id) }));
                toast("Pipe deleted. Undo to restore.");
                return;
              }
              manual.pick(e.id, ev.clientX, ev.clientY);
              setSel({ kind: "edge", id: e.id });
            }}
            onPaneClick={(e) => {
              if (joinFromRef.current?.click) { setJoinFrom(null); setCursor(null); snapActive.current = false; setSnapHint(null); document.querySelectorAll(".pipe-snap-target").forEach((el) => el.classList.remove("pipe-snap-target")); return; } pasteAt.current = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }); boxEdges.current = []; markBoxEdges([]); setSel(null); setAddingFrom(null); setLineSel(null); }}
            selectionOnDrag={eraseMode}
            panOnDrag={!eraseMode && !manual.run}
            nodesDraggable={!eraseMode && !manual.run}
            selectionKeyCode="Shift"
            multiSelectionKeyCode={["Meta", "Control"]}
            onSelectionChange={({ nodes }) => { eraseSel.current = nodes.map((n) => n.id).filter((id) => !id.startsWith("__")); }}
            onSelectionStart={onSelectionStart}
            onSelectionEnd={onSelectionEnd}
            onNodesDelete={(deleted) => {
              const ids = deleted.map((n) => n.id).filter((id) => !id.startsWith("__"));
              if (!ids.length) return;
              update((d) => ids.reduce((acc, id) => removeAny(acc, id), d));
              setSel((s) => (s && s.kind === "node" && ids.includes(s.id) ? null : s));
              toast(`Deleted ${ids.length} item${ids.length > 1 ? "s" : ""}. Undo to restore.`);
            }}
            onEdgesDelete={(deleted) => {
              const ids = deleted.map((e) => e.id).filter((id) => !id.startsWith("__"));
              if (!ids.length) return;
              update((d) => dropLooseEnds({ ...d, edges: d.edges.filter((e) => !ids.includes(e.id)) }));
              setSel((s) => (s && s.kind === "edge" && ids.includes(s.id) ? null : s));
              toast("Pipe deleted. Undo to restore.");
            }}
            minZoom={0.2}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={20} size={1.2} color="var(--grid)" />
            <Controls showInteractive={false} position="bottom-left" />
            <DottedLines lines={diagram.lines ?? []} nitrogenEdges={built.nitrogenEdgeIds} selectedId={lineSel} version={rfNodes} onSelect={(id) => { setLineSel(id); if (id) setSel(null); }} onChange={changeLine} onDelete={deleteLine} />
          </ReactFlow>
          </PipeRoutingProvider>
          {manual.run && manual.tip && (() => {
            const points = [...manual.run.points, manual.tip].map((p) => rf.flowToScreenPosition(p));
            const end = points.at(-1);
            return <svg aria-hidden className="pointer-events-none fixed inset-0 z-40 h-screen w-screen">
              <path d={points.map((p, i) => `${i ? "L" : "M"} ${p.x} ${p.y}`).join(" ")} fill="none" stroke="var(--primary)" strokeWidth={3} strokeDasharray="6 4" />
              {points.slice(0, -1).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={4} fill="var(--primary)" />)}
              {end && <circle cx={end.x} cy={end.y} r={manual.target ? 8 : 4} fill="var(--background)" stroke="var(--primary)" strokeWidth={2} />}
            </svg>;
          })()}
          {joinFrom && cursor && (() => {
            const a = rf.flowToScreenPosition({ x: joinFrom.fx, y: joinFrom.fy });
            const b = snapHint ?? cursor;
            return (
              <svg aria-hidden className="pointer-events-none fixed inset-0 z-40 h-screen w-screen">
                <path d={`M ${a.x} ${a.y} L ${b.x} ${a.y} L ${b.x} ${b.y}`} fill="none" stroke="var(--primary)" strokeWidth={2.5} strokeDasharray="6 4" />
                <circle cx={a.x} cy={a.y} r={5} fill="var(--primary)" />
              </svg>
            );
          })()}
          {snapHint && (
            <div
              aria-hidden
              className="pointer-events-none fixed z-50 h-5 w-5 -translate-x-1/2 -translate-y-1/2 animate-pulse rounded-full border-[3px] border-primary bg-primary/25 shadow-[0_0_10px_var(--primary)]"
              style={{ left: snapHint.x, top: snapHint.y }}
            />
          )}

          <div className="absolute left-3 top-3 flex max-w-[calc(100%-1.5rem)] flex-wrap gap-2">
            <Button size="sm" variant="secondary" className="shadow-sm" onClick={() => addNode()}><Plus /> Equipment</Button>
            <Button size="sm" variant="secondary" className="shadow-sm" onClick={addPipe} title="Add a pipe you can drag onto equipment or other pipes"><Spline /> Pipe</Button>
            <Button size="sm" variant="secondary" className="shadow-sm" onClick={addLine} title="Add a dotted line you can attach to pipes">
              <Minus className="[stroke-dasharray:3_3]" /> Dotted line
            </Button>
            <Button size="sm" variant="secondary" className="shadow-sm" onClick={addText}><Type /> Text</Button>
            <Button size="sm" variant={eraseMode ? "destructive" : "secondary"} className="shadow-sm" onClick={() => { setEraseMode((v) => !v); rf.setNodes(rf.getNodes().map((n) => ({ ...n, selected: false }))); }} aria-pressed={eraseMode}>
              <Eraser /> {eraseMode ? "Done erasing" : "Erase area"}
            </Button>
          </div>
          {manual.run && <Button size="sm" variant="outline" className="absolute bottom-3 right-3" onClick={manual.cancel}><X /> Cancel branch</Button>}
          {eraseMode && (
            <div className="pointer-events-none absolute left-1/2 top-14 -translate-x-1/2 rounded-md bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-sm">
              Drag a box over equipment to delete it
            </div>
          )}

          {diagram.nodes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <Button size="sm" variant="outline" className="pointer-events-auto shadow-sm" onClick={runSample}><Sparkles /> Load sample system</Button>
            </div>
          )}

          {(selNode || selEdge) && (
            <div className="absolute right-3 top-3 w-72 max-w-[calc(100%-1.5rem)] rounded-md border bg-card p-4 shadow-lg">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold">{selNode ? "Equipment" : selEdge?.dashed ? "Dotted line" : "Pipe"}</h3>
                <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setSel(null)} aria-label="Close"><X /></Button>
              </div>
              {selNode && (
                <NodeEditor
                  key={selNode.id}
                  node={selNode}
                  onChange={(f) => update((d) => { const n = d.nodes.find((x) => x.id === selNode.id); if (n) Object.assign(n, f); d.lastRef = selNode.id; return d; })}
                  onDelete={() => { update((d) => removeNode(d, selNode.id)); setSel(null); }}
                  onUnlock={() => update((d) => { const n = d.nodes.find((x) => x.id === selNode.id); if (n) n.locked = false; return d; })}
                  onAddPipe={() => startAddPipe(selNode.id)}
                  onDone={() => setSel(null)}
                />
              )}
              {selEdge && (
                <EdgeEditor
                  key={selEdge.id}
                  label={`${nodeName(diagram.nodes.find((n) => n.id === selEdge.source)!)} → ${nodeName(diagram.nodes.find((n) => n.id === selEdge.target)!)}`}
                  size={selEdge.size}
                  runs={runCounts[selEdge.id] ?? 1}
                  segmentSizes={selEdge.segmentSizes ?? []}
                  onSegmentChange={(i, v) => update((d) => { const e = d.edges.find((x) => x.id === selEdge.id); if (e) { const a = [...(e.segmentSizes ?? [])]; while (a.length <= i) a.push(null); a[i] = v; e.segmentSizes = a.some((x) => x != null) ? a : undefined; } d.lastRef = selEdge.id; return d; })}
                  dashed={!!selEdge.dashed}
                  onToggleDashed={() => update((d) => { const e = d.edges.find((x) => x.id === selEdge.id); if (e) e.dashed = e.dashed ? undefined : true; return d; })}
                  onChange={(size) => update((d) => { const e = d.edges.find((x) => x.id === selEdge.id); if (e) { e.size = size; e.segmentSizes = undefined; } d.lastRef = selEdge.id; return d; })}
                  onStraighten={() => update((d) => { const e = d.edges.find((x) => x.id === selEdge.id); if (e) { e.straight = true; e.route = undefined; } return d; })}
                  onDelete={() => { update((d) => ({ ...d, edges: d.edges.filter((e) => e.id !== selEdge.id) })); setSel(null); }}
                  onBranch={() => startBranch(selEdge.id)}
                  onDone={() => setSel(null)}
                />
              )}
            </div>
          )}

          {lineSel && !selNode && !selEdge && diagram.lines?.some((l) => l.id === lineSel) && (
            <div className="absolute right-3 top-3 w-72 max-w-[calc(100%-1.5rem)] rounded-md border bg-card p-4 shadow-lg">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold">Dotted line</h3>
                <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setLineSel(null)} aria-label="Close"><X /></Button>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" className="flex-1" onClick={() => straightenLine(lineSel)}>Straighten</Button>
                <Button size="sm" variant="destructive" className="flex-1" onClick={() => deleteLine(lineSel)}>Delete</Button>
              </div>
            </div>
          )}
        </div>

        {/* Command panel */}
        <aside className="flex min-h-0 flex-1 flex-col border-t bg-card md:flex-[3] md:border-l md:border-t-0">
          <div className="space-y-3 border-b p-4">
            <div className="flex items-center gap-3">
              <Button
                size="icon"
                variant={speech.listening || speech.intro ? "destructive" : "default"}
                className={cn("h-12 w-12 shrink-0 rounded-full", speech.listening && "animate-listening")}
                onClick={() => speech.toggle()}
                disabled={!speech.supported}
                aria-label={speech.listening || speech.intro ? "Stop listening" : "Start listening"}
              >
                {speech.listening || speech.intro ? <MicOff className="size-5" /> : <Mic className="size-5" />}
              </Button>
              <div className="min-w-0 flex-1 text-sm">
                {!speech.supported ? (
                  <span className="text-muted-foreground">Voice isn't supported in this browser. Type below.</span>
                ) : speech.intro ? (
                  <span className="flex items-center gap-2 font-medium text-live"><span className="h-2 w-2 animate-pulse rounded-full bg-live" /> Get ready…</span>
                ) : speech.listening ? (
                  <span className="flex items-center gap-2 font-medium text-live"><span className="h-2 w-2 animate-pulse rounded-full bg-live" /> Listening…</span>
                ) : (
                  <span className="text-muted-foreground">Tap the mic and talk through the setup.</span>
                )}
                {busy > 0 && <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Updating diagram…</span>}
              </div>
            </div>
            <div className={cn("min-h-12 rounded border bg-muted px-3 py-2 font-mono text-sm", !speech.interim && "text-muted-foreground")}>
              {speech.interim || "Live transcript appears here"}
            </div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
              <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a command and press Enter" />
              <Button type="submit" size="icon" aria-label="Send" disabled={!text.trim()}><Send /></Button>
            </form>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {diagram.questions.length > 0 && (
              <section className="border-b p-4">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Open questions</h4>
                <ul className="space-y-1.5">
                  {diagram.questions.map((q) => (
                    <li key={q.id} className="flex items-start gap-2 rounded border border-warning bg-warning-soft px-2 py-1.5 text-sm">
                      <span className="flex-1">{q.text}</span>
                      <button className="text-muted-foreground hover:text-foreground" aria-label="Dismiss" onClick={() => update((d) => ({ ...d, questions: d.questions.filter((x) => x.id !== q.id) }))}><X className="size-4" /></button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="p-4">
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Command log</h4>
              {log.length === 0 && <p className="text-sm text-muted-foreground">No commands yet.</p>}
              <ul className="space-y-2">
                {log.map((e) => (
                  <li key={e.id} className="rounded border p-2.5 text-sm">
                    <div className="flex items-start gap-2">
                      <span className="flex-1 font-medium">“{e.text}”</span>
                      {e.status === "pending" && <Loader2 className="mt-0.5 size-4 animate-spin text-muted-foreground" />}
                    </div>
                    {e.status === "error" && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-destructive">
                        <span className="text-xs">{e.error}</span>
                        <Button size="sm" variant="outline" className="h-7" onClick={() => runCommand(e.text, e.id)}><RotateCcw /> Retry</Button>
                      </div>
                    )}
                    {e.summary.length > 0 && (
                      <p className={cn("mt-1 text-xs", e.status === "nochange" ? "italic text-muted-foreground" : "text-steel")}>{e.summary.join(" ")}</p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </aside>
      </div>

      <AddEdgeDialog
        open={edgeDialog}
        onOpenChange={setEdgeDialog}
        nodes={[...diagram.nodes].sort((a, b) => (a.num ?? 0) - (b.num ?? 0)).map((n) => ({ id: n.id, num: n.num, type: TYPE_LABELS[n.type] ?? n.type }))}
        onAdd={(source, target, size, dashed) => update((d) => { const id = `e${d.seq++}`; d.edges.push({ id, source, target, size, ...(dashed ? { dashed: true } : {}) }); d.lastRef = id; return d; })}
      />
    </div>
  );
}

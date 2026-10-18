import { useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { KNOWN_MODELS, NODE_TYPES, TYPE_LABELS } from "@/lib/airsketch/config";
import type { Diagram, NodeType } from "@/lib/airsketch/types";

export function NodeEditor({ node, onChange, onDelete, onUnlock, onAddPipe, onDone }: {
  node: Diagram["nodes"][number];
  onChange: (f: Partial<Diagram["nodes"][number]>) => void;
  onDelete: () => void;
  onUnlock: () => void;
  onAddPipe: () => void;
  onDone: () => void;
}) {
  const [model, setModel] = useState(node.model ?? "");
  const [notes, setNotes] = useState(node.notes);

  // Enter saves what you typed and closes the Equipment panel.
  // In Notes, Enter starts a new line — press Cmd/Ctrl+Enter there to save and close.
  const save = () => {
    const m = model.trim();
    const f: Partial<Diagram["nodes"][number]> = {};
    if (m !== (node.model ?? "")) f.model = m || null;
    if (notes !== node.notes) f.notes = notes;
    if (Object.keys(f).length > 0) onChange(f);
  };
  const finish = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    const t = e.target as HTMLElement;
    // Enter inside the Type dropdown opens or picks from it — don't close the panel.
    if (t.matches('button[role="combobox"]') || t.closest('[role="listbox"], [data-radix-popper-content-wrapper]')) return;
    if (t.tagName === "TEXTAREA" && !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    save();
    onDone();
  };
  return (
    <div className="space-y-3" onKeyDown={finish}>
      <div className="space-y-1">
        <Label className="text-xs">Type</Label>
        <Select value={node.type} onValueChange={(v) => onChange(v === "valve" && !node.label.trim() ? { type: v as NodeType, label: "Valve" } : { type: v as NodeType })}>
          <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            {NODE_TYPES.map((t) => <SelectItem key={t} value={t}>{TYPE_LABELS[t] ?? t}</SelectItem>)}
            {!NODE_TYPES.includes(node.type) && <SelectItem value={node.type}>{TYPE_LABELS[node.type] ?? node.type}</SelectItem>}
          </SelectContent>
        </Select>
        {node.type === "compressor" && (
          <div className="flex gap-1.5 pt-1.5">
            {([["tank-mounted", "Tank mounted"], ["piston", "Piston"]] as const).map(([v, label]) => (
              <button
                key={v}
                className={cn("flex-1 rounded border px-2 py-1 text-xs hover:bg-accent", node.variant === v ? "border-primary bg-accent font-medium" : "bg-background")}
                onClick={() => onChange({ variant: node.variant === v ? undefined : v })}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Model</Label>
        <Input
          value={model}
          placeholder="Unknown"
          onChange={(e) => setModel(e.target.value)}
          onBlur={() => model.trim() !== (node.model ?? "") && onChange({ model: model.trim() || null })}
          className="font-mono"
        />
        <div className="flex flex-wrap gap-1 pt-1">
          {KNOWN_MODELS.map((m) => (
            <button key={m.model} className={cn("rounded border px-1.5 py-0.5 font-mono text-[11px] hover:bg-accent", node.model === m.model && "border-primary bg-accent")}
              onClick={() => { setModel(m.model); onChange({ model: m.model, type: m.type }); }}>{m.model}</button>
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Notes</Label>
        <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== node.notes && onChange({ notes })} />
      </div>
      <div className="space-y-1">

        <div className="flex items-center justify-between">
          <Label className="text-xs">Size</Label>
          <span className="font-mono text-xs text-muted-foreground">
            {node.w ? `${Math.round(node.w)} × ${Math.round(node.h ?? 0)} px` : "Default"}
          </span>
        </div>
        <Button size="sm" variant="outline" className="w-full" disabled={!node.w}
          onClick={() => onChange({ w: undefined, h: undefined })}>
          <RotateCcw /> Reset size
        </Button>
      </div>
      <Button size="sm" variant="outline" className="w-full" onClick={onAddPipe}><Plus /> Add pipe — drag to another machine</Button>
      <div className="flex justify-between gap-2">
        {node.locked ? <Button size="sm" variant="ghost" onClick={onUnlock}>Auto-position</Button> : <span />}
        <Button size="sm" variant="destructive" onClick={onDelete}><Trash2 /> Delete</Button>
      </div>
    </div>
  );
}

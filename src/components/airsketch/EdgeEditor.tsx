import { useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { GitBranch, MoveHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { formatSize } from "@/lib/airsketch/apply";

const SIZES = ["1/4", "3/8", "1/2", "3/4", "1", "1-1/4", "1-1/2", "2", "2-1/2", "3", "4"];

export function EdgeEditor({ label, size, runs, segmentSizes, onSegmentChange, dashed, onToggleDashed, onChange, onDelete, onDone, onStraighten, onBranch }: { label: string; size: string | null; runs: number; segmentSizes: (string | null)[]; onSegmentChange: (i: number, s: string | null) => void; dashed: boolean; onToggleDashed: () => void; onChange: (s: string | null) => void; onDelete: () => void; onDone: () => void; onStraighten: () => void; onBranch: () => void }) {
  const [v, setV] = useState(size ?? "");

  // Enter saves the size you typed (or picks the size you're sitting on) and closes the Pipe panel.
  const save = () => {
    const m = v.trim();
    if (m !== (size ?? "")) onChange(m || null);
  };
  const finish = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    const t = e.target as HTMLElement;
    const chip = t.closest("button[data-size]");
    // Enter while sitting on a size chip: apply that size, then close.
    if (chip) {
      e.preventDefault();
      const s = chip.getAttribute("data-size");
      if (s) { setV(s); onChange(s); }
      onDone();
      return;
    }
    // Other buttons (Delete pipe) keep their normal Enter behaviour.
    if (t.tagName === "BUTTON") return;
    e.preventDefault();
    save();
    onDone();
  };
  return (
    <div className="space-y-3" onKeyDown={finish}>
      <p className="font-mono text-xs text-muted-foreground">{label}</p>
      <div className="space-y-1">
        <Label className="text-xs">Pipe size (inches)</Label>
        <Input value={v} placeholder="Unknown" className="font-mono" onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() !== (size ?? "") && onChange(v.trim() || null)} />
        <div className="flex flex-wrap gap-1 pt-1">
          {SIZES.map((s) => (
            <button key={s} data-size={s} className={cn("rounded border px-1.5 py-0.5 font-mono text-[11px] hover:bg-accent", size === s && "border-primary bg-accent")} onClick={() => { setV(s); onChange(s); }}>{formatSize(s)}</button>
          ))}
        </div>
      </div>
      {runs > 1 && (
        <div className="space-y-1.5">
          <Label className="text-xs">Each straight length</Label>
          {Array.from({ length: runs }, (_, i) => {
            const cur = segmentSizes[i] ?? null;
            return (
              <div key={i} className="flex items-center gap-2">
                <span className="w-14 shrink-0 text-xs text-muted-foreground">Length {i + 1}</span>
                <select className="h-7 flex-1 rounded border bg-background px-1 font-mono text-xs" value={cur ?? ""}
                  onChange={(e) => onSegmentChange(i, e.target.value || null)}>
                  <option value="">Same as pipe{size ? ` (${formatSize(size)})` : ""}</option>
                  {SIZES.map((s) => <option key={s} value={s}>{formatSize(s)}</option>)}
                </select>
              </div>
            );
          })}
        </div>
      )}
      {!dashed && <Button size="sm" className="w-full" onClick={onBranch}><GitBranch /> Branch from here</Button>}
      <div className="flex justify-between gap-2">
        <Button size="sm" variant="outline" onClick={onStraighten}><MoveHorizontal /> Straighten</Button>
        <Button size="sm" variant="destructive" onClick={onDelete}><Trash2 /> Delete</Button>
      </div>
    </div>
  );
}

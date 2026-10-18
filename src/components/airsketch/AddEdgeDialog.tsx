import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function AddEdgeDialog({ open, onOpenChange, nodes, onAdd }: {
  open: boolean; onOpenChange: (o: boolean) => void; nodes: { id: string; num: number | undefined; type: string }[]; onAdd: (s: string, t: string, size: string | null, dashed: boolean) => void;
}) {
  const [s, setS] = useState("");
  const [t, setT] = useState("");
  const [size, setSize] = useState("");
  const [dashed, setDashed] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Add pipe</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {[["From", s, setS], ["To", t, setT]].map(([l, v, set]) => (
            <div key={l as string} className="space-y-1">
              <Label className="text-xs">{l as string}</Label>
              <Select value={v as string} onValueChange={set as (v: string) => void}>
                <SelectTrigger><SelectValue placeholder="Choose equipment" /></SelectTrigger>
                <SelectContent>
                  {nodes.map((n) => (
                    <SelectItem key={n.id} value={n.id}>
                      <span className="font-mono text-xs text-muted-foreground">{n.num ?? "?"}</span>
                      <span className="ml-2">{n.type}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
          <div className="space-y-1">
            <Label className="text-xs">Pipe size (inches, optional)</Label>
            <Input value={size} onChange={(e) => setSize(e.target.value)} placeholder="e.g. 1" className="font-mono" />
          </div>
        </div>
        <DialogFooter>
          <Button disabled={!s || !t || s === t} onClick={() => { onAdd(s, t, size.trim() || null, dashed); onOpenChange(false); setS(""); setT(""); setSize(""); setDashed(false); }}>{dashed ? "Add dotted line" : "Add pipe"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

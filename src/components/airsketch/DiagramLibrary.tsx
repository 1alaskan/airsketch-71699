import { Copy, FolderOpen, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { SavedDiagram } from "@/lib/airsketch/library";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  list: SavedDiagram[];
  currentId: string;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}

export function DiagramLibrary({ open, onOpenChange, list, currentId, onOpen, onNew, onDuplicate, onDelete }: Props) {
  const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>My diagrams</DialogTitle>
        </DialogHeader>
        <Button onClick={onNew} className="w-full"><Plus /> New diagram</Button>
        <ul className="max-h-[60dvh] space-y-2 overflow-y-auto">
          {sorted.map((s) => {
            const equipment = s.diagram.nodes.filter((n) => n.type !== "junction").length;
            const active = s.id === currentId;
            return (
              <li key={s.id} className={cn("flex items-center gap-2 rounded-md border p-3", active && "border-primary bg-accent")}>
                <button className="min-w-0 flex-1 text-left" onClick={() => onOpen(s.id)}>
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{s.title}</span>
                    {active && <span className="rounded bg-primary px-1.5 text-xs text-primary-foreground">Open</span>}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(s.updatedAt).toLocaleString()} · {equipment} equipment, {s.diagram.edges.length} pipes
                  </div>
                </button>
                {!active && <Button size="icon" variant="ghost" aria-label="Open" onClick={() => onOpen(s.id)}><FolderOpen /></Button>}
                <Button size="icon" variant="ghost" aria-label="Duplicate" onClick={() => onDuplicate(s.id)}><Copy /></Button>
                <Button size="icon" variant="ghost" aria-label="Delete" onClick={() => { if (confirm(`Delete "${s.title}"?`)) onDelete(s.id); }}><Trash2 /></Button>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

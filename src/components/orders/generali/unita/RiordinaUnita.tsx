import { useState } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { useOrdinaUnita } from "@/hooks/useGeneraleUnita";
import { ordineTabella, type UnitaGenerale } from "@/lib/orders/generali/unita";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  generaleId: string;
  /** Le unità vive, tutte (non solo la pagina): l'ordine si salva intero. */
  unita: UnitaGenerale[];
  onChiudi: () => void;
}

export function RiordinaUnita({ generaleId, unita, onChiudi }: Props) {
  const t = useT();
  const salva = useOrdinaUnita(generaleId);
  const [ids, setIds] = useState(() => [...unita].sort(ordineTabella).map(u => u.orderId));
  const perId = new Map(unita.map((u) => [u.orderId, u]));
  const sensori = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const sposta = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id || salva.isPending) return;
    setIds(prima => arrayMove(prima, prima.indexOf(String(active.id)), prima.indexOf(String(over.id))));
  };
  const elencoCambiato = ids.length !== perId.size || ids.some(id => !perId.has(id));

  const conferma = () => {
    salva.mutate(ids, {
      onSuccess: () => { toast({ title: t("Ordine delle unità salvato") }); onChiudi(); },
      onError: (e) => toast({ title: t("Ordine non salvato"), description: e instanceof Error ? e.message : undefined, variant: "destructive" }),
    });
  };

  return (
    <div className="space-y-4 rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{t("Trascina le unità in ordine di lettura. La sequenza vale per tutta la tabella, anche tra tipi diversi.")}</p>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={onChiudi} disabled={salva.isPending}>{t("Annulla")}</Button>
          <Button size="sm" onClick={conferma} disabled={salva.isPending || elencoCambiato}>{salva.isPending ? t("Salvataggio…") : t("Salva ordine")}</Button>
        </div>
      </div>
      {elencoCambiato && <p role="alert">Elenco cambiato. Annulla e riapri il riordino.</p>}
      <DndContext sensors={sensori} collisionDetection={closestCenter} onDragEnd={sposta}>
        <SortableContext items={ids} strategy={rectSortingStrategy}>
          <ol className="flex flex-wrap gap-1.5">
            {ids.map((id, i) => {
              const u = perId.get(id);
              return u ? <CasellaTrascinabile key={id} u={u} numero={i + 1} /> : null;
            })}
          </ol>
        </SortableContext>
      </DndContext>
    </div>
  );
}

function CasellaTrascinabile({ u, numero }: { u: UnitaGenerale; numero: number }) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: u.orderId });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex h-11 w-40 cursor-grab items-center gap-1.5 rounded-md border bg-background px-2 text-sm active:cursor-grabbing",
        isDragging && "z-10 shadow-lg ring-2 ring-primary",
      )}
      aria-label={t("Sposta {sigla}", { sigla: u.sigla })}
      {...attributes}
      {...listeners}
    >
      <GripVertical className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="text-xs text-muted-foreground">{numero}.</span>
      <span className="truncate font-medium">{u.sigla}</span>
    </li>
  );
}

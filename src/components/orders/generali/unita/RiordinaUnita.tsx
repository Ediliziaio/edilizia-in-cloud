// src/components/orders/generali/unita/RiordinaUnita.tsx
// Riordinare le unità a mano (07/12/2026): si trascinano le caselle dentro il loro tipo
// (unità, box e posti auto, posti moto, cantine), poi «Salva ordine». I tipi restano nel loro
// ordine: un posto auto non va fra gli appartamenti. Si salva l'elenco intero
// (generale_unita_ordina, 20290820100000), così l'ordine vale per tutti quelli che guardano.
import { useState } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { useOrdinaUnita } from "@/hooks/useGeneraleUnita";
import { raggruppaPerTipo, type CategoriaUnita, type UnitaGenerale } from "@/lib/orders/generali/unita";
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
  const [gruppi, setGruppi] = useState(() => raggruppaPerTipo(unita).map((g) => ({ ...g, ids: g.unita.map((u) => u.orderId) })));
  const perId = new Map(unita.map((u) => [u.orderId, u]));
  const sensori = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const sposta = (categoria: CategoriaUnita) => ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setGruppi((prima) => prima.map((g) => {
      if (g.categoria !== categoria) return g;
      const da = g.ids.indexOf(String(active.id));
      const a = g.ids.indexOf(String(over.id));
      return da < 0 || a < 0 ? g : { ...g, ids: arrayMove(g.ids, da, a) };
    }));
  };

  const conferma = () => {
    salva.mutate(gruppi.flatMap((g) => g.ids), {
      onSuccess: () => { toast({ title: t("Ordine delle unità salvato") }); onChiudi(); },
      onError: (e) => toast({ title: t("Ordine non salvato"), description: e instanceof Error ? e.message : undefined, variant: "destructive" }),
    });
  };

  return (
    <div className="space-y-4 rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{t("Trascina le caselle per metterle nell'ordine che vuoi. Ogni tipo resta nel suo gruppo.")}</p>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={onChiudi} disabled={salva.isPending}>{t("Annulla")}</Button>
          <Button size="sm" onClick={conferma} disabled={salva.isPending}>{salva.isPending ? t("Salvataggio…") : t("Salva ordine")}</Button>
        </div>
      </div>
      {gruppi.map((g) => (
        <section key={g.categoria} aria-label={t(g.nome)} className="space-y-2">
          {gruppi.length > 1 && <h3 className="text-sm font-semibold">{t(g.nome)} <span className="text-xs font-normal text-muted-foreground">{g.ids.length}</span></h3>}
          <DndContext sensors={sensori} collisionDetection={closestCenter} onDragEnd={sposta(g.categoria)}>
            <SortableContext items={g.ids} strategy={rectSortingStrategy}>
              <ul className="flex flex-wrap gap-1.5">
                {g.ids.map((id) => {
                  const u = perId.get(id);
                  return u ? <CasellaTrascinabile key={id} u={u} /> : null;
                })}
              </ul>
            </SortableContext>
          </DndContext>
        </section>
      ))}
    </div>
  );
}

function CasellaTrascinabile({ u }: { u: UnitaGenerale }) {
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
      <span className="truncate font-medium">{u.sigla}</span>
    </li>
  );
}

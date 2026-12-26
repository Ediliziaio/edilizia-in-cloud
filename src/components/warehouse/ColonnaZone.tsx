// Le zone del magazzino in una colonna a sinistra delle giacenze (25/12/2026): si sceglie uno scaffale e a destra
// restano i suoi articoli. Trascinando un articolo sul nome di una zona lo si sposta lì.
// Sotto i 1536px una colonna ruberebbe spazio ai nomi degli articoli: le stesse zone stanno in fila sopra la tabella.
import { useDroppable } from "@dnd-kit/core";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface ZonaInColonna { id: string; nome: string; colore?: string; quanti: number }

function Voce({ zona, attiva, onScegli, spostabile }: { zona: ZonaInColonna; attiva: boolean; onScegli: () => void; spostabile: boolean }) {
  // «Tutte» non è un posto: ci si guarda e basta.
  const { isOver, setNodeRef } = useDroppable({ id: `zona-${zona.id}`, data: { sectionId: zona.id === "none" ? "__none__" : zona.id }, disabled: !spostabile || zona.id === "all" });
  return (
    <button ref={setNodeRef} type="button" aria-pressed={attiva} title={zona.nome} onClick={onScegli}
      className={cn("flex min-h-8 shrink-0 items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] 2xl:w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        attiva ? "bg-orange-50 font-semibold text-orange-800 dark:bg-orange-500/15 dark:text-orange-300" : "hover:bg-muted", isOver && "ring-2 ring-inset ring-primary")}>
      {zona.id !== "all" && <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", !zona.colore && "bg-muted-foreground/30")} style={zona.colore ? { backgroundColor: zona.colore } : undefined} />}
      <span className="min-w-0 max-w-40 flex-1 truncate 2xl:max-w-none">{zona.nome}</span>
      <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{zona.quanti}</span>
    </button>
  );
}

export function ColonnaZone({ zone, scelta, onScegli, spostabile }: { zone: ReadonlyArray<ZonaInColonna>; scelta: string; onScegli: (id: string) => void; spostabile: boolean }) {
  const t = useT();
  return (
    <aside aria-label={t("Zone del magazzino")} className="mb-2 hidden min-w-0 self-start rounded-xl border bg-card p-1 md:block 2xl:mb-0 2xl:p-2">
      <div className="flex gap-0.5 overflow-x-auto overscroll-contain 2xl:max-h-[70vh] 2xl:flex-col 2xl:overflow-y-auto">
        {zone.map((z) => <Voce key={z.id} zona={z} attiva={scelta === z.id} onScegli={() => onScegli(z.id)} spostabile={spostabile} />)}
      </div>
    </aside>
  );
}

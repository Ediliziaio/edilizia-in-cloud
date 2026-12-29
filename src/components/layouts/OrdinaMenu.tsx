/**
 * «Ordina il menu» (29/12/2026): si trascinano i preferiti, le sezioni e le voci dentro ogni sezione. Il menu cambia
 * subito e l'ordine segue la persona su ogni computer. Le frecce fanno lo stesso senza trascinare.
 * Le voci di tutti i giorni (Attività, Email…) restano in cima: fra loro si possono spostare.
 */
import { useState, type ReactNode } from "react";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ArrowDown, ArrowUp, ChevronDown, GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ICONA_SCHEDA, NOME_TIPO_SCHEDA, useNomiSchede, type MenuPersonale } from "@/hooks/useMenuPersonale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { schedaDaIndirizzo, type GruppoMenu } from "@/lib/menu/menuPersonale";
import type { MacroArea, NavItem } from "@/lib/sidebarConfig";
import { cn } from "@/lib/utils";

export interface SezioneMenu { area: MacroArea; voci: NavItem[]; gruppi: GruppoMenu[] }
interface Riga { chiave: string; nome: string; Icona?: NavItem["icon"]; contenuto?: ReactNode; aperta?: boolean }

const FRECCIA = "flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-25";

function RigaOrdinabile({ riga, indice, quante, sposta }: { riga: Riga; indice: number; quante: number; sposta: (da: number, a: number) => void }) {
  const t = useT();
  const [aperta, setAperta] = useState(!!riga.aperta);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: riga.chiave, disabled: quante < 2 });
  const { nome, Icona, contenuto } = riga;
  return (
    <li ref={setNodeRef} style={{ transform: transform ? `translate3d(0, ${Math.round(transform.y)}px, 0)` : undefined, transition }}
      className={cn("rounded-lg bg-background", isDragging && "relative z-10 shadow-md ring-1 ring-border")}>
      <div className="flex h-9 items-center gap-1 rounded-lg pe-1 hover:bg-muted/60">
        {/* Si prende da tutta la riga, non solo dai puntini. */}
        <div ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={t("Sposta {nome}", { nome })}
          className={cn("flex h-full min-w-0 flex-1 touch-none items-center gap-2 rounded-lg px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
            quante > 1 && (isDragging ? "cursor-grabbing" : "cursor-grab"))}>
          <GripVertical className={cn("size-4 shrink-0 text-muted-foreground", quante < 2 && "invisible")} />
          {Icona && <Icona className="size-4 shrink-0 text-muted-foreground" />}
          <span dir="auto" className={cn("truncate", contenuto && "font-medium")}>{nome}</span>
        </div>
        {quante > 1 && <>
          <button type="button" className={FRECCIA} disabled={indice === 0} onClick={() => sposta(indice, indice - 1)} aria-label={t("Sposta su: {nome}", { nome })}><ArrowUp className="size-3.5" /></button>
          <button type="button" className={FRECCIA} disabled={indice === quante - 1} onClick={() => sposta(indice, indice + 1)} aria-label={t("Sposta giù: {nome}", { nome })}><ArrowDown className="size-3.5" /></button>
        </>}
        {contenuto && (
          <button type="button" className={FRECCIA} aria-expanded={aperta} onClick={() => setAperta(!aperta)} aria-label={t("Voci di {nome}", { nome })}>
            <ChevronDown className={cn("size-4 transition-transform duration-200", aperta && "rotate-180")} />
          </button>
        )}
      </div>
      {contenuto && aperta && <div className="ms-4 border-s ps-2 pb-1">{contenuto}</div>}
    </li>
  );
}

function Elenco({ righe, onOrdine }: { righe: Riga[]; onOrdine: (chiavi: string[]) => void }) {
  const sensori = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const chiavi = righe.map((r) => r.chiave);
  const sposta = (da: number, a: number) => { if (da >= 0 && a >= 0 && da !== a) onOrdine(arrayMove(chiavi, da, a)); };
  return (
    <DndContext sensors={sensori} collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => { if (over) sposta(chiavi.indexOf(String(active.id)), chiavi.indexOf(String(over.id))); }}>
      <SortableContext items={chiavi} strategy={verticalListSortingStrategy}>
        <ul>{righe.map((riga, i) => <RigaOrdinabile key={riga.chiave} riga={riga} indice={i} quante={righe.length} sposta={sposta} />)}</ul>
      </SortableContext>
    </DndContext>
  );
}

export default function OrdinaMenu({ menu, inCima, sezioni, onChiudi }: {
  menu: MenuPersonale; inCima: NavItem[]; sezioni: SezioneMenu[]; onChiudi: () => void;
}) {
  const t = useT();
  const nomeDi = useNomiSchede(menu.preferiti);
  const righeVoci = (voci: NavItem[]): Riga[] => voci.map((v) => ({ chiave: v.url, nome: t(v.title), Icona: v.icon }));

  const preferiti = menu.preferiti.map((k): Riga | null => {
    const scheda = schedaDaIndirizzo(k);
    if (!scheda) return { chiave: k, nome: t(menu.voce(k)!.title), Icona: menu.voce(k)!.icon };
    const letto = nomeDi(k);
    return letto === null ? null : { chiave: k, nome: letto?.nome || t(NOME_TIPO_SCHEDA[scheda.tipo]), Icona: ICONA_SCHEDA[scheda.tipo] };
  }).filter((r) => r !== null);

  const righeSezioni = sezioni.map(({ area, voci, gruppi }): Riga => {
    // Come nel menu: una sezione con una voce sola è quella voce.
    if (voci.length === 1 && !voci[0].groupLabel) return { chiave: area.id, nome: t(voci[0].title), Icona: voci[0].icon };
    const senzaTitolo = gruppi.filter((g) => !g.label);
    const conTitolo = gruppi.filter((g) => g.label);
    return {
      chiave: area.id, nome: t(area.title), Icona: area.icon,
      contenuto: <>
        {senzaTitolo.map((g) => <Elenco key={g.chiave} righe={righeVoci(g.items)} onOrdine={menu.riordina} />)}
        {conTitolo.length > 0 && <Elenco onOrdine={menu.riordina} righe={conTitolo.map((g) => ({
          chiave: g.chiave, nome: t(g.label!), aperta: true, contenuto: <Elenco righe={righeVoci(g.items)} onOrdine={menu.riordina} />,
        }))} />}
      </>,
    };
  });

  const blocco = (titolo: string, righe: Riga[], onOrdine: (chiavi: string[]) => void) => righe.length > 0 && (
    <section aria-label={titolo}>
      <h3 className="px-2 pb-1 text-xs font-semibold text-muted-foreground">{titolo}</h3>
      <Elenco righe={righe} onOrdine={onOrdine} />
    </section>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onChiudi()}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Ordina il menu")}</DialogTitle>
          <DialogDescription>{t("Trascina le voci nell'ordine che preferisci. Cambia solo il tuo menu.")}</DialogDescription>
        </DialogHeader>
        <div className="-mx-2 min-h-0 flex-1 space-y-4 overflow-y-auto px-2">
          {blocco(t("Sempre in cima"), righeVoci(inCima), menu.riordina)}
          {blocco(t("Preferiti"), preferiti, menu.riordinaPreferiti)}
          {blocco(t("Sezioni"), righeSezioni, menu.riordina)}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" disabled={!menu.ordine.length} onClick={menu.ordineIniziale}>{t("Torna all'ordine iniziale")}</Button>
          <Button onClick={onChiudi}>{t("Fatto")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

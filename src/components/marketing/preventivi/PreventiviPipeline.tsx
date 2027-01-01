import { useState, type KeyboardEvent } from "react";
import { LinkApribile } from "@/lib/nuovaScheda";
import { useNavigate } from "react-router-dom";
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { ArrowRightLeft, CalendarClock, Copy, ExternalLink, LayoutTemplate, Mail, Phone, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import type { Perdita } from "@/lib/preventivi/motivoPerdita";
import { MotivoPersoDialog } from "./MotivoPerso";
import { pianoSpostamentoPreventivo } from "@/lib/preventivi/spostamentoPipeline";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { etichettaEta, etichettaScadenza } from "@/lib/preventivi/elencoPreventivi";
import { cn } from "@/lib/utils";
import { indirizzoPreventivo, STATO_UNIF_LABEL, TIPO_LABEL, targaStato, type UnifiedRow, type UnifiedStato } from "./UnifiedPreventiviList";

const FASI: { id: UnifiedStato; colore: string }[] = [
  { id: "bozza", colore: "border-t-slate-400" }, { id: "in_corso", colore: "border-t-blue-500" },
  { id: "vinto", colore: "border-t-emerald-500" }, { id: "perso", colore: "border-t-rose-500" },
  { id: "altro", colore: "border-t-slate-300" },
];
type Props = {
  righe: UnifiedRow[]; selezionata: (id: string) => boolean; alterna: (id: string) => void;
  correlati: (riga: UnifiedRow) => void; puoModificare: boolean; puoEliminare: boolean;
  puoDuplicare: (riga: UnifiedRow) => boolean; inDuplicazione: string | null;
  duplica: (riga: UnifiedRow) => void; cestina: (riga: UnifiedRow) => void;
  sposta: (riga: UnifiedRow, destinazione: UnifiedStato, piano?: undefined, perdita?: Perdita) => Promise<void>;
  /** Clic sulla scheda: apre il riepilogo del preventivo (come nell'elenco). */
  apri?: (riga: UnifiedRow) => void;
};
type CardProps = Pick<Props, "selezionata" | "alterna" | "correlati" | "puoModificare" | "puoEliminare" | "puoDuplicare" | "inDuplicazione" | "duplica" | "cestina" | "apri"> & {
  riga: UnifiedRow; richiedi: (riga: UnifiedRow, destinazione: UnifiedStato) => void;
};
/** Il contenuto della scheda: lo stesso nella colonna e nella copia che segue il mouse. */
function ContenutoScheda({ riga: r, selezionata, alterna, correlati, puoModificare, puoEliminare, puoDuplicare, inDuplicazione, duplica, cestina, richiedi, apri }: CardProps) {
  const t = useT();
  const navigate = useNavigate();
  const id = `${r.tipo}:${r.id}`;
  const nome = r.cliente === "—" ? r.numero : r.cliente;
  const email = r.email?.trim();
  const telefono = r.telefono?.replace(/[^+0-9]/g, "");
  const stato = targaStato(r);
  const tipo = TIPO_LABEL[r.tipo];
  const scadenza = r.stato_unif === "in_corso" ? etichettaScadenza(r) : null;
  const eta = etichettaEta(r.data);
  const apriScheda = () => (apri ? apri(r) : navigate(r.href));
  return <>
    <div className="flex items-start gap-2 px-2.5 pt-2.5">
      <Checkbox checked={selezionata(id)} onCheckedChange={() => alterna(id)} aria-label={t("Seleziona {nome}", { nome: r.numero })} className="mt-0.5" onPointerDown={e => e.stopPropagation()} />
      <LinkApribile to={indirizzoPreventivo(r)} apri={apriScheda} draggable={false} className="min-w-0 flex-1 text-left">
        <span className="block truncate text-sm font-semibold text-slate-900" title={nome}>{nome}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"><span className="truncate">{r.numero}</span><span className={cn("shrink-0 rounded border px-1 py-px text-[10px] font-medium leading-tight", tipo.className)}>{t(tipo.label)}</span></span>
        {r.titolo && <span className="mt-1 block line-clamp-2 text-xs text-slate-600">{r.titolo}</span>}
      </LinkApribile>
    </div>
    <div className="space-y-1 px-3 pt-2 text-[11px] text-slate-600">
      {r.modello && <p className="flex items-center gap-1.5 truncate" title={t("Modello")}><LayoutTemplate className="size-3 shrink-0 text-slate-400" /><span className="truncate">{t(r.modello)}</span></p>}
      {r.commerciale_nome && <p className="flex items-center gap-1.5 truncate" title={t("Commerciale")}><UserRound className="size-3 shrink-0 text-slate-400" /><span className="truncate">{r.commerciale_nome}</span></p>}
      {(scadenza || eta) && <p className={cn("flex items-center gap-1.5 truncate", scadenza?.startsWith("scadut") && "font-medium text-orange-700 dark:text-orange-300")}><CalendarClock className="size-3 shrink-0 text-slate-400" /><span className="truncate">{scadenza ?? t("Aggiornato {quando}", { quando: eta ?? "" })}</span></p>}
    </div>
    <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
      <span className="text-sm font-semibold tabular-nums text-slate-900">{r.totale != null ? formatCurrency(r.totale) : "—"}</span>
      {(r.stato_unif === "vinto" || r.fase) ? <span className={cn("truncate rounded-full border px-1.5 py-px text-[10px] font-medium", stato.className)}>{t(stato.label)}</span>
        : r.scaduto && !scadenza ? <span className="truncate rounded-full border border-orange-200 dark:border-orange-500/40 bg-orange-50 dark:bg-orange-500/10 px-1.5 py-px text-[10px] font-medium text-orange-800 dark:text-orange-300">{t("Validità scaduta")}</span> : null}
    </div>
    <div className="flex items-center gap-0.5 border-t px-1.5 py-1 text-slate-500" onPointerDown={e => e.stopPropagation()}>
      <Button type="button" variant="ghost" size="icon" className="size-8" title={t("Apri preventivo")} aria-label={t("Apri {nome}", { nome: r.numero })} onClick={apriScheda}><ExternalLink className="size-4" /></Button>
      {email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && <Button asChild variant="ghost" size="icon" className="size-8"><a href={`mailto:${encodeURIComponent(email)}`} title={t("Scrivi al cliente")} aria-label={t("Scrivi al cliente di {nome}", { nome: r.numero })}><Mail className="size-4" /></a></Button>}
      {telefono && /^\+?\d{5,}$/.test(telefono) && <Button asChild variant="ghost" size="icon" className="size-8"><a href={`tel:${telefono}`} title={t("Chiama il cliente")} aria-label={t("Chiama il cliente di {nome}", { nome: r.numero })}><Phone className="size-4" /></a></Button>}
      {puoDuplicare(r) && <Button type="button" variant="ghost" size="icon" className="size-8" title={t("Duplica")} aria-label={t("Duplica {nome}", { nome: r.numero })} disabled={inDuplicazione === r.id} onClick={() => duplica(r)}><Copy className="size-4" /></Button>}
      {puoModificare && <DropdownMenu><DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="size-8" title={t("Sposta")} aria-label={t("Sposta {nome}", { nome: r.numero })}><ArrowRightLeft className="size-4" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="start">{FASI.filter(f => f.id !== r.stato_unif && f.id !== "altro").map(f => <DropdownMenuItem key={f.id} onSelect={() => richiedi(r, f.id)}>{t(STATO_UNIF_LABEL[f.id].label)}</DropdownMenuItem>)}</DropdownMenuContent>
      </DropdownMenu>}
      {r.cliente !== "—" && <button type="button" onClick={() => correlati(r)} className="ml-auto truncate px-1 text-[11px] text-primary hover:underline">{t("Altri preventivi")}</button>}
      {puoEliminare && <Button type="button" variant="ghost" size="icon" className={cn("size-8 hover:text-destructive", r.cliente === "—" && "ml-auto")} title={t("Elimina")} aria-label={t("Elimina {nome}", { nome: r.numero })} onClick={() => cestina(r)}><Trash2 className="size-4" /></Button>}
    </div>
  </>;
}
function Scheda(props: CardProps) {
  const t = useT();
  const r = props.riga;
  const id = `${r.tipo}:${r.id}`;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id, disabled: !props.puoModificare });
  // Con la tastiera si prende la scheda solo quando il fuoco è sulla scheda stessa,
  // non su un suo pulsante (Invio su «Apri» non deve sollevarla).
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => { if (e.target === e.currentTarget) listeners?.onKeyDown?.(e); };
  return <article ref={setNodeRef} {...attributes} {...listeners} onKeyDown={onKeyDown}
    aria-roledescription={t("scheda trascinabile")} aria-label={t("Trascina {nome}", { nome: r.numero })}
    className={cn("relative touch-manipulation rounded-lg border bg-white shadow-sm transition-shadow hover:border-slate-300 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600",
      props.puoModificare && "cursor-grab active:cursor-grabbing",
      isDragging && "border-dashed border-blue-300 bg-blue-50/40 opacity-40 shadow-none")}>
    <ContenutoScheda {...props} />
  </article>;
}
function Colonna({ fase, righe, ...azioni }: Omit<Props, "righe" | "sposta"> & { fase: typeof FASI[number]; righe: UnifiedRow[]; richiedi: CardProps["richiedi"] }) {
  const t = useT();
  const [limite, setLimite] = useState(40);
  const { setNodeRef, isOver } = useDroppable({ id: `fase:${fase.id}` });
  const totale = righe.reduce((sum, r) => sum + (r.totale ?? 0), 0);
  return <section ref={setNodeRef} aria-label={t(STATO_UNIF_LABEL[fase.id].label)} className={cn("flex w-[19rem] shrink-0 flex-col rounded-xl border border-t-4 transition-colors", fase.colore, isOver ? "bg-blue-50 ring-2 ring-blue-400" : "bg-slate-50/80")}>
    <div className="border-b px-3 py-2.5"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-slate-900">{t(STATO_UNIF_LABEL[fase.id].label)}</h3><span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium tabular-nums">{righe.length}</span></div><p className="mt-0.5 text-xs text-muted-foreground">{righe.length ? formatCurrency(totale) : t("Nessun preventivo")}</p></div>
    <div className="max-h-[calc(100vh-17rem)] min-h-24 space-y-2 overflow-y-auto p-2">{righe.slice(0, limite).map(r => <Scheda key={`${r.tipo}:${r.id}`} riga={r} {...azioni} />)}
      {righe.length > limite && <Button variant="outline" size="sm" className="w-full" onClick={() => setLimite(n => n + 40)}>{t("Mostra altri")} ({righe.length - limite})</Button>}
    </div>
  </section>;
}
/** Prima la colonna sotto il puntatore; se il puntatore è fra due colonne, quella che la scheda tocca di più. */
const collisione: CollisionDetection = (args) => {
  const sotto = pointerWithin(args);
  return sotto.length ? sotto : rectIntersection(args);
};
export function PreventiviPipeline({ righe, sposta, ...azioni }: Props) {
  const t = useT();
  const navigate = useNavigate();
  const [inMano, setInMano] = useState<UnifiedRow | null>(null);
  const [scelta, setScelta] = useState<{ riga: UnifiedRow; destinazione: UnifiedStato } | null>(null);
  const [salvataggio, setSalvataggio] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));
  const richiedi = (riga: UnifiedRow, destinazione: UnifiedStato) => {
    if (riga.stato_unif === destinazione) return;
    if (!pianoSpostamentoPreventivo(riga, destinazione)) {
      toast.info(t("Per questo passaggio apri il preventivo e segui il suo flusso."), { action: { label: t("Apri"), onClick: () => (azioni.apri ? azioni.apri(riga) : navigate(riga.href)) } });
      return;
    }
    setScelta({ riga, destinazione });
  };
  const inizioTrascinamento = ({ active }: DragStartEvent) => setInMano(righe.find(r => `${r.tipo}:${r.id}` === String(active.id)) ?? null);
  const fineTrascinamento = ({ active, over }: DragEndEvent) => {
    setInMano(null);
    const destinazione = String(over?.id ?? "").replace(/^fase:/, "") as UnifiedStato;
    const riga = righe.find(r => `${r.tipo}:${r.id}` === String(active.id));
    if (azioni.puoModificare && riga && FASI.some(f => f.id === destinazione)) richiedi(riga, destinazione);
  };
  const salva = async (perdita?: Perdita) => {
    if (!scelta) return;
    setSalvataggio(true);
    try { await (perdita ? sposta(scelta.riga, scelta.destinazione, undefined, perdita) : sposta(scelta.riga, scelta.destinazione)); setScelta(null); }
    catch { /* L’errore è mostrato dal salvataggio. */ } finally { setSalvataggio(false); }
  };
  const perdendo = scelta?.destinazione === "perso";
  const piano = scelta ? pianoSpostamentoPreventivo(scelta.riga, scelta.destinazione) : null;
  return <><DndContext sensors={sensors} collisionDetection={collisione} onDragStart={inizioTrascinamento} onDragEnd={fineTrascinamento} onDragCancel={() => setInMano(null)}>
    <div aria-label={t("Pipeline preventivi")} className="overflow-x-auto p-3"><p className="mb-2 text-xs text-muted-foreground">{t("Prendi una scheda in qualsiasi punto e lasciala sulla colonna giusta, oppure usa «Sposta». Le azioni che richiedono invio o firma si completano nel documento.")}</p>
      <div className="flex items-start gap-3">{FASI.map(fase => <Colonna key={fase.id} fase={fase} righe={righe.filter(r => r.stato_unif === fase.id)} {...azioni} richiedi={richiedi} />)}</div>
    </div>
    {/* La copia che segue il mouse sta sopra a tutto: non resta chiusa dentro la colonna di partenza. */}
    <DragOverlay dropAnimation={{ duration: 160, easing: "ease-out" }} zIndex={60}>
      {inMano && <article className="w-[18rem] rotate-[1.5deg] cursor-grabbing rounded-lg border border-blue-300 bg-white shadow-2xl ring-2 ring-blue-200">
        <ContenutoScheda riga={inMano} {...azioni} richiedi={() => undefined} />
      </article>}
    </DragOverlay>
  </DndContext>
  {perdendo && <MotivoPersoDialog occupato={salvataggio} onAnnulla={() => setScelta(null)} onConferma={perdita => void salva(perdita)} />}
  <AlertDialog open={!!scelta && !perdendo} onOpenChange={open => { if (!open && !salvataggio) setScelta(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{piano ? t(piano.descrizione) : ""}</AlertDialogTitle><AlertDialogDescription>{t("Confermi lo spostamento di {numero} in {fase}?", { numero: scelta?.riga.numero ?? "", fase: scelta ? t(STATO_UNIF_LABEL[scelta.destinazione].label) : "" })}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={salvataggio}>{t("Annulla")}</AlertDialogCancel><AlertDialogAction disabled={salvataggio} onClick={e => { e.preventDefault(); void salva(); }}>{salvataggio ? t("Salvataggio…") : t("Conferma")}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></>;
}

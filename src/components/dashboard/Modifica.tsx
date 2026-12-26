/**
 * «Modifica» (23/12/2026): la dashboard resta com'è, coi suoi dati veri, e ogni riquadro prende i
 * suoi comandi: trascina, prima, dopo, largo o a metà, togli. Niente si salva finché non si preme «Salva»,
 * e ogni mossa si annulla e si ripete (25/12/2026).
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { closestCenter, DndContext, DragOverlay, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection } from "@dnd-kit/core";
import { ArrowLeft, ArrowRight, ArrowUp, ArrowDown, GripVertical, Loader2, Maximize2, Minimize2, Plus, Redo2, RotateCcw, Undo2, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { AggiungiRiquadro, type VoceDaAggiungere } from "@/components/dashboard/AggiungiRiquadro";
import { presente } from "@/components/dashboard/areaPronta";
import { AreeInUso, type AreePronte } from "@/components/dashboard/AreeInUso";
import { BloccoVivo, NumeroVivo } from "@/components/dashboard/Blocchi";
import { PaginaVuota } from "@/components/dashboard/PezziCruscotti";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { Input } from "@/components/ui/input";
import type { AmbitoScheda } from "@/hooks/useBlocchiSalvati";
import { usePermissions } from "@/hooks/usePermissions";
import { useConfermaIndietro, useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { contaWidget, definizioneNumero, definizioneRiquadro, formaBlocco, MASSIMO_WIDGET, type Blocco, type VoceNumero } from "@/lib/cruscotto/blocchi";
import { allarga, puoAllargarsi, sposta, spostaSu, togli } from "@/lib/cruscotto/modificaBlocchi";
import { nomeMetrica } from "@/lib/dashboardBuilder/metricRegistry";
import { cn } from "@/lib/utils";

/** I dati si vedono ma non si toccano: niente clic né tabulazione dentro un riquadro che si sta spostando. */
const FERMO = { inert: "" } as Record<string, string>;

/** I riquadri a metà che non ne hanno un altro accanto: nella griglia lascerebbero un buco. */
function senzaCompagno(blocchi: readonly Blocco[]): Set<string> {
  const soli = new Set<string>();
  let aperto: string | null = null;
  for (const b of blocchi) {
    if (formaBlocco(b).largo) { if (aperto) soli.add(aperto); aperto = null; } else aperto = aperto ? null : b.id;
  }
  if (aperto) soli.add(aperto);
  return soli;
}

function nomeDi(blocchi: readonly Blocco[], id: string): string {
  const b = blocchi.find((x) => x.id === id);
  if (b) return nomeBlocco(b);
  const voce = blocchi.flatMap((x) => (x.tipo === "numeri" ? x.voci : [])).find((v) => v.id === id);
  return voce ? nomeVoce(voce) : "";
}

function Comando({ nome, icona: Icona, onClick, disabled }: { nome: string; icona: LucideIcon; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button" aria-label={nome} title={nome} disabled={disabled} onClick={onClick}
      className="tap-compact inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"
    >
      <Icona aria-hidden="true" className="h-4 w-4" />
    </button>
  );
}

const nomeVoce = (v: VoceNumero) => ("widget" in v ? v.widget.config?.title || nomeMetrica(v.widget.config?.metric) : definizioneNumero(v.area, v.numero)?.nome ?? "");

// ───────────────────────── Trascinare ─────────────────────────

type Fila = "riquadri" | "numeri";
/** Un riquadro si lascia fra i riquadri, un numero fra i numeri. Gli altri restano fermi: si illumina solo il posto. */
const nellaSuaFila: CollisionDetection = (x) => {
  const fila = x.active.data.current?.fila;
  const giusti = { ...x, droppableContainers: x.droppableContainers.filter((d) => d.data.current?.fila === fila) };
  const sotto = pointerWithin(giusti);
  return sotto.length > 0 ? sotto : closestCenter(giusti);
};
function useTrascinabile(id: string, fila: Fila) {
  const { setNodeRef: prendi, setActivatorNodeRef: afferra, listeners, isDragging } = useDraggable({ id, data: { fila } });
  const { setNodeRef: posa, isOver, active } = useDroppable({ id, data: { fila } });
  const stato = cn(isDragging && "opacity-40", isOver && !isDragging && active?.data.current?.fila === fila && "ring-2 ring-orange-500 ring-offset-2");
  return { prendi, afferra, listeners, posa, stato };
}

/** Dalla tastiera ci sono le frecce accanto: la maniglia è solo per mouse e dito. */
function Maniglia({ afferra, listeners }: Pick<ReturnType<typeof useTrascinabile>, "afferra" | "listeners">) {
  const t = useT();
  return (
    <span ref={afferra} {...listeners} aria-hidden="true" title={t("Trascina")} className="tap-compact inline-flex h-7 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing">
      <GripVertical className="h-4 w-4" />
    </span>
  );
}

function nomeBlocco(b: Blocco): string {
  if (b.tipo === "area") return definizioneRiquadro(b.area, b.riquadro)?.nome ?? "";
  if (b.tipo === "widget") return b.widget.config?.title || nomeMetrica(b.widget.config?.metric);
  return b.titolo || "In sintesi";
}

function NumeroInModifica({ voce: v, primo, ultimo, aree, cambia }: {
  voce: VoceNumero; primo: boolean; ultimo: boolean; aree: AreePronte;
  cambia: (mossa: (blocchi: readonly Blocco[]) => Blocco[]) => void;
}) {
  const t = useT();
  const { posa, prendi, stato, afferra, listeners } = useTrascinabile(v.id, "numeri");
  return (
    <div ref={posa} className={cn("min-w-0 rounded-xl", stato)}>
      <div ref={prendi} className="flex h-full flex-col">
        <div {...FERMO} className="flex-1 [&>*]:h-full"><FasciaNumeri><NumeroVivo voce={v} aree={aree} /></FasciaNumeri></div>
        <div role="group" aria-label={t(nomeVoce(v))} className="flex items-center">
          <Maniglia afferra={afferra} listeners={listeners} />
          <Comando nome={t("Sposta a sinistra")} icona={ArrowLeft} disabled={primo} onClick={() => cambia((x) => sposta(x, v.id, -1))} />
          <Comando nome={t("Sposta a destra")} icona={ArrowRight} disabled={ultimo} onClick={() => cambia((x) => sposta(x, v.id, 1))} />
          <span className="flex-1" />
          <Comando nome={t("Togli")} icona={X} onClick={() => cambia((x) => togli(x, v.id))} />
        </div>
      </div>
    </div>
  );
}

function InModifica({ blocco: b, solo, primo, ultimo, aree, cambia }: {
  /** Resta senza compagno: prende la riga, come nella pagina. */
  blocco: Blocco; solo: boolean; primo: boolean; ultimo: boolean; aree: AreePronte;
  cambia: (mossa: (blocchi: readonly Blocco[]) => Blocco[]) => void;
}) {
  const t = useT();
  const nome = t(nomeBlocco(b));
  const largo = !!formaBlocco(b).largo;
  const vuoto = b.tipo === "area" && !aree.inArrivo(b.area) && !presente(aree.pronte[b.area]?.pannelli[b.riquadro]);
  const { posa, prendi, stato, afferra, listeners } = useTrascinabile(b.id, "riquadri");
  return (
    <section ref={posa} aria-label={nome} className={cn("eic-motion-enter min-w-0 rounded-xl border border-dashed border-foreground/25 p-1.5", (largo || solo) && "xl:col-span-2", stato)}>
      <div ref={prendi} className="flex items-center gap-0.5 pb-1">
        <Maniglia afferra={afferra} listeners={listeners} />
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold text-muted-foreground">{nome}</h2>
        <Comando nome={t("Sposta prima")} icona={ArrowUp} disabled={primo} onClick={() => cambia((x) => sposta(x, b.id, -1))} />
        <Comando nome={t("Sposta dopo")} icona={ArrowDown} disabled={ultimo} onClick={() => cambia((x) => sposta(x, b.id, 1))} />
        {puoAllargarsi(b) && <Comando nome={largo ? t("Metti a metà") : t("Metti a tutta riga")} icona={largo ? Minimize2 : Maximize2} onClick={() => cambia((x) => allarga(x, b.id))} />}
        <Comando nome={t("Togli")} icona={X} onClick={() => cambia((x) => togli(x, b.id))} />
      </div>
      {b.tipo === "numeri" ? (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
          {b.voci.map((v, i) => <NumeroInModifica key={v.id} voce={v} primo={i === 0} ultimo={i === b.voci.length - 1} aree={aree} cambia={cambia} />)}
        </div>
      ) : (
        // Tutti alti uguali: spostandoli la pagina non balla, e se ne vedono di più insieme.
        <div {...FERMO} className="group h-56 overflow-hidden rounded-xl [mask-image:linear-gradient(to_bottom,black_75%,transparent)]">
          {!vuoto && <BloccoVivo blocco={b} aree={aree} />}
          <p className={cn("h-full items-center justify-center px-6 text-center text-sm text-muted-foreground", vuoto ? "flex" : "hidden group-has-[[data-visto]:empty]:flex")}>{t("Adesso non ha niente da mostrare: compare quando serve.")}</p>
        </div>
      )}
    </section>
  );
}

/** Chi la vede. `role:…` viene da una dashboard data a un ruolo: si conserva, non si sceglie da qui. */
export type Ambito = AmbitoScheda | `role:${string}`;
const AMBITI: ReadonlyArray<{ id: Ambito; nome: string }> = [{ id: "personal", nome: "Solo per me" }, { id: "company", nome: "Per tutta l'azienda" }];

/** Chi vede quello che si salva: lo decide solo chi amministra. */
export function ChiLaVede<A extends Ambito>({ ambito, partenza, scegli }: { ambito: A; partenza?: A; scegli: (a: A) => void }) {
  const t = useT();
  const voci = partenza?.startsWith("role:") ? [...AMBITI, { id: partenza, nome: "A chi ha un certo ruolo" }] : AMBITI;
  return (
    <div role="group" aria-label={t("Chi la vede")} className="flex items-center gap-1">
      <span aria-hidden="true" className="text-xs text-muted-foreground lg:max-xl:hidden">{t("Chi la vede")}</span>
      {voci.map((a) => <Button key={a.id} type="button" size="sm" variant={ambito === a.id ? "scelta" : "ghost"} aria-pressed={ambito === a.id} onClick={() => scegli(a.id as A)}>{t(a.nome)}</Button>)}
    </div>
  );
}

/** La bozza con la sua storia: ogni mossa si annulla e si ripete, coi pulsanti o con Ctrl/⌘ Z. */
function useBozza(partenza: Blocco[]) {
  const [{ passate, ora, future }, setStoria] = useState({ passate: [] as Blocco[][], ora: partenza, future: [] as Blocco[][] });
  const mosse = useMemo(() => ({
    metti: (nuova: Blocco[]) => setStoria((s) => (JSON.stringify(nuova) === JSON.stringify(s.ora) ? s : { passate: [...s.passate, s.ora], ora: nuova, future: [] })),
    annulla: () => setStoria((s) => (s.passate.length === 0 ? s : { passate: s.passate.slice(0, -1), ora: s.passate[s.passate.length - 1], future: [s.ora, ...s.future] })),
    ripeti: () => setStoria((s) => (s.future.length === 0 ? s : { passate: [...s.passate, s.ora], ora: s.future[0], future: s.future.slice(1) })),
  }), []);
  useEffect(() => {
    const premuto = (e: KeyboardEvent) => {
      // Dentro un campo l'annulla è quello del testo.
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || (e.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable]")) return;
      e.preventDefault();
      if (e.shiftKey) mosse.ripeti(); else mosse.annulla();
    };
    window.addEventListener("keydown", premuto);
    return () => window.removeEventListener("keydown", premuto);
  }, [mosse]);
  return { bozza: ora, puoAnnullare: passate.length > 0, puoRipetere: future.length > 0, ...mosse };
}

export function Modifica({ nome: nomePrima, conNome, blocchi, ambito: ambitoPrima, proprie, salva, ripristina, chiudi }: {
  nome: string;
  /** Una dashboard creata si può rinominare; le quattro del Cruscotto no. */
  conNome?: boolean;
  blocchi: readonly Blocco[];
  ambito: Ambito;
  proprie?: AreePronte["pronte"];
  salva: (cosa: { nome: string; ambito: Ambito; blocchi: Blocco[] }) => Promise<unknown>;
  /** Solo dove c'è una versione di partenza a cui tornare. */
  ripristina?: (ambito: Ambito) => Promise<unknown>;
  chiudi: () => void;
}): ReactNode {
  const t = useT();
  const { isAdmin } = usePermissions();
  // Com'era all'apertura: una rilettura in sottofondo non deve cambiare la bozza sotto le mani.
  const [prima] = useState(() => [...blocchi]);
  const { bozza, metti, annulla, ripeti, puoAnnullare, puoRipetere } = useBozza(prima);
  const [nome, setNome] = useState(nomePrima);
  const [ambito, setAmbito] = useState(ambitoPrima);
  const [aggiungi, setAggiungi] = useState(prima.length === 0);
  const [guardata, setGuardata] = useState<VoceDaAggiungere | null>(null);
  const inMostra = useMemo(() => (aggiungi && guardata ? [guardata.mostra] : []), [aggiungi, guardata]);
  const [preso, setPreso] = useState<string | null>(null);
  const sensori = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [inCorso, setInCorso] = useState(false);
  const soli = senzaCompagno(bozza);
  const cambiata = nome.trim() !== nomePrima || ambito !== ambitoPrima || JSON.stringify(bozza) !== JSON.stringify(prima);
  const [lasciare, setLasciare] = useState(false);
  useSettingsDraftGuard(cambiata && !inCorso);
  useConfermaIndietro();

  const cambia = (nuova: Blocco[]) => {
    if (contaWidget(nuova) > MASSIMO_WIDGET && nuova.length >= bozza.length) toast.error(t("Questa dashboard è piena: togli qualcosa prima di aggiungere altro."));
    else metti(nuova);
  };
  const esegui = async (azione: () => Promise<unknown>, fatto: string) => {
    setInCorso(true);
    try {
      await azione();
      toast.success(fatto);
      chiudi();
    } catch {
      setInCorso(false);
      toast.error(t("Non salvata: riprova."));
    }
  };

  return (
    <div className="space-y-3">
      <div className="eic-barra-fissa">
        <div role="toolbar" aria-label={t("Modifica")} className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2">
          {conNome
            ? <Input aria-label={t("Nome")} value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} className="h-8 w-56 font-semibold" />
            : <p className="px-1.5 text-sm font-bold">{t("Modifica «{nome}»", { nome: nomePrima })}</p>}
          <Button type="button" size="sm" variant="outline" onClick={() => setAggiungi(true)}><Plus aria-hidden="true" className="h-4 w-4" />{t("Aggiungi")}</Button>
          <div className="flex items-center">
            <Comando nome={t("Annulla l'ultima mossa")} icona={Undo2} disabled={!puoAnnullare} onClick={annulla} />
            <Comando nome={t("Ripeti la mossa")} icona={Redo2} disabled={!puoRipetere} onClick={ripeti} />
          </div>
          {ripristina && (
            <Button type="button" size="sm" variant="ghost" disabled={inCorso} onClick={() => void esegui(() => ripristina(ambito), t("Tornata com'era all'inizio."))}>
              <RotateCcw aria-hidden="true" className="h-4 w-4" />{t("Torna ai predefiniti")}
            </Button>
          )}
          <span className="flex-1" />
          <span role="status" className="text-xs font-semibold text-orange-700 empty:hidden dark:text-orange-300">{cambiata && !inCorso && t("Modifiche da salvare")}</span>
          {/* Sul tablet va su una riga sua: «Esci» e «Salva» restano sempre accanto. */}
          {isAdmin && <div className="max-lg:order-last max-lg:w-full"><ChiLaVede ambito={ambito} partenza={ambitoPrima} scegli={setAmbito} /></div>}
          <Button type="button" size="sm" variant="ghost" onClick={() => { if (cambiata) setLasciare(true); else chiudi(); }}>{t("Esci")}</Button>
          <Button type="button" size="sm" disabled={inCorso || !cambiata || !nome.trim()} onClick={() => void esegui(() => salva({ nome: nome.trim(), ambito, blocchi: bozza }), t("Dashboard salvata."))}>
            {inCorso && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}{t("Salva")}
          </Button>
        </div>
      </div>
      <AreeInUso blocchi={bozza} inMostra={inMostra} proprie={proprie}>
        {(aree) => (
          <>
            {bozza.length === 0
              ? <PaginaVuota icona={Plus} azione={<Button type="button" size="sm" variant="outline" onClick={() => setAggiungi(true)}>{t("Aggiungi")}</Button>}>{t("Scegli i numeri e i riquadri da mettere qui.")}</PaginaVuota>
              : (
                <DndContext
                  sensors={sensori} collisionDetection={nellaSuaFila}
                  onDragStart={({ active }) => setPreso(String(active.id))}
                  onDragCancel={() => setPreso(null)}
                  onDragEnd={({ active, over }) => { setPreso(null); if (over) cambia(spostaSu(bozza, String(active.id), String(over.id))); }}
                >
                  <div className="grid items-start gap-3 xl:grid-cols-2">
                    {bozza.map((b, i) => <InModifica key={b.id} blocco={b} solo={soli.has(b.id)} primo={i === 0} ultimo={i === bozza.length - 1} aree={aree} cambia={(mossa) => cambia(mossa(bozza))} />)}
                  </div>
                  <DragOverlay dropAnimation={null}>
                    {preso && <span className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-3 py-2 text-sm font-semibold shadow-lg"><GripVertical aria-hidden="true" className="h-4 w-4" />{t(nomeDi(bozza, preso))}</span>}
                  </DragOverlay>
                </DndContext>
              )}
            <AggiungiRiquadro aperto={aggiungi} chiudi={() => { setAggiungi(false); setGuardata(null); }} blocchi={bozza} cambia={cambia} aree={aree} guardata={guardata} guarda={setGuardata} />
          </>
        )}
      </AreeInUso>
      <AlertDialog open={lasciare} onOpenChange={setLasciare}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Uscire senza salvare?")}</AlertDialogTitle>
            <AlertDialogDescription>{t("Hai modifiche non salvate.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Continua a modificare")}</AlertDialogCancel>
            <AlertDialogAction onClick={chiudi}>{t("Esci senza salvare")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

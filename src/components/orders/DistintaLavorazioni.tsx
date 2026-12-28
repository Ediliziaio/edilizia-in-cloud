import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { CercaSezione, FiltriSezione } from "./SezioneCommessa";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { durataDaDate, fineDaDurata } from "@/lib/orders/durataGantt";
// src/components/orders/DistintaLavorazioni.tsx
// Le lavorazioni in una tabella sola: ogni fase si apre sulle sue voci, tutto sulla stessa riga,
// e si cambia cliccando sul dato. Per i cantieri con centinaia di voci.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type ReactNode } from "react";
import { Component } from "react";
import { Virtualizer, elementScroll, observeElementOffset, observeElementRect } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, CheckCircle2, ChevronDown, ChevronRight, ChevronsUpDown, Circle, ExternalLink, ListChecks, MoreHorizontal, Package, Pencil, Plus, Trash2, Truck, Users, X } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DialogAssegna, type Opzione } from "@/components/orders/AssegnazioniFasi";
import { RiordinaLavorazioni } from "./RiordinaLavorazioni";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StrisciaRiepilogo } from "./telefono/StrisciaRiepilogo";
import { SchedaVoce, DatiLavorazione } from "@/components/orders/SchedaVoce";
import type { DatiVoce } from "@/hooks/useSottofasi";
import type { DatiChiSottofasi } from "@/hooks/useChiSottofasi";
import { avanzamentoFasi } from "@/lib/orders/schedaCommessa";
import { andamentoLavori, type Andamento } from "@/lib/orders/andamentoLavori";
import type { ScelteAssegnazione } from "@/hooks/useAssegnaAlleFasi";
import { formatCurrency } from "@/lib/formatters";
import {
  contaFiltri, dateInFila, margineFase, dateSpostate, dateValide, FILTRI_DISTINTA, filtraDistinta, faseDiOggi, ordineSpostando, pianoInBlocco, righeDistinta, statoVoce,
  type EconomiaDistinta, type FaseDistinta, type FiltroDistinta, type RigaDistinta, type VoceDistinta,
} from "@/lib/orders/distintaLavorazioni";
import { conAliquota, saldoIva, type IvaCommessa } from "@/lib/orders/ivaCommessa";
import { percentualeDaQuantita, quantitaEseguita, type GiornoLavorativo, type Sottofase } from "@/lib/orders/sottofasi";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import { cn } from "@/lib/utils";
import { ColonnaFasi } from "./ColonnaFasi";
import { OfficeSelect } from "./OfficeSelect";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import type { ColonnaTabella } from "@/lib/tabelle/colonneTabella";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export interface ChiLavora {
  squadre: string[];
  persone: string[];
  ditte: string[];
  mezzi: string[];
  articoli: number;
}

export type FaseTabella = FaseDistinta & { start_date?: string | null; end_date?: string | null };

// Dal computer (24/12/2026) tutte le colonne ci sono sempre e ogni riga sta su una riga sola: se non bastano i pixel
// la tabella si trascina di lato, con la barra in cima come nelle Commesse, e la voce resta ferma a sinistra.
// Prima il nome della fase si spezzava su tre righe e date, consuntivo e chi lavora sparivano o finivano sotto.
// Le misure (in rem) stanno qui perché servono due volte: per le colonne e per la larghezza minima della tabella.
const COLONNE = "md:min-w-full md:grid-cols-[var(--colonne-distinta)]";
const MISURE_FISSE = { casella: 1.25, voce: 15, chi: 9.5, quantita: 5, stato: 5, dal: 4.25, al: 4.25, menu: 1.25 };
const MISURE_SOLDI: Record<string, number> = { imponibile: 5.5, previsto: 5.5, consuntivo: 5.5, margine: 5 };
/** Fra una colonna e l'altra 0,75 rem; ai lati della riga 0,625 per parte. */
const SPAZIO = 0.75;

/** Nella tendina delle fasi: un `Select` non accetta un valore vuoto. */
const TUTTE_LE_FASI = "_tutte";

const breve = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : "");
const quantita = (n: number | null, u: string | null) => (n === null ? "" : `${n.toLocaleString(intlCampo(), { maximumFractionDigits: 6 })}${u ? ` ${u}` : ""}`);

/** Una data che sembra testo: si clicca e si cambia. */
function CellaData({ valore, etichetta, modificabile, rossa, onSalva }: {
  valore: string | null | undefined; etichetta: string; modificabile: boolean; rossa?: boolean; onSalva: (v: string | null, e: FocusEvent<HTMLInputElement>) => void;
}) {
  const [aperta, setAperta] = useState(false);
  if (!modificabile) return <span className={cn("text-xs tabular-nums", valore ? "" : "text-muted-foreground/40")}>{breve(valore) || "—"}</span>;
  if (aperta) {
    return (
      <Input
        autoFocus type="date" defaultValue={valore ?? ""} aria-label={etichetta}
        className="relative z-10 h-6 w-[7.5rem] px-1 text-xs"
        onBlur={(e) => {
          setAperta(false);
          // Una data scritta a metà risulta vuota: non deve cancellare quella salvata.
          if (e.target.validity.badInput) return;
          const v = e.target.value || null;
          if (v !== (valore ?? null)) onSalva(v, e);
        }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") setAperta(false); }}
      />
    );
  }
  return (
    <button type="button" aria-label={etichetta} onClick={() => setAperta(true)}
      className={cn("block rounded text-left text-xs tabular-nums hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", rossa ? "font-medium text-rose-700" : valore ? "" : "text-muted-foreground/40")}>
      {breve(valore) || "—"}
    </button>
  );
}

/** Aggiornamento rapido: il totale fatto (quantità se la voce ne ha una, altrimenti %), salvato uscendo dal campo. */
function CampoRapido({ riga: r, onAvanza }: { riga: RigaDistinta; onAvanza: Props["onAvanza"] }) {
  const t = useT();
  const misurabile = !!r.quantita && r.quantita > 0;
  const attuale = misurabile ? quantitaEseguita(r) ?? 0 : r.percentuale;
  const [valore, setValore] = useState(attuale ? String(attuale) : "");
  // Invio e uscita dal campo salvano entrambi: lo stesso numero una volta sola.
  const salvato = useRef<number>(attuale);
  const salva = () => {
    const n = Number(valore.replace(",", "."));
    if (valore.trim() === "" || !Number.isFinite(n) || n < 0 || n === salvato.current) return;
    salvato.current = n;
    if (misurabile) onAvanza(r.sottofaseId!, { percentuale: percentualeDaQuantita(n, r.quantita) ?? 0, quantita_fatta: n });
    else onAvanza(r.sottofaseId!, { percentuale: Math.min(100, Math.round(n)), quantita_fatta: null });
  };
  return (
    <input type="text" inputMode="decimal" data-rapido value={valore} onChange={(e) => setValore(e.target.value)} onBlur={salva}
      placeholder={misurabile ? r.unita ?? t("q.tà") : "%"} aria-label={`${r.descrizione}: ${misurabile ? t("fatti su {quantita}", { quantita: r.quantita ?? "" }) : t("percentuale")}`}
      title={misurabile ? t("Fatti su {quantita}", { quantita: `${r.quantita?.toLocaleString(intlCampo())}${r.unita ? ` ${r.unita}` : ""}` }) : t("Percentuale fatta")}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        salva();
        const campi = [...document.querySelectorAll<HTMLInputElement>("input[data-rapido]")];
        const dopo = campi[campi.indexOf(e.currentTarget) + 1];
        if (dopo) { dopo.focus(); dopo.select(); dopo.scrollIntoView({ block: "nearest" }); }
      }}
      className="h-6 w-full rounded border border-sky-300 bg-background px-1 text-right text-[11px] tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500" />
  );
}

const dataBreve = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * La barra dello stato avanzamento lavori, nello spazio libero della striscia dei numeri:
 * quanto è fatto, e la tacca di oggi fra la prima data d'inizio e l'ultima di fine delle fasi.
 */
export function BarraAndamento({ a, sintesi = false }: { a: Andamento; sintesi?: boolean }) {
  const t = useT();
  const ritardo = a.stato === "in_ritardo";
  const colore = a.fatto >= 100 ? "bg-emerald-500" : ritardo ? "bg-amber-500" : "bg-sky-600";
  const testo = a.stato === "in_ritardo" ? t("in ritardo di {punti} punti", { punti: a.punti })
    : a.stato === "in_anticipo" ? t("in anticipo di {punti} punti", { punti: a.punti })
    : a.fatto >= 100 ? t("lavori finiti") : a.stato === "in_linea" ? t("in linea coi tempi") : t("senza date sulle fasi");
  return (
    <div className={cn("min-w-0", !sintesi && "flex-1 basis-56 self-center")} data-testid="barra-andamento">
      <div className={cn("mb-1 flex flex-wrap items-baseline justify-between gap-x-2 text-xs", sintesi && "leading-4")}>
        {/* In sintesi la scritta «Avanzamento» sta già, per chi legge lo schermo a voce, nella voce dell'elenco. */}
        <span className={sintesi ? undefined : "text-muted-foreground"} aria-hidden={sintesi || undefined}>
          {sintesi ? <><span className="text-muted-foreground">{t("Avanzamento")}</span> <span className="text-sm font-semibold tabular-nums text-primary">{a.fatto}%</span></> : t("Stato avanzamento lavori")}
        </span>
        <span className={cn("font-medium", ritardo ? "text-amber-800 dark:text-amber-200" : "text-muted-foreground")}>
          {!sintesi && <><span className="font-semibold tabular-nums text-foreground">{a.fatto}%</span> · </>}{testo}
        </span>
      </div>
      <div className={cn("relative rounded-full bg-muted", sintesi ? "h-1.5" : "h-2.5")} role="progressbar" aria-label={t("Stato avanzamento lavori")} aria-valuenow={a.fatto} aria-valuemin={0} aria-valuemax={100}
        aria-valuetext={`${t("{percentuale}% fatto", { percentuale: a.fatto })}${a.tempo !== null ? `, ${t("{percentuale}% del tempo trascorso", { percentuale: a.tempo })}` : ""}, ${testo}`}>
        <div className={cn("h-full rounded-full transition-all", colore)} style={{ width: `${a.fatto}%` }} />
        {a.tempo !== null && a.fatto < 100 && (
          <div className={cn("absolute -top-1 w-0.5 -translate-x-1/2 rounded bg-slate-900 dark:bg-slate-100", sintesi ? "h-3.5" : "h-[18px]")} style={{ left: `${a.tempo}%` }}
            title={t("Oggi: è passato il {percentuale}% del tempo previsto", { percentuale: a.tempo })} aria-hidden="true" />
        )}
      </div>
      {a.inizio && a.fine && (
        <div className="mt-0.5 flex justify-between text-[10px] tabular-nums text-muted-foreground">
          <span>{dataBreve(a.inizio)}</span>
          {a.tempo !== null && a.fatto < 100 && <span className={cn(a.tempo >= 100 && "font-medium text-amber-800")}>{a.tempo >= 100 ? t("fine prevista superata") : t("oggi {percentuale}% del tempo", { percentuale: a.tempo })}</span>}
          <span>{dataBreve(a.fine)}</span>
        </div>
      )}
    </div>
  );
}

function Stat({ etichetta, children, nota }: { etichetta: string; children: ReactNode; nota?: ReactNode }) {
  return <Dato className="max-md:hidden" nome={etichetta} valore={children} nota={nota} />;
}

interface Props {
  onScheda?:import("./SchedaVoce").SalvaScheda;
  /** Per leggere i rapportini della voce nel popup. */
  orderId?: string;
  fasi: ReadonlyArray<FaseTabella>;
  sottofasiDi: ReadonlyMap<string, ReadonlyArray<Sottofase>>;
  voci: ReadonlyArray<VoceDistinta>;
  /** Venduto, previsto e consuntivo si leggono dalla fase: tengono conto di sconti, ditte e acquisti. */
  economiaDi?: ReadonlyMap<string, EconomiaDistinta>;
  /** Costi della commessa che non stanno in una sola fase, come le ore di un rapportino su più fasi. */
  consuntivoSenzaFase?: number;
  /** Chi fa ogni sottofase (persone, squadre, ditte); senza la tabella nel database non si mostra. */
  chiSottofasi?: DatiChiSottofasi;
  onAggiungiChi?: (sottofaseIds: string[], chi: { persona?: string; ditta?: string }) => void;
  onTogliChi?: (id: string) => void;
  /** Una sottofase da aprire nel popup (arriva dal popup della fase); poi si avvisa che è aperta. */
  apriSottofase?: string | null;
  onSottofaseAperta?: () => void;
  /** Apre l'elenco dei costi da mettere su una fase. */
  onCostiSenzaFase?: () => void;
  /** Il conto dell'IVA della commessa: aliquota, debito, credito e reverse charge. */
  iva?: IvaCommessa | null;
  chiDi: ReadonlyMap<string, ChiLavora>;
  squadre: ReadonlyArray<Opzione>;
  persone: ReadonlyArray<Opzione>;
  ditte: ReadonlyArray<Opzione>;
  puoSquadre: boolean;
  vedeVenduto: boolean;
  vedeCosti: boolean;
  /** Il margine è un permesso a sé: non basta vedere venduto e costi. */
  vedeMargini: boolean;
  puoModificare: boolean;
  oggi: string;
  onAssegna: (scelte: ScelteAssegnazione, fatto: () => void) => void;
  assegnaInCorso: boolean;
  onSegna: (id: string, fatta: boolean) => void;
  /** Una scrittura sola per tante righe: con centinaia di voci non si manda una richiesta per riga. */
  onSegnaTutte: (ids: string[], fatta: boolean) => void;
  onAvanza: (id: string, avanzamento: { percentuale: number; quantita_fatta: number | null }) => void;
  onPianifica: (id: string, piano: { data_inizio: string | null; data_fine: string | null; giorni: number | null }) => void;
  onPianificaTutte: (passi: Array<{ id: string; data_inizio: string | null; data_fine: string | null; giorni: number | null }>) => void;
  onDateFase: (id: string, date: { start_date: string | null; end_date: string | null }) => void;
  onDalleVoci: (faseId: string) => void;
  onAggiungi: (faseId: string, nome: string) => void;
  /** Un elenco incollato, una sottofase per riga. */
  onAggiungiTante?: (faseId: string, nomi: string[]) => void;
  /** Più sottofasi insieme, ognuna col suo punto: l'avanzamento in blocco e il suo «Annulla». */
  onAvanzaTante?: (passi: Array<{ id: string; percentuale: number; quantita_fatta: number | null }>) => void;
  onSalvaVoce?: (riga: RigaDistinta, dati: DatiVoce) => void | Promise<void>;
  onRisorse?: (id: string, persone: number | null) => void;
  onParallelo?: (id: string, insieme: boolean) => void;
  onRinomina: (id: string, nome: string) => void;
  onElimina: (id: string) => void;
  /** Elimina la fase con i controlli del gestionale, dopo la conferma. */
  onEliminaFasi?: (ids: string[]) => Promise<unknown>;
  onEliminaFase?: (id: string) => Promise<unknown>;
  onRiordinaFasi?: (ids: string[]) => void;
  riordinoInCorso?: boolean;
  onRiordina: (ids: string[]) => void;
  /** I giorni di lavoro del cantiere, per mettere le righe in fila. */
  lavorativo?: GiornoLavorativo;
  /** Materiali, mezzi, costi e note restano nella scheda della fase. */
  onApriScheda: (faseId: string) => void;
  onOrganizza?: (ids: string[], assegna: boolean) => void;
  soloOrganizza?: boolean;
  renderOrganizza?: (scheda: (id: string, onChiudi: () => void, parte?: "chi") => ReactNode) => ReactNode;
}

type Elemento =
  | { tipo: "fase"; key: string; fase: FaseTabella; righe: RigaDistinta[] }
  | { tipo: "riga"; key: string; riga: RigaDistinta }
  | { tipo: "nuova"; key: string; faseId: string }
  | { tipo: "aggiungi"; key: string; faseId: string }
  | { tipo: "finite"; key: string; quante: number };

export function DistintaLavorazioni({
  orderId, fasi, sottofasiDi, voci, economiaDi, consuntivoSenzaFase = 0, onCostiSenzaFase, apriSottofase, onSottofaseAperta, chiSottofasi, onAggiungiChi, onTogliChi, iva, chiDi, squadre, persone, ditte, puoSquadre, vedeVenduto, vedeCosti, vedeMargini, puoModificare, oggi,
  onScheda, onAssegna, assegnaInCorso, onSegna, onSegnaTutte, onAvanza, onPianifica, onPianificaTutte, onDateFase, onDalleVoci, onAggiungi, onAggiungiTante, onAvanzaTante, onSalvaVoce, onRisorse, onParallelo, onRinomina, onElimina, onEliminaFasi, onEliminaFase, onRiordina, onRiordinaFasi, riordinoInCorso = false, lavorativo, onApriScheda, onOrganizza, renderOrganizza, soloOrganizza,
}: Props) {
  const tr = useT();
  const formaSoldi = useMemo<ColonnaTabella[]>(() => [
    ...(vedeVenduto ? [{ chiave: "imponibile", etichetta: tr("Imponibile") }] : []),
    ...(vedeCosti ? [{ chiave: "previsto", etichetta: tr("Previsto") }, { chiave: "consuntivo", etichetta: tr("Consuntivo") }] : []),
    ...(vedeVenduto && vedeCosti && vedeMargini ? [{ chiave: "margine", etichetta: tr("Margine") }] : []),
  ], [vedeVenduto, vedeCosti, vedeMargini, tr]);
  const sceltaSoldi = useColonneTabella("lavorazioni_soldi", formaSoldi);
  const soldi = sceltaSoldi.colonne.map((c) => c.chiave);
  const { voce: larghezzaVoce, casella, menu, ...inMezzo } = MISURE_FISSE;
  const mezzo = [...Object.values(inMezzo), ...soldi.map((k) => MISURE_SOLDI[k])];
  const stileColonne = {
    "--colonne-distinta": `${casella}rem minmax(${larghezzaVoce}rem, 1fr) ${[...mezzo, menu].map((n) => `${n}rem`).join(" ")}`,
    "--larghezza-distinta": `${casella + larghezzaVoce + menu + 1.25 + mezzo.reduce((t, n) => t + n, 0) + SPAZIO * (mezzo.length + 2)}rem`,
  } as CSSProperties;
  // Si parte dalla prima fase ancora da finire: con decine di voci, una fase alla volta.
  // Le sottofasi arrivano dopo le fasi: la scelta si fa una volta sola, quando ci sono, e mai sopra quella di chi guarda.
  // Da telefono no: lì non c'è né colonna né tendina per tornare a tutte.
  const telefono = useIsMobile();
  const [faseId, setFaseId] = useState<string | null>(null);
  const [partenzaDecisa, setPartenzaDecisa] = useState(false);
  const quanteSottofasi = fasi.reduce((n, f) => n + (sottofasiDi.get(f.id)?.length ?? 0), 0);
  if (!partenzaDecisa && quanteSottofasi > 0) {
    setPartenzaDecisa(true);
    if (!telefono && quanteSottofasi > 30) setFaseId((fasi.find((f) => f.status === "in_corso") ?? fasi.find((f) => Number(f.percentuale) < 100) ?? fasi[0])?.id ?? null);
  }
  const [filtro, setFiltro] = useState<FiltroDistinta>("tutte");
  const [testo, setTesto] = useState("");
  const [conIva, setConIva] = useState(false);
  const [aperta, setAperta] = useState<string | null>(null);
  const [aperte, setAperte] = useState<ReadonlySet<string>>(() => {
    // Sul telefono si apre solo la fase di oggi: tre fasi aperte erano tre schermate prima di vedere le altre.
    if (telefono) { const id = faseDiOggi(fasi, oggi); return new Set(id ? [id] : []); }
    return new Set(fasi.filter((f) => f.status === "in_corso").slice(0, 3).map((f) => f.id));
  });
  // Solo sul telefono: le caselle compaiono quando servono, le fasi finite e gli importi si aprono con un tocco.
  const [scegliendo, setScegliendo] = useState(false);
  const [riordina, setRiordina] = useState(false);
  const [finiteAperte, setFiniteAperte] = useState(false);
  const [numeriAperti, setNumeriAperti] = useState(false);
  const [scelteRighe, setScelteRighe] = useState<ReadonlySet<string>>(new Set());
  const [scelteFasi, setScelteFasi] = useState<ReadonlySet<string>>(new Set());
  const [inModifica, setInModifica] = useState<{ id: string; testo: string } | null>(null);
  const [nuovaIn, setNuovaIn] = useState<string | null>(null);
  const campoNuova = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!nuovaIn) return undefined;
    // Dopo la chiusura del menu e dopo che la riga è entrata nell'elenco.
    const timer = window.setTimeout(() => campoNuova.current?.focus(), 80);
    return () => window.clearTimeout(timer);
  }, [nuovaIn]);
  const [nuova, setNuova] = useState("");
  const [daEliminare, setDaEliminare] = useState<RigaDistinta | null>(null);
  const [blocco, setBlocco] = useState<FaseTabella[]>([]);
  const [faseDaEliminare, setFaseDaEliminare] = useState<FaseTabella | null>(null);
  const [eliminandoFase, setEliminandoFase] = useState(false);
  const [divisione, setDivisione] = useState<string | null>(null);
  const [assegnaA, setAssegnaA] = useState<string[] | null>(null);
  const apriVoce = (id: string) => onOrganizza ? onOrganizza([id], false) : setAperta(id);
  const apriAssegnazione = (ids: string[]) => onOrganizza ? onOrganizza(ids, true) : setAssegnaA(ids);
  const [bloccoInizio, setBloccoInizio] = useState("");
  const [bloccoFine, setBloccoFine] = useState("");
  const [bloccoGiorni, setBloccoGiorni] = useState("");
  const [bloccoSposta, setBloccoSposta] = useState("");
  const [bloccoPct, setBloccoPct] = useState("");
  // Aggiornamento rapido: un campo per riga, Invio passa alla dopo.
  const [rapido, setRapido] = useState(false);

  const tutte = useMemo(() => righeDistinta(fasi, sottofasiDi, voci), [fasi, sottofasiDi, voci]);
  const dellaScelta = useMemo(() => (faseId ? tutte.filter((r) => r.faseId === faseId) : tutte), [tutte, faseId]);
  const conti = useMemo(() => contaFiltri(dellaScelta, oggi), [dellaScelta, oggi]);
  const filtriDistinta = FILTRI_DISTINTA.filter((f) => (!f.soloCosti || vedeCosti) && (f.value === "tutte" || conti[f.value] > 0 || filtro === f.value));
  const righe = useMemo(() => filtraDistinta(dellaScelta, { testo, filtro, oggi }), [dellaScelta, testo, filtro, oggi]);
  const filtrando = !!testo.trim() || filtro !== "tutte";
  // Su computer le fasi stanno in una colonna di fianco (25/12/2026): coi computi da cento fasi la tendina non basta.
  const inTendina = useSottoLarghezza(1280);
  const conColonna = !inTendina && fasi.length > 1;
  // Il conteggio guarda tutte le fasi: cercando una voce si vede dov'è, anche se è aperta un'altra fase.
  const trovateDi = useMemo(() => {
    if (!conColonna || !filtrando) return null;
    const conta = new Map<string, number>();
    for (const r of filtraDistinta(tutte, { testo, filtro, oggi })) conta.set(r.faseId, (conta.get(r.faseId) ?? 0) + 1);
    return conta;
  }, [conColonna, filtrando, tutte, testo, filtro, oggi]);
  const altrove = faseId && trovateDi ? [...trovateDi.values()].reduce((n, x) => n + x, 0) : 0;

  // Numeri di tutta la commessa.
  const economia = useMemo(() => fasi.reduce((t, f) => {
    const e = economiaDi?.get(f.id);
    return { venduto: t.venduto + (e?.venduto ?? 0), previsto: t.previsto + (e?.costoPrevisto ?? 0), consuntivo: t.consuntivo + (e?.costoConsuntivo ?? 0),
      senzaCosto: t.senzaCosto + (e?.costoIncompleto ? e.vociSenzaCosto ?? 0 : 0) };
  }, { venduto: 0, previsto: 0, consuntivo: 0, senzaCosto: 0 }), [fasi, economiaDi]);
  const sommaVoci = useMemo(() => tutte.reduce((s, r) => s + (r.venduto ?? 0), 0), [tutte]);
  const vendutoFasi = economia.venduto || sommaVoci;
  // Senza un venduto sulle fasi vale il contratto: zero sarebbe un numero falso.
  const venduto = iva?.valore_commessa || vendutoFasi;
  const daRipartire = iva ? Math.round((iva.valore_commessa - vendutoFasi) * 100) / 100 : 0;
  const aliquota = iva?.aliquota ?? 0;
  const conIvaTot = conAliquota(venduto, aliquota);
  // Lo stesso numero della testata della commessa: una commessa ha un avanzamento solo.
  const medio = avanzamentoFasi(fasi.map((f) => ({ status: f.status ?? "", percentuale: Number(f.percentuale) || 0 }))).avgPct;
  const avanzamento = medio === null ? null : Math.round(medio);
  const andamento = useMemo(() => (avanzamento === null ? null : andamentoLavori(avanzamento, fasi, oggi)), [avanzamento, fasi, oggi]);
  const daVersare = iva ? saldoIva(Math.max(iva.debito_previsto, iva.debito_fatturato), iva.credito_fatture + iva.credito_previsto_costi + iva.credito_previsto_ditte) : null;
  // Con voci senza costo il previsto è parziale: un margine calcolato su quello sarebbe falso.
  const margine = venduto > 0 && economia.previsto > 0 && !economia.senzaCosto ? Math.round(((venduto - economia.previsto) / venduto) * 100) : null;
  const importo = (n: number | null | undefined) => (n ? formatCurrency(conIva ? conAliquota(n, aliquota).totale : n) : "—");

  /** Sul telefono i tre numeri che si guardano ogni giorno; il resto si apre. */
  const striscia = [
    ...(vedeVenduto ? [{ id: "imponibile", nome: tr("Imponibile"), valore: formatCurrency(venduto) }] : []),
    ...(vedeCosti ? [
      { id: "previsto", nome: tr("Previsto"), valore: economia.previsto > 0 ? formatCurrency(economia.previsto) : "—" },
      { id: "consuntivo", nome: tr("Consuntivo"), valore: formatCurrency(economia.consuntivo) },
    ] : []),
  ];

  const elementi = useMemo(() => {
    const lista: Elemento[] = [];
    const finita = (f: FaseTabella) => f.status === "completata" || Number(f.percentuale) >= 100;
    // Sul telefono le fasi finite vanno in fondo, sotto una riga sola: in cima c'è quello che resta da fare.
    const raccolte = telefono && !faseId && !filtrando && fasi.some((f) => !finita(f)) ? fasi.filter(finita) : [];
    const ordinate: ReadonlyArray<FaseTabella | null> = raccolte.length > 0 ? [...fasi.filter((f) => !finita(f)), null, ...(finiteAperte ? raccolte : [])] : fasi;
    for (const f of ordinate) {
      if (!f) { lista.push({ tipo: "finite", key: "finite", quante: raccolte.length }); continue; }
      if (faseId && f.id !== faseId) continue;
      const dellaFase = righe.filter((r) => r.faseId === f.id);
      if (!faseId && filtrando && dellaFase.length === 0) continue;
      lista.push({ tipo: "fase", key: `f:${f.id}`, fase: f, righe: dellaFase });
      if (faseId || filtrando || aperte.has(f.id)) {
        for (const r of dellaFase) lista.push({ tipo: "riga", key: r.key, riga: r });
        if (nuovaIn === f.id) lista.push({ tipo: "nuova", key: `n:${f.id}`, faseId: f.id });
        else if ((puoModificare || telefono) && !filtrando) lista.push({ tipo: "aggiungi", key: `a:${f.id}`, faseId: f.id });
      }
    }
    return lista;
  }, [fasi, faseId, righe, filtrando, aperte, nuovaIn, puoModificare, telefono, finiteAperte]);

  // Il popup segue l'elenco visibile: con la voce aperta si passa a quella prima o dopo.
  const righeInElenco = useMemo(() => elementi.flatMap((e) => (e.tipo === "riga" ? [e.riga] : [])), [elementi]);
  const indiceAperta = righeInElenco.findIndex((x) => x.key === aperta);
  // Con un filtro attivo una voce appena segnata esce dall'elenco: il popup resta su di lei, e «dopo» è quella che ne ha preso il posto.
  const [ultimoIndice,ricordaIndice] = useState(0);
  if (indiceAperta >= 0 && indiceAperta !== ultimoIndice) ricordaIndice(indiceAperta);
  // Una sottofase scritta a mano, quando riceve i prezzi, diventa una riga con la sua voce: resta la stessa.
  const [sottofaseAperta,ricordaSottofase] = useState<string | null>(null);
  const rigaAperta = aperta ? tutte.find((x) => x.key === aperta) ?? tutte.find((x) => !!sottofaseAperta && x.sottofaseId === sottofaseAperta) ?? null : null;
  if (sottofaseAperta !== (rigaAperta?.sottofaseId ?? null)) ricordaSottofase(rigaAperta?.sottofaseId ?? null);
  // Nome di una persona, squadra o ditta, e chi fa ogni sottofase.
  const nomeDi = useMemo(() => new Map([...persone, ...squadre, ...ditte].map((o) => [o.id, o.nome])), [persone, squadre, ditte]);
  const chiDellaSottofase = (id: string | null) => (id && chiSottofasi?.disponibile ? (chiSottofasi.perSottofase.get(id) ?? []).map((c) => ({ id: c.id, nome: nomeDi.get(c.employee_id ?? c.external_team_id ?? "") ?? "—" })) : []);
  const [bloccoChi, setBloccoChi] = useState("");
  const scegliChi = (valore: string, ids: string[]) => {
    if (!valore || !onAggiungiChi || ids.length === 0) return;
    const [tipo, id] = valore.split(":");
    onAggiungiChi(ids, tipo === "p" ? { persona: id } : { ditta: id });
  };
  const nomiChi = (id: string) => { const c = chiDi.get(id); return c ? [...c.squadre, ...c.persone, ...c.ditte] : []; };

  const richiesta = apriSottofase ? tutte.find(x=>x.sottofaseId===apriSottofase)?.key : undefined;
  const [gestita,segnaGestita] = useState<string>();
  if(gestita!==richiesta){
    segnaGestita(richiesta);
    if(richiesta && !onOrganizza) setAperta(richiesta);
  }
  useEffect(()=>{
    if(!richiesta) return;
    onOrganizza?.([richiesta],false);
    onSottofaseAperta?.();
  },[richiesta,onOrganizza,onSottofaseAperta]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  // Lo stesso riquadro serve alla barra di trascinamento, che lo riceve quando c'è davvero.
  const [riquadro, setRiquadro] = useState<HTMLDivElement | null>(null);
  const collegaRiquadro = useCallback((e: HTMLDivElement | null) => { scrollRef.current = e; setRiquadro(e); }, []);
  const virtuale = elementi.length > 80;


  const inverti = (setter: typeof setScelteRighe, id: string) => setter((ora) => {
    const nuove = new Set(ora);
    if (nuove.has(id)) nuove.delete(id); else nuove.add(id);
    return nuove;
  });
  const azzeraScelte = () => { setScelteRighe(new Set()); setScelteFasi(new Set()); };
  const scegliFase = (id: string | null) => {
    azzeraScelte();
    setPartenzaDecisa(true);
    setFaseId(id);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };
  const apriChiudi = (id: string) => inverti(setAperte, id);
  const tutteAperte = fasi.length > 0 && fasi.every((f) => aperte.has(f.id));

  const righeScelte = useMemo(() => tutte.filter((r) => scelteRighe.has(r.key)), [tutte, scelteRighe]);
  const conSottofase = righeScelte.filter((r) => r.sottofaseId);
  const inSelezione = scelteRighe.size + scelteFasi.size > 0;
  const conCaselle = !telefono || scegliendo || inSelezione;
  const fineAzioneDate = () => { azzeraScelte(); setBloccoInizio(""); setBloccoFine(""); setBloccoGiorni(""); };

  // Dopo un'azione su tante righe, qualche secondo per tornare indietro.
  const conAnnulla = (testo: string, indietro: () => void) => toast.success(testo, { action: { label: tr("Annulla"), onClick: indietro }, duration: 8000 });
  const dateDiPrima = () => conSottofase.map((r) => ({ id: r.sottofaseId!, data_inizio: r.inizio, data_fine: r.fine, giorni: r.giorni }));
  const applicaDate = () => {
    if (!bloccoInizio && !bloccoFine) return;
    const { passi, incoerenti } = pianoInBlocco(conSottofase, bloccoInizio || null, bloccoFine || null);
    if (incoerenti.length > 0) { toast.error(tr(incoerenti.length === 1 ? "Su 1 riga la fine verrebbe prima dell'inizio: nessuna data salvata." : "Su {n} righe la fine verrebbe prima dell'inizio: nessuna data salvata.", { n: incoerenti.length })); return; }
    const prima = dateDiPrima();
    onPianificaTutte(passi);
    conAnnulla(tr(passi.length === 1 ? "Date su {n} riga" : "Date su {n} righe", { n: passi.length }), () => onPianificaTutte(prima));
    fineAzioneDate();
  };
  const spostaDate = () => {
    const n = Number(bloccoSposta);
    if (!Number.isInteger(n) || n === 0 || Math.abs(n) > 3650) { toast.error(tr("Scrivi di quanti giorni, anche negativo.")); return; }
    const passi = dateSpostate(conSottofase, n);
    if (passi.length === 0) { toast.error(tr("Nessuna riga con date da spostare: quelle fatte restano dove sono.")); return; }
    const prima = dateDiPrima();
    onPianificaTutte(passi);
    conAnnulla(tr(passi.length === 1 ? "{n} riga spostata di {giorni} giorni" : "{n} righe spostate di {giorni} giorni", { n: passi.length, giorni: n }), () => onPianificaTutte(prima));
    setBloccoSposta("");
    azzeraScelte();
  };
  const avanzaBlocco = () => {
    const p = Number(bloccoPct);
    if (!onAvanzaTante || !Number.isInteger(p) || p < 0 || p > 100) { toast.error(tr("Scrivi una percentuale da 0 a 100.")); return; }
    const righe = conSottofase.filter((r) => !r.fatta || p < 100);
    if (righe.length === 0) return;
    const prima = righe.map((r) => ({ id: r.sottofaseId!, percentuale: r.percentuale, quantita_fatta: r.quantitaFatta }));
    onAvanzaTante(righe.map((r) => ({ id: r.sottofaseId!, percentuale: p, quantita_fatta: r.quantita ? Math.round((r.quantita * p) / 100 * 1000) / 1000 : null })));
    conAnnulla(tr(righe.length === 1 ? "{n} riga al {percentuale}%" : "{n} righe al {percentuale}%", { n: righe.length, percentuale: p }), () => onAvanzaTante(prima));
    setBloccoPct("");
    azzeraScelte();
  };
  const mettiInFila = () => {
    const giorni = bloccoGiorni === "" ? null : Number(bloccoGiorni);
    if (giorni !== null && (!Number.isInteger(giorni) || giorni < 1 || giorni > 3650)) { toast.error(tr("Scrivi i giorni con un numero intero.")); return; }
    const { passi, senzaGiorni } = dateInFila(conSottofase, bloccoInizio || oggi, giorni, lavorativo ?? (() => true));
    if (senzaGiorni.length > 0) { toast.error(tr(senzaGiorni.length === 1 ? "1 riga non ha i giorni: scrivili qui." : "{n} righe non hanno i giorni: scrivili qui.", { n: senzaGiorni.length })); return; }
    if (passi.length === 0) { toast.error(tr("Nessuna riga da mettere in fila: quelle fatte restano dove sono.")); return; }
    const prima = dateDiPrima();
    onPianificaTutte(passi);
    conAnnulla(tr(passi.length === 1 ? "{n} riga messa in fila" : "{n} righe messe in fila", { n: passi.length }), () => onPianificaTutte(prima));
    fineAzioneDate();
  };
  const segnaBlocco = (fatta: boolean) => {
    const cambiano = conSottofase.filter((r) => r.fatta !== fatta);
    const ids = cambiano.map((r) => r.sottofaseId!);
    if (ids.length > 0) {
      // Indietro: ognuna torna al suo punto, non solo «da fare».
      const prima = cambiano.map((r) => ({ id: r.sottofaseId!, percentuale: r.percentuale, quantita_fatta: r.quantitaFatta }));
      onSegnaTutte(ids, fatta);
      conAnnulla(tr(ids.length === 1 ? (fatta ? "{n} riga segnate fatte" : "{n} riga da fare") : (fatta ? "{n} righe segnate fatte" : "{n} righe da fare"), { n: ids.length }), () => (onAvanzaTante ? onAvanzaTante(prima) : onSegnaTutte(ids, !fatta)));
    }
    azzeraScelte();
  };
  const salvaDataRiga = (r: RigaDistinta, campo: "inizio" | "fine", v: string | null) => {
    const inizio = campo === "inizio" ? v : r.inizio;
    const fine = campo === "inizio" && v && r.giorni && lavorativo
      ? fineDaDurata(v,r.giorni,lavorativo)
      : campo === "fine" ? v : r.fine;
    if (!r.sottofaseId) return;
    if (!dateValide(inizio, fine)) { toast.error(tr("La fine viene prima dell'inizio.")); return; }
    // Togliendo la fine si tolgono anche i giorni: con quelli il database la ricalcolerebbe.
    if(lavorativo && v && !lavorativo(v)){toast.error(tr("Seleziona un giorno di lavoro."));return;}
    const durata = campo==="fine" && inizio && fine && lavorativo ? Number(durataDaDate(inizio,fine,lavorativo)) : r.giorni;
    onPianifica(r.sottofaseId, { data_inizio: inizio, data_fine: fine, giorni: fine ? durata : null });
  };
  const salvaDataFase = (f: FaseTabella, campo: "inizio" | "fine", v: string | null) => {
    const start = campo === "inizio" ? v : f.start_date ?? null;
    const trasla=campo==="inizio" && v && lavorativo && f.start_date && f.end_date &&
      sottofasiDi.get(f.id)?.some(s=>s.data_inizio || s.data_fine);
    const end = trasla && lavorativo && v && f.start_date && f.end_date
      ? fineDaDurata(v,Number(durataDaDate(f.start_date,f.end_date,lavorativo)),lavorativo)
      : campo === "fine" ? v : f.end_date ?? null;
    if (!dateValide(start, end)) { toast.error(tr("La fine viene prima dell'inizio.")); return; }
    onDateFase(f.id, { start_date: start, end_date: end });
  };
  const [modifica, setModifica] = useState<string | null>(null);
  const voceDaModificare = modifica ? tutte.find(r => r.key === modifica) : null;
  const spostaFase = (id: string, verso: -1 | 1) => {
    const ids = ordineSpostando(fasi.map(f => f.id), id, verso);
    if (ids && !riordinoInCorso) onRiordinaFasi?.(ids);
  };
  const sposta = (r: RigaDistinta, verso: -1 | 1) => {
    const ids = (sottofasiDi.get(r.faseId) ?? []).map((s) => s.id);
    const nuovo = r.sottofaseId ? ordineSpostando(ids, r.sottofaseId, verso) : null;
    if (nuovo) onRiordina(nuovo);
  };
  const confermaNome = (r: RigaDistinta) => {
    if (!inModifica) return;
    const nome = inModifica.testo.trim();
    setInModifica(null);
    if (nome && nome !== r.descrizione) onRinomina(inModifica.id, nome);
  };
  const aggiungi = (faseId: string) => {
    const nome = nuova.trim();
    if (!nome) { setNuovaIn(null); return; }
    onAggiungi(faseId, nome);
    setNuova("");
  };


  const rigaFase = (f: FaseTabella, dellaFase: RigaDistinta[]) => {
    const aperta = !!faseId || filtrando || aperte.has(f.id);
    const e = economiaDi?.get(f.id);
    const chi = chiDi.get(f.id);
    const nomi = chi ? [...chi.squadre, ...chi.persone, ...chi.ditte] : [];
    const pct = Number(f.percentuale) || 0;
    const finita = f.status === "completata" || pct >= 100;
    const senzaSottofase = dellaFase.filter((r) => r.voceId && !r.sottofaseId).length;
    const ritardo = !finita && !!f.end_date && f.end_date < oggi;
    const risorse = <>
      {!!chi?.mezzi.length && <span title={chi.mezzi.join(", ")} className="flex shrink-0 items-center gap-0.5 text-[11px] text-muted-foreground"><Truck className="h-3 w-3" aria-hidden="true" />{chi.mezzi.length}</span>}
      {!!chi?.articoli && <span title={tr("{n} articoli", { n: chi.articoli })} className="flex shrink-0 items-center gap-0.5 text-[11px] text-muted-foreground"><Package className="h-3 w-3" aria-hidden="true" />{chi.articoli}</span>}
    </>;
    const chiLaFa = puoModificare || puoSquadre ? (
      <button type="button" onClick={() => apriAssegnazione([f.id])} title={nomi.join(", ") || tr("Assegna chi la fa")} aria-label={tr("Chi fa {fase}", { fase: f.name })}
        className={cn("tap-compact min-w-0 max-w-full truncate rounded text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", telefono ? "text-[11px]" : "text-xs", nomi.length === 0 && !finita ? "font-semibold text-orange-700 dark:text-orange-300" : telefono ? "text-muted-foreground" : "")}>
        {nomi.length ? `${nomi[0]}${nomi.length > 1 ? ` +${nomi.length - 1}` : ""}` : finita ? tr("Nessuno") : tr("+ Assegna")}
      </button>
    ) : <span className="min-w-0 truncate text-[11px] text-muted-foreground" title={nomi.join(", ")}>{nomi.join(", ") || tr("Nessuno")}</span>;
    return (
      <>
        <div className="distinta-casella flex items-center">
          {puoModificare && conCaselle && <Checkbox checked={scelteFasi.has(f.id)} onCheckedChange={() => inverti(setScelteFasi, f.id)} aria-label={tr("Seleziona {nome}", { nome: f.name })} />}
        </div>
        <div className="distinta-voce min-w-0">
          <div className="flex w-full min-w-0 items-center gap-1">
            {!faseId && !telefono && (
              <button type="button" onClick={() => apriChiudi(f.id)} aria-expanded={aperta} aria-label={aperta ? tr("Chiudi le voci di {nome}", { nome: f.name }) : tr("Apri le voci di {nome}", { nome: f.name })} className="tap-compact grid size-5 shrink-0 place-items-center rounded hover:bg-muted-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {aperta ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />}
              </button>
            )}
            {telefono ? (
              // Il nome apre e chiude: sul telefono è il bersaglio grande. La scheda della fase sta in fondo alle sue voci.
              <button type="button" onClick={() => apriChiudi(f.id)} aria-expanded={aperta} disabled={!!faseId || filtrando}
                aria-label={aperta ? tr("Chiudi le voci di {nome}", { nome: f.name }) : tr("Apri le voci di {nome}", { nome: f.name })}
                className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded text-left text-sm font-semibold leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {aperta ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                <span className="line-clamp-2 min-w-0">{f.name}</span>
              </button>
            ) : <button type="button" onClick={() => onApriScheda(f.id)} aria-label={tr("Scheda di {nome}", { nome: f.name })} title={f.name} className="tap-compact min-w-0 rounded text-left text-[13px] font-semibold leading-tight max-md:line-clamp-2 max-md:text-sm md:truncate hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{f.name}</button>}
            {!telefono && risorse}
          </div>
          {telefono && <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-[1.375rem] [&_*]:text-xs">
            {aperta || nomi.length === 0 ? chiLaFa : <span className="min-w-0 truncate text-muted-foreground">{nomi[0]}{nomi.length > 1 && ` +${nomi.length - 1}`}</span>}
            {/* Da telefono la colonna «Al» non c'è: senza questo una fase scaduta non si distingueva dalle altre (collaudo 23/11/2026). */}
            {ritardo && <span title={tr("Doveva finire il {data}", { data: dataBreve(f.end_date!) })} className="shrink-0 whitespace-nowrap text-[11px] font-medium text-rose-700">{tr("In ritardo {data}", { data: dataBreve(f.end_date!) })}</span>}
            {aperta && risorse}
            {vedeCosti && !!e?.costoConsuntivo && (aperta || (e.costoPrevisto > 0 && e.costoConsuntivo > e.costoPrevisto)) && <span className={cn("shrink-0 text-[11px] tabular-nums text-muted-foreground", e.costoPrevisto > 0 && e.costoConsuntivo > e.costoPrevisto && "font-medium text-rose-700")}>{aperta ? tr("Consuntivo {importo}", { importo: formatCurrency(e.costoConsuntivo) }) : tr("costo oltre il previsto")}</span>}
          </div>}
        </div>
        {!telefono && <div className="flex min-w-0 items-center">{chiLaFa}</div>}
        <div className="whitespace-nowrap text-right text-[11px] tabular-nums text-muted-foreground max-md:hidden">{tr(dellaFase.length === 1 ? "{n} voce" : "{n} voci", { n: dellaFase.length })}</div>
        <div className={cn("flex items-center gap-1.5 max-md:col-start-3 max-md:row-start-1 max-md:justify-end", telefono && !aperta && "col-span-2")} title={(sottofasiDi.get(f.id)?.length ?? 0) > 0 ? tr("Avanzamento {percentuale}%: dalle sottofasi, pesate sull'importo", { percentuale: pct }) : tr("Avanzamento {percentuale}%: scritto a mano o dai rapportini (la fase non ha sottofasi)", { percentuale: pct })}>
          <span className="h-1.5 w-9 overflow-hidden rounded-full bg-muted-foreground/20 max-md:hidden"><span className={cn("block h-full", finita ? "bg-emerald-600" : "bg-primary")} style={{ width: `${pct}%` }} /></span>
          <span className="text-[11px] font-medium tabular-nums max-md:text-xs">{pct}%</span>
        </div>
        <div className="max-md:hidden"><CellaData valore={f.start_date} etichetta={tr("Inizio di {nome}", { nome: f.name })} modificabile={puoModificare} onSalva={(v) => salvaDataFase(f, "inizio", v)} /></div>
        <div className="max-md:hidden"><CellaData valore={f.end_date} etichetta={tr("Fine di {nome}", { nome: f.name })} modificabile={puoModificare} rossa={ritardo} onSalva={(v) => salvaDataFase(f, "fine", v)} /></div>
        {soldi.map((k) => {
          const classe = "whitespace-nowrap text-right text-xs font-semibold tabular-nums max-md:hidden";
          if (k === "imponibile") return <div key={k} className={classe}>{importo(economia.venduto ? e?.venduto : dellaFase.reduce((n, r) => n + (r.venduto ?? 0), 0))}</div>;
          if (k === "previsto") return <div key={k} className={classe}>{e?.costoPrevisto ? formatCurrency(e.costoPrevisto) : "—"}</div>;
          if (k === "consuntivo") {
            const oltre = !!e && e.costoPrevisto > 0 && e.costoConsuntivo > e.costoPrevisto;
            return <div key={k} className={cn(classe, oltre && "text-rose-700")}>{e?.costoConsuntivo ? formatCurrency(e.costoConsuntivo) : "—"}</div>;
          }
          const m = margineFase(e, f.status === "completata");
          return (
            <div key={k} className={cn(classe, m && m.pct < 0 && "text-rose-700")} title={m ? (m.su === "previsto" ? tr("Sul costo previsto") : tr("Sul costo consuntivo")) : undefined}>
              {m ? <>{m.pct.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%{m.su === "previsto" && <span className="ml-0.5 text-[10px] font-normal text-muted-foreground">{tr("prev.")}</span>}</> : "—"}
            </div>
          );
        })}
        <div className="flex items-center justify-end max-md:col-start-4 max-md:row-start-1">
          {puoModificare && (!telefono || aperta) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="tap-compact h-5 w-5 text-muted-foreground max-md:h-8 max-md:w-8" aria-label={tr("Altro per {nome}", { nome: f.name })}><MoreHorizontal className="h-3.5 w-3.5" /></Button>
              </DropdownMenuTrigger>
              {/* Il menu, chiudendosi, rimetterebbe il cursore su di sé: il nome scritto andava perso. */}
              <DropdownMenuContent align="end" onCloseAutoFocus={(ev) => { if (campoNuova.current) ev.preventDefault(); }}>
                <DropdownMenuItem onClick={() => { setAperte((a) => new Set(a).add(f.id)); setNuovaIn(f.id); }}><Plus className="mr-2 h-3.5 w-3.5" />{tr("Aggiungi sottofase")}</DropdownMenuItem>
                {senzaSottofase > 0 && <DropdownMenuItem onClick={() => (pct > 0 ? setDivisione(f.id) : onDalleVoci(f.id))}><ListChecks className="mr-2 h-3.5 w-3.5" />{tr("Crea {n} sottofasi dalle voci", { n: senzaSottofase })}</DropdownMenuItem>}
                {onRiordinaFasi && <>
                  <DropdownMenuItem disabled={riordinoInCorso || fasi[0]?.id === f.id} onClick={() => spostaFase(f.id, -1)}><ArrowUp className="mr-2 size-4" />{tr("Sposta su")}</DropdownMenuItem>
                  <DropdownMenuItem disabled={riordinoInCorso || fasi.at(-1)?.id === f.id} onClick={() => spostaFase(f.id, 1)}><ArrowDown className="mr-2 size-4" />{tr("Sposta giù")}</DropdownMenuItem>
                </>}
                <DropdownMenuItem onClick={() => onApriScheda(f.id)}><ExternalLink className="mr-2 h-3.5 w-3.5" />{tr("Apri la scheda")}</DropdownMenuItem>
                {onEliminaFase && <DropdownMenuItem className="text-rose-700" onSelect={() => setFaseDaEliminare(f)}><Trash2 className="mr-2 h-3.5 w-3.5" />{tr("Elimina fase")}</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </>
    );
  };

  const rigaVoce = (r: RigaDistinta) => {
    const ritardo = !r.fatta && !!r.fine && r.fine < oggi;
    const sorelle = sottofasiDi.get(r.faseId);
    const q = quantita(r.quantita, r.unita);
    const unitaLunga = r.quantita !== null && (r.unita?.length ?? 0) > 7;
    const stato = statoVoce(r);
    const chi = chiDellaSottofase(r.sottofaseId).map((c) => c.nome).join(", ");
    return (
      <>
        <div className="distinta-casella flex items-center">
          {puoModificare && conCaselle && <Checkbox checked={scelteRighe.has(r.key)} onCheckedChange={() => inverti(setScelteRighe, r.key)} aria-label={tr("Seleziona {nome}", { nome: r.descrizione })} />}
        </div>
        <div className="distinta-voce flex min-w-0 items-center gap-1.5 max-md:pl-1">
          {!telefono && <span aria-hidden="true" className="w-5 shrink-0" />}
          {r.sottofaseId ? (
            <button type="button" role="checkbox" aria-checked={r.fatta} disabled={!puoModificare} onClick={() => onSegna(r.sottofaseId!, !r.fatta)} aria-label={`${r.descrizione}: ${r.fatta ? tr("fatta") : tr("da fare")}`} className="tap-compact shrink-0 rounded-full max-md:-my-1 max-md:grid max-md:size-10 max-md:place-items-center max-md:[&>svg]:size-[1.375rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default">
              {r.fatta ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> : <Circle className="h-3.5 w-3.5 text-muted-foreground/50 hover:text-foreground" aria-hidden="true" />}
            </button>
          ) : <span title={tr("Non ha ancora una sottofase")} className="h-3.5 w-3.5 shrink-0 max-md:w-10" />}
          {inModifica && inModifica.id === r.sottofaseId ? (
            <Input
              autoFocus value={inModifica.testo} maxLength={160} aria-label={tr("Nuovo nome di {nome}", { nome: r.descrizione })}
              onChange={(e) => setInModifica({ ...inModifica, testo: e.target.value })}
              onBlur={() => confermaNome(r)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); confermaNome(r); } else if (e.key === "Escape") setInModifica(null); }}
              className="h-6 min-w-0 flex-1 px-1 text-xs"
            />
          ) : (
            <button type="button" onClick={() => apriVoce(r.key)} title={r.descrizione}
              className={cn("tap-compact min-w-0 flex-1 rounded text-left text-xs leading-snug max-md:min-h-10 max-md:text-[13px] md:truncate hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", r.fatta && "text-muted-foreground")}>
              {r.descrizione}
              {!telefono && r.codice && <span className="ml-1 font-mono text-[10px] text-muted-foreground">{r.codice}</span>}
              {telefono && chi && <span className="block truncate text-[11px] text-sky-800 dark:text-sky-300">{chi}</span>}
              {/* Solo con date proprie: senza sottofase la voce eredita quelle della fase, già segnalate sopra. */}
              {telefono && ritardo && r.sottofaseId && <span className="block text-[11px] font-medium text-rose-700">{tr("In ritardo {data}", { data: dataBreve(r.fine!) })}</span>}
            </button>
          )}
        </div>
        {!telefono && <div className="min-w-0 truncate text-xs text-muted-foreground" title={chi || undefined}>{chi}</div>}
        <div className="min-w-0 text-right text-xs tabular-nums max-md:[overflow-wrap:anywhere] md:truncate max-md:text-[13px] max-md:col-span-2 max-md:col-start-3 max-md:row-start-1 max-md:max-w-24" title={q || undefined}>
          {puoModificare && onSalvaVoce && !telefono ? (
            <button type="button" className="max-w-full text-primary underline decoration-dotted underline-offset-4 max-md:min-h-7 md:truncate hover:decoration-solid"
              aria-label={tr("Modifica quantità di {nome}", { nome: r.descrizione })} onClick={() => setModifica(r.key)}>
              {q || tr("+ Qtà")}
            </button>
          ) : unitaLunga ? <>{quantita(r.quantita, null)}<span className="block truncate text-[10px] text-muted-foreground">{r.unita}</span></> : q}
        </div>
        {rapido && r.sottofaseId && !r.fatta && puoModificare
          ? <div className="max-md:hidden"><CampoRapido riga={r} onAvanza={onAvanza} /></div>
          : <div className={cn("whitespace-nowrap text-[11px] tabular-nums max-md:hidden", stato.tono === "fatta" ? "font-medium text-emerald-700" : stato.tono === "corso" ? "font-medium text-primary" : "text-muted-foreground")}>{r.sottofaseId ? (stato.testo === "Fatta" || stato.testo === "Da fare" ? tr(stato.testo) : stato.testo) : ""}</div>}
        <div className="max-md:hidden">{r.sottofaseId ? <CellaData valore={r.inizio} etichetta={tr("Inizio di {nome}", { nome: r.descrizione })} modificabile={puoModificare} onSalva={(v) => salvaDataRiga(r, "inizio", v)} /> : null}</div>
        <div className="max-md:hidden">{r.sottofaseId ? <CellaData valore={r.fine} etichetta={tr("Fine di {nome}", { nome: r.descrizione })} modificabile={puoModificare} rossa={ritardo} onSalva={(v) => salvaDataRiga(r, "fine", v)} /> : null}</div>
        {soldi.map((k) => (
          <div key={k} className={"whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground max-md:hidden"}>
            {k === "imponibile" ? (r.venduto ? importo(r.venduto) : "") : k === "previsto" ? (r.previsto !== null ? formatCurrency(r.previsto) : "") : ""}
          </div>
        ))}
        <div className="flex items-center justify-end max-md:col-start-4 max-md:row-start-1">
          {/* Sul telefono rinomina, ordine ed elimina stanno nella voce, che si apre toccandone il nome. */}
          {puoModificare && r.sottofaseId && !inModifica && !telefono && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="tap-compact h-5 w-5 text-muted-foreground max-md:h-8 max-md:w-8" aria-label={tr("Altro per {nome}", { nome: r.descrizione })}><MoreHorizontal className="h-3.5 w-3.5" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setInModifica({ id: r.sottofaseId!, testo: r.descrizione.slice(0, 160) })}><Pencil className="mr-2 h-3.5 w-3.5" />{tr("Rinomina")}</DropdownMenuItem>
                {onSalvaVoce && <DropdownMenuItem onClick={() => setModifica(r.key)}><Pencil className="mr-2 size-4" />{tr("Modifica quantità e prezzi")}</DropdownMenuItem>}
                <DropdownMenuItem disabled={riordinoInCorso || sorelle?.[0]?.id === r.sottofaseId} onClick={() => sposta(r, -1)}><ArrowUp className="mr-2 h-3.5 w-3.5" />{tr("Sposta su")}</DropdownMenuItem>
                <DropdownMenuItem disabled={riordinoInCorso || sorelle?.at(-1)?.id === r.sottofaseId} onClick={() => sposta(r, 1)}><ArrowDown className="mr-2 h-3.5 w-3.5" />{tr("Sposta giù")}</DropdownMenuItem>
                <DropdownMenuItem className="text-rose-700" onClick={() => setDaEliminare(r)}><Trash2 className="mr-2 h-3.5 w-3.5" />{tr("Elimina")}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </>
    );
  };

  const griglia = cn("group grid items-center gap-x-2 border-b px-2.5 md:gap-x-3",
    conCaselle ? "grid-cols-[1.25rem_minmax(0,1fr)_auto_1.75rem]" : "grid-cols-[0_minmax(0,1fr)_auto_1.75rem] pl-0.5", COLONNE);
  const mostra = (e: Elemento) => {
    if (e.tipo === "fase") return <div className={cn(griglia, "distinta-fase min-h-11 py-1.5 md:min-h-10 md:py-1")}>{rigaFase(e.fase, e.righe)}</div>;
    if (e.tipo === "riga") return <div className={cn(griglia, "distinta-riga min-h-9 py-1")}>{rigaVoce(e.riga)}</div>;
    if (e.tipo === "finite") {
      return (
        <button type="button" aria-expanded={finiteAperte} onClick={() => setFiniteAperte((v) => !v)}
          className="flex min-h-11 w-full items-center gap-2 border-b px-2.5 text-left text-[13px] font-medium text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span className="min-w-0 flex-1">{tr(e.quante === 1 ? "{n} fase completata" : "{n} fasi completate", { n: e.quante })}</span>
          <ChevronDown className={cn("size-4 shrink-0 transition-transform", finiteAperte && "rotate-180")} aria-hidden="true" />
        </button>
      );
    }
    if (e.tipo === "aggiungi" && telefono) {
      return (
        <div className="flex gap-2 border-b px-2.5 py-2 [&>button]:h-10 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-2 [&>button]:text-[13px]">
          {puoModificare && <Button type="button" variant="outline" onClick={() => setNuovaIn(e.faseId)}><Plus className="size-4" aria-hidden="true" />{tr("Aggiungi sottofase")}</Button>}
          <Button type="button" variant="outline" onClick={() => onApriScheda(e.faseId)}>{tr("Apri la scheda")}</Button>
        </div>
      );
    }
    if (e.tipo === "aggiungi") {
      return (
        <div className="border-b py-0.5 pl-9 pr-2 md:sticky md:left-0 md:w-fit md:border-b-0 md:pl-[3.625rem]">
          <button type="button" onClick={() => setNuovaIn(e.faseId)} className="flex items-center gap-1 rounded text-[11px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Plus className="h-3 w-3" aria-hidden="true" />{tr("Aggiungi sottofase")}
          </button>
        </div>
      );
    }
    return (
      <div className="border-b py-1 pl-9 pr-2 md:sticky md:left-0 md:max-w-lg md:border-b-0 md:pl-[3.625rem]">
        <Input ref={campoNuova} autoFocus value={nuova} maxLength={160} onChange={(ev) => setNuova(ev.target.value)} placeholder={tr("Nome e Invio, Esc per chiudere. Puoi incollare un elenco.")} aria-label={tr("Nuova sottofase")}
          onPaste={(ev) => {
            const nomi = ev.clipboardData.getData("text").split(/\r?\n/).map((x) => x.trim().slice(0, 160)).filter(Boolean);
            if (nomi.length > 1 && onAggiungiTante) { ev.preventDefault(); onAggiungiTante(e.faseId, nomi); setNuova(""); }
          }}
          onKeyDown={(ev) => { if (ev.key === "Enter") { ev.preventDefault(); aggiungi(e.faseId); } else if (ev.key === "Escape") { setNuovaIn(null); setNuova(""); } }}
          onBlur={() => { if (!nuova.trim()) setNuovaIn(null); }}
          className="h-6 max-w-md px-1 text-xs" />
      </div>
    );
  };

  const schedaVoce = (riga: RigaDistinta | null, chiudi: () => void, incorporata = false, parte?: "chi") => {
    const elenco = incorporata ? tutte : righeInElenco;
    const idx = elenco.findIndex((v) => v.key === riga?.key);
    return (
      <SchedaVoce onScheda={onScheda} lavorativo={lavorativo}
        riga={riga}
        incorporata={incorporata} parte={parte}
        posizione={{ numero: (idx >= 0 ? idx : ultimoIndice) + 1, totale: elenco.length }}
        orderId={orderId}
        aliquota={aliquota}
        chiLaFa={riga ? nomiChi(riga.faseId) : []}
        consuntivoFase={riga ? economiaDi?.get(riga.faseId)?.costoConsuntivo ?? null : null}
        vedeVenduto={vedeVenduto} vedeCosti={vedeCosti} vedeMargini={vedeMargini} puoModificare={puoModificare}
        onChiudi={chiudi}
        onVicina={(verso) => { const v = elenco[idx >= 0 ? idx + verso : verso > 0 ? ultimoIndice : ultimoIndice - 1]; if (v) apriVoce(v.key); }}
        onSalvaVoce={onSalvaVoce} onRisorse={onRisorse} onParallelo={onParallelo}
        chiSottofase={riga ? chiDellaSottofase(riga.sottofaseId) : []}
        chiDisponibile={!!chiSottofasi?.disponibile && !!onAggiungiChi}
        opzioniChi={{ persone, squadre, ditte }}
        onAggiungiChi={(valore) => riga?.sottofaseId && scegliChi(valore, [riga.sottofaseId])}
        onTogliChi={onTogliChi}
        oggi={oggi}
        onSegna={onSegna} onAvanza={onAvanza} onPianifica={onPianifica} onRinomina={onRinomina}
        onSposta={sposta}
        onElimina={(x) => { chiudi(); setDaEliminare(x); }}
        onAssegna={(id) => { if (!incorporata) chiudi(); apriAssegnazione([id]); }}
        onCreaSottofasi={(id) => { if (Number(fasi.find((f) => f.id === id)?.percentuale) > 0) { chiudi(); setDivisione(id); } else onDalleVoci(id); }}
        onApriScheda={onApriScheda}
      />
    );
  };

  // Su schermo grande sta in testa alla colonna delle caselle, come in ogni tabella; da telefono, dove la testata
  // non c'è, resta nella barra con la sua scritta.
  const etichettaTutto = `${tr("Seleziona tutto")} · ${tr("Fasi")} (${fasi.length})`;
  const caselleTutto = puoModificare && !!onEliminaFasi && fasi.length > 0 && !filtrando && (
    <Checkbox aria-label={etichettaTutto} checked={fasi.every(f => scelteFasi.has(f.id)) ? true : scelteFasi.size ? "indeterminate" : false}
      onCheckedChange={v => { azzeraScelte(); setFaseId(null); if (v) setScelteFasi(new Set(fasi.map(f => f.id))); }} />
  );

  return (
    <section aria-label={tr("Lavorazioni della commessa")} className={soloOrganizza ? undefined : "space-y-3"}>
      {voceDaModificare && puoModificare && onSalvaVoce && <Dialog open onOpenChange={open => { if (!open) setModifica(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tr("Modifica quantità e prezzi")}</DialogTitle>
            <DialogDescription>{voceDaModificare.faseNome} · {voceDaModificare.descrizione}</DialogDescription>
          </DialogHeader>
          <DatiLavorazione riga={voceDaModificare} vedeVenduto={vedeVenduto} vedeCosti={vedeCosti}
            onSalva={onSalvaVoce} onChiudi={() => setModifica(null)} />
        </DialogContent>
      </Dialog>}
      {!soloOrganizza && <>
      {/* Una striscia sola (23/12/2026): prima l'avanzamento aveva un riquadro suo dentro il riquadro, alto il doppio. */}
      {telefono && striscia.length > 0 && <>
        {!numeriAperti && andamento && <div className="rounded-xl border bg-card px-3 py-2"><BarraAndamento a={andamento} sintesi /></div>}
        <StrisciaRiepilogo voci={striscia} aperto={numeriAperti} onCambia={() => setNumeriAperti((v) => !v)} />
      </>}
      {(!telefono || numeriAperti || striscia.length === 0) && <FasciaNumeri prima={andamento ? <div className="min-w-[13rem] lg:w-[19rem]"><BarraAndamento a={andamento} sintesi /></div> : undefined}>
        {vedeVenduto && <Stat etichetta={tr("Imponibile")} nota={daRipartire > 0.5 && vendutoFasi > 0 ? tr("{importo} da ripartire", { importo: formatCurrency(daRipartire) }) : undefined}>{formatCurrency(venduto)}</Stat>}
        {vedeVenduto && iva && <Stat etichetta={tr("Con IVA {aliquota}%", { aliquota: aliquota.toLocaleString(intlCampo()) })}>{formatCurrency(conIvaTot.totale)}</Stat>}
        {vedeCosti && <Stat etichetta={tr("Previsto")} nota={economia.senzaCosto ? tr(economia.senzaCosto === 1 ? "{n} voce senza costo" : "{n} voci senza costo", { n: economia.senzaCosto }) : undefined}>{economia.previsto > 0 ? formatCurrency(economia.previsto) : "—"}</Stat>}
        {vedeCosti && <Stat etichetta={tr("Consuntivo")} nota={consuntivoSenzaFase > 0 ? (onCostiSenzaFase
          ? <button type="button" title={tr("+ {importo} senza fase", { importo: formatCurrency(consuntivoSenzaFase) })} onClick={onCostiSenzaFase} className="rounded font-medium text-amber-800 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{tr("+ {importo} senza fase", { importo: formatCurrency(consuntivoSenzaFase) })}</button>
          : tr("+ {importo} senza fase", { importo: formatCurrency(consuntivoSenzaFase) })) : undefined}>{formatCurrency(economia.consuntivo)}</Stat>}
        {vedeMargini && vedeVenduto && vedeCosti && <Stat etichetta={tr("Margine previsto")}>{margine === null ? "—" : `${margine}%`}</Stat>}
        {vedeVenduto && vedeCosti && iva && daVersare && (
          <Dato className="max-md:hidden" nome={daVersare.verso === "credito" ? tr("IVA a credito") : tr("IVA da versare")} valore={daVersare.verso === "pari" ? "—" : formatCurrency(daVersare.importo)}
            spiega={`${tr("Vendite {importo}", { importo: formatCurrency(Math.max(iva.debito_previsto, iva.debito_fatturato)) })} · ${tr("credito acquisti {importo}", { importo: formatCurrency(iva.credito_fatture + iva.credito_previsto_costi + iva.credito_previsto_ditte) })}${iva.reverse_charge_imponibile > 0 ? ` · ${tr("reverse charge {importo}", { importo: formatCurrency(iva.reverse_charge_imponibile) })}` : ""}`} />
        )}
      </FasciaNumeri>}

      <div className={cn("min-w-0", conColonna && "grid grid-cols-[15rem_minmax(0,1fr)] gap-3", conColonna && fasi.length > 20 && "min-h-[75vh]")}>
      {conColonna && <ColonnaFasi scelta={faseId} onScegli={scegliFase}
        fasi={fasi.map((f) => {
          const percentuale = Number(f.percentuale) || 0;
          return { id: f.id, nome: f.name, percentuale, inRitardo: percentuale < 100 && !!f.end_date && f.end_date < oggi, trovate: trovateDi ? trovateDi.get(f.id) ?? 0 : undefined };
        })} />}
      <div className="min-w-0 self-start overflow-hidden rounded-xl border bg-card">
      {/* Una riga di comandi e una di filtri (24/12/2026). Dove la colonna delle fasi non ci sta, c'è la tendina. */}
      <div className="flex flex-wrap items-center gap-2 border-b p-2.5">
        {telefono && conCaselle && <div className="flex w-full items-center justify-between gap-2">
          {caselleTutto ? <label className="flex min-h-9 items-center gap-2 text-xs">{caselleTutto}<span aria-hidden="true">{etichettaTutto}</span></label> : <span />}
          <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => { setScegliendo(false); azzeraScelte(); }}>{tr("Fine")}</Button>
        </div>}
        <CercaSezione valore={testo} onCambia={setTesto} etichetta={tr("Cerca nella distinta")} suggerimento={tr("Cerca voce o codice…")} svuota={tr("Cancella ricerca")} />
        {/* Da telefono niente tendina: le fasi sono già l'elenco qui sotto e si aprono con un tocco. */}
        {!telefono && !conColonna && fasi.length > 1 && <OfficeSelect label={tr("Fase da vedere")} value={faseId ?? TUTTE_LE_FASI} className="h-8 w-48 shrink-0 text-xs xl:w-60"
          onValueChange={(v) => { scegliFase(v === TUTTE_LE_FASI ? null : v); if (v !== TUTTE_LE_FASI) setFiltro("tutte"); }}
          options={[{ value: TUTTE_LE_FASI, label: `${tr("Tutte le fasi")} (${fasi.length})` }, ...fasi.map((f) => ({ value: f.id, label: `${f.name} · ${Number(f.percentuale) || 0}%` }))]} />}
        {puoModificare && (
          <Button type="button" size="sm" variant={rapido ? "secondary" : "outline"} className="h-8 px-2.5 text-xs max-md:hidden" aria-pressed={rapido}
            onClick={() => { const si = !rapido; setRapido(si); if (si && filtro === "tutte") setFiltro(conti.settimana > 0 ? "settimana" : "da_fare"); }}>
            <ListChecks className="size-3.5" aria-hidden="true" />
            {rapido ? tr("Fine aggiornamento") : tr("Aggiorna avanzamento")}
          </Button>
        )}
        {puoModificare && telefono && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button type="button" variant="outline" size="icon" className="size-9 shrink-0" aria-label={tr("Altri strumenti")}><MoreHorizontal className="size-4" aria-hidden="true" /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setScegliendo(true)}><ListChecks className="mr-2 size-4" aria-hidden="true" />{tr("Seleziona")}</DropdownMenuItem>
            {onRiordinaFasi && <DropdownMenuItem onSelect={() => setRiordina(true)}><ArrowUp className="mr-2 size-4" aria-hidden="true" />{tr("Riordina")}</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>}
        {puoModificare && onRiordinaFasi && <RiordinaLavorazioni fasi={fasi} sottofasi={sottofasiDi}
          salvaFasi={onRiordinaFasi} salvaVoci={onRiordina} occupato={riordinoInCorso} {...(telefono ? { aperto: riordina, onAperto: setRiordina } : {})} />}
        {formaSoldi.length > 0 && <div className="max-md:hidden"><SceltaColonne colonne={sceltaSoldi} compatto /></div>}
        {/* Con il solo «Tutte» non c'è niente da scegliere: niente riga di filtri (a lavori finiti
            restava un bottone «Tutte» da solo). */}
        {filtriDistinta.length > 1 && <FiltriSezione etichetta={tr("Filtri")} scelto={filtro} onScegli={setFiltro} className="md:basis-full"
          voci={filtriDistinta.map((f) => ({ valore: f.value, nome: tr(f.label), n: f.value === "tutte" ? null : conti[f.value] }))} />}
      </div>

      {altrove > 0 && righe.length === 0 && <p role="status" className="flex flex-wrap items-center gap-2 border-b px-3 py-1.5 text-xs text-muted-foreground">
        {tr("Nessuna voce con questi filtri.")}
        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => scegliFase(null)}>{tr("Tutte le fasi")} ({altrove})</Button>
      </p>}
      {rapido && <p role="status" className="border-b bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:bg-sky-950/40 dark:text-sky-200">{tr("Inserisci il totale fatto nella colonna Stato. Premi Invio per salvare e passare alla riga successiva.")}</p>}
      {!telefono && <BarraScorrimentoOrizzontale contenitore={riquadro} className="px-3 py-1.5" />}
      <div ref={collegaRiquadro} className={cn("max-h-[78vh] overflow-y-auto md:overflow-x-auto md:overscroll-x-contain", !virtuale && "max-md:max-h-none")}>
        <div style={stileColonne} className="distinta-tabella">
        <div className={cn("testata-righe sticky top-0 z-10 hidden min-h-10 items-center gap-x-3 border-b px-2.5 text-xs text-muted-foreground md:grid", COLONNE)}>
          <div title={etichettaTutto} className="distinta-casella flex items-center">{!telefono && caselleTutto}</div>
          <div className="distinta-voce flex items-center gap-1">
            {!faseId && !telefono && <button type="button" onClick={() => setAperte(tutteAperte ? new Set() : new Set(fasi.map((f) => f.id)))} title={tutteAperte ? tr("Chiudi tutte") : tr("Apri tutte")} aria-label={tutteAperte ? tr("Chiudi tutte") : tr("Apri tutte")}
              className="grid size-5 shrink-0 place-items-center rounded hover:bg-muted-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ChevronsUpDown className="size-3.5" aria-hidden="true" /></button>}
            {tr("Voce")}
          </div>
          <div>{tr("Chi la fa")}</div><div className="text-right">{tr("Quantità")}</div><div>{tr("Stato")}</div><div>{tr("Dal")}</div><div>{tr("Al")}</div>
          {soldi.map((k) => (
            <div key={k} className={"text-right"}>
              {k === "imponibile" ? (
            (iva && aliquota > 0
              ? <button type="button" onClick={() => setConIva((v) => !v)} title={tr("Cambia tra imponibile e con IVA")} className="rounded underline decoration-dotted underline-offset-2 hover:text-foreground">{conIva ? tr("Con IVA") : tr("Imponibile")}</button>
              : tr("Imponibile"))
              ) : k === "previsto" ? tr("Previsto") : k === "consuntivo" ? tr("Consuntivo") : tr("Margine")}
            </div>
          ))}
          <div />
        </div>
        {elementi.length === 0 ? (
          <div className="space-y-1.5 p-6 text-center">
            <p role="status" className="text-sm text-muted-foreground">{tr("Nessuna voce con questi filtri.")}</p>
            {filtrando && <Button type="button" size="sm" variant="ghost" onClick={() => { setTesto(""); setFiltro("tutte"); }}>{tr("Azzera filtri")}</Button>}
          </div>
        ) : virtuale ? (
          <RigheVirtuali elementi={elementi} mostra={mostra} scrollRef={scrollRef}/>
        ) : elementi.map((e) => <div key={e.key}>{mostra(e)}</div>)}
        </div>
      </div>
      </div>
      </div>

      {inSelezione && (
        <div role="group" aria-label={tr("Azioni sulle righe scelte")} className="sticky bottom-3 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center gap-1.5 rounded-lg bg-foreground px-3 py-1.5 text-xs text-background shadow-lg">
          <span className="font-medium">{[scelteFasi.size ? tr(scelteFasi.size === 1 ? "{n} fase" : "{n} fasi", { n: scelteFasi.size }) : null, scelteRighe.size ? tr(scelteRighe.size === 1 ? "{n} voce" : "{n} voci", { n: scelteRighe.size }) : null].filter(Boolean).join(", ")}</span>
          {puoModificare && onEliminaFasi && scelteFasi.size > 0 && !scelteRighe.size &&
            <Button type="button" size="sm" variant="destructive" className="h-6 text-xs"
              onClick={() => setBlocco(fasi.filter(f => scelteFasi.has(f.id)))}>{tr("Elimina selezionate")}</Button>}
          {(scelteFasi.size > 0 || (onOrganizza && scelteRighe.size > 0)) && <Button type="button" size="sm" variant="secondary" className="h-6 gap-1 text-xs" onClick={() => apriAssegnazione([...scelteFasi, ...(onOrganizza ? scelteRighe : [])])}><Users className="h-3 w-3" aria-hidden="true" />{tr("Assegna")}</Button>}
          {scelteRighe.size > 0 && <>
            {conSottofase.length < righeScelte.length && <span className="text-amber-300">{tr("{n} senza sottofase", { n: righeScelte.length - conSottofase.length })}</span>}
            <Button type="button" size="sm" variant="secondary" className="h-6 text-xs" disabled={conSottofase.length === 0} onClick={() => segnaBlocco(true)}>{tr("Segna fatte")}</Button>
            <Button type="button" size="sm" variant="secondary" className="h-6 text-xs" disabled={conSottofase.length === 0} onClick={() => segnaBlocco(false)}>{tr("Da fare")}</Button>
            <Popover>
              <PopoverTrigger asChild><Button type="button" size="sm" variant="secondary" className="h-6 text-xs" disabled={conSottofase.length === 0}>{tr("Date")}</Button></PopoverTrigger>
              <PopoverContent className="w-64 space-y-2 text-xs">
                <label className="flex items-center justify-between gap-2">{tr("Dal")}<Input type="date" value={bloccoInizio} onChange={(e) => setBloccoInizio(e.target.value)} aria-label={tr("Inizio per le righe scelte")} className="h-7 w-36 px-1 text-xs" /></label>
                <label className="flex items-center justify-between gap-2">{tr("Al")}<Input type="date" value={bloccoFine} onChange={(e) => setBloccoFine(e.target.value)} aria-label={tr("Fine per le righe scelte")} className="h-7 w-36 px-1 text-xs" /></label>
                <Button type="button" size="sm" className="h-7 w-full text-xs" disabled={!bloccoInizio && !bloccoFine} onClick={applicaDate}>{tr("Applica le date")}</Button>
                <div className="border-t pt-2">
                  <label className="flex items-center justify-between gap-2">{tr("Giorni ognuna")}<Input type="number" inputMode="numeric" min={1} max={3650} value={bloccoGiorni} onChange={(e) => setBloccoGiorni(e.target.value)} aria-label={tr("Giorni per ogni riga scelta")} className="h-7 w-20 px-1 text-xs" /></label>
                  <Button type="button" size="sm" variant="outline" className="mt-2 h-7 w-full text-xs" title={tr("Una dopo l'altra, dalla data «dal» o da oggi, contando i giorni di lavoro")} onClick={mettiInFila}>{tr("Metti in fila")}</Button>
                </div>
                <div className="border-t pt-2">
                  <label className="flex items-center justify-between gap-2">{tr("Sposta di giorni")}<Input type="number" inputMode="numeric" min={-3650} max={3650} value={bloccoSposta} onChange={(e) => setBloccoSposta(e.target.value)} aria-label={tr("Giorni di cui spostare le righe scelte")} placeholder={tr("es. 7 o -3")} className="h-7 w-20 px-1 text-xs" /></label>
                  <Button type="button" size="sm" variant="outline" className="mt-2 h-7 w-full text-xs" disabled={!bloccoSposta} onClick={spostaDate}>{tr("Sposta le date")}</Button>
                </div>
              </PopoverContent>
            </Popover>
            {chiSottofasi?.disponibile && onAggiungiChi && (
              <OfficeSelect label={tr("Chi fa le righe scelte")} value={bloccoChi} disabled={conSottofase.length === 0}
                onValueChange={(v) => { scegliChi(v, conSottofase.map((x) => x.sottofaseId!)); setBloccoChi(""); azzeraScelte(); }}
                className="h-6 max-w-40 rounded-lg border-0 bg-secondary px-1 text-xs text-secondary-foreground"
                placeholder={tr("Chi la fa…")}
                options={[
                  ...squadre.map((o) => ({ value: `d:${o.id}`, label: o.nome, group: tr("Squadre") })),
                  ...persone.map((o) => ({ value: `p:${o.id}`, label: o.nome, group: tr("Persone") })),
                  ...ditte.map((o) => ({ value: `d:${o.id}`, label: o.nome, group: tr("Ditte") })),
                ]} />
            )}
            {onAvanzaTante && (
              <Popover>
                <PopoverTrigger asChild><Button type="button" size="sm" variant="secondary" className="h-6 text-xs" disabled={conSottofase.length === 0}>{tr("Avanzamento")}</Button></PopoverTrigger>
                <PopoverContent className="w-56 space-y-2 text-xs">
                  <label className="flex items-center justify-between gap-2">{tr("Tutte al")}<span className="flex items-center gap-1"><Input type="number" inputMode="numeric" min={0} max={100} value={bloccoPct} onChange={(e) => setBloccoPct(e.target.value)} aria-label={tr("Percentuale per le righe scelte")} className="h-7 w-16 px-1 text-xs" />%</span></label>
                  <Button type="button" size="sm" className="h-7 w-full text-xs" disabled={bloccoPct === ""} onClick={avanzaBlocco}>{tr("Applica")}</Button>
                </PopoverContent>
              </Popover>
            )}
          </>}
          <Button type="button" size="icon" variant="ghost" className="h-6 w-6 text-background hover:bg-background/20 hover:text-background" aria-label={tr("Togli la selezione")} onClick={azzeraScelte}><X className="h-3.5 w-3.5" /></Button>
        </div>
      )}

      </>}
      {renderOrganizza
        ? renderOrganizza((id, chiudi, parte) => schedaVoce(tutte.find((r) => r.key === id) ?? null, chiudi, true, parte))
        : schedaVoce(rigaAperta, () => setAperta(null))}
      <DialogAssegna
        fasi={assegnaA ? fasi.filter((f) => assegnaA.includes(f.id)).map((f) => f.name) : null}
        squadre={squadre} persone={persone} ditte={ditte}
        puoSquadre={puoSquadre} puoPersoneDitte={puoModificare} inCorso={assegnaInCorso}
        onChiudi={() => setAssegnaA(null)}
        onAssegna={(s, fatto) => onAssegna({ fasi: assegnaA ?? [], ...s }, () => { fatto(); setAssegnaA(null); setScelteFasi(new Set()); })}
      />

      <AlertDialog open={blocco.length > 0} onOpenChange={(aperto) => { if (!aperto && !eliminandoFase) setBlocco([]); }}>
        <AlertDialogContent onEscapeKeyDown={(e) => { if (eliminandoFase) e.preventDefault(); }}>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Elimina selezionate") + " · " + blocco.length}</AlertDialogTitle>
            <AlertDialogDescription className="max-h-[45dvh] overflow-auto">
              {tr("Eliminare la fase «{fase}»? Persone, ditte e materiali restano nella commessa, senza fase. Con la fase se ne vanno anche le sue sottofasi, le voci previste (e con loro il previsto della ditta calcolato dalle voci), la validazione dei materiali, le squadre e le note.", { fase: blocco.map(f => f.name).join(" · ") })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={eliminandoFase}>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction disabled={eliminandoFase} className="bg-rose-600 hover:bg-rose-700" onClick={async (e) => {
              e.preventDefault();
              if (!blocco.length || !onEliminaFasi || eliminandoFase || !puoModificare) return;
              setEliminandoFase(true);
              try {
                await onEliminaFasi(blocco.map(f => f.id));
                azzeraScelte();
                setFaseId(null);
                setBlocco([]);
              } catch {
                // La mutazione mostra il motivo del rifiuto; la conferma resta aperta per riprovare.
              } finally {
                setEliminandoFase(false);
              }
            }}>{tr(eliminandoFase ? "Eliminazione…" : "Elimina")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!faseDaEliminare} onOpenChange={(aperto) => { if (!aperto && !eliminandoFase) setFaseDaEliminare(null); }}>
        <AlertDialogContent onEscapeKeyDown={(e) => { if (eliminandoFase) e.preventDefault(); }}>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare la fase?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Eliminare la fase «{fase}»? Persone, ditte e materiali restano nella commessa, senza fase. Con la fase se ne vanno anche le sue sottofasi, le voci previste (e con loro il previsto della ditta calcolato dalle voci), la validazione dei materiali, le squadre e le note.", { fase: faseDaEliminare?.name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={eliminandoFase}>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction disabled={eliminandoFase} className="bg-rose-600 hover:bg-rose-700" onClick={async (e) => {
              e.preventDefault();
              if (!faseDaEliminare || !onEliminaFase || eliminandoFase || !puoModificare) return;
              setEliminandoFase(true);
              try {
                await onEliminaFase(faseDaEliminare.id);
                setFaseDaEliminare(null);
              } catch {
                // La mutazione mostra il motivo del rifiuto; la conferma resta aperta per riprovare.
              } finally {
                setEliminandoFase(false);
              }
            }}>{tr(eliminandoFase ? "Eliminazione…" : "Elimina")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!daEliminare} onOpenChange={(aperto) => { if (!aperto) setDaEliminare(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare la sottofase?")}</AlertDialogTitle>
            <AlertDialogDescription>{daEliminare?.descrizione.slice(0, 160)}{daEliminare?.voceId ? tr(". La voce con quantità e importo resta nella fase.") : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (daEliminare?.sottofaseId) onElimina(daEliminare.sottofaseId); setDaEliminare(null); }}>{tr("Elimina")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!divisione} onOpenChange={(aperto) => { if (!aperto) setDivisione(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("La fase è già avviata")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("Con le sottofasi l'avanzamento si calcola da quelle spuntate: la fase ripartirebbe da zero finché non segni quelle già fatte.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (divisione) onDalleVoci(divisione); setDivisione(null); }}>{tr("Crea le sottofasi")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

// Il motore TanStack mantiene misure mutabili. Isoliamo il ciclo di vita della
// lista lunga e leggiamo le misure correnti a ogni notifica di scorrimento.
class RigheVirtuali<T extends {key:string}> extends Component<{
  elementi:readonly T[]; mostra:(e:T)=>ReactNode; scrollRef:{current:HTMLDivElement|null};
}> {
  private lista = new Virtualizer<HTMLDivElement,HTMLDivElement>({
    count:this.props.elementi.length, getScrollElement:()=>this.props.scrollRef.current,
    estimateSize:()=>30, overscan:12, observeElementOffset, observeElementRect, scrollToFn:elementScroll,
    onChange:()=>this.forceUpdate(),
  });
  private frame=0;
  private termina?:()=>void;
  componentDidMount(){
    this.termina=this.lista._didMount();
    // Il ref del contenitore padre viene collegato dopo il mount dei figli.
    this.frame=requestAnimationFrame(()=>this.lista._willUpdate());
  }
  componentDidUpdate(){ this.lista._willUpdate(); }
  componentWillUnmount(){ cancelAnimationFrame(this.frame); this.termina?.(); }
  render(){
    const {elementi,mostra}=this.props;
    const virtualizer=this.lista;
    if(virtualizer.options.count!==elementi.length) virtualizer.setOptions({...virtualizer.options,count:elementi.length});
    return (
          <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {virtualizer.getVirtualItems().map((vr) => {
              const e = elementi[vr.index];
              return <div key={e.key} ref={virtualizer.measureElement} data-index={vr.index} style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${vr.start}px)` }}>{mostra(e)}</div>;
            })}
          </div>
    );
  }
}

/**
 * L'elenco unico degli articoli della commessa, diviso per fase di lavoro
 * (con il gruppo «Senza fase»): materiali, lavorazioni e descrizioni, in una
 * tabella compatta. Ogni fase ha un'intestazione sottile (nome, conteggio,
 * importo, pillola della validazione, UN pulsante principale, «+») e si
 * chiude; le fasi con tutto arrivato partono chiuse, tranne quando il gruppo è
 * uno solo: chiuso lui, la pagina sembrerebbe senza materiali.
 *
 * Lo stato di ogni materiale è UNO, sulla scala di statoMateriale (Da ordinare
 * → In offerta → In bozza d'ordine → Ordinato → Consegnato → Installato): la
 * testata lo conta, i contatori filtrano, le fasi lo riassumono e le righe lo
 * mostrano con la stessa funzione, così i numeri non si contraddicono.
 *
 * Con `editor` (dettaglio commessa) qui si fa anche tutto quello che faceva
 * il vecchio «Articoli della Commessa»: aggiungere un articolo (dal listino,
 * dal magazzino o a mano, con posizioni e misure, OdA, pagamenti e posa),
 * modificarlo, duplicarlo, cambiarne lo stato, gli allegati, toglierlo. La
 * finestra dell'articolo è quella di OrderItemsList (soloFinestra).
 */
import { TabellaASchede } from "@/components/common/TabellaASchede";
import { MaterialiDaRegolarizzare } from "@/components/orders/materiali/MaterialiDaRegolarizzare";
import { useBomAuthorization } from "@/hooks/useBomAuthorization";
import { MaterialiDaConfermare, useMaterialiProposti } from "./MaterialiDaConfermare";
import { RevisioneTecnico } from "./RevisioneTecnico";
import { revisioneTecnico } from "@/lib/distinta/revisioneTecnico";
import { createContext, Fragment, lazy, Suspense, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ArrowUpDown, CalendarClock,
  AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Copy, FileCheck, FileSearch, History,
  Layers, Library, MoreHorizontal, Package, Paperclip, PenLine, Pencil, Plus, Send, ShoppingCart, Sparkles, Trash2, Undo2, Warehouse,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { computoLetto, useComputiCommessa } from "@/hooks/useComputoCommessa";
import { usePermissions } from "@/hooks/usePermissions";
import { useOperationalSuppliers } from "@/hooks/useOperationalSuppliers";
import { useAzioniMateriali, useMaterialiPerFase, type FaseMateriali, type MaterialeFase } from "@/hooks/useMaterialiPerFase";
import { useApplicaPrezziProposti, usePrezziProposti } from "@/hooks/usePrezziMateriali";
import { misureLeggibili, raggruppaRighe, type VoceElenco } from "@/lib/orders/gruppiSuMisura";
import {
  acquistabile, azionePrincipaleFase, ETICHETTA_AZIONE_PRINCIPALE, ETICHETTA_PILLOLA, pillolaValidazione, puoModificareMateriali,
  spiegazioneFase, type AzioneFase, type AzionePrincipale, type PermessiMateriali, type PillolaValidazione,
} from "@/lib/distinta/statiFase";
import {
  contaStati, descrizioneVisibile, ETICHETTA_STATO_MATERIALE, faseCompleta, infoStato, passiScegliibili, quantitaLeggibile, riassuntoStati,
  SCALA_STATI, STATI_DA_ORDINARE, type ConteggioStati, type InfoStatoMateriale, type StatoMateriale,
} from "@/lib/distinta/statoMateriale";
import { ETICHETTA_FONTE_PREZZO, prezzoAttuale, totaleStimato, type FontePrezzo, type PrezzoProposto } from "@/lib/distinta/prezziMateriali";
import { siCompraAPezzi } from "@/lib/distinta/generaDistinta";
import { VariazioniVariante } from "./VariazioniVariante";
import { StrumentiComputo } from "./StrumentiComputo";
import { NavigazioneArticoli } from "./NavigazioneArticoli";
import { corrispondeRicercaArticolo, gruppiNavigazioneArticoli, type VistaArticoli } from "@/lib/distinta/navigazioneArticoli";
import { usePianoAcquistiComputo } from "@/hooks/usePianoAcquistiComputo";
import { verificaDelMateriale } from "@/lib/distinta/verificaAcquisto";
import { ModificaMultiplaArticoli } from "./ModificaMultiplaArticoli";
import { SegnaArrivo } from "./SegnaArrivo";
import { arrivoInRitardo, ordiniInArrivo } from "@/lib/distinta/ordiniInArrivo";
import { oggiRoma } from "@/lib/opportunitaAgenda";
import { refreshMaterialQueries } from "@/lib/orders/refreshMaterialQueries";
import { VerificaDatiMateriale } from "./VerificaDatiMateriale";
import { RevisioneMateriali } from "./RevisioneMateriali";
import {
  allegatoOda, dettaglioAccontoSaldo, eliminabile, eMateriale, ETICHETTA_ORDINAMENTO, filtraPerFonte, ordinaRighe, type FiltroFonte, type Ordinamento,
} from "@/lib/distinta/elencoArticoli";
import { ODA_STATI_EMESSI, ODA_STATUS_LABELS } from "@/lib/odaStatus";
import { OrderItemsList, STATUS_CONFIG, statusConfig, type OrderItem, type OrderItemStatus, type RichiestaArticolo } from "@/components/orders/OrderItemsList";
import { CercaSezione, FiltriSezione, TestataSezione } from "@/components/orders/SezioneCommessa";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { OrderItemAttachments } from "@/components/orders/OrderItemAttachments";
import { openAttachmentInTab } from "@/components/orders/filePreviewUtils";
import { formatCurrency } from "@/lib/formatters";
import { parseDecimalITStrict } from "@/lib/parseDecimalIT";
import { cn } from "@/lib/utils";
import { COLORE_BARRA, COLORE_STATO } from "./coloriStato";
import { bilancioPosa, consumiPerArticolo, prelieviPerArticolo, type ConsumoArticolo } from "@/lib/distinta/consumiMateriali";
import { useConsumiMateriali, type SaldoCantiere } from "@/hooks/useConsumiMateriali";
import { useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import { useIsMobile } from "@/hooks/use-mobile";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import "../fasi-griglia.css";

const UscitaCommessaDialog = lazy(() => import("@/components/warehouse/UscitaCommessaDialog"));

const GeneraMaterialiDialog = lazy(() => import("./GeneraMaterialiDialog"));
const PlanimetrieDialog = lazy(() => import("./PlanimetrieDialog"));
const FabbisognoMateriali = lazy(() => import("@/pages/azienda/FabbisognoMateriali"));
const RientroMagazzinoDialog = lazy(() => import("./RientroMagazzinoDialog"));
const OdaArrivoMerceSheet = lazy(() => import("@/components/warehouse/OdaArrivoMerceSheet").then((m) => ({ default: m.OdaArrivoMerceSheet })));

/** Quello che serve per aggiungere e modificare gli articoli (dettaglio commessa). */
export interface EditorArticoli {
  items: OrderItem[];
  onItemsChange: (items: OrderItem[]) => void;
  onSalvaForniture?: (righe: OrderItem[], richiesta: string) => Promise<void>;
  onItemUpdate: (item: OrderItem) => void;
  onAttachmentsRefresh?: () => void;
  companyId: string;
  onAddLabor?: (labor: { external_team_id: string; total_cost: number; notes: string }) => void;
}



/** La fase in una barra: quanti materiali per stato, in proporzione. */
function BarraFase({ conteggio }: { conteggio: ConteggioStati }) {
  if (!conteggio.totale) return null;
  return (
    <span className="flex h-1.5 w-20 shrink-0 overflow-hidden max-sm:order-2 rounded-full bg-muted" aria-hidden>
      {SCALA_STATI.filter((s) => conteggio[s] > 0).map((s) => (
        <span key={s} className={COLORE_BARRA[s]} style={{ width: `${(conteggio[s] / conteggio.totale) * 100}%` }} />
      ))}
    </span>
  );
}

const COLORE_PILLOLA: Record<PillolaValidazione, string> = {
  bozza: "bg-muted text-muted-foreground",
  da_validare: "bg-orange-50 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300",
  validata: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  rimandata: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
};

const ICONA_FONTE: Record<FontePrezzo, typeof Library> = {
  listino: Library,
  ultimo_acquisto: History,
  scomposizione: Layers,
  offerta: FileCheck,
  ordine: ShoppingCart,
  ddt: FileCheck,
  fattura: FileCheck,
  manuale: PenLine,
};

const ICONA_AZIONE: Record<AzionePrincipale, typeof Send> = {
  invia_validazione: Send,
  valida: CheckCircle2,
  rimanda: Undo2,
  ordina: ShoppingCart,
};

const ETICHETTA_NATURA: Record<string, string> = { lavorazione: "Lavorazione", descrizione: "Descrizione" };

const numero = (n: number | null | undefined) =>
  n == null ? "" : Number(n).toLocaleString(intlCampo(), { maximumFractionDigits: 2, useGrouping: true });

const dataBreve = (d: string) => {
  const [a, m, g] = d.slice(0, 10).split("-").map(Number);
  return new Date(a, m - 1, g).toLocaleDateString(intlCampo(), { day: "2-digit", month: "2-digit" });
};

/** Suggerimento al passaggio: in un portale, posizionato da Radix, non copre i titoli. */
function Suggerimento({ testo, children, lato = "top" }: { testo: ReactNode; children: ReactNode; lato?: "top" | "bottom" | "left" | "right" }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={lato} collisionPadding={8} className="max-w-xs whitespace-pre-line text-xs">{testo}</TooltipContent>
    </Tooltip>
  );
}

function Provenienza({ m }: { m: MaterialeFase }) {
  const t = useT();
  const origini = m.origini ?? [];
  const daContratto = origini.some(o => o.tipo === "contratto");
  if ((!m.origine_materiale || m.origine_materiale === "manuale") && !daContratto) return null;
  const titolo = origini.map((o) =>
    o.tipo === "computo"
      ? `${o.codice ? o.codice + " · " : ""}${o.descrizione} (${numero(o.quantita_voce)} ${o.unita_voce ?? ""}) → ${numero(o.quantita)}`
      : o.tipo === "contratto" ? `${t("Documento · {descrizione}", { descrizione: o.descrizione })} → ${numero(o.quantita)}` : `${o.documento ?? t("Tavola")} · ${o.simbolo}${o.locale ? " · " + o.locale : ""} (${numero(o.quantita_simbolo)}) → ${numero(o.quantita)}`,
  ).join("\n");
  const etichetta = daContratto ? t(origini.length === 1 ? "Documento · {n} posizione" : "Documento · {n} posizioni", { n: origini.length }) : m.origine_materiale === "planimetria"
    ? `${t("Tavola")}${m.locale ? " · " + m.locale : ""}`
    : origini.length > 1 ? t("Computo · {n} voci", { n: origini.length }) : `${t("Computo")}${origini[0]?.tipo === "computo" && origini[0].codice ? " · " + origini[0].codice : ""}`;
  const badge = (
    <span tabIndex={titolo ? 0 : undefined} className="inline-flex max-w-44 items-center gap-1 truncate rounded border px-1 text-[11px] text-primary">
      {m.origine_materiale === "planimetria" ? <Layers className="h-3 w-3 shrink-0" aria-hidden /> : <FileSearch className="h-3 w-3 shrink-0" aria-hidden />}
      <span className="truncate">{etichetta}</span>
    </span>
  );
  return titolo ? <Suggerimento testo={titolo} lato="bottom">{badge}</Suggerimento> : badge;
}

/** Importo della riga con la fonte del prezzo come icona; il prezzo proposto (non ancora scritto) in corsivo. */
function Importo({ m, proposto }: { m: MaterialeFase; proposto: PrezzoProposto | undefined }) {
  const t = useT();
  const attuale = prezzoAttuale(m);
  const p = attuale ?? proposto;
  const rate = dettaglioAccontoSaldo(m);
  if (!p) {
    return <span className="text-xs text-muted-foreground">{t("Senza prezzo")}</span>;
  }
  const Icona = ICONA_FONTE[p.fonte] ?? PenLine;
  const delta = attuale && m.standard_cost && m.standard_cost > 0 ? (attuale.prezzo - m.standard_cost) * m.quantity : 0;
  const fonte = `${t(ETICHETTA_FONTE_PREZZO[p.fonte])}${attuale ? "" : " " + t("(proposto)")}`;
  const spiegazione = [
    `${formatCurrency(p.prezzo)}/${quantitaLeggibile(1, m.unita_misura).unita} · ${fonte}`,
    p.dettaglio,
    attuale ? null : t("Si scrive con «Usa i prezzi proposti»"),
    m.standard_cost && m.standard_cost > 0 ? t("Listino {importo}", { importo: formatCurrency(m.standard_cost) }) : null,
    Math.abs(delta) > 0.005 ? (delta > 0 ? t("Sopra il listino di {importo}", { importo: formatCurrency(Math.abs(delta)) }) : t("Sotto il listino di {importo}", { importo: formatCurrency(Math.abs(delta)) })) : null,
  ].filter(Boolean).join("\n");
  return (
    <div className="flex flex-col items-end leading-tight">
      <span className={cn("inline-flex items-center gap-1 tabular-nums", attuale ? "text-foreground" : "italic text-primary")}>
        <Suggerimento testo={spiegazione}>
          <span tabIndex={0} className="inline-flex text-muted-foreground" aria-label={t("Prezzo: {fonte}", { fonte })}>
            <Icona className="h-3 w-3" aria-hidden />
          </span>
        </Suggerimento>
        {/* La freccia sta prima della cifra: dopo, spostava gli importi e la colonna non era più in riga. */}
        {Math.abs(delta) > 0.005 && <span className={cn("text-[11px]", delta > 0 ? "text-red-600" : "text-emerald-600")} aria-hidden>{delta > 0 ? "▲" : "▼"}</span>}
        {formatCurrency(p.prezzo * m.quantity)}
      </span>
      {m.is_paid ? (
        <span className="text-[11px] text-emerald-700 dark:text-emerald-400">{t("Pagato")}</span>
      ) : rate ? (
        <span className="flex flex-col items-end whitespace-nowrap text-[11px] tabular-nums text-muted-foreground" title={t("Acconto {acconto} · Saldo {saldo}", { acconto: formatCurrency(rate.acconto), saldo: formatCurrency(rate.saldo) })}>
          <span className={rate.accontoPagato ? "text-emerald-700 dark:text-emerald-400" : undefined}>{t("Acconto")} {rate.accontoPagato ? "✓" : "—"}</span>
          <span className={rate.saldoPagato ? "text-emerald-700 dark:text-emerald-400" : undefined}>
            {t("Saldo")} {rate.saldoPagato ? "✓" : rate.saldoPrevisto ? dataBreve(rate.saldoPrevisto) : "—"}
          </span>
        </span>
      ) : m.deposit_paid ? (
        <span className="text-[11px] text-orange-800 dark:text-orange-300">{t("Acconto pagato")}</span>
      ) : null}
    </div>
  );
}

function OrdineArrivo({ m, info, oda, inRitardo }: { m: MaterialeFase; info: InfoStatoMateriale; oda: { file_name: string; file_url: string } | null; inRitardo: boolean }) {
  const t = useT();
  const [primo, ...altri] = info.ordini;
  const arrivo = primo?.arrivo ?? m.delivery_date ?? null;
  if (!primo && !arrivo && !oda) return <span className="text-xs text-muted-foreground max-sm:hidden">—</span>;
  return (
    <div className="flex min-w-0 items-center gap-x-1.5 leading-tight">
      {primo && (
        <span className="truncate text-xs font-medium tabular-nums" title={primo.data ? t("del {data}", { data: dataBreve(primo.data) }) : undefined}>
          {primo.numero}
          {altri.length > 0 && (
            <Suggerimento testo={info.ordini.map((o) => `${o.numero}${o.stato ? ` · ${ODA_STATUS_LABELS[o.stato] ? t(ODA_STATUS_LABELS[o.stato]) : o.stato}` : ""}`).join("\n")}>
              <span tabIndex={0} className="ml-1 text-muted-foreground">+{altri.length}</span>
            </Suggerimento>
          )}
        </span>
      )}
      <span className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground tabular-nums">
        {/* La data dell'ordine sta al passaggio sul numero: in riga conta quando arriva (25/12/2026). */}
        {arrivo && <span className={inRitardo ? "font-medium text-red-700 dark:text-red-400" : undefined}>{t("arrivo {data}", { data: dataBreve(arrivo) })}{inRitardo ? ` · ${t("in ritardo")}` : ""}</span>}
        {oda && (
          <button type="button" onClick={() => openAttachmentInTab(oda.file_url)} aria-label={t("Scarica l'ODA allegato: {nome}", { nome: oda.file_name })}
            className="inline-flex items-center gap-0.5 rounded border px-1 text-[11px] text-foreground hover:bg-muted">
            <Paperclip className="h-2.5 w-2.5" aria-hidden />{t("ODA allegato")}
          </button>
        )}
      </span>
    </div>
  );
}

/** Quanto il cantiere ha posato, dai rapportini approvati: per fase al passaggio. */
function Posa({ m, consumo, saldo, dalMagazzino = 0, nomeFase, onInstallato, onRientro }: {
  m: MaterialeFase; consumo: ConsumoArticolo | undefined; saldo?: SaldoCantiere; nomeFase: (id: string | null) => string; onInstallato?: () => void;
  /** Presi dal magazzino con un'uscita che non dice l'articolo: i saldi non li contano, in cantiere ci sono. */
  dalMagazzino?: number;
  /** Con questo, quello che avanza si fa rientrare in magazzino. */
  onRientro?: (avanzano: number, posati: number) => void;
}) {
  const t = useT();
  if (!consumo && !saldo && !dalMagazzino) return null;
  const rientrati = saldo?.rientrati ?? 0;
  const posati = saldo?.disponibili != null ? saldo.usati : consumo?.posati ?? 0;
  const avanzo = saldo?.disponibili ?? 0;
  const consegnati = (saldo?.consegnati ?? 0) + dalMagazzino;
  // null = quantità o unità che non si confrontano: si dice, non si calcola.
  const inCantiere = saldo && saldo.disponibili == null ? null : (saldo ? avanzo : -posati) + dalMagazzino;
  const b = bilancioPosa(m.quantity, m.unita_misura, posati, rientrati);
  const unita = quantitaLeggibile(1, m.unita_misura).unita;
  const dettaglio = [
    dalMagazzino && saldo ? t("Dal fornitore: {quantita} {unita}", { quantita: numero(saldo.consegnati), unita }) : null,
    dalMagazzino ? t("Dal magazzino: {quantita} {unita}", { quantita: numero(dalMagazzino), unita }) : null,
    ...[...(consumo?.perFase ?? new Map()).entries()].map(([f, q]) => `${nomeFase(f)}: ${numero(q)} ${unita}`),
    ...[...(consumo?.altreUnita ?? new Map()).entries()].map(([u, q]) => t("In un'altra unità: {quantita} {unita}", { quantita: numero(q), unita: u })),
    ...[...(consumo?.componenti ?? new Map()).values()].map(c => `${c.nome}: ${numero(c.quantita)} ${c.unita}`),
    rientrati ? t("Rientrati in magazzino: {quantita} {unita}", { quantita: numero(rientrati), unita }) : null,
    consumo ? t(consumo.rapportini === 1 ? "Da {n} rapportino approvato" : "Da {n} rapportini approvati", { n: consumo.rapportini }) : null,
  ].filter(Boolean).join("\n");
  const altre = [...(consumo?.altreUnita ?? new Map()).entries()];
  const testo = b.confrontabile && (posati > 0 || rientrati > 0 || !!saldo || dalMagazzino > 0)
    ? <>{t("Posati {posati} di {totale}", { posati: numero(posati), totale: numero(m.quantity) })}{(saldo || dalMagazzino > 0) && <> · {inCantiere == null
        ? <span className="text-orange-800 dark:text-orange-300">{t("Verifica quantità e unità")}</span>
        : <>{t("{n} consegnati", { n: numero(consegnati) })} · {inCantiere < 0
          ? <span className="text-orange-800 dark:text-orange-300">{t("{n} da riconciliare", { n: numero(-inCantiere) })}</span>
          : t("{n} disponibili in cantiere", { n: numero(inCantiere) })}</>}</>}{b.oltre && <span className="text-red-700 dark:text-red-400"> · {t("oltre il previsto")}</span>}</>
    : altre.length ? <>{t("Usati {elenco}", { elenco: altre.map(([u, q]) => `${numero(q)} ${u}`).join(", ") })}</>
    : consumo?.componenti.size ? <>{t(consumo.componenti.size === 1 ? "{n} prodotto posato" : "{n} prodotti posati", { n: consumo.componenti.size })}</> : null;
  if (!testo) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground tabular-nums">
      <Suggerimento testo={dettaglio}><span tabIndex={0} className="underline decoration-dotted underline-offset-2">{testo}</span></Suggerimento>
      {avanzo >= 1 && onRientro && (
        <button type="button" onClick={() => onRientro(avanzo, posati)} className="tap-compact font-medium text-foreground underline underline-offset-2">
          {t("Fai rientrare {quantita}", { quantita: numero(avanzo) })}
        </button>
      )}
      {b.tuttoPosato && onInstallato && (
        <button type="button" onClick={onInstallato} className="tap-compact font-medium text-emerald-700 underline underline-offset-2 dark:text-emerald-400">
          {t("Segna installato")}
        </button>
      )}
    </span>
  );
}

/**
 * Lo stato della riga. Chi può modificare la commessa la clicca e sceglie il
 * passo; quelli che decide un documento (offerta, ordine) restano spenti con
 * il motivo accanto.
 */
function PillolaStato({ info, m, spiegazione, onCambia }: {
  info: InfoStatoMateriale; m: MaterialeFase; spiegazione: string; onCambia?: (status: string) => void;
}) {
  const t = useT();
  const classe = cn("inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-medium", COLORE_STATO[info.stato]);
  const etichetta = t(ETICHETTA_STATO_MATERIALE[info.stato]);
  if (!onCambia) {
    return spiegazione
      ? <Suggerimento testo={spiegazione}><span tabIndex={0} className={classe}>{etichetta}</span></Suggerimento>
      : <span className={classe}>{etichetta}</span>;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={cn(classe, "tap-compact hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
          aria-label={t("Stato di {nome}: {stato}. Cambia", { nome: m.name, stato: etichetta })}>
          {etichetta}<ChevronDown className="h-3 w-3 opacity-70" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {spiegazione && <DropdownMenuLabel className="whitespace-pre-line text-xs font-normal text-muted-foreground">{spiegazione}</DropdownMenuLabel>}
        {spiegazione && <DropdownMenuSeparator />}
        {passiScegliibili(info, !!m.supplier_rfq_item_id).map((p) => (
          <DropdownMenuItem key={p.stato} disabled={!p.status || p.attuale} onSelect={() => p.status && onCambia(p.status)}
            className="flex-col items-start gap-0">
            <span className="flex items-center gap-2">
              <span className={cn("h-2 w-2 rounded-full", COLORE_BARRA[p.stato])} aria-hidden />
              {t(ETICHETTA_STATO_MATERIALE[p.stato])}
              {p.attuale && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-label={t("attuale")} />}
            </span>
            {p.motivo && !p.attuale && <span className="pl-4 text-[11px] text-muted-foreground">{p.motivo}</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Un bene su misura: una voce sola, che si apre sulle sue posizioni. */
function GruppoPosizioni({ voce, canViewCosts, riga, colonne }: {
  voce: Extract<VoceElenco<MaterialeFase>, { tipo: "gruppo" }>;
  canViewCosts: boolean;
  riga: (m: MaterialeFase) => ReactNode;
  /** Sta dentro la tabella: la testata prende tutta la larghezza, le posizioni sono righe vere. */
  colonne: number;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return (
    <>
      <tr className="block sm:table-row">
        <td colSpan={colonne} className="block p-0 sm:table-cell">
          <button type="button" aria-expanded={aperto} onClick={() => setAperto((a) => !a)}
            className="flex w-full items-center gap-2 border-t px-3 py-2 text-left hover:bg-muted/30">
            <ChevronRight className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", aperto && "rotate-90")} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{voce.nome} · {voce.pezzi} pz</span>
            <span className="shrink-0 text-xs text-muted-foreground">{t(voce.righe.length === 1 ? "{n} posizione" : "{n} posizioni", { n: voce.righe.length })}</span>
            {canViewCosts && <span className="shrink-0 text-sm tabular-nums">{voce.costo > 0 ? formatCurrency(voce.costo) : <span className="text-xs text-muted-foreground">{t("da definire")}</span>}</span>}
          </button>
        </td>
      </tr>
      {aperto && voce.righe.map(({ riga: m }) => riga(m))}
    </>
  );
}

/** Le colonne scelte della tabella (07/12/2026): le righe le leggono da qui, ovunque siano disegnate. */
const ColonneMateriali = createContext<ReturnType<typeof useTabellaAScelta<MaterialeFase>> | null>(null);

function RigaMateriale({
  m, selezionato, onSeleziona, modificabile, tecnico, nomeFornitore, onQuantita, onSpecifiche, canViewCosts, proposto, azioni, oda, onCambiaStato, etichettaFase, posa, verifica, titolo, arrivo, inRitardo = false, inSelezione = false,
}: {
  /** «Arrivato?»: apre l'arrivo dell'ordine, accanto allo stato. */
  arrivo?: ReactNode;
  inRitardo?: boolean;
  /** Sul telefono le caselle compaiono solo mentre si sta scegliendo. */
  inSelezione?: boolean;
  /** Al posto del nome: dentro un gruppo su misura contano riferimento e misure. */
  titolo?: string;
  /** Con questo la pillola dello stato si clicca e propone i passi scegliibili. */
  onCambiaStato?: (status: string) => void;
  /** La fase scritta sopra il nome, quando la fase ha solo questa riga e non ha un'intestazione. */
  etichettaFase?: ReactNode;
  /** Quanto il cantiere ha posato (rapportini approvati) e quanto è rientrato in magazzino. */
  posa?: ReactNode;
  /** «Verifica dati», sotto lo stato: nella colonna dei comandi, larga 40 px, finiva sopra l'importo. */
  verifica?: ReactNode;
  /** L'ordine d'acquisto allegato alla riga, se c'è: si scarica con un clic. */
  oda: { file_name: string; file_url: string } | null;
  m: MaterialeFase;
  selezionato: boolean;
  onSeleziona: (v: boolean) => void;
  modificabile: boolean;
  tecnico: boolean;
  nomeFornitore: string | null;
  onQuantita: (q: number) => void;
  onSpecifiche?: (value:string) => void;
  canViewCosts: boolean;
  proposto: PrezzoProposto | undefined;
  azioni: ReactNode;
}) {
  const t = useT();
  const colonneScelte = useContext(ColonneMateriali);
  const [bozza, setBozza] = useState<string | null>(null);
  // Sul telefono la riga dice cosa, quanto, a che punto e quanto costa; ordine, fornitore, posa e comandi si aprono toccando il nome.
  const telefono = useIsMobile();
  const [estesa, setEstesa] = useState(false);
  const chiusa = telefono && !estesa;
  const materiale = eMateriale(m);
  const info = infoStato(m);
  const calcolata = m.quantita_calcolata != null && Math.abs(Number(m.quantita_calcolata) - m.quantity) > 0.005 ? Number(m.quantita_calcolata) : null;
  const salva = () => {
    if (bozza == null) return;
    const letta = parseDecimalITStrict(bozza);
    setBozza(null);
    // kg, m², m³ si comprano coi decimali; cad e pz a pezzi interi.
    if (Number.isFinite(letta) && !Number.isInteger(letta) && siCompraAPezzi(m.unita_misura)) {
      toast.error(t("In {unita} si compra a pezzi interi", { unita: m.unita_misura ?? "pz" }), {
        description: t("Il valore non è stato modificato."),
      });
      return;
    }
    const q = Math.round(letta * 10000) / 10000;
    if (Number.isFinite(q) && q > 0 && q !== Number(m.quantity)) onQuantita(q);
  };
  const oltre = (m.ordinata ?? 0) > m.quantity && m.quantity > 0;
  // I materiali generati dal computo hanno la stessa frase in descrizione e specifiche:
  // si scrive una volta sola (14/11/2026).
  const descrizioneGrezza = descrizioneVisibile(m.name, m.description);
  const descrizione = descrizioneGrezza && descrizioneGrezza !== m.specifiche?.replace(/\s+/g, " ").trim() ? descrizioneGrezza : null;
  const qta = quantitaLeggibile(m.quantity, m.unita_misura, info.unitaDaVerificare?.unitaOrdine);
  const tooltipStato = [
    info.dettaglio,
    m.status ? t("Riga: {stato}", { stato: t(statusConfig(m.status).label) }) : null,
    ...info.ordini.map((o) => `${o.numero}${o.stato ? `: ${ODA_STATUS_LABELS[o.stato] ? t(ODA_STATUS_LABELS[o.stato]) : o.stato}` : ""}`),
    oltre ? t("Ordinati {ordinati} su {previsti} previsti", { ordinati: numero(m.ordinata), previsti: numero(m.quantity) }) : null,
  ].filter(Boolean).join("\n");
  const fornitore = materiale && (nomeFornitore
            ? <span className="truncate text-foreground/80 sm:max-w-[12rem]">{nomeFornitore}</span>
            : info.stato === "da_ordinare" ? <span>{t("Fornitore da scegliere")}</span> : null);
  const dettagli = <>
          {onSpecifiche && modificabile
            ? <Input aria-label={t("Specifiche di {nome}", { nome: m.name })} className="h-7 min-w-32 max-w-sm text-xs" key={m.specifiche ?? ""} defaultValue={m.specifiche ?? ""}
                onBlur={(e) => { if (e.currentTarget.value !== (m.specifiche ?? "")) onSpecifiche(e.currentTarget.value); }} />
            : m.specifiche && <span className="min-w-0 truncate !shrink">{m.specifiche}</span>}
          {descrizione && (
            <Suggerimento testo={descrizione} lato="bottom"><span tabIndex={0} className="min-w-0 truncate !shrink">{descrizione}</span></Suggerimento>
          )}
          {materiale && m.ordinabile && m.quantitaResidua != null && m.quantitaResidua < m.quantity && (
            <span className="font-medium text-foreground/80">{t("Da ordinare {quantita} {unita}", { quantita: numero(m.quantitaResidua), unita: qta.unita })}</span>
          )}
          {calcolata != null && <span>{t("calcolata {n}", { n: numero(calcolata) })}</span>}
          <Provenienza m={m} />
          {m.stock_item_id && <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><Warehouse className="h-3 w-3" aria-hidden />{t("Da giacenza")}</span>}
          {m.posizioni && m.posizioni.length > 0 && (
            <Suggerimento testo={m.posizioni.map((po) => `${po.descrizione}${po.misure ? ` · ${po.misure}` : ""} ×${po.quantita}`).join("\n")} lato="bottom">
              <span tabIndex={0} className="underline decoration-dotted underline-offset-2">{t(m.posizioni.length === 1 ? "{n} posizione" : "{n} posizioni", { n: m.posizioni.length })}</span>
            </Suggerimento>
          )}
          {m.avviso && (
            <Suggerimento testo={m.avviso}>
              <span tabIndex={0} className="inline-flex items-center gap-1 text-orange-800 dark:text-orange-300" aria-label={t("Attenzione: {avviso}", { avviso: m.avviso })}>
                <AlertTriangle className="h-3 w-3" aria-hidden />{t("Da verificare")}
              </span>
            </Suggerimento>
          )}
  </>;

  return (
    // Sul telefono la riga sta in tre linee: nome e ⋯, poi quantità, stato e importo, poi chi e quale ordine
    // (il ::before va a capo); da 640 px in su è una riga di tabella, alta sempre uguale.
    <tr className={cn("relative flex flex-wrap items-center gap-x-2 gap-y-1 border-t py-2 pr-3 materiali-riga hover:bg-muted/40 sm:table-row sm:p-0 sm:[&>td]:h-10 sm:[&>td]:px-1.5 sm:[&>td]:py-1 sm:[&>td]:align-middle",
      "max-sm:before:order-4 max-sm:before:basis-full max-sm:before:content-[''] max-sm:[&>td]:order-3", inSelezione ? "pl-11" : "pl-3")}>
      {(() => {
        const celle: Record<string, ReactNode> = {
          selezione: (
      <td className={cn("max-sm:absolute max-sm:left-3 max-sm:top-2.5 sm:!pl-3", !inSelezione && "max-sm:hidden")}>
        <Checkbox className="block" checked={selezionato} onCheckedChange={(v) => onSeleziona(!!v)} aria-label={t("Seleziona {nome}", { nome: m.name })} />
      </td>
          ),
          materiale: (
      <td className="materiali-nome min-w-0 flex-1 max-sm:!order-1 max-sm:basis-[calc(100%-3.75rem)]">
        {etichettaFase}
        {/* Il nome, poi quello che ne sa il cantiere. Fornitore e dettagli hanno la loro colonna (24/12/2026);
            sul telefono la riga va a capo e stanno sotto il nome, su una riga sola. */}
        <p className="line-clamp-2 break-words text-sm font-medium text-foreground sm:!inline-block sm:!max-w-[15.5rem] sm:align-middle" title={titolo ?? m.name}>
          {telefono ? <button type="button" aria-expanded={estesa} onClick={() => setEstesa(v => !v)} className={cn("rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", chiusa && "after:absolute after:inset-0 after:content-['']")}>
            {titolo ?? m.name}
            {chiusa && m.avviso && <AlertTriangle className="ml-1.5 inline size-3.5 text-orange-800 dark:text-orange-300" aria-label={t("Attenzione: {avviso}", { avviso: m.avviso })} />}
          </button> : titolo ?? m.name}
          {!materiale && <span className="ml-2 rounded bg-muted px-1.5 text-[11px] font-normal text-muted-foreground">{ETICHETTA_NATURA[m.natura_riga ?? ""] ? t(ETICHETTA_NATURA[m.natura_riga ?? ""]) : m.natura_riga}</span>}
        </p>
      </td>
          ),
          fornitore: (
      <td className={cn("text-xs text-muted-foreground max-sm:!order-5 max-sm:min-w-0 max-sm:flex-1 max-sm:basis-24 max-sm:truncate", (!fornitore || chiusa) && "max-md:hidden max-sm:hidden")}>{fornitore || "—"}</td>
          ),
          dettagli: (
      <td className={cn("max-sm:!order-5 max-sm:min-w-0 max-sm:max-w-full max-sm:empty:hidden", chiusa && "max-sm:hidden")}>
        <div className="sm:flex sm:items-center sm:gap-x-2">
          <div className="flex max-w-[26rem] items-center gap-x-2 overflow-hidden whitespace-nowrap text-xs text-muted-foreground empty:hidden [&>*]:shrink-0">{dettagli}</div>
          {/* Sotto il nome allargava la colonna o faceva una seconda riga (25/12/2026). */}
          {posa}
        </div>
      </td>
          ),
          quantita: (
      <td className="whitespace-nowrap text-sm tabular-nums sm:text-right">
        {modificabile && !chiusa ? (
          <label className="inline-flex items-center gap-1">
            <span className="sr-only">{t("Quantità di {nome}", { nome: m.name })}</span>
            <Input
              // «decimal»: sul telefono la tastiera ha la virgola, per scrivere 12,4 kg.
              inputMode="decimal"
              className="h-8 w-[4.5rem] sm:h-7 rounded-md border-transparent bg-muted/30 px-2 text-right tabular-nums hover:border-input focus:border-primary focus:bg-background"
              value={bozza ?? String(Number(m.quantity)).replace(".", ",")}
              onChange={(e) => setBozza(e.target.value)}
              onBlur={salva}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              title={tecnico ? t("Correzione del tecnico") : undefined}
            />
            <span className="max-w-[3.25rem] truncate text-xs text-muted-foreground sm:w-9 sm:text-left">{qta.unita}</span>
          </label>
        ) : qta.numero ? (
          // Stesse misure del campo: le cifre stanno in colonna, che la riga si possa scrivere o no.
          <span className="inline-flex items-center gap-1"><span className="sm:w-[4.5rem] sm:px-2 sm:text-right">{qta.numero}</span><span className="truncate text-xs text-muted-foreground sm:w-9 sm:text-left">{qta.unita}</span></span>
        ) : <span className="text-xs text-muted-foreground">{qta.unita}</span>}
      </td>
          ),
          ordine: (
      <td className={cn("min-w-0 max-sm:!order-5", (!(info.ordini.length || m.delivery_date || oda) || (chiusa && !inRitardo)) && "max-sm:hidden")}>{materiale ? <OrdineArrivo m={m} info={info} oda={oda} inRitardo={inRitardo} /> : null}</td>
          ),
          stato: (
      <td>
        {materiale ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <PillolaStato info={info} m={m} spiegazione={tooltipStato} onCambia={chiusa ? undefined : onCambiaStato} />
            {arrivo}
            {info.dettaglio && !chiusa && <span className="text-[11px] text-muted-foreground">{info.dettaglio}</span>}
            {!chiusa && verifica}
          </div>
        ) : m.status && m.status !== "da_ordinare" ? (
          <span className="text-xs text-muted-foreground">{t(statusConfig(m.status).label)}</span>
        ) : null}
      </td>
          ),
          ...(canViewCosts ? { importo: (
        <td className="text-right text-sm max-sm:ml-auto">{materiale ? <Importo m={m} proposto={proposto} /> : null}</td>
          ) } : {}),
          azioni: (
      <td className="materiali-azioni shrink-0 max-sm:!order-2 sm:!pr-2 sm:text-right">{chiusa ? <ChevronDown className="mx-1.5 size-4 text-muted-foreground" aria-hidden /> : azioni}</td>
          ),
        };
        return colonneScelte ? colonneScelte.celle(celle) : Object.entries(celle).map(([k, c]) => <Fragment key={k}>{c}</Fragment>);
      })()}
    </tr>
  );
}

interface SezioneProps {
  fase: FaseMateriali;
  righe: MaterialeFase[];
  colonne: number;
  permessi: PermessiMateriali;
  canViewCosts: boolean;
  selezione: Set<string>;
  setSelezione: (s: Set<string>) => void;
  nomeFornitore: (id: string | null) => string | null;
  onAzione: (azione: AzioneFase) => void;
  onOrdina: () => void;
  strumenti?: ReactNode;
  onQuantita: (m: MaterialeFase, q: number, tecnico: boolean) => void;
  onSpecifiche?: (m:MaterialeFase,value:string) => void;
  aperta: boolean;
  onApri: () => void;
  /** La fase scelta nella colonna: la testata c'è sempre, il nome non si ripete sulla riga. */
  scelta?: boolean;
  proposte: Map<string, PrezzoProposto>;
  onAggiungi?: () => void;
  azioniRiga: (m: MaterialeFase) => ReactNode;
  allegatoOdaDi: (m: MaterialeFase) => { file_name: string; file_url: string } | null;
  cambiaStatoDi: (m: MaterialeFase) => ((status: string) => void) | undefined;
  posaDi: (m: MaterialeFase) => ReactNode;
  verificaDi: (m: MaterialeFase) => ReactNode;
  arrivoDi: (m: MaterialeFase) => ReactNode;
  inRitardo: (m: MaterialeFase) => boolean;
}

function SezioneFase({
  fase, righe, colonne, permessi, canViewCosts, selezione, setSelezione, nomeFornitore, onAzione, onOrdina, onQuantita, onSpecifiche, aperta, onApri, scelta = false, proposte,
  onAggiungi, azioniRiga, allegatoOdaDi, cambiaStatoDi, posaDi, verificaDi, arrivoDi, inRitardo, strumenti,
}: SezioneProps) {
  const t = useT();
  const telefono = useIsMobile();
  const stato = fase.validazione?.stato ?? null;
  // Conteggi, validazione e importi contano i materiali: lavorazioni e descrizioni no.
  const materiali = fase.materiali.filter(eMateriale);
  const conteggio = contaStati(materiali.map((m) => infoStato(m).stato));
  const daOrdinare = STATI_DA_ORDINARE.reduce((n, s) => n + conteggio[s], 0);
  const stima = totaleStimato(materiali, proposte);
  const { principale, secondarie } = azionePrincipaleFase(stato, permessi, {
    haFase: !!fase.id,
    daOrdinare,
    senzaQuantita: materiali.filter((m) => !(m.quantity > 0)).length,
    inAcquisto: conteggio.totale - conteggio.da_ordinare,
  });
  const pillola = pillolaValidazione(fase.validazione);
  const modificabile = puoModificareMateriali(stato, permessi);
  const tecnico = permessi.materialActions
    ? permessi.materialActions.correct(stato)&&(!permessi.canEditOrders||(stato==='da_validare'&&!permessi.canValidateBom))
    : stato === "da_validare" && permessi.canValidateBom && !permessi.canEditOrders;
  const ids = righe.map((m) => m.id);
  const tutti = ids.length > 0 && ids.every((id) => selezione.has(id));
  const nota = pillola === "rimandata" ? fase.validazione?.note_validazione : null;
  const spiegazione = stato === "da_validare" ? spiegazioneFase(stato, permessi) : null;
  const altre = fase.materiali.length - materiali.length;
  const riassunto = riassuntoStati(conteggio, t);
  // La fase senza validazione non ha pulsanti di validazione nell'intestazione.
  const esegui = (a: AzionePrincipale) => (a === "ordina" ? onOrdina() : onAzione(a));

  const seleziona = (id: string, v: boolean) => {
    const s = new Set(selezione);
    if (v) s.add(id); else s.delete(id);
    setSelezione(s);
  };
  const riga = (m: MaterialeFase, etichettaFase?: ReactNode, titolo?: string) => (
    <RigaMateriale
      key={m.id}
      m={m}
      titolo={titolo}
      selezionato={selezione.has(m.id)}
      onSeleziona={(v) => seleziona(m.id, v)}
      modificabile={modificabile && infoStato(m).stato === "da_ordinare" && eMateriale(m)}
      tecnico={tecnico}
      nomeFornitore={nomeFornitore(m.fornitore_id ?? m.supplier_id)}
      onQuantita={(q) => onQuantita(m, q, tecnico)}
      onSpecifiche={onSpecifiche?value=>onSpecifiche(m,value):undefined}
      canViewCosts={canViewCosts}
      proposto={proposte.get(m.id)}
      azioni={azioniRiga(m)}
      oda={allegatoOdaDi(m)}
      onCambiaStato={cambiaStatoDi(m)}
      etichettaFase={etichettaFase}
      posa={eMateriale(m) ? posaDi(m) : null}
      verifica={verificaDi(m)}
      arrivo={arrivoDi(m)}
      inRitardo={inRitardo(m)}
      inSelezione={selezione.size > 0}
    />
  );

  // Una fase con un solo materiale e niente da decidere non ha bisogno di
  // un'intestazione da aprire: la riga dice già tutto, con la fase sopra il nome.
  const compatta = !scelta && righe.length === 1 && fase.materiali.length === 1 && !pillola && !principale && secondarie.length === 0;
  if (compatta) {
    return (
      <tbody aria-label={t("Fase {nome}", { nome: fase.nome })} className="block border-t first:border-t-0 sm:table-row-group">
        {riga(righe[0], (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <span className="truncate">{fase.nome}</span>
            {!telefono && strumenti}
            {onAggiungi && !telefono && (
              <button type="button" onClick={onAggiungi} aria-label={t("Aggiungi un articolo in {fase}", { fase: fase.nome })}
                className="tap-compact inline-flex h-4 w-4 items-center justify-center rounded hover:bg-muted hover:text-foreground">
                <Plus className="h-3 w-3" aria-hidden />
              </button>
            )}
          </span>
        ))}
      </tbody>
    );
  }

  return (
    <tbody aria-label={t("Fase {nome}", { nome: fase.nome })} className="block border-t first:border-t-0 sm:table-row-group">
      <tr className="block bg-muted sm:table-row">
        <th scope="colgroup" colSpan={colonne} className="materiali-testa-fase block px-3 py-1.5 text-left font-normal sm:table-cell">
          {/* Sul telefono il ::before manda a capo barra e conteggi: prima linea solo nome e pulsanti. */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 max-sm:before:order-1 max-sm:before:basis-full max-sm:before:content-['']">
            <Checkbox
              className={cn(!selezione.size && "max-sm:hidden")}
              checked={tutti}
              onCheckedChange={(v) => {
                const s = new Set(selezione);
                for (const id of ids) { if (v) s.add(id); else s.delete(id); }
                setSelezione(s);
              }}
              aria-label={t("Seleziona tutte le righe di {fase}", { fase: fase.nome })}
              disabled={!ids.length}
            />
            <button type="button" onClick={onApri} aria-expanded={aperta} aria-label={aperta ? t("Chiudi la fase {fase}", { fase: fase.nome }) : t("Apri la fase {fase}", { fase: fase.nome })}
              className="flex min-w-0 items-center gap-1.5 rounded text-left max-sm:flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {aperta ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
              <span className="truncate text-sm font-semibold text-foreground max-md:line-clamp-2 max-md:whitespace-normal">{fase.nome}</span>
            </button>
            <BarraFase conteggio={conteggio} />
            <span className="text-xs text-muted-foreground tabular-nums max-sm:order-2">
              {(!telefono || !riassunto) && t(conteggio.totale === 1 ? "{n} materiale" : "{n} materiali", { n: conteggio.totale })}{altre > 0 ? " · " + t(altre === 1 ? "{n} altra riga" : "{n} altre righe", { n: altre }) : ""}
              {riassunto ? `${telefono && !altre ? "" : " · "}${riassunto}` : null}
            </span>
            {canViewCosts && stima.totale > 0 && (
              <span className="text-xs font-medium tabular-nums text-foreground max-sm:order-2 max-sm:ml-auto">{stima.proposto > 0 ? t("stima {importo}", { importo: formatCurrency(stima.totale) }) : formatCurrency(stima.totale)}</span>
            )}
            {pillola && (
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium max-sm:order-2", COLORE_PILLOLA[pillola])}>{t(ETICHETTA_PILLOLA[pillola])}</span>
            )}
            {/* Resta in vista anche quando la tabella si trascina di lato. */}
            <div className="ml-auto flex items-center gap-1 sm:sticky sm:right-0 sm:bg-muted sm:pl-2 sm:pr-1">
              {!telefono && strumenti}
              {principale && (!telefono || aperta) && (
                <Button size="sm" className="tap-compact h-8 px-2.5 text-xs sm:h-7" variant={principale === "valida" ? "default" : "outline"} onClick={() => esegui(principale)}>
                  {(() => { const I = ICONA_AZIONE[principale]; return <I className="mr-1 h-3.5 w-3.5" aria-hidden />; })()}
                  {t(ETICHETTA_AZIONE_PRINCIPALE[principale])}
                </Button>
              )}
              {principale === "valida" && (!telefono || aperta) && secondarie.includes("rimanda") && (
                <Button size="sm" variant="outline" className="tap-compact h-8 px-2.5 text-xs sm:h-7" onClick={() => onAzione("rimanda")}>
                  <Undo2 className="h-3.5 w-3.5" aria-hidden />{t(ETICHETTA_AZIONE_PRINCIPALE.rimanda)}
                </Button>
              )}
              {principale !== "valida" && (!telefono || aperta) && secondarie.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon" variant="ghost" className="tap-compact h-8 w-8 sm:h-7 sm:w-7" aria-label={t("Altre azioni sulla fase {fase}", { fase: fase.nome })}>
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {secondarie.map((a) => (
                      <DropdownMenuItem key={a} onSelect={() => onAzione(a)}>{t(ETICHETTA_AZIONE_PRINCIPALE[a])}</DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {onAggiungi && (
                <Button size="icon" variant="outline" className="tap-compact h-8 w-8 max-md:hidden sm:h-7 sm:w-7" onClick={onAggiungi} aria-label={t("Aggiungi un articolo in {fase}", { fase: fase.nome })}>
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
          {aperta && (nota || spiegazione) && (
            <p className={cn("mt-1 rounded px-2 py-1 text-xs", nota ? "bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200" : "text-muted-foreground")}>
              {nota ? <>{t("Rimandati indietro dal tecnico: «{nota}»", { nota })}</> : spiegazione}
            </p>
          )}
        </th>
      </tr>
      {aperta && (righe.length ? raggruppaRighe(righe).map((voce) => voce.tipo === "riga" ? riga(voce.riga) : (
        <GruppoPosizioni key={voce.gruppoId} voce={voce} canViewCosts={canViewCosts} colonne={colonne}
          riga={(m) => riga(m, undefined, [m.riferimento, misureLeggibili(m.misure_da_ordinare ?? m.misure_preventivo)].filter(Boolean).join(" · ") || m.name)} />
      )) : (
        <tr className="block border-t sm:table-row">
          <td colSpan={colonne} className="block px-3 py-2 text-sm text-muted-foreground sm:table-cell">
            {fase.materiali.length ? t("Nessuna riga con questo filtro.") : t("Nessuna riga in questa fase.")}
          </td>
        </tr>
      ))}
    </tbody>
  );
}

export function MaterialiPerFase({ orderId, orderCode, editor, silvio, generaIniziale = false, computoIniziale, faseProposteIniziale, faseIniziale, ricercaIniziale = "" }: {
  orderId: string; orderCode?: string | null; editor?: EditorArticoli;
  /** Il bottone di Silvio, nella barra accanto ad «Aggiungi articolo». */
  silvio?: ReactNode;
  generaIniziale?: boolean;
  computoIniziale?: string;
  faseProposteIniziale?: string | null;
  faseIniziale?: string;
  ricercaIniziale?: string;
}) {
  const t = useT();
  const qc = useQueryClient();
  const perm = usePermissions();
  const authorization=useBomAuthorization();
  const [uscitaMerce, setUscitaMerce] = useState(false);
  const permessi: PermessiMateriali = {
    canEditOrders: !!perm.canEditOrders, canValidateBom: !!perm.canValidateBom, canManagePurchasing: !!perm.canManagePurchasing,
    ...(authorization.hasOverride?{materialActions:authorization}:{}),
  };
  const canViewCosts = !!perm.canViewCosts;
  const { fasi, isLoading, isError: erroreLettura, data: datiMateriali, refetch } = useMaterialiPerFase(orderId);
  // Rilettura fallita con dati già letti: si resta su quelli, i pop-up aperti qui sotto non si smontano (18/12/2026).
  const isError = erroreLettura && !datiMateriali;
  const azioni = useAzioniMateriali(orderId, orderCode);
  const { suppliers } = useOperationalSuppliers();
  const [selezione, setSelezione] = useState<Set<string>>(new Set());
  const [vista, setVista] = useState<VistaArticoli>("fasi");
  // Da 1280 px, come nelle Lavorazioni, le fasi stanno in colonna a sinistra: con cento fasi una tendina non basta (25/12/2026).
  const navigazioneInRiga = useSottoLarghezza(1280);
  const telefono = useIsMobile();
  const [strumentiAperti, setStrumentiAperti] = useState(false);
  const [gruppo, setGruppo] = useState(faseIniziale ?? "_tutti");
  const [cercaArticoli, setCercaArticoli] = useState(ricercaIniziale);
  /** Aperta/chiusa scelta a mano; le altre seguono la regola (chiuse se tutto è arrivato). */
  const [aperte, setAperte] = useState<Map<string, boolean>>(() => new Map(faseIniziale ? [[faseIniziale, true]] : []));
  const [mostraVuote, setMostraVuote] = useState(false);
  const [filtroStato, setFiltroStato] = useState<StatoMateriale | "in_ritardo" | null>(null);
  const [soloDaCompletare, setSoloDaCompletare] = useState(false);
  const [dettaglioUnita, setDettaglioUnita] = useState(false);
  const [rimando, setRimando] = useState<{ phaseId: string; nome: string;version?:string|null } | null>(null);
  const [nota, setNota] = useState("");
  const [offerta, setOfferta] = useState(false);
  const [modificaBulk, setModificaBulk] = useState(false);
  const [titoloOfferta, setTitoloOfferta] = useState("");
  const [fornitoriOfferta, setFornitoriOfferta] = useState<Set<string>>(new Set());
  const [genera, setGenera] = useState(generaIniziale);
  // Dalla Nuova Commessa con «Dal computo»: appena creata si apre l'anteprima, una volta sola.
  useEffect(() => {
    const u = new URL(window.location.href);
    if (u.searchParams.get("genera") !== "1") return;
    u.searchParams.delete("genera");
    window.history.replaceState(window.history.state, "", u);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGenera(true);
  }, []);
  const [tavole, setTavole] = useState(false);
  const [fabbisogno, setFabbisogno] = useState(false);
  // Il popup dei materiali proposti dal computo: si apre anche da solo dopo «Genera dal computo».
  const [confermaProposti, setConfermaProposti] = useState(faseProposteIniziale !== undefined);
  const [filtro, setFiltro] = useState<FiltroFonte>("tutti");
  const [ordine, setOrdine] = useState<Ordinamento>("posizione");
  const [richiesta, setRichiesta] = useState<RichiestaArticolo | null>(null);
  const [allegatiDi, setAllegatiDi] = useState<MaterialeFase | null>(null);
  const [daTogliere, setDaTogliere] = useState<MaterialeFase | null>(null);
  /** L'ordine di cui si sta segnando l'arrivo. */
  const [arrivoOda, setArrivoOda] = useState<string | null>(null);
  const [rientroDi, setRientroDi] = useState<{ id: string; nome: string; unita: string; avanzano: number; posati: number; quantita: number; rientrati: number; daGiacenza: boolean } | null>(null);

  const nomeFornitore = (id: string | null) => (id ? suppliers.find((s: { id: string }) => s.id === id)?.name ?? t("Fornitore") : null);
  const tutteRighe = useMemo(() => fasi.flatMap((f) => f.materiali), [fasi]);
  const tuttiMateriali = useMemo(() => tutteRighe.filter(eMateriale), [tutteRighe]);
  // Il computo letto ma i suoi materiali non ancora nella commessa (14/11/2026): su 260
  // commesse in quattro mesi, 252 senza materiali e «Genera dal computo» mai usato.
  // Lo si dice dove si guarda, con il pulsante accanto.
  const { effectiveCompany } = useAuth();
  const disponibilitaNavigazione = usePianoAcquistiComputo(effectiveCompany?.id ?? "", orderId, vista === "magazzino");
  const gruppiNavigazione = useMemo(() => gruppiNavigazioneArticoli(fasi, vista, suppliers,
    disponibilitaNavigazione.data?.magazzino, disponibilitaNavigazione.data?.codiciArticoli), [fasi, vista, suppliers, disponibilitaNavigazione.data]);
  const gruppiColonna = useMemo(() => {
    const daOrdinare = new Set(tuttiMateriali.filter(m => STATI_DA_ORDINARE.includes(infoStato(m).stato)).map(m => m.id));
    return gruppiNavigazione.map(g => ({ ...g, daOrdinare: g.articoli.filter(id => daOrdinare.has(id)).length }));
  }, [gruppiNavigazione, tuttiMateriali]);
  const gruppoScelto = gruppiNavigazione.find(g => g.id === gruppo);
  const idGruppo = new Set(gruppoScelto?.articoli ?? []);
  const cambiaVista = (v: VistaArticoli) => { setVista(v); setGruppo("_tutti"); setSelezione(new Set()); };
  const scegliGruppo = (id: string) => {
    setGruppo(id); setSelezione(new Set());
    if (id !== "_tutti") {
      const ids = new Set(gruppiNavigazione.find(g => g.id === id)?.articoli ?? []);
      setAperte(new Map(fasi.filter(f => f.materiali.some(m => ids.has(m.id)) || (vista === "fasi" && f.id === id)).map(f => [f.id ?? "_senza", true])));
    }
  };
  const computiCommessa = useComputiCommessa(orderId, effectiveCompany?.id ?? "");
  const computoLettoCommessa = (computiCommessa.data ?? []).find(computoLetto) ?? null;
  const nomeComputo = computoLettoCommessa ? (computoLettoCommessa.titolo || computoLettoCommessa.file_name) : null;
  const generatiDalComputo = tutteRighe.some((m) => m.origine_materiale === "computo");
  // Le proposte dal computo ancora da confermare (17/11/2026): se ci sono, l'invito a generare non serve.
  const proposti = useMaterialiProposti(orderId, permessi.canEditOrders);
  const invitoGenera = permessi.canEditOrders && !!computoLettoCommessa && !generatiDalComputo && !(proposti.data?.length);
  const scelti = tutteRighe.filter((m) => selezione.has(m.id));
  const sceltiMateriali = scelti.filter(eMateriale);
  const faseDi = (m: MaterialeFase) => fasi.find((f) => f.materiali.includes(m));
  const sceltiAcquistabili = sceltiMateriali.filter((m) => acquistabile(faseDi(m)?.validazione?.stato ?? null) && verificaDelMateriale(m)?.stato !== "da_verificare");
  const sceltiModificabili = sceltiMateriali.filter(m => puoModificareMateriali(faseDi(m)?.validazione?.stato ?? null, permessi)
    && puoModificareMateriali(faseDi(m)?.validazione?.stato??null,{...permessi,materialActions:undefined})
    && infoStato(m).stato === "da_ordinare" && !infoStato(m).ordini.length && !m.stock_item_id && !m.supplier_rfq_item_id);
  const sceltiDaCompletare = sceltiMateriali.filter(m => verificaDelMateriale(m)?.stato === "da_verificare");
  const sceltiDaValidare = sceltiMateriali.filter(m => !acquistabile(faseDi(m)?.validazione?.stato ?? null));
  const conteggio = contaStati(tuttiMateriali.map((m) => infoStato(m).stato));
  const puoComprare = permessi.canEditOrders || permessi.canManagePurchasing;
  // Il su misura non prende l'«ultimo prezzo con lo stesso nome»: ogni finestra ha le sue misure.
  const tuttiNormali = useMemo(() => tuttiMateriali.filter((m) => !m.gruppo_id), [tuttiMateriali]);
  const { proposte } = usePrezziProposti(orderId, tuttiNormali, canViewCosts);
  const applicaPrezzi = useApplicaPrezziProposti(orderId);
  const stima = totaleStimato(tuttiMateriali, proposte);
  const consumi = useConsumiMateriali(orderId, !!perm.canEditOrders && !!perm.canEditWarehouse);
  const perArticolo = useMemo(
    () => consumiPerArticolo(consumi.data?.rapportini ?? [], new Map(tuttiMateriali.map((m) => [m.id, { unita: m.unita_misura, stock: m.stock_item_id }]))),
    [consumi.data, tuttiMateriali],
  );
  const prelieviDi = useMemo(() => prelieviPerArticolo(consumi.data?.prelievi, tuttiMateriali), [consumi.data, tuttiMateriali]);
  const puoScrivere = !!editor && permessi.canEditOrders;
  // Chi registra un arrivo dalla pagina dell'ordine lo registra anche da qui: stessi permessi, stessa finestra.
  const puoSegnareArrivo = !perm.solaLettura && !!(perm.isAdmin || perm.canEditOrders || perm.canEditWarehouse || perm.canManagePurchasing);
  const attesi = useMemo(() => (puoSegnareArrivo ? ordiniInArrivo(datiMateriali?.copertura) : []), [puoSegnareArrivo, datiMateriali?.copertura]);
  const oggi = oggiRoma();
  const inRitardo = (m: MaterialeFase) => eMateriale(m) && arrivoInRitardo(infoStato(m), m.delivery_date, oggi);
  const nuovo = (phaseId: string | null) => setRichiesta({ tipo: "nuovo", phaseId, nonce: Date.now() });
  const inEditor = (m: MaterialeFase) => !!editor?.items.some((i) => i.id === m.id);
  const ordineStato = (m: MaterialeFase) => (eMateriale(m) ? SCALA_STATI.indexOf(infoStato(m).stato) : null);
  const tab = useTabellaAScelta<MaterialeFase>("commessa_materiali", [
    { chiave: "selezione", titolo: t("Selezione"), prima: true, nascosta: true, classe: "w-9 py-1.5 pl-3" },
    { chiave: "materiale", titolo: t("Materiale"), prima: true, valore: (m) => m.name },
    { chiave: "quantita", titolo: t("Q.tà"), destra: true, classe: "w-28", valore: (m) => Number(m.quantity) },
    // A che punto è sta accanto al nome e alla quantità: è la prima cosa che si cerca (25/12/2026).
    { chiave: "stato", titolo: t("Stato"), classe: "w-36", valore: ordineStato },
    { chiave: "ordine", titolo: t("Ordine / arrivo"), valore: (m) => (eMateriale(m) ? infoStato(m).ordini[0]?.numero ?? null : null) },
    // L'importo prima del fornitore: accanto alla colonna delle fasi si legge senza trascinare la tabella.
    ...(canViewCosts ? [{ chiave: "importo", titolo: t("Importo"), destra: true, classe: "w-28",
      valore: (m: MaterialeFase) => { const p = prezzoAttuale(m) ?? proposte.get(m.id); return p ? p.prezzo * Number(m.quantity) : null; } }] : []),
    { chiave: "fornitore", titolo: t("Fornitore"), valore: (m) => (eMateriale(m) ? nomeFornitore(m.fornitore_id ?? m.supplier_id) : null) },
    { chiave: "dettagli", titolo: t("Dettagli") },
    { chiave: "azioni", titolo: t("Azioni"), ultima: true, nascosta: true, classe: "w-10 py-1.5 pr-2" },
  ]);
  // Le colonne vere: un colSpan più largo crea una colonna vuota in fondo alla tabella.
  const colonne = tab.quante;

  // Unità dell'ordine diverse da quella della riga: un riepilogo solo, non un avviso per riga.
  const unitaDaVerificare = tuttiMateriali.filter((m) => infoStato(m).unitaDaVerificare);
  const allineabili = permessi.canEditOrders
    ? unitaDaVerificare.filter((m) => infoStato(m).allineaA && puoModificareMateriali(faseDi(m)?.validazione?.stato ?? null, permessi))
    : [];

  const cambiaStatoDi = (m: MaterialeFase) => {
    const item = puoScrivere ? editor?.items.find((i) => i.id === m.id) : undefined;
    if (!item || !eMateriale(m)) return undefined;
    return (status: string) => editor!.onItemUpdate({ ...item, status: status as OrderItemStatus });
  };

  const arrivoDi = (m: MaterialeFase) => {
    if (!eMateriale(m)) return null;
    return <SegnaArrivo ordini={attesi.filter((o) => o.articoli.includes(m.id))} onApri={setArrivoOda} nomeFornitore={nomeFornitore} oggi={oggi} articolo={m.name} />;
  };

  const nomeFase = (id: string | null) => (id ? fasi.find((f) => f.id === id)?.nome ?? t("Fase tolta") : t("Senza fase"));
  const posaDi = (m: MaterialeFase) => {
    const cambia = cambiaStatoDi(m);
    return (
      <Posa m={m} consumo={perArticolo.get(m.id)} saldo={consumi.isError ? undefined : consumi.data?.saldi?.get(m.id)} dalMagazzino={consumi.isError ? 0 : prelieviDi.get(m.id)} nomeFase={nomeFase}
        onInstallato={cambia && infoStato(m).stato !== "installato" ? () => cambia("installato") : undefined}
        // Rientra solo ciò che è passato da un ordine emesso o dal magazzino: il costo delle righe pagate con una fattura sta lì.
        onRientro={puoScrivere && (m.stock_item_id || infoStato(m).ordini.some((o) => (ODA_STATI_EMESSI as string[]).includes(o.stato)))
          ? (avanzano, posati) => setRientroDi({ id: m.id, nome: m.name, unita: quantitaLeggibile(1, m.unita_misura).unita, avanzano, posati, quantita: consumi.data?.saldi?.get(m.id)?.consegnati ?? 0, rientrati: consumi.data?.saldi?.get(m.id)?.rientrati ?? 0, daGiacenza: !!m.stock_item_id })
          : undefined} />
    );
  };

  // Un articolo nuovo può finire solo dove si può ancora scrivere: le fasi già validate restano fuori.
  const fasiPerArticoli = fasi.flatMap((f) => (f.id && puoModificareMateriali(f.validazione?.stato ?? null, permessi) ? [{ id: f.id, nome: f.nome }] : []));
  const verificaDi = (m: MaterialeFase) => (puoScrivere ? <VerificaDatiMateriale m={m} /> : null);

  // Gli allegati arrivano con gli articoli dell'editor (dettaglio commessa).
  const allegatoOdaDi = (m: MaterialeFase) => allegatoOda(editor?.items.find((i) => i.id === m.id)?.attachments);

  const azioniRiga = (m: MaterialeFase) => {
    if (!editor) return null;
    const item = editor.items.find((i) => i.id === m.id);
    const allegati = item?.attachments?.length ?? 0;
    if (!puoScrivere) {
      return allegati > 0 ? (
        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={t("Allegati di {nome}", { nome: m.name })} onClick={() => setAllegatiDi(m)}><Paperclip className="h-4 w-4" /></Button>
      ) : null;
    }
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={t("Azioni su {nome}", { nome: m.name })}>
            {allegati > 0 ? <Paperclip className="h-4 w-4" /> : <MoreHorizontal className="h-4 w-4" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {inEditor(m) ? (
            <>
              <DropdownMenuItem onSelect={() => setRichiesta({ tipo: "modifica", id: m.id, nonce: Date.now() })}><Pencil className="mr-2 h-4 w-4" />{t("Modifica")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setRichiesta({ tipo: "duplica", id: m.id, nonce: Date.now() })}><Copy className="mr-2 h-4 w-4" />{t("Duplica")}</DropdownMenuItem>
              {/* Lo stato dei materiali si cambia dalla pillola; qui resta per lavorazioni e descrizioni. */}
              {!eMateriale(m) && <DropdownMenuSub>
                <DropdownMenuSubTrigger>{t("Stato della riga: {stato}", { stato: t(statusConfig(m.status).label) })}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuRadioGroup value={m.status ?? "da_ordinare"} onValueChange={(v) => item && editor.onItemUpdate({ ...item, status: v as OrderItemStatus })}>
                    {Object.entries(STATUS_CONFIG).map(([k, c]) => <DropdownMenuRadioItem key={k} value={k}>{t(c.label)}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>}
              <DropdownMenuItem onSelect={() => setAllegatiDi(m)}><Paperclip className="mr-2 h-4 w-4" />{allegati ? t("Allegati ({n})", { n: allegati }) : t("Allegati")}</DropdownMenuItem>
            </>
          ) : (
            <DropdownMenuItem disabled>{t("Le lavorazioni si gestiscono in Cantiere")}</DropdownMenuItem>
          )}
          {eliminabile(m) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-red-700" onSelect={() => setDaTogliere(m)}><Trash2 className="mr-2 h-4 w-4" />{t("Togli dalla commessa")}</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  if (authorization.loading || isLoading) return <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">{t("Carico gli articoli…")}</p>;
  if (!authorization.read) return <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">{t("Non hai il permesso di consultare i materiali di questa commessa.")}</p>;
  if (isError) {
    return (
      <p role="alert" className="rounded-lg border border-orange-200 bg-card p-4 text-sm">
        {t("Articoli non caricati.")} <button type="button" className="underline" onClick={() => refetch()}>{t("Riprova")}</button>
      </p>
    );
  }

  const proposteDaScrivere = tuttiMateriali.filter((m) => !prezzoAttuale(m) && proposte.has(m.id));
  const allegatiItem = allegatiDi ? editor?.items.find((i) => i.id === allegatiDi.id) : undefined;
  const rangoStato = (m: MaterialeFase) => (eMateriale(m) ? SCALA_STATI.indexOf(infoStato(m).stato) : SCALA_STATI.length);
  const filtraStato = (righe: MaterialeFase[]) => (filtroStato === "in_ritardo" ? righe.filter(inRitardo) : filtroStato ? righe.filter((m) => eMateriale(m) && infoStato(m).stato === filtroStato) : righe);
  const quantiInRitardo = tuttiMateriali.filter(inRitardo).length;
  const filtriAttivi = filtro !== "tutti" || !!filtroStato || soloDaCompletare || gruppo !== "_tutti" || !!cercaArticoli.trim();
  const filtrato = filtriAttivi || vista !== "fasi";
  const azzeraFiltri = () => { setFiltro("tutti"); setFiltroStato(null); setSoloDaCompletare(false); setGruppo("_tutti"); setCercaArticoli(""); setSelezione(new Set()); };
  const nellaVistaBase = (m: MaterialeFase) => (vista === "fasi" || eMateriale(m)) && (gruppo === "_tutti" || idGruppo.has(m.id))
    && corrispondeRicercaArticolo(m, cercaArticoli);
  const daCompletareNelGruppo = tuttiMateriali.filter(m => nellaVistaBase(m) && verificaDelMateriale(m)?.stato === "da_verificare").length;
  const nellaVista = (m: MaterialeFase) => nellaVistaBase(m) && (!soloDaCompletare || verificaDelMateriale(m)?.stato === "da_verificare");

  const unaFaseSola = fasi.filter((f) => f.materiali.length > 0).length === 1;
  const completaFase = (f: FaseMateriali) => faseCompleta(contaStati(f.materiali.filter(eMateriale).map((m) => infoStato(m).stato)));
  // Sul telefono si apre solo la prima fase a cui manca qualcosa; con un filtro le righe sono poche e si vedono tutte.
  const primaDaFinire = telefono && !filtrato ? fasi.find((f) => f.materiali.length > 0 && !completaFase(f)) : undefined;
  const sezioni = fasi.map((f) => {
    const chiave = f.id ?? "_senza";
    const completa = completaFase(f) || (telefono && !filtrato && f !== primaDaFinire);
    const righe = ordinaRighe(filtraStato(filtraPerFonte(f.materiali.filter(nellaVista), filtro)), ordine, nomeFornitore, rangoStato);
    return { f, chiave, righe, aperta: cercaArticoli.trim() ? true : aperte.get(chiave) ?? (unaFaseSola || !completa) };
  });
  const vuote = sezioni.filter((s) => s.f.materiali.length === 0).length;
  const visibili = sezioni.filter((s) => (s.f.materiali.length === 0 ? (mostraVuote && !filtrato) || (vista === "fasi" && gruppo === s.chiave) : !filtrato || s.righe.length > 0));
  const articoliVisibili = visibili.flatMap(s => s.righe).filter(eMateriale);
  const daOrdinareVisibili = articoliVisibili.filter(m => STATI_DA_ORDINARE.includes(infoStato(m).stato));
  const gruppiInVista = gruppiNavigazione.map(g => ({ ...g, righe: ordinaRighe(articoliVisibili.filter(m => g.articoli.includes(m.id)), ordine, nomeFornitore, rangoStato),
    chiave: vista + ":" + g.id })).filter(g => g.righe.length > 0);
  const gruppoAperto = (chiave: string) => aperte.get(chiave) ?? (gruppo !== "_tutti" || !!cercaArticoli.trim() || gruppiInVista.length === 1);
  const tutteAperte = vista === "fasi" ? visibili.length > 0 && visibili.every(s => s.aperta)
    : gruppiInVista.length > 0 && gruppiInVista.every(g => gruppoAperto(g.chiave));
  const apriTutteLeViste = (valore: boolean) => setAperte(new Map([...visibili.map(s => [s.chiave, valore] as const), ...gruppiInVista.map(g => [g.chiave, valore] as const)]));
  const gestisciDalPiano = (ids: string[]) => {
    azzeraFiltri(); setSelezione(new Set(ids));
    setAperte(new Map([...fasi.map(f => [f.id ?? "_senza", true] as const), ...gruppiNavigazione.map(g => [vista + ":" + g.id, true] as const)]));
    requestAnimationFrame(() => document.getElementById("selezione-articoli")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }));
  };

  const ordinaFase = (f: FaseMateriali, chiave: string) => {
    const daOrdinare = (sezioni.find(s => s.chiave === chiave)?.righe ?? []).filter((m) => eMateriale(m) && STATI_DA_ORDINARE.includes(infoStato(m).stato));
    setSelezione(new Set(daOrdinare.map((m) => m.id)));
    setAperte(new Map(aperte).set(chiave, true));
    toast.info(t(daOrdinare.length === 1 ? "{n} materiale di «{fase}» selezionato: crea l'ordine o richiedi un'offerta dalla barra in alto."
      : "{n} materiali di «{fase}» selezionati: crea l'ordine o richiedi un'offerta dalla barra in alto.", { n: daOrdinare.length, fase: f.nome }));
  };

  const navigazione = <NavigazioneArticoli inRiga={navigazioneInRiga} vista={vista} onVista={cambiaVista} gruppi={gruppiColonna} className="materiali-colonna" scelto={gruppo} onGruppo={scegliGruppo}
    totale={vista === "fasi" ? tutteRighe.length : tuttiMateriali.length} aggiornamento={vista === "magazzino" && disponibilitaNavigazione.isFetching} errore={vista === "magazzino" && disponibilitaNavigazione.isError} />;
  const filtriStato = tuttiMateriali.length > 0 && (
    <FiltriSezione etichetta={t("Filtra per stato")} className="materiali-stati" scelto={filtroStato ?? "tutti"}
      onScegli={(v) => { setFiltroStato(v === "tutti" || v === filtroStato ? null : v); setSelezione(new Set()); }}
      voci={[
        { valore: "tutti", nome: t("Tutti"), n: conteggio.totale },
        ...SCALA_STATI.filter((st) => conteggio[st] > 0).map((st) => ({ valore: st, nome: t(ETICHETTA_STATO_MATERIALE[st]), n: conteggio[st],
          icona: <span className={cn("h-2 w-2 rounded-full", COLORE_BARRA[st])} aria-hidden="true" /> })),
        ...(quantiInRitardo > 0 || filtroStato === "in_ritardo" ? [{ valore: "in_ritardo" as const, nome: t("In ritardo"), n: quantiInRitardo, daFare: true,
          icona: <span className="h-2 w-2 rounded-full bg-red-600" aria-hidden="true" /> }] : []),
      ]} />
  );

  const computo = effectiveCompany?.id && <StrumentiComputo key={"strumenti:" + orderId} companyId={effectiveCompany.id} orderId={orderId} leggiQuery nomeFase={id => fasi.find(f => f.id === id)?.nome ?? t("Senza fase")} onSelezionaArticoli={puoComprare ? gestisciDalPiano : undefined} />;

  return (
    <TooltipProvider delayDuration={250}>
      <div className="space-y-2" id="materiali-per-fase">
        {authorization.hasOverride && (authorization.explicit("correct") || authorization.explicit("validate")) && !permessi.canEditOrders && !permessi.canValidateBom && <p className="text-xs text-muted-foreground">{t("Per confermare misure, varianti e quantità dalle tavole restano necessari gli accessi della relativa funzione.")}</p>}
        <VariazioniVariante orderId={orderId} puoDecidere={permessi.canValidateBom} />
        {(consumi.isError || consumi.data?.erroreSaldi) && <p role="status">{t("Saldi del cantiere non disponibili. Riprova prima di registrare un rientro.")}</p>}
        {permessi.canEditOrders && <MaterialiDaConfermare orderId={orderId} fasi={fasi.map((f) => ({ id: f.id, nome: f.nome }))}
          faseIniziale={faseProposteIniziale} aperto={confermaProposti} onAperto={setConfermaProposti} />}
        <section className={cn("space-y-3", telefono ? "space-y-2" : "rounded-2xl border bg-card p-3 sm:px-4 sm:pb-4")}>
          {telefono ? <h2 className="sr-only">{t("Articoli e materiali")}</h2> : <TestataSezione dettoSopra icona={<Package />} titolo={t("Articoli e materiali")} conteggio={tuttiMateriali.length}
            etichettaAzioni={t("Articoli e materiali")} azioni={<>
            {!telefono && computo}
            {/* Da telefono solo «Aggiungi articolo»: computo, tavole e filtri sono lavoro da scrivania. */}
            <span className="contents max-md:hidden">{silvio}</span>
            {permessi.canEditOrders && (
              <Button size="sm" variant={puoScrivere ? "outline" : "default"} className="tap-compact max-md:hidden" onClick={() => setGenera(true)}>
                <Sparkles className="h-4 w-4" aria-hidden /> {t("Genera dal computo")}
              </Button>
            )}
            {/* Cosa ordinare ed entro quando, solo di questa commessa (17/11/2026). */}
            {/* Telefono: solo l'icona, così le tre azioni stanno su una riga (collaudo 23/11/2026). */}
            {/* Dal telefono no (decisione del founder, 23/11/2026): il fabbisogno si usa da tablet e computer. */}
            <Button size="sm" variant="outline" className="tap-compact max-sm:hidden" onClick={() => setFabbisogno(true)} aria-label={t("Fabbisogno: cosa ordinare ed entro quando")} title={t("Fabbisogno")}>
              <CalendarClock className="h-4 w-4" aria-hidden /><span className="max-lg:sr-only">{t("Fabbisogno")}</span>
            </Button>
            {/* Tavole e scomposizioni servono di rado: in «⋯», così i pulsanti stanno sulla riga del titolo (24/12/2026). */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" className="tap-compact h-9 px-2.5 max-md:hidden" aria-label={t("Altri strumenti")}><MoreHorizontal className="h-4 w-4" aria-hidden /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={() => setTavole(true)}><Layers className="mr-2 h-4 w-4" aria-hidden />{t("Tavole")}</DropdownMenuItem>
                <DropdownMenuItem asChild><Link to="/azienda/scomposizioni" title={t("Scomposizioni: da una voce di computo ai suoi materiali")}><Library className="mr-2 h-4 w-4" aria-hidden />{t("Scomposizioni")}</Link></DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {puoScrivere && (
              <Button size="sm" className="tap-compact" onClick={() => nuovo(null)}>
                <Plus className="h-4 w-4" aria-hidden /> {t("Aggiungi articolo")}
              </Button>
            )}
            </>} />}
          {!telefono && <MaterialiDaRegolarizzare orderId={orderId} />}

        <div className={cn("grid min-w-0 gap-3", !navigazioneInRiga && "grid-cols-[15rem_minmax(0,1fr)]")}>
          {!navigazioneInRiga && navigazione}
          {/* Niente riquadro dentro il riquadro: i pixel vanno alla tabella. */}
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {navigazioneInRiga && !telefono && navigazione}
              <CercaSezione valore={cercaArticoli} onCambia={(v) => { setCercaArticoli(v); setSelezione(new Set()); }}
                etichetta={t("Cerca negli articoli della commessa")} suggerimento={telefono ? t("Cerca") : t("Cerca un articolo, una misura o un codice…")} />
              {telefono && <>
                {puoScrivere && <Button size="icon" variant="outline" className="size-9 shrink-0" aria-label={t("Aggiungi articolo")} onClick={() => nuovo(null)}><Plus className="size-4" aria-hidden /></Button>}
                <Button size="icon" variant="outline" className="size-9 shrink-0" aria-label={t("Altri strumenti")} aria-expanded={strumentiAperti} onClick={() => setStrumentiAperti(v => !v)}><MoreHorizontal className="size-4" aria-hidden /></Button>
                {/* Sotto la ricerca, così il pulsante che li apre resta sotto il dito. Il computo resta montato: si apre anche da un link. */}
                {(strumentiAperti || vista !== "fasi" || gruppo !== "_tutti") && navigazione}
                <div className={cn("w-full [&_button]:h-10 [&_button]:w-full", !strumentiAperti && "hidden")}>{computo}</div>
              </>}
              {tutteRighe.length > 0 && <div className="flex items-center gap-2 max-md:hidden">
                {vista === "fasi" && <OfficeSelect label={t("Provenienza")} className="h-8 w-36 text-xs" value={filtro} onValueChange={(v) => { setFiltro(v as FiltroFonte); setSelezione(new Set()); }}
                  options={[{ value: "tutti", label: `${t("Provenienza")}: ${t("Tutti").toLowerCase()}` }, { value: "giacenza", label: t("Da giacenza") }, { value: "fornitore", label: t("Da fornitore") }]} />}
                <span id="materiali-ordina" className="sr-only">{t("Ordina per")}</span>
                <Select value={ordine} onValueChange={(v) => setOrdine(v as Ordinamento)}>
                  <SelectTrigger className="h-8 w-32 bg-card text-xs" aria-labelledby="materiali-ordina" title={t("Ordina per")}><ArrowUpDown className="mr-1 size-3.5 shrink-0 text-muted-foreground" aria-hidden /><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(ETICHETTA_ORDINAMENTO) as Ordinamento[]).map((o) => <SelectItem key={o} value={o}>{t(ETICHETTA_ORDINAMENTO[o])}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button size="sm" variant="outline" className="tap-compact h-8 w-8 px-0" aria-label={tutteAperte ? t("Chiudi tutte") : t("Apri tutte")} title={tutteAperte ? t("Chiudi tutte") : t("Apri tutte")}
                  onClick={() => apriTutteLeViste(!tutteAperte)}>
                  {tutteAperte ? <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden /> : <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden />}
                </Button>
                <span className="hidden lg:inline-flex"><SceltaColonne colonne={tab.scelta} compatto /></span>
              </div>}
            </div>
            <div className="flex flex-wrap items-center gap-2 empty:hidden max-md:[&>button]:h-10 max-md:[&>button]:flex-1">
              {filtriStato}
              {(daCompletareNelGruppo > 0 || soloDaCompletare) && <Button type="button" size="sm" variant={soloDaCompletare ? "secondary" : "outline"} aria-pressed={soloDaCompletare}
                onClick={() => { setSoloDaCompletare(v => !v); setFiltroStato(null); setFiltro("tutti"); setSelezione(new Set()); }}>
                {t("Solo da completare ({n})", { n: daCompletareNelGruppo })}
              </Button>}
              {puoComprare && daOrdinareVisibili.length > 0 && <Button type="button" size="sm" variant="outline" className="max-sm:px-2 max-sm:text-xs" onClick={() => {
                setSelezione(new Set(daOrdinareVisibili.map(m => m.id)));
                apriTutteLeViste(true);
              }}><ShoppingCart className="h-3.5 w-3.5" aria-hidden />{telefono ? `${t("Ordina")} (${daOrdinareVisibili.length})` : t("Seleziona da ordinare ({n})", { n: daOrdinareVisibili.length })}</Button>}
              <SegnaArrivo ordini={attesi} onApri={setArrivoOda} nomeFornitore={nomeFornitore} oggi={oggi} conteggio className="max-sm:px-2 max-sm:text-xs" />
              {filtriAttivi && <Button type="button" size="sm" variant="ghost" onClick={azzeraFiltri}>{t("Azzera filtri")}</Button>}
              {tutteRighe.length > 0 && <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-2 text-xs empty:hidden max-md:hidden">
                {vuote > 0 && (
                  <button type="button" className="tap-compact text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" aria-pressed={mostraVuote} onClick={() => setMostraVuote(!mostraVuote)}>
                    {mostraVuote ? t("Nascondi le fasi senza materiali") : t("Mostra fasi senza materiali ({n})", { n: vuote })}
                  </button>
                )}
                {canViewCosts && permessi.canEditOrders && proposteDaScrivere.length > 0 && (
                  <Button size="sm" variant="outline" className="tap-compact h-8 bg-card" disabled={applicaPrezzi.isPending}
                    title={t("Scrive sui materiali senza prezzo il prezzo proposto (listino, ultimo acquisto o scomposizione)")}
                    onClick={() => applicaPrezzi.mutate(proposteDaScrivere.map((m) => ({ id: m.id, prezzo: proposte.get(m.id)! })))}>
                    {t("Usa i prezzi proposti ({n})", { n: proposteDaScrivere.length })}
                  </Button>
                )}
                {canViewCosts && stima.totale > 0 && (
                  <span className="whitespace-nowrap text-muted-foreground tabular-nums">
                    {stima.senzaPrezzo > 0 ? t("Parziale") : stima.proposto > 0 ? t("Stima") : t("Totale")}{" "}<strong className="font-semibold text-foreground">{formatCurrency(stima.totale)}</strong>
                    {stima.senzaPrezzo > 0 ? " · " + t("{n} senza prezzo", { n: stima.senzaPrezzo }) : ""}
                  </span>
                )}
              </div>}
            </div>
            {telefono && <MaterialiDaRegolarizzare orderId={orderId} />}
            {permessi.canEditOrders && <RevisioneMateriali key={"revisione:" + orderId} materiali={articoliVisibili.filter(m => puoModificareMateriali(faseDi(m)?.validazione?.stato ?? null, permessi)
              && infoStato(m).stato === "da_ordinare" && !infoStato(m).ordini.length && !m.stock_item_id && !m.supplier_rfq_item_id)} />}
            {/* Il nome della fase è già nella testata ferma della tabella. */}
            {gruppoScelto && vista !== "fasi" && navigazioneInRiga && <p className="text-sm"><strong>{gruppoScelto.nome}</strong><span className="ml-2 text-xs text-muted-foreground">{t(articoliVisibili.length === 1 ? "{n} articolo in vista" : "{n} articoli in vista", { n: articoliVisibili.length })}</span></p>}

        {unitaDaVerificare.length > 0 && (
          <div role="status" className="rounded-xl border px-3 py-1.5 text-xs text-orange-800 dark:text-orange-300">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                <strong>{t(unitaDaVerificare.length === 1 ? "{n} riga con l'unità dell'ordine da verificare" : "{n} righe con l'unità dell'ordine da verificare", { n: unitaDaVerificare.length })}</strong>
                <span className="max-sm:hidden">{" "}{t("— finché non coincide, il residuo da ordinare non si calcola.")}</span>
              </span>
              <button type="button" className="tap-compact underline underline-offset-2" aria-expanded={dettaglioUnita} onClick={() => setDettaglioUnita(!dettaglioUnita)}>
                {dettaglioUnita ? t("Nascondi") : t("Quali sono")}
              </button>
              {allineabili.length > 0 && (
                <Button size="sm" variant="outline" className="tap-compact h-7 bg-card text-xs sm:ml-auto" disabled={azioni.allineaUnita.isPending}
                  title={t("Le righe da 1 pezzo ordinate come 1 «a corpo» diventano «a corpo»: l'ordine non cambia")}
                  onClick={() => azioni.allineaUnita.mutate(allineabili.map((m) => ({ id: m.id, unita: infoStato(m).allineaA! })))}>
                  {t("Allinea le unità ({n})", { n: allineabili.length })}
                </Button>
              )}
            </div>
            {dettaglioUnita && (
              <ul className="mt-1 space-y-0.5 pl-5">
                {unitaDaVerificare.map((m) => {
                  const i = infoStato(m);
                  return (
                    <li key={m.id}>
                      {t("{nome}: riga in «{unitaRiga}», {ordini} in «{unitaOrdine}»", { nome: m.name, unitaRiga: i.unitaDaVerificare!.unitaRiga, ordini: i.ordini.map((o) => o.numero).join(", ") || t("ordine"), unitaOrdine: i.unitaDaVerificare!.unitaOrdine.join("», «") })}
                      {" — "}{i.allineaA ? t("si allinea") : t("da correggere a mano")}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {authorization.validate && (
          <RevisioneTecnico
            revisione={revisioneTecnico(fasi.map((f) => ({ ...f, materiali: f.materiali.filter(eMateriale) })))}
            inCorso={azioni.validaFasi.isPending}
            onValida={(daValidare) => azioni.validaFasi.mutate(authorization.explicit('validate')?daValidare.map(f=>({...f,version:fasi.find(r=>r.id===f.phaseId)?.validazione?.updated_at??null})):daValidare)}
            onApriFase={(phaseId) => {
              const f = fasi.find((x) => x.id === phaseId);
              if (!f) return;
              setFiltro("tutti");
              setFiltroStato(null);
              setVista("fasi"); setGruppo(phaseId); setCercaArticoli(""); setSelezione(new Set());
              setAperte(new Map(aperte).set(phaseId, true));
              requestAnimationFrame(() => document.querySelector(`tbody[aria-label="${CSS.escape(t("Fase {nome}", { nome: f.nome }))}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
            }}
          />
        )}

        {invitoGenera && fasi.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm" role="note">
            <Sparkles className="h-4 w-4 shrink-0 text-orange-800 dark:text-orange-300" aria-hidden />
            <span className="min-w-0 flex-1 max-sm:hidden">{t("Il computo «{nome}» è letto, ma i suoi materiali non sono ancora nella commessa.", { nome: nomeComputo ?? "" })}</span>
            {/* Telefono: una riga, e il bottone non pieno: l'azione principale della pagina è «Aggiungi articolo». */}
            <span className="min-w-0 flex-1 sm:hidden">{t("Materiali del computo da portare qui")}</span>
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setGenera(true)}>{t("Genera i materiali")}</Button>
          </div>
        )}

        {scelti.length > 0 && (
          <div id="selezione-articoli" className="materiali-selezione flex flex-wrap items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50/95 px-2.5 py-1.5 text-[13px] shadow-sm backdrop-blur dark:border-orange-800 dark:bg-orange-950/95 [&_button]:text-xs">
            <strong className="mr-1 tabular-nums">{t(scelti.length === 1 ? "{n} selezionato" : "{n} selezionati", { n: scelti.length })}</strong>
            {sceltiDaCompletare.length > 0 && <span className="text-xs text-orange-800 dark:text-orange-300">{t("{n} con dati da completare", { n: sceltiDaCompletare.length })}</span>}
            {sceltiDaValidare.length > 0 && <span className="text-xs text-orange-800 dark:text-orange-300">{t("{n} con fase da validare", { n: sceltiDaValidare.length })}</span>}
            {sceltiDaCompletare.length > 0 && <Button type="button" size="sm" variant="outline" className="h-8 bg-card" onClick={() => {
              setSoloDaCompletare(true); setFiltroStato(null); setFiltro("tutti"); setSelezione(new Set()); apriTutteLeViste(true);
            }}>{t("Mostra da completare")}</Button>}
            {permessi.canEditOrders && <Button size="sm" variant="outline" className="h-8 gap-1 bg-card" disabled={!sceltiModificabili.length} onClick={() => setModificaBulk(true)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden />{t("Modifica in blocco")}</Button>}
            {puoComprare && sceltiMateriali.length > 0 && (
              <Select onValueChange={(v) => azioni.assegnaFornitore.mutate({ ids: sceltiMateriali.map((m) => m.id), supplierId: v === "_nessuno" ? null : v, diretto: permessi.canEditOrders }, { onSuccess: () => setSelezione(new Set()) })}>
                <SelectTrigger className="h-8 w-40 bg-card" aria-label={t("Assegna fornitore")}><SelectValue placeholder={t("Assegna fornitore")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="_nessuno">{t("Nessun fornitore")}</SelectItem>
                  {suppliers.filter((s: { is_active?: boolean | null }) => s.is_active !== false).map((s: { id: string; name: string }) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {permessi.canEditOrders && (
              <Select onValueChange={(v) => azioni.spostaInFase.mutate({ ids: scelti.map((m) => m.id), phaseId: v === "_senza" ? null : v }, { onSuccess: () => setSelezione(new Set()) })}>
                <SelectTrigger className="h-8 w-36 bg-card" aria-label={t("Sposta in fase")}><SelectValue placeholder={t("Sposta in fase")} /></SelectTrigger>
                <SelectContent>
                  {fasi.filter((f) => f.id).map((f) => <SelectItem key={f.id!} value={f.id!}>{f.nome}</SelectItem>)}
                  <SelectItem value="_senza">{t("Senza fase")}</SelectItem>
                </SelectContent>
              </Select>
            )}
            {puoComprare && (
              <>
                <Button size="sm" variant="outline" className="h-8 bg-card" disabled={!sceltiAcquistabili.length}
                  onClick={() => {
                    setTitoloOfferta(`Materiali ${orderCode ?? ""}`.trim());
                    setFornitoriOfferta(new Set(sceltiAcquistabili.flatMap((m) => (m.supplier_id ? [m.supplier_id] : []))));
                    setOfferta(true);
                  }}>
                  {t("Confronta offerte")}
                </Button>
                <Button size="sm" className="h-8" disabled={!sceltiAcquistabili.some((m) => m.ordinabile) || azioni.creaOrdini.isPending}
                  onClick={() => azioni.creaOrdini.mutate({ materiali: sceltiAcquistabili.filter((m) => m.ordinabile) }, { onSuccess: () => setSelezione(new Set()) })}>
                  <ShoppingCart className="h-3.5 w-3.5" aria-hidden /> {t("Crea ordine")}
                </Button>
              </>
            )}
            <SegnaArrivo ordini={attesi.filter((o) => o.articoli.some((id) => selezione.has(id)))} onApri={setArrivoOda} nomeFornitore={nomeFornitore} oggi={oggi} className="h-8" />
            <Button size="sm" variant="ghost" className="ml-auto h-8" onClick={() => setSelezione(new Set())}>{t("Annulla")}</Button>
          </div>
        )}

        {fasi.length === 0 ? (
          <div className="rounded-lg border border-dashed bg-card p-6 text-center">
            <p className="font-medium text-foreground">{t("Nessun articolo ancora")}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("Aggiungili a mano, dal listino o dal magazzino, oppure generali dal computo metrico e dalle tavole: il sistema prepara la lista dei materiali con quantità e specifiche, divisa per fase. Il tecnico la valida e l'ufficio acquisti ordina.")}
            </p>
            {permessi.canEditOrders && (
              <Button size="sm" className="mt-3 h-8 text-xs" onClick={() => setGenera(true)}>
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                {nomeComputo ? t("Genera i materiali dal computo «{nome}»", { nome: nomeComputo }) : t("Carica il computo e genera i materiali")}
              </Button>
            )}
          </div>
        ) : visibili.length === 0 ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-3 text-sm text-muted-foreground">
            <span className="min-w-0 flex-1">{filtrato ? t("Nessuna riga con questo filtro.")
              : proposti.data?.length ? t("Le fasi non hanno ancora materiali: conferma quelli proposti dal computo, qui sopra.")
              : t("Le fasi della commessa non hanno ancora materiali.")}</span>
            {!filtrato && permessi.canEditOrders && !invitoGenera && !proposti.data?.length && (
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setGenera(true)}>
                <Sparkles className="h-3.5 w-3.5" aria-hidden />{nomeComputo ? t("Genera dal computo") : t("Carica il computo e genera i materiali")}
              </Button>
            )}
          </div>
        ) : (
          <div className={cn("materiali-scorri overflow-x-auto rounded-xl border bg-card", !navigazioneInRiga && "materiali-stretta")}>
            <ColonneMateriali.Provider value={tab}>
            <TabellaASchede className="block w-full text-sm sm:table">
              <caption className="sr-only">{vista === "fasi" ? t("Articoli della commessa per fase") : vista === "fornitori" ? t("Articoli della commessa per fornitore") : t("Articoli della commessa per disponibilità di magazzino")}</caption>
              <thead className="sticky top-0 z-20 hidden border-b text-xs text-muted-foreground sm:table-header-group">
                <tr>{tab.teste("px-1.5 py-1.5 font-medium")}</tr>
              </thead>
              {vista === "fasi" ? visibili.map(({ f, chiave, righe, aperta }) => (
                <SezioneFase
                  key={chiave}
                  fase={f}
                  righe={tab.ordina(righe)}
                  colonne={colonne}
                  permessi={permessi}
                  canViewCosts={canViewCosts}
                  selezione={selezione}
                  setSelezione={setSelezione}
                  nomeFornitore={nomeFornitore}
                  aperta={aperta}
                  scelta={gruppo === chiave}
                  onApri={() => setAperte(new Map(aperte).set(chiave, !aperta))}
                  onAzione={(a) => {
                    if (!f.id) return;
                    if (a === "rimanda") { setNota(""); setRimando({ phaseId: f.id, nome: f.nome,version:f.validazione?.updated_at??null }); return; }
                    azioni.cambiaStato.mutate({ phaseId: f.id, azione: a,...(authorization.explicit(a==='valida'?'validate':'correct')?{version:f.validazione?.updated_at??null}:{}) });
                  }}
                  onOrdina={() => ordinaFase(f, chiave)}
                  strumenti={effectiveCompany?.id && f.id ? <StrumentiComputo companyId={effectiveCompany.id} orderId={orderId}
                    fase={{ id: f.id, nome: f.nome }} nomeFase={id => fasi.find(f => f.id === id)?.nome ?? t("Senza fase")} onSelezionaArticoli={puoComprare ? gestisciDalPiano : undefined}
                    voceIds={[...new Set(f.materiali.flatMap(m => m.origini?.flatMap(o => o.tipo === "computo" ? [o.voce_id] : []) ?? []))]} /> : undefined}
                  onQuantita={(m, q, tecnico) => azioni.aggiornaMateriale.mutate({ id: m.id, tecnico,...(authorization.explicit('correct')?{version:m.updated_at??null}:{}), modifica: { quantity: q } })}
                  onSpecifiche={authorization.explicit("correct")?(m,value)=>azioni.aggiornaMateriale.mutate({id:m.id,tecnico:true,version:m.updated_at??null,modifica:{specifiche:value}}):undefined}
                  proposte={proposte}
                  onAggiungi={puoScrivere && puoModificareMateriali(f.validazione?.stato ?? null, {...permessi,materialActions:undefined}) ? () => nuovo(f.id) : undefined}
                  azioniRiga={azioniRiga}
                  allegatoOdaDi={allegatoOdaDi}
                  cambiaStatoDi={cambiaStatoDi}
                  posaDi={posaDi}
                  verificaDi={verificaDi}
                  arrivoDi={arrivoDi}
                  inRitardo={inRitardo}
                />
              )) : gruppiInVista.map(g => {
                const aperta = gruppoAperto(g.chiave);
                const conteggioGruppo = contaStati(g.righe.map(m => infoStato(m).stato));
                const daOrdinare = g.righe.filter(m => STATI_DA_ORDINARE.includes(infoStato(m).stato));
                return <tbody key={g.chiave} aria-label={vista === "fornitori" ? t("Fornitore {nome}", { nome: g.nome }) : t("Magazzino {nome}", { nome: g.nome })} className="block border-t sm:table-row-group">
                  <tr className="block bg-muted sm:table-row"><td colSpan={colonne} className="materiali-testa-fase px-3 py-1.5 max-sm:block">
                    <div className="flex flex-wrap items-center gap-2">
                      <Checkbox className={cn(telefono && !selezione.size && "hidden")} aria-label={t("Seleziona tutte le righe di {fase}", { fase: g.nome })} checked={g.righe.every(m => selezione.has(m.id))}
                        onCheckedChange={v => { const s = new Set(selezione); for (const m of g.righe) { if (v) s.add(m.id); else s.delete(m.id); } setSelezione(s); }} />
                      <button type="button" className="flex min-w-0 items-center gap-2 text-left max-md:w-full" aria-expanded={aperta}
                        onClick={() => setAperte(new Map(aperte).set(g.chiave, !aperta))}>
                        {aperta ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />}
                        <span className="font-semibold">{g.nome}</span>
                      </button>
                      {!telefono && <BarraFase conteggio={conteggioGruppo} />}<span className="text-xs tabular-nums text-muted-foreground">{t(g.righe.length === 1 ? "{n} materiale" : "{n} materiali", { n: g.righe.length })} · {riassuntoStati(conteggioGruppo, t)}</span>
                      {puoComprare && (!telefono || aperta) && daOrdinare.length > 0 && <Button type="button" size="sm" variant="outline" className="ml-auto h-7 gap-1 text-xs sm:sticky sm:right-3"
                        onClick={() => { setSelezione(new Set(daOrdinare.map(m => m.id))); setAperte(new Map(aperte).set(g.chiave, true)); }}>
                        <ShoppingCart className="h-3.5 w-3.5" aria-hidden />{t("Ordina")}</Button>}
                    </div>
                  </td></tr>
                  {aperta && tab.ordina(g.righe).map(m => {
                    const fase = faseDi(m), stato = fase?.validazione?.stato ?? null;
                    const tecnico = authorization.explicit('correct')&&(!permessi.canEditOrders||(stato==='da_validare'&&!permessi.canValidateBom))
                      ||stato === "da_validare" && permessi.canValidateBom && !permessi.canEditOrders;
                    return <RigaMateriale key={m.id} m={m} selezionato={selezione.has(m.id)}
                      onSeleziona={v => { const s = new Set(selezione); if (v) s.add(m.id); else s.delete(m.id); setSelezione(s); }}
                      modificabile={puoModificareMateriali(stato, permessi) && infoStato(m).stato === "da_ordinare"} tecnico={tecnico}
                      onSpecifiche={authorization.explicit("correct")?value=>azioni.aggiornaMateriale.mutate({id:m.id,tecnico:true,version:m.updated_at??null,modifica:{specifiche:value}}):undefined}
                      nomeFornitore={nomeFornitore(m.fornitore_id ?? m.supplier_id)} onQuantita={q => azioni.aggiornaMateriale.mutate({ id: m.id, tecnico,...(authorization.explicit('correct')?{version:m.updated_at??null}:{}), modifica: { quantity: q } })}
                      canViewCosts={canViewCosts} proposto={proposte.get(m.id)} azioni={azioniRiga(m)} oda={allegatoOdaDi(m)} onCambiaStato={cambiaStatoDi(m)}
                      etichettaFase={<p className="text-xs text-muted-foreground">{fase?.nome ?? t("Senza fase")}</p>} posa={posaDi(m)} verifica={verificaDi(m)}
                      arrivo={arrivoDi(m)} inRitardo={inRitardo(m)} inSelezione={selezione.size > 0} />;
                  })}
                </tbody>;
              })}
            </TabellaASchede>
            </ColonneMateriali.Provider>
          </div>
        )}

          </div>
        </div>
        </section>
        <Dialog open={!!rimando} onOpenChange={(o) => !o && setRimando(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("Rimanda indietro i materiali di «{fase}»", { fase: rimando?.nome ?? "" })}</DialogTitle>
              <DialogDescription>{t("Scrivi cosa va corretto: chi li ha preparati riceve la nota in campanella.")}</DialogDescription>
            </DialogHeader>
            <Textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={4} placeholder={t("Es. mancano le cassette 294×152×75 del piano primo")} aria-label={t("Nota per chi ha preparato i materiali")} />
            <DialogFooter>
              <Button variant="ghost" onClick={() => setRimando(null)}>{t("Annulla")}</Button>
              <Button disabled={!nota.trim() || azioni.cambiaStato.isPending}
                onClick={() => rimando && azioni.cambiaStato.mutate({ phaseId: rimando.phaseId, azione: "rimanda", nota,...(authorization.explicit('reject')?{version:rimando.version??null}:{}) }, { onSuccess: () => setRimando(null) })}>
                {t("Rimanda indietro")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={offerta} onOpenChange={setOfferta}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("Confronta offerte dei fornitori")}</DialogTitle>
              <DialogDescription>{t(sceltiAcquistabili.length === 1 ? "{n} materiale con quantità, unità e specifiche. Poi la mandi dalla richiesta d'offerta."
                : "{n} materiali con quantità, unità e specifiche. Poi la mandi dalla richiesta d'offerta.", { n: sceltiAcquistabili.length })}</DialogDescription>
            </DialogHeader>
            <label className="space-y-1 text-sm">
              <span className="font-medium">{t("Titolo")}</span>
              <Input value={titoloOfferta} onChange={(e) => setTitoloOfferta(e.target.value)} />
            </label>
            <fieldset className="max-h-56 space-y-1 overflow-auto rounded border p-2">
              <legend className="px-1 text-sm font-medium">{t("Scegli uno o più fornitori da confrontare")}</legend>
              {suppliers.filter((s: { is_active?: boolean | null }) => s.is_active !== false).map((s: { id: string; name: string }) => (
                <label key={s.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={fornitoriOfferta.has(s.id)} onCheckedChange={(v) => {
                    const n = new Set(fornitoriOfferta);
                    if (v) n.add(s.id); else n.delete(s.id);
                    setFornitoriOfferta(n);
                  }} />
                  {s.name}
                </label>
              ))}
            </fieldset>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setOfferta(false)}>{t("Annulla")}</Button>
              <Button disabled={azioni.richiediOfferta.isPending || !fornitoriOfferta.size || !titoloOfferta.trim()}
                onClick={() => azioni.richiediOfferta.mutate(
                  { ids: sceltiAcquistabili.map((m) => m.id), titolo: titoloOfferta, fornitori: [...fornitoriOfferta] },
                  { onSuccess: () => { setOfferta(false); setSelezione(new Set()); } },
                )}>
                {t("Crea richiesta d'offerta")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {modificaBulk && <ModificaMultiplaArticoli aperto onAperto={setModificaBulk} quanti={sceltiModificabili.length}
          esclusi={scelti.length - sceltiModificabili.length} fornitori={suppliers.filter(s => s.is_active !== false)}
          fasi={fasi.flatMap(f => f.id ? [{ id: f.id, nome: f.nome }] : [])} salvando={azioni.modificaMultipla.isPending}
          onApplica={modifica => azioni.modificaMultipla.mutate({ ids: sceltiModificabili.map(m => m.id), modifica },
            { onSuccess: () => { setModificaBulk(false); setSelezione(new Set()); } })} />}

        <Dialog open={!!daTogliere} onOpenChange={(o) => !o && setDaTogliere(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("Togliere «{nome}» dalla commessa?", { nome: daTogliere?.name ?? "" })}</DialogTitle>
              <DialogDescription>{t("La riga non è in nessuna offerta, ordine o magazzino: si toglie senza conseguenze sugli acquisti.")}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setDaTogliere(null)}>{t("Annulla")}</Button>
              <Button variant="destructive" disabled={azioni.elimina.isPending}
                onClick={() => daTogliere && azioni.elimina.mutate(daTogliere, { onSuccess: () => setDaTogliere(null) })}>
                {t("Togli")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={!!allegatiDi} onOpenChange={(o) => !o && setAllegatiDi(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("Allegati di «{nome}»", { nome: allegatiDi?.name ?? "" })}</DialogTitle>
              <DialogDescription>{t("Ordini, schede tecniche e foto dell'articolo.")}</DialogDescription>
            </DialogHeader>
            {allegatiDi && (
              <OrderItemAttachments
                itemId={allegatiDi.id}
                itemName={allegatiDi.name}
                attachments={allegatiItem?.attachments ?? []}
                editable={permessi.canEditOrders}
                onAttachmentsChange={() => editor?.onAttachmentsRefresh?.()}
              />
            )}
          </DialogContent>
        </Dialog>

        {editor && (
          <OrderItemsList
            soloFinestra
            copertura={datiMateriali?.copertura}
            fasi={fasiPerArticoli}
            onOpenWarehouseExit={perm.canViewWarehouse && perm.canEditWarehouse ? () => setUscitaMerce(true) : undefined}
            richiesta={richiesta}
            items={editor.items}
            onItemsChange={editor.onItemsChange}
            onSalvaForniture={editor.onSalvaForniture}
            onItemUpdate={editor.onItemUpdate}
            onAttachmentsRefresh={editor.onAttachmentsRefresh}
            editable={permessi.canEditOrders}
            allowEdit={permessi.canEditOrders}
            fallbackCompanyId={editor.companyId}
            onAddLabor={editor.onAddLabor}
            canViewCosts={canViewCosts}
          />
        )}

        <Suspense fallback={null}>
          {uscitaMerce && <UscitaCommessaDialog orderId={orderId} onClose={() => setUscitaMerce(false)} />}
          {genera && <GeneraMaterialiDialog orderId={orderId} orderCode={orderCode} computoIniziale={computoIniziale}
            open={genera} onOpenChange={setGenera} onProposti={() => setConfermaProposti(true)} />}
          {tavole && <PlanimetrieDialog orderId={orderId} open={tavole} onOpenChange={setTavole} onGenera={() => setGenera(true)} />}
          {fabbisogno && (
            <Dialog open={fabbisogno} onOpenChange={setFabbisogno}>
              <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2"><CalendarClock className="h-5 w-5" aria-hidden />{t("Fabbisogno materiali")}{orderCode ? ` · ${orderCode}` : ""}</DialogTitle>
                  <DialogDescription>{t("Organizza fornitori e date della commessa. Le righe con dati da completare restano escluse dalle bozze d'ordine finché non le verifichi.")}</DialogDescription>
                </DialogHeader>
                <FabbisognoMateriali orderId={orderId} inFinestra />
              </DialogContent>
            </Dialog>
          )}
          {arrivoOda && <OdaArrivoMerceSheet key={arrivoOda} inline popup open odaId={arrivoOda} companyId={effectiveCompany?.id ?? ""} mostraDocumento={false}
            // Nella finestra la bolla si carica lì dentro: basta dire che si può (stesso permesso di questo pulsante).
            onOpenDdt={() => undefined}
            onOpenChange={(v) => {
              if (v) return;
              setArrivoOda(null);
              // La finestra rilegge l'ordine e il magazzino: qui si rileggono i materiali della commessa.
              refreshMaterialQueries(qc);
            }} />}
          {rientroDi && <RientroMagazzinoDialog orderId={orderId} riga={rientroDi} onClose={() => setRientroDi(null)} />}
        </Suspense>
      </div>
    </TooltipProvider>
  );
}

export default MaterialiPerFase;

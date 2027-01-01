import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { apriNuovaScheda, gestiRiga, LinkApribile } from "@/lib/nuovaScheda";
import { useFasiCommerciali } from "./FaseCommerciale";
import { statoDocumentoFv, useFirmeFvRichieste } from "@/hooks/useFirmeFvRichieste";
import { fasi, situazioneCommerciale, statoDocumentoModulo } from "@/lib/preventivi/faseCommerciale";
import { leggiPagine } from "@/lib/preventivi/hubAnalisi";
import { AnteprimaHub } from "./AnteprimaHub";
import { preventivoModificabile } from "@/lib/quoteStatus";
import { linkFotovoltaico, progettoDiFirma } from "@/lib/preventivi/linkPreventivo";
import { SilvioPreventivi } from "./SilvioPreventivi";
/**
 * UnifiedPreventiviList — vista unica "Preventivi" cross-modulo.
 *
 * Aggrega in una sola tabella:
 *   - quotes (Classico)
 *   - sr_progetti (Serramenti)
 *   - v_fv_progetti_dashboard (Fotovoltaico)
 *
 * Layout:
 *   1. KPI Hero (4 metriche principali)
 *   2. Striscia avanzata navy (4 metriche aggiuntive)
 *   3. Grafici: Trend 6 mesi + Donut distribuzione per tipo
 *   4. Toolbar: search + Filtra + Export + counter
 *   5. Sub-tab stati
 *   6. Chip filtri attivi
 *   7. Tabella unificata (7 colonne) con paginazione + mobile cards
 *
 * Mapping stati cross-modulo → 5 unified states (bozza, in_corso, vinto, perso, altro).
 * Filtri persistenti in URL (?stato=…&tipo=…) per refresh/back-friendly.
 */
import { rigaDatiFiscali, TIPI_CLIENTE, tipoCliente, type TipoCliente } from "@/lib/preventivatore/datiFiscaliCliente";
import { DuplicaLavoroDialog } from "@/components/orders/DuplicaLavoroDialog";
import { lazy, Suspense, useMemo, useRef, useState, useEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { neutralizeXlsxCell } from "@/lib/csvExport";
import { messaggioEsportazioneNonRiuscita, registraEsportazioneCrm } from "@/lib/export/esportazioniCrm";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";
import { useEsportaClientiAuthorization } from "@/hooks/useEsportaClientiAuthorization";
import { useModuliVendita } from "@/lib/moduli-vendita";
import { SALES_AREAS } from "@/lib/moduli-vendita/areas";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Search, ChevronRight, ChevronLeft, FileText, RectangleVertical, Sun,
  Inbox, X, Target, TrendingUp, Clock,
  SlidersHorizontal, Download, Loader2, Hammer, Bath, Home, Wind, Zap, Flame, LayoutGrid, Waves,
  Trash2, MoreHorizontal, ExternalLink, Copy, Calculator } from "lucide-react";
import { cn } from "@/lib/utils";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { OperationalViewSwitch } from "@/components/orders/OperationalViewSwitch";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { UniformSelect } from "@/components/ui/uniform-select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PreventiviPipeline } from "./PreventiviPipeline";
import type { SpostamentoPreventivo } from "@/lib/preventivi/spostamentoPipeline";
import { conFirmaDigitale, NOME_VINTA } from "@/lib/preventivi/contrattoFirmato";
import type { Perdita } from "@/lib/preventivi/motivoPerdita";
import { salvaSpostamentoPreventivo } from "@/lib/preventivi/salvaSpostamentoPipeline";
import { BottoneGrafici } from "@/components/shared/BottoneGrafici";
import { useGraficiRicordati } from "@/hooks/useGraficiRicordati";
import { format } from "date-fns";
import { formatCurrency } from "@/lib/formatters";
import { UnifiedFiltersSheet, type UnifiedFilters, DEFAULT_FILTERS } from "./UnifiedFiltersSheet";
import { useFiltriUrl } from "@/hooks/useFiltriUrl";
import { useRicercaUrl } from "@/hooks/useRicercaUrl";
import {
  mapClassicoStato,
  statoConFirma,
  mapSerramentiStato,
  mapFotovoltaicoStato,
  mapRistrutturazioneStato,
  type UnifiedStato,
} from "@/lib/preventivi/statoUnificato";
import { normalizzaStatoPreventivo } from "../../../../supabase/functions/_shared/statoPreventivo";
import { Checkbox } from "@/components/ui/checkbox";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { PaginaVuota } from "@/components/dashboard/PezziCruscotti";
import { useTableSelection } from "@/hooks/useTableSelection";
import { UnifiedBulkToolbar, eliminaComputi, spostaNelCestino } from "./UnifiedBulkToolbar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/contexts/AuthContext";
import {
  appartieneAllaVista, contaPerStato, eBozzaVuota, eDaSeguire, eInScadenza, etichettaEta, etichettaScadenza, giorniDa, situazionePreventivo,
  vistaDaTesto, type VistaElenco,
} from "@/lib/preventivi/elencoPreventivi";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { CercaConFiltri, DettaglioFiltri, GruppoFiltri, KpiMobili, PannelloFiltri, RigaMobile, SceltaFiltro } from "@/components/mobile/FiltriMobile";
import { eRigaDiModulo } from "@/lib/moduli/quoteBridge";
import { importoPreventivoFv, type ImportoPreventivoFvInput } from "@/lib/fotovoltaico/importoPreventivo";
import { elencaComputiCloud, type RiepilogoComputoCloud } from "@/lib/computo/cloudComputo";
import { preventiviConvertitiInModulo, progettoNatoDa } from "@/lib/moduli/preventiviConvertiti";
import { elencaComputiPreventivo } from "@/lib/computo/editorNativo";
import { totaleElencoComputo } from "@/lib/computo/economiaComputo";
import { computoCambiatoDopoIlDocumento } from "@/lib/preventivi/computoAggiornato";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

const GraficiPreventivi = lazy(() => import("./GraficiPreventivi"));

export type PreventivoTipo = "classico" | "serramenti" | "fotovoltaico" | "ristrutturazione" | "bagni" | "tetti" | "climatizzazione" | "elettrico" | "termoidraulico" | "pavimenti" | "piscine" | "computo";
export type { UnifiedStato };

export interface UnifiedRow {
  id: string;
  tipo: PreventivoTipo;
  numero: string;
  /** Una riga di descrizione sotto il numero (il titolo del computo), quando il numero da solo non dice cosa sia. */
  titolo?: string | null;
  cliente: string;
  email?: string | null;
  telefono?: string | null;
  /** Per un'azienda o un ente pubblico, la persona di riferimento: non si vede in colonna ma si trova cercando. */
  referente?: string | null;
  /** Privato, azienda o ente pubblico, e i dati fiscali: si cercano e vanno nell'Excel (31/10/2026). */
  clienteTipo?: TipoCliente;
  fiscale?: string | null;
  /** Fin quando vale l'offerta, e quando il cliente l'ha aperta (preventivo classico, 31/10/2026). */
  scadenza?: string | null;
  apertoIl?: string | null;
  commerciale_id: string | null;
  commerciale_nome: string | null;
  fase?: keyof typeof fasi;
  /** Fotovoltaico: quando è stata chiesta la firma al cliente (gli altri mestieri lo tengono nel documento). */
  inviatoIl?: string | null;
  /** Fotovoltaico: chi guarda non può sapere se la firma è stata chiesta. */
  firmaIgnota?: boolean;
  stato_unif: UnifiedStato;
  stato_raw: string;
  /** Vinto senza la firma del cliente nel sistema (accordo a voce, contratto fuori dall'app). */
  senzaFirma?: boolean;
  /** Vinto: firmato nel sistema (digitale o dal link). Un contratto su carta caricato non lo è. */
  firmaDigitale?: boolean;
  /** Lo stato prima che una fase commerciale scelta a mano lo spostasse «In corso» (per il popup). */
  statoBase?: UnifiedStato;
  /** «Perso» perché è passata la validità: si legge «Scaduto», come nella pagina del preventivo. */
  scaduto?: boolean;
  totale: number | null;
  /** Computo: cambiato dopo il documento del cliente. «Vinto» si segna dal computo, che prima aggiorna gli importi. */
  computoCambiato?: boolean;
  data: string;
  /** Quando è stato creato. */
  creato?: string | null;
  /** Il modello del preventivatore usato (Finestre, Da vasca a doccia…), quando c'è. */
  modello?: string | null;
  href: string;
}

/** La pagina del preventivo: il clic apre il popup, la scheda nuova apre questa. */
export const indirizzoPreventivo = (r: Pick<UnifiedRow, "tipo" | "id" | "href">) => r.tipo === "classico" ? `/azienda/marketing/preventivi/${r.id}` : r.href;
export const targaStato = (r: UnifiedRow) => r.stato_unif === "vinto" ? { ...STATO_UNIF_LABEL.vinto, label: r.firmaDigitale ? NOME_VINTA.digitale : NOME_VINTA.senza } : r.fase ? { ...STATO_UNIF_LABEL.in_corso, label: fasi[r.fase] } : STATO_UNIF_LABEL[r.stato_unif];

/** Stato di un preventivo di modulo: comanda il documento di firma, altrimenti il progetto. */
function statoModulo(progetto: UnifiedStato, grezzo: string, firma?: FirmaModulo) {
  const stato_unif = statoConFirma(progetto, firma);
  // La stessa fase automatica del popup e della testata del preventivo.
  const fase = stato_unif === "in_corso" ? situazioneCommerciale(statoDocumentoModulo(grezzo, firma)).fase : undefined;
  return { stato_unif, ...(fase ? { fase } : {}), scaduto: normalizzaStatoPreventivo(stato_unif === progetto ? grezzo : firma?.status) === "scaduta", firmaDigitale: conFirmaDigitale(firma) };
}

type FirmaModulo = { status: string; sent_at: string | null; signed_at?: string | null; firma_modo?: string | null };
const FIRME_VUOTE = new Map<string, FirmaModulo>();

export const TIPO_LABEL: Record<PreventivoTipo, { label: string; className: string; color: string; Icon: React.ComponentType<{ className?: string }> }> = {
  classico:         { label: "Storico",         className: "bg-slate-100 text-slate-700 border-slate-200",   color: "#64748b", Icon: FileText },
  serramenti:       { label: "Serramenti",       className: "bg-orange-100 text-orange-700 border-orange-200", color: "#f97316", Icon: RectangleVertical },
  fotovoltaico:     { label: "Fotovoltaico",     className: "bg-amber-100 text-amber-800 border-amber-200",    color: "#f59e0b", Icon: Sun },
  ristrutturazione: { label: "Ristrutturazione", className: "bg-teal-100 text-teal-700 border-teal-200",       color: "#0d9488", Icon: Hammer },
  bagni:            { label: "Bagni",            className: "bg-cyan-100 text-cyan-700 border-cyan-200",       color: "#0891b2", Icon: Bath },
  tetti:            { label: "Tetti",            className: "bg-stone-100 text-stone-700 border-stone-200",    color: "#78716c", Icon: Home },
  climatizzazione:  { label: "Climatizzazione",  className: "bg-sky-100 text-sky-700 border-sky-200",          color: "#0284c7", Icon: Wind },
  elettrico:        { label: "Elettrico",        className: "bg-amber-100 text-amber-700 border-amber-200",    color: "#d97706", Icon: Zap },
  termoidraulico:   { label: "Termoidraulico",   className: "bg-rose-100 text-rose-700 border-rose-200",       color: "#e11d48", Icon: Flame },
  pavimenti:        { label: "Pavimenti",        className: "bg-teal-100 text-teal-700 border-teal-200",       color: "#0d9488", Icon: LayoutGrid },
  piscine:          { label: "Piscine",          className: "bg-blue-100 text-blue-700 border-blue-200",       color: "#2563eb", Icon: Waves },
  computo:          { label: "Computo",          className: "bg-cyan-100 text-cyan-800 border-cyan-200", color: "#0e7490", Icon: Calculator },
};

export const STATO_UNIF_LABEL: Record<UnifiedStato, { label: string; className: string }> = {
  bozza:    { label: "Bozza",    className: "bg-slate-100 text-slate-700 border-slate-200" },
  in_corso: { label: "In corso", className: "bg-blue-50 text-eic-navy-deep border-blue-200" },
  vinto:    { label: "Vinto",    className: "bg-emerald-100 text-emerald-700 border-emerald-200" },
  perso:    { label: "Perso",    className: "bg-rose-100 text-rose-700 border-rose-200" },
  altro:    { label: "Altro",    className: "bg-slate-100 text-slate-500 border-slate-200" },
};

// Le mappature di stato cross-modulo (mapClassicoStato/mapSerramentiStato/
// mapFotovoltaicoStato) vivono in @/lib/preventivi/statoUnificato — single
// source rispecchiata dalla vista DB v_preventivi_unificati.

const PAGE_SIZE = 50;

/** Il nome del modello come lo mostra la scelta del modello (Finestre e portefinestre, Da vasca a doccia…). */
const NOMI_MODELLO = new Map<string, string>(
  SALES_AREAS.flatMap((area) => area.interventions.map((i) => [`${area.sourceModule}/${i.id}`, i.title] as const)),
);
export function nomeModello(tipo: string, id: string | null | undefined): string | null {
  if (!id) return null;
  const nome = NOMI_MODELLO.get(`${tipo}/${id}`) ?? SALES_AREAS.flatMap((a) => a.interventions).find((i) => i.id === id)?.title;
  if (nome) return nome;
  const leggibile = id.replace(/[-_]+/g, " ").trim();
  return leggibile ? leggibile.charAt(0).toLocaleUpperCase("it") + leggibile.slice(1) : null;
}
// Di serie tutto su una riga, con tipo e modello in colonna (22/12/2026): chi vuole meno colonne le spegne.
const COLONNE_PREVENTIVI = [
  { chiave: "numero", etichetta: "Numero", fissa: true },
  { chiave: "cliente", etichetta: "Cliente" },
  { chiave: "oggetto", etichetta: "Oggetto" },
  { chiave: "stato", etichetta: "Stato" },
  { chiave: "situazione", etichetta: "Cosa fare" },
  { chiave: "totale", etichetta: "Totale" },
  { chiave: "tipo", etichetta: "Tipo" },
  { chiave: "modello", etichetta: "Modello" },
  { chiave: "commerciale", etichetta: "Commerciale" },
  { chiave: "scadenza", etichetta: "Scadenza" },
  { chiave: "creato", etichetta: "Creato", spentaDiSerie: true },
  { chiave: "aggiornato", etichetta: "Aggiornato" },
  { chiave: "referente", etichetta: "Referente", spentaDiSerie: true },
  { chiave: "fiscale", etichetta: "Dati fiscali", spentaDiSerie: true },
];

/** Candidati, non identità certe: nomi vuoti non vanno mai raggruppati. */
function nominativo(r: UnifiedRow): string {
  const nome = r.cliente.trim().replace(/\s+/g, " ").toLocaleLowerCase("it");
  return nome === "—" || nome === "-" ? "" : nome;
}

/** Format date sicuro: ritorna "—" se la stringa non è una data valida. */
type ClienteDellaRiga = { cliente_nome: string | null; cliente_cognome: string | null; cliente_email?: string | null; cliente_telefono?: string | null; cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null };
const eEnte = (r: ClienteDellaRiga) => (r.cliente_tipo === "azienda" || r.cliente_tipo === "pa") && !!r.cliente_ragione_sociale?.trim();
/** In colonna Cliente: la ragione sociale di un'azienda o di un ente pubblico, altrimenti nome e cognome (31/10/2026). */
function nomeClienteRiga(r: ClienteDellaRiga): string {
  return eEnte(r) ? r.cliente_ragione_sociale!.trim() : [r.cliente_nome, r.cliente_cognome].filter(Boolean).join(" ") || "—";
}
/** «P.IVA … · C.F. …» del cliente: si cerca, e va nell'Excel. */
function fiscaleRiga(r: ClienteDellaRiga): string | null {
  return rigaDatiFiscali({ tipo: tipoCliente(r.cliente_tipo), codiceFiscale: r.cliente_codice_fiscale, partitaIva: r.cliente_partita_iva }) || null;
}
/** La persona dietro l'azienda o l'ente: si trova cercando. */
function referenteRiga(r: ClienteDellaRiga): string | null {
  return eEnte(r) ? [r.cliente_nome, r.cliente_cognome].filter(Boolean).join(" ") || null : null;
}

function formatDateSafe(s: string | null | undefined): string {
  if (!s) return "—";
  const d = new Date(s);
  if (isNaN(d.getTime())) return "—";
  return format(d, "d MMM yyyy", { locale: dateFnsCampo() });
}

export function UnifiedPreventiviList({ onNuovo }: { /** Apre «Nuovo preventivo»; manca a chi non può crearne. */ onNuovo?: () => void } = {}) {
  const tr = useT();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const telefono = useIsMobile(640);
  // Telefono: stato, tipo e ordine in un pannello dal basso (erano una barra
  // con cestino e contatore, una riga di chip e una riga di schede di stato).
  const [filtriMobileAperti, setFiltriMobileAperti] = useState(false);
  const companyId = useEffectiveCompanyId();
  // Numero, cliente e totale dei preventivi: si esportano solo con «Esporta
  // Clienti» (gli amministratori ce l'hanno sempre). Il database lo ricontrolla.
  const { canExportClients: nativoEsporta, onlyAssigned, canEditPreventivi, canEditMarketingOpportunities, canViewCosts, canViewMargins, solaLettura } = usePermissions();
  const esporta = useEsportaClientiAuthorization();
  const canExportClients = nativoEsporta && esporta.preventivi;
  // La pagina di modifica del fotovoltaico chiede anche il permesso sulle opportunità.
  const puoModificareFv = canEditPreventivi && canEditMarketingOpportunities && !solaLettura;
  const queryClient = useQueryClient();
  // Tornando da un documento appena salvato l'elenco restava quello di prima fino alla ricarica della pagina:
  // le righe già in memoria si vedono subito, ma si rileggono sempre.
  useEffect(() => {
    void queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("unified-prev") && q.state.data !== undefined });
  }, [queryClient]);
  // Mentre si rilegge, le righe in memoria possono ancora avere il titolo di prima: lo si dice.
  const rileggendo = useIsFetching({ predicate: (q) => String(q.queryKey[0]).startsWith("unified-prev") && q.state.data !== undefined }) > 0;
  const sel = useTableSelection();
  const { moduli } = useModuliVendita();
  const colonne = useColonneTabella("preventivi-v2", COLONNE_PREVENTIVI);
  const [scrollTabella, setScrollTabella] = useState<HTMLDivElement | null>(null);
  const [selectedPreview,mostra]=useState<UnifiedRow|null>(null);
  const [clienteCorrelato, setClienteCorrelato] = useState<UnifiedRow | null>(null);

  // ─── I filtri stanno nell'indirizzo, e si ricordano (01/12/2026) ────────
  // Prima stavano in `useState` con un effetto che li rispecchiava nell'indirizzo: il tasto
  // indietro li ritrovava, ma chi tornava all'elenco dal menu ripartiva da zero — e importi,
  // date e stati del pannello non finivano nemmeno nell'indirizzo. Ora la fonte è una sola.
  const filtriUrl = useFiltriUrl("preventivi", {
    q: "", stato: "all", vista: "tutte", visualizzazione: "elenco",
    tipi: "", stati: "", comm: "all", min: "", max: "", dal: "", al: "", sort: "recent",
    // La vista si salva da sola (23/12/2026: prima c'era «Vista personale ▸ Salva filtri»).
  }, [], undefined, undefined, ["tipi", "stati", "comm", "min", "max", "sort"]);
  const v = filtriUrl.valori;
  const { testo: search, scriviTesto: setSearch } = useRicercaUrl(
    v.q,
    (testo) => filtriUrl.imposta("q", testo),
  );
  const statoTab = v.stato as UnifiedStato | "all";
  const setStatoTab = (valore: UnifiedStato | "all") => filtriUrl.impostaPiu({stato:valore,stati:"",vista:"tutte"});
  const vista = vistaDaTesto(v.vista);
  const setVista = (valore: VistaElenco) => filtriUrl.imposta("vista", valore);
  const visualizzazione: "elenco" | "pipeline" = v.visualizzazione === "pipeline" ? "pipeline" : "elenco";
  const setVisualizzazione = (valore: "elenco" | "pipeline") => filtriUrl.imposta("visualizzazione", valore);
  // Un oggetto solo, e sempre lo stesso finché l'indirizzo non cambia: l'effetto che
  // riporta alla prima pagina lo guarda per identità.
  const filters = useMemo<UnifiedFilters>(() => ({
    ...DEFAULT_FILTERS,
    tipi: v.tipi.split(",").filter(Boolean) as PreventivoTipo[],
    stati: v.stati.split(",").filter(Boolean) as UnifiedStato[],
    commercialeId: v.comm,
    importoMin: v.min,
    importoMax: v.max,
    dateFrom: v.dal,
    dateTo: v.al,
    sort: v.sort as UnifiedFilters["sort"],
  }), [v.tipi, v.stati, v.comm, v.min, v.max, v.dal, v.al, v.sort]);
  // Accetta anche la forma `set(prima => dopo)`, come il `useState` che ha sostituito.
  const setFilters = (
    prossimi: UnifiedFilters | ((prima: UnifiedFilters) => UnifiedFilters),
  ) => {
    const f = typeof prossimi === "function" ? prossimi(filters) : prossimi;
    filtriUrl.impostaPiu({
      tipi: f.tipi.join(","), stati: f.stati.join(","), comm: f.commercialeId,
      min: f.importoMin, max: f.importoMax, dal: f.dateFrom, al: f.dateTo, sort: f.sort,
    });
  };
  const { role, user } = useAuth();
  const { data: fasiSalvate, isError: erroreFasi, refetch: rileggiFasi } = useFasiCommerciali(companyId);
  // Elimina chi modifica i preventivi (12/11/2026), non solo l'amministratore.
  const puoEliminare = role === "super_admin" || role === "company_admin" || canEditPreventivi;
  const [daCestinare, setDaCestinare] = useState<UnifiedRow | null>(null);
  const [inDuplicazione, setInDuplicazione] = useState<string | null>(null);

  const [ristrutturazioneDaDuplicare, setRistrutturazioneDaDuplicare] = useState<string | null>(null);

  /** Tipi che si sanno duplicare dall'elenco: la copia nasce in bozza, senza firme né invii, e si apre per adattarla. */
  const sapDuplicare = (_r: UnifiedRow) => canEditPreventivi;
  const duplica = async (r: UnifiedRow) => {
    if (inDuplicazione || !companyId || !canEditPreventivi) return;
    if (r.tipo === "ristrutturazione") {
      if (canEditPreventivi) setRistrutturazioneDaDuplicare(r.id);
      return;
    }
    setInDuplicazione(r.id);
    try {
      let vai: string;
      let senzaCosti = false;
      if (r.tipo === "classico") {
        const { copiaInComputo } = await import("@/lib/quotes/copiaInComputo");
        const percorso = await copiaInComputo(r.id, companyId);
        if (!percorso) return;
        vai = percorso;
      } else if (r.tipo === "serramenti") {
        const { duplicaProgetto } = await import("@/lib/serramenti/api");
        const { newId } = await duplicaProgetto(r.id, { comeRevisione: false });
        vai = `/azienda/serramenti/${newId}/modifica`;
      } else if (r.tipo === "fotovoltaico") {
        const { duplicaProgettoFv } = await import("@/lib/fotovoltaico/queries");
        vai = linkFotovoltaico(await duplicaProgettoFv(r.id, { comeRevisione: false }), "bozza", puoModificareFv);
      } else {
        if (r.tipo === "computo" && computoData.find(c => c.id === r.id)?.locale) {
          throw new Error(tr("Apri il computo e salvalo nel gestionale prima di duplicarlo."));
        }
        const { duplicaPreventivoDaElenco } = await import("@/lib/quotes/duplicaPreventivoDaElenco");
        const copia = await duplicaPreventivoDaElenco(r.tipo, r.id, companyId);
        if (copia.nonAllegate.length) toast.warning(tr("Preventivo duplicato"), { description: tr("La copia è stata creata senza {numero} allegati. I file restano nel preventivo originale.", { numero: copia.nonAllegate.length }), duration: 10000 });
        vai = copia.href;
        senzaCosti = copia.costiNonCopiati || !canViewCosts || !canViewMargins;
      }
      void queryClient.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && String(q.queryKey[0]).startsWith("unified-prev") });
      toast.success(tr("Preventivo duplicato"), { description: senzaCosti ? tr("La copia parte in bozza, senza l'analisi costi.") : tr("La copia parte in bozza: aprila e adattala.") });
      navigate(vai);
    } catch (e) {
      toast.error(tr("Duplicazione non riuscita"), { description: messaggioErrore(e) });
    } finally {
      setInDuplicazione(null);
    }
  };
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Statistiche e grafici col bottone «Grafici» nella barra (25/11/2026): era un riquadro apribile
  // alto 46px fra i numeri e la ricerca. Si caricano solo quando si aprono, come prima.
  const [insightsOpen, setInsightsOpen] = useGraficiRicordati("preventivi-elenco");
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);

  const serramentiEnabled = useMemo(
    () => moduli.find((m) => m.modulo.slug === "serramenti")?.isEnabled ?? false,
    [moduli],
  );
  const fotovoltaicoEnabled = useMemo(
    () => moduli.find((m) => m.modulo.slug === "fotovoltaico")?.isEnabled ?? false,
    [moduli],
  );
  const ristrutturazioneEnabled = useMemo(
    () => moduli.find((m) => m.modulo.slug === "ristrutturazione")?.isEnabled ?? false,
    [moduli],
  );
  const bagniEnabled = useMemo(
    () => moduli.find((m) => m.modulo.slug === "bagni")?.isEnabled ?? false,
    [moduli],
  );
  const tettiEnabled = useMemo(
    () => moduli.find((m) => m.modulo.slug === "tetti")?.isEnabled ?? false,
    [moduli],
  );
  const climatizzazioneEnabled = useMemo(
    () => moduli.find((m) => m.modulo.slug === "climatizzazione")?.isEnabled ?? false,
    [moduli],
  );
  const elettricoEnabled = useMemo(
    () => moduli.find((m) => m.modulo.slug === "elettrico")?.isEnabled ?? false,
    [moduli],
  );
  const termoidraulicoEnabled = useMemo(
    () => moduli.find((m) => m.modulo.slug === "termoidraulico")?.isEnabled ?? false,
    [moduli],
  );
  const pavimentiEnabled = useMemo(
    () => moduli.find((m) => m.modulo.slug === "pavimenti")?.isEnabled ?? false,
    [moduli],
  );
  const piscineEnabled = useMemo(
    () => moduli.find((m) => m.modulo.slug === "piscine")?.isEnabled ?? false,
    [moduli],
  );

  // ─── Queries ─────────────────────────────────────────────────────────────
  const { data: quotesData = [], isLoading: loadingQuotes, isError: errloadingQuotes } = useQuery({
    queryKey: ["unified-prev-quotes", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const convertiti = preventiviConvertitiInModulo(companyId!);
      const data = await leggiPagine((from,to)=>supabase
        .from("quotes")
        .select("id, quote_number, title, description, client_name, client_company, client_email, client_phone, client_tipo, client_fiscal_code, client_vat_number, expires_at, viewed_at, signed_at, firma_modo, status, total, salesperson_id, created_at, updated_at, revision_number, source")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("id").range(from,to));
      const nascosti = await convertiti;
      // Le righe «modulo:…» sono il documento di firma di un preventivo di
      // modulo, che l'elenco mostra già dalla sua tabella: contarle qui lo
      // faceva comparire due volte, una come «Classico» vuoto.
      return (data as Array<{
        id: string; quote_number: string; title?: string | null; description?: string | null; client_name: string | null; client_company?: string | null; client_email?: string | null; client_phone?: string | null; client_tipo?: string | null; client_fiscal_code?: string | null; client_vat_number?: string | null; expires_at?: string | null; viewed_at?: string | null; signed_at?: string | null;
        firma_modo?: string | null; status: string; total: number | null; salesperson_id: string | null;
        created_at: string; updated_at: string | null;
        revision_number: number | null; source: string | null;
      // La bozza classica diventata un progetto di modulo (Bagni da WhatsApp…) la mostra già
      // il progetto: qui comparirebbe una seconda volta come «Classico» (07/12/2026).
      }>).filter((q) => !eRigaDiModulo(q.source) && !nascosti.has(q.id));
    },
  });

  // Lo stato dei preventivi di modulo lo dice il loro documento di firma, come nella pagina del preventivo.
  const { richieste: firmeFv, ignota: firmeFvIgnote, inCaricamento: loadingFirmeFv, errore: erroreFirmeFv } = useFirmeFvRichieste(companyId);
  const { data: firme = FIRME_VUOTE } = useQuery({
    queryKey: ["unified-prev-firme-moduli", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const righe = await leggiPagine((from,to)=>supabase.from("quotes").select("source, status, sent_at, signed_at, firma_modo").eq("company_id", companyId!).like("source", "modulo:%").is("deleted_at", null).order("id").range(from,to));
      return new Map((righe as Array<FirmaModulo & { source: string }>).map(q => [q.source.slice("modulo:".length), q]));
    },
  });

  // I preventivi con computo (29/10/2026): le bozze salvate nel gestionale e quelle solo su questo computer,
  // con stato e totale dal loro documento di firma («modulo:computo:<bozza>») quando c'è. Prima stavano in un
  // riquadro a parte in cima alla pagina, che occupava spazio e non si filtrava.
  const { data: computoData = [], isLoading: loadingComputi, isError: errloadingComputi } = useQuery({
    queryKey: ["unified-prev-computi", companyId, user?.id],
    enabled: !!companyId,
    queryFn: async () => {
      const [cloud, firme] = await Promise.all([
        elencaComputiCloud(companyId!).catch((): RiepilogoComputoCloud[] => []),
        leggiPagine((from,to)=>supabase.from("quotes").select("source, quote_number, status, total, updated_at, signed_at, firma_modo").eq("company_id", companyId!).like("source", "modulo:computo:%").is("deleted_at", null).order("id").range(from,to)),
      ]);
      const firma = new Map(((firme ?? []) as Array<{ source: string; quote_number: string | null; status: string; total: number | null; updated_at: string | null; signed_at: string | null; firma_modo: string | null }>).map(q => [q.source.slice("modulo:computo:".length), q]));
      const visti = new Set(cloud.map(c => c.id));
      const locali = user?.id ? (() => { try { return elencaComputiPreventivo(localStorage, companyId!, user.id).filter(l => !visti.has(l.id)); } catch { return []; } })() : [];
      return [
        ...cloud.map(c => ({ id: c.id, titolo: c.titolo, cliente: c.committente, voci: c.numeroVoci ?? 0, data: c.updatedAt, firma: firma.get(c.id) ?? null, locale: false, importo: c.totale, numero: c.numero ?? null })),
        // La bozza sul computer non ha una data: senza firma resta «—» e va in fondo, invece di sembrare toccata oggi.
        // L'importo si calcola dalla bozza intera, che qui c'è (come il totale salvato dei computi nel gestionale).
        ...locali.map(l => {
          const f = firma.get(l.id) ?? null;
          return { id: l.id, titolo: l.bozza.titolo, cliente: l.bozza.committente, voci: l.bozza.voci.length, data: f?.updated_at ?? "", firma: f, locale: true, numero: l.bozza.numero?.trim() || null,
            importo: totaleElencoComputo(l.bozza) };
        }),
      ];
    },
  });

  const { data: serramentiData = [], isLoading: loadingSerramenti, isError: errloadingSerramenti } = useQuery({
    queryKey: ["unified-prev-serramenti", companyId],
    enabled: !!companyId && serramentiEnabled,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await leggiPagine((from,to)=>(supabase as any)
        .from("sr_progetti")
        .select("id, code, modello:modello_snapshot->>modelId, intervento_titolo, cantiere_indirizzo, cliente_nome, cliente_cognome, cliente_email, cliente_telefono, cliente_tipo, cliente_ragione_sociale, cliente_codice_fiscale, cliente_partita_iva, stato, totale_min, totale_max, consulente_id, created_at, updated_at")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("id").range(from,to));
      return (data ?? []) as Array<{
        id: string; code: string; intervento_titolo?: string | null; cantiere_indirizzo?: string | null; cliente_nome: string | null; cliente_cognome: string | null; cliente_email?: string | null; cliente_telefono?: string | null; cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null;
        stato: string; totale_min: number | null; totale_max: number | null;
        consulente_id: string | null; created_at: string; updated_at: string | null;
      }>;
    },
  });

  const { data: fvData = [], isLoading: loadingFv, isError: errloadingFv } = useQuery({
    queryKey: ["unified-prev-fv", companyId],
    enabled: !!companyId && fotovoltaicoEnabled,
    queryFn: async () => {
      // Query alla TABLE (non alla view v_fv_progetti_dashboard) perché la view
      // non espone created_by. Ricaviamo cliente_nome con nested join su
      // marketing_contacts (FK fv_progetti.cliente_id → marketing_contacts.id).
      // Filtriamo annullato=false per matchare il comportamento della view originale.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await leggiPagine((from,to)=>(supabase as any)
        .from("fv_progetti")
        .select(`
          id, numero, modello:modello_snapshot->>modelId, stato, indirizzo, firmato_il, firma_modo, prezzo_vendita_iva_inclusa, prezzo_vendita_manuale, sconto_valore, sconto_eur_applicato, kit_bundle_id, kit_prezzo, iva_aliquota,
          created_by, created_at, updated_at, cliente_nome, cliente_cognome, cliente_email, cliente_telefono, cliente_tipo, cliente_ragione_sociale, cliente_codice_fiscale, cliente_partita_iva,
          cliente:marketing_contacts(first_name, last_name)
        `)
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .eq("annullato", false)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("id").range(from,to));
      type ClienteJoin = { first_name: string | null; last_name: string | null } | null;
      type Row = ImportoPreventivoFvInput & {
        id: string; numero: string; stato: string; indirizzo?: string | null; firmato_il?: string | null; firma_modo?: string | null;
        prezzo_vendita_iva_inclusa: number | null;
        created_by: string | null;
        created_at: string; updated_at: string | null;
        cliente: ClienteJoin;
        cliente_nome?: string | null; cliente_cognome?: string | null; cliente_email?: string | null; cliente_telefono?: string | null; cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null;
      };
      return ((data ?? []) as Row[]).map((r) => ({
        id: r.id,
        numero: r.numero,
        modello: (r as { modello?: string | null }).modello ?? null,
        indirizzo: r.indirizzo,
        email: r.cliente_email, telefono: r.cliente_telefono,
        stato: r.stato,
        firmato_il: r.firmato_il ?? null, firma_modo: r.firma_modo ?? null,
        // Il totale come lo dice la pagina del preventivo: la bozza col prezzo a corpo o col kit non ha ancora il
        // totale calcolato (lo scrive solo il calcolo finanziario) e l'elenco mostrava «—».
        importo: importoPreventivoFv(r),
        created_by: r.created_by,
        created_at: r.created_at,
        updated_at: r.updated_at,
        // Prima il cliente scritto nel preventivo (e la ragione sociale, se è un'azienda o un ente), poi il contatto collegato.
        cliente_nome: nomeClienteRiga({ cliente_nome: r.cliente_nome ?? null, cliente_cognome: r.cliente_cognome ?? null, cliente_tipo: r.cliente_tipo, cliente_ragione_sociale: r.cliente_ragione_sociale }).replace(/^—$/, "")
          || (r.cliente ? [r.cliente.first_name, r.cliente.last_name].filter(Boolean).join(" ") || null : null),
        referente: referenteRiga({ cliente_nome: r.cliente_nome ?? null, cliente_cognome: r.cliente_cognome ?? null, cliente_tipo: r.cliente_tipo, cliente_ragione_sociale: r.cliente_ragione_sociale }),
        fiscale: fiscaleRiga({ cliente_nome: null, cliente_cognome: null, cliente_tipo: r.cliente_tipo, cliente_codice_fiscale: r.cliente_codice_fiscale, cliente_partita_iva: r.cliente_partita_iva }),
        clienteTipo: tipoCliente(r.cliente_tipo),
      }));
    },
  });

  const { data: ristrutturazioneData = [], isLoading: loadingRistrutturazione, isError: errloadingRistrutturazione } = useQuery({
    queryKey: ["unified-prev-ristrutturazione", companyId],
    enabled: !!companyId && ristrutturazioneEnabled,
    queryFn: async () => {
      // Tabella rst_* non ancora nei tipi generati → query via (supabase as any),
      // stesso pattern di sr_progetti. La vista DB v_preventivi_unificati
      // (migration locale 20271001010000) rispecchia questo merge lato server.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await leggiPagine((from,to)=>(supabase as any)
        .from("rst_progetti")
        .select("id, code, modello:modello_snapshot->>modelId, tipo_intervento, cantiere_indirizzo, cliente_nome, cliente_cognome, cliente_email, cliente_telefono, cliente_tipo, cliente_ragione_sociale, cliente_codice_fiscale, cliente_partita_iva, stato, totale, created_by, created_at, updated_at")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("id").range(from,to));
      return (data ?? []) as Array<{
        id: string; code: string | null; tipo_intervento?: string | null; cantiere_indirizzo?: string | null; cliente_nome: string | null; cliente_cognome: string | null; cliente_email?: string | null; cliente_telefono?: string | null; cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null;
        stato: string; totale: number | null;
        created_by: string | null; created_at: string; updated_at: string | null;
      }>;
    },
  });

  const { data: bagniData = [], isLoading: loadingBagni, isError: errloadingBagni } = useQuery({
    queryKey: ["unified-prev-bagni", companyId],
    enabled: !!companyId && bagniEnabled,
    queryFn: async () => {
      // Tabella bgn_* non ancora nei tipi generati → query via (supabase as any),
      // stesso pattern di rst_progetti.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await leggiPagine((from,to)=>(supabase as any)
        .from("bgn_progetti")
        .select("id, code, modello:modello_snapshot->>modelId, cliente_nome, cliente_cognome, cliente_email, cliente_telefono, cliente_tipo, cliente_ragione_sociale, cliente_codice_fiscale, cliente_partita_iva, stato, totale, created_by, created_at, updated_at")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("id").range(from,to));
      return (data ?? []) as Array<{
        id: string; code: string | null; cliente_nome: string | null; cliente_cognome: string | null; cliente_email?: string | null; cliente_telefono?: string | null; cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null;
        stato: string; totale: number | null;
        created_by: string | null; created_at: string; updated_at: string | null;
      }>;
    },
  });

  const { data: tettiData = [], isLoading: loadingTetti, isError: errloadingTetti } = useQuery({
    queryKey: ["unified-prev-tetti", companyId],
    enabled: !!companyId && tettiEnabled,
    queryFn: async () => {
      // Tabella tet_* non ancora nei tipi generati → query via (supabase as any).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await leggiPagine((from,to)=>(supabase as any)
        .from("tet_progetti")
        .select("id, code, modello:modello_snapshot->>modelId, cliente_nome, cliente_cognome, cliente_email, cliente_telefono, cliente_tipo, cliente_ragione_sociale, cliente_codice_fiscale, cliente_partita_iva, stato, totale, created_by, created_at, updated_at")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("id").range(from,to));
      return (data ?? []) as Array<{
        id: string; code: string | null; cliente_nome: string | null; cliente_cognome: string | null; cliente_email?: string | null; cliente_telefono?: string | null; cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null;
        stato: string; totale: number | null;
        created_by: string | null; created_at: string; updated_at: string | null;
      }>;
    },
  });

  const { data: climatizzazioneData = [], isLoading: loadingClimatizzazione, isError: errloadingClimatizzazione } = useQuery({
    queryKey: ["unified-prev-climatizzazione", companyId],
    enabled: !!companyId && climatizzazioneEnabled,
    queryFn: async () => {
      // Tabella clm_* non ancora nei tipi generati → query via (supabase as any).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await leggiPagine((from,to)=>(supabase as any)
        .from("clm_progetti")
        .select("id, code, modello:modello_snapshot->>modelId, cliente_nome, cliente_cognome, cliente_email, cliente_telefono, cliente_tipo, cliente_ragione_sociale, cliente_codice_fiscale, cliente_partita_iva, stato, totale, created_by, created_at, updated_at")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("id").range(from,to));
      return (data ?? []) as Array<{
        id: string; code: string | null; cliente_nome: string | null; cliente_cognome: string | null; cliente_email?: string | null; cliente_telefono?: string | null; cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null;
        stato: string; totale: number | null;
        created_by: string | null; created_at: string; updated_at: string | null;
      }>;
    },
  });

  const { data: elettricoData = [], isLoading: loadingElettrico, isError: errloadingElettrico } = useQuery({
    queryKey: ["unified-prev-elettrico", companyId],
    enabled: !!companyId && elettricoEnabled,
    queryFn: async () => {
      // Tabella ele_* non ancora nei tipi generati → query via (supabase as any).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await leggiPagine((from,to)=>(supabase as any)
        .from("ele_progetti")
        .select("id, code, modello:modello_snapshot->>modelId, cliente_nome, cliente_cognome, cliente_email, cliente_telefono, cliente_tipo, cliente_ragione_sociale, cliente_codice_fiscale, cliente_partita_iva, stato, totale, created_by, created_at, updated_at")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("id").range(from,to));
      return (data ?? []) as Array<{
        id: string; code: string | null; cliente_nome: string | null; cliente_cognome: string | null; cliente_email?: string | null; cliente_telefono?: string | null; cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null;
        stato: string; totale: number | null;
        created_by: string | null; created_at: string; updated_at: string | null;
      }>;
    },
  });

  const { data: termoidraulicoData = [], isLoading: loadingTermoidraulico, isError: errloadingTermoidraulico } = useQuery({
    queryKey: ["unified-prev-termoidraulico", companyId],
    enabled: !!companyId && termoidraulicoEnabled,
    queryFn: async () => {
      // Tabella idr_* non ancora nei tipi generati → query via (supabase as any).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await leggiPagine((from,to)=>(supabase as any)
        .from("idr_progetti")
        .select("id, code, modello:modello_snapshot->>modelId, cliente_nome, cliente_cognome, cliente_email, cliente_telefono, cliente_tipo, cliente_ragione_sociale, cliente_codice_fiscale, cliente_partita_iva, stato, totale, created_by, created_at, updated_at")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("id").range(from,to));
      return (data ?? []) as Array<{
        id: string; code: string | null; cliente_nome: string | null; cliente_cognome: string | null; cliente_email?: string | null; cliente_telefono?: string | null; cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null;
        stato: string; totale: number | null;
        created_by: string | null; created_at: string; updated_at: string | null;
      }>;
    },
  });

  const { data: pavimentiData = [], isLoading: loadingPavimenti, isError: errloadingPavimenti } = useQuery({
    queryKey: ["unified-prev-pavimenti", companyId],
    enabled: !!companyId && pavimentiEnabled,
    queryFn: async () => {
      // Tabella pav_* non ancora nei tipi generati → query via (supabase as any).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await leggiPagine((from,to)=>(supabase as any)
        .from("pav_progetti")
        .select("id, code, modello:modello_snapshot->>modelId, cliente_nome, cliente_cognome, cliente_email, cliente_telefono, cliente_tipo, cliente_ragione_sociale, cliente_codice_fiscale, cliente_partita_iva, stato, totale, created_by, created_at, updated_at")
        .eq("company_id", companyId!)
        // La colonna deleted_at c'è dal 30/08/2026 (20280248000000_pav_progetti_cestino): senza
        // il filtro un progetto pavimenti spostato nel Cestino restava in elenco e nei KPI.
        .is("deleted_at", null)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("id").range(from,to));
      return (data ?? []) as Array<{
        id: string; code: string | null; cliente_nome: string | null; cliente_cognome: string | null; cliente_email?: string | null; cliente_telefono?: string | null; cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null;
        stato: string; totale: number | null;
        created_by: string | null; created_at: string; updated_at: string | null;
      }>;
    },
  });

  const { data: piscineData = [], isLoading: loadingPiscine, isError: errloadingPiscine } = useQuery({
    queryKey: ["unified-prev-piscine", companyId],
    enabled: !!companyId && piscineEnabled,
    queryFn: async () => {
      // Tabella pis_* non ancora nei tipi generati → query via (supabase as any).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await leggiPagine((from,to)=>(supabase as any)
        .from("pis_progetti")
        .select("id, code, modello:modello_snapshot->>modelId, cliente_nome, cliente_cognome, cliente_email, cliente_telefono, cliente_tipo, cliente_ragione_sociale, cliente_codice_fiscale, cliente_partita_iva, stato, totale, created_by, created_at, updated_at")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("id").range(from,to));
      return (data ?? []) as Array<{
        id: string; code: string | null; cliente_nome: string | null; cliente_cognome: string | null; cliente_email?: string | null; cliente_telefono?: string | null; cliente_tipo?: string | null; cliente_ragione_sociale?: string | null; cliente_codice_fiscale?: string | null; cliente_partita_iva?: string | null;
        stato: string; totale: number | null;
        created_by: string | null; created_at: string; updated_at: string | null;
      }>;
    },
  });

  const { data: profiles = [] } = useQuery({
    queryKey: ["unified-prev-profiles", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, first_name, last_name, email")
        .eq("company_id", companyId!);
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>;
    },
  });
  const { data: salespeople = [] } = useQuery({
    queryKey: ["unified-prev-salespeople", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("salespeople")
        .select("id, first_name, last_name")
        .eq("company_id", companyId!);
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; first_name: string; last_name: string }>;
    },
  });

  const commercialeNameById = useMemo(() => {
    const m = new Map<string, string>();
    profiles.forEach((p) => {
      m.set(p.id, [p.first_name, p.last_name].filter(Boolean).join(" ") || p.email || p.id.slice(0, 6));
    });
    salespeople.forEach((s) => m.set(s.id, `${s.first_name} ${s.last_name}`));
    return m;
  }, [profiles, salespeople]);

  const commercialiOptions = useMemo(() => {
    return Array.from(commercialeNameById.entries()).map(([id, name]) => ({ id, name }));
  }, [commercialeNameById]);

  // ─── Merge unificato ─────────────────────────────────────────────────────
  const allRows: UnifiedRow[] = useMemo(() => {
    const rows: UnifiedRow[] = [];
    for (const q of quotesData) {
      rows.push({
        id: q.id, tipo: "classico",
        creato: q.created_at ?? null,
        numero: (q.quote_number ?? "—") + (q.revision_number ? ` · Rev. ${q.revision_number}` : ""),
        titolo: q.title?.trim() || q.description?.trim() || null,
        // Un'azienda o un ente pubblico in colonna col suo nome (un preventivo di prima con l'azienda scritta conta come azienda).
        cliente: (q.client_tipo !== "privato" && q.client_company?.trim()) || q.client_name || "—",
        email: q.client_email, telefono: q.client_phone,
        referente: q.client_tipo !== "privato" && q.client_company?.trim() ? q.client_name : null,
        scadenza: q.expires_at ?? null, apertoIl: q.viewed_at ?? null,
        senzaFirma: mapClassicoStato(q.status) === "vinto" && !q.signed_at,
        firmaDigitale: conFirmaDigitale(q),
        ...(() => {
          // Un preventivo di prima senza tipo è un'azienda se ha ragione sociale o partita IVA, come nel preventivo.
          const t = q.client_tipo ? tipoCliente(q.client_tipo) : q.client_company?.trim() || q.client_vat_number?.trim() ? "azienda" : "privato";
          return { clienteTipo: t, fiscale: rigaDatiFiscali({ tipo: t, codiceFiscale: q.client_fiscal_code, partitaIva: q.client_vat_number }) || null };
        })(),
        commerciale_id: q.salesperson_id,
        commerciale_nome: q.salesperson_id ? commercialeNameById.get(q.salesperson_id) ?? null : null,
        ...situazioneCommerciale(q.status, fasiSalvate?.get(q.id)),
        scaduto: normalizzaStatoPreventivo(q.status) === "scaduta",
        stato_raw: q.status,
        totale: q.total != null ? Number(q.total) : null,
        data: q.updated_at ?? q.created_at,
        // Una bozza si apre per lavorarci, come quelle dei moduli: «modifica» la porta nel preventivatore nuovo.
        href: `/azienda/marketing/preventivi/${q.id}${canEditPreventivi && preventivoModificabile(q.status) ? "/modifica" : ""}`,
      });
    }
    for (const s of serramentiData) {
      const totale = s.totale_min && s.totale_max
        ? (Number(s.totale_min) + Number(s.totale_max)) / 2
        : null;
      rows.push({
        id: s.id, tipo: "serramenti",
        creato: s.created_at ?? null,
        modello: nomeModello("serramenti", (s as { modello?: string | null }).modello),
        numero: s.code ?? "—",
        titolo: [s.intervento_titolo, s.cantiere_indirizzo].filter(Boolean).join(" · ") || null,
        cliente: nomeClienteRiga(s), referente: referenteRiga(s), fiscale: fiscaleRiga(s), clienteTipo: tipoCliente(s.cliente_tipo),
        email: s.cliente_email, telefono: s.cliente_telefono,
        commerciale_id: s.consulente_id,
        commerciale_nome: s.consulente_id ? commercialeNameById.get(s.consulente_id) ?? null : null,
        ...statoModulo(mapSerramentiStato(s.stato), s.stato, firme.get(`sr:${s.id}`)),
        stato_raw: s.stato,
        totale,
        data: s.updated_at ?? s.created_at,
        href: `/azienda/serramenti/${s.id}/modifica`,
      });
    }
    for (const f of fvData) {
      rows.push({
        id: f.id, tipo: "fotovoltaico",
        creato: f.created_at ?? null,
        modello: nomeModello("fotovoltaico", (f as { modello?: string | null }).modello),
        numero: f.numero ?? "—",
        titolo: f.indirizzo?.trim() || null,
        cliente: f.cliente_nome ?? "—", referente: f.referente, fiscale: f.fiscale, clienteTipo: f.clienteTipo,
        email: f.email, telefono: f.telefono,
        commerciale_id: f.created_by,
        commerciale_nome: f.created_by ? commercialeNameById.get(f.created_by) ?? null : null,
        stato_unif: mapFotovoltaicoStato(f.stato),
        ...(mapFotovoltaicoStato(f.stato) === "in_corso" ? { fase: situazioneCommerciale(statoDocumentoFv(f.stato, firmeFv?.get(f.id), firmeFvIgnote)).fase } : {}),
        inviatoIl: firmeFv?.get(f.id) ?? null,
        firmaIgnota: f.stato === "emesso" && firmeFvIgnote,
        firmaDigitale: conFirmaDigitale({ signed_at: f.firmato_il, firma_modo: f.firma_modo }),
        stato_raw: f.stato,
        totale: f.importo != null ? Number(f.importo) : null,
        data: f.updated_at ?? f.created_at,
        href: linkFotovoltaico(f.id, f.stato, puoModificareFv),
      });
    }
    for (const r of ristrutturazioneData) {
      rows.push({
        id: r.id, tipo: "ristrutturazione",
        creato: r.created_at ?? null,
        modello: nomeModello("ristrutturazione", (r as { modello?: string | null }).modello),
        numero: r.code ?? "—",
        titolo: [r.tipo_intervento, r.cantiere_indirizzo].filter(Boolean).join(" · ") || null,
        cliente: nomeClienteRiga(r), referente: referenteRiga(r), fiscale: fiscaleRiga(r), clienteTipo: tipoCliente(r.cliente_tipo),
        email: r.cliente_email, telefono: r.cliente_telefono,
        commerciale_id: r.created_by,
        commerciale_nome: r.created_by ? commercialeNameById.get(r.created_by) ?? null : null,
        ...statoModulo(mapRistrutturazioneStato(r.stato), r.stato, firme.get(`rst:${r.id}`)),
        stato_raw: r.stato,
        totale: r.totale != null ? Number(r.totale) : null,
        data: r.updated_at ?? r.created_at,
        href: `/azienda/ristrutturazione/${r.id}/modifica`,
      });
    }
    for (const b of bagniData) {
      rows.push({
        id: b.id, tipo: "bagni",
        creato: b.created_at ?? null,
        modello: nomeModello("bagni", (b as { modello?: string | null }).modello),
        numero: b.code ?? "—",
        cliente: nomeClienteRiga(b), referente: referenteRiga(b), fiscale: fiscaleRiga(b), clienteTipo: tipoCliente(b.cliente_tipo),
        email: b.cliente_email, telefono: b.cliente_telefono,
        commerciale_id: b.created_by,
        commerciale_nome: b.created_by ? commercialeNameById.get(b.created_by) ?? null : null,
        ...statoModulo(mapRistrutturazioneStato(b.stato), b.stato, firme.get(`bagni:${b.id}`)),
        stato_raw: b.stato,
        totale: b.totale != null ? Number(b.totale) : null,
        data: b.updated_at ?? b.created_at,
        href: `/azienda/bagni/${b.id}/modifica`,
      });
    }
    for (const t of tettiData) {
      rows.push({
        id: t.id, tipo: "tetti",
        creato: t.created_at ?? null,
        modello: nomeModello("tetti", (t as { modello?: string | null }).modello),
        numero: t.code ?? "—",
        cliente: nomeClienteRiga(t), referente: referenteRiga(t), fiscale: fiscaleRiga(t), clienteTipo: tipoCliente(t.cliente_tipo),
        email: t.cliente_email, telefono: t.cliente_telefono,
        commerciale_id: t.created_by,
        commerciale_nome: t.created_by ? commercialeNameById.get(t.created_by) ?? null : null,
        ...statoModulo(mapRistrutturazioneStato(t.stato), t.stato, firme.get(`tetti:${t.id}`)),
        stato_raw: t.stato,
        totale: t.totale != null ? Number(t.totale) : null,
        data: t.updated_at ?? t.created_at,
        href: `/azienda/tetti/${t.id}/modifica`,
      });
    }
    for (const c of climatizzazioneData) {
      rows.push({
        id: c.id, tipo: "climatizzazione",
        creato: c.created_at ?? null,
        modello: nomeModello("climatizzazione", (c as { modello?: string | null }).modello),
        numero: c.code ?? "—",
        cliente: nomeClienteRiga(c), referente: referenteRiga(c), fiscale: fiscaleRiga(c), clienteTipo: tipoCliente(c.cliente_tipo),
        email: c.cliente_email, telefono: c.cliente_telefono,
        commerciale_id: c.created_by,
        commerciale_nome: c.created_by ? commercialeNameById.get(c.created_by) ?? null : null,
        ...statoModulo(mapRistrutturazioneStato(c.stato), c.stato, firme.get(`clm:${c.id}`)),
        stato_raw: c.stato,
        totale: c.totale != null ? Number(c.totale) : null,
        data: c.updated_at ?? c.created_at,
        href: `/azienda/climatizzazione/${c.id}/modifica`,
      });
    }
    for (const e of elettricoData) {
      rows.push({
        id: e.id, tipo: "elettrico",
        creato: e.created_at ?? null,
        modello: nomeModello("elettrico", (e as { modello?: string | null }).modello),
        numero: e.code ?? "—",
        cliente: nomeClienteRiga(e), referente: referenteRiga(e), fiscale: fiscaleRiga(e), clienteTipo: tipoCliente(e.cliente_tipo),
        email: e.cliente_email, telefono: e.cliente_telefono,
        commerciale_id: e.created_by,
        commerciale_nome: e.created_by ? commercialeNameById.get(e.created_by) ?? null : null,
        ...statoModulo(mapRistrutturazioneStato(e.stato), e.stato, firme.get(`ele:${e.id}`)),
        stato_raw: e.stato,
        totale: e.totale != null ? Number(e.totale) : null,
        data: e.updated_at ?? e.created_at,
        href: `/azienda/elettrico/${e.id}/modifica`,
      });
    }
    for (const td of termoidraulicoData) {
      rows.push({
        id: td.id, tipo: "termoidraulico",
        creato: td.created_at ?? null,
        modello: nomeModello("termoidraulico", (td as { modello?: string | null }).modello),
        numero: td.code ?? "—",
        cliente: nomeClienteRiga(td), referente: referenteRiga(td), fiscale: fiscaleRiga(td), clienteTipo: tipoCliente(td.cliente_tipo),
        email: td.cliente_email, telefono: td.cliente_telefono,
        commerciale_id: td.created_by,
        commerciale_nome: td.created_by ? commercialeNameById.get(td.created_by) ?? null : null,
        ...statoModulo(mapRistrutturazioneStato(td.stato), td.stato, firme.get(`idr:${td.id}`)),
        stato_raw: td.stato,
        totale: td.totale != null ? Number(td.totale) : null,
        data: td.updated_at ?? td.created_at,
        href: `/azienda/termoidraulico/${td.id}/modifica`,
      });
    }
    for (const pv of pavimentiData) {
      rows.push({
        id: pv.id, tipo: "pavimenti",
        creato: pv.created_at ?? null,
        modello: nomeModello("pavimenti", (pv as { modello?: string | null }).modello),
        numero: pv.code ?? "—",
        cliente: nomeClienteRiga(pv), referente: referenteRiga(pv), fiscale: fiscaleRiga(pv), clienteTipo: tipoCliente(pv.cliente_tipo),
        email: pv.cliente_email, telefono: pv.cliente_telefono,
        commerciale_id: pv.created_by,
        commerciale_nome: pv.created_by ? commercialeNameById.get(pv.created_by) ?? null : null,
        ...statoModulo(mapRistrutturazioneStato(pv.stato), pv.stato, firme.get(`pav:${pv.id}`)),
        stato_raw: pv.stato,
        totale: pv.totale != null ? Number(pv.totale) : null,
        data: pv.updated_at ?? pv.created_at,
        href: `/azienda/pavimenti/${pv.id}/modifica`,
      });
    }
    for (const ps of piscineData) {
      rows.push({
        id: ps.id, tipo: "piscine",
        creato: ps.created_at ?? null,
        modello: nomeModello("piscine", (ps as { modello?: string | null }).modello),
        numero: ps.code ?? "—",
        cliente: nomeClienteRiga(ps), referente: referenteRiga(ps), fiscale: fiscaleRiga(ps), clienteTipo: tipoCliente(ps.cliente_tipo),
        email: ps.cliente_email, telefono: ps.cliente_telefono,
        commerciale_id: ps.created_by,
        commerciale_nome: ps.created_by ? commercialeNameById.get(ps.created_by) ?? null : null,
        ...statoModulo(mapRistrutturazioneStato(ps.stato), ps.stato, firme.get(`pis:${ps.id}`)),
        stato_raw: ps.stato,
        totale: ps.totale != null ? Number(ps.totale) : null,
        data: ps.updated_at ?? ps.created_at,
        href: `/azienda/piscine/${ps.id}/modifica`,
      });
    }
    for (const c of computoData) {
      const computoCambiato = computoCambiatoDopoIlDocumento(c.firma, c);
      rows.push({
        id: c.id, tipo: "computo",
        // Il numero sta nel documento anche prima dell'invio: senza, in elenco c'era «Computo» e cercandolo non usciva niente.
        numero: c.firma?.quote_number || c.numero || "Computo",
        // «solo su questo PC» nel titolo, non nella colonna Commerciale, che sotto i 1280 px non si vede.
        titolo: [c.titolo.trim() || "Computo metrico", c.voci ? `${c.voci} ${c.voci === 1 ? "voce" : "voci"}` : null, c.locale ? "solo su questo PC" : null].filter(Boolean).join(" · "),
        cliente: c.cliente.trim() || "—",
        commerciale_id: null, commerciale_nome: null,
        ...situazioneCommerciale(c.firma?.status ?? "bozza", fasiSalvate?.get(c.id)),
        scaduto: normalizzaStatoPreventivo(c.firma?.status) === "scaduta",
        senzaFirma: mapClassicoStato(c.firma?.status) === "vinto" && !c.firma?.signed_at,
        firmaDigitale: conFirmaDigitale(c.firma),
        stato_raw: c.firma?.status ?? "bozza",
        // Finché è aperto vale il computo di adesso, sconto compreso; da deciso resta l'importo accettato.
        totale: c.firma?.total != null && !(computoCambiato && c.importo != null) ? Number(c.firma.total) : c.importo,
        computoCambiato,
        data: c.data,
        href: `/azienda/marketing/preventivi/computo?bozza=${c.id}`,
      });
    }
    for (const r of rows) {
      if (r.tipo === "classico" || r.tipo === "computo" || !["bozza","in_corso"].includes(r.stato_unif)) continue;
      const fase = fasiSalvate?.get(r.id);
      if (fase && fase !== "automatico" && !(r.fase === "inviato" && fase === "pronto")) {
        r.statoBase = r.stato_unif;
        r.fase = fase;
        r.stato_unif = "in_corso";
      }
    }
    // «Scaduto» non è uno stato (decisione del founder, 22/12/2026): la validità passata è un'informazione,
    // il preventivo resta aperto e lo stato si cambia come per gli altri (vinto, perso, riapertura).
    for (const r of rows) {
      if (!r.scaduto || r.stato_unif !== "perso") continue;
      r.stato_unif = "in_corso";
      r.fase = situazioneCommerciale("inviata", fasiSalvate?.get(r.id)).fase;
    }
    return rows;
  }, [fasiSalvate, canEditPreventivi, puoModificareFv, firme, firmeFv, firmeFvIgnote, computoData, quotesData, serramentiData, fvData, ristrutturazioneData, bagniData, tettiData, climatizzazioneData, elettricoData, termoidraulicoData, pavimentiData, piscineData, commercialeNameById]);
  /** Stessa mossa della pipeline: usata dalla pipeline e dal popup del preventivo. */
  const spostaPreventivo = async (riga: UnifiedRow, destinazione: UnifiedStato, piano?: SpostamentoPreventivo, perdita?: Perdita) => {
    if (!companyId || !canEditPreventivi) throw new Error(tr("Spostamento non disponibile"));
    let motivoSalvato: boolean;
    try { motivoSalvato = await salvaSpostamentoPreventivo(companyId, riga, destinazione, piano, perdita); }
    catch (error) {
      toast.error(tr("Spostamento non riuscito"), { description: error instanceof Error ? tr(error.message) : tr("Lo stato è cambiato o non hai i permessi. Aggiorna l’elenco.") });
      void queryClient.invalidateQueries({ predicate: q => String(q.queryKey[0]).startsWith("unified-prev") });
      throw error;
    }
    await queryClient.invalidateQueries({ predicate: q => ["module-quote", "preventivi-fasi"].includes(String(q.queryKey[0])) || String(q.queryKey[0]).startsWith("unified-prev") });
    if (!motivoSalvato) toast.warning(tr("Segnato come perso, ma il motivo non si è salvato."));
    else toast.success(tr("Preventivo spostato in {fase}", { fase: tr(STATO_UNIF_LABEL[destinazione].label) }));
  };
  const perNominativo = useMemo(() => {
    const gruppi = new Map<string, UnifiedRow[]>();
    for (const r of allRows) {
      const nome = nominativo(r);
      if (nome) {
        const presenti = gruppi.get(nome);
        if (presenti) presenti.push(r); else gruppi.set(nome, [r]);
      }
    }
    return gruppi;
  }, [allRows]);
  const correlatiCliente = clienteCorrelato ? perNominativo.get(nominativo(clienteCorrelato)) ?? [] : [];

  // ─── KPI globali (su dataset completo) ───────────────────────────────────
  const kpi = useMemo(() => {
    const by = (k: UnifiedStato) => allRows.filter((r) => r.stato_unif === k);
    const bozze = by("bozza");
    const inCorso = by("in_corso");
    const vinte = by("vinto");
    const perse = by("perso");

    const ricavoVinte = vinte.reduce((acc, r) => acc + (r.totale ?? 0), 0);
    const pipeline = inCorso.reduce((acc, r) => acc + (r.totale ?? 0), 0);
    const valorePerse = perse.reduce((acc, r) => acc + (r.totale ?? 0), 0);
    const decisioni = vinte.length + perse.length;
    const tassoConv = decisioni > 0 ? Math.round((vinte.length / decisioni) * 100) : null;
    const offerteAttive = inCorso.length + vinte.length + perse.length;
    const valoreMedio = offerteAttive > 0 ? (pipeline + ricavoVinte + valorePerse) / offerteAttive : 0;
    const ticketMedio = vinte.length > 0 ? ricavoVinte / vinte.length : 0;

    return {
      total: allRows.length,
      bozzeCount: bozze.length,
      inCorsoCount: inCorso.length,
      vintaCount: vinte.length,
      persoCount: perse.length,
      ricavoVinte, pipeline,
      tassoConv, valoreMedio, ticketMedio,
    };
  }, [allRows]);

  // ─── Filtri applicati ────────────────────────────────────────────────────
  // Edge cases gestiti:
  //  - importoMin/Max NaN → ignorato (no false negatives)
  //  - importoMin > importoMax → swap automatico (UX-forgiving)
  //  - dateFrom > dateTo → swap automatico
  //  - data riga malformata → tieni la riga (no falso esclusione)
  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    let importoMinN = filters.importoMin === "" ? null : Number(filters.importoMin);
    let importoMaxN = filters.importoMax === "" ? null : Number(filters.importoMax);
    if (importoMinN != null && !Number.isFinite(importoMinN)) importoMinN = null;
    if (importoMaxN != null && !Number.isFinite(importoMaxN)) importoMaxN = null;
    if (importoMinN != null && importoMaxN != null && importoMinN > importoMaxN) {
      [importoMinN, importoMaxN] = [importoMaxN, importoMinN];
    }
    let dateFrom = filters.dateFrom ? new Date(filters.dateFrom) : null;
    let dateTo = filters.dateTo ? new Date(filters.dateTo + "T23:59:59") : null;
    if (dateFrom && isNaN(dateFrom.getTime())) dateFrom = null;
    if (dateTo && isNaN(dateTo.getTime())) dateTo = null;
    if (dateFrom && dateTo && dateFrom > dateTo) {
      [dateFrom, dateTo] = [dateTo, dateFrom];
    }

    const adesso = new Date();
    let out = allRows.filter((r) => {
      if (statoTab !== "all" && r.stato_unif !== statoTab) return false;
      if (!appartieneAllaVista(r, vista, adesso)) return false;
      if (filters.tipi.length > 0 && !filters.tipi.includes(r.tipo)) return false;
      if (filters.commercialeId !== "all") {
        if (filters.commercialeId === "none") {
          if (r.commerciale_id) return false;
        } else if (r.commerciale_id !== filters.commercialeId) return false;
      }
      if (filters.stati.length > 0 && !filters.stati.includes(r.stato_unif)) return false;
      if (importoMinN != null && (r.totale ?? 0) < importoMinN) return false;
      if (importoMaxN != null && (r.totale ?? 0) > importoMaxN) return false;
      if (dateFrom || dateTo) {
        const data = new Date(r.data);
        if (!isNaN(data.getTime())) {
          if (dateFrom && data < dateFrom) return false;
          if (dateTo && data > dateTo) return false;
        }
      }
      if (s) {
        const blob = `${r.numero} ${r.titolo ?? ""} ${r.cliente} ${r.referente ?? ""} ${r.fiscale ?? ""} ${r.commerciale_nome ?? ""}`.toLowerCase();
        if (!blob.includes(s)) return false;
      }
      return true;
    });

    // Sort. tsSafe: data malformata → 0 (le mando in fondo)
    const tsOf = (s: string) => {
      const t = new Date(s).getTime();
      return Number.isFinite(t) ? t : 0;
    };
    out = [...out].sort((a, b) => {
      switch (filters.sort) {
        case "oldest":     return tsOf(a.data) - tsOf(b.data);
        case "client_desc": return b.cliente.localeCompare(a.cliente);
        case "value_desc": return (b.totale ?? 0) - (a.totale ?? 0);
        case "value_asc":  return (a.totale ?? 0) - (b.totale ?? 0);
        case "code_asc":   return a.numero.localeCompare(b.numero);
        case "code_desc":  return b.numero.localeCompare(a.numero);
        case "client_asc": return a.cliente.localeCompare(b.cliente);
        case "recent":
        default:
          return tsOf(b.data) - tsOf(a.data);
      }
    });
    return out;
  }, [allRows, search, statoTab, filters, vista]);

  // Reset pagina su cambio filtri (reset intenzionale di stato derivato).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setPage(1); }, [search, statoTab, filters, vista]);

  // ─── Paginazione ─────────────────────────────────────────────────────────
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, currentPage]);

  // ─── Conta filtri attivi (esclusi search + statoTab che sono inline) ────
  const advancedFiltersCount = useMemo(() => {
    let n = 0;
    if (filters.tipi.length > 0) n++;
    if (filters.commercialeId !== "all") n++;
    if (filters.stati.length > 0) n++;
    if (filters.importoMin !== "") n++;
    if (filters.importoMax !== "") n++;
    if (filters.dateFrom !== "") n++;
    if (filters.dateTo !== "") n++;
    if (filters.sort !== "recent") n++;
    return n;
  }, [filters]);

  // Telefono: il numero sul bottone dei filtri.
  const filtriMobileAttivi = (statoTab !== "all" ? 1 : 0) + (vista !== "tutte" ? 1 : 0) + advancedFiltersCount;

  // Una scrittura sola: quattro di fila ripartirebbero dall'indirizzo letto al rendering e
  // si cancellerebbero a vicenda. Il campo di ricerca si svuota da sé, seguendo l'indirizzo.
  const preview=selectedPreview&&allRows.find(item=>item.id===selectedPreview.id&&item.tipo===selectedPreview.tipo);
  const reset = () => filtriUrl.azzera();
  const essentials= !colonne.colonne.some(c=>c.chiave==="tipo");
  const noTitle= !colonne.colonne.some(c=>c.chiave==="oggetto");

  // ─── Export Excel (cross-modulo) ─────────────────────────────────────────
  const handleExportExcel = async () => {
    if (!canExportClients || !companyId) return;
    if (filtered.length === 0) {
      toast.error(tr("Nessun preventivo da esportare"));
      return;
    }
    setExporting(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      wb.creator = "Edilizia in Cloud";
      wb.created = new Date();
      const ws = wb.addWorksheet("Preventivi", { properties: { defaultRowHeight: 18 } });

      ws.columns = [
        { header: "Numero",       key: "numero",       width: 18 },
        { header: "Cliente",      key: "cliente",      width: 28 },
        { header: "Tipo",         key: "tipo",         width: 14 },
        { header: "Tipo cliente", key: "tipoCliente",  width: 16 },
        { header: "Dati fiscali", key: "fiscale",      width: 34 },
        { header: "Commerciale",  key: "commerciale",  width: 22 },
        { header: "Stato",        key: "stato",        width: 14 },
        { header: "Stato originale", key: "statoRaw",  width: 16 },
        { header: "Totale (€)",   key: "totale",       width: 14, style: { numFmt: '#,##0.00' } },
        { header: "Data",         key: "data",         width: 14, style: { numFmt: 'dd/mm/yyyy' } },
      ];
      ws.getRow(1).font = { bold: true };
      ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };

      filtered.forEach((r) => {
        ws.addRow({
          numero: neutralizeXlsxCell(r.numero),
          cliente: neutralizeXlsxCell(r.cliente),
          tipo: TIPO_LABEL[r.tipo].label,
          tipoCliente: r.clienteTipo ? TIPI_CLIENTE.find(t => t.valore === r.clienteTipo)?.etichetta ?? "" : "",
          fiscale: neutralizeXlsxCell(r.fiscale ?? ""),
          commerciale: neutralizeXlsxCell(r.commerciale_nome ?? ""),
          stato: targaStato(r).label,
          statoRaw: neutralizeXlsxCell(r.stato_raw),
          totale: r.totale ?? 0,
          data: new Date(r.data),
        });
      });

      const buf = await wb.xlsx.writeBuffer();
      // Prima il registro, poi il file: senza registrazione non parte.
      await registraEsportazioneCrm({
        companyId,
        oggetto: "preventivi",
        formato: "xlsx",
        righe: filtered.length,
        filtri: {
          ricerca: search,
          stato: statoTab === "all" ? null : statoTab,
          tipi: filters.tipi,
          stati: filters.stati,
          commerciale: filters.commercialeId === "all" ? null : filters.commercialeId,
          importo_min: filters.importoMin,
          importo_max: filters.importoMax,
          dal: filters.dateFrom,
          al: filters.dateTo,
          perimetro: onlyAssigned ? "solo i propri" : "tutta l'azienda",
        },
      });
      const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `preventivi-${format(new Date(), "yyyy-MM-dd")}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(tr("Esportati {n} preventivi", { n: filtered.length }));
    } catch (e) {
      console.error("[unified-prev] export failed", e);
      toast.error(messaggioEsportazioneNonRiuscita(e));
    } finally {
      setExporting(false);
    }
  };

  const erroreElenco=errloadingQuotes || errloadingComputi || errloadingSerramenti || errloadingFv || errloadingRistrutturazione || errloadingBagni || errloadingTetti || errloadingClimatizzazione || errloadingElettrico || errloadingTermoidraulico || errloadingPavimenti || errloadingPiscine;
  // Con le firme in arrivo, un fotovoltaico inviato mostrerebbe per un attimo lo stato sbagliato.
  const isLoading = (fotovoltaicoEnabled && loadingFirmeFv) || loadingComputi || loadingQuotes || loadingSerramenti || loadingFv || loadingRistrutturazione || loadingBagni || loadingTetti || loadingClimatizzazione || loadingElettrico || loadingTermoidraulico || loadingPavimenti || loadingPiscine;

  // `?apri=<id>` (link da notifiche, commesse, opportunità, creazione): il popup di quel preventivo. Un preventivo
  // appena nato può mancare dalla copia in memoria: prima di dire che non c'è, l'elenco si rilegge una volta.
  const [searchParams, setSearchParams] = useSearchParams();
  const { state: statoNavigazione } = useLocation();
  const daAprire = searchParams.get("apri");
  const [riletto, setRiletto] = useState<string | null>(null);
  const giaAperto = useRef<string | null>(null);
  const [invioPer, setInvioPer] = useState<string | null>(null);
  useEffect(() => {
    if (!daAprire) giaAperto.current = null;
    // Una volta sola per link: se l'elenco si ridisegna prima che l'indirizzo sia pulito, non si riapre.
    if (!daAprire || !companyId || giaAperto.current === daAprire) return;
    const togli = (nuovo?: string) => setSearchParams((prima) => {
      const p = new URLSearchParams(prima);
      if (nuovo) p.set("apri", nuovo); else p.delete("apri");
      return p;
    }, { replace: true });
    const riga = allRows.find((r) => r.id === daAprire);
    if (riga) {
      giaAperto.current = daAprire;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- apre ciò che chiede l'indirizzo, una volta sola per link
      if ((statoNavigazione as { apriInvioFirma?: boolean } | null)?.apriInvioFirma) setInvioPer(riga.id);
      mostra(riga);
      togli();
      return;
    }
    if (isLoading || erroreElenco) return;
    let attivo = true;
    void (async () => {
      const { data: riga, error } = await supabase.from("quotes").select("source, deleted_at").eq("id", daAprire).eq("company_id", companyId).maybeSingle();
      if (!attivo) return;
      // La copia di firma di un preventivo fatto col preventivatore: nell'elenco c'è lui, non la copia.
      const vero = progettoDiFirma(riga?.source);
      if (vero && vero !== daAprire) { togli(vero); return; }
      if (riletto !== daAprire && !riga?.deleted_at) {
        await queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("unified-prev") });
        if (attivo) setRiletto(daAprire);
        return;
      }
      const progetto = riga && !riga.deleted_at ? await progettoNatoDa(daAprire, companyId).catch((): null => null) : null;
      if (!attivo) return;
      if (progetto) { togli(progetto); return; }
      if (riga?.deleted_at) toast.info(tr("Preventivo nel cestino"), { description: tr("Apri il Cestino dalla lista Preventivi per ripristinarlo.") });
      else if (error) toast.error(tr("Non riesco ad aprire il preventivo"));
      else toast.error(tr("Preventivo non trovato"), { description: tr("Può essere nel cestino o in un'area che non vedi.") });
      togli();
    })();
    return () => { attivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [daAprire, companyId, allRows, isLoading, erroreElenco, riletto]);

  const tabCounts = {
    all: allRows.length,
    bozza: kpi.bozzeCount,
    in_corso: kpi.inCorsoCount,
    vinto: kpi.vintaCount,
    perso: kpi.persoCount,
    // Stati che non rientrano nei quattro principali (es. archiviati): senza
    // questo la somma delle schede non tornava con «Tutti».
    altro: contaPerStato(allRows).altro ?? 0,
  };
  const adessoElenco = new Date();
  const situazione = (r: UnifiedRow) => situazionePreventivo({ ...r, daTrasformare: r.tipo === "classico" && r.stato_raw === "accettata" }, tr, adessoElenco);
  /** La targa con il nome che dice di più: «Scaduto», «Da richiamare», «Visto dal cliente». Lo stato salvato non cambia. */
  const targaChiara = (r: UnifiedRow) => {
    const { stato, urgente } = situazione(r), targa = targaStato(r);
    return !stato ? targa : { label: stato, className: urgente ? "bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/40" : targa.className };
  };
  const conteggiVista = {
    da_seguire: allRows.filter((r) => eDaSeguire(r, adessoElenco)).length,
    bozze_vuote: allRows.filter((r) => eBozzaVuota(r)).length,
    in_scadenza: allRows.filter((r) => eInScadenza(r, adessoElenco)).length,
  };
  // Tipi presenti con quanti sono: i bottoni rapidi sopra la tabella.
  const tipiConteggio = (Object.keys(TIPO_LABEL) as PreventivoTipo[])
    .map((t) => ({ tipo: t, n: allRows.filter((r) => r.tipo === t).length }))
    .filter((x) => x.n > 0);
  const bozzeVuoteVisibili = filtered.filter((r) => eBozzaVuota(r));
  const cestinaSingolo = async () => {
    const riga = daCestinare;
    setDaCestinare(null);
    if (!riga || !companyId) return;
    const computo = riga.tipo === "computo";
    const { deleted, errors } = computo ? await eliminaComputi([riga.id], companyId, user?.id) : await spostaNelCestino([riga], companyId);
    if (errors.length) toast.error(computo ? tr("Non sono riuscito a eliminarlo: {errore}", { errore: String(errors[0]) }) : tr("Non sono riuscito a spostarlo nel cestino: {errore}", { errore: String(errors[0]) }));
    else if (deleted === 0) toast.warning(tr("Non eliminato: non hai i permessi su questo preventivo. Chiedi al titolare dell'azienda di darti l'accesso."));
    else toast.success(computo ? tr("Computo eliminato") : tr("Spostato nel cestino — recuperabile per 30 giorni"));
    void queryClient.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && String(q.queryKey[0]).startsWith("unified-prev") });
  };
  const freccia = (primo: UnifiedFilters["sort"], secondo: UnifiedFilters["sort"]) =>
    filters.sort === primo ? " ↓" : filters.sort === secondo ? " ↑" : "";
  const ordinaAria = (primo: UnifiedFilters["sort"], secondo: UnifiedFilters["sort"]): "ascending" | "descending" | "none" =>
    filters.sort === primo ? "descending" : filters.sort === secondo ? "ascending" : "none";
  // Intestazione cliccabile: un clic ordina, il secondo inverte.
  const ordinaPer = (primo: UnifiedFilters["sort"], secondo: UnifiedFilters["sort"]) =>
    setFilters({ ...filters, sort: filters.sort === primo ? secondo : primo });
  // Telefono: nel pannello solo i tipi che ci sono davvero in lista.
  const tipiPresenti = Array.from(new Set(allRows.map((r) => r.tipo)));

  const silvio = <SilvioPreventivi contesto={[tr("Preventivi")+" · "+filtered.length, tr("Da seguire")+" · "+filtered.filter(r=>eDaSeguire(r,adessoElenco)).length,tr("In scadenza")+" · "+filtered.filter(r=>eInScadenza(r,adessoElenco)).length,
        ...filtered.filter(r => eInScadenza(r, adessoElenco) || eDaSeguire(r, adessoElenco))
          .sort((a,b) => (a.scadenza || "9999").localeCompare(b.scadenza || "9999") || a.data.localeCompare(b.data))
          .slice(0,5).map(r => r.numero + " · " + (etichettaScadenza(r, adessoElenco) || tr("Fermo da {n} giorni", { n: giorniDa(r.data, adessoElenco) ?? "" })))
      ].join("\n")} domande={["Quali clienti devo richiamare oggi?","Quali offerte stanno per scadere?"]}/>;
  const passaStato = (stato: UnifiedStato) => setStatoTab(statoTab === stato ? "all" : stato);
  const passaVista = (chiave: VistaElenco) => filtriUrl.impostaPiu({ vista: vista === chiave ? "tutte" : chiave, stato: "all", stati: "" });
  /** I numeri sopra l'elenco: toccati, lo filtrano; ancora un tocco e si torna a tutti. In arancione ciò che aspetta qualcuno. */
  const numeri: { nome: string; valore: string | number; nota?: string; daFare?: boolean; attivo?: boolean; onClick?: () => void }[] = [
    { nome: tr("Bozze"), valore: kpi.bozzeCount, nota: tr("da completare"), attivo: statoTab === "bozza", onClick: () => passaStato("bozza") },
    { nome: tr("In corso"), valore: kpi.inCorsoCount, nota: kpi.pipeline > 0 ? tr("{importo} in trattativa", { importo: formatCurrency(kpi.pipeline) }) : tr("nessuna pipeline"), attivo: statoTab === "in_corso", onClick: () => passaStato("in_corso") },
    { nome: tr("Vinte"), valore: kpi.vintaCount, nota: kpi.tassoConv !== null ? tr("{tassoConv}% delle chiuse", { tassoConv: String(kpi.tassoConv ?? "") }) : undefined, attivo: statoTab === "vinto", onClick: () => passaStato("vinto") },
    { nome: tr("Valore vinto"), valore: importoKpi(kpi.ricavoVinte), nota: kpi.vintaCount > 0 ? `${formatCurrency(kpi.ricavoVinte)} · ${tr("ticket medio {ticketMedio}", { ticketMedio: formatCurrency(kpi.ticketMedio) })}` : undefined, attivo: statoTab === "vinto", onClick: () => passaStato("vinto") },
    { nome: tr("Da seguire"), valore: conteggiVista.da_seguire, daFare: true, attivo: vista === "da_seguire", onClick: () => passaVista("da_seguire") },
    { nome: tr("In scadenza"), valore: conteggiVista.in_scadenza, daFare: true, attivo: vista === "in_scadenza", onClick: () => passaVista("in_scadenza") },
    { nome: tr("Bozze vuote"), valore: conteggiVista.bozze_vuote, daFare: true, attivo: vista === "bozze_vuote", onClick: () => passaVista("bozze_vuote") },
  ];
  /** Filtri avanzati attivi: compaiono sotto la barra solo quando ci sono. */
  const filtriAttivi = advancedFiltersCount > 0 && (
    <div className="flex flex-wrap gap-1.5">
      {filters.tipi.length > 0 && (
        <FilterChip label={tr("Tipi: {elenco}", { elenco: filters.tipi.map((t) => tr(TIPO_LABEL[t].label)).join(", ") })} onClear={() => setFilters({ ...filters, tipi: [] })} />
      )}
      {filters.commercialeId !== "all" && (
        <FilterChip
          label={tr("Comm: {nome}", { nome: filters.commercialeId === "none" ? tr("non assegnato") : commercialeNameById.get(filters.commercialeId) ?? "—" })}
          onClear={() => setFilters({ ...filters, commercialeId: "all" })}
        />
      )}
      {filters.stati.length > 0 && (
        <FilterChip label={tr("Stati: {elenco}", { elenco: filters.stati.map((s) => tr(STATO_UNIF_LABEL[s].label)).join(", ") })} onClear={() => setFilters({ ...filters, stati: [] })} />
      )}
      {filters.importoMin !== "" && <FilterChip label={tr("Min: €{importoMin}", { importoMin: String(filters.importoMin ?? "") })} onClear={() => setFilters({ ...filters, importoMin: "" })} />}
      {filters.importoMax !== "" && <FilterChip label={tr("Max: €{importoMax}", { importoMax: String(filters.importoMax ?? "") })} onClear={() => setFilters({ ...filters, importoMax: "" })} />}
      {filters.dateFrom !== "" && <FilterChip label={tr("Da: {fonti}", { fonti: String(filters.dateFrom ?? "") })} onClear={() => setFilters({ ...filters, dateFrom: "" })} />}
      {filters.dateTo !== "" && <FilterChip label={tr("A: {data}", { data: filters.dateTo })} onClear={() => setFilters({ ...filters, dateTo: "" })} />}
      {filters.sort !== "recent" && <FilterChip label={tr("Ordine: {prezzo}", { prezzo: tr(SORT_LABEL[filters.sort]) })} onClear={() => setFilters({ ...filters, sort: "recent" })} />}
    </div>
  );

  return (
    <div className="min-w-0 space-y-3">
      {erroreFasi && <div role="alert" className="rounded-md border p-3 text-sm">
        {tr("Stato non disponibile.")}{" "}
        <button type="button" className="underline" onClick={() => void rileggiFasi()}>{tr("Riprova")}</button>
      </div>}
      {(erroreElenco || (fotovoltaicoEnabled && erroreFirmeFv)) && (
        <p role="alert" className="flex items-center gap-2 px-1 text-xs text-orange-700 dark:text-orange-300">
          {tr("Dati incompleti")}
          <button type="button" className="tap-compact font-medium underline underline-offset-2" onClick={()=>void queryClient.invalidateQueries({predicate:q=>q.queryKey[0]==="fv-firme-richieste"||String(q.queryKey[0]).startsWith("unified-prev")})}>{tr("Riprova")}</button>
        </p>
      )}
      {telefono ? (
        <KpiMobili coda={silvio} voci={numeri.map(({ nome, valore, daFare, attivo, onClick }) => ({
          label: nome, valore, attivo, onClick,
          tono: daFare && valore !== 0 ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]",
        }))} />
      ) : (
        <OperationalSummary label={tr("Riepilogo")} title={tr("Riepilogo")} icon={FileText} destra={silvio}>
          {numeri.map(({ nome, valore, nota, daFare, attivo, onClick }) => (
            <OperationalSummaryMetric key={nome} label={nome} value={valore} hint={nota} tone={daFare ? "orange" : "blue"} active={attivo} onClick={onClick} isLoading={isLoading} />
          ))}
        </OperationalSummary>
      )}
      {/* ─── Telefono: ricerca e bottone dei filtri ─── */}
      <CercaConFiltri
        className="md:hidden [&_input]:h-11 [&_input]:text-base [&_button]:h-11 [&_button]:w-11"
        valore={search}
        onCambia={setSearch}
        segnaposto={tr("Cerca preventivi")}
        filtriAttivi={filtriMobileAttivi}
        onApriFiltri={() => setFiltriMobileAperti(true)}
      />
      <PannelloFiltri
        aperto={filtriMobileAperti}
        onAperto={setFiltriMobileAperti}
        attivi={filtriMobileAttivi + Number(!!search)}
        onAzzera={reset}
        risultati={isLoading ? undefined : filtered.length}
      >
        <GruppoFiltri>
          <SceltaFiltro<UnifiedStato | "all"> titolo={tr("Stato")} valore={statoTab} onScegli={setStatoTab} scelte={[
            { value: "all", label: tr("Tutti") },
            { value: "bozza", label: tr("Bozze") },
            { value: "in_corso", label: tr("In corso") },
            { value: "vinto", label: tr("Vinti") },
            { value: "perso", label: tr("Persi") },
            ...(tabCounts.altro > 0 || statoTab === "altro" ? [{ value: "altro" as const, label: tr("Altri") }] : []),
          ]} />
          <SceltaFiltro<VistaElenco> titolo={tr("Da fare")} valore={vista} onScegli={setVista} scelte={[
            { value: "tutte", label: tr("Tutti") },
            { value: "da_seguire", label: tr("Da seguire") },
            { value: "in_scadenza", label: tr("In scadenza") },
            { value: "bozze_vuote", label: tr("Bozze vuote") },
          ]} />
          <DettaglioFiltri titolo={tr("Altri filtri")} riepilogo={advancedFiltersCount ? String(advancedFiltersCount) : undefined}>
            {(tipiPresenti.length > 1 || filters.tipi.length > 0) && (
              <SceltaFiltro titolo={tr("Tipo")} valore={filters.tipi.length > 1 ? "multipli" : filters.tipi[0] ?? "tutti"}
                onScegli={v => {
                  if (v !== "multipli") setFilters(f => ({ ...f, tipi: v === "tutti" ? [] : [v] }));
                }}
                scelte={[
                  { value: "tutti", label: tr("Tutti") },
                  ...(filters.tipi.length > 1 ? [{ value: "multipli" as const, label: tr("{n} selezionati", { n: filters.tipi.length }) }] : []),
                  ...Array.from(new Set([...tipiPresenti, ...filters.tipi])).map(t => ({ value: t, label: tr(TIPO_LABEL[t].label) })),
                ]} />
            )}
            <SceltaFiltro titolo={tr("Ordine")} valore={filters.sort} onScegli={v => setFilters(f => ({ ...f, sort: v }))}
              scelte={(Object.keys(SORT_LABEL) as UnifiedFilters["sort"][]).map(value => ({ value, label: tr(SORT_LABEL[value]) }))} />
            <button type="button" className="min-h-12 w-full px-3 text-left text-sm font-medium text-primary hover:bg-muted/40"
              onClick={() => { setFiltriMobileAperti(false); setFiltersOpen(true); }}>
              {tr("Filtri avanzati")}
            </button>
          </DettaglioFiltri>
        </GruppoFiltri>
      </PannelloFiltri>

      {rileggendo && <p role="status" className="text-xs text-muted-foreground md:hidden">{tr("Aggiorno l'elenco…")}</p>}

      {/* Ricerca e filtri restano nello stesso posto nelle due viste. */}
      <div className="max-md:hidden">
      <BarraElenco
        label={tr("Filtri")}
        sotto={filtriAttivi || undefined}
        destra={<>
          <span role="status" className="flex h-8 items-center whitespace-nowrap text-xs text-muted-foreground max-lg:sr-only">{rileggendo ? tr("Aggiorno l'elenco…") : tr("{n} preventivi", { n: filtered.length })}</span>
          {!isMobile && canExportClients && <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={handleExportExcel} disabled={erroreElenco || isLoading || exporting || !filtered.length} aria-label={tr("Esporta Excel")} title={tr("Esporta Excel")}>{exporting ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}</Button>}
          <BottoneGrafici aperti={insightsOpen} onCambia={setInsightsOpen} />
          {visualizzazione === "elenco" && <SceltaColonne colonne={colonne} compatto />}
          <OperationalViewSwitch value={visualizzazione} onChange={setVisualizzazione} label="Vista preventivi" />
        </>}
      >
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label={tr("Cerca preventivi")} placeholder={tr("Cerca numero, cliente o commerciale…")} value={search} onChange={e => setSearch(e.target.value)} className="h-8 pl-8 text-xs" />
        </div>
        <UniformSelect aria-label={tr("Stato preventivo")} value={statoTab} onChange={e => setStatoTab(e.target.value as UnifiedStato | "all")} className="h-8 w-auto min-w-[115px] text-xs">
          <option value="all">{tr("Tutti gli stati")} · {tabCounts.all}</option>
          {(["bozza", "in_corso", "vinto", "perso", "altro"] as UnifiedStato[]).map(stato => <option key={stato} value={stato}>{tr(STATO_UNIF_LABEL[stato].label)} · {tabCounts[stato]}</option>)}
        </UniformSelect>
        <UniformSelect aria-label={tr("Tipo preventivo")} value={filters.tipi.length > 1 ? "multipli" : filters.tipi[0] ?? "tutti"} onChange={e => setFilters({ ...filters, tipi: e.target.value === "tutti" ? [] : [e.target.value as PreventivoTipo] })} className="h-8 w-auto min-w-[110px] text-xs max-lg:hidden">
          <option value="tutti">{tr("Tutti i tipi")}</option>
          {filters.tipi.length > 1 && <option value="multipli" disabled>{tr("{n} selezionati", { n: filters.tipi.length })}</option>}
          {Array.from(new Set([...tipiPresenti, ...filters.tipi])).map(tipo => <option key={tipo} value={tipo}>{tr(TIPO_LABEL[tipo].label)}</option>)}
        </UniformSelect>

        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setFiltersOpen(true)} aria-label={tr("Filtri")}><SlidersHorizontal className="size-3.5" /> {tr("Filtri")}{advancedFiltersCount > 0 && <Badge className="h-5 px-1.5 text-[10px]">{advancedFiltersCount}</Badge>}</Button>
        {(search !== "" || statoTab !== "all" || vista !== "tutte" || advancedFiltersCount > 0) && <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1 px-2 text-xs" onClick={reset}><X className="size-3.5" /> {tr("Azzera filtri")}</Button>}
      </BarraElenco>
      </div>
      <div className="flex items-center justify-between gap-2 md:hidden">
        <span className="px-1 text-xs text-muted-foreground">{tr("{n} preventivi", { n: filtered.length })}</span>
        <OperationalViewSwitch value={visualizzazione} onChange={setVisualizzazione} label="Vista preventivi" />
      </div>
      {vista === "bozze_vuote" && puoEliminare && bozzeVuoteVisibili.length > 0 && <Button variant="outline" size="sm" onClick={() => sel.toggleAll(bozzeVuoteVisibili.map(r => `${r.tipo}:${r.id}`))}>{tr(bozzeVuoteVisibili.every(r => sel.isSelected(`${r.tipo}:${r.id}`)) ? "Deseleziona le {n} bozze vuote" : "Seleziona le {n} bozze vuote", { n: bozzeVuoteVisibili.length })}</Button>}

      {!isMobile && insightsOpen && <section aria-label={tr("Andamento e statistiche dei preventivi")} className="space-y-4 rounded-xl border bg-card p-4 max-md:hidden">
      {/* ─── Striscia navy avanzata: solo desktop. Su mobile è superflua — i 4 KPI
          sopra bastano e conversione/pipeline sono già nei loro hint. ─── */}
      {!isMobile && (
      <FasciaNumeri>
          <Dato icona={Target} nome={tr("Tasso conversione")} valore={kpi.tassoConv !== null ? `${kpi.tassoConv}%` : "—"} spiega={kpi.vintaCount + kpi.persoCount > 0 ? tr("{vintaCount}/{vintaCount2} con risposta", { vintaCount: String(kpi.vintaCount ?? ""), vintaCount2: kpi.vintaCount + kpi.persoCount }) : undefined} />
          <Dato icona={TrendingUp} nome={tr("Pipeline attiva")} valore={formatCurrency(kpi.pipeline)} spiega={tr(kpi.inCorsoCount === 1 ? "{n} offerta" : "{n} offerte", { n: kpi.inCorsoCount })} />
          <Dato icona={FileText} nome={tr("Valore medio")} valore={formatCurrency(kpi.valoreMedio)} spiega={tr(kpi.total - kpi.bozzeCount === 1 ? "su {n} offerta" : "su {n} offerte", { n: kpi.total - kpi.bozzeCount })} />
          <Dato icona={Clock} nome={tr("Cross-modulo")} valore={`${allRows.length}`} spiega={[
            quotesData.length > 0 ? tr("{n} classici", { n: quotesData.length }) : null,
            serramentiData.length > 0 ? tr("{n} serramenti", { n: serramentiData.length }) : null,
            fvData.length > 0 ? tr("{n} fotovoltaico", { n: fvData.length }) : null,
            ristrutturazioneData.length > 0 ? tr("{n} ristrutturazione", { n: ristrutturazioneData.length }) : null,
            bagniData.length > 0 ? tr("{n} bagni", { n: bagniData.length }) : null,
            tettiData.length > 0 ? tr("{n} tetti", { n: tettiData.length }) : null,
            climatizzazioneData.length > 0 ? tr("{n} climatizzazione", { n: climatizzazioneData.length }) : null,
            elettricoData.length > 0 ? tr("{n} elettrico", { n: elettricoData.length }) : null,
            termoidraulicoData.length > 0 ? tr("{n} termoidraulico", { n: termoidraulicoData.length }) : null,
            pavimentiData.length > 0 ? tr("{n} pavimenti", { n: pavimentiData.length }) : null,
            piscineData.length > 0 ? tr("{n} piscine", { n: piscineData.length }) : null,
          ].filter(Boolean).join(" · ") || tr("totale preventivi")} />
      </FasciaNumeri>
      )}

      <Suspense fallback={<p role="status" className="flex h-48 items-center justify-center text-sm text-muted-foreground">{tr("Caricamento dei grafici…")}</p>}>
        <GraficiPreventivi righe={allRows} ricavoFirmato={kpi.ricavoVinte} distribuzione={tipiConteggio.map(({ tipo, n }) => ({
          name: tr(TIPO_LABEL[tipo].label),
          color: TIPO_LABEL[tipo].color,
          value: n,
        }))} />
      </Suspense>

      </section>}

      {/* ─── Tabella ─── */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-4 space-y-2">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          ) : allRows.length === 0 ? (
            <PaginaVuota icona={Inbox} azione={onNuovo && <Button variant="outline" size="sm" onClick={onNuovo}>{tr("Crea il primo preventivo")}</Button>}>
              {tr("Qui prepari i preventivi e vedi quali sono in attesa, firmati o scaduti.")}
            </PaginaVuota>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center max-md:p-5">
              <Search className="h-10 w-10 mx-auto text-muted-foreground/30 mb-2 max-md:hidden" />
              <p className="text-sm font-medium">{tr("Nessun risultato con i filtri attuali")}</p>
              <div className="flex gap-2 justify-center mt-3">
                <Button variant="outline" size="sm" onClick={() => isMobile ? setFiltriMobileAperti(true) : setFiltersOpen(true)} className="text-xs gap-1">
                  <SlidersHorizontal className="h-3.5 w-3.5" /> {tr("Modifica filtri")}
                </Button>
                <Button variant="ghost" size="sm" onClick={reset} className="text-xs gap-1">
                  <X className="h-3.5 w-3.5" /> {tr("Azzera tutto")}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <UnifiedBulkToolbar
                selectedRows={filtered.filter((r) => sel.isSelected(`${r.tipo}:${r.id}`))}
                companyId={companyId}
                onClear={sel.clear}
                onDone={() => { sel.clear(); void queryClient.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && String(q.queryKey[0]).startsWith('unified-prev') }); }}
                puoModificare={canEditPreventivi}
              />
              {visualizzazione === "pipeline" ? (
                <PreventiviPipeline righe={filtered} selezionata={sel.isSelected} alterna={sel.toggle} correlati={setClienteCorrelato}
                  puoModificare={canEditPreventivi} puoEliminare={puoEliminare} puoDuplicare={sapDuplicare} inDuplicazione={inDuplicazione}
                  duplica={r => void duplica(r)} cestina={setDaCestinare} sposta={spostaPreventivo} apri={mostra} />
              ) : (
              <div className="hidden md:block">
                <BarraScorrimentoOrizzontale contenitore={scrollTabella} className="mx-3 my-2" />
                <Table wrapperRef={setScrollTabella} className="w-full text-xs [&_td]:px-2 [&_th]:px-2 [&_td]:py-2">
                  <TableHeader><TableRow className="bg-slate-50/60">
                    <TableHead className="w-10"><Checkbox checked={pageRows.length > 0 && pageRows.every(r => sel.isSelected(`${r.tipo}:${r.id}`))} onCheckedChange={() => sel.toggleAll(pageRows.map(r => `${r.tipo}:${r.id}`))} aria-label={tr("Seleziona pagina")} /></TableHead>
                    {colonne.colonne.map(col => {
                      const ordinamenti: Record<string, [UnifiedFilters["sort"], UnifiedFilters["sort"]]> = { numero: ["code_asc", "code_desc"], cliente: ["client_asc", "client_desc"], totale: ["value_desc", "value_asc"], aggiornato: ["recent", "oldest"] };
                      const ordine = ordinamenti[col.chiave];
                      return <TableHead key={col.chiave} className={cn("whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider text-slate-600", col.chiave === "totale" && "text-right")} aria-sort={ordine ? ordinaAria(...ordine) : undefined}>
                        {ordine ? <button type="button" onClick={() => ordinaPer(...ordine)}>{tr(col.etichetta)}{freccia(...ordine)}</button> : tr(col.etichetta)}
                      </TableHead>;
                    })}
                    <TableHead className="sticky right-0 w-10 bg-slate-50 dark:bg-card"><span className="sr-only">{tr("Azioni")}</span></TableHead>
                  </TableRow></TableHeader>
                  <TableBody>{pageRows.map(r => {
                    const tipo = TIPO_LABEL[r.tipo];
                    const stato = targaChiara(r);
                    const nCorrelati = perNominativo.get(nominativo(r))?.length ?? 0;
                    const situa = situazione(r);
                    return <TableRow key={`${r.tipo}:${r.id}`} className="cursor-pointer hover:bg-orange-50/40" {...gestiRiga(indirizzoPreventivo(r), () => mostra(r))}>
                      <TableCell onClick={e => e.stopPropagation()}><Checkbox checked={sel.isSelected(`${r.tipo}:${r.id}`)} onCheckedChange={() => sel.toggle(`${r.tipo}:${r.id}`)} aria-label={tr("Seleziona {nome}", { nome: r.numero })} /></TableCell>
                      {colonne.colonne.map(col => {
                        const values: Record<string, React.ReactNode> = {
                          numero: <div className="max-w-[155px] max-2xl:max-w-[120px]"><LinkApribile to={indirizzoPreventivo(r)} apri={() => mostra(r)} className="block max-w-full truncate font-semibold hover:underline" title={r.numero}>{r.numero}</LinkApribile>{essentials&&<span className="block truncate text-xs text-muted-foreground">{tr(tipo.label)}</span>}</div>,
                          cliente: <div className="flex max-w-[240px] items-center gap-2 max-2xl:max-w-[165px]"><div className="min-w-0"><span className="block truncate font-medium" title={r.cliente}>{r.cliente}</span>{noTitle&&r.titolo&&<span className="block truncate text-muted-foreground" title={r.titolo}>{r.titolo}</span>}</div>{nCorrelati > 1 && <button type="button" className="shrink-0 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 hover:underline" onClick={e => { e.stopPropagation(); setClienteCorrelato(r); }} aria-label={tr("{n} preventivi con il nome {nome}", { n: nCorrelati, nome: r.cliente })}>{nCorrelati}</button>}</div>,
                          oggetto: <span className="block max-w-[240px] truncate max-2xl:max-w-[125px]" title={r.titolo ?? undefined}>{r.titolo || "—"}</span>,
                          tipo: <Badge variant="outline" className={cn("whitespace-nowrap font-medium", tipo.className)}>{tr(tipo.label)}</Badge>,
                          modello: <span className="block max-w-[180px] truncate max-2xl:max-w-[95px]" title={r.modello ?? undefined}>{r.modello ? tr(r.modello) : "—"}</span>,
                          creato: formatDateSafe(r.creato),
                          commerciale: <span className="block max-w-[150px] truncate max-2xl:max-w-[110px]" title={r.commerciale_nome ?? undefined}>{r.commerciale_nome ?? "—"}</span>,
                          stato: <Badge variant="outline" title={tr(stato.label)} className={cn("whitespace-nowrap font-medium", stato.className)}>{tr(stato.label)}</Badge>,
                          situazione: <span className={cn("block whitespace-nowrap", situa.urgente && "font-medium text-orange-800 dark:text-orange-300")} title={[situa.cosa, situa.perche].filter(Boolean).join(" · ") || undefined}>{situa.cosa ? <>{situa.cosa}{situa.perche && <span className="font-normal"> · {situa.perche}</span>}</> : "—"}</span>,
                          totale: r.totale != null ? formatCurrency(r.totale) : "—",
                          scadenza: formatDateSafe(r.scadenza),
                          aggiornato: etichettaEta(r.data, adessoElenco) ?? formatDateSafe(r.data),
                          referente: r.referente ?? "—",
                          fiscale: r.fiscale ?? "—",
                        };
                        return <TableCell key={col.chiave} className={cn("whitespace-nowrap", col.chiave === "totale" && "text-right font-medium tabular-nums")} title={col.chiave === "aggiornato" ? formatDateSafe(r.data) : undefined}>{values[col.chiave]}</TableCell>;
                      })}
                      <TableCell className="sticky right-0 bg-card" onClick={e => e.stopPropagation()}><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-7" aria-label={tr("Azioni per {nome}", { nome: r.numero })}><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => mostra(r)}><ChevronRight className="mr-2 size-3.5" />{tr("Apri")}</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => apriNuovaScheda(indirizzoPreventivo(r))}><ExternalLink className="mr-2 size-3.5" />{tr("Apri in una nuova scheda")}</DropdownMenuItem>
                        {nCorrelati > 1 && <DropdownMenuItem onClick={() => setClienteCorrelato(r)}>{tr("Altri preventivi con questo nome")}</DropdownMenuItem>}
                        {sapDuplicare(r) && <DropdownMenuItem disabled={inDuplicazione === r.id} onClick={() => void duplica(r)}><Copy className="mr-2 size-3.5" />{tr("Duplica")}</DropdownMenuItem>}
                        {puoEliminare && <><DropdownMenuSeparator /><DropdownMenuItem className="text-destructive" onClick={() => setDaCestinare(r)}><Trash2 className="mr-2 size-3.5" />{r.tipo === "computo" ? tr("Elimina") : tr("Sposta nel cestino")}</DropdownMenuItem></>}
                      </DropdownMenuContent></DropdownMenu></TableCell>
                    </TableRow>;
                  })}</TableBody>
                </Table>
              </div>
              )}

              {/* Telefono: una riga per preventivo (cliente; numero, tipo e data;
                  importo e stato a destra). Erano schede da tre righe con due
                  etichette colorate e l'icona del commerciale: quattro a schermo. */}
              <div className={cn("md:hidden elenco-telefono divide-y divide-border", visualizzazione === "pipeline" && "hidden")}>
                {pageRows.map((r) => {
                  const tipoCfg = TIPO_LABEL[r.tipo];
                  const statoCfg = targaChiara(r), situa = situazione(r);
                  const senzaCliente = !r.cliente || r.cliente.trim() === "—" || r.cliente.trim() === "-";
                  const coloreStato =
                    situa.urgente ? "text-orange-800 dark:text-orange-300"
                    : r.stato_unif === "vinto" ? "text-emerald-700 dark:text-emerald-400"
                    : r.stato_unif === "perso" ? "text-rose-600 dark:text-rose-400"
                    : r.stato_unif === "in_corso" ? "text-blue-700 dark:text-blue-300"
                    : "text-muted-foreground";
                  return (
                    <div key={`${r.tipo}-${r.id}`} className="flex items-center">
                    {/* Sul telefono si seleziona come da computer (12/11/2026): la barra in alto
                        segna come persi o sposta nel cestino. Area di tocco 44 px. */}
                    <label className="flex h-11 w-11 shrink-0 items-center justify-center" onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        checked={sel.isSelected(`${r.tipo}:${r.id}`)}
                        onCheckedChange={() => sel.toggle(`${r.tipo}:${r.id}`)}
                        aria-label={tr("Seleziona {nome}", { nome: String(r.numero ?? "") })}
                      />
                    </label>
                    <div className="min-w-0 flex-1"><RigaMobile
                      onClick={() => mostra(r)}
                      // Senza cliente il titolo è il numero (una riga «—» non si riconosce).
                      titolo={senzaCliente ? r.numero : r.cliente}
                      sottotitolo={[senzaCliente ? null : r.numero,
                        situa.perche ?? situa.cosa,
                        r.titolo && r.titolo !== r.cliente ? r.titolo : tr(tipoCfg.label)].filter(Boolean).join(" · ")}
                      valore={r.totale != null && r.totale > 0 ? formatCurrency(r.totale) : "—"}
                      stato={<span className={coloreStato}>{tr(statoCfg.label)}</span>}
                    /></div>
                    {sapDuplicare(r) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label={tr("Altre azioni per {nome}", { nome: String(r.numero ?? "") })}>
                            <MoreHorizontal aria-hidden="true" className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem className="min-h-11" disabled={inDuplicazione === r.id} onSelect={() => void duplica(r)}>
                            <Copy className="mr-2 size-4" /> {tr("Duplica preventivo")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                    </div>
                  );
                })}
              </div>

              {visualizzazione === "elenco" && totalPages > 1 && (
                <div className="flex items-center justify-between gap-2 p-3 border-t bg-slate-50/40">
                  <span className="text-xs text-muted-foreground">{tr("{da}–{a} di {totale}", { da: (currentPage - 1) * PAGE_SIZE + 1, a: Math.min(currentPage * PAGE_SIZE, filtered.length), totale: filtered.length })}</span>
                  <div className="flex items-center gap-1">
                    <Button variant="outline" size="sm" className="h-11 w-11 p-0"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={currentPage === 1} aria-label={tr("Pagina precedente")}>
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <span className="text-xs px-2 tabular-nums">{tr("Pag {currentPage} / {totalPages}", { currentPage: String(currentPage ?? ""), totalPages: String(totalPages ?? "") })}</span>
                    <Button variant="outline" size="sm" className="h-11 w-11 p-0"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages} aria-label={tr("Pagina successiva")}>
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!clienteCorrelato} onOpenChange={open => { if (!open) setClienteCorrelato(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{tr("Preventivi per {nome}", { nome: clienteCorrelato?.cliente ?? "" })}</DialogTitle>
            <DialogDescription>{tr("Documenti con lo stesso nominativo. Verifica il cliente: nomi uguali possono riferirsi a persone diverse. Ogni preventivo resta indipendente.")}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[55vh] divide-y overflow-y-auto">
            {correlatiCliente.map(r => <button key={`${r.tipo}:${r.id}`} type="button" onClick={() => { setClienteCorrelato(null); mostra(r); }} className="flex w-full items-center gap-3 py-3 text-left hover:bg-muted/40">
              <span className="min-w-0 flex-1"><span className="block font-medium">{r.numero} · {tr(TIPO_LABEL[r.tipo].label)}</span><span className="block truncate text-xs text-muted-foreground">{r.titolo || tr("Oggetto non indicato")} · {formatDateSafe(r.data)}</span></span>
              <Badge variant="outline" className={targaStato(r).className}>{tr(targaStato(r).label)}</Badge>
              <span className="whitespace-nowrap text-sm font-medium">{r.totale != null ? formatCurrency(r.totale) : "—"}</span><ChevronRight className="size-4 shrink-0" />
            </button>)}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!daCestinare} onOpenChange={(o) => { if (!o) setDaCestinare(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{daCestinare?.tipo === "computo" ? tr("Elimina il computo {titolo}", { titolo: daCestinare?.titolo ?? "" }) : tr("Sposta {numero} nel cestino", { numero: String(daCestinare?.numero ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {daCestinare?.tipo === "computo"
                ? tr("I computi non hanno il cestino: si elimina definitivamente e non si recupera. Il preventivo firmato, se c'è, resta.")
                : tr("Sparisce dalla lista e resta recuperabile dal Cestino per 30 giorni. Dopo, l'eliminazione è definitiva.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={cestinaSingolo} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {daCestinare?.tipo === "computo" ? tr("Elimina") : tr("Sposta nel cestino")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DuplicaLavoroDialog tipo="rst" sourceId={ristrutturazioneDaDuplicare ?? ""}
        open={!!ristrutturazioneDaDuplicare}
        onOpenChange={(open) => { if (!open) setRistrutturazioneDaDuplicare(null); }}
        onDuplicato={(id) => {
          void queryClient.invalidateQueries({ queryKey: ["unified-prev-ristrutturazione", companyId] });
          navigate(`/azienda/ristrutturazione/${id}/modifica`);
        }} />

      {preview&&companyId&&<AnteprimaHub key={preview.tipo+preview.id} r={preview} apriInvio={invioPer===preview.id} company={companyId} trova={id=>allRows.find(x=>x.id===id)??null} apri={mostra} sposta={canEditPreventivi?spostaPreventivo:undefined} targaTipo={TIPO_LABEL[preview.tipo]} targaStato={targaChiara(preview)} chiudi={()=>{setInvioPer(null);mostra(null)}} duplica={sapDuplicare(preview)?()=>{mostra(null);void duplica(preview)}:undefined} correlati={(perNominativo.get(nominativo(preview))?.length??0)>1?()=>{mostra(null);setClienteCorrelato(preview)}:undefined}/>}
      {/* ─── Sheet filtri laterale ─── */}
      <UnifiedFiltersSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        filters={filters}
        onApply={setFilters}
        vista={vista}
        onVista={setVista}
        conteggi={conteggiVista}
        commerciali={commercialiOptions}
        serramentiEnabled={serramentiEnabled}
        fotovoltaicoEnabled={fotovoltaicoEnabled}
        ristrutturazioneEnabled={ristrutturazioneEnabled}
        bagniEnabled={bagniEnabled}
        tettiEnabled={tettiEnabled}
        climatizzazioneEnabled={climatizzazioneEnabled}
        elettricoEnabled={elettricoEnabled}
        termoidraulicoEnabled={termoidraulicoEnabled}
        pavimentiEnabled={pavimentiEnabled}
        piscineEnabled={piscineEnabled}
        totalResults={filtered.length}
      />
    </div>
  );
}

/* ─── Sort labels (esportati per chip) ──────────────────────────────────── */
const SORT_LABEL: Record<UnifiedFilters["sort"], string> = {
  recent: "Più recenti",
  oldest: "Più vecchi",
  value_desc: "Importo ↓",
  value_asc: "Importo ↑",
  code_asc: "Codice A→Z",
  code_desc: "Codice Z→A",
  client_asc: "Cliente A→Z",
  client_desc: "Cliente Z→A",
};

/* ─── Componenti interni ────────────────────────────────────────────────── */

/** Dal milione in su la cifra intera non entra nel riquadro («19.796.108,5…»): «19,8 mln €», e l'intera al passaggio del mouse. */
function importoKpi(v: number): string {
  return Math.abs(v) >= 1_000_000 ? `${new Intl.NumberFormat(intlCampo(), { maximumFractionDigits: 1 }).format(v / 1_000_000)} mln €` : formatCurrency(v);
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <button
      type="button"
      onClick={onClear}
      className="inline-flex items-center gap-1 rounded-full bg-orange-100 hover:bg-orange-200 text-orange-700 text-[11px] px-2.5 py-1 transition-colors"
    >
      {label}
      <X className="h-3 w-3" />
    </button>
  );
}

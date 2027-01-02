import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { DocumentiInPopup } from "@/components/orders/DocumentiInPopup";
import { useNavigaDocumento } from "@/lib/orders/documentoPopup";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO, TestataScheda } from "@/components/orders/TestataScheda";
import { BarraElenco, FiltriTablet, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { cn } from "@/lib/utils";
import { useNavigate, useSearchParams } from "react-router-dom";
import { LINGUETTE_CON_CONTEGGIO, type LinguettaConConteggio } from "@/lib/finance/riepilogoPeriodoTipi";
import { filtraScadenzario, queryFontiScadenzario, linkFonteScadenza, fatturaDellaScadenza } from "@/lib/finance/fontiScadenzario";
import { lazy, Suspense, useState, useMemo, useCallback, useEffect, useRef } from "react";
import { withAbortableClientTimeout } from "@/lib/query-timeout";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CalendarClock, Plus, Loader2, Search, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { readAllPages } from "@/lib/personale/readAllPages";
import { EsportaScadenzario } from "@/components/scadenzario/EsportaScadenzario";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { completaCommesseScadenze, completaPerEsportazione, noteFattureScadenze } from "@/lib/finance/commesseScadenza";
import { useScadenzario, type ScadenzarioFilters } from "@/hooks/useScadenzario";
import { invalidaFattureImportate } from "@/components/fatturazione/GestionaleEsterno";
import { AnnullaIncassoDialog } from "@/components/scadenzario/AnnullaIncassoDialog";
import { ScegliPeriodo, leggiMese, presetMese } from "@/components/scadenzario/NavigatoreMese";
import { useFiltriUrl } from "@/hooks/useFiltriUrl";
import { useRicercaUrl } from "@/hooks/useRicercaUrl";
import { StrisciaMesi } from "@/components/scadenzario/StrisciaMesi";
import { RiepilogoPeriodo, type RiquadroPeriodo } from "@/components/scadenzario/RiepilogoPeriodo";
import { DaPagare } from "@/components/scadenzario/DaPagare";
import { QuadraturaScadenzario } from "@/components/scadenzario/QuadraturaScadenzario";
import { filtraRigheScadenzario, leggiRicerca } from "@/lib/finance/ricercaScadenzario";
import { giornoPrima, useRiepilogoPeriodo } from "@/lib/finance/riepilogoPeriodoScadenzario";
import { DaVedereSubito, type DaVedere } from "@/components/scadenzario/DaVedereSubito";
import { useSettimanaScadenzario } from "@/lib/finance/settimanaScadenzario";
import { domenicaDi } from "@/lib/finance/incassiSettimanali";
import { DistintePagamenti } from "@/components/scadenzario/DistintePagamenti";
import ScadenzarioTable from "@/components/scadenzario/ScadenzarioTable";
import { DEF_SCADENZE } from "@/lib/scadenzario/colonneScadenzario";
import { periodoNomeFile, pezzoNomeFile } from "@/lib/scadenzario/esportaScadenzario";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { ScadenzaDettaglio } from "@/components/scadenzario/ScadenzaDettaglio";
import { IncassaFatturaScadenza } from "@/components/scadenzario/IncassaFatturaScadenza";
import MarkPaidDialog from "@/components/scadenzario/MarkPaidDialog";
import NewScadenzaDialog from "@/components/scadenzario/NewScadenzaDialog";
import AdempimentiFiscali from "@/components/scadenzario/AdempimentiFiscali";
import { IncassiPerSettimanaVista } from "@/components/scadenzario/IncassiPerSettimana";
import { EffettiPanel } from "@/components/scadenzario/EffettiPanel";
import ChiudiEffettoDialog from "@/components/scadenzario/ChiudiEffettoDialog";
import { useEffettiElenco, type Effetto as EffettoLetto } from "@/hooks/useEffetti";
import { effettiPerRiga, idCoperti, testoEffettiExport } from "@/lib/finance/effettiScadenzario";
import { TablePagination } from "@/components/ui/table-pagination";
import type { Scadenza } from "@/hooks/useScadenzario";
import { useAuth } from "@/contexts/AuthContext";
import FattureDaRegistrareCard from "@/components/scadenzario/FattureDaRegistrareCard";
import { GraficoEntrateUscite } from "@/components/charts/grafici/GraficoEntrateUscite";
import { startOfMonth, endOfMonth, startOfWeek, endOfWeek, startOfQuarter, endOfQuarter, addDays, addMonths, format } from "date-fns";
import { GRUPPI_METODO, type GruppoMetodo } from "@/lib/finance/metodoScadenza";

import { useIsMobile } from "@/hooks/use-mobile";
import { CercaConFiltri, DateFiltro, DettaglioFiltri, GruppoFiltri, PannelloFiltri, SceltaFiltro } from "@/components/mobile/FiltriMobile";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { AvvisoSolaLettura } from "@/components/common/AvvisoSolaLettura";
import { usePermissions } from "@/hooks/usePermissions";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";
import { useSelezioneRighe } from "@/hooks/useSelezioneRighe";
import { BarraSelezioneRighe, ErroriOperazioneRighe } from "@/components/shared/BarraSelezioneRighe";
import { ModificaScadenzaDialog } from "@/components/scadenzario/ModificaScadenzaDialog";
import { percheScadenzaNonModificabile } from "@/lib/finance/modificaScadenza";
import { formatCurrency } from "@/lib/formatters";
import { importoVisibile } from "@/lib/numberUtils";
import { CampiAltriFiltriScadenzario, FiltriScadenzario, FiltriScadenzarioAttivi, importoDaTesto, nFiltriSoloElenco, type AltriFiltriScadenzario, type ValoriFiltriScadenzario } from "@/components/scadenzario/FiltriScadenzario";
import { SceltaEntitaInline, type OpzioneEntita } from "@/components/scadenzario/SceltaEntitaScadenzario";
import { InviiEmailFatture } from "@/components/fatturazione/StoricoEmailDocumento";
import { ExpensePaymentDialog } from "@/components/orders/ExpensePaymentDialog";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { trovateAltrove } from "@/lib/finance/ricercaAltrove";
// Il grafico per mese si apre a richiesta (25/11/2026): chiuso, l'elenco parte sotto i numeri.
const FatturaRicevutaOperativa = lazy(() => import("@/components/fatturazione/FatturaRicevutaOperativa").then(m => ({ default: m.FatturaRicevutaOperativa })));

const CHIAVE_GRAFICO_MESI = "scadenzario.graficoMesiAperto";
const leggiGraficoAperto = () => { try { return localStorage.getItem(CHIAVE_GRAFICO_MESI) === "1"; } catch { return false; } };

const MESI_BREVI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

// Periodi rapidi: pochi, quelli che servono a fine mese. «Scadute» è una linguetta; le date dal/al
// compaiono accanto al periodo quando si sceglie «Personalizzato».
const DATE_PRESETS = [
  { label: "Questa settimana", value: "settimana" },
  { label: "Prossimi 30 gg", value: "30gg" },
  { label: "Personalizzato", value: "custom" },
];

// «Oggi» non sta nella tendina: lo scelgono i pulsanti del telefono.
const PERIODI_RAPIDI = [...DATE_PRESETS.map((p) => p.value), "oggi"];

// Si apre sul mese corrente, su «Tutte» (28/11/2026): le scelte restano nell'indirizzo, così un ricarico o un
// link tornano alla stessa vista. I valori di partenza non si scrivono.
const STATI_ELENCO = [{ id: "tutte", nome: "Tutti gli stati" }, { id: "aperte", nome: "Aperte" }, { id: "scadute", nome: "Scadute" }, { id: "pagate", nome: "Pagate" }] as const;
const VISTE_ELENCO = ["aperte", "tutte", "da_incassare", "da_pagare", "scadute", "pagate", "annullate", "senza_data"];
const presetMeseCorrente = () => { const d = new Date(); return presetMese(d.getFullYear(), d.getMonth() + 1); };
const fineMese = (anno: number, mese: number) => format(endOfMonth(new Date(anno, mese - 1, 1)), "yyyy-MM-dd");

function getDateRange(preset: string, today = new Date()): { from: string; to: string } | null {
  const f = (d: Date) => format(d, "yyyy-MM-dd");
  switch (preset) {
    case "oggi":
      return { from: f(today), to: f(today) };
    case "settimana":
      // Da oggi a domenica, come il numero «Questa settimana»: lo scaduto dei giorni prima è arretrato.
      return { from: f(today), to: domenicaDi(f(today)) };
    case "settimana_prossima": {
      const d = addDays(today, 7);
      return { from: f(startOfWeek(d, { weekStartsOn: 1 })), to: f(endOfWeek(d, { weekStartsOn: 1 })) };
    }
    case "questo_mese":
      return { from: f(startOfMonth(today)), to: f(endOfMonth(today)) };
    case "mese_prossimo": {
      const d = addMonths(today, 1);
      return { from: f(startOfMonth(d)), to: f(endOfMonth(d)) };
    }
    case "30gg":
      return { from: f(today), to: f(addDays(today, 30)) };
    case "90gg":
      return { from: f(today), to: f(addDays(today, 90)) };
    case "trimestre":
      return { from: f(startOfQuarter(today)), to: f(endOfQuarter(today)) };
    default:
      return null;
  }
}

const isoValida = (d: string | null): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
const annoValido = (a: string | null): a is string => a === "all" || /^\d{4}$/.test(a ?? "");

/** Il periodo scelto come intervallo di date: lo stesso conto per l'elenco, il riepilogo e il ritorno da «Arretrato». */
function rangeDelPeriodo(preset: string, anno: string, dal: string, al: string): { from: string | null; to: string | null } | null {
  const mese = leggiMese(preset);
  if (mese) return { from: `${mese.anno}-${String(mese.mese).padStart(2, "0")}-01`, to: fineMese(mese.anno, mese.mese) };
  if (preset === "custom") return dal || al ? { from: dal || null, to: al || null } : null;
  if (preset && preset !== "all") { const r = getDateRange(preset); return r ? { from: r.from, to: r.to } : null; }
  return anno !== "all" ? { from: `${anno}-01-01`, to: `${anno}-12-31` } : null;
}

type RitornoPeriodo = { preset: string; anno: string; dal: string; al: string; fine: string; from: string | null; to: string | null };
/** «Arretrato» sta nell'indirizzo (arretrato=1, rp/ra/rd/rl = il periodo di partenza): un ricarico o un link tornano allo stesso punto. */
function ritornoDaUrl(p: URLSearchParams): RitornoPeriodo | null {
  if (p.get("arretrato") !== "1") return null;
  const rp = p.get("rp") ?? "", ra = p.get("ra"), rd = p.get("rd") ?? "", rl = p.get("rl") ?? "";
  const preset = rp === "anno" ? "" : rp;
  if (preset && !leggiMese(preset) && !PERIODI_RAPIDI.includes(preset)) return null;
  if ((rd && !isoValida(rd)) || (rl && !isoValida(rl))) return null;
  const anno = annoValido(ra) ? ra : String(new Date().getFullYear());
  const r = rangeDelPeriodo(preset, anno, rd, rl);
  if (!r?.from) return null;
  return { preset, anno, dal: rd, al: rl, fine: giornoPrima(r.from), from: r.from, to: r.to };
}

export default function Scadenzario() {
  const { effectiveCompany, user } = useAuth();
  return <DocumentiInPopup key={`${user?.id}:${effectiveCompany?.id}`} orderId="scadenzario" conScadenze><ScadenzarioContenuto /></DocumentiInPopup>;
}

function ScadenzarioContenuto() {
  const navigaDocumento = useNavigaDocumento();
  const [ricevutaAperta, setRicevutaAperta] = useState<string | null>(null);
  const tr = useT();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const permessi = usePermissions();
  // Lo studio registra scadenze solo con la delega operativa: con le altre il database rifiuta.
  const studio = permessi.studioDelegato === true && !permessi.studioOperativo;
  const soloLettura = permessi.solaLettura || studio;
  // 20300131025800: scadenze manuali, .2 crearle, .3 modificarle o annullarle (il database fa lo stesso).
  const puoCreare = !soloLettura && !azioneNegata(permessi, "can_view_scadenzario.2");
  const puoModificare = !soloLettura && !azioneNegata(permessi, "can_view_scadenzario.3");
  const { effectiveCompany, role } = useAuth();
  const companyId = effectiveCompany?.id;
  const vistaCompatta = useIsMobile();
  const [params] = useSearchParams();
  /**
   * I filtri stanno nell'indirizzo e si ricordano (01/12/2026). Prima vivevano in `useState`
   * con un effetto che rispecchiava nell'indirizzo soltanto vista, periodo, anno e date:
   * ricerca, modalità, fornitore, cantiere, importi e note si perdevano a ogni uscita dalla
   * pagina, e nemmeno il tasto indietro le ritrovava.
   *
   * Il periodo: nell'indirizzo «anno» vuol dire «tutto l'anno scelto» (nello stato è la
   * stringa vuota), e il mese corrente è il valore di partenza, quindi non si scrive.
   * Le annullate si ricordano ma non si rimettono, come il Cestino delle fatture: chi le
   * apre ci resterebbe dentro. «Arretrato» e il periodo da cui si è partiti stanno
   * nell'indirizzo ma fuori dalla memoria: è una deviazione di passaggio.
   */
  const filtriUrl = useFiltriUrl(
    "scadenzario",
    {
      vista: "tutte", periodo: presetMeseCorrente(), anno: String(new Date().getFullYear()),
      dal: "", al: "", cerca: "", metodo: "",
      forn: "", forn_et: "", comm: "", comm_et: "",
      min: "", max: "", note: "0", doc: "0",
      arretrato: "0", rp: "", ra: "", rd: "", rl: "",
    },
    [],
    { vista: ["annullate"] },
    ["arretrato", "rp", "ra", "rd", "rl"],
  );
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  // Si apre su «Tutte» e sul mese corrente (28/11/2026): i riquadri dicono cosa è aperto, scaduto e pagato.
  const tab = VISTE_ELENCO.includes(filtriUrl.valori.vista) ? filtriUrl.valori.vista : "tutte";
  const setTab = (v: string) => filtriUrl.imposta("vista", v);
  // Strumenti separati dall'elenco: si aprono in un pannello e non cambiano l'impaginazione.
  const [strumento, setStrumento] = useState<"settimane" | "adempimenti" | "effetti" | null>(null);
  const [graficoAperto, setGraficoAperto] = useState(leggiGraficoAperto);
  const alternaGrafico = () => setGraficoAperto((v) => {
    try { localStorage.setItem(CHIAVE_GRAFICO_MESI, v ? "0" : "1"); } catch { /* solo comodità */ }
    return !v;
  });
  const { testo: search, scriviTesto: setSearch, fermo: ricercaFerma } = useRicercaUrl(
    filtriUrl.valori.cerca,
    (testo) => filtriUrl.imposta("cerca", testo),
    350,
  );
  const [payDialog, setPayDialog] = useState<Scadenza | null>(null);
  // 23/11/2026: la rata di una fattura fornitore si paga qui. Prima «Segna pagata» portava alla
  // pagina Costi, e da lì riepilogo, popup e modulo: un'azienda cliente non riusciva a registrare.
  const [pagaCosto, setPagaCosto] = useState<{ costId: string; importo: number } | null>(null);
  const [incassaFattura, setIncassaFattura] = useState<{ documentoId: string; importo: number } | null>(null);
  const pagaSulPosto = (s: Scadenza) => s.auto_source === "fonte_costo" && !!s.cost_id && permessi.canViewCosts && !soloLettura;
  const apriPagamento = (s: Scadenza) => {
    if (pagaSulPosto(s) && s.cost_id) {
      setPagaCosto({ costId: s.cost_id, importo: Math.max(0, Number(s.amount) - Number(s.paid_amount ?? 0)) });
      return;
    }
    const href = linkFonteScadenza(s);
    if (href) { navigate(href); return; }
    const documentoId = fatturaDellaScadenza(s);
    if (documentoId) setIncassaFattura({ documentoId, importo: Math.max(0, Number(s.amount) - Number(s.paid_amount ?? 0)) });
    else setPayDialog(s);
  };
  const [newOpen, setNewOpen] = useState(false);
  // Anno selezionato (default anno corrente): scopa KPI + lista a quell'anno invece
  // di mostrare il cumulato di tutti gli anni. "all" = tutti gli anni.
  const currentYear = new Date().getFullYear();
  const yearFilter = annoValido(filtriUrl.valori.anno) ? filtriUrl.valori.anno : String(currentYear);

  // Advanced filters
  // Quali colonne vede questa azienda, e in che ordine (26/11/2026).
  const colonneScadenze = useColonneTabella("scadenzario", DEF_SCADENZE);
  const chiaviColonneTabella = useMemo(() => colonneScadenze.colonne.map((c) => c.chiave), [colonneScadenze.colonne]);
  // Da «Arretrato» si può tornare al periodo di prima con un clic; il periodo di partenza sta
  // nell'indirizzo, ma non nella memoria: è una deviazione di passaggio, non una scelta.
  const ritornoPeriodo: RitornoPeriodo | null = useMemo(() => ritornoDaUrl(params), [params]);
  const periodoScelto = filtriUrl.valori.periodo;
  const datePreset = leggiMese(periodoScelto) || PERIODI_RAPIDI.includes(periodoScelto)
    ? periodoScelto
    : periodoScelto === "anno" ? "" : presetMeseCorrente();
  const customFrom = isoValida(filtriUrl.valori.dal) ? filtriUrl.valori.dal : "";
  const customTo = isoValida(filtriUrl.valori.al) ? filtriUrl.valori.al : "";
  const filterMetodo = filtriUrl.valori.metodo;
  // Fornitore e cantiere (id + nome da mostrare): vanno al server come supplier_id / order_id.
  // Nell'indirizzo ci vanno entrambi, se no tornando all'elenco il filtro resterebbe senza nome.
  const filterFornitore: OpzioneEntita | null = useMemo(
    () => filtriUrl.valori.forn ? { id: filtriUrl.valori.forn, label: filtriUrl.valori.forn_et } : null,
    [filtriUrl.valori.forn, filtriUrl.valori.forn_et],
  );
  const filterCommessa: OpzioneEntita | null = useMemo(
    () => filtriUrl.valori.comm ? { id: filtriUrl.valori.comm, label: filtriUrl.valori.comm_et } : null,
    [filtriUrl.valori.comm, filtriUrl.valori.comm_et],
  );
  const filterAltri: AltriFiltriScadenzario = useMemo(() => ({
    importoMin: filtriUrl.valori.min,
    importoMax: filtriUrl.valori.max,
    soloNote: filtriUrl.valori.note === "1",
    soloDocumento: filtriUrl.valori.doc === "1",
  }), [filtriUrl.valori.min, filtriUrl.valori.max, filtriUrl.valori.note, filtriUrl.valori.doc]);
  // Mobile: linguette, periodo e tipo in un pannello dal basso.
  const [filtriMobileAperti, setFiltriMobileAperti] = useState(false);
  const nAltriFiltri = nFiltriSoloElenco({ metodo: filterMetodo, fornitore: filterFornitore, commessa: filterCommessa, ...filterAltri });
  const nFiltriMobile = nAltriFiltri + Number(tab !== "tutte") + Number(datePreset !== presetMeseCorrente());

  // Una scrittura sola dell'indirizzo: dieci di fila ripartirebbero da quello letto al
  // rendering e si cancellerebbero a vicenda. La vista resta quella scelta, come prima.
  const clearFilters = useCallback(() => {
    filtriUrl.impostaPiu({
      periodo: presetMeseCorrente(), anno: String(new Date().getFullYear()), dal: "", al: "",
      metodo: "", forn: "", forn_et: "", comm: "", comm_et: "",
      min: "", max: "", note: "0", doc: "0",
      arretrato: "0", rp: "", ra: "", rd: "", rl: "",
    });
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `impostaPiu` cambia a ogni indirizzo, e questo si passa come onClick
  }, []);

  // Derive direction from active tab for server-side filtering
  const tabDirection: 'entrata' | 'uscita' | null = useMemo(() => {
    if (tab === "da_incassare") return "entrata";
    if (tab === "da_pagare") return "uscita";
    return null;
  }, [tab]);

  // Derive status from active tab for server-side filtering
  const tabStatus: string | null = useMemo(() => {
    if (tab === "pagate") return "pagata";
    // Le annullate non stanno in nessun'altra vista: si leggono solo da qui.
    if (tab === "annullate") return "annullata";
    return null;
  }, [tab]);

  // Compute date range for server-side filtering
  const periodoRange = useMemo(() => rangeDelPeriodo(datePreset, yearFilter, customFrom, customTo), [datePreset, yearFilter, customFrom, customTo]);
  const serverDateRange = tab === "senza_data" ? null : periodoRange;

  const valoriFiltri: ValoriFiltriScadenzario = {
    periodo: datePreset, dal: serverDateRange?.from ?? "", al: serverDateRange?.to ?? "",
    metodo: filterMetodo, fornitore: filterFornitore, commessa: filterCommessa, ...filterAltri,
  };
  const cambiaFiltri = (patch: Partial<ValoriFiltriScadenzario>) => {
    const cambi: Record<string, string> = {};
    if (patch.periodo !== undefined) cambi.periodo = patch.periodo || "anno";
    if (patch.dal !== undefined) cambi.dal = patch.dal;
    if (patch.al !== undefined) cambi.al = patch.al;
    if (patch.metodo !== undefined) cambi.metodo = patch.metodo;
    if (patch.fornitore !== undefined) { cambi.forn = patch.fornitore?.id ?? ""; cambi.forn_et = patch.fornitore?.label ?? ""; }
    if (patch.commessa !== undefined) { cambi.comm = patch.commessa?.id ?? ""; cambi.comm_et = patch.commessa?.label ?? ""; }
    if (patch.importoMin !== undefined) cambi.min = patch.importoMin;
    if (patch.importoMax !== undefined) cambi.max = patch.importoMax;
    if (patch.soloNote !== undefined) cambi.note = patch.soloNote ? "1" : "0";
    if (patch.soloDocumento !== undefined) cambi.doc = patch.soloDocumento ? "1" : "0";
    filtriUrl.impostaPiu(cambi);
    setPage(1);
  };
  const vistaElenco = true;
  const viste = [{ value: "annullate", label: tr("Annullate") }];
  const cambiaPeriodo = (preset: string, anno?: string) => {
    filtriUrl.impostaPiu({
      periodo: preset || "anno", ...(anno ? { anno } : {}), dal: "", al: "",
      arretrato: "0", rp: "", ra: "", rd: "", rl: "",
    });
    setPage(1);
  };

  // La ricerca va al server con un attimo di attesa: prima filtrava solo le
  // righe gia' scaricate, quindi cercare una fattura finita in seconda pagina
  // rispondeva "nessuna scadenza trovata" pur essendoci. L'attesa è quella di
  // `useRicercaUrl`, che con le dita ferme scrive anche l'indirizzo.
  const searchServer = ricercaFerma.trim();
  const ricercaInAttesa = search.trim() !== searchServer;
  const dateInvertite = tab !== "senza_data" && datePreset === "custom" && !!customFrom && !!customTo && customFrom > customTo;

  // Da incassare e da pagare per mese di scadenza dell'anno scelto (16/11/2026): il grafico
  // sopra l'elenco. Solo da tablet in su e con un anno scelto; le annullate non contano.
  const annoDelGrafico = leggiMese(datePreset)?.anno ?? (yearFilter !== "all" ? Number(yearFilter) : null);
  // La striscia dei mesi c'è sempre (22/12/2026), anche dove il grafico no: con «Tutti gli anni» mostra
  // quello in corso, in «Arretrato» resta sull'anno da cui si è partiti.
  const annoStriscia = (ritornoPeriodo && (leggiMese(ritornoPeriodo.preset)?.anno ?? (Number(ritornoPeriodo.anno) || null)))
    ?? (datePreset === "custom" && (customFrom || customTo) ? Number((customFrom || customTo).slice(0, 4)) : null)
    ?? annoDelGrafico ?? currentYear;
  const conGraficoMesi = !vistaCompatta && annoDelGrafico !== null && tab !== "senza_data" && tab !== "annullate";

  // Assegni, Ri.Ba. e RID in attesa (28/11/2026): badge sulla riga, quota coperta nei riquadri, colonna «Effetti» dell'esportazione.
  // Se la lettura non riesce lo Scadenzario funziona come prima.
  const effettiQuery = useEffettiElenco(companyId, ["in_attesa"]);
  const effettiAperti = useMemo(() => (Array.isArray(effettiQuery.data) ? effettiQuery.data : []), [effettiQuery.data]);
  const effettiRiga = useMemo(() => effettiPerRiga(effettiAperti), [effettiAperti]);
  // Sotto «Scadute» non compaiono le righe coperte per intero da assegni non scaduti: elenco, numero e CSV.
  const idEffetti = useMemo(() => [...effettiRiga.keys()].sort(), [effettiRiga]);
  const copertiQuery = useQuery({
    queryKey: ["scadenzario", "coperti-da-effetti", companyId, idEffetti.join(",")],
    enabled: !!companyId && tab === "scadute" && idEffetti.length > 0 && idEffetti.length <= 200,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await queryFontiScadenzario(companyId!, { conteggio: false }).select("id, amount, paid_amount").in("id", idEffetti);
      if (error) throw error;
      return idCoperti((data ?? []) as unknown as { id: string; amount: number; paid_amount: number }[], effettiAperti);
    },
  });
  const escludiCoperti = useMemo(() => (tab === "scadute" && copertiQuery.data?.length ? copertiQuery.data : null), [tab, copertiQuery.data]);
  const [daChiudere, setDaChiudere] = useState<EffettoLetto | null>(null);
  const serverFilters: ScadenzarioFilters = useMemo(() => ({
    // Un anno intero ha il preset vuoto ma un intervallo vero: le rate senza data non ne fanno parte.
    includiSenzaData: !periodoRange || tab === "senza_data",
    soloSenzaData: tab === "senza_data",
    direction: tabDirection,
    status: tabStatus,
    dateFrom: serverDateRange?.from ?? null,
    dateTo: serverDateRange?.to ?? null,
    search: searchServer || null,
    soloScadute: tab === "scadute",
    escludiIds: escludiCoperti,
    soloAperte: tab === "aperte" || tab === "da_incassare" || tab === "da_pagare",
    supplierId: filterFornitore?.id ?? null,
    cartella: filterCommessa?.id ?? null,
    importoMin: importoDaTesto(filterAltri.importoMin), importoMax: importoDaTesto(filterAltri.importoMax),
    soloConNote: filterAltri.soloNote, soloConDocumento: filterAltri.soloDocumento,
    metodo: filterMetodo && filterMetodo !== "all" ? (filterMetodo as GruppoMetodo) : null,
    // L'anno del grafico viaggia coi totali: i dodici mesi arrivano insieme al
    // riepilogo, da una sola costruzione dello scadenzario (23/11/2026).
    annoGrafico: annoStriscia,
  }), [tabDirection, tabStatus, serverDateRange, searchServer, tab, filterMetodo, filterFornitore, filterCommessa, filterAltri, periodoRange, annoStriscia, escludiCoperti]);

  const { scadenze, isLoading, isFetching, isError, refetch, totalCount, totalPages, summary, mesiScadenze: mesiDalServer, isSummaryError, markPaid, create, cancel, cancelMany, update, annullaIncasso, togliPagamento, updateNotes } = useScadenzario(page, pageSize, serverFilters);
  const [daAnnullare, setDaAnnullare] = useState<Scadenza | null>(null);
  const [daModificare, setDaModificare] = useState<Scadenza | null>(null);
  const [erroriAnnullamento, setErroriAnnullamento] = useState<Array<{ nome: string; motivo: string }>>([]);
  // Il dettaglio segue la riga aggiornata: dopo un incasso si vede il nuovo stato.
  const [dettaglio, setDettaglio] = useState<string | null>(null);
  const aperturaCorrente = useRef(0);
  const aperturaController = useRef<AbortController | null>(null);
  const [aperturaInCorso, setAperturaInCorso] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    aperturaController.current = controller;
    return () => controller.abort();
  }, []);
  const apriDocumentoScadenza = async (s: Scadenza) => {
    if (s.company_id !== companyId) return;
    const richiesta = ++aperturaCorrente.current;
    const controller = aperturaController.current;
    const valida = () => richiesta === aperturaCorrente.current && !!controller && !controller.signal.aborted;
    if (!permessi.canViewBilling) { setAperturaInCorso(false); setDettaglio(s.id); return; }
    setAperturaInCorso(true);
    try {
      let ricevuta = s.fattura_ricevuta_id;
      if (!ricevuta && s.cost_id) {
        const { data, error } = await withAbortableClientTimeout(signal => supabase.from("fatture_ricevute").select("id").eq("company_id", s.company_id).eq("company_cost_id", s.cost_id!).limit(2).abortSignal(signal), "Apertura fattura", 12_000, controller?.signal);
        if (error) throw error;
        if (!valida()) return;
        if (data?.length === 1) ricevuta = data[0].id;
      }
      if (ricevuta) { setRicevutaAperta(ricevuta); return; }
      const documento = s.notes?.match(/\[DOC:([0-9a-f-]{36})\]/i)?.[1];
      if (documento) { navigaDocumento(`/azienda/documenti/${documento}/dettaglio`); return; }
      if (s.invoice_id) {
        const { data, error } = await withAbortableClientTimeout(signal => supabase.from("documenti_fiscali").select("id").eq("company_id", s.company_id).eq("id", s.invoice_id!).abortSignal(signal).maybeSingle(), "Apertura fattura", 12_000, controller?.signal);
        if (error) throw error;
        if (!valida()) return;
        navigaDocumento(data ? `/azienda/documenti/${s.invoice_id}/dettaglio` : `/azienda/documenti/importata/${s.invoice_id}`);
        return;
      }
      setDettaglio(s.id);
    } catch { if (valida()) toast.error(tr("Impossibile aprire il documento. Riprova.")); }
    finally { if (valida()) setAperturaInCorso(false); }
  };

  const scadenzaAperta = dettaglio ? scadenze.find((x) => x.id === dettaglio) ?? null : null;
  const queryClient = useQueryClient();

  // I nomi dei mesi restano qui: dal database arrivano dodici coppie di numeri,
  // da gennaio a dicembre, già sommate.
  const mesiScadenze = useMemo(
    () => mesiDalServer?.map((m, i) => ({ month: MESI_BREVI[i], entrate: importoVisibile(m.entrate), uscite: Number(m.uscite) })),
    [mesiDalServer],
  );
  // Il mese scelto nel grafico è il filtro «Personalizzato» di quel mese esatto.
  const meseGrafico = leggiMese(datePreset) ? leggiMese(datePreset)!.mese - 1 : null;
  const scegliMeseGrafico = (i: number) => {
    if (meseGrafico === i) { cambiaPeriodo("", String(annoDelGrafico)); return; }
    cambiaPeriodo(presetMese(annoDelGrafico ?? currentYear, i + 1), String(annoDelGrafico ?? currentYear));
  };
  // Esportazione (28/11/2026): Excel, PDF e CSV di TUTTE le scadenze che rispettano i filtri,
  // non solo la pagina visibile. Righe, colonne e file li costruisce esportaScadenzario.ts.
  const caricaPerEsportazione = async (filtri: ScadenzarioFilters = serverFilters): Promise<Scadenza[]> => {
    if (!companyId) return [];
    const data = filtri.search?.trim()
      ? filtraRigheScadenzario(await leggiRicerca(queryClient, companyId, filtri.search, filtri.cartella), filtri)
      : await readAllPages(async (from, to) => filtraScadenzario(queryFontiScadenzario(companyId, {periodo: filtri, cartella: filtri.cartella, conteggio: false})
        .select(`*, suppliers(name), invoices(invoice_number, client_company_name, issue_date),
          orders(order_code, description, indirizzo_lavori, client_name, client_company),
          company_costs(name, order_id, allocations, notes, documento_riferimento),
          marketing_contacts(first_name, last_name, company_name)`), filtri)
        .order("due_date", { ascending: true, nullsFirst: false }).order("id").range(from, to));
    const complete = await completaCommesseScadenze(companyId, data as unknown as Scadenza[]);
    const complete2 = await completaPerEsportazione(companyId, complete);
    const note = await noteFattureScadenze(companyId, complete2);
    return complete2.map((s) => ({ ...s, note_export: note.get(s.id) ?? "", effetti_export: testoEffettiExport(effettiRiga.get(s.id)) }) as Scadenza);
  };
  const dataBreve = (iso: string) => iso.split("-").reverse().join("/");
  const nomeMeseEsportazione = (() => { const m = leggiMese(datePreset); return m ? new Date(m.anno, m.mese - 1, 1).toLocaleDateString("it-IT", { month: "long", year: "numeric" }) : null; })();
  const periodoEsportazione = tab === "senza_data" ? tr("Senza data")
    : nomeMeseEsportazione ? nomeMeseEsportazione.charAt(0).toUpperCase() + nomeMeseEsportazione.slice(1)
    : serverDateRange?.from && serverDateRange?.to ? `${dataBreve(serverDateRange.from)} - ${dataBreve(serverDateRange.to)}`
    : serverDateRange?.from ? tr("Dal {dal}", { dal: dataBreve(serverDateRange.from) })
    : serverDateRange?.to ? tr("Fino al {al}", { al: dataBreve(serverDateRange.to) })
    : tr("Tutti gli anni");
  const NOMI_VISTA: Record<string, string> = { aperte: "Aperte", tutte: "Tutte", da_incassare: "Da incassare", da_pagare: "Da pagare", scadute: "Scadute", pagate: "Pagate", annullate: "Annullate", senza_data: "Senza data" };
  const filtriEsportazione = [
    tr("Vista: {vista}", { vista: tr(NOMI_VISTA[tab] ?? tab) }),
    ...(filterMetodo ? [tr("Pagamento: {m}", { m: GRUPPI_METODO.find((m) => m.value === filterMetodo)?.label ?? filterMetodo })] : []),
    ...(filterFornitore ? [tr("Fornitore: {f}", { f: filterFornitore.label })] : []),
    ...(filterCommessa ? [tr("Cantiere: {c}", { c: filterCommessa.label })] : []),
    ...(importoDaTesto(filterAltri.importoMin) !== null ? [tr("Importo da {i} €", { i: filterAltri.importoMin })] : []),
    ...(importoDaTesto(filterAltri.importoMax) !== null ? [tr("Importo fino a {i} €", { i: filterAltri.importoMax })] : []),
    ...(filterAltri.soloNote ? [tr("Solo con note")] : []),
    ...(filterAltri.soloDocumento ? [tr("Solo con fattura o costo collegato")] : []),
    ...(searchServer ? [tr("Ricerca: «{q}»", { q: searchServer })] : []),
  ];
  // Il fornitore o il cantiere scelto finisce nel nome: dieci distinte di fine mese non si chiamano tutte uguali.
  const nomeFileEsportazione = ["scadenzario", periodoNomeFile(serverDateRange, yearFilter), tab !== "tutte" ? tab : "",
    pezzoNomeFile(filterFornitore?.label), pezzoNomeFile(filterCommessa?.label.split(" · ")[0])].filter(Boolean).join("_");

  const filtered = ricercaInAttesa || dateInvertite ? [] : scadenze;
  const selezione = useSelezioneRighe(filtered, JSON.stringify([companyId, page, pageSize, serverFilters, search]));
  const annullabili = selezione.selezionate.filter((s) => !percheScadenzaNonModificabile(s));
  const escluse = selezione.selezionate.flatMap((s) => {
    const motivo = percheScadenzaNonModificabile(s);
    return motivo ? [{ nome: s.description, motivo }] : [];
  });
  const annullaSelezionate = async () => {
    const righe = [...annullabili];
    if (righe.length === 0 || cancelMany.isPending) return;
    const somma = (verso: string) => righe.filter((s) => s.direction === verso).reduce((n, s) => n + Number(s.amount), 0);
    if (!await confirm({ title: tr("Annullare {n} scadenze?", { n: righe.length }), description: tr("Entrate previste: {entrate}. Uscite previste: {uscite}. {escluse}Le scadenze manuali selezionate usciranno dagli importi ancora aperti. I pagamenti registrati restano invariati.", { entrate: formatCurrency(somma("entrata")), uscite: formatCurrency(somma("uscita")), escluse: escluse.length ? `${tr("{n} righe collegate a documenti o pagamenti restano escluse.", { n: escluse.length })} ` : "" }), confirmLabel: tr("Annulla scadenze"), variant: "destructive" })) return;
    setErroriAnnullamento([]);
    const esito = await cancelMany.mutateAsync(righe);
    selezione.mantieni(esito.errori.map((e) => e.riga.id));
    setErroriAnnullamento(esito.errori.map((e) => ({ nome: e.riga.description, motivo: e.motivo })));
  };
  const annullaSingola = async (s: Scadenza) => {
    if (!await confirm({ title: tr("Annullare questa scadenza?"), description: tr("{description}: {amount}. La scadenza uscirà dagli importi ancora aperti.", { description: String(s.description ?? ""), amount: formatCurrency(s.amount) }), confirmLabel: tr("Annulla scadenza"), variant: "destructive" })) return;
    try { await cancel.mutateAsync(s.id); setDettaglio(null); } catch { /* Il messaggio è gestito dalla mutation. */ }
  };

  // Il riepilogo del periodo (riquadri e numeri delle linguette) segue gli stessi filtri dell'elenco:
  // periodo, fornitore, cantiere, modalità, ricerca. Per «Senza data» guarda comunque il periodo scelto.
  const inArretrato = !!ritornoPeriodo && datePreset === "custom" && !customFrom && customTo === ritornoPeriodo.fine;
  const filtriRiepilogo = useMemo<ScadenzarioFilters>(() => ({
    ...serverFilters,
    // In arretrato i riquadri restano quelli del periodo di partenza: l'elenco cambia, i numeri no.
    dateFrom: (inArretrato ? ritornoPeriodo!.from : periodoRange?.from) ?? null,
    dateTo: (inArretrato ? ritornoPeriodo!.to : periodoRange?.to) ?? null,
    includiSenzaData: !inArretrato && !periodoRange, annoGrafico: null,
  }), [serverFilters, periodoRange, inArretrato, ritornoPeriodo]);
  // «Personalizzato» senza date è «tutto il tempo»: non si legge, i riquadri aspettano le date.
  const senzaDatePersonalizzato = !filtriRiepilogo.dateFrom && !filtriRiepilogo.dateTo && (inArretrato ? ritornoPeriodo!.preset : datePreset) === "custom";
  const riepilogoQuery = useRiepilogoPeriodo(companyId, filtriRiepilogo, !isLoading && !ricercaInAttesa && !dateInvertite && !senzaDatePersonalizzato, effettiAperti);
  const riepilogo = ricercaInAttesa || dateInvertite || senzaDatePersonalizzato ? undefined : riepilogoQuery.data;
  const settimanaQuery = useSettimanaScadenzario(companyId, filtriRiepilogo, !isLoading && !ricercaInAttesa && !dateInvertite);
  // In arretrato i riquadri restano quelli del mese, ma l'elenco mostra il periodo «fino al…»:
  // i numeri del mese sulle linguette direbbero «Scadute (23)» sopra 211 righe. Lì niente numero.
  const nLinguetta = (k: LinguettaConConteggio): number | undefined => inArretrato ? undefined : riepilogo?.linguette[k];
  const conta = (n: number | undefined) => n === undefined ? "" : `\u00a0(${n})`;
  // 28/11/2026, collaudo: un fornitore tutto pagato apriva su «Aperte» vuota senza dire che in
  // «Pagate» ce n'erano dieci. Se la vista è vuota e «Tutte» no, un clic porta lì.
  const nTutte = nLinguetta("tutte") ?? 0;
  const rimandoLinguetta = tab !== "tutte" && (LINGUETTE_CON_CONTEGGIO as readonly string[]).includes(tab) && nTutte > 0
    ? { testo: tr("Vedi le {n} scadenze in «Tutte»", { n: nTutte }), onClick: () => { setTab("tutte"); setPage(1); } }
    : undefined;
  // 28/12/2026, difetto 73: una fattura che scade il mese dopo sembrava mancare. Se la ricerca nel periodo scelto è vuota
  // si dice dov'è e ci si va con un clic. Le righe sono quelle già lette per l'elenco.
  const altroveQuery = useQuery({
    queryKey: ["scadenzario", "ricerca-altrove", companyId, serverFilters],
    enabled: !!companyId && !!searchServer && !ricercaInAttesa && !dateInvertite && !isLoading && !isError && scadenze.length === 0 && !rimandoLinguetta,
    queryFn: async () => trovateAltrove(await leggiRicerca(queryClient, companyId!, searchServer, serverFilters.cartella), serverFilters),
  });
  const altrove = searchServer && !ricercaInAttesa ? altroveQuery.data : null;
  const rimandoAltrove = altrove
    ? {
        testo: !altrove.mese
          ? tr("Risultati fuori da questo periodo ({n}): vedili tutti", { n: altrove.n })
          : tr(altrove.n === 1 ? "Si trova a {mese}: vai al mese" : "{n} risultati a {mese}: vai al mese", {
              n: altrove.n,
              mese: new Date(altrove.mese.anno, altrove.mese.mese - 1, 1).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" }),
            }),
        onClick: () => {
          if (altrove.suTutte) setTab("tutte");
          if (altrove.mese) cambiaPeriodo(presetMese(altrove.mese.anno, altrove.mese.mese), String(altrove.mese.anno));
          else cambiaPeriodo("", "all");
        },
      }
    : undefined;
  const rimandoVuoto = rimandoLinguetta ?? rimandoAltrove;

  const oggiIso = format(new Date(), "yyyy-MM-dd");
  const tornaAlMese = () => {
    if (!ritornoPeriodo) return;
    filtriUrl.impostaPiu({
      periodo: ritornoPeriodo.preset || "anno", anno: ritornoPeriodo.anno,
      dal: ritornoPeriodo.dal, al: ritornoPeriodo.al, vista: "tutte",
      arretrato: "0", rp: "", ra: "", rd: "", rl: "",
    });
    setPage(1);
  };
  // Telefono: le tre domande di ogni mattina, un tocco ciascuna; un secondo tocco torna al mese.
  const daVedere: DaVedere | null = inArretrato ? null
    : tab === "aperte" && (datePreset === "oggi" || datePreset === "settimana") ? datePreset
    : tab === "scadute" && !datePreset && yearFilter === "all" ? "scadute" : null;
  const scegliDaVedere = (d: DaVedere) => {
    const via = d === daVedere;
    filtriUrl.impostaPiu({
      vista: via ? "tutte" : d === "scadute" ? "scadute" : "aperte",
      periodo: via ? presetMeseCorrente() : d === "scadute" ? "anno" : d, anno: d === "scadute" && !via ? "all" : String(currentYear),
      dal: "", al: "", arretrato: "0", rp: "", ra: "", rd: "", rl: "",
    });
    setPage(1);
  };
  const riquadroAttivo: RiquadroPeriodo | null = inArretrato ? "arretrato"
    : tab === "aperte" ? (datePreset === "settimana" ? "settimana" : "saldo")
    : tab === "da_incassare" ? "incassare" : tab === "da_pagare" ? "pagare" : null;
  const scegliRiquadro = (r: RiquadroPeriodo) => {
    // Un secondo clic sul numero acceso toglie il filtro.
    if (r === riquadroAttivo) {
      if (r === "arretrato") { tornaAlMese(); return; }
      if (r === "settimana") cambiaPeriodo(presetMeseCorrente(), String(currentYear));
      setTab("tutte"); setPage(1);
      return;
    }
    if (r === "settimana") { cambiaPeriodo("settimana"); setTab("aperte"); return; }
    if (r === "arretrato") {
      const inizio = periodoRange?.from;
      if (!inizio || inArretrato) return;
      filtriUrl.impostaPiu({
        // Dove si torna con un clic: il periodo di partenza, nell'indirizzo e non nella memoria.
        arretrato: "1", rp: datePreset || "anno", ra: yearFilter, rd: customFrom, rl: customTo,
        periodo: "custom", dal: "", al: giornoPrima(inizio),
        vista: inizio > oggiIso ? "aperte" : "scadute",
      });
      setPage(1);
      return;
    }
    const vista = r === "incassare" ? "da_incassare" : r === "pagare" ? "da_pagare" : "aperte";
    if (inArretrato && ritornoPeriodo) {
      filtriUrl.impostaPiu({
        periodo: ritornoPeriodo.preset || "anno", anno: ritornoPeriodo.anno,
        dal: ritornoPeriodo.dal, al: ritornoPeriodo.al, vista,
        arretrato: "0", rp: "", ra: "", rd: "", rl: "",
      });
    } else {
      setTab(vista);
    }
    setPage(1);
  };
  const meseStriscia = tab === "senza_data" ? null : leggiMese(inArretrato && ritornoPeriodo ? ritornoPeriodo.preset : datePreset);
  // Da «Senza data» un mese non filtrerebbe niente: si torna su «Tutte».
  const apriPeriodo = (preset: string, anno: number) => {
    cambiaPeriodo(preset, String(anno));
    if (tab === "senza_data" || inArretrato) setTab("tutte");
  };
  const annoInteroScelto = !inArretrato && tab !== "senza_data" && !datePreset && yearFilter === String(annoStriscia);
  const anni = Array.from({ length: 6 }, (_, i) => String(currentYear - i));
  const meseAttuale = leggiMese(datePreset);
  const periodiRapidi = DATE_PRESETS.map((p) => ({ ...p, label: tr(p.label) }));
  const periodiAnno = [
    ...(meseAttuale && datePreset !== presetMeseCorrente() ? [{ value: datePreset, label: new Date(meseAttuale.anno, meseAttuale.mese - 1, 1).toLocaleDateString("it-IT", { month: "long", year: "numeric" }) }] : []),
    { value: presetMeseCorrente(), label: tr("Questo mese") },
    ...anni.map(anno => ({ value: `anno:${anno}`, label: tr("Tutto il {anno}", { anno }) })),
    { value: "anno:all", label: tr("Tutti gli anni") },
  ];
  const visteCompatte = [
    { value: "tutte", label: tr("Tutte") },
    { value: "aperte", label: tr("Aperte") },
    { value: "da_incassare", label: tr("Da incassare") },
    { value: "da_pagare", label: tr("Da pagare") },
    { value: "scadute", label: tr("Scadute") },
    { value: "pagate", label: tr("Pagate") },
    ...viste,
    { value: "strumento:settimane", label: tr("Per settimana") },
    { value: "strumento:effetti", label: tr("Assegni ed effetti") },
    { value: "strumento:adempimenti", label: tr("Adempimenti fiscali") },
    ...((summary?.senza_data_count || tab === "senza_data") ? [{ value: "senza_data", label: tr("Senza data") }] : []),
  ];
  const nSenzaData = summary?.senza_data_count ?? 0;
  const conDatiMesi = !!mesiScadenze?.some((m) => m.entrate > 0 || m.uscite > 0);
  const conDistinte = !!companyId && !soloLettura && (permessi.canManagePayments || role === "company_admin" || role === "super_admin");
  const exportDisabilitato = isLoading || isError || ricercaInAttesa || dateInvertite;

  const periodo = (
    <ScegliPeriodo preset={datePreset} anno={yearFilter} annoVista={annoStriscia}
    etichettaFissa={tab === "senza_data" ? tr("Senza data") : inArretrato && ritornoPeriodo ? tr("Arretrato al {data}", { data: ritornoPeriodo.fine.split("-").reverse().join("/") }) : undefined}
    dal={valoriFiltri.dal} al={valoriFiltri.al}
    onPeriodo={(preset, anno) => { cambiaPeriodo(preset, anno); if (tab === "senza_data" || inArretrato) setTab("tutte"); }}
    onDate={(dal, al) => { cambiaFiltri({ periodo: "custom", dal, al }); if (tab === "senza_data") setTab("tutte"); }} />
  );
  const bottoneTornaAlMese = inArretrato && ritornoPeriodo && (
    <Button size="sm" variant="secondary" className="h-8 shrink-0 gap-1 px-2.5 text-xs" onClick={tornaAlMese}>
      <ChevronLeft aria-hidden="true" className="h-3.5 w-3.5" />{tr("Torna al mese")}
    </Button>
  );
  const tornaAlleAperte = tab === "senza_data" && (
    <Button size="sm" variant="secondary" className={cn(BOTTONE_SECONDARIO, "shrink-0")} onClick={() => { setTab("aperte"); setPage(1); }}>
      <ChevronLeft aria-hidden="true" />{tr("Torna alle aperte")}
    </Button>
  );
  const quadratura = <QuadraturaScadenzario companyId={companyId} senzaData={nSenzaData} onSenzaData={() => { clearFilters(); setTab("senza_data"); }} />;
  const pagamenti = <>
  {companyId && <DaPagare key={companyId} companyId={companyId} azienda={effectiveCompany?.name ?? undefined}
    carica={caricaPerEsportazione} onApri={(s) => void apriDocumentoScadenza(s)}
    onModifica={!permessi.solaLettura ? setDaModificare : undefined}
    puoPagare={!permessi.solaLettura && permessi.canViewCosts} vedeBanca={permessi.canViewTesoreria || permessi.canManagePayments || permessi.isAdmin} />}
  {companyId && conDistinte && <DistintePagamenti key={`distinte-${companyId}`} companyId={companyId} />}
  </>;
  const esporta = (
    <EsportaScadenzario colonneTabella={chiaviColonneTabella} carica={caricaPerEsportazione} azienda={effectiveCompany?.name ?? undefined}
    periodo={periodoEsportazione} descrizioneFiltri={filtriEsportazione} nomeFile={nomeFileEsportazione}
    disabilitato={exportDisabilitato} />
  );

  return (
    <div className="space-y-3">
      {/* Una riga: che periodo guardo e cosa posso fare. I mesi si scelgono dalla striscia qui sotto,
          il bottone serve per tutto il resto (22/12/2026: mese, date e striscia dicevano la stessa cosa). */}
      {vistaCompatta ? <>
        <TestataScheda titolo={tr("Scadenzario")} icona={CalendarClock} azioni={<>{pagamenti}{esporta}</>}
          nuovo={!studio && { etichetta: tr("Nuova Scadenza"), onClick: () => setNewOpen(true) }} />
        {vistaCompatta && <DaVedereSubito attivo={daVedere} oggi={settimanaQuery.data?.oggi} onScegli={scegliDaVedere}
          settimana={settimanaQuery.data && settimanaQuery.data.incassare.n + settimanaQuery.data.pagare.n} />}
        <div className="riga-accanto flex items-center">{periodo}{bottoneTornaAlMese}{tornaAlleAperte}{quadratura}</div>
      </> : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="eic-workspace-icon eic-icona-pagina"><CalendarClock aria-hidden="true" className="size-5" /></span>
          <h1 className="mr-1 text-xl font-bold leading-tight tracking-tight">{tr("Scadenzario")}</h1>
          {periodo}
          {bottoneTornaAlMese}
          <div className="flex items-center gap-2 empty:hidden">
            {tornaAlleAperte}
            {quadratura}
          </div>
          <div className="flex items-center gap-2 md:ml-auto md:max-lg:[&_button>svg]:hidden">{pagamenti}</div>
          {!studio && <Button size="sm" onClick={() => setNewOpen(true)} className={BOTTONE_NUOVO}>
            <Plus className="h-3.5 w-3.5" /> <span className="max-xl:hidden">{tr("Nuova Scadenza")}</span><span className="xl:hidden">{tr("Nuova")}</span>
          </Button>}
        </div>
      )}

      {/* I dodici mesi con entrate e uscite (22/12/2026), poi una riga di numeri: prima erano quattro
          riquadri, due pillole e una fascia gialla, e l'elenco cominciava a metà schermo. */}
      {!(vistaCompatta && daVedere) && <StrisciaMesi anno={annoStriscia} mesi={mesiDalServer?.map((m) => ({ entrate: importoVisibile(m.entrate), uscite: Number(m.uscite) }))} inErrore={isSummaryError || (!!summary && !mesiDalServer)}
        meseScelto={meseStriscia?.anno === annoStriscia ? meseStriscia.mese : null} annoScelto={annoInteroScelto} senzaData={nSenzaData} conFiltri={nAltriFiltri > 0 || !!searchServer}
        onMese={(m) => { if (!inArretrato && meseStriscia?.mese === m) apriPeriodo("", annoStriscia); else apriPeriodo(presetMese(annoStriscia, m), annoStriscia); }}
        onAnno={() => apriPeriodo("", annoStriscia)}
        onCambiaAnno={(a) => apriPeriodo(meseStriscia ? presetMese(a, meseStriscia.mese) : "", a)} />}

      {/* Riepilogo del periodo (28/11/2026): ogni numero è un filtro dell'elenco. */}
      <RiepilogoPeriodo riepilogo={riepilogo} inErrore={riepilogoQuery.isError} attivo={riquadroAttivo}
        inAggiornamento={!!riepilogo && riepilogoQuery.isPlaceholderData} inAttesaDate={senzaDatePersonalizzato}
        settimana={ricercaInAttesa || dateInvertite ? undefined : settimanaQuery.data}
        settimanaInErrore={settimanaQuery.isError}
        conArretrato={!!(inArretrato ? ritornoPeriodo?.from : periodoRange?.from)} onScegli={scegliRiquadro} />

      {graficoAperto && conGraficoMesi && conDatiMesi && (
        <GraficoEntrateUscite
          dati={mesiScadenze}
          titolo={(filterCommessa ? "Tutta l’azienda · " : "") + tr("Incassi e pagamenti per mese di scadenza, {yearFilter}", { yearFilter: String(annoDelGrafico ?? "") })}
          nomeEntrate={tr("Incassi")}
          nomeUscite={tr("Pagamenti")}
          notaPeriodo={tr("scadenze del {anno}", { anno: String(annoDelGrafico ?? "") })}
          onMese={scegliMeseGrafico}
          meseScelto={meseGrafico}
        />
      )}


      {studio && <AvvisoSolaLettura>{tr("Hai la sola consultazione: per registrare o correggere serve chi amministra l'azienda.")}</AvvisoSolaLettura>}

      {/* Fatture passive caricate in chat (Silvio) da confermare */}
      {!studio && <FattureDaRegistrareCard companyId={companyId} />}

      {/* Mobile: ricerca e bottone dei filtri (linguette, periodo e tipo nel pannello). */}
      <CercaConFiltri
        className="md:hidden"
        segnaposto={tr("Numero fattura o descrizione")}
        valore={search}
        onCambia={(v) => { setSearch(v); setPage(1); }}
        filtriAttivi={nFiltriMobile}
        onApriFiltri={() => setFiltriMobileAperti(true)}
      />

      {/* Una riga sola per l'elenco: cosa guardare, cercare, filtrare, portare via. «Da incassare» e
          «Da pagare» non sono più linguette: sono i due numeri qui sopra. */}
      <div className="space-y-2 max-md:hidden">
        <BarraElenco label={tr("Filtri")} destra={<>
          {vistaElenco && <>
            <SceltaColonne compatto colonne={colonneScadenze} />
            <EsportaScadenzario compatto colonneTabella={chiaviColonneTabella} carica={caricaPerEsportazione} azienda={effectiveCompany?.name ?? undefined}
              periodo={periodoEsportazione} descrizioneFiltri={filtriEsportazione} nomeFile={nomeFileEsportazione}
              disabilitato={exportDisabilitato} />
          </>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant={tab === "annullate" ? "secondary" : "outline"} size="sm" className="h-8 shrink-0 gap-1.5 px-2.5 text-xs" aria-label={tr("Altre viste dello scadenzario")}>
              {tab === "annullate" ? tr("Annullate") : tr("Altro")}<ChevronDown className="h-3.5 w-3.5" />
            </Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {conGraficoMesi && conDatiMesi && <DropdownMenuItem onSelect={alternaGrafico}>
                {graficoAperto ? tr("Nascondi il grafico") : tr("Grafico dei mesi")}
              </DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => setStrumento("settimane")}>{tr("Per settimana")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setStrumento("effetti")}>{tr("Assegni ed effetti")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setStrumento("adempimenti")}>{tr("Adempimenti fiscali")}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => { setTab("annullate"); setPage(1); }}>{tr("Annullate")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>}>
          <div className={RICERCA_ELENCO}>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label={tr("Cerca nello scadenzario")} title={tr("Numero fattura, cliente, fornitore o descrizione…")} placeholder={tr("Numero fattura, cliente, fornitore o descrizione…")} value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} className="h-8 text-ellipsis pl-8 text-xs" />
          </div>
          {/* Lo stato sta in una tendina, come nelle altre pagine: niente pillole sopra la tabella (24/12/2026). */}
          <Select value={STATI_ELENCO.some(s => s.id === tab) ? tab : ""} onValueChange={v => { setTab(v); setPage(1); }}>
            <SelectTrigger aria-label={tr("Stato")} className="h-8 w-auto max-w-[180px] shrink-0 gap-1 text-xs"><SelectValue placeholder={tab === "annullate" ? tr("Annullate") : tr("Stato")} /></SelectTrigger>
            <SelectContent>
              {STATI_ELENCO.map(s => <SelectItem key={s.id} value={s.id}>{tr(s.nome)}{conta(nLinguetta(s.id))}</SelectItem>)}
            </SelectContent>
          </Select>
          {vistaElenco && companyId && <div className="contents max-lg:hidden"><FiltriScadenzario valore={valoriFiltri} companyId={companyId} cambia={cambiaFiltri} /></div>}
          {vistaElenco && <FiltriTablet attivi={nFiltriMobile} onApri={() => setFiltriMobileAperti(true)} />}
        </BarraElenco>
        {vistaElenco && <FiltriScadenzarioAttivi valore={{ ...valoriFiltri, periodo: "" }} cambia={cambiaFiltri} azzera={clearFilters} />}
        {/* L'errore del cantiere lo dice una volta sola, al posto dell'elenco (con «Riprova»). */}
        {vistaElenco && nAltriFiltri > 0 && !isLoading && !ricercaInAttesa && <p className="text-xs text-muted-foreground">
          {tr("{n} scadenze trovate. Riquadri e linguette seguono gli stessi filtri dell'elenco.", { n: totalCount })}
        </p>}
      </div>

      {vistaElenco && filterCommessa && <p className="text-xs text-muted-foreground">Il filtro include le fatture protocollate e i costi collegati. Le rate ripartite mostrano l’intero importo dovuto, una sola volta per elenco.</p>}

      {(
        dateInvertite ? (
          <p role="alert" className="text-sm text-destructive">{tr("La data finale deve essere uguale o successiva a quella iniziale.")}</p>
        ) : isLoading || ricercaInAttesa ? (
          <div role="status" aria-label={tr("Caricamento scadenze")} className="flex justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : isError ? (
          <div role="alert" className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
            <p>{tr("Non riesco a caricare le scadenze. Riprova senza modificare i filtri.")}</p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>{tr("Riprova scadenze")}</Button>
          </div>
        ) : (
          <>
            {puoModificare && selezione.selezionate.length > 0 && <BarraSelezioneRighe nome={tr("le scadenze")} selezionate={selezione.selezionate.length} consentite={annullabili.length}
              tutte={selezione.tutte} parziale={selezione.parziale}
              entrate={annullabili.filter((s) => s.direction === "entrata").reduce((n, s) => n + Number(s.amount), 0)}
              uscite={annullabili.filter((s) => s.direction === "uscita").reduce((n, s) => n + Number(s.amount), 0)}
              azione={tr("Annulla selezionate")} inCorso={cancelMany.isPending} escluse={escluse} onPagina={selezione.pagina} onAzione={() => void annullaSelezionate()} />}
            <ErroriOperazioneRighe errori={erroriAnnullamento} />
            {/* «L'ha almeno aperta?» (30/11/2026): una sola andata per la pagina, letta
                dalle celle del documento. Senza il permesso Fatturazione non torna nulla. */}
            <InviiEmailFatture ids={filtered.map((s) => s.invoice_id ?? null)}>
            <ScadenzarioTable
              aziendaConti={companyId}
              effetti={effettiRiga}
              rimandoVuoto={rimandoVuoto}
              colonne={colonneScadenze.colonne}
              scadenze={filtered}
              solaLettura={studio}
              onNota={puoModificare ? (s, nota) => updateNotes(s.id, nota) : undefined}
              onMarkPaid={apriPagamento}
              pagaSulPosto={pagaSulPosto}
              onCancel={(id) => { const s = scadenze.find((x) => x.id === id); if (s) void annullaSingola(s); }}
              onModifica={puoModificare ? setDaModificare : undefined}
              selezionate={selezione.ids}
              onSeleziona={puoModificare ? selezione.alterna : undefined}
              onSelezionaPagina={puoModificare ? selezione.pagina : undefined}
              tutteSelezionate={selezione.tutte}
              selezioneParziale={selezione.parziale}
              inCorso={cancelMany.isPending || cancel.isPending || update.isPending}
              aggiornando={isFetching}
              onAnnullaIncasso={!permessi.solaLettura && !studio ? setDaAnnullare : undefined}
              onAdd={!puoCreare ? undefined : () => setNewOpen(true)}
              onRowClick={(s) => void apriDocumentoScadenza(s)}
            />
            </InviiEmailFatture>
            {/* Mobile: solo precedente/successiva (via righe per pagina e salti). Il
                contenitore c'è solo quando la paginazione compare, per non
                lasciare un margine vuoto sul desktop. */}
            {totalCount > 25 && (
              <div className="max-md:hidden">
                <TablePagination
                  currentPage={page}
                  totalPages={totalPages}
                  pageSize={pageSize}
                  totalItems={totalCount}
                  onPageChange={setPage}
                  onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
                />
              </div>
            )}
            {totalPages > 1 && (
              <div className="flex items-center justify-between md:hidden">
                <Button variant="outline" size="icon" className="size-11" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label={tr("Pagina precedente")}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="text-xs tabular-nums text-muted-foreground">{tr("{n} di {totale}", { n: String(page ?? ""), totale: String(totalPages ?? "") })}</span>
                <Button variant="outline" size="icon" className="size-11" disabled={page >= totalPages} onClick={() => setPage(page + 1)} aria-label={tr("Pagina successiva")}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            )}
          </>
        )
      )}

      {/* Filtri di telefono e tablet. */}
      <PannelloFiltri
        aperto={filtriMobileAperti}
        onAperto={setFiltriMobileAperti}
        attivi={nFiltriMobile}
        onAzzera={() => { setTab("tutte"); clearFilters(); }}
        risultati={isLoading || ricercaInAttesa || dateInvertite ? undefined : totalCount}
      >
        <GruppoFiltri>
          <SceltaFiltro titolo={tr("Vista")} valore={tab} scelte={visteCompatte}
            onScegli={v => {
              if (v.startsWith("strumento:")) { setFiltriMobileAperti(false); setStrumento(v.slice(10) as "settimane" | "adempimenti" | "effetti"); return; }
              setTab(v); setPage(1);
            }} />
          {inArretrato && ritornoPeriodo && tab !== "senza_data" && (
            <Button type="button" variant="secondary" className="h-11 w-full justify-between" onClick={tornaAlMese}>
              {tr("Arretrato al {data}", { data: ritornoPeriodo.fine.split("-").reverse().join("/") })}
              <span className="flex items-center gap-1 text-xs"><ChevronLeft aria-hidden="true" className="size-4" />{tr("Torna al mese")}</span>
            </Button>
          )}
          {!inArretrato && tab !== "senza_data" && (
            <SceltaFiltro titolo={tr("Periodo")} valore={datePreset || `anno:${yearFilter}`}
              scelte={[...periodiAnno, ...periodiRapidi]}
              onScegli={v => {
                if (v.startsWith("anno:")) cambiaPeriodo("", v.slice(5));
                else if (leggiMese(v)) cambiaPeriodo(v, String(leggiMese(v)!.anno));
                else cambiaPeriodo(v);
              }} />
          )}
          {!inArretrato && tab !== "senza_data" && datePreset === "custom" && (
            <DateFiltro dal={customFrom} al={customTo}
              cambiaDal={dal => cambiaFiltri({ dal })} cambiaAl={al => cambiaFiltri({ al })} />
          )}
          {vistaElenco && <DettaglioFiltri titolo={tr("Altri filtri")} riepilogo={nAltriFiltri ? String(nAltriFiltri) : undefined}>
            <SceltaFiltro titolo={tr("Pagamento")} valore={filterMetodo || "all"}
              onScegli={v => cambiaFiltri({ metodo: v === "all" ? "" : v })}
              scelte={[{ value: "all", label: tr("Tutti") }, ...GRUPPI_METODO.map((g) => ({ ...g, label: tr(g.label) }))]} />
            <DettaglioFiltri titolo={tr("Fornitore")} riepilogo={filterFornitore?.label}>
              {companyId && <SceltaEntitaInline tipo="fornitore" companyId={companyId} valore={filterFornitore} onScegli={fornitore => cambiaFiltri({ fornitore })} />}
            </DettaglioFiltri>
            <DettaglioFiltri titolo={tr("Cantiere")} riepilogo={filterCommessa?.label}>
              {companyId && <SceltaEntitaInline tipo="cantiere" companyId={companyId} valore={filterCommessa} onScegli={commessa => cambiaFiltri({ commessa })} />}
            </DettaglioFiltri>
            <CampiAltriFiltriScadenzario valore={valoriFiltri} cambia={cambiaFiltri} compatto />
          </DettaglioFiltri>}
        </GruppoFiltri>
      </PannelloFiltri>

      {/* Strumenti separati dall'elenco: «Per settimana» e «Adempimenti fiscali» si aprono accanto, senza cambiare la pagina. */}
      <Sheet open={strumento === "settimane"} onOpenChange={(o) => !o && setStrumento(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-3xl">
          <SheetHeader><SheetTitle>{tr("Incassi per settimana")}</SheetTitle></SheetHeader>
          <div className="mt-4"><IncassiPerSettimanaVista cerca={search} /></div>
        </SheetContent>
      </Sheet>
      <Sheet open={strumento === "effetti"} onOpenChange={(o) => !o && setStrumento(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-3xl">
          <SheetHeader><SheetTitle>{tr("Assegni ed effetti")}</SheetTitle></SheetHeader>
          <div className="mt-4">{strumento === "effetti" && <EffettiPanel companyId={companyId} azienda={effectiveCompany?.name ?? undefined}
            onAzione={!soloLettura ? setDaChiudere : undefined} />}</div>
        </SheetContent>
      </Sheet>
      <ChiudiEffettoDialog effetto={daChiudere} open={!!daChiudere} onOpenChange={(o) => !o && setDaChiudere(null)} />
      <Sheet open={strumento === "adempimenti"} onOpenChange={(o) => !o && setStrumento(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-4xl">
          <SheetHeader><SheetTitle>{tr("Adempimenti fiscali")}</SheetTitle></SheetHeader>
          <div className="mt-4">{strumento === "adempimenti" && <AdempimentiFiscali />}</div>
        </SheetContent>
      </Sheet>

      {aperturaInCorso && <div role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{tr("Caricamento fattura…")}</div>}
      {/* La stessa scheda operativa delle fatture ricevute, senza lasciare l’elenco. */}
      {ricevutaAperta && companyId && permessi.canViewBilling && <Suspense fallback={<div role="status">{tr("Caricamento fattura…")}</div>}><FatturaRicevutaOperativa key={`${companyId}:${ricevutaAperta}`} fatturaId={ricevutaAperta} companyId={companyId} onClose={() => {
        setRicevutaAperta(null);
        void refetch();
        for (const key of ["scadenzario", "fatture-ricevute"]) void queryClient.invalidateQueries({ queryKey: [key] });
      }} /></Suspense>}
      {/* Dialogs */}
      {scadenzaAperta && (
        <ScadenzaDettaglio
          scadenza={scadenzaAperta}
          solaLettura={soloLettura}
          puoAprireFatture={permessi.canViewBilling}
          fonteAccessibile={scadenzaAperta.auto_source === "fonte_costo" ? permessi.canViewCosts : scadenzaAperta.auto_source === "fonte_commessa" ? permessi.canViewOrders : permessi.canViewBilling}
          effetti={effettiRiga.get(scadenzaAperta.id)}
          onClose={() => setDettaglio(null)}
          onMarkPaid={(x) => { setDettaglio(null); apriPagamento(x); }}
          pagaSulPosto={pagaSulPosto}
          onAnnullaIncasso={(x) => { setDettaglio(null); setDaAnnullare(x); }}
          onNota={puoModificare ? (x, nota) => updateNotes(x.id, nota) : undefined}
          onModifica={puoModificare ? (s) => { setDettaglio(null); setDaModificare(s); } : undefined}
          onAnnullaScadenza={puoModificare ? (s) => void annullaSingola(s) : undefined}
        />
      )}
      {pagaCosto && <ExpensePaymentDialog key={pagaCosto.costId} costId={pagaCosto.costId} importoProposto={pagaCosto.importo}
        apriInRegistrazione onClose={() => setPagaCosto(null)} />}
      {incassaFattura && <IncassaFatturaScadenza key={incassaFattura.documentoId} documentoId={incassaFattura.documentoId} importo={incassaFattura.importo}
        onClose={() => setIncassaFattura(null)} onApriDocumento={(id) => navigaDocumento(`/azienda/documenti/${id}/dettaglio`)} />}
      <MarkPaidDialog
        scadenza={payDialog}
        open={!!payDialog}
        onOpenChange={(o) => !o && setPayDialog(null)}
        onConfirm={(p) => {
          markPaid.mutate(p, { onSuccess: () => setPayDialog(null) });
        }}
        isPending={markPaid.isPending}
      />
      {daModificare && <ModificaScadenzaDialog key={`${daModificare.id}-${daModificare.updated_at}`} scadenza={daModificare} onClose={() => setDaModificare(null)} isPending={update.isPending}
        onConfirm={async (dati) => { await update.mutateAsync({ riga: daModificare, dati }); setDaModificare(null); }} />}
      <AnnullaIncassoDialog
        scadenza={daAnnullare}
        onClose={() => setDaAnnullare(null)}
        isPending={annullaIncasso.isPending || togliPagamento.isPending}
        onConfirm={(id) => (daAnnullare?.direction === "uscita" ? togliPagamento : annullaIncasso).mutate(id, {
          onSuccess: () => {
            invalidaFattureImportate(queryClient, effectiveCompany?.id);
            setDaAnnullare(null);
          },
        })}
      />
      <NewScadenzaDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        onConfirm={(p) => {
          create.mutate(p, { onSuccess: () => setNewOpen(false) });
        }}
        isPending={create.isPending}
      />
    </div>
  );
}

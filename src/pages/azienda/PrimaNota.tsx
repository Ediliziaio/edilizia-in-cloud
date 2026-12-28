import { usePermissions } from "@/hooks/usePermissions";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO, TestataScheda } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO, FiltriTablet } from "@/components/orders/BarraElenco";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { cn } from "@/lib/utils";
import { Suspense, useState, useMemo } from "react";
import { etichettaMetodo } from "@/lib/finance/metodoScadenza";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { format, subMonths, startOfMonth, endOfMonth } from "date-fns";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowDownLeft, ArrowUpRight, BarChart3, BookOpen, ChevronLeft, ChevronRight, Download, ExternalLink, Landmark, FileSpreadsheet, FileText, Loader2, MoreHorizontal, Pencil, Plus, Printer, RefreshCw, Search, Trash2 } from "lucide-react";
import { CercaConFiltri, DateFiltro, DettaglioFiltri, GruppoFiltri, KpiMobili, PannelloFiltri, SceltaFiltro } from "@/components/mobile/FiltriMobile";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { perchePrimaNotaNonModificabile, usePrimaNota, type PrimaNotaEntry } from "@/hooks/usePrimaNota";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { DEF_PRIMA_NOTA, PRIMA_NOTA_A_DESTRA, PRIMA_NOTA_TITOLI } from "@/lib/primaNota/colonnePrimaNota";
import { ModificaCollegamentiMovimento } from "@/components/prima-nota/ModificaCollegamentiMovimento";
import { AnteprimaAllegato } from "@/components/prima-nota/AnteprimaAllegato";
import { AllegatoPrimaNota } from "@/components/prima-nota/AllegatoPrimaNota";
import NewEntryDialog from "@/components/prima-nota/NewEntryDialog";
import { TablePagination } from "@/components/ui/table-pagination";
import { formatCurrency } from "@/lib/formatters";
import { escapeCsvCell } from "@/lib/csvExport";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import { NotaRiga } from "@/components/shared/NotaRiga";
import { useIntestazioneAzienda } from "@/hooks/useIntestazioneAzienda";
import { exportXlsx } from "@/lib/controlloGestione/exportXlsx";
import { costruisciRegistro, htmlRegistroPrimaNota, periodoInLettere, righeExcelPrimaNota } from "@/lib/contabilita/registroPrimaNota";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useFiltriUrl } from "@/hooks/useFiltriUrl";
import { useRicercaUrl } from "@/hooks/useRicercaUrl";
import { useIsMobile } from "@/hooks/use-mobile";
import { DaVerificareCard } from "@/components/contabilita/DaVerificareCard";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { useSelezioneRighe } from "@/hooks/useSelezioneRighe";
import { useLedgerAuthorization } from "@/hooks/useLedgerAuthorization";
import { useContabilitaPuoScrivere } from "@/hooks/useContabilitaPuoScrivere";
import { perchePrimaNotaNonEliminabile } from "@/hooks/usePrimaNota";
import { BarraSelezioneRighe, ErroriOperazioneRighe } from "@/components/shared/BarraSelezioneRighe";
import { linkFattura, linkTesoreriaMovimento } from "@/lib/finance/collegamentiFinanza";
import { AllineamentoPrimaNota } from "@/components/prima-nota/AllineamentoPrimaNota";
import { useContiPrimaNota } from "@/hooks/useContiPrimaNota";
import { StornaPagamentiCosto } from "@/components/prima-nota/StornaPagamentiCosto";
import { QuoteDelMovimento, etichettaQuota } from "@/components/prima-nota/QuoteDelMovimento";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// Il grafico dei mesi si apre a richiesta (25/11/2026): chiuso, l'elenco parte sotto i numeri.
const CHIAVE_GRAFICO_MESI = "primaNota.graficoMesiAperto";
const leggiGraficoAperto = () => { try { return localStorage.getItem(CHIAVE_GRAFICO_MESI) === "1"; } catch { return false; } };
const GraficoEntrateUscite = lazyWithRetry(() => import("@/components/charts/grafici/GraficoEntrateUscite"));

const CATEGORY_LABELS: Record<string, string> = {
  incasso: "Incasso",
  fornitore: "Fornitore",
  costo: "Costo",
  fiscale: "Fiscale",
  stipendi: "Stipendi",
  utenze: "Utenze",
  affitto: "Affitto",
  commissioni: "Commissioni bancarie",
  finanziamento: "Finanziamento",
  giroconto: "Giroconto",
  altro: "Altro",
  // 25/11/2026: categorie che arrivano dai costi, dagli storni e dalle importazioni. Prima si vedeva la
  // chiave del database («storno_incasso», «pagamento_fornitore»).
  pagamento_fornitore: "Pagamento fornitore",
  subappalti: "Subappalti",
  subappalto: "Subappalto",
  storno: "Storno",
  materiali: "Materiali",
  manutenzione: "Manutenzione",
  clienti: "Clienti",
  carburante: "Carburante",
  trasferte: "Trasferte",
  software: "Software",
  pubblicita: "Pubblicità",
  affitti: "Affitti",
  commercialista: "Commercialista",
};

/** Il nome della categoria: tradotto se conosciuto, altrimenti la chiave resa leggibile
 *  («storno_incasso» → «Storno incasso»), mai la chiave nuda. */
function nomeCategoria(categoria: string, t: (s: string) => string) {
  const nota = CATEGORY_LABELS[categoria];
  if (nota) return t(nota);
  const leggibile = categoria.replaceAll("_", " ").trim();
  return leggibile.charAt(0).toUpperCase() + leggibile.slice(1);
}

function origineMovimento(e: PrimaNotaEntry) {
  if (!e.is_auto) return "Manuale";
  const nomi: Record<string, string> = { fattura_emessa: "Fattura", incasso_fattura: "Incasso", invoice_payment: "Incasso o rimborso", bank_alignment: "Banca riconciliata", bank_transaction: "Movimento bancario", invoice: "Incasso importato", nota_credito: "Nota credito", company_cost_payment: "Pagamento costo", storno_pagamento: "Storno pagamento" };
  return nomi[e.auto_source ?? ""] ?? e.auto_source?.replaceAll("_", " ") ?? "Automatica";
}

function PrimaNotaInner() {
  const t = useT();
  const navigate = useNavigate();
  const vistaCompatta = useIsMobile();
  const [tabella, setTabella] = useState(false);
  const [graficoAperto, setGraficoAperto] = useState(leggiGraficoAperto);
  const alternaGrafico = () => setGraficoAperto((v) => {
    try { localStorage.setItem(CHIAVE_GRAFICO_MESI, v ? "0" : "1"); } catch { /* solo comodità */ }
    return !v;
  });
  const { effectiveCompany, role } = useAuth();
  const contiPrimaNota = useContiPrimaNota(effectiveCompany?.id);
  /**
   * I filtri stanno nell'indirizzo e si ricordano (01/12/2026). Prima stavano tutti in
   * `useState` e non c'era niente nell'indirizzo: si apriva una registrazione, si tornava, e
   * periodo, conto, direzione e ricerca erano da rifare — nemmeno il tasto indietro li
   * ritrovava. Il periodo di partenza resta il mese corrente: è il valore predefinito,
   * quindi non si scrive nell'indirizzo, e chi arriva senza niente in memoria vede il mese.
   */
  const meseDiPartenza = { da: format(startOfMonth(new Date()), "yyyy-MM-dd"), a: format(endOfMonth(new Date()), "yyyy-MM-dd") };
  const filtriUrl = useFiltriUrl("prima-nota", {
    conto: "tutti", dal: meseDiPartenza.da, al: meseDiPartenza.a,
    verso: "", tipo: "tutte", cerca: "",
  });
  const contoFiltro = filtriUrl.valori.conto;
  const setContoFiltro = (v: string) => filtriUrl.imposta("conto", v);
  const ledgerAccess = useLedgerAuthorization();
  const permessi = usePermissions();
  // Le stesse regole del database (prima_nota_manuale_access, prima_nota_allinea_fonti). Chi ha
  // «Prima nota» registra i movimenti, lo studio solo con la delega operativa, la sola lettura mai:
  // prima i pulsanti c'erano per tutti e il rifiuto arrivava al salvataggio.
  const puoContabilita = useContabilitaPuoScrivere(effectiveCompany?.id);
  const scrivePrimaNota = role !== "accountant" && !permessi.solaLettura;
  const puoRegistrare = puoContabilita || scrivePrimaNota;
  const puoAllineare = puoContabilita || (scrivePrimaNota
    && (permessi.canViewBilling || permessi.canViewScadenzario || permessi.canViewTesoreria || permessi.canManagePayments));
  const confirm = useConfirm();
  const apriOrigine = (e: PrimaNotaEntry) => navigate(e.bank_transaction_id ? linkTesoreriaMovimento(e.bank_transaction_id) : e.documento_fiscale_id ? linkFattura(e.documento_fiscale_id, true) : e.cost_id ? `/azienda/costi?costo=${encodeURIComponent(e.cost_id)}` : e.scadenza_id ? "/azienda/scadenzario" : e.invoice_id ? linkFattura(e.invoice_id, false) : "/azienda/documenti");
  const [dettaglioId, setDettaglioId] = useState<string | null>(null);
  // Quali colonne vede questa azienda, e in che ordine (26/11/2026).
  const colonnePrimaNota = useColonneTabella("prima-nota", DEF_PRIMA_NOTA);
  const [scrollContainer, setScrollContainer] = useState<HTMLDivElement | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [allineaAperto, setAllineaAperto] = useState(false);
  const fromDate = filtriUrl.valori.dal;
  const setFromDate = (v: string) => filtriUrl.imposta("dal", v);
  const toDate = filtriUrl.valori.al;
  const setToDate = (v: string) => filtriUrl.imposta("al", v);
  const direction = filtriUrl.valori.verso as "entrata" | "uscita" | "";
  const setDirection = (v: "entrata" | "uscita" | "") => filtriUrl.imposta("verso", v);
  // La ricerca filtra subito come prima; nell'indirizzo ci va a dita ferme, e tornando
  // all'elenco il campo la ritrova.
  const { testo: search, scriviTesto: setSearch } = useRicercaUrl(
    filtriUrl.valori.cerca,
    (testo) => filtriUrl.imposta("cerca", testo),
  );
  const [newOpen, setNewOpen] = useState(false);
  // La registrazione da modificare: lo stesso modulo della nuova, già compilato.
  const [modificaDalDettaglio, setModificaDalDettaglio] = useState(false);
  const [daModificare, setDaModificare] = useState<PrimaNotaEntry | null>(null);
  const autoView = filtriUrl.valori.tipo as "tutte" | "auto" | "manuali";
  const setAutoView = (v: "tutte" | "auto" | "manuali") => filtriUrl.imposta("tipo", v);

  const isAutoFilter = autoView === "auto" ? true : autoView === "manuali" ? false : null;

  // Mobile: direzione, tipo di registrazione e periodo in un pannello dal basso
  // (prima tre righe di controlli, con le date che uscivano dallo schermo).
  const [filtriMobileAperti, setFiltriMobileAperti] = useState(false);
  const meseCorrente = { da: format(startOfMonth(new Date()), "yyyy-MM-dd"), a: format(endOfMonth(new Date()), "yyyy-MM-dd") };
  const periodiRapidi = [
    { value: "mese", label: t("Questo mese"), ...meseCorrente },
    { value: "scorso", label: t("Mese scorso"), da: format(startOfMonth(subMonths(new Date(), 1)), "yyyy-MM-dd"), a: format(endOfMonth(subMonths(new Date(), 1)), "yyyy-MM-dd") },
    { value: "tre", label: t("Ultimi 3 mesi"), da: format(startOfMonth(subMonths(new Date(), 2)), "yyyy-MM-dd"), a: meseCorrente.a },
    { value: "anno", label: t("Anno {valore}", { valore: String(new Date().getFullYear() ?? "") }), da: `${new Date().getFullYear()}-01-01`, a: `${new Date().getFullYear()}-12-31` },
  ];
  const periodoScelto = periodiRapidi.find((p) => p.da === fromDate && p.a === toDate)?.value ?? "altro";
  const nFiltriMobile = [direction !== "", autoView !== "tutte", periodoScelto !== "mese", contoFiltro !== "tutti"].filter(Boolean).length;
  const contiFiltro = [
    { value: "tutti", label: t("Tutti i conti") },
    { value: "cassa", label: t("Cassa") },
    ...(contiPrimaNota.data ?? []).map(c => ({ value: c.valore, label: c.etichetta })),
  ];
  const nAltriFiltri = Number(direction !== "") + Number(autoView !== "tutte");
  const periodoLabel = periodiRapidi.find(p => p.value === periodoScelto)?.label ?? t("Personalizzato");
  const filtroConto = <Select value={contoFiltro} onValueChange={v => { setContoFiltro(v); setPage(1); }}>
    <SelectTrigger className="h-8 w-auto max-w-[220px] shrink-0 gap-1 text-xs" aria-label={t("Filtra per conto")}><SelectValue /></SelectTrigger>
    <SelectContent>{contiFiltro.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
  </Select>;

  // Chi cerca un nome non sa in che mese sta: la ricerca guarda tutte le date, non il periodo aperto.
  const cercaSuTutteLeDate = search.trim() !== "";

  const { entries, isLoading, erroreElenco, ricaricaElenco, totalCount, totalPages, saldo, isSaldoLoading, saldoError, ricaricaSaldo, monthlyChart, create, remove, removeMany, update, updateNotes, fetchAllForExport, saldoPrimaDelPeriodo } = usePrimaNota({
    fromDate: cercaSuTutteLeDate ? undefined : fromDate,
    toDate: cercaSuTutteLeDate ? undefined : toDate,
    direction: direction || undefined,
    search,
    isAuto: isAutoFilter,
    bankAccountId: contoFiltro.startsWith("banca:") ? contoFiltro.slice(6) : undefined,
    liquiditaId: contoFiltro.startsWith("conto:") ? contoFiltro.slice(6) : undefined,
    accountLabel: contoFiltro === "cassa" ? "cassa" : undefined,
  }, page, pageSize, { includeMonthlyChart: !vistaCompatta, access: ledgerAccess });
  const selezione = useSelezioneRighe(entries, JSON.stringify([effectiveCompany?.id, page, pageSize, fromDate, toDate, direction, search, autoView, contoFiltro]));
  const eliminabili = selezione.selezionate.filter((e) => !perchePrimaNotaNonEliminabile(e));
  const escluse = selezione.selezionate.flatMap((e) => {
    const motivo = perchePrimaNotaNonEliminabile(e);
    return motivo ? [{ nome: e.description, motivo }] : [];
  });
  const [erroriEliminazione, setErroriEliminazione] = useState<Array<{ nome: string; motivo: string }>>([]);
  const eliminaSelezionate = async () => {
    if (!ledgerAccess.remove || removeMany.isPending || eliminabili.length === 0) return;
    const righe = [...eliminabili];
    const somma = (verso: string) => righe.filter((r) => r.direction === verso).reduce((n, r) => n + Number(r.amount), 0);
    if (!await confirm({ title: t("Eliminare {n} registrazioni?", { n: righe.length }), description: `${t("Entrate: {entrate}. Uscite: {uscite}.", { entrate: formatCurrency(somma("entrata")), uscite: formatCurrency(somma("uscita")) })} ${escluse.length ? `${t("{n} righe collegate a documenti restano escluse.", { n: escluse.length })} ` : ""}${t("Il saldo dei costi e delle fatture verrà ricalcolato. Eliminando un pagamento si elimina anche l’eventuale storno collegato; eliminando solo uno storno si ripristina l’effetto del pagamento originale. L’eliminazione è definitiva.")}`, confirmLabel: t("Elimina registrazioni"), variant: "destructive" })) return;
    setErroriEliminazione([]);
    const esito = await removeMany.mutateAsync(righe);
    selezione.mantieni(esito.errori.map((e) => e.riga.id));
    setErroriEliminazione(esito.errori.map((e) => ({ nome: e.riga.description, motivo: e.motivo })));
  };
  const eliminaSingola = async (riga: PrimaNotaEntry) => {
    if (!ledgerAccess.remove || remove.isPending || removeMany.isPending) return;
    const effetto = riga.cost_id
      ? riga.reversal_of
        ? t("Eliminando questo storno si ripristina l’effetto del pagamento originale sul costo.")
        : t("Il costo e le sue scadenze seguiranno il saldo dei pagamenti rimasti. Verrà eliminato anche l’eventuale storno di questo movimento.")
      : riga.installment_id && !riga.invoice_id ? t("La rata della commessa tornerà da incassare.")
      : riga.invoice_id ? t("La fattura collegata verrà ricalcolata sul saldo degli incassi rimasti.") : "";
    if (await confirm({ title: t("Eliminare il movimento?"), description: t("{description}: {amount}. La registrazione verrà rimossa dalla prima nota. {effetto} L’eliminazione è definitiva.", { description: String(riga.description ?? ""), amount: formatCurrency(riga.amount), effetto: String(effetto ?? "") }), confirmLabel: t("Elimina"), variant: "destructive" })) {
      remove.mutate(riga.id, { onSuccess: () => setDettaglioId(null) });
    }
  };
  const [isExporting, setIsExporting] = useState(false);

  // Running balance (from oldest to newest, then reverse for display)
  const entriesWithBalance = useMemo(() => {
    const sorted = [...entries].sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.created_at.localeCompare(b.created_at));
    let balance = 0;
    const withBal: Array<PrimaNotaEntry & { runningBalance: number }> = [];
    for (const e of sorted) {
      balance += e.direction === "entrata" ? e.amount : -e.amount;
      withBal.push({ ...e, runningBalance: balance });
    }
    return withBal.reverse();
  }, [entries]);
  if (!isLoading && !erroreElenco && page > totalPages) setPage(totalPages);
  const dettaglio = entriesWithBalance.find(e => e.id === dettaglioId);

  // Movimenti divisi (23/11/2026): le quote dello stesso movimento sono una riga sola col totale,
  // che si apre. Si raggruppano solo le quote presenti nella pagina; una quota sola resta riga.
  const [gruppiAperti, setGruppiAperti] = useState<Set<string>>(new Set());
  const righeElenco = useMemo(() => {
    const perGruppo = new Map<string, typeof entriesWithBalance>();
    for (const e of entriesWithBalance) if (e.gruppo_id) perGruppo.set(e.gruppo_id, [...(perGruppo.get(e.gruppo_id) ?? []), e]);
    const out: Array<{ k: "riga"; e: (typeof entriesWithBalance)[number]; quota: boolean } | { k: "gruppo"; g: string; righe: typeof entriesWithBalance }> = [];
    const visti = new Set<string>();
    for (const e of entriesWithBalance) {
      const righe = e.gruppo_id ? perGruppo.get(e.gruppo_id)! : null;
      if (!e.gruppo_id || !righe || righe.length < 2) { out.push({ k: "riga", e, quota: false }); continue; }
      if (!visti.has(e.gruppo_id)) { visti.add(e.gruppo_id); out.push({ k: "gruppo", g: e.gruppo_id, righe }); }
      if (gruppiAperti.has(e.gruppo_id)) out.push({ k: "riga", e, quota: true });
    }
    return out;
  }, [entriesWithBalance, gruppiAperti]);
  const alternaGruppo = (g: string) => setGruppiAperti(v => { const n = new Set(v); if (n.has(g)) n.delete(g); else n.add(g); return n; });
  const totaleGruppo = (righe: typeof entriesWithBalance) => righe.reduce((t, e) => t + (e.direction === "entrata" ? e.amount : -e.amount), 0);

  // Grafico ultimi 6 mesi: alimentato dalla query dedicata `monthlyChart` (tutte
  // le registrazioni degli ultimi 6 mesi), NON dalla lista paginata/filtrata —
  // prima mostrava solo il mese corrente perché leggeva `entries`.
  const chartData = useMemo(() => {
    const now = new Date();
    const rows: { month: string; entrate: number; uscite: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = subMonths(now, i);
      const key = format(d, "yyyy-MM");
      const b = monthlyChart?.[key];
      rows.push({ month: format(d, "MMM yy", { locale: dateFnsCampo() }), entrate: b?.entrate ?? 0, uscite: b?.uscite ?? 0 });
    }
    return rows;
  }, [monthlyChart]);
  const conGrafico = !vistaCompatta && chartData.some((d) => d.entrate > 0 || d.uscite > 0);

  // Con una ricerca l'elenco va su tutte le date: il documento lo dice, invece di scrivere il mese scelto.
  const dalStampa = cercaSuTutteLeDate ? "" : fromDate;
  const alStampa = cercaSuTutteLeDate ? "" : toDate;
  const nomeFile = `prima-nota-${dalStampa || alStampa ? [dalStampa, alStampa].filter(Boolean).join("-") : "tutto"}`;

  // Esporta TUTTE le righe filtrate (non solo la pagina visibile): prima il CSV
  // conteneva solo i 50 movimenti della pagina corrente → export incompleto.
  const exportCSV = async () => {
    setIsExporting(true);
    try {
      const all = await fetchAllForExport();
      if (all.length === 0) { toast.info(t("Nessun movimento da esportare")); return; }
      const header = "Data,Direzione,Categoria,Descrizione,Importo,Metodo,Riferimento,Note,Auto\n";
      const rows = all.map((e) =>
        [
          e.entry_date,
          e.direction,
          e.category,
          e.description,
          e.direction === "uscita" ? `-${e.amount}` : e.amount,
          etichettaMetodo(e.payment_method) || "",
          e.reference_number || "",
          e.notes || "",
          e.is_auto ? "Sì" : "No",
        ].map((v) => escapeCsvCell(v as string | number, ",")).join(",")
      ).join("\n");
      const blob = new Blob([header + rows], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${nomeFile}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t("Errore durante l'export"));
    } finally {
      setIsExporting(false);
    }
  };

  // Stampa e Excel del registro (09/11/2026): il CSV non dice di chi è né di
  // che periodo, e in pagina i movimenti vanno dal più recente. Su carta il
  // registro si legge dal primo giorno, col saldo che cammina.
  const [stampa, setStampa] = useState<string | null>(null);
  const [preparo, setPreparo] = useState(false);
  const intestazione = useIntestazioneAzienda();

  const preparaRegistro = async () => {
    const tutte = await fetchAllForExport();
    if (!tutte.length) { toast.info(t("Nessun movimento da stampare in questo periodo")); return null; }
    return tutte.map((e) => ({
      entry_date: e.entry_date,
      direction: e.direction,
      category: e.category,
      description: e.description,
      amount: Number(e.amount),
      payment_method: etichettaMetodo(e.payment_method),
      reference_number: e.reference_number,
      account_label: e.account_label,
      notes: e.notes,
      is_auto: e.is_auto,
    }));
  };

  const apriStampa = async () => {
    setPreparo(true);
    try {
      const movimenti = await preparaRegistro();
      if (movimenti) setStampa(htmlRegistroPrimaNota({ azienda: intestazione, movimenti, saldoIniziale: await saldoPrimaDelPeriodo(), dal: dalStampa, al: alStampa }));
    } catch { toast.error(t("Non riesco a preparare la stampa: riprova.")); }
    finally { setPreparo(false); }
  };

  const scaricaExcel = async () => {
    setPreparo(true);
    try {
      const movimenti = await preparaRegistro();
      if (!movimenti) return;
      const registro = costruisciRegistro(movimenti, await saldoPrimaDelPeriodo());
      await exportXlsx({
        filename: `${nomeFile}.xlsx`,
        brand: {
          company_name: intestazione.ragione_sociale || undefined,
          title: "Prima nota",
          subtitle: periodoInLettere(dalStampa, alStampa),
        },
        sheets: [{
          name: "Prima nota",
          rows: righeExcelPrimaNota(registro) as unknown[],
          columns: [
            { header: "N.", key: "numero", type: "number", width: 6 },
            { header: "Data", key: "data", width: 12 },
            { header: "Descrizione", key: "descrizione", width: 46 },
            { header: "Categoria", key: "categoria", width: 16 },
            { header: "Riferimento", key: "riferimento", width: 16 },
            { header: "Metodo", key: "metodo", width: 14 },
            { header: "Conto", key: "conto", width: 10 },
            { header: "Entrate", key: "entrate", type: "number", width: 14 },
            { header: "Uscite", key: "uscite", type: "number", width: 14 },
            { header: "Saldo", key: "saldo", type: "number", width: 14 },
            { header: "Origine", key: "origine", width: 12 },
            { header: "Note", key: "note", width: 30 },
          ],
        }] as never,
      });
    } catch { toast.error(t("Non riesco a preparare il file: riprova.")); }
    finally { setPreparo(false); }
  };

  // Nei KPI di testata i centesimi non servono e troncano: 0 decimali
  // come nel pannello navy delle Commesse.
  const eurTondo = (v: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(v);
  const testoSaldo = isSaldoLoading ? "…" : saldoError && !saldo ? "—" : undefined;
  if (!ledgerAccess.read) return <div role="status" className="p-6">{t("Non hai il permesso di consultare questa sezione.")}</div>;
  const altreAzioni = <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="h-8 w-8 max-md:size-11" aria-label={t("Altre azioni")} title={t("Altre azioni")}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {puoAllineare && <DropdownMenuItem
                className="gap-2"
                onSelect={() => setAllineaAperto(true)}
                title={t("Importa automaticamente da movimenti bancari riconciliati e fatture pagate")}
              >
                <RefreshCw className="h-4 w-4" />
                {t("Allinea banca e fatture")}
              </DropdownMenuItem>}
              <DropdownMenuItem className="gap-2" onSelect={() => navigate("/azienda/contabilita-generale?vista=scritture")}>
                <BookOpen className="h-4 w-4" />
                {t("Scritture Dare/Avere")}
              </DropdownMenuItem>
              {permessi.canViewTesoreria && <DropdownMenuItem className="gap-2" onSelect={() => navigate("/azienda/tesoreria")}>
                <Landmark className="h-4 w-4" />
                {t("Banca e riconciliazione")}
              </DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem className="gap-2" onSelect={() => { void apriStampa(); }} disabled={preparo}>
                {preparo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
                {t("Stampa il registro")}
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => { void scaricaExcel(); }} disabled={preparo}>
                <FileSpreadsheet className="h-4 w-4" />
                {t("Scarica Excel")}
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => { void exportCSV(); }} disabled={isExporting}>
                {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {t("Esporta CSV")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>;
  const nuovaRegistrazione = puoRegistrare && (puoContabilita ? <DropdownMenu><DropdownMenuTrigger asChild><Button disabled={!ledgerAccess.create} size="sm" className={cn(BOTTONE_NUOVO, "max-md:h-11 max-sm:px-3 max-sm:text-sm")}><Plus className="h-3.5 w-3.5" />{t("Nuova registrazione")}</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuItem onSelect={() => { if (ledgerAccess.create) setNewOpen(true); }}>{t("Movimento di cassa o banca")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => navigate(`/azienda/contabilita-generale?vista=scritture&nuova=scrittura&anno=${fromDate.slice(0, 4)}`)}>{t("Scrittura Dare/Avere · stipendi e altri costi")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu> : <Button size="sm" className={cn(BOTTONE_NUOVO, "max-md:h-11 max-sm:px-3 max-sm:text-sm")} onClick={() => setNewOpen(true)}><Plus className="h-3.5 w-3.5" />{t("Nuova registrazione")}</Button>);
  return (
    <div className="space-y-3">
      <AllineamentoPrimaNota company={effectiveCompany?.id} open={allineaAperto} onOpenChange={setAllineaAperto} />
      {/* Header */}
      {vistaCompatta ? <TestataScheda titolo={t("Prima Nota")} icona={BookOpen} azioni={<>{altreAzioni}<DaVerificareCard companyId={effectiveCompany?.id} variante="pillola" /></>} nuovo={nuovaRegistrazione} /> :
      <div className="testata-pagina rounded-2xl border border-slate-200 bg-orange-50/40 px-4 py-5 shadow-sm sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-eic-amber text-white shadow-[0_4px_12px_rgba(249,115,22,0.3)]">
              <BookOpen className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-bold leading-tight tracking-tight text-foreground">{t("Prima Nota")}</h1>
              <p className="mt-0.5 text-sm text-slate-500">{t("Movimenti di cassa e banca, incassi, pagamenti e saldo progressivo.")}</p>
            </div>
          </div>
        <div className="flex gap-2 flex-wrap">
          {/* Contabilità → Da verificare: un pulsante con il numero, l'elenco in una finestra (16/11/2026). */}
          <span className="max-sm:hidden"><DaVerificareCard companyId={effectiveCompany?.id} variante="pillola" /></span>
          {altreAzioni}
          {/* Le scritture Dare/Avere sono di chi tiene la contabilità: a chi registra solo i movimenti il pulsante apre subito il modulo. */}
          {nuovaRegistrazione}
        </div>
        </div>
      </div>}

      {/* 25/11/2026: anche da computer i tre comandi stanno nel «⋯» («Allinea banca e fatture» è la
          verifica dell'allineamento): il riquadro con la frase era una fascia di 60px sopra l'elenco. */}
      <div className="hidden">
        <p className="text-muted-foreground">{t("Per rilevare un costo prima del pagamento, registrare gli stipendi o gestire più conti usa le scritture Dare/Avere.")}</p>
        <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => navigate("/azienda/contabilita-generale?vista=scritture")}>{t("Scritture Dare/Avere")}</Button><Button size="sm" variant="outline" onClick={() => setAllineaAperto(true)}>{t("Verifica allineamento")}</Button><Button size="sm" variant="outline" onClick={() => navigate("/azienda/tesoreria")}>{t("Banca e riconciliazione")}</Button></div>
      </div>

      {stampa && (
        <PrintPreviewModal
          open
          onOpenChange={(v) => { if (!v) setStampa(null); }}
          htmlContent={stampa}
          title={t("Prima nota — anteprima di stampa")}
          fileName={`prima-nota-${fromDate}-${toDate}`}
          soloPdf
        />
      )}
      {/* I numeri del periodo filtrato: la stessa fascia delle altre pagine (24/12/2026). */}
      <div className="max-md:hidden">
        <OperationalSummary label={t("Riepilogo")} title={t("Riepilogo")} icon={BookOpen}>
          <OperationalSummaryMetric label={t("Entrate")} value={testoSaldo ?? eurTondo(saldo?.entrate || 0)} hint={t("nel periodo filtrato")} tone="green" isLoading={isSaldoLoading} />
          <OperationalSummaryMetric label={t("Uscite")} value={testoSaldo ?? eurTondo(saldo?.uscite || 0)} hint={t("nel periodo filtrato")} tone="red" isLoading={isSaldoLoading} />
          <OperationalSummaryMetric label={t("Saldo netto")} value={testoSaldo ?? eurTondo(saldo?.saldo || 0)} hint={t("entrate meno uscite")} tone={(saldo?.saldo || 0) < 0 ? "red" : "blue"} isLoading={isSaldoLoading} />
          <OperationalSummaryMetric label={t("Movimenti")} value={String(totalCount ?? 0)} hint={t("registrazioni nel periodo")} tone="blue" />
        </OperationalSummary>
      </div>

      {/* Entrate e uscite degli ultimi 6 mesi (16/11/2026): stessa veste dei grafici del
          Controllo di Gestione e delle fatture (fondo a puntini, barre sfumate, tooltip a
          scheda, totali sopra). Vetrina → non su mobile (bastano i numeri sopra). */}
      {graficoAperto && conGrafico && (
        <ErrorBoundary fallback={<p role="alert" className="text-sm text-muted-foreground">{t("Grafico non disponibile.")}</p>}>
          <Suspense fallback={null}>
            <GraficoEntrateUscite dati={chartData} />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Mobile: entrate e uscite del periodo, nome e cifra (al posto del
          riquadro blu con tre numeri, icone e spiegazioni). */}
      <KpiMobili
        className="md:hidden"
        voci={[
          { label: t("Entrate"), valore: testoSaldo ?? eurTondo(saldo?.entrate || 0), tono: (saldo?.entrate || 0) > 0 ? "text-green-700" : "text-foreground" },
          { label: t("Uscite"), valore: testoSaldo ?? eurTondo(saldo?.uscite || 0), tono: (saldo?.uscite || 0) > 0 ? "text-destructive" : "text-foreground" },
        ]}
      />
      {saldoError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{saldo ? t("Totali in attesa di aggiornamento.") : t("Totali non disponibili.")}</span>
          <Button variant="link" size="sm" onClick={() => void ricaricaSaldo()}>{t("Riprova")}</Button>
        </div>
      )}

      {/* Mobile: ricerca e bottone dei filtri. */}
      <CercaConFiltri
        className="md:hidden"
        segnaposto={t("Cerca movimenti")}
        valore={search}
        onCambia={(v) => { setSearch(v); setPage(1); }}
        filtriAttivi={nFiltriMobile}
        onApriFiltri={() => setFiltriMobileAperti(true)}
      />

      {cercaSuTutteLeDate && (
        <p className="text-xs text-muted-foreground">{t("La ricerca include tutte le date.")}</p>
      )}

      {/* La barra comune: cercare e filtrare a sinistra, colonne e grafico a destra. */}
      <BarraElenco label={t("Filtri")} className="max-md:hidden" destra={<>
        {conGrafico && (
          <Button size="sm" variant={graficoAperto ? "secondary" : "outline"} className={cn(BOTTONE_SECONDARIO, "shrink-0")}
            aria-expanded={graficoAperto} title={t("Andamento nei mesi")} onClick={alternaGrafico}>
            <BarChart3 aria-hidden="true" /><span className="md:max-lg:sr-only">{t("Grafico")}</span>
          </Button>
        )}
        <SceltaColonne colonne={colonnePrimaNota} compatto />
      </>}>
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t("Cerca...")}
            aria-label={t("Cerca nella prima nota")}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="pl-8 h-8 text-xs"
          />
        </div>
        {filtroConto}
        <Select value={autoView} onValueChange={(v) => { setAutoView(v as typeof autoView); setPage(1); }}>
          <SelectTrigger aria-label={t("Tipo di registrazione")} className="h-8 w-auto max-w-[180px] shrink-0 gap-1 text-xs max-lg:hidden"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutte">{t("Tutti i tipi")}</SelectItem>
            <SelectItem value="auto">{t("Auto")}</SelectItem>
            <SelectItem value="manuali">{t("Manuali")}</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={direction || "all"}
          onValueChange={(v) => {
            setDirection(v === "all" ? "" : (v as "entrata" | "uscita"));
            setPage(1);
          }}
        >
          <SelectTrigger aria-label={t("Filtra movimenti per direzione")} className="h-8 w-auto max-w-[180px] shrink-0 gap-1 text-xs max-lg:hidden"><SelectValue placeholder={t("Direzione")} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Entrate e uscite")}</SelectItem>
            <SelectItem value="entrata">{t("Entrate")}</SelectItem>
            <SelectItem value="uscita">{t("Uscite")}</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex shrink-0 items-center gap-1">
          <Input type="date" aria-label={t("Movimenti dal")} value={fromDate} onChange={(e) => { setFromDate(e.target.value); setPage(1); }} className="h-8 w-32 px-2 text-xs md:max-lg:w-[7.25rem] md:max-lg:px-1.5" />
          <span aria-hidden="true" className="text-xs text-muted-foreground">–</span>
          <Input type="date" aria-label={t("Movimenti al")} value={toDate} onChange={(e) => { setToDate(e.target.value); setPage(1); }} className="h-8 w-32 px-2 text-xs md:max-lg:w-[7.25rem] md:max-lg:px-1.5" />
        </div>
        <FiltriTablet attivi={nAltriFiltri} onApri={() => setFiltriMobileAperti(true)} />
      </BarraElenco>

      {/* Sul telefono niente selezione multipla: le eliminazioni in blocco si fanno da computer. */}
      {/* Da computer la casella «tutta la pagina» sta nell'intestazione della tabella (25/11/2026):
          la barra compare quando c'è qualcosa di selezionato. */}
      {puoRegistrare && ledgerAccess.remove && entries.length > 0 && (selezione.selezionate.length > 0 || (vistaCompatta && !tabella)) && <div className="max-sm:hidden"><BarraSelezioneRighe
        nome={t("i movimenti")} selezionate={selezione.selezionate.length} consentite={eliminabili.length}
        tutte={selezione.tutte} parziale={selezione.parziale}
        entrate={eliminabili.filter((e) => e.direction === "entrata").reduce((n, e) => n + Number(e.amount), 0)}
        uscite={eliminabili.filter((e) => e.direction === "uscita").reduce((n, e) => n + Number(e.amount), 0)}
        azione={t("Elimina selezionate")} inCorso={removeMany.isPending} escluse={escluse}
        onPagina={selezione.pagina} onAzione={() => void eliminaSelezionate()} /></div>}
      <ErroriOperazioneRighe errori={erroriEliminazione} />
      {puoRegistrare && ledgerAccess.reverse && selezione.selezionate.length > 0 && <div className="mb-3 space-y-2">
        {eliminabili.length === 0 && <p className="text-sm text-muted-foreground">{t("Le registrazioni selezionate hanno collegamenti da gestire nella schermata di origine.")}</p>}
        <StornaPagamentiCosto righe={selezione.selezionate} />
      </div>}
      {vistaCompatta && entriesWithBalance.length > 0 && (
        <div className="flex justify-end max-sm:hidden">
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setTabella(v => !v)}>
            {tabella ? t("Vista compatta") : t("Vista tabella")}
          </Button>
        </div>
      )}
      {/* Movimenti */}
      {isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : erroreElenco ? (
        <div role="alert" className="flex items-center justify-between rounded-lg border p-3 text-sm">
          {t("Impossibile caricare i movimenti.")}
          <Button size="sm" variant="outline" onClick={() => void ricaricaElenco()}>{t("Riprova")}</Button>
        </div>
      ) : entriesWithBalance.length === 0 ? (
        // Mobile: una riga di testo (c'è «Nuova» in testata).
        <div className="rounded-lg border max-sm:border-0">
          <div className="flex flex-col items-center justify-center py-12 text-center px-4 max-sm:py-4">
            <BookOpen className="h-12 w-12 text-muted-foreground/40 mb-3 max-sm:hidden" />
            <p className="font-medium text-muted-foreground max-sm:text-xs max-sm:font-normal">{t("Nessun movimento trovato")}</p>
            <p className="text-sm text-muted-foreground/70 mt-1 max-sm:hidden">{t("Prova a modificare i filtri o aggiungi la prima registrazione")}</p>
          </div>
        </div>
      ) : vistaCompatta && !tabella ? (
        <ul aria-label={t("Movimenti di prima nota")} className="divide-y overflow-hidden rounded-lg border bg-card">
          {righeElenco.map(r => r.k === "gruppo" ? (
            <li key={`g${r.g}`} className="bg-muted/30">
              <button type="button" aria-expanded={gruppiAperti.has(r.g)} onClick={() => alternaGruppo(r.g)}
                className="flex min-h-14 w-full items-center gap-2 px-3 py-2 text-left">
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold leading-tight">{r.righe[0].prima_nota_gruppi?.descrizione ?? t("Movimento diviso")}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {format(new Date(r.righe[0].entry_date), "dd/MM/yyyy")} · {t("diviso in {n} quote", { n: r.righe.length })} {gruppiAperti.has(r.g) ? "▾" : "▸"}
                  </span>
                </span>
                <span className={`shrink-0 text-right text-sm font-semibold tabular-nums ${totaleGruppo(r.righe) >= 0 ? "text-green-700" : "text-destructive"}`}>
                  {totaleGruppo(r.righe) >= 0 ? "+" : "−"}{formatCurrency(Math.abs(totaleGruppo(r.righe)))}
                </span>
              </button>
            </li>
          ) : [r.e].map(e => (
            <li key={e.id} className="flex items-center data-[selected=true]:bg-primary/5" data-selected={selezione.ids.has(e.id)}>
              {puoRegistrare && ledgerAccess.remove && (
                <label className="grid size-11 shrink-0 place-items-center max-sm:hidden">
                  <Checkbox aria-label={t("Seleziona {description}", { description: String(e.description ?? "") })} checked={selezione.ids.has(e.id)}
                    disabled={removeMany.isPending} onCheckedChange={() => selezione.alterna(e.id)} />
                </label>
              )}
              <button type="button" aria-label={e.description} aria-haspopup="dialog" onClick={() => setDettaglioId(e.id)}
                className="flex min-h-14 min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left hover:bg-muted/50 active:bg-muted">
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold leading-tight max-sm:truncate">{e.description}</span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground">
                    {format(new Date(e.entry_date), "dd/MM/yyyy")} · {e.account_label || nomeCategoria(e.category, t)}
                  </span>
                  {e.prima_nota_gruppi && <span className="mt-0.5 block truncate text-xs text-primary">{etichettaQuota(e.prima_nota_gruppi)}</span>}
                </span>
                <span className={`max-w-[42%] shrink-0 break-words text-right text-sm font-semibold tabular-nums ${e.direction === "entrata" ? "text-green-700" : "text-destructive"}`}>
                  {e.direction === "entrata" ? "+" : "−"}{formatCurrency(e.amount)}
                </span>
              </button>
            </li>
          ))[0])}
        </ul>
      ) : (
        <div className="rounded-lg border overflow-hidden">
          <BarraScorrimentoOrizzontale contenitore={scrollContainer} className="mx-3 my-2" />
          <div ref={setScrollContainer} className="relative overflow-x-auto" tabIndex={0} role="region" aria-label={t("Scorri movimenti di prima nota")}>
          <table aria-label={t("Movimenti di prima nota")} className="w-full whitespace-nowrap text-sm [&_td]:px-3 [&_td]:py-2">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="w-9 px-3">{ledgerAccess.remove
                  ? <Checkbox aria-label={t("Seleziona {nome} di questa pagina", { nome: t("i movimenti") })} checked={selezione.tutte ? true : selezione.parziale ? "indeterminate" : false}
                    disabled={removeMany.isPending} onCheckedChange={(v) => selezione.pagina(v === true)} />
                  : <span className="sr-only">{t("Selezione")}</span>}</th>
                {colonnePrimaNota.colonne.map(c => <th key={c.chiave}
                  className={`p-3 font-medium ${PRIMA_NOTA_A_DESTRA.has(c.chiave) ? "text-right" : "text-left"}`}
                  title={PRIMA_NOTA_TITOLI[c.chiave] ? t(PRIMA_NOTA_TITOLI[c.chiave]) : undefined}>
                  {t(c.etichetta)}
                </th>)}
                <th className="p-3 text-left font-medium">{t("Azioni")}</th>
              </tr>
            </thead>
            <tbody>
              {righeElenco.map((r) => r.k === "gruppo" ? (
                <tr key={`g${r.g}`} className="cursor-pointer border-b bg-muted/30 hover:bg-muted/50" onClick={() => alternaGruppo(r.g)}>
                  <td className="p-3" />
                  {/* Anche la riga del gruppo segue l'ordine scelto, se no una colonna spostata
                      le metterebbe la data sotto l'importo. Dove non ha niente da dire, vuota. */}
                  {(() => {
                    const celle: Record<string, React.ReactNode> = {
                      data: format(new Date(r.righe[0].entry_date), "dd/MM/yyyy", { locale: dateFnsCampo() }),
                      categoria: <Badge variant="secondary" className="text-xs">{t("Diviso")}</Badge>,
                      descrizione: <button type="button" aria-expanded={gruppiAperti.has(r.g)} className="block max-w-[24rem] truncate text-left font-medium hover:underline"
                        onClick={(ev) => { ev.stopPropagation(); alternaGruppo(r.g); }}>
                        {gruppiAperti.has(r.g) ? "▾" : "▸"} {r.righe[0].prima_nota_gruppi?.descrizione ?? t("Movimento diviso")} · {r.righe.length} {t("quote")}
                      </button>,
                      importo: <span className={`font-mono ${totaleGruppo(r.righe) >= 0 ? "text-green-700" : "text-destructive"}`}>
                        {totaleGruppo(r.righe) >= 0 ? "+" : "−"}{formatCurrency(Math.abs(totaleGruppo(r.righe)))}
                      </span>,
                    };
                    return colonnePrimaNota.colonne.map(c => <td key={c.chiave}
                      className={`p-3 ${PRIMA_NOTA_A_DESTRA.has(c.chiave) ? "text-right" : ""}`}>{celle[c.chiave] ?? null}</td>);
                  })()}
                  <td className="p-3" />
                </tr>
              ) : [r.e].map((e) => (
                <tr key={e.id} className="cursor-pointer border-b hover:bg-muted/40 data-[selected=true]:bg-primary/5" data-selected={selezione.ids.has(e.id)}
                  onClick={event => {
                    const target = event.target;
                    if (target instanceof Element && event.currentTarget.contains(target) && !target.closest("button, a, input")) {
                      setDettaglioId(e.id);
                    }
                  }}>
                  <td className="p-3" onClick={event => event.stopPropagation()}>{puoRegistrare && ledgerAccess.remove && <Checkbox aria-label={t("Seleziona {description}", { description: String(e.description ?? "") })} checked={selezione.ids.has(e.id)} disabled={removeMany.isPending} onCheckedChange={() => selezione.alterna(e.id)} />}</td>
                  {(() => {
                    const celle: Record<string, React.ReactNode> = {
                      data: <div className="flex items-center gap-1.5">
                      {format(new Date(e.entry_date), "dd/MM/yyyy", { locale: dateFnsCampo() })}
                    </div>,
                      categoria: <Badge variant="outline" className="text-xs">
                      {nomeCategoria(e.category, t)}
                    </Badge>,
                      descrizione: <>
                    <button type="button" aria-haspopup="dialog" className="block max-w-[24rem] truncate text-left font-medium hover:underline"
                      title={e.description} onClick={() => setDettaglioId(e.id)}>{e.description}</button>
                    {e.prima_nota_gruppi && <span className="block max-w-[24rem] truncate text-xs text-primary">{etichettaQuota(e.prima_nota_gruppi)}</span>}
                  </>,
                      importo: <span className={`flex items-center justify-end gap-1 font-mono ${e.direction === "entrata" ? "text-green-700" : "text-destructive"}`}>
                      {e.direction === "entrata"
                        ? <ArrowDownLeft className="h-3.5 w-3.5" />
                        : <ArrowUpRight className="h-3.5 w-3.5" />
                      }
                      {e.direction === "uscita" ? "-" : "+"}{formatCurrency(e.amount)}
                    </span>,
                      progressivo: <span className={`font-mono ${e.runningBalance >= 0 ? "" : "text-destructive"}`}>
                      {formatCurrency(e.runningBalance)}
                    </span>,
                      metodo: <span className="text-xs capitalize text-muted-foreground">
                    {etichettaMetodo(e.payment_method) || "—"}
                  </span>,
                      conto: e.account_label || "—",
                      origine: t(origineMovimento(e)),
                      documento: e.documenti_fiscali?.id ? (
                        <button
                          onClick={() => navigate(linkFattura(e.documenti_fiscali!.id, true))}
                          className="inline-flex items-center gap-0.5 text-xs text-primary hover:underline"
                        >
                          <FileText className="h-3 w-3" />
                          {e.documenti_fiscali.tipo === "nota_credito" ? "NC" : t("Fatt.")} #{e.documenti_fiscali.numero}
                          <ExternalLink className="h-2.5 w-2.5" />
                        </button>
                      ) : e.invoices?.invoice_number || "—",
                      commessa: e.orders?.order_code && e.order_id
                    ? <button className="text-primary hover:underline" onClick={() => navigate(`/azienda/ordini/${e.order_id}`)}>{e.orders.order_code}</button>
                    : "—",
                      fornitore: e.suppliers?.name || "—",
                      riferimento: e.reference_number || "—",
                      allegato: e.attachment_url ? <AllegatoPrimaNota url={e.attachment_url} nome={e.attachment_name} /> : "—",
                    };
                    return colonnePrimaNota.colonne.map(c => <td key={c.chiave}
                      className={`p-3 ${PRIMA_NOTA_A_DESTRA.has(c.chiave) ? "text-right" : ""}`}>{celle[c.chiave] ?? null}</td>);
                  })()}
                  <td className="p-3">
                    <div className="flex items-center justify-end gap-0.5">
                    <NotaRiga
                      nota={e.notes}

                      titolo={`${format(new Date(e.entry_date), "dd/MM/yyyy", { locale: dateFnsCampo() })} · ${e.description}`}
                      solaLettura={!puoRegistrare || !ledgerAccess.edit}
                      onSalva={(nota) => updateNotes(e.id, nota)}
                    />
                    {puoRegistrare && ledgerAccess.edit && !perchePrimaNotaNonModificabile(e) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                        aria-label={t("Modifica {description}", { description: String(e.description ?? "") })}
                        title={t("Modifica")}
                        onClick={() => setDaModificare(e)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {puoRegistrare && ledgerAccess.remove && !perchePrimaNotaNonEliminabile(e) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                        aria-label={t("Elimina movimento di prima nota")}
                        disabled={removeMany.isPending || remove.isPending}
                        onClick={() => void eliminaSingola(e)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {perchePrimaNotaNonModificabile(e) && <Button size="sm" variant="ghost" className="text-xs" title={perchePrimaNotaNonModificabile(e) ?? undefined} aria-label={t("Apri origine di {description}", { description: String(e.description ?? "") })} onClick={() => apriOrigine(e)}>{t("Apri origine")}</Button>}
                    </div>
                  </td>
                </tr>
              ))[0])}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* Pagination — mobile: solo precedente/successiva. Il contenitore c'è
          solo quando la paginazione compare (niente margine vuoto sul desktop). */}
      {!isLoading && totalCount > 25 && (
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
      {!isLoading && totalPages > 1 && (
        <div className="flex items-center justify-between md:hidden">
          <Button variant="outline" size="icon" className="size-11" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label={t("Pagina precedente")}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-xs tabular-nums text-muted-foreground">{t("{page} di {totalPages}", { page: String(page ?? ""), totalPages: String(totalPages ?? "") })}</span>
          <Button variant="outline" size="icon" className="size-11" disabled={page >= totalPages} onClick={() => setPage(page + 1)} aria-label={t("Pagina successiva")}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* Mobile: direzione, registrazioni e periodo. */}
      <PannelloFiltri
        aperto={filtriMobileAperti}
        onAperto={setFiltriMobileAperti}
        attivi={nFiltriMobile}
        onAzzera={() => { filtriUrl.impostaPiu({ verso: "", tipo: "tutte", conto: "tutti", dal: meseCorrente.da, al: meseCorrente.a }); setPage(1); }}
        risultati={isLoading ? undefined : totalCount}
      >
        <GruppoFiltri>
          <SceltaFiltro titolo={t("Conto")} valore={contoFiltro} scelte={contiFiltro}
            onScegli={v => { setContoFiltro(v); setPage(1); }} />
          <DettaglioFiltri titolo={t("Periodo")} riepilogo={periodoLabel}>
            <SceltaFiltro titolo={t("Intervallo")} valore={periodoScelto}
              scelte={[
                ...periodiRapidi,
                ...(periodoScelto === "altro" ? [{ value: "altro", label: t("Personalizzato") }] : []),
              ]}
              onScegli={v => {
                const periodo = periodiRapidi.find(p => p.value === v);
                if (periodo) {
                  setFromDate(periodo.da);
                  setToDate(periodo.a);
                  setPage(1);
                }
              }} />
            <DateFiltro dal={fromDate} al={toDate}
              cambiaDal={v => { setFromDate(v); setPage(1); }} cambiaAl={v => { setToDate(v); setPage(1); }} />
          </DettaglioFiltri>
          <DettaglioFiltri titolo={t("Altri filtri")} riepilogo={nAltriFiltri ? String(nAltriFiltri) : undefined}>
            <SceltaFiltro titolo={t("Movimenti")} valore={direction || "all"}
              onScegli={v => { setDirection(v === "all" ? "" : v); setPage(1); }}
              scelte={[
                { value: "all", label: t("Tutti") },
                { value: "entrata", label: t("Entrate") },
                { value: "uscita", label: t("Uscite") },
              ] as const} />
            <SceltaFiltro titolo={t("Registrazioni")} valore={autoView}
              onScegli={v => { setAutoView(v); setPage(1); }}
              scelte={[
                { value: "tutte", label: t("Tutte") },
                { value: "auto", label: t("Automatiche") },
                { value: "manuali", label: t("Manuali") },
              ] as const} />
          </DettaglioFiltri>
        </GruppoFiltri>
      </PannelloFiltri>

      {/* Dialog */}
      <Dialog open={!!dettaglio} onOpenChange={open => { if (!open) setDettaglioId(null); }}>
        {dettaglio && <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("Dettaglio movimento")}</DialogTitle>
            <DialogDescription className="break-words">{dettaglio.description}</DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-between border-y py-3">
            <span>{dettaglio.direction === "entrata" ? t("Entrata") : t("Uscita")} · {format(new Date(dettaglio.entry_date), "dd/MM/yyyy")}</span>
            <strong className={dettaglio.direction === "entrata" ? "text-green-700" : "text-destructive"}>
              {dettaglio.direction === "entrata" ? "+" : "−"}{formatCurrency(dettaglio.amount)}
            </strong>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {[
              ["Categoria", nomeCategoria(dettaglio.category, t)],
              ["Origine", t(origineMovimento(dettaglio))], ["Metodo", etichettaMetodo(dettaglio.payment_method)],
              ["Conto", dettaglio.account_label], ["Fornitore", dettaglio.suppliers?.name],
              ["Riferimento", dettaglio.reference_number], ["Progressivo pagina", formatCurrency(dettaglio.runningBalance)],
              ["Documento", dettaglio.documenti_fiscali?.numero ?? dettaglio.invoices?.invoice_number],
            ].filter(([, valore]) => valore).map(([nome, valore]) =>
              <div key={nome}><dt className="text-xs text-muted-foreground">{t(String(nome))}</dt><dd className="break-words">{valore}</dd></div>)}
          </dl>
          {dettaglio.prima_nota_gruppi && <QuoteDelMovimento gruppo={dettaglio.prima_nota_gruppi} correnteId={dettaglio.id} onApri={setDettaglioId}
            apribile={id => entriesWithBalance.some(e => e.id === id)}
            puoAnnullare={puoRegistrare && ledgerAccess.reverse} onAnnullato={() => setDettaglioId(null)} />}
          {dettaglio.notes && <div><p className="text-xs text-muted-foreground">{t("Note")}</p><p className="whitespace-pre-wrap break-words text-sm">{dettaglio.notes}</p></div>}
          <div className="space-y-3 border-y py-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">{t("Commessa o macrocommessa")}</p>
              {dettaglio.order_id
                ? <Button variant="link" className="h-auto p-0" onClick={() => navigate(`/azienda/ordini/${dettaglio.order_id}`)}>{dettaglio.orders?.order_code || t("Apri commessa")}</Button>
                : <p>{t("Nessuna commessa collegata")}</p>}
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t("Allegato del movimento")}</p>
              {dettaglio.attachment_url
                ? <AnteprimaAllegato key={dettaglio.attachment_url} url={dettaglio.attachment_url} nome={dettaglio.attachment_name} />
                : <p>{t("Nessun allegato")}</p>}
            </div>
            {perchePrimaNotaNonModificabile(dettaglio) && <p className="text-xs text-muted-foreground">{t("Per correggere importo e data, apri la registrazione di origine.")}</p>}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 max-md:[&>button]:min-h-11">
            {vistaCompatta && !tabella && <NotaRiga  nota={dettaglio.notes} titolo={dettaglio.description}
              solaLettura={!puoRegistrare || !ledgerAccess.edit} onSalva={(nota) => updateNotes(dettaglio.id, nota)} />}
            {puoRegistrare && ledgerAccess.remove && !perchePrimaNotaNonEliminabile(dettaglio) && <Button variant="destructive" disabled={remove.isPending || removeMany.isPending} onClick={() => void eliminaSingola(dettaglio)}>{t("Elimina registrazione")}</Button>}
            {puoRegistrare && ledgerAccess.reverse && <StornaPagamentiCosto righe={[dettaglio]} onFatto={() => setDettaglioId(null)} />}
            {perchePrimaNotaNonModificabile(dettaglio) && <Button variant="outline" onClick={() => apriOrigine(dettaglio)}>{t("Apri origine")}</Button>}
            {dettaglio.documenti_fiscali?.id && <Button variant="outline" onClick={() => navigate(linkFattura(dettaglio.documenti_fiscali!.id, true))}>{t("Apri documento")}</Button>}
            {puoRegistrare && ledgerAccess.edit && (perchePrimaNotaNonModificabile(dettaglio) ? <ModificaCollegamentiMovimento key={dettaglio.id} movimento={dettaglio} /> : <Button onClick={() => { setModificaDalDettaglio(true); setDaModificare(dettaglio); setDettaglioId(null); }}>{t("Modifica movimento e collegamenti")}</Button>)}
          </div>
        </DialogContent>}
      </Dialog>
      <NewEntryDialog
        scopedAuthorization={ledgerAccess.scoped}
        open={newOpen && puoRegistrare && ledgerAccess.create}
        onOpenChange={setNewOpen}
        onConfirm={(_p, richiesta) => {
          if (!richiesta) throw new Error("Richiesta di registrazione mancante");
          return create.mutateAsync(richiesta);
        }}
        isPending={create.isPending}
      />
      <NewEntryDialog
        open={!!daModificare && puoRegistrare && ledgerAccess.edit}
        entry={daModificare}
        mostraAllegato={modificaDalDettaglio}
        onOpenChange={(v) => { if (!v) { if (modificaDalDettaglio) setDettaglioId(daModificare?.id ?? null); setModificaDalDettaglio(false); setDaModificare(null); } }}
        onConfirm={(dati) => daModificare && update.mutate({ id: daModificare.id, dati, prima: daModificare }, { onSuccess: () => { if (modificaDalDettaglio) setDettaglioId(daModificare.id); setModificaDalDettaglio(false); setDaModificare(null); } })}
        isPending={update.isPending}
      />
    </div>
  );
}

export default function PrimaNota() {
  const t = useT();
  return (
    <ErrorBoundary title={t("Errore nella prima nota")}>
      <PrimaNotaInner />
    </ErrorBoundary>
  );
}

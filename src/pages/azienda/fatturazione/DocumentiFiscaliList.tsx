import { pilotaEstere } from "@/lib/fatturazione/estere";
import { gestiRiga } from "@/lib/nuovaScheda";
import { usePaymentsAuthorization } from "@/hooks/usePaymentsAuthorization";
import { useContiDocumenti } from "@/hooks/useContiDocumenti";
import { ContoDocumentoCella } from "@/components/fatturazione/ContoDocumentoCella";
import { StatoSaldoDocumento } from "@/components/fatturazione/StatoSaldoDocumento";
import { importataSaldoDaVerificare } from "@/lib/fatturazione/saldoDocumento";
import { FatturaDaDdtDialog } from "@/components/fatturazione/FatturaDaDdtDialog";
import { BOTTONE_SECONDARIO, BOTTONE_NUOVO, MenuAltre } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO, FiltriTablet } from "@/components/orders/BarraElenco";
import { AccantoPagina, ComandiPagina, PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";
import { SoloDaTabletOComputer } from "@/components/shared/SoloDaTabletOComputer";
import { useContabilitaGeneraleAttiva } from "@/components/contabilita/ContabilitaInCasa";

import { nomeCliente } from "@/lib/fatturazione/clienteSnapshot";
import { CelleEmesse, IntestazioniEmesse, SceltaColonneEmesse, STICKY_SELEZIONE, useColonneEmesse } from "@/components/fatturazione/ColonneFattureEmesse";
import { InviiEmailDocumenti } from "@/components/fatturazione/StoricoEmailDocumento";
import { FILTRI_EMESSE_VUOTI, FiltriEmesseAttivi, FiltriFattureEmesse, type FiltriEmesse } from "@/components/fatturazione/FiltriFattureEmesse";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { useState, useMemo, useCallback, useEffect } from "react";
import { documentoDaConservare } from "@/lib/fatturazione/conservazione";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { useDocumentiFiscali, useDeleteDocumento, useUpdateDocumento, useRipristinaDocumento, rileggiDocumentoFiscale } from "@/hooks/useDocumentiFiscali";
import { preparaCopiaDocumento, siPuoDuplicare, tipoDellaCopia } from "@/lib/fatturazione/duplicaDocumento";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { Checkbox } from "@/components/ui/checkbox";
import { useLeggiAnagraficaAzienda } from "@/hooks/useAnagraficaAzienda";
import { mesiVuoti, useMonthlyTimeline } from "@/hooks/billing/useMonthlyTimeline";
import { TIPI_FATTURATO } from "@/lib/fatturazione/registroVendite";
import { useDocumentCounts } from "@/hooks/billing/useDocumentCounts";
import { downloadNativePDF } from "@/lib/fatturazione/generatePDF";
import { useShipmentDDTPDF } from "@/hooks/useShipmentDDTPDF";
import { zipOriginaliSdi, scaricaXmlFattura } from "@/lib/fatturazione/scaricaXml";
import { siPuoRipristinare } from "@/lib/fatturazione/cestino";
import { creaNotaCredito } from "@/lib/fatturazione/noteCredito";
import { creaNotaCreditoDaImportata } from "@/lib/fatturazione/notaCreditoImportata";
import { periodoElencoFatture } from "@/lib/fatturazione/periodoFiltro";
import { useFiltriUrl } from "@/hooks/useFiltriUrl";
import { useRicercaUrl } from "@/hooks/useRicercaUrl";
import { documentoEliminabile, emessaMaiUscita } from "@/lib/fatturazione/correggibile";
import { ConvertiInFatturaDialog } from "@/components/fatturazione/ConvertiInFatturaDialog";
import { convertiProformaInFattura } from "@/lib/fatturazione/proforma";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { MonthlyTimeline } from "@/components/fatturazione/MonthlyTimeline";
import { RiepilogoFatture } from "@/components/fatturazione/RiepilogoFatture";
import { CompletezzaFatture } from "@/components/fatturazione/CompletezzaFatture";
import { useEmesseSenzaIncasso } from "@/components/fatturazione/EmesseSenzaIncasso";
import { FaseSdiBadge } from "@/components/fatturazione/FaseSdiBadge";
import { SegnaPagataDialog } from "@/components/fatturazione/SegnaPagataDialog";
import { IncassiFatturaDialog } from "@/components/fatturazione/IncassiFattura";
import { residuoDaIncassare } from "@/lib/fatturazione/incassi";
import { TIPI_PAGABILI, TIPI_STORNABILI } from "@/lib/fatturazione/fattureIncassabili";
import { faseSdi } from "@/lib/fatturazione/sdiCassetto";
import { getScadenzaInfo, STATI_FILTRO_DOCUMENTI, TIPI_ELENCO_FATTURE } from "@/lib/fatturazione/filtriDocumenti";
import { DocumentiFooter } from "@/components/fatturazione/DocumentiFooter";
import { Button } from "@/components/ui/button";
import { CollegaEmessaDialog } from "@/components/fatturazione/CollegaEmessaDialog";
import { usePermissions } from "@/hooks/usePermissions";
import { useBillingAuthorization } from "@/hooks/useBillingAuthorization";
import { useAuth } from "@/contexts/AuthContext";
import { AbbinaFattureCommesseDialog } from "@/components/fatture/AbbinaFattureCommesseDialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Plus, MoreHorizontal, Search, X, Loader2, ChevronLeft, ChevronRight,
  Download, Eye, Pencil, Copy, CreditCard, Trash2, FileWarning, FileText, ReceiptText,
  AlertCircle, CheckCircle2, Clock, Truck, RotateCcw, FileSpreadsheet,
  BarChart3, Settings2, BookUser, Wallet, Archive, Calculator, ShieldCheck,
  Link2, Landmark, MailCheck, type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useDebounce } from "@/hooks/useDebounce";
import { exportToXLSX, type CsvColumn } from "@/lib/csvExport";
import type { DocumentoFiscale, TipoDocumento, StatoDocumento } from "@/types/fatturazione";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import AnagraficheList from "./AnagraficheList";
import RegistroIncassi from "./RegistroIncassi";
import CassettoSDI from "./CassettoSDI";
import FiscalWorkspace from "@/components/fatturazione/FiscalWorkspace";
import { useBillingMode } from "@/contexts/BillingModeContext";
import { GestionaleEsternoAzioni, ImportInCorsoBanner, SegnaIncassateImportateDialog, SegnaPagataImportataDialog, importataPagabile, ncImportataDisponibile, useIntegrazioneFatture } from "@/components/fatturazione/GestionaleEsterno";
import { RiportaDaIncassareDialog, siRiportaDaIncassare } from "@/components/fatturazione/RiportaDaIncassare";
import { CassettoSdiEsterno, RegistroIncassiImportate } from "@/components/fatturazione/HubEsterno";

import { useIsMobile } from "@/hooks/use-mobile";
import { CercaConFiltri, DettaglioFiltri, GruppoFiltri, PannelloFiltri, SceltaFiltro } from "@/components/mobile/FiltriMobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
const PER_PAGE = 25;

// Mobile: Fatture, Incassi e Fiscalità; le altre schede restano al desktop.

type BillingHubTab = "fatture" | "rubrica" | "incassi" | "sdi" | "fiscalita";

const HUB_TABS: {
  id: BillingHubTab;
  label: string;
  description: string;
  icon: LucideIcon;
}[] = [
  { id: "fatture", label: "Fatture", description: "Emissione, DDT, proforma e note", icon: FileText },
  { id: "rubrica", label: "Clienti fiscali", description: "Clienti, fornitori e riconciliazione", icon: BookUser },
  { id: "incassi", label: "Registro incassi", description: "Pagamenti, residui e scadenze", icon: Wallet },
  { id: "sdi", label: "Cassetto SDI", description: "Invii, ricevute e scarti", icon: Archive },
  { id: "fiscalita", label: "Fiscalità", description: "IVA, F24, ritenute e conservazione", icon: Calculator },
];

/** Schede che dal telefono non compaiono: si usano da tablet o computer. */
const SOLO_DA_TABLET = new Set<BillingHubTab>(["incassi", "fiscalita"]);

// ─── Tab config ───────────────────────────────────────────
const TIPO_TABS: {
  id: string;
  label: string;
  tipos: TipoDocumento[] | null;
  icon: React.ElementType;
  countKey: string;
  tabColor?: string;
  emptyTitle: string;
  emptyDescription: string;
}[] = [
  { id: "fattura", label: "Fatture", tipos: TIPI_ELENCO_FATTURE, icon: FileText, countKey: "fatture", emptyTitle: "Nessuna fattura trovata", emptyDescription: "Qui emetti le fatture, le invii allo SdI e segui chi ha pagato." },
  { id: "proforma", label: "Pro forma", tipos: ["proforma"], icon: Clock, countKey: "proforma", emptyTitle: "Nessun proforma trovato", emptyDescription: "Crea un proforma da inviare al cliente prima della fattura definitiva." },
  { id: "nota_credito", label: "Note di Credito", tipos: ["nota_credito"], icon: FileWarning, countKey: "nota_credito", emptyTitle: "Nessuna nota di credito", emptyDescription: "Le note di credito emesse per stornare fatture appariranno qui." },
  { id: "ddt", label: "DDT", tipos: ["ddt"], icon: Truck, countKey: "ddt", emptyTitle: "Nessun DDT trovato", emptyDescription: "I documenti di trasporto emessi appariranno qui." },
  { id: "annullate", label: "Cestino", tipos: null, icon: Trash2, countKey: "cestinati", tabColor: "text-destructive", emptyTitle: "Il cestino è vuoto", emptyDescription: "I documenti eliminati appariranno qui. Dopo 14 giorni vengono cancellati definitivamente." },
];

const NC_ALLOWED: StatoDocumento[] = ["emessa", "consegnata", "inviata_sdi", "accettata", "pagata", "parzialmente_pagata"];
const PAGABILE: StatoDocumento[] = ["emessa", "inviata_sdi", "consegnata", "accettata", "scaduta", "parzialmente_pagata"];

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Operazione non riuscita";
}

function isDocumentoPagabile(doc: DocumentoFiscale) {
  return TIPI_PAGABILI.includes(doc.tipo) && PAGABILE.includes(doc.stato) && residuoDaIncassare(doc) > 0;
}

/** Ha (o può avere) incassi da vedere, annullare o abbinare al bonifico. */
function haIncassi(doc: DocumentoFiscale) {
  return TIPI_PAGABILI.includes(doc.tipo) && (PAGABILE.includes(doc.stato) || doc.stato === "pagata");
}

function isDocumentoEliminabile(doc: DocumentoFiscale) {
  // Bozza, già annullata, o emessa mai uscita di qui (26/11/2026): vedi correggibile.ts.
  return documentoEliminabile(doc);
}

function DocumentiFiscaliHub() {
  const t = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab") as BillingHubTab | null;
  const activeHubTab = HUB_TABS.find(({ id }) => id === requestedTab)?.id ?? "fatture";

  const handleHubTabChange = (tab: BillingHubTab) => {
    const next = new URLSearchParams(searchParams);
    if (tab === "fatture") {
      next.delete("tab");
    } else {
      next.set("tab", tab);
      next.delete("tipo");
    }
    setSearchParams(next, { replace: false });
  };

  // Chi fattura con un altro programma vede le stesse schede: dove il dato nativo
  // non c'è (incassi, invii SDI) la scheda legge le fatture importate o lo dice.
  const esterna = useBillingMode({ facoltativo: true })?.isExternal ?? false;
  const telefonoHub = useIsMobile(640);

  // Con la contabilità generale l'IVA sta là (24/11/2026): qui Fiscalità tiene ritenute di garanzia e archivio.
  const { attiva: generale } = useContabilitaGeneraleAttiva();
  // Telefono (decisione del founder, 23/11/2026): Registro incassi e Fiscalità non compaiono.
  const sezioni = HUB_TABS.filter(({ id }) => !telefonoHub || !SOLO_DA_TABLET.has(id));

  return (
    <PaginaAzienda
      titolo={t("Fatturazione")}
      icona={ReceiptText}
      schede={{
        label: t("Sezioni documenti"),
        voci: sezioni.map(({ id, label, icon, description }) => ({
          id, icon, label: t(label), title: t(generale && id === "fiscalita" ? "Ritenute di garanzia e archivio" : description),
        })),
        scelta: activeHubTab,
        onCambia: (id) => handleHubTabChange(id as BillingHubTab),
      }}
    >
    <TabsContent key={activeHubTab} value={activeHubTab} className="mt-0 space-y-3">
      {activeHubTab === "fatture" && <DocumentiFiscaliListInner />}
      {activeHubTab === "rubrica" && <AnagraficheList embedded />}
      {/* Chi fattura qui vede il registro nativo e, sotto, lo storico delle
          importate: il giorno del passaggio di incassi nativi non ce n'è
          nessuno. Chi non ha importate non vede la seconda sezione. */}
      {telefonoHub && SOLO_DA_TABLET.has(activeHubTab) ? (
        <SoloDaTabletOComputer titolo={t(HUB_TABS.find(({ id }) => id === activeHubTab)?.label ?? "Documenti")}
          dove={<>{t("la trovi in")} <strong>{t("Fatture")}</strong>{t(", nelle schede in alto.")}</>}
          indietro={{ url: "/azienda/documenti", etichetta: t("Torna alle fatture") }}><></></SoloDaTabletOComputer>
      ) : <>
      {activeHubTab === "incassi" && (esterna ? <RegistroIncassiImportate /> : (
        <><RegistroIncassi embedded /><RegistroIncassiImportate soloSeCeNe /></>
      ))}
      {activeHubTab === "sdi" && (esterna ? <CassettoSdiEsterno /> : <CassettoSDI embedded />)}
      {activeHubTab === "fiscalita" && <FiscalWorkspace embedded />}
      </>}
    </TabsContent>
    </PaginaAzienda>
  );
}

// ─── Inner Component ──────────────────────────────────────
function DocumentiFiscaliListInner() {
  const tr = useT();
  const isMobile = useIsMobile();
  // Le schede solo da telefono: dal tablet in su c'è la tabella con le sue colonne (24/12/2026).
  const soloVistaCompatta = "md:hidden";
  const soloTabella = "max-md:hidden";
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTipo = searchParams.get("tipo");
  const isCommercialistaMode = searchParams.get("commercialistaMode") === "1";
  const activeTab = TIPO_TABS.some((tab) => tab.id === requestedTipo) ? requestedTipo! : "fattura";
  const ddtPdf = useShipmentDDTPDF();

  // Fatture importate dal gestionale esterno che non sanno a quale cantiere
  // appartengono: finché non lo sanno, la commessa non sa quanto ha incassato.
  const { effectiveCompany, user } = useAuth();
  const permissions=usePermissions();
  const payments=usePaymentsAuthorization();
  const billing=useBillingAuthorization(true);
  const allowedFiscal=(cap:"create"|"edit"|"credit"|"remove"|"export",doc:DocumentoFiscale)=>!billing.scoped||doc.tipo==="ddt"||billing[cap];
  const [collegaTarget,setCollegaTarget]=useState<DocumentoFiscale|null>(null);
  const sceltaColonne = useColonneEmesse(effectiveCompany?.id, user?.id);
  const [riquadroTabella, setRiquadroTabella] = useState<HTMLDivElement | null>(null);
  // Il pannello dei filtri sta nell'indirizzo e si ricorda (26/11/2026). «cerca», «stato» e
  // «pagina» ce li scrive già la pagina per conto suo: qui si chiede solo che vengano
  // ricordati insieme agli altri, se no tornando all'elenco si riparte da una ricerca
  // diversa. I due interruttori diventano "1"/"0": nell'indirizzo ci vanno solo stringhe.
  const filtriUrl = useFiltriUrl("emesse", {
    sdi: "all", incasso: "all", cliente: "", commessa: "", dal: "", al: "",
    note: "0", allegati: "0", anno: "", mese: "", ordina: "progressivo", cerca: "",
  // Il cestino si ricorda ma non si ripristina (26/11/2026): chi apre i documenti eliminati ci
  // resta dentro, e da lì in poi l'elenco si riapriva sempre sul Cestino — anche dopo essere
  // usciti e rientrati, perché la memoria è della scheda del browser. Impresa Vulcano ha
  // segnalato «le fatture non ancora inviate a SDI non ci sono più»: erano tutte al loro posto.
  }, ["stato", "pagina", "tab", "tipo"], { tipo: ["annullate"] });
  const filtriEmesse: FiltriEmesse = useMemo(() => ({
    sdi: filtriUrl.valori.sdi, incasso: filtriUrl.valori.incasso,
    cliente: filtriUrl.valori.cliente, commessa: filtriUrl.valori.commessa,
    dal: filtriUrl.valori.dal, al: filtriUrl.valori.al,
    conNote: filtriUrl.valori.note === "1", conAllegati: filtriUrl.valori.allegati === "1",
  }), [filtriUrl.valori]);
  const clienteFiltro = useDebounce(filtriEmesse.cliente, 300);
  const commessaFiltro = useDebounce(filtriEmesse.commessa, 300);
  const ordinamento = filtriUrl.valori.ordina as "progressivo" | "data";
  const setOrdinamento = (v: "progressivo" | "data") => filtriUrl.imposta("ordina", v);
  const [abbinaAperto, setAbbinaAperto] = useState(false);

  // Chi fattura con un altro programma: vede anche le importate, non crea documenti.
  const esterna = useBillingMode({ facoltativo: true })?.isExternal ?? false;
  const puoOperare = !esterna && !isCommercialistaMode;
  // Null = letto, e nessun programma collegato: finché non si sa, non si chiede di collegarlo.
  const daCollegare = useIntegrazioneFatture(esterna ? effectiveCompany?.id : null).data === null;
  const puoCreare = puoOperare && (!billing.scoped||billing.create||billing.credit);
  const puoFatturareDdt = puoOperare && (!billing.scoped?permissions.canViewBilling:billing.create) && !permissions.solaLettura
    && (!billing.scoped||permissions.canViewBilling||permissions.canViewWarehouse||permissions.canEditOrders);
  const elencoEmesse = activeTab === "fattura";
  const isTrash = activeTab === "annullate";
  const statiFiltro = elencoEmesse
    ? [{ value: "all", label: tr("Tutti i documenti") }, { value: "bozza", label: tr("Bozza") }, { value: "emessa", label: tr("Emessi") }, { value: "annullata", label: tr("Annullati") }, { value: "stornata", label: tr("Stornati") }]
    : esterna
    ? STATI_FILTRO_DOCUMENTI.filter((o) => o.value !== "bozza" && !o.value.startsWith("sdi:"))
    : STATI_FILTRO_DOCUMENTI;
  const statoRichiesto = searchParams.get("stato");
  const statoFilter = !isTrash && statiFiltro.some((stato) => stato.value === statoRichiesto)
    ? statoRichiesto!
    : "all";
  const soloBozzeFatture = elencoEmesse && !esterna && statoFilter === "bozza";
  const setStatoFilter = (stato: string, azzeraRicerca = false) => {
    const params = new URLSearchParams(searchParams);
    if (stato === "all") params.delete("stato");
    else params.set("stato", stato);
    if (azzeraRicerca) params.delete("cerca");
    params.delete("pagina");
    setSearchParams(params, { replace: true });
  };

  const [incassoImportata, setIncassoImportata] = useState<DocumentoFiscale | null>(null);
  const [daRiaprire, setDaRiaprire] = useState<DocumentoFiscale | null>(null);
  // Le importate hanno il loro dettaglio, con la stessa impaginazione e senza azioni che creano.
  const indirizzoDocumento = (doc: DocumentoFiscale) => doc.origine === "importata" ? `/azienda/documenti/importata/${doc.id}`
    : soloBozzeFatture && doc.stato === "bozza" && puoCreare ? `/azienda/documenti/${doc.id}` : `/azienda/documenti/${doc.id}/dettaglio`;
  const apriDocumento = (doc: DocumentoFiscale) => navigate(indirizzoDocumento(doc));

  const { meseAttivo: selectedMonth, annoEmesse: timelineYear } = periodoElencoFatture(
    { ...filtriUrl.valori, dal: elencoEmesse ? filtriEmesse.dal : "", al: elencoEmesse ? filtriEmesse.al : "" },
    String(new Date().getFullYear()),
  );
  // «?cerca=» arriva da Clienti fiscali: le fatture di quel cliente. Il campo segue
  // l'indirizzo nei due versi (01/12/2026): prima era inizializzato una volta sola al
  // montaggio, e la ricerca che la memoria dell'elenco rimetteva nell'indirizzo subito
  // dopo non si vedeva nel campo né filtrava niente — «sulle emesse non si salva».
  const { testo: searchRaw, scriviTesto: setSearchRaw, fermo: search } = useRicercaUrl(
    filtriUrl.valori.cerca,
    (testo) => filtriUrl.imposta("cerca", testo),
  );
  // «?pagina=» (da 1): con la ricerca, è ciò che riporta ai risultati chi apre
  // una fattura e torna indietro. Prima stava solo in memoria e si perdeva.
  // La pagina è quella dell'indirizzo, non una copia: prima era letta una volta sola al
  // montaggio, e chi tornava all'elenco riapriva la pagina 1 di una ricerca che stava a
  // pagina 3. Chi la cambia scrive l'indirizzo, e i filtri la tolgono da sé.
  const page = Math.max(0, (Number(searchParams.get("pagina")) || 1) - 1);
  const vaiAPagina = (n: number) => {
    const attesa = n > 0 ? String(n + 1) : null;
    if (searchParams.get("pagina") === attesa) return;
    setSearchParams((attuali) => {
      const prossimi = new URLSearchParams(attuali);
      if (attesa) prossimi.set("pagina", attesa); else prossimi.delete("pagina");
      return prossimi;
    }, { replace: true });
  };
  const [deleteTarget, setDeleteTarget] = useState<DocumentoFiscale | null>(null);
  const [daConvertire, setDaConvertire] = useState<DocumentoFiscale | null>(null);
  const converti = async (doc: DocumentoFiscale) => {
    try {
      const fattura = await convertiProformaInFattura(doc.id,billing.scoped);
      toast.success(tr("Convertito in fattura"), { description: tr("È una bozza: prende il numero quando la emetti.") });
      navigate(`/azienda/documenti/${fattura.id}/dettaglio`);
    } catch (e: unknown) {
      toast.error(tr(getErrorMessage(e)));
    }
  };
  const [payTarget, setPayTarget] = useState<DocumentoFiscale | null>(null);
  // «Incassi e banca» dal menu della riga: l'id, così la finestra segue la fattura aggiornata.
  const [incassiId, setIncassiId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkPayOpen, setBulkPayOpen] = useState(false);
  const [ddtDaFatturare, setDdtDaFatturare] = useState<string[] | null>(null);
  // Mobile: tipo di documento e stato in un pannello dal basso.
  const [filtriMobileAperti, setFiltriMobileAperti] = useState(false);

  const { isScopriPlan } = useSubscriptionLimits({ includeUsageCounts: false });
  const leggiAnagrafica = useLeggiAnagraficaAzienda();
  const deleteMutation = useDeleteDocumento();
  const updateMutation = useUpdateDocumento();
  const ripristina = useRipristinaDocumento();

  // Current tab config
  const currentTab = TIPO_TABS.find((t) => t.id === activeTab) ?? TIPO_TABS[0];
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  /** `anche` finisce nella stessa scrittura dell'indirizzo: vedi `azzeraCon` nel hook. */
  const azzeraFiltriElenco = (anche?: Record<string, string>) => {
    setSearchRaw("");
    filtriUrl.azzeraCon({ cerca: "", anno: String(timelineYear), ...anche });
    clearSelection();
  };

  const handleTabChange = (tabId: string) => {
    // Tipo e azzeramento devono arrivare insieme: una seconda navigazione
    // ripartirebbe dall'indirizzo precedente e annullerebbe il cambio scheda.
    azzeraFiltriElenco({ stato: "", tipo: tabId === "fattura" ? "" : tabId });
  };

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  // toggleSelectAll is defined after docs

  // Build filters for useDocumentiFiscali
  const tipoFilter = isTrash ? undefined : currentTab.tipos ?? undefined;
  const statoFilterArr = useMemo(
    () => isTrash
      ? undefined // Cestino uses showDeleted flag instead
      : !["all", "emessa", "scaduta"].includes(statoFilter) && !statoFilter.startsWith("sdi:")
        ? ([statoFilter] as StatoDocumento[])
        : undefined,
    [isTrash, statoFilter]
  );
  // «Da inviare SDI», «In elaborazione», «Scartate»: la fase verso lo SDI, che
  // non sta nella colonna stato (lì c'è anche l'incasso).
  const sdiFilter = !isTrash && statoFilter.startsWith("sdi:")
    ? (statoFilter.slice(4) as "da_inviare" | "in_elaborazione" | "scartata")
    : undefined;

  // L'anno della striscia filtra anche l'elenco (18/12/2026). Prima cambiava solo i numeri in
  // alto: con «2025» scelto la testata diceva «255 fatture, da incassare 0 €» e sotto restavano
  // le fatture del 2026. Non vale mentre si cerca (una fattura si cerca in tutti gli anni).
  // Le code di lavoro — bozze, invii allo SDI, scadute e da incassare — sull'anno in corso
  // restano intere: l'arretrato dell'anno prima non deve sparire a Capodanno, e i collegamenti
  // «fatture scadute» delle altre pagine arrivano qui. Scegliendo un altro anno si vede quello.
  const periodoEmesse = elencoEmesse && !!(filtriEmesse.dal || filtriEmesse.al);
  const codaDiLavoro = statoFilter.startsWith("sdi:") || statoFilter === "bozza" || statoFilter === "scaduta"
    || (elencoEmesse && (["da_inviare", "invio_in_corso", "in_elaborazione", "scartata"].includes(filtriEmesse.sdi)
      || ["da_incassare", "parziale", "scaduta"].includes(filtriEmesse.incasso)));
  // Sul telefono la striscia non c'è e l'anno non si può cambiare: lì l'elenco resta intero.
  const annoSullElenco = !isMobile && !isTrash && !soloBozzeFatture && !periodoEmesse && !selectedMonth && !searchRaw
    && (!codaDiLavoro || timelineYear !== new Date().getFullYear());
  // Month → date range
  const dataDa = periodoEmesse ? filtriEmesse.dal || undefined : selectedMonth ? `${selectedMonth}-01` : annoSullElenco ? `${timelineYear}-01-01` : undefined;
  const dataA = periodoEmesse ? filtriEmesse.al || undefined : selectedMonth
    ? (() => {
        const [y, m] = selectedMonth.split("-").map(Number);
        const last = new Date(y, m, 0).getDate();
        return `${selectedMonth}-${String(last).padStart(2, "0")}`;
      })()
    : annoSullElenco ? `${timelineYear}-12-31` : undefined;

  const filters = {
      tipo: tipoFilter,
      stato: statoFilterArr,
      emessi: !isTrash && statoFilter === "emessa",
      scaduta: !isTrash && statoFilter === "scaduta",
      search: searchRaw ? search || undefined : undefined,
      data_da: dataDa,
      data_a: dataA,
      page,
      perPage: PER_PAGE,
      showDeleted: isTrash,
      ordinamento: soloBozzeFatture ? "aggiornamento" as const : elencoEmesse ? ordinamento : activeTab === "nota_credito" ? "progressivo" as const : "data" as const,
      sdi: elencoEmesse && filtriEmesse.sdi !== "all" ? filtriEmesse.sdi : sdiFilter,
      incasso: elencoEmesse && filtriEmesse.incasso !== "all" ? filtriEmesse.incasso : undefined,
      cliente: elencoEmesse ? clienteFiltro : undefined,
      commessa: elencoEmesse ? commessaFiltro : undefined,
      conNote: elencoEmesse && filtriEmesse.conNote,
      conAllegati: elencoEmesse && filtriEmesse.conAllegati,
      // Le importate si leggono sempre, non solo per chi fattura con un altro
      // programma: chi passa a fatturare qui ha lo storico in `invoices` e
      // nessun documento nativo, e l'elenco gli risultava vuoto il giorno del
      // passaggio (Impresa Vulcano: 481 documenti per 7 milioni, zero nativi).
      // Chi è sempre stato nativo non ha importate, quindi non cambia niente.
      conImportate: true,
  };

  // Le fatture native hanno dettagli costosi per ogni riga. Per un solo mese
  // o con gestionale esterno il secondo viaggio in rete costa più del risparmio.
  const paginaPrimaDeiDettagli = elencoEmesse && !esterna && !selectedMonth && !periodoEmesse &&
    !soloBozzeFatture && !statoFilterArr && !filters.sdi && !clienteFiltro;
  const { data, isLoading, isError, isFetching, refetch } = useDocumentiFiscali(filters, paginaPrimaDeiDettagli);
  const [slowLoadingKey, setSlowLoadingKey] = useState<string | null>(null);
  const loadingKey = JSON.stringify([activeTab, page, search, selectedMonth, statoFilter]);
  const showSlowLoading = isLoading && slowLoadingKey === loadingKey;
  const { data: counts } = useDocumentCounts(!isMobile);
  // Nella scheda «Fatture» i numeri sono il fatturato, come nel Report: solo i documenti di
  // vendita, al netto delle note di credito (28/12/2026). L'elenco sotto resta com'è.
  const numeriDiFatturato = currentTab.id === "fattura";
  const tipiNumeri = numeriDiFatturato ? TIPI_FATTURATO : currentTab.tipos;
  const { data: timelineMonths, isPending: caricaTimeline } = useMonthlyTimeline(tipiNumeri, timelineYear, {
    alNettoDelleNote: numeriDiFatturato,
    enabled: !isTrash && !soloBozzeFatture && (!isMobile || elencoEmesse),
  });
  // La striscia dei mesi e i sei numeri si disegnano subito, coi dodici mesi
  // vuoti: prima aspettavano i numeri e comparivano a mezzo secondo dalla
  // pagina, spingendo giù l'elenco (23/11/2026).
  const mesiStriscia = useMemo(() => timelineMonths ?? mesiVuoti(timelineYear), [timelineMonths, timelineYear]);
  const strisciaVisibile = !isMobile && !isTrash && !soloBozzeFatture;
  // L'anno prima serve solo alla variazione dei numeri veloci, e solo da tablet in su.
  const { data: timelineMonthsPrima } = useMonthlyTimeline(tipiNumeri, timelineYear - 1, {
    alNettoDelleNote: numeriDiFatturato,
    enabled: !isTrash && !soloBozzeFatture && activeTab === "fattura" && !isMobile,
  });

  useEffect(() => {
    if (!isLoading) return;
    const timer = window.setTimeout(() => setSlowLoadingKey(loadingKey), 3500);
    return () => window.clearTimeout(timer);
  }, [isLoading, loadingKey]);

  const docs = useMemo(() => data?.documenti ?? [], [data?.documenti]);
  const contiDocumenti = useContiDocumenti(effectiveCompany?.id, { emesse: docs.map(d => d.id) }, !isMobile && elencoEmesse && sceltaColonne.colonne.includes("conto"));
  const total = data?.total ?? 0;
  const totalPages = Math.ceil(total / PER_PAGE);

  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => {
      if (prev.size === docs.length && docs.length > 0) return new Set();
      return new Set(docs.map((d) => d.id));
    });
  }, [docs]);

  // ── Bulk actions ──────────────────────────────────────
  const selectedDocs = useMemo(() => docs.filter((d) => selectedIds.has(d.id)), [docs, selectedIds]);
  const allSelected = docs.length > 0 && selectedDocs.length === docs.length;
  const someSelected = selectedDocs.length > 0;

  const handleBulkExport = () => {
    if(selectedDocs.some(d=>!allowedFiscal("export",d)))return;
    const columns: CsvColumn[] = [
      { key: "numero", label: "Numero" },
      { key: "tipo", label: "Tipo" },
      { key: "data_emissione", label: "Data" },
      { key: "cliente", label: "Cliente" },
      { key: "stato", label: "Stato" },
      { key: "imponibile", label: "Imponibile" },
      { key: "iva", label: "IVA" },
      { key: "totale", label: "Totale" },
    ];
    const rows = selectedDocs.map((d) => ({
      numero: d.numero,
      tipo: d.tipo,
      data_emissione: d.data_emissione,
      // Un privato non ha ragione sociale: «Nome Cognome».
      cliente: nomeCliente(d.cliente_snapshot as never),
      stato: d.stato,
      imponibile: String(d.imponibile_totale),
      iva: String(d.iva_totale),
      totale: String(d.totale_documento),
    }));
    exportToXLSX(rows, columns, `documenti_${new Date().toISOString().slice(0, 10)}.xlsx`, "Documenti");
    toast.success(tr("{n} documenti esportati", { n: rows.length }));
  };

  // Gli XML partiti allo SDI dei documenti selezionati, in uno zip (quello che chiede il
  // commercialista). Solo quelli già trasmessi: l'XML di una bozza non è ancora un documento.
  const handleBulkExportXml = async () => {
    if(selectedDocs.some(d=>!allowedFiscal("export",d)))return;
    if (!selectedDocs.length || !effectiveCompany?.id) return;
    try {
      const blob = await zipOriginaliSdi(selectedDocs, effectiveCompany.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `fatture_emesse_xml_${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(tr("{size} XML esportati", { size: String(selectedDocs.length) }));
    } catch (err) {
      toast.error(tr("Esportazione non riuscita"), { description: err instanceof Error ? err.message : undefined });
    }
  };

  // «Segna pagate»: un incasso per fattura (registra_incasso_atomico), solo
  // su quelle che hanno qualcosa da incassare; le altre si dicono nel dialog.
  const pagabiliSelezionate = useMemo(() => selectedDocs.filter(isDocumentoPagabile), [selectedDocs]);
  // Emesse da XML segnate incassate senza un incasso registrato: lo si dice accanto allo stato.
  // Il bollino è nella colonna Stato della tabella standard, non nelle CelleEmesse.
  const mostraSenzaIncasso = !isMobile && !elencoEmesse && docs.some(d => d.origine === "importata" && (isTrash || d.tipo !== "ddt"));
  const { data: senzaIncasso } = useEmesseSenzaIncasso(mostraSenzaIncasso ? effectiveCompany?.id : null);
  const importateDaIncassare = useMemo(() => selectedDocs.filter(importataPagabile), [selectedDocs]);
  const [bulkIncassaOpen, setBulkIncassaOpen] = useState(false);

  const handleBulkDelete = async () => {
    let ok = 0;
    let skipped = 0;
    for (const doc of selectedDocs) {
      if (!isDocumentoEliminabile(doc)||!allowedFiscal(doc.stato==="bozza"?"remove":"edit",doc)) {
        skipped++;
        continue;
      }
      try {
        await deleteMutation.mutateAsync(doc.id);
        ok++;
      } catch (err: unknown) {
        toast.error(tr("Documento non eliminato"), { description: getErrorMessage(err) });
      }
    }
    if (ok > 0) toast.success(tr("{ok} documenti spostati nel cestino", { ok: String(ok ?? "") }));
    if (skipped > 0) toast.info(tr("{skipped} documenti emessi ignorati: usa una nota di credito per stornarli", { skipped: String(skipped ?? "") }));
    clearSelection();
    setBulkDeleteOpen(false);
  };

  // Totals for footer
  const totals = useMemo(() => {
    let imp = 0, iva = 0, tot = 0;
    for (const d of docs) {
      imp += d.imponibile_totale;
      iva += d.iva_totale;
      tot += d.totale_documento;
    }
    return { imp, iva, tot };
  }, [docs]);

  const nFiltriEmesse = elencoEmesse ? (Object.keys(filtriEmesse) as (keyof FiltriEmesse)[]).filter(k => filtriEmesse[k] !== FILTRI_EMESSE_VUOTI[k]).length : 0;
  const hasFilters = statoFilter !== "all" || searchRaw || selectedMonth || nFiltriEmesse > 0;
  const clearFilters = () => {
    azzeraFiltriElenco({ stato: "" });
  };

  const cambiaFiltriEmesse = (patch: Partial<FiltriEmesse>) => {
    // Una scrittura sola dell'indirizzo: due di fila farebbero gara e la seconda
    // cancellerebbe la prima.
    const cambi: Record<string, string> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (k === "conNote") cambi.note = v ? "1" : "0";
      else if (k === "conAllegati") cambi.allegati = v ? "1" : "0";
      else cambi[k] = String(v ?? "");
    }
    if ("dal" in patch || "al" in patch) cambi.mese = "";
    // La striscia e i numeri in alto si portano sull'anno da cui parte il periodo.
    if (patch.dal && /^\d{4}-/.test(patch.dal)) cambi.anno = patch.dal.slice(0, 4);
    filtriUrl.impostaPiu(cambi);
    clearSelection();
  };

  // ── Actions ─────────────────────────────────────────────
  const handleAction = async (action: string, doc: DocumentoFiscale) => {
    const required:Partial<Record<string,"create"|"edit"|"credit"|"remove"|"export">>={edit:"edit",restore:"edit",duplicate:doc.tipo==="nota_credito"?"credit":"create",pdf:"export",xml:"export",nc:"credit",delete:doc.stato==="bozza"?"remove":"edit",convert_proforma:"create",fattura_ddt:"create"};
    const cap=required[action];
    if((cap&&!allowedFiscal(cap,doc))||(action==="convert_proforma"&&!allowedFiscal("edit",doc))){toast.error(tr("Non hai il permesso di consultare questa sezione."));return;}
    switch (action) {
      case "view":
        apriDocumento(doc);
        break;
      case "edit":
        navigate(`/azienda/documenti/${doc.id}`);
        break;
      case "duplicate":
        // La riga dell'elenco è ridotta (niente righe né pagamento): la copia nasce dal documento intero.
        try {
          const completo = await rileggiDocumentoFiscale(doc.id);
          navigate(`/azienda/documenti/nuovo?tipo=${tipoDellaCopia(doc.tipo)}`, { state: preparaCopiaDocumento(completo) });
        } catch (e: unknown) {
          toast.error(tr("Documento non duplicato"), { description: getErrorMessage(e) });
        }
        break;
      case "pdf":
        try {
          if (doc.tipo === "ddt") {
            // DDT usa template @react-pdf/renderer dedicato (layout standard
            // italiano DPR 472/96, senza prezzi, con sezione vettore +
            // subappaltatore + seriali per garanzia). Il toast di successo
            // è gestito dentro l'hook.
            await ddtPdf.generate(doc.id);
          } else {
            // Tutti gli altri tipi (fattura, NC, proforma, ecc.) usano la
            // edge function generate-native-pdf che produce HTML stampabile.
            await downloadNativePDF(doc.id, doc.numero);
            toast.info(tr("Stampa richiesta"), { description: tr("Per salvare il file scegli «Salva come PDF» nel dialogo del browser. Il file non viene scaricato automaticamente."), duration: 12000 });
          }
        } catch (e: unknown) {
          toast.error(tr(getErrorMessage(e)));
        }
        break;
      case "save_pdf":
        try {
          if (doc.tipo === "ddt") {
            await ddtPdf.uploadAndAttach(doc.id);
          } else {
            toast.error(tr("Salvataggio PDF disponibile solo per DDT"));
          }
        } catch (e: unknown) {
          toast.error(tr(getErrorMessage(e)));
        }
        break;
      case "xml":
        try {
          const azienda = await leggiAnagrafica();
          if (!azienda) {
            toast.error(tr("Anagrafica azienda non configurata"));
            return;
          }
          // La riga dell'elenco non ha le righe della fattura: l'XML nasce dal documento intero.
          await scaricaXmlFattura(await rileggiDocumentoFiscale(doc.id), azienda);
          toast.success(tr("XML scaricato"));
        } catch (e: unknown) {
          toast.error(tr(getErrorMessage(e)));
        }
        break;
      case "nc":
        try {
          const prefilled = await creaNotaCredito(doc.id, "totale");
          navigate("/azienda/documenti/nuovo?tipo=nota_credito", { state: { prefilled } });
        } catch (e: unknown) {
          toast.error(tr(getErrorMessage(e)));
        }
        break;
      case "nc_importata":
        try {
          const prefilled = await creaNotaCreditoDaImportata(doc.id, "totale");
          navigate("/azienda/documenti/nuovo?tipo=nota_credito", { state: { prefilled } });
        } catch (e: unknown) {
          toast.error(tr(getErrorMessage(e)));
        }
        break;
      case "pagata":
        // Metodo di pagamento e storni non sono nella riga dell'elenco.
        try {
          setPayTarget(await rileggiDocumentoFiscale(doc.id));
        } catch (e: unknown) {
          toast.error(tr(getErrorMessage(e)));
        }
        break;
      case "delete":
        setDeleteTarget(doc);
        break;
      case "convert_proforma":
        setDaConvertire(doc);
        break;
      case "restore":
        ripristina.mutate(doc.id);
        break;
      case "fattura_ddt":
        setDdtDaFatturare([doc.id]);
        break;
    }
  };

  // ── Type-specific columns logic ─────────────────────────
  const showColStorno = activeTab === "nota_credito";
  const showColFatturaCollegata = activeTab === "ddt";
  const showColTipo = isTrash;
  const showColEliminazione = isTrash;
  const showColScadenza = !showColStorno && !showColFatturaCollegata && !isTrash;

  if (isScopriPlan) return <UpgradeScopriWall type="sdi_invoice" inline />;

  return (
    <>
    {/* Il tipo di documento: una sotto-sezione, accanto al titolo. Sotto i 1024px sta nel pannello dei filtri. */}
    {!isMobile && (
      <AccantoPagina>
        <div role="group" aria-label={tr("Filtra per tipo di documento")} className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg bg-muted/50 p-0.5">
          {TIPO_TABS.map((tab) => {
            const count = Number(counts?.[tab.countKey as keyof typeof counts] ?? 0);
            const scelta = activeTab === tab.id;
            return (
              <button key={tab.id} type="button" aria-pressed={scelta} onClick={() => handleTabChange(tab.id)}
                className={cn(
                  "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  scelta
                    ? "bg-orange-50 font-semibold text-[color:var(--blu)] ring-1 ring-inset ring-orange-100 dark:text-white"
                    : "font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100",
                )}>
                {tr(tab.label)}{" "}
                {count > 0 && <span className="tabular-nums text-muted-foreground max-xl:hidden">{count}</span>}
              </button>
            );
          })}
        </div>
      </AccantoPagina>
    )}
      <ComandiPagina azioni={<>
            {elencoEmesse && !esterna && (
              <Button type="button" variant={soloBozzeFatture ? "secondary" : "outline"} size="sm" aria-pressed={soloBozzeFatture}
                className={cn(BOTTONE_SECONDARIO, "max-sm:hidden md:max-xl:hidden")} onClick={() => {
                  // Una scrittura sola: lo stato e l'azzeramento insieme, se no la seconda
                  // navigazione cancella la prima e il filtro non si accende.
                  azzeraFiltriElenco({ stato: soloBozzeFatture ? "" : "bozza" });
                }}>
                <FileText aria-hidden="true" />
                {tr("Fatture in bozza")}
              </Button>
            )}
            <MenuAltre etichetta={tr("Altre azioni")} voci={[
              { etichetta: tr("Report fiscali"), icona: BarChart3, href: "/azienda/documenti/report" },
              // Abbinare scrive su fatture e rate: lo fa chi ha «Pagamenti» (regola del database).
              !isCommercialistaMode && !!effectiveCompany?.id && (payments.scoped?payments.receive:permissions.canManagePayments) && !permissions.solaLettura
                && { etichetta: tr("Abbina alle commesse"), icona: Link2, onSelect: () => setAbbinaAperto(true) },
              { etichetta: tr("Emesse importate"), icona: FileText, href: "/azienda/documenti/emesse-importate", title: tr("Fatture emesse con un altro programma e importate, mese per mese") },
              !isCommercialistaMode && { etichetta: tr("Scontrini"), icona: ReceiptText, href: "/azienda/documenti/scontrini" },
            ]}>
              {/* Da telefono la fatturazione non si imposta (solo computer o tablet).
                  Chi importa imposta il collegamento al gestionale, non la numerazione. */}
              {!isCommercialistaMode && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link to={esterna ? "/azienda/impostazioni/fatturazione" : "/azienda/impostazioni/fatturazione-nativa"}><Settings2 className="mr-2 h-4 w-4" />{tr("Impostazioni")}</Link>
                  </DropdownMenuItem>
                </>
              )}
            </MenuAltre>
      </>} nuovo={<>
            {!isCommercialistaMode && (
              <>
                {puoCreare && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" className={BOTTONE_NUOVO} aria-label={tr("Nuovo documento")} data-silvio-passo="nuovo-documento">
                      <Plus className="h-3.5 w-3.5" /> <span className="max-sm:hidden">{tr("Nuovo documento")}</span><span className="sm:hidden">{tr("Nuovo")}</span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {/* Solo i tipi che il database accetta davvero. Il menu ne
                        offriva sedici, ma documenti_fiscali.tipo ne ammette nove e
                        documento_crea rispondeva «Il tipo di documento non è ancora
                        gestito» alle altre dieci — parcella TD06, accompagnatoria
                        TD24, acconti TD02/TD03, TD25, reverse charge interno TD16,
                        TD21, TD27 e le autofatture estere TD17/TD18/TD19 — dopo
                        aver fatto aprire l'editor. Per riaccenderne una servono,
                        insieme: il vincolo su documenti_fiscali.tipo, l'elenco in
                        documento_crea, la numerazione, documento_segno e una prova
                        del suo XML. */}
                    <DropdownMenuItem data-silvio-passo="nuova-fattura" disabled={billing.scoped&&!billing.create} onClick={() => navigate("/azienda/documenti/nuovo?tipo=fattura")}>{tr("Fattura (TD01)")}</DropdownMenuItem>
                    {puoFatturareDdt && <DropdownMenuItem onClick={() => handleTabChange("ddt")}>Fattura da DDT · seleziona consegne</DropdownMenuItem>}
                    <DropdownMenuItem disabled={billing.scoped&&!billing.create} onClick={() => navigate("/azienda/documenti/nuovo?tipo=fattura_pa")}>{tr("Fattura PA")}</DropdownMenuItem>
                    <DropdownMenuItem disabled={billing.scoped&&!billing.credit} onClick={() => navigate("/azienda/documenti/nuovo?tipo=nota_credito")}>{tr("Nota di Credito")}</DropdownMenuItem>
                    <DropdownMenuItem disabled={billing.scoped&&!billing.create} onClick={() => navigate("/azienda/documenti/nuovo?tipo=nota_debito")}>{tr("Nota di Debito")}</DropdownMenuItem>
                    <DropdownMenuItem disabled={billing.scoped&&!billing.create} onClick={() => navigate("/azienda/documenti/nuovo?tipo=proforma")}>{tr("Pro-Forma")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => navigate("/azienda/documenti/nuovo?tipo=ddt")}>DDT</DropdownMenuItem>
                    <DropdownMenuItem disabled={billing.scoped&&!billing.create} onClick={() => navigate("/azienda/documenti/nuovo?tipo=reverse_charge_interno")}>{tr("Integrazione reverse charge (TD16)")}</DropdownMenuItem>
                    {!esterna && pilotaEstere(effectiveCompany?.id) && <DropdownMenuItem onClick={() => navigate("/azienda/documenti/fatture-ricevute?estere=1")}>Fatture estere · Carica e prepara bozze</DropdownMenuItem>}
                    <DropdownMenuItem disabled={billing.scoped&&!billing.create} onClick={() => navigate("/azienda/documenti/nuovo?tipo=integrazione_servizi_estero")}>{tr("Autofattura servizi esteri (TD17)")}</DropdownMenuItem>
                    <DropdownMenuItem disabled={billing.scoped&&!billing.create} onClick={() => navigate("/azienda/documenti/nuovo?tipo=integrazione_beni_ue")}>{tr("Integrazione beni UE (TD18)")}</DropdownMenuItem>
                    <DropdownMenuItem disabled={billing.scoped&&!billing.create} onClick={() => navigate("/azienda/documenti/nuovo?tipo=integrazione_beni_extra_ue")}>{tr("Integrazione beni già in Italia (TD19)")}</DropdownMenuItem>
                    <DropdownMenuItem disabled={billing.scoped&&!billing.create} onClick={() => navigate("/azienda/documenti/nuovo?tipo=autofattura")}>{tr("Autofattura (TD20)")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                )}
                {/* Chi fattura con un altro programma: al posto di «Nuovo documento», Sincronizza. */}
                {esterna && effectiveCompany?.id && <GestionaleEsternoAzioni companyId={effectiveCompany.id} />}
              </>
            )}
      </>} />

      {esterna && effectiveCompany?.id && <ImportInCorsoBanner companyId={effectiveCompany.id} />}

      {/* ── Numeri veloci (solo Fatture) ───────────────── */}
      {!isTrash && !soloBozzeFatture && activeTab === "fattura" && (
        <RiepilogoFatture
          mesi={mesiStriscia}
          mesiAnnoPrima={timelineMonthsPrima}
          meseScelto={selectedMonth}
          isMobile={isMobile}
          caricamento={caricaTimeline}
          destra={effectiveCompany?.id ? <CompletezzaFatture companyId={effectiveCompany.id} /> : undefined}
        />
      )}

      {/* ── Monthly Timeline ───────────────────────────── */}
      {/* Strip 12 mesi a scorrimento: filtro secondario ingombrante su mobile.
          Solo da tablet in su; su telefono si resta su "tutti i mesi".
          26/11/2026: sempre in vista, su una riga sola (prima dietro il bottone «Mesi»: la
          somma del mese non si vedeva più). */}
      {strisciaVisibile && (
        <div id="striscia-mesi-emesse" className="hidden md:block">
          <MonthlyTimeline
            months={mesiStriscia}
            selectedMonth={selectedMonth}
            onSelectMonth={(m) => {
              // Mese e intervallo di date sono due modi di dire la stessa cosa: scegliendo
              // il mese l'intervallo si toglie, in una scrittura sola dell'indirizzo.
              filtriUrl.impostaPiu({ anno: String(timelineYear), mese: m ?? "", dal: "", al: "" });
              clearSelection();
            }}
            year={timelineYear}
            onYearChange={(y) => {
              filtriUrl.impostaPiu({ anno: String(y), mese: "", dal: "", al: "" });
              clearSelection();
            }}
          />
        </div>
      )}

      {/* ── Cestino info banner ─────────────────────── */}
      {isTrash && (
        <div className="flex items-start gap-2 text-xs text-muted-foreground">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 max-sm:hidden" aria-hidden="true" />
          <div>
            {tr("Bozze e documenti non fiscali vengono eliminati definitivamente dopo")} <strong>{tr("14 giorni")}</strong><span className="max-sm:hidden">{tr("; puoi ripristinarli prima della scadenza. Fatture, note di credito e DDT restano invece archiviati anche dopo: la conservazione è obbligatoria per legge.")}</span>
          </div>
        </div>
      )}

      {/* ── Filters ────────────────────────────────────── */}
      {/* Mobile: ricerca e bottone dei filtri (tipo e stato nel pannello). */}
      <CercaConFiltri
        className={soloVistaCompatta}
        valore={searchRaw}
        onCambia={(v) => { setSearchRaw(v); vaiAPagina(0); clearSelection(); }}
        segnaposto={tr("Cerca documenti")}
        filtriAttivi={(activeTab !== "fattura" ? 1 : 0) + (statoFilter !== "all" ? 1 : 0) + nFiltriEmesse}
        onApriFiltri={() => setFiltriMobileAperti(true)}
      />
      <BarraElenco
        label={tr("Ricerca documenti")}
        className={soloTabella}
        destra={elencoEmesse ? <>
          {/* «Posta inviata» (30/11/2026): tutto quello che è stato mandato ai clienti,
              con esito e allegato — la domanda da cui è partito tutto. */}
          <Button asChild variant="outline" size="sm" className={BOTTONE_SECONDARIO}>
            <Link to="/azienda/documenti/posta-inviata"><MailCheck />{tr("Posta inviata")}</Link>
          </Button>
          <SceltaColonneEmesse {...sceltaColonne} compatto ordinamento={soloBozzeFatture ? undefined : {
            valore: ordinamento,
            cambia: v => { setOrdinamento(v as "progressivo" | "data"); vaiAPagina(0); clearSelection(); },
            voci: [{ value: "progressivo", label: "Anno e numero ↓" }, { value: "data", label: "Data emissione ↓" }],
          }} />
        </> : undefined}
        sotto={nFiltriEmesse > 0 ? <div className="mt-2"><FiltriEmesseAttivi valore={filtriEmesse} cambia={cambiaFiltriEmesse} /></div> : undefined}
      >
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={tr("Cliente, numero, importo, data o note…")}
            aria-label={tr("Cerca fatture per cliente, numero, importo, data o note")}
            value={searchRaw}
            onChange={(e) => { setSearchRaw(e.target.value); vaiAPagina(0); clearSelection(); }}
            className="pl-8 h-8 text-xs"
          />
        </div>
        {!isTrash && (
          <Select value={statoFilter} onValueChange={(v) => { setStatoFilter(v); clearSelection(); }}>
            <SelectTrigger aria-label={tr("Filtra per stato")} className="h-8 w-auto max-w-[180px] shrink-0 gap-1 text-xs">
              <SelectValue placeholder={tr("Stato")} />
            </SelectTrigger>
            <SelectContent>
              {statiFiltro.map(option => <SelectItem key={option.value} value={option.value}>{tr(option.label)}</SelectItem>)}
            </SelectContent>
          </Select>
        )}

        {elencoEmesse && <FiltriFattureEmesse valore={filtriEmesse} cambia={cambiaFiltriEmesse} />}
        {elencoEmesse && <FiltriTablet attivi={nFiltriEmesse} onApri={() => setFiltriMobileAperti(true)} />}
        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={clearFilters} className="gap-1 text-xs">
            <X className="h-3 w-3" /> {tr("Azzera filtri")}
          </Button>
        )}
      </BarraElenco>

      {soloBozzeFatture ? (
        <p className="text-xs text-muted-foreground">{tr("Le bozze modificate più di recente sono in cima. Apri una bozza per continuare a compilarla.")}</p>
      ) : !isTrash && !esterna && activeTab === "nota_credito" && (
        <p className="text-xs text-muted-foreground">{tr("Ordine per anno e numero decrescente. Puoi trovare le bozze con il filtro Bozza.")}</p>
      )}

      {/* ── Bulk Actions Bar ───────────────────────────── */}
      {/* Mobile no: niente selezione multipla. */}
      {someSelected && (
        <div className={cn("flex flex-wrap items-center gap-3 rounded-lg border bg-muted/50 px-4 py-2.5", activeTab === "ddt" ? "" : soloTabella)}>
          <span className="text-sm font-medium">{tr(selectedDocs.length === 1 ? "{n} selezionato" : "{n} selezionati", { n: selectedDocs.length })}</span>

          {activeTab === "ddt" && puoFatturareDdt && !isTrash && <Button size="sm" onClick={() => setDdtDaFatturare(selectedDocs.map(d => d.id))}>Genera fattura dai DDT</Button>}
          {/* Niente export su telefono. */}
          {!isMobile && (
            <>
              <Button variant="outline" size="sm" disabled={selectedDocs.some(d=>!allowedFiscal("export",d))} onClick={handleBulkExport}>
                <FileSpreadsheet className="h-4 w-4 mr-1.5" />
                {tr("Esporta XLS")}
              </Button>
              {!esterna && <Button variant="outline" size="sm" disabled={selectedDocs.some(d=>!allowedFiscal("export",d))} onClick={() => void handleBulkExportXml()}>
                <FileText className="h-4 w-4 mr-1.5" />
                {tr("Esporta XML (zip)")}
              </Button>}
            </>
          )}

          {!isTrash && !esterna && (
            <Button variant="outline" size="sm" onClick={() => setBulkPayOpen(true)}>
              <CreditCard className="h-4 w-4 mr-1.5" />
              {tr("Segna pagati")}
            </Button>
          )}

          {!isTrash && esterna && (
            <Button variant="outline" size="sm" disabled={!importateDaIncassare.length} onClick={() => setBulkIncassaOpen(true)}>
              <CreditCard className="h-4 w-4 mr-1.5" />
              {tr("Segna incassate")}{importateDaIncassare.length ? ` (${importateDaIncassare.length})` : ""}
            </Button>
          )}

          {!esterna && (
            <Button variant="outline" size="sm" disabled={selectedDocs.some(d=>!allowedFiscal(d.stato==="bozza"?"remove":"edit",d))} className="text-destructive hover:text-destructive" onClick={() => setBulkDeleteOpen(true)}>
              <Trash2 className="h-4 w-4 mr-1.5" />
              {tr("Elimina")}
            </Button>
          )}

          <Button aria-label={tr("Chiudi")} variant="ghost" size="sm" onClick={clearSelection} className="ml-auto">
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* ── Table ──────────────────────────────────────── */}
      {isError ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-card dark:border-border px-6 py-14">
          <p className="text-sm text-muted-foreground">{tr("Errore nel caricamento dei documenti. Riprova.")}</p>
          <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
            {isFetching ? (
              <>
                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                {tr("Riprovo...")}
              </>
            ) : tr("Riprova")}
          </Button>
        </div>
      ) : isLoading ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-card dark:border-border px-6 py-14 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          <div>
            <p className="text-sm font-medium text-slate-700">{tr("Caricamento documenti...")}</p>
            {showSlowLoading && (
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                {tr("Ci sta mettendo più del previsto. Puoi riprovare senza perdere i filtri.")}
              </p>
            )}
          </div>
          {showSlowLoading && (
            <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
              {isFetching ? (
                <>
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                  {tr("Riprovo...")}
                </>
              ) : tr("Riprova")}
            </Button>
          )}
        </div>
      ) : docs.length === 0 ? (
        // Mobile: una riga di testo, senza riquadro tratteggiato né icona grande.
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-card dark:border-border px-6 py-20 text-center max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:py-6">
          <currentTab.icon className="h-16 w-16 text-muted-foreground/30 mb-4 max-sm:hidden" />
          <p className="text-lg font-medium max-sm:text-sm">{soloBozzeFatture ? tr("Nessuna fattura in bozza") : tr(currentTab.emptyTitle)}</p>
          <p className="text-sm text-muted-foreground mt-1">
            {hasFilters ? tr("Prova a modificare i filtri.") : daCollegare ? tr("Collega il programma con cui fatturi: le fatture arrivano qui da sole e vedi chi ha pagato.") : esterna ? tr("I documenti arrivano dal tuo gestionale a ogni sincronizzazione.") : tr(currentTab.emptyDescription)}
          </p>
          {!hasFilters && !isTrash && daCollegare && !isCommercialistaMode && (
            <Button asChild variant="outline" size="sm" className="mt-4"><Link to="/azienda/impostazioni/fatturazione">{tr("Collega gestionale")}</Link></Button>
          )}
          {!hasFilters && !isTrash && puoCreare && (
            <Button variant="outline" size="sm" className="mt-4" onClick={() => navigate(`/azienda/documenti/nuovo?tipo=${currentTab.tipos?.[0] ?? "fattura"}`)}>
              <Plus className="h-4 w-4 mr-1" /> {currentTab.label === "Fatture" ? tr("Crea la tua prima fattura") : tr("Nuovo {valore}", { valore: currentTab.label.toLowerCase().replace(/i$/, "o") })}
            </Button>
          )}
        </div>
      ) : (
        <>
        {/* Mobile: una riga per documento (cliente, numero · data · scadenza,
            importo e stato), senza casella, colonne, menu e piè con l'export. */}
        {isMobile ? <div className="divide-y divide-border overflow-hidden rounded-lg border bg-card">
          {docs.map((doc) => {
            const scadenza = getScadenzaInfo(doc);
            const isDdt = doc.tipo === "ddt";
            return (
              <div key={doc.id} className="flex items-center">
                {isDdt && puoFatturareDdt && !isTrash && <Checkbox className="ml-3 h-5 w-5 shrink-0" aria-label={`Seleziona ${doc.numero}`} checked={selectedIds.has(doc.id)} onCheckedChange={() => toggleSelect(doc.id)}/>}
              <button
                type="button"
                onClick={() => apriDocumento(doc)}
                className="flex min-h-[52px] w-full items-center gap-2.5 px-3 py-2.5 text-left active:bg-muted"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold leading-tight">{nomeCliente(doc.cliente_snapshot as never) || "—"}</div>
                  <div className="mt-0.5 break-words text-[11px] leading-tight text-muted-foreground">
                    {doc.numero} · {formatDateShort(doc.data_emissione)}
                    {scadenza?.scaduta && <>{" · "}<span className="whitespace-nowrap font-medium text-destructive">{tr("scaduta da {giorni} gg", { giorni: String(scadenza.giorni ?? "") })}</span></>}
                    {scadenza && !scadenza.scaduta && scadenza.urgente && <span className="text-amber-600">{" · "}{tr("scade in {giorni} gg", { giorni: String(scadenza.giorni ?? "") })}</span>}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className={cn("text-[13px] font-semibold leading-tight tabular-nums", activeTab === "nota_credito" && "text-destructive")}>
                    {formatCurrency(doc.totale_documento)}
                  </div>
                  <div className="mt-0.5 flex justify-end">
                    {isDdt && !isTrash ? (
                      <span className={cn("text-[11px]", doc.ddt_fatturato ? "text-emerald-600" : "text-amber-600")}>
                        {doc.ddt_fatturato ? tr("Fatturato") : doc.ddt_fattura_id ? tr("Da fatturare · Bozza collegata") : tr("Da fatturare")}
                      </span>
                    ) : (
                      <StatoSaldoDocumento documento={doc} className="px-1.5 py-0 text-[10px] [&>svg]:hidden" />
                    )}
                  </div>
                </div>
              </button>
              </div>
            );
          })}
        </div> : <div className="overflow-hidden rounded-xl border bg-card">
          <BarraScorrimentoOrizzontale contenitore={riquadroTabella} className="mx-3 my-2" />
          <div>
            {/* Una sola andata per sapere quali fatture sono già partite per email. */}
            <InviiEmailDocumenti ids={docs.map((d) => d.id)}>
            <Table wrapperRef={setRiquadroTabella} wrapperClassName={elencoEmesse ? "max-h-[70vh] tabella-scorrevole" : undefined} className={elencoEmesse ? "[&_td]:whitespace-nowrap [&_th]:whitespace-nowrap" : undefined}>
              <TableHeader className={elencoEmesse ? "sticky top-0 z-10 bg-card shadow-[0_1px_0_hsl(var(--border))]" : undefined}>
                 <TableRow>
                  <TableHead className={elencoEmesse ? `${STICKY_SELEZIONE} z-20 bg-card` : "w-10"} onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={allSelected}
                      onCheckedChange={toggleSelectAll}
                      aria-label={tr("Seleziona tutti")}
                    />
                  </TableHead>
                  {elencoEmesse ? <IntestazioniEmesse colonne={sceltaColonne.colonne} /> : <>
                  {showColTipo && <TableHead className="w-28">{tr("Tipo")}</TableHead>}
                  {showColEliminazione && <TableHead className="w-36">{tr("Eliminazione")}</TableHead>}
                  <TableHead className="w-28">{tr("Stato")}</TableHead>
                  <TableHead>{tr("Cliente")}</TableHead>
                  {showColStorno && <TableHead className="w-36">{tr("Storna Fattura")}</TableHead>}
                  <TableHead>{tr("Numero")}</TableHead>
                  <TableHead>{tr("Data")}</TableHead>
                  {showColScadenza && <TableHead className="w-40">{tr("Prox. Scadenza")}</TableHead>}
                  {showColFatturaCollegata && <TableHead className="w-36">{tr("Fattura Collegata")}</TableHead>}
                  <TableHead className="text-right w-28">{tr("Importo")}</TableHead>
                  </>}
                  <TableHead className={elencoEmesse ? "sticky right-0 z-10 bg-card w-24" : "w-20"}><span className="sr-only">{tr("Azioni")}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {docs.map((doc) => {
                  const scadenza = getScadenzaInfo(doc);
                  const isDdt = doc.tipo === "ddt";
                  const ddtFatturato = isDdt && !!doc.ddt_fatturato;

                  return (
                    <TableRow
                      key={doc.id}
                      className="group cursor-pointer"
                      {...gestiRiga(indirizzoDocumento(doc), () => apriDocumento(doc))}
                    >
                      {/* Checkbox */}
                      <TableCell className={elencoEmesse ? `${STICKY_SELEZIONE} z-[1] bg-card group-hover:bg-[color-mix(in_srgb,hsl(var(--muted))_50%,hsl(var(--card)))]` : undefined} onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={selectedIds.has(doc.id)}
                          onCheckedChange={() => toggleSelect(doc.id)}
                          aria-label={tr("Seleziona {numero}", { numero: String(doc.numero ?? "") })}
                        />
                      </TableCell>

                      {elencoEmesse ? <CelleEmesse doc={doc} indirizzo={indirizzoDocumento(doc)} colonne={sceltaColonne.colonne} apri={() => apriDocumento(doc)} conto={<ContoDocumentoCella documenti={(contiDocumenti.data ?? []).filter(d => d.tipo === "emessa" && d.id === doc.id)} loading={contiDocumenti.isLoading} error={contiDocumenti.isError} retry={() => void contiDocumenti.refetch()} />}
                      incassa={(payments.scoped?payments.receive:permissions.canManagePayments) && (isDocumentoPagabile(doc)||importataPagabile(doc)) ? ()=>{if(doc.origine==="importata")setIncassoImportata(doc);else setPayTarget(doc);} : undefined}
                      collega={permissions.canViewBilling && !["bozza","annullata","stornata"].includes(doc.stato) && doc.totale_da_pagare>0 ? ()=>setCollegaTarget(doc):undefined} /> : <>
                      {/* Tipo (solo cestino) */}
                      {showColTipo && (
                        <TableCell>
                          <Badge variant="outline" className="text-[10px] font-normal">
                            {{ fattura: "Fattura", fattura_pa: "Fattura PA", proforma: "Proforma", nota_credito: "NC", ddt: "DDT", preventivo: "Preventivo", nota_debito: "Nota Debito", autofattura: "Autofattura", fattura_riepilogativa: "Riepilogativa", parcella: "Parcella", fattura_accompagnatoria: "F. Accomp.", integrazione_servizi_estero: "TD17", integrazione_beni_ue: "TD18", integrazione_beni_extra_ue: "TD19", acconto_fattura: "Acconto fattura", acconto_parcella: "Acconto parcella", autoconsumo: "Autoconsumo", autofattura_splafonamento: "TD21", fattura_differita_b: "TD25", reverse_charge_interno: "TD16" }[doc.tipo] ?? doc.tipo}
                          </Badge>
                        </TableCell>
                      )}

                      {/* Giorni rimasti prima dell'eliminazione definitiva (solo cestino) */}
                      {showColEliminazione && (
                        <TableCell>
                          {(() => {
                            if (!doc.deleted_at) return <span className="text-xs text-muted-foreground">—</span>;
                            // Fatture, note e DDT non vengono mai cancellati:
                            // mostrare un conto alla rovescia sarebbe una promessa falsa.
                            if (documentoDaConservare(doc.tipo, doc.stato)) {
                              return (
                                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" title={tr("Conservazione obbligatoria: resta archiviato anche dopo i 14 giorni")}>
                                  <ShieldCheck className="h-3 w-3" /> {tr("Conservato per legge")}
                                </span>
                              );
                            }
                            const deletedDate = new Date(doc.deleted_at);
                            const expiryDate = new Date(deletedDate.getTime() + 14 * 86400000);
                            const daysLeft = Math.max(0, Math.ceil((expiryDate.getTime() - Date.now()) / 86400000));
                            return (
                              <span className={cn(
                                "inline-flex items-center gap-1 text-xs",
                                daysLeft <= 3 ? "text-destructive font-medium" : daysLeft <= 7 ? "text-amber-600" : "text-muted-foreground"
                              )}>
                                <Clock className="h-3 w-3" />
                                {daysLeft === 0 ? tr("Scade oggi") : tr("{daysLeft} giorni rimasti", { daysLeft: String(daysLeft ?? "") })}
                              </span>
                            );
                          })()}
                        </TableCell>
                      )}

                      {/* Stato */}
                      <TableCell>
                        {isDdt && !isTrash ? (
                          <div className="flex items-center gap-1"><StatoSaldoDocumento documento={doc} className="text-[10px]"/>
                          <Badge className={cn("text-[10px]", ddtFatturato ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200" : "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200")}>
                            {ddtFatturato ? tr("✓ Fatturato") : doc.ddt_fattura_id ? tr("Da fatturare · Bozza collegata") : tr("⏳ Da fatturare")}
                          </Badge></div>
                        ) : doc.origine !== "importata" && faseSdi(doc) ? (
                          // Fattura elettronica: la fase SDI, e accanto l'incasso
                          // quando c'è (una fattura può essere pagata e mai inviata).
                          <div className="flex flex-wrap items-center gap-1">
                            {["pagata", "parzialmente_pagata", "scaduta", "stornata"].includes(doc.stato) && (
                              <StatoSaldoDocumento documento={doc} />
                            )}
                            <FaseSdiBadge doc={doc} />
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1">
                            <StatoSaldoDocumento documento={doc} />
                            {doc.origine === "importata" && senzaIncasso?.has(doc.id) && (
                              <span className="whitespace-nowrap text-[10px] font-medium text-amber-700 dark:text-amber-400" title={tr("Segnata incassata senza un incasso registrato, una scadenza incassata o un bonifico abbinato")}>{tr("senza incasso")}</span>
                            )}
                          </div>
                        )}
                      </TableCell>

                      {/* Cliente */}
                      <TableCell className="text-sm font-medium">
                        {nomeCliente(doc.cliente_snapshot as never) || "—"}
                      </TableCell>

                      {/* Storna Fattura (solo NC) */}
                      {showColStorno && (
                        <TableCell>
                          {doc.documento_correlato_id ? (
                            <button
                              className="text-xs text-primary hover:underline"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(doc.origine === "importata" ? `/azienda/documenti/importata/${doc.documento_correlato_id}` : `/azienda/documenti/${doc.documento_correlato_id}/dettaglio`);
                              }}
                            >
                              {tr("Vedi fattura originale")}
                            </button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      )}

                      {/* Numero e data: una colonna ciascuno */}
                      <TableCell className="text-sm tabular-nums">{doc.numero}</TableCell>
                      <TableCell className="text-sm tabular-nums text-muted-foreground">{formatDateShort(doc.data_emissione)}</TableCell>

                      {/* Prox. Scadenza (fatture, proforma) */}
                      {showColScadenza && (
                        <TableCell>
                          {scadenza ? (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 text-xs",
                                scadenza.scaduta
                                  ? "text-destructive font-medium"
                                  : scadenza.urgente
                                    ? "text-amber-600 dark:text-amber-400"
                                    : "text-muted-foreground"
                              )}
                            >
                              {scadenza.scaduta ? (
                                <><AlertCircle className="h-3 w-3" /> {tr("Scaduta da {giorni} gg", { giorni: String(scadenza.giorni ?? "") })}</>
                              ) : (
                                <><Clock className="h-3 w-3" /> {tr("Scade in {giorni} gg", { giorni: String(scadenza.giorni ?? "") })}</>
                              )}
                            </span>
                          ) : importataSaldoDaVerificare(doc) ? <span className="text-xs text-amber-700">{tr("Da verificare")}</span> : doc.stato === "pagata" ? (
                            <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="h-3 w-3" /> {tr("Pagata")}
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      )}

                      {/* Fattura Collegata (solo DDT) */}
                      {showColFatturaCollegata && (
                        <TableCell>
                          {doc.ddt_fattura_id ? (
                            <button
                              className="text-xs text-primary hover:underline"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/azienda/documenti/${doc.ddt_fattura_id}/dettaglio`);
                              }}
                            >
                              {tr("Vedi fattura")}
                            </button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      )}

                      {/* Importo */}
                      <TableCell className={cn("text-right font-mono font-semibold text-sm", activeTab === "nota_credito" && "text-destructive")}>
                        {formatCurrency(doc.totale_documento)}
                      </TableCell>
                      </>}

                      {/* Azioni: l'icona «Segna incassata» finché c'è da incassare, il resto nel menu. */}
                      <TableCell className={elencoEmesse ? "sticky right-0 z-[1] bg-card py-2" : undefined} onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                        {!isTrash && (doc.origine === "importata" ? !permissions.studioDelegato && importataPagabile(doc) : isDocumentoPagabile(doc)) && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title={tr("Segna incassata")}
                            aria-label={tr("Segna incassata la fattura {numero}", { numero: String(doc.numero ?? "") })}
                            onClick={() => (doc.origine === "importata" ? setIncassoImportata(doc) : handleAction("pagata", doc))}
                          >
                            <CreditCard className="h-4 w-4" />
                          </Button>
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={tr("Altre azioni")} className="h-8 w-8">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {doc.origine === "importata" ? (
                              // Fattura del gestionale: si consulta e si incassa, non si modifica.
                              <>
                                <DropdownMenuItem onClick={() => apriDocumento(doc)}>
                                  <Eye className="h-4 w-4 mr-2" /> {tr("Visualizza")}
                                </DropdownMenuItem>
                                {!permissions.studioDelegato && importataPagabile(doc) && (
                                  <DropdownMenuItem onClick={() => setIncassoImportata(doc)}>
                                    <CreditCard className="h-4 w-4 mr-2" /> {tr("Segna pagata")}
                                  </DropdownMenuItem>
                                )}
                                {!permissions.studioDelegato && siRiportaDaIncassare(doc) && (
                                  <DropdownMenuItem onClick={() => setDaRiaprire(doc)}>
                                    <RotateCcw className="h-4 w-4 mr-2" /> {tr("Riporta da incassare")}
                                  </DropdownMenuItem>
                                )}
                                {puoCreare && !permissions.studioDelegato && ncImportataDisponibile(doc) && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onClick={() => handleAction("nc_importata", doc)}>
                                      <FileWarning className="h-4 w-4 mr-2" /> {tr("Crea nota di credito")}
                                    </DropdownMenuItem>
                                  </>
                                )}
                              </>
                            ) : isTrash && esterna ? (
                              <DropdownMenuItem disabled>{tr("Nel cestino")}</DropdownMenuItem>
                            ) : isTrash ? (
                              <>
                                {/* Si elimina da sola dopo 14 giorni, se la legge non la vuole conservata. */}
                                {siPuoRipristinare(doc) && allowedFiscal("edit",doc) ? (
                                  <DropdownMenuItem onClick={() => handleAction("restore", doc)}>
                                    <RotateCcw className="h-4 w-4 mr-2" /> {tr("Ripristina")}
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem disabled>{tr("In archivio: annullata con il suo numero")}</DropdownMenuItem>
                                )}
                              </>
                            ) : (
                              <>
                                <DropdownMenuItem onClick={() => handleAction("view", doc)}>
                                  <Eye className="h-4 w-4 mr-2" /> {tr("Visualizza")}
                                </DropdownMenuItem>
                                {doc.stato === "bozza" && puoOperare && allowedFiscal("edit",doc) && (
                                  <DropdownMenuItem onClick={() => handleAction("edit", doc)}>
                                    <Pencil className="h-4 w-4 mr-2" /> {tr("Modifica")}
                                  </DropdownMenuItem>
                                )}
                                {puoOperare && allowedFiscal(doc.tipo==="nota_credito"?"credit":"create",doc) && siPuoDuplicare(doc.tipo) && (
                                  <DropdownMenuItem onClick={() => handleAction("duplicate", doc)}>
                                    <Copy className="h-4 w-4 mr-2" /> {tr("Duplica")}
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuSeparator />
                                {/* Niente export su telefono. */}
                                {!isMobile && (
                                  <DropdownMenuItem disabled={!allowedFiscal("export",doc)} onClick={() => handleAction("pdf", doc)}>
                                    <Download className="h-4 w-4 mr-2" /> {tr("Scarica PDF")}
                                  </DropdownMenuItem>
                                )}
                                {doc.tipo === "ddt" && !esterna && (
                                  <DropdownMenuItem
                                    onClick={() => handleAction("save_pdf", doc)}
                                    disabled={ddtPdf.isUploading}
                                  >
                                    <FileText className="h-4 w-4 mr-2" /> {tr("Salva PDF su documento")}
                                  </DropdownMenuItem>
                                )}
                                {/* Niente export su telefono. */}
                                {!isMobile && !["ddt", "proforma", "preventivo"].includes(doc.tipo) && (
                                  <DropdownMenuItem disabled={!allowedFiscal("export",doc)} onClick={() => handleAction("xml", doc)}>
                                    <FileText className="h-4 w-4 mr-2" /> {tr("Scarica XML")}
                                  </DropdownMenuItem>
                                )}

                                {/* Proforma: converti in fattura */}
                                {puoOperare && allowedFiscal("create",doc) && allowedFiscal("edit",doc) && doc.tipo === "proforma" && doc.stato !== "annullata" && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem className="text-emerald-600" onClick={() => handleAction("convert_proforma", doc)}>
                                      <FileText className="h-4 w-4 mr-2" /> {tr("Converti in Fattura")}
                                    </DropdownMenuItem>
                                  </>
                                )}

                                {/* DDT: fattura da DDT */}
                                {puoFatturareDdt && doc.tipo === "ddt" && !doc.ddt_fatturato && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem className="text-emerald-600" onClick={() => handleAction("fattura_ddt", doc)}>
                                      <FileText className="h-4 w-4 mr-2" /> {tr("Fattura da questo DDT")}
                                    </DropdownMenuItem>
                                  </>
                                )}

                                {/* Fatture: NC */}
                                {puoOperare && allowedFiscal("credit",doc) && NC_ALLOWED.includes(doc.stato) && TIPI_STORNABILI.includes(doc.tipo) && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onClick={() => handleAction("nc", doc)}>
                                      <FileWarning className="h-4 w-4 mr-2" /> {tr("Emetti NC")}
                                    </DropdownMenuItem>
                                  </>
                                )}
                                {isDocumentoPagabile(doc) && (
                                  <DropdownMenuItem onClick={() => handleAction("pagata", doc)}>
                                    <CreditCard className="h-4 w-4 mr-2" /> {tr("Segna pagata")}
                                  </DropdownMenuItem>
                                )}
                                {/* Storico, annulla incasso, abbina al bonifico. Da telefono no.
                                    Solo fatture native: le importate li hanno nel loro dettaglio. */}
                                {!isMobile && !esterna && haIncassi(doc) && (
                                  <DropdownMenuItem onClick={() => setIncassiId(doc.id)}>
                                    <Landmark className="h-4 w-4 mr-2" /> {tr("Incassi e banca")}
                                  </DropdownMenuItem>
                                )}
                {!esterna && isDocumentoEliminabile(doc) && allowedFiscal(doc.stato==="bozza"?"remove":"edit",doc) && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive" onClick={() => handleAction("delete", doc)}>
                      <Trash2 className="h-4 w-4 mr-2" /> {tr("Elimina")}
                    </DropdownMenuItem>
                  </>
                )}
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            </InviiEmailDocumenti>
          </div>

          {/* Footer */}
          <DocumentiFooter
            total={total}
            documenti={docs}
            totalImponibile={totals.imp}
            totalIva={totals.iva}
            totalDocumento={totals.tot}
          />
        </div>}
        </>
      )}

      {/* ── Pagination ─────────────────────────────────── */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground max-sm:text-xs">{tr("Pagina {page} di {totalPages}", { page: page + 1, totalPages: String(totalPages ?? "") })}</p>
          <div className="flex items-center gap-2">
            <Button aria-label={tr("Pagina precedente")} variant="outline" size="sm" className="max-md:size-11" disabled={page === 0} onClick={() => { vaiAPagina(page - 1); clearSelection(); }}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button aria-label={tr("Pagina successiva")} variant="outline" size="sm" className="max-md:size-11" disabled={page >= totalPages - 1} onClick={() => { vaiAPagina(page + 1); clearSelection(); }}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Mobile: tipo di documento (le linguette del desktop) e stato. */}
      <PannelloFiltri
        aperto={filtriMobileAperti}
        onAperto={setFiltriMobileAperti}
        attivi={(activeTab !== "fattura" ? 1 : 0) + (statoFilter !== "all" ? 1 : 0) + nFiltriEmesse}
        onAzzera={() => handleTabChange("fattura")}
        risultati={total}
      >
        <GruppoFiltri>
          <SceltaFiltro titolo={tr("Documento")} valore={activeTab} onScegli={handleTabChange}
            scelte={TIPO_TABS.map(({ id, label }) => ({ value: id, label }))} />
          {!isTrash && (
            <SceltaFiltro titolo={tr("Stato")} valore={statoFilter} scelte={statiFiltro}
              onScegli={v => { setStatoFilter(v); clearSelection(); }} />
          )}
          {elencoEmesse && <DettaglioFiltri titolo={tr("Altri filtri")} riepilogo={nFiltriEmesse ? String(nFiltriEmesse) : undefined}>
            <FiltriFattureEmesse valore={filtriEmesse} cambia={cambiaFiltriEmesse} compatto />
          </DettaglioFiltri>}
        </GruppoFiltri>
      </PannelloFiltri>

      <ConvertiInFatturaDialog documento={daConvertire} onChiudi={() => setDaConvertire(null)}
        onConverti={() => { if (daConvertire) void converti(daConvertire); }} />

      {/* ── Delete Confirmation Dialog ───────────────── */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteTarget?.stato === "bozza"
                ? tr("Eliminare il documento?")
                : deleteTarget?.stato === "annullata"
                  ? tr("Eliminare definitivamente?")
                  : deleteTarget && emessaMaiUscita(deleteTarget)
                    ? tr("Annullare la fattura?")
                    : tr("Documento non eliminabile")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.stato === "bozza"
                ? <>{tr("Stai per spostare nel cestino il documento")} <strong>{deleteTarget?.numero}</strong>.</>
                : deleteTarget?.stato === "annullata"
                  ? <>{tr("Il documento")} <strong>{deleteTarget?.numero}</strong> {tr("verrà mantenuto nel cestino secondo le regole di conservazione fiscale.")}</>
                  : deleteTarget && emessaMaiUscita(deleteTarget)
                    ? <>{tr("La fattura")} <strong>{deleteTarget?.numero}</strong> {tr("non è mai stata inviata allo SDI: va nel cestino e il suo numero torna alla serie, quindi lo prenderà la prossima fattura. Nessuna nota di credito.")}</>
                    : <>{tr("Il documento")} <strong>{deleteTarget?.numero}</strong> {tr("è emesso: usa una nota di credito per stornarlo.")}</>
              }
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteMutation.isPending || updateMutation.isPending}
              onClick={() => {
                if (deleteTarget && isDocumentoEliminabile(deleteTarget)) {
                  deleteMutation.mutate(deleteTarget.id, { onSettled: () => setDeleteTarget(null) });
                } else {
                  setDeleteTarget(null);
                }
              }}
            >
              {(deleteMutation.isPending || updateMutation.isPending)
                ? tr("Elaborazione...")
                : deleteTarget && isDocumentoEliminabile(deleteTarget)
                  ? tr("Sposta nel cestino")
                  : tr("Chiudi")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CollegaEmessaDialog doc={collegaTarget} onOpenChange={open=>{if(!open)setCollegaTarget(null);}} />

      {/* ── Segna pagata: un incasso vero, con metodo e data ── */}
      <SegnaPagataDialog
        open={!!payTarget}
        onOpenChange={(open) => !open && setPayTarget(null)}
        fatture={payTarget ? [payTarget] : []}
      />

      {/* ── Incassi della fattura: storico, annulla, abbina al bonifico ── */}
      <IncassiFatturaDialog
        doc={incassiId ? docs.find((d) => d.id === incassiId) ?? null : null}
        pagabile={!!incassiId && docs.some((d) => d.id === incassiId && isDocumentoPagabile(d))}
        onOpenChange={(open) => !open && setIncassiId(null)}
      />

      {/* ── Bulk Delete Confirmation ─────────────────── */}
      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare {size} documenti?", { size: String(selectedIds.size ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Solo bozze e documenti già annullati verranno spostati nel cestino. I documenti emessi devono essere stornati con nota di credito.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteMutation.isPending}
              onClick={handleBulkDelete}
            >
              {deleteMutation.isPending ? tr("Eliminazione...") : tr("Elimina consentiti")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Segna pagate (selezione): un incasso per fattura ── */}
      <SegnaPagataDialog
        open={bulkPayOpen}
        onOpenChange={setBulkPayOpen}
        fatture={pagabiliSelezionate}
        escluse={selectedDocs.length - pagabiliSelezionate.length}
        onFatto={clearSelection}
      />

      {effectiveCompany?.id && (
        <SegnaIncassateImportateDialog open={bulkIncassaOpen} onOpenChange={setBulkIncassaOpen} fatture={importateDaIncassare}
          escluse={selectedDocs.length - importateDaIncassare.length} companyId={effectiveCompany.id} onFatto={clearSelection} />
      )}
      {effectiveCompany?.id && (
        <SegnaPagataImportataDialog fattura={incassoImportata} companyId={effectiveCompany.id} onClose={() => setIncassoImportata(null)} />
      )}
      {ddtDaFatturare && effectiveCompany?.id && <FatturaDaDdtDialog companyId={effectiveCompany.id} ids={ddtDaFatturare} onClose={() => setDdtDaFatturare(null)} onCreated={doc => {setDdtDaFatturare(null); clearSelection(); navigate(`/azienda/documenti/${doc.id}`);}}/>}
      {daRiaprire && (
        <RiportaDaIncassareDialog fattura={daRiaprire} onClose={() => setDaRiaprire(null)} />
      )}
      {effectiveCompany?.id && (
        <AbbinaFattureCommesseDialog
          open={abbinaAperto}
          onOpenChange={setAbbinaAperto}
          companyId={effectiveCompany.id}
        />
      )}
    </>
  );
}

export default function DocumentiFiscaliList() {
  const t = useT();
  return (
    <ErrorBoundary title={t("Errore nella lista documenti fiscali")}>
      <DocumentiFiscaliHub />
    </ErrorBoundary>
  );
}

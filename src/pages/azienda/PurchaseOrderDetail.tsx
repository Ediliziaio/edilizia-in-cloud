import type { DatiNuovo } from "@/components/shared/TestataTelefono";
import { useTitoloScheda } from "@/lib/titoloScheda";
import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import { OdaScontoFinale } from "@/components/orders/OdaScontoFinale";
import { ConversazioniDocumentoDialog } from "@/components/conversazioni/ConversazioniDocumentoDialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CLASSE_DIALOG_CONFRONTO } from "@/components/acquisti/RiepilogoConfronto";
import { OriginaliOrdineConfronto } from "@/components/acquisti/OriginaliOrdineConfronto";
import { OrdineInBreve, type FatturatoOrdine } from "@/components/acquisti/OrdineInBreve";
import {riepilogoQuantitaDDT, type DocumentoQuantitaDDT} from "@/lib/ddt/riepilogoConsegne";
import { cn } from "@/lib/utils";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import "@/components/ui/fish-agent-pipeline.css"; // il quadratino arancione dell'icona accanto al titolo
import { documentiDb } from "@/lib/ddt/documentiPersistenti";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { PaginaDocumentoGenerale, useAspettoOperativo } from "@/components/orders/generali/design/ContestoOperativo";
import { DocumentoAnteprimaDialog } from "@/components/acquisti/DocumentoAnteprimaDialog";
import { StoricoAcquistiCard } from "@/components/acquisti/StoricoAcquistiCard";
import { AttivitaAcquistoCard } from "@/components/acquisti/AttivitaAcquistoCard";
import { attivitaOda } from "@/lib/acquisti/attivita";
import { OdaFornitoreCard } from "@/components/orders/OdaFornitoreCard";
import { OdaDettagliCard } from "@/components/orders/OdaDettagliCard";
import { documentoDaOrdineAcquisto } from "@/lib/documentiOperativi/daOrdineAcquisto";
import { noteOrdine } from "@/lib/acquisti/noteOrdine";
import { OdaNoteCard } from "@/components/orders/OdaNoteCard";
import { NumeroOdaModificabile } from "@/components/orders/NumeroOdaModificabile";
import { PurchaseOrderItemRow } from "@/components/orders/PurchaseOrderItemRow";
import { useResiduiDestinazioni } from "@/hooks/useControlloOrdiniDDT";
import { totaliRigheOda } from "@/lib/orders/articoloAcquisto";
import { OrdinaComunqueDialog } from "@/components/orders/OrdinaComunqueDialog";
import { ControlloDocumentoCard } from "@/components/orders/ControlloDocumentoCard";
import { type MisuraAperta } from "@/lib/acquisti/misureSuDocumenti";
import { useEffect, useRef, useState, lazy, Suspense } from "react";
import {
  ODA_STATUS_LABELS as STATUS_LABELS,
  ODA_STATUS_CHIP_VARIANT as STATUS_CHIP_VARIANT,
} from "@/lib/odaStatus";
import { useParams, Link } from "react-router-dom";
import { useDentroPopupDocumento, useIdDocumento, useNavigaDocumento, useParametriDocumento } from "@/lib/orders/documentoPopup";
import { useVociListinoFornitore } from "@/hooks/useListinoFornitore";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { letturaSenzaPrezzi } from "@/lib/acquisti/letturaSenzaPrezzi";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ArrowLeft, Loader2, Plus, Send, CheckCircle2, Package, XCircle, ExternalLink, FileCheck, ShieldCheck, Paperclip,
  AlertTriangle, ScanLine, ClipboardList, CalendarClock,
  PackageCheck, Pencil, FileDown, Mail, Eye, MoreHorizontal, ArrowLeftRight, Check } from "lucide-react";
import {
  QuotePageHeader,
  QuoteCard,
  QuoteChip,
} from "@/components/marketing/preventivi/ui/builderUI";
import { useQuery } from "@tanstack/react-query";
import { usePurchaseOrderDetail, usePurchaseOrders } from "@/hooks/usePurchaseOrders";
import type { DDTStato } from "@/hooks/useDDTRicezione";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useUfficioAcquistiAuthorization } from "@/hooks/useUfficioAcquistiAuthorization";
import { CollegaRicezioneDdt } from "@/components/warehouse/CollegaRicezioneDdt";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/formatters";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { ConfrontoConfermaOrdineDialog } from "@/components/orders/ConfrontoConfermaOrdineDialog";
import { VerificationHistoryCard } from "@/components/orders/VerificationHistoryCard";
import { NewDDTDialog } from "@/components/ddt/NewDDTDialog";
import { DDTStatusBadge, metaStatoDDT } from "@/components/ddt/DDTStatusBadge";
import { arrivoBolla, inAttesaDiArrivo, type ArrivoBolla } from "@/lib/ddt/arrivoBolla";
import { leggiQuoteRicezioni } from "@/lib/ddt/quoteRicezioni";
import { useContabilitaOda } from "@/hooks/useContabilitaOda";
import { OdaAccountingCard } from "@/components/orders/OdaAccountingCard";
import { OdaImpattoCommessaCard } from "@/components/orders/OdaImpattoCommessaCard";
import { CommessaCombobox } from "@/components/orders/CommessaCombobox";
import { OdaDocumentoCard } from "@/components/orders/OdaDocumentoCard";
import { ODA_ORIGINE_INFO, ODA_ORIGINE_LABELS, prossimiStatiOda } from "@/lib/odaOrigine";
import { type ComposeContext } from "@/pages/azienda/email/components/EmailComposeDialog";
import { emailPerOrdini } from "@/lib/suppliers/anagraficaFornitore";
import { buildOdaEmailBody, buildOdaEmailSubject } from "@/lib/odaEmail";
import { DocumentoEmailDialog } from "@/components/documentiOperativi/DocumentoEmailDialog";
import { recapitiFornitore } from "@/lib/documentiOperativi/fornitore";
import { nomeFileDocumento, type DocumentoOperativo } from "@/lib/documentiOperativi/modello";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";
import { useQueryClient } from "@tanstack/react-query";
import { contabilitaOda } from "@/lib/orders/odaContabilita";
import { queryKeys } from "@/lib/queryKeys";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// MP2 P1a: ricezione via scansione QR/barcode (lazy: trascina @zxing solo on-demand).
const OdaArrivoMerceSheet = lazy(() =>
  import("@/components/warehouse/OdaArrivoMerceSheet").then((m) => ({ default: m.OdaArrivoMerceSheet })),
);
const OdaReceiveSheet = lazy(() =>
  import("@/components/warehouse/OdaReceiveSheet").then((m) => ({ default: m.OdaReceiveSheet })),
);

const fmtEur = (n: number) => formatCurrency(n);

export function QuantitaDDTCollegato({ddt}: {ddt: DocumentoQuantitaDDT}) {
  const riepilogo = riepilogoQuantitaDDT(ddt);
  return <>{riepilogo === "0" ? "—" : riepilogo}</>;
}


const STATUS_ICONS: Record<string, React.ReactNode> = {
  inviato: <Send className="h-3.5 w-3.5" />,
  confermato: <CheckCircle2 className="h-3.5 w-3.5" />,
  ricevuto: <Package className="h-3.5 w-3.5" />,
  annullato: <XCircle className="h-3.5 w-3.5" />,
};

export default function PurchaseOrderDetail() {
  return <PaginaDocumentoGenerale><ContenutoPurchaseOrderDetail /></PaginaDocumentoGenerale>;
}

function ContenutoPurchaseOrderDetail() {
  const t = useT();
  const sezioneDdt = useRef<HTMLElement>(null);
  const { odaId: odaIdIndirizzo } = useParams();
  const odaId = useIdDocumento(odaIdIndirizzo);
  const navigate = useNavigaDocumento();
  const inPopup = useDentroPopupDocumento();
  const aspettoGenerale = useAspettoOperativo();
  const { effectiveCompany, user } = useAuth();
  const { order, isLoading, items, isItemsLoading, addItem, updateItem, deleteItem, impostaIvaRighe } = usePurchaseOrderDetail(odaId || null);
  useTitoloScheda(order?.oda_number);
  const { data: residuiDestinazioni } = useResiduiDestinazioni(effectiveCompany?.id,
    odaId && items.some(i => i.destinazioni_previste?.length) ? [odaId] : []);
  // Prezzi d'acquisto del fornitore: alimentano il suggerimento sulle righe.
  const { voci: vociFornitore } = useVociListinoFornitore(
    (order as { supplier_id?: string | null } | undefined)?.supplier_id ?? null,
  );
  const { updateStatus, update } = usePurchaseOrders({ elenco: false });

  const [ordineFiltroResidui, setOrdineFiltroResidui] = useState<string | null>(null);
  const [corpo, setCorpo] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  // Telefono: gli articoli si leggono in elenco; la tabella completa si apre per modificarli.
  const [tabellaSuTelefono, setTabellaSuTelefono] = useState(false);
  const [previewOpen,setPreviewOpen]=useState(false);
  const [originaleFornitoreAperto, setOriginaleFornitoreAperto] = useState(false);
  const [conversazioniOpen, setConversazioniOpen] = useState(false);

  // AI Verification
  const [verifyDialogOpen, setVerifyDialogOpen] = useState(false);
  const [verificaDocumentoId,setVerificaDocumentoId]=useState<string>();

  // M4 — DDT ricezione (nuovo wizard procedurale)
  const [ddtDialogOpen, setDdtDialogOpen] = useState(false);
  const [receiveScanOpen, setReceiveScanOpen] = useState(false);
  // ?arrivo=1: chi arriva dalla commessa con «Merce arrivata» trova già aperto l'arrivo.
  const parametri = useParametriDocumento();
  const [arrivoOpen, setArrivoOpen] = useState(parametri.get("arrivo") === "1");
  const mostraResiduo = parametri.get("vista") === "fornitura";
  const ordineCaricato = !!order && !isLoading;
  useEffect(() => {
    if (!mostraResiduo || !ordineCaricato) return;
    const sezione = document.getElementById("fornitura-oda");
    sezione?.focus({ preventScroll: true });
    sezione?.scrollIntoView({ block: "start" });
  }, [mostraResiduo, ordineCaricato, odaId]);

  // Invio al fornitore: si usa il compositore email dell'app, lo stesso di
  // contatti/opportunita'/commesse, cosi' l'ordine parte dalla casella
  // aziendale, il testo si puo' modificare e la risposta del fornitore torna
  // nella posta invece che in un buco nero.
  const [sendOpen, setSendOpen] = useState(false);
  const [sendMode, setSendMode] = useState<"testo" | "pdf">("testo");
  const [editingNotesId,setEditingNotesId]=useState<string|null>(null);
  const [editingDetailsId, setEditingDetailsId] = useState<string | null>(null);
  const [misureAperte, setMisureAperte] = useState<{ righe: MisuraAperta[]; poi: () => void } | null>(null);
  // Prima di mandare un ordine: l'email parte prima del cambio di stato, quindi il blocco va guardato prima dell'invio.
  const controllaMisure = async (poi: () => void) => {
    if (order?.status !== "bozza") { poi(); return; }
    const { data, error } = await (supabase.rpc as unknown as (f: string, a: object) => Promise<{ data: MisuraAperta[] | null; error: { message: string } | null }>)(
      "oda_misure_da_confermare", { p_po: order.id });
    if (error) { toast.error(t("Non riesco a controllare le misure"), { description: error.message }); return; }
    if (data?.length) setMisureAperte({ righe: data, poi });
    else poi();
  };
  const openSend = (mode: "testo" | "pdf") => { void controllaMisure(() => {setSendMode(mode);setSendOpen(true);}); };
  const queryClient = useQueryClient();
  // Incidenza acquisti/vendita = dato di margine; costi e fatture = dato di
  // costo. Chi lavora solo sugli ordini (magazzino) non deve vederli.
  const permissions = usePermissions();
  const acquisti = useUfficioAcquistiAuthorization();
  const puoRegistrareDDT = !permissions.solaLettura
    && (permissions.isAdmin || permissions.canEditOrders || permissions.canEditWarehouse || permissions.canManagePurchasing);
  const confirm = useConfirm();

  const origineOrdine = useQuery({
    queryKey: ["rdo-origine-ordine", effectiveCompany?.id, odaId],
    enabled: !!odaId && !!effectiveCompany?.id,
    queryFn: async () => {
      const { data, error } = await supabase.from("supplier_rfqs").select("id, rfq_number, supplier_id_aggiudicato")
        .eq("company_id", effectiveCompany!.id).eq("purchase_order_id", odaId!).maybeSingle();
      if (error) throw error;
      if (!data?.supplier_id_aggiudicato) return data ? { ...data, haOriginale: false } : data;
      // «Apri l’originale» solo se l'offerta vinta ha davvero un file o un'email con allegati.
      const { data: offerte, error: erroreOfferta } = await supabase.from("supplier_rfq_suppliers").select("allegato_url, email_inbox_id")
        .eq("rfq_id", data.id).eq("supplier_id", data.supplier_id_aggiudicato);
      if (erroreOfferta) throw erroreOfferta;
      return { ...data, haOriginale: (offerte ?? []).some((o) => !!o.allegato_url || !!o.email_inbox_id) };
    },
  });
  const contabilita = useContabilitaOda(odaId ?? "", order?.status ?? "bozza", permissions.canViewCosts);
  const ddtOrdine = useQuery({
    queryKey: ["ddt-ricezione", odaId],
    queryFn: async () => {
      const campiDDT = "*,righe_quantita:ddt_righe(id,quantita,unita_misura,movimento_id,arrivo_registrato_il),consegne:ddt_consegne(id,riga_id,tipo,quantita,unita_misura,destinazione,consegna_origine_id,warehouses(name))";
      const { data, error } = await supabase.from("ddt_ricezione").select(campiDDT).eq("company_id", order!.company_id).eq("purchase_order_id", odaId!).order("data_ricezione", { ascending: false });
      if (error) throw error;
      const legami = await loadCatalogPages<{ id: string; ddt_id: string }>((a, b) => documentiDb.from("ddt_ordini_collegati").select("id,ddt_id").eq("company_id", order!.company_id).eq("purchase_order_id", odaId!).order("ddt_id").range(a, b));
      const legate = legami.map((r) => ({ ddt_ricezione_id: r.ddt_id }));
      const note = new Set((data ?? []).map((d) => d.id));
      const altre = [...new Set((legate ?? []).map((r) => r.ddt_ricezione_id))].filter((id) => !note.has(id));
      const { data: extra, error: errExtra } = altre.length
        ? await supabase.from("ddt_ricezione").select(campiDDT).eq("company_id", order!.company_id).in("id", altre)
        : { data: [] as typeof data, error: null as typeof error };
      if (errExtra) throw errExtra;
      const bolle = [...(data ?? []), ...(extra ?? [])].sort((a, b) => String(b.data_ricezione).localeCompare(String(a.data_ricezione)));
      // Quanto è arrivato: consegne confermate, più la merce entrata prima e poi collegata alla bolla.
      const quote = bolle.some((d) => inAttesaDiArrivo(d.stato)) ? await leggiQuoteRicezioni(order!.company_id).catch((): null => null) : undefined;
      return bolle.map((d) => {
        const merce = d as unknown as { righe_quantita?: Parameters<typeof arrivoBolla>[0]; consegne?: Parameters<typeof arrivoBolla>[1] };
        return { ...d, arrivo: arrivoBolla(merce.righe_quantita ?? [], merce.consegne ?? [], quote) };
      });
    },
    enabled: !!odaId && !!order,
  });

  const ddtList = ddtOrdine.data ?? [];
  // Gli stessi stati delle righe (calcolati da ciò che è stato confermato), non quelli scritti a mano.
  const riepilogoBolle = [...(ddtList as { stato: DDTStato; arrivo: ArrivoBolla }[])
    .reduce((conteggi, d) => {
      const { label } = metaStatoDDT(d.stato, d.arrivo);
      return conteggi.set(label, (conteggi.get(label) ?? 0) + 1);
    }, new Map<string, number>())].map(([label, n]) => `${t(label)} ${n}`).join(" · ");
  const richiestaOrigine = origineOrdine.data;

  if (isLoading) {
    return (
      <div className="space-y-3 pb-10">
        <div className="space-y-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground mb-4">{t("Ordine non trovato")}</p>
        <Button variant="outline" onClick={() => navigate("/azienda/ordini?tab=acquisto")}>{t("Torna alla lista")}</Button>
      </div>
    );
  }

  const supplier = order.suppliers;
  const condizioniFornitore = recapitiFornitore({...supplier,id:order.supplier_id,name:supplier?.name || "Fornitore"}).pagamento;
  const totaliRighe = totaliRigheOda(items);
  const importiInAttesa = items.length > 0 && totaliRighe.daConfermare === items.length;
  const origine = (order as { origine?: string }).origine ?? "email";
  const infoOrigine = ODA_ORIGINE_INFO[origine] ?? ODA_ORIGINE_INFO.email;
  // I passaggi dipendono da come si e' ordinato: chi compra al banco ha gia'
  // la merce, "inviato" e "confermato" sarebbero due clic per finta.
  const arrivato = ddtList.length > 0 || items.some((i) => Number(i.quantity_received ?? 0) > 0);
  // Solo i passaggi che il server consente: invio e conferma, ricezione, il resto è modifica.
  const nextStatuses = prossimiStatiOda(order.status, origine, arrivato).filter((stato) => acquisti.statoOrdine(stato));

  // Oggetto e corpo precompilati per il compositore: sono solo una bozza, chi
  // invia li puo' riscrivere come vuole prima di mandare.
  const datiEmail = {
    odaNumber: order.oda_number,
    fornitoreNome: supplier?.name ?? null,
    aziendaNome: effectiveCompany?.name ?? null,
    dataEmissione: order.issue_date,
    consegnaPrevista: order.expected_delivery_date,
    pagamento: order.payment_terms,
    commessaCodice: order.orders?.order_code ?? null,
    codiceCliente: supplier?.codice_cliente ?? null,
    note: noteOrdine(order.notes),
    subtotal: Number(order.subtotal),
    vatTotal: Number(order.vat_total),
    inversioneContabile: (order.document_details as { inversioneContabile?: unknown } | null)?.inversioneContabile === true,
    total: Number(order.total),
    righe: items.map((i) => ({
      description: i.description,
      dettaglio: i.misure_testo ?? null,
      quantity: i.quantity,
      unit_of_measure: i.unit_of_measure,
      unit_price: i.unit_price,
      line_total: Number(i.line_total),
      sku: (i as { sku?: string | null }).sku ?? null,
    })),
  };
  const composeContext: ComposeContext = {
    mode: "new",
    // A chi va l'ordine: email per gli ordini, poi referente degli ordini, poi l'email generale.
    initialTo: emailPerOrdini(supplier) ? [emailPerOrdini(supplier)!] : [],
    initialSubject: buildOdaEmailSubject(datiEmail),
    initialBodyHtml: buildOdaEmailBody(datiEmail),
  };
  const documentoInvio: DocumentoOperativo = documentoDaOrdineAcquisto({...order,suppliers:supplier},items);
  // Chi non vede i prezzi non modifica le righe: salverebbe un prezzo vuoto al posto di quello vero.
  const senzaPrezzi = letturaSenzaPrezzi();
  const canEdit = !senzaPrezzi && permissions.canEditOrders && ["bozza", "inviato", "confermato", "parziale", "ricevuto"].includes(order.status)
    && (order.status === "bozza" ? acquisti.crea : acquisti.modifica);
  const isEditable = canEdit && parametri.get("modifica") === "1";
  const mostraRicezione = !isEditable && order.status !== "annullato";
  // In lettura la colonna dello sconto c'è solo se una riga ne ha uno: tutta di trattini rubava spazio al totale.
  const conSconti = isEditable || items.some((i) => Number(i.discount_percent) > 0 || Number(i.discount_fixed) > 0 || Number(i.global_discount_amount) > 0);
  const colonnePrimaDelTotale = 4 + (isEditable ? 1 : 0) + (mostraRicezione ? 2 : 0) + (conSconti ? 1 : 0);
  const soloResidui = mostraRicezione && ordineFiltroResidui === order.id;
  const daRicevere = (item: (typeof items)[number]) => Number(item.quantity_received ?? 0) < Number(item.quantity);
  const articoliVisibili = soloResidui ? items.filter(daRicevere) : items;

  const righeInSalvataggio = addItem.isPending || updateItem.isPending || deleteItem.isPending || update.isPending;
  const editingDetails = editingDetailsId === order.id;
  const documentBusy = righeInSalvataggio || isItemsLoading || editingDetails || editingNotesId === order.id;

  const downloadPdf = async () => {
    if (!effectiveCompany || downloadingPdf || documentBusy) return;
    setDownloadingPdf(true);
    try {
      const { generaPdfOperativo } = await import("@/lib/documentiOperativi/pdf");
      const blob = await generaPdfOperativo(documentoInvio, effectiveCompany);
      scaricaBlob(blob, nomeFileDocumento(documentoInvio));
    } catch (error) {
      toast.error(t("Impossibile scaricare il PDF"), {
        description: error instanceof Error ? error.message : t("Riprova tra qualche secondo."),
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleCommessaChange = (nuovaCommessa: string | null) => {
    if (nuovaCommessa === order.order_id) return;
    update.mutate(
      { id: order.id, updates: {
        order_id: nuovaCommessa,
        ...(!nuovaCommessa && documentoInvio.destinazioneTipo === "cantiere" ? {
          delivery_address: null,
          document_details: {
            ...(order.document_details && typeof order.document_details === "object" && !Array.isArray(order.document_details) ? order.document_details : {}),
            destinazioneTipo: "magazzino",
          },
        } : {}),
      } },
      {
        onSuccess: async () => {
          // Coerenza finanziaria: il costo nato da questo
          // ordine deve stare sulla stessa commessa, altrimenti
          // la marginalita' del cantiere legge un dato vecchio.
          const { error } = await supabase
            .from("company_costs")
            .update({ order_id: nuovaCommessa })
            .eq("purchase_order_id", order.id).eq("company_id", order.company_id);
          if (error) {
            toast.error(t("Commessa aggiornata, ma il costo collegato no"), {
              description: error.message,
            });
          } else {
            queryClient.invalidateQueries({ queryKey: ["oda-impatto-commessa"] });
            queryClient.invalidateQueries({ queryKey: ["oda-contabilita", order.id] });
          }
        },
      },
    );
  };

  const handleStatusChange = async (ns: string) => {
    // «Segna come ricevuto» carica da solo tutto ciò che manca: su un ordine arrivato in parte
    // va detto prima, perché entra in magazzino e fa nascere il costo.
    if (ns === "ricevuto" && (isItemsLoading || items.some((i) => Number(i.quantity_received ?? 0) < Number(i.quantity)))) {
      const tutto = await confirm({
        title: t("Segnare tutto come ricevuto?"),
        description: t("Di {oda_number} non risulta arrivata tutta la merce: le quantità che mancano verranno registrate come ricevute. Se ne è arrivata solo una parte, usa «Arrivata merce».", { oda_number: String(order.oda_number ?? "") }),
        confirmLabel: t("Registra tutto"),
        cancelLabel: t("Indietro"),
      });
      if (!tutto) return;
    }
    if (order.status === "bozza" && ns !== "annullato") {
      await controllaMisure(() => cambiaStato(ns));
      return;
    }
    cambiaStato(ns);
  };
  const cambiaStato = (ns: string) => {
    updateStatus.mutate({
      id: order.id,
      status: ns,
      // Senza questa data la riga "Consegna effettiva" nel riquadro info non
      // compariva mai: nessuno la scriveva, ne' qui ne' nella mutation.
      ...(ns === "ricevuto" ? { actual_delivery_date: format(new Date(), "yyyy-MM-dd") } : {}),
    }, {
      onSuccess: (esito) => {
        // Il costo NON si crea piu' qui: lo genera il trigger sul database
        // (migration 20280117000000) al passaggio a "ricevuto", cosi' anche
        // scanner, DDT e percorsi futuri lo producono — prima solo questo
        // pulsante lo faceva, e un ordine ricevuto via scan non esisteva per
        // la cassa. Qui resta solo il refresh della scheda Contabilita'.
        if (ns === "ricevuto") {
          queryClient.invalidateQueries({ queryKey: ["oda-contabilita", order.id] });
          // il costo nasce solo con l'ordine completo: con righe mancanti non c'è
          if (Number(order.subtotal) > 0 && (esito as { completo?: boolean } | undefined)?.completo !== false) {
            toast.success(t("Merce ricevuta"), {
              description: t("Costo registrato in Costi Aziendali con la scadenza dei termini di pagamento."),
            });
          }
        }
      },
    });
  };

  // In testata restano Modifica, Arrivata merce e il passo principale: il resto nel menu.
  const arrivoPossibile = ["inviato", "confermato", "parziale"].includes(order.status);
  const statiPrincipali = nextStatuses.filter((ns) => ns !== "annullato" && !(ns === "inviato" && origine === "email"));
  const attendeConferma = order.status === "inviato" && canEdit && acquisti.conferma;
  const registraConferma = async () => {
    const ricevuta = await confirm({
      title: t("Conferma ricevuta dal fornitore?"),
      description: t("Registra la conferma dell’ordine {oda_number} dopo aver verificato prezzi, quantità e consegna.", { oda_number: String(order.oda_number ?? "") }),
      confirmLabel: t("Registra conferma"),
      cancelLabel: t("Indietro"),
    });
    if (ricevuta) await handleStatusChange("confermato");
  };
  const puoAnnullare = nextStatuses.includes("annullato");
  const chiediAnnullo = async () => {
    if (await confirm({
      title: t("Annullare l'ordine?"),
      description: t("{oda_number} non sarà più valido e le righe tornano da ordinare.", { oda_number: String(order.oda_number ?? "") }),
      confirmLabel: t("Annulla l'ordine"),
      cancelLabel: t("Tienilo"),
      variant: "destructive",
    })) handleStatusChange("annullato");
  };
  const vociMenu: Array<{ id: string; etichetta: string; icona: React.ReactNode; azione: () => void }> = [
    ...(!attendeConferma && order.status !== "bozza" && order.status !== "annullato"
      ? [{ id: "verifica", etichetta: t("Confronta conferma"), icona: <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />, azione: () => setVerifyDialogOpen(true) }]
      : []),
    ...(arrivoPossibile
      ? [{ id: "scansione", etichetta: t("Ricevi via scansione"), icona: <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />, azione: () => setReceiveScanOpen(true) }]
      : []),
    ...(nextStatuses.includes("inviato") && origine === "email"
      ? [{ id: "voce", etichetta: t("Già ordinato a voce"), icona: STATUS_ICONS.inviato, azione: (): void => { void handleStatusChange("inviato"); } }]
      : []),
    ...(order.status !== "bozza"
      ? statiPrincipali.filter(ns => ns !== "confermato").map((ns) => ({ id: ns, etichetta: ns === "ricevuto" ? t("Segna ordine come ricevuto") : t("Segna: {valore}", { valore: String(STATUS_LABELS[ns] ?? ns).toLowerCase() }), icona: STATUS_ICONS[ns], azione: (): void => { void handleStatusChange(ns); } }))
      : []),
  ];

  const apriConfrontoDdt = (id: string) => navigate(`/azienda/ddt/${id}?confronto=ordini&oda=${encodeURIComponent(order.id)}`);
  const mostraAzioneDdt = !ddtOrdine.isLoading && (ddtOrdine.isError || ddtList.length > 0 || (puoRegistrareDDT && order.status !== "annullato"));
  const apriSezione = (id: string) => document.getElementById(id)?.scrollIntoView({ block: "start" });
  const rdo = richiestaOrigine ? `/azienda/richieste-offerta/${richiestaOrigine.id}` : null;
  // Da telefono il passo che tocca adesso è il bottone in fondo alla testata; tutto il resto sta nel «⋯».
  const primoStato = order.status === "bozza" ? statiPrincipali[0] : undefined;
  const principaleTelefono: DatiNuovo | undefined = isEditable ? undefined
    : order.status === "bozza" && origine === "email" && !senzaPrezzi ? { etichetta: t("Invia ordine"), icona: Send, disabled: documentBusy, onClick: () => openSend("pdf") }
    : attendeConferma ? { etichetta: t("Registra conferma fornitore"), icona: Check, disabled: updateStatus.isPending || documentBusy, onClick: () => void registraConferma() }
    : arrivoPossibile ? { etichetta: t("Arrivata merce"), icona: PackageCheck, onClick: () => setArrivoOpen((a) => !a) }
    : primoStato ? { etichetta: infoOrigine.azione, icona: Check, disabled: updateStatus.isPending, onClick: () => void handleStatusChange(primoStato) } : undefined;
  const mostraContabilita = permissions.canViewCosts && order.status !== "bozza" && order.status !== "annullato";
  const fattureOrdine = contabilita.data?.fatture ?? [];
  const fatturato: FatturatoOrdine = contabilita.isError ? { lettura: "errore" }
    : !contabilita.data ? { lettura: "caricamento" }
    : contabilita.data.daVerificare ? { lettura: "verifica" }
    : { lettura: "pronto", conto: contabilitaOda(Number(order.total), fattureOrdine, []) };

  return (
    <div className="riquadri-commessa space-y-3">
      <QuotePageHeader
        compatta
        pagina
        azioniInRiga={isEditable}
        principale={principaleTelefono}
        leading={!inPopup && !aspettoGenerale ? (
          <Button variant="ghost" size="sm" onClick={() => navigate("/azienda/ordini?tab=acquisto")} aria-label={t("Torna alla lista Ordini d'Acquisto")}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
        ) : undefined}
        stato={
          <QuoteChip variant={STATUS_CHIP_VARIANT[order.status] || "default"}>
            {t(STATUS_LABELS[order.status] || order.status)}
          </QuoteChip>
        }
        chips={
          <>
            {order.orders?.order_code ? (
              <Link to={`/azienda/ordini/${order.order_id}`} className="inline-flex">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-800 hover:bg-blue-200 transition-colors">
                  {t("Ord.")} {order.orders.order_code} <ExternalLink className="h-3 w-3" />
                </span>
              </Link>
            ) : null}
            {order.ticket_id && <Link to={`/azienda/assistenza/${order.ticket_id}`} className="text-xs text-primary underline">{t("Assistenza / manutenzione")}</Link>}
            {!order.order_id && !order.ticket_id && <span className="text-xs">{t("Magazzino")}</span>}
            {order.expected_delivery_date && <span className="text-xs">
              {t("Consegna")} {format(new Date(order.expected_delivery_date), "dd/MM/yyyy")}
              {order.expected_delivery_date < format(new Date(), "yyyy-MM-dd") && !["bozza", "ricevuto", "annullato"].includes(order.status) && ` · ${t("In ritardo")}`}
            </span>}
            {/* Come e' stato comprato: spiega perche' i pulsanti sono quelli
                e non altri. Sugli ordini vecchi e' sempre "Email". */}
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
              {t(ODA_ORIGINE_LABELS[origine] ?? origine)}
            </span>
          </>
        }
        title={<NumeroOdaModificabile odaId={order.id} companyId={order.company_id} numero={order.oda_number} puoModificare={isEditable} />}
        subtitle={supplier?.name ? t("Fornitore: {name}", { name: String(supplier.name ?? "") }) : undefined}
        icon={<ClipboardList className="h-5 w-5" />}
        actions={
          <>
            {isEditable ? <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={documentBusy} onClick={()=>navigate(`/azienda/ordini-acquisto/${order.id}`)}><ArrowLeft aria-hidden="true"/>{t("Torna all’ordine")}</Button> : <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={()=>setConversazioniOpen(true)}>{t("Conversazioni")}</Button>}
            {order.status === "bozza" && origine === "email" && !senzaPrezzi && !isEditable && <Button size="sm" className={cn(BOTTONE_SECONDARIO, "max-md:hidden")} disabled={documentBusy} onClick={()=>openSend("pdf")}>{t("Invia ordine")}</Button>}
            {attendeConferma && !isEditable && (
              <Button size="sm" className={cn(BOTTONE_SECONDARIO, "max-md:hidden")} disabled={updateStatus.isPending || documentBusy}
                onClick={() => void registraConferma()}>
                {STATUS_ICONS.confermato} {t("Registra conferma fornitore")}
              </Button>
            )}
            {arrivoPossibile && !attendeConferma && !isEditable && (
              <Button size="sm" variant={attendeConferma ? "outline" : "default"} className={cn(BOTTONE_SECONDARIO, "max-md:hidden")} aria-expanded={arrivoOpen} onClick={() => setArrivoOpen((a) => !a)}>
                <PackageCheck aria-hidden="true" />
                {t("Arrivata merce")}
              </Button>
            )}
            {!isEditable && <NuovaAttivitaCollegata kind="purchase_orders" id={order.id} className={BOTTONE_SECONDARIO} />}
            {!isEditable && order.status === "bozza" && statiPrincipali.map((ns) => (
              <Button key={ns} size="sm" className={BOTTONE_SECONDARIO} onClick={() => handleStatusChange(ns)} disabled={updateStatus.isPending}>
                {STATUS_ICONS[ns]}
                {/* Dalla bozza il pulsante parla la lingua di come si e'
                    comprato: "Registra acquisto" al banco, "Ordine confermato" online. */}
                {infoOrigine.azione}
              </Button>
            ))}
            {(!senzaPrezzi || mostraAzioneDdt || vociMenu.length > 0 || puoAnnullare) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO}><MoreHorizontal aria-hidden="true" />{t("Altre azioni")}</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {!senzaPrezzi && <>
                    {canEdit && !isEditable && <DropdownMenuItem disabled={documentBusy} onSelect={()=>navigate(`/azienda/ordini-acquisto/${order.id}?modifica=1`)}><Pencil className="mr-2 size-4"/>{t("Modifica ordine")}</DropdownMenuItem>}
                    <DropdownMenuLabel>{t("Documenti")}</DropdownMenuLabel>
                    <DropdownMenuItem disabled={documentBusy || !effectiveCompany} onSelect={()=>setPreviewOpen(true)}><Eye className="mr-2 size-4"/>{t("Anteprima PDF")}</DropdownMenuItem>
                    <DropdownMenuItem disabled={downloadingPdf || documentBusy || !effectiveCompany} onSelect={()=>void downloadPdf()}><FileDown className="mr-2 size-4"/>{t("Scarica PDF")}</DropdownMenuItem>
                    <DropdownMenuItem disabled={documentBusy} onSelect={()=>openSend("pdf")}><Paperclip className="mr-2 size-4"/>{t("Email con PDF")}</DropdownMenuItem>
                    {arrivoPossibile && attendeConferma && <DropdownMenuItem onSelect={()=>setArrivoOpen(a=>!a)}><PackageCheck className="mr-2 size-4"/>{t("Arrivata merce")}</DropdownMenuItem>}
                    <DropdownMenuItem disabled={documentBusy} onSelect={() => openSend("testo")}><Mail className="mr-2 size-4" aria-hidden="true" />{t("Email con testo")}</DropdownMenuItem>
                    {(attendeConferma || !!order.attachment_url) && !vociMenu.some(v => v.id === "verifica") && <DropdownMenuItem onSelect={() => setVerifyDialogOpen(true)}><ShieldCheck className="mr-2 size-4" aria-hidden="true" />{t("Confronta conferma")}</DropdownMenuItem>}
                    {(mostraAzioneDdt || vociMenu.length > 0 || puoAnnullare) && <DropdownMenuSeparator />}
                  </>}
                  {(mostraAzioneDdt || vociMenu.length > 0) && <DropdownMenuLabel>{t("Ordine e consegne")}</DropdownMenuLabel>}
                  {mostraAzioneDdt && <DropdownMenuItem onSelect={() => { if (ddtOrdine.isError) void ddtOrdine.refetch(); else if (ddtList.length === 1) apriConfrontoDdt(ddtList[0].id); else if (ddtList.length > 1) sezioneDdt.current?.scrollIntoView({ block: "start" }); else setDdtDialogOpen(true); }}><FileCheck className="h-3.5 w-3.5" aria-hidden="true" /><span className="ml-2">{ddtOrdine.isError ? t("Riprova a caricare le bolle") : ddtList.length ? t("Bolle collegate") : t("Registra bolla")}</span></DropdownMenuItem>}
                  {/* Un ordine può arrivare con più bolle: finché manca merce si registra anche la prossima. */}
                  {puoRegistrareDDT && arrivoPossibile && !ddtOrdine.isError && ddtList.length > 0 && <DropdownMenuItem onSelect={() => setDdtDialogOpen(true)}><Plus className="mr-2 size-4" aria-hidden="true" />{t("Registra bolla")}</DropdownMenuItem>}
                  {vociMenu.map((v) => (
                    <DropdownMenuItem key={v.id} className="[&>svg]:mr-2 [&>svg]:size-4" disabled={updateStatus.isPending} onSelect={v.azione}>{v.icona}{v.etichetta}</DropdownMenuItem>
                  ))}
                  {puoAnnullare && (vociMenu.length > 0 || mostraAzioneDdt || !senzaPrezzi) && <DropdownMenuSeparator />}
                  {puoAnnullare && (
                    <DropdownMenuItem className="text-destructive focus:text-destructive" disabled={updateStatus.isPending} onSelect={() => void chiediAnnullo()}>
                      <XCircle className="mr-2 size-4" aria-hidden="true" />{t("Annulla ordine")}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
      />

      {isEditable && <p role="status" className="rounded-lg border bg-blue-50 px-3 py-2 text-sm text-blue-900">{t("Modifica ordine: le righe si salvano quando esci dal campo. Salva o annulla le sezioni aperte prima di tornare all’ordine.")}</p>}
      {!senzaPrezzi && (editingDetails || editingNotesId === order.id) && <p role="status" className="rounded-lg border border-orange-200 bg-card px-3 py-2 text-xs">{t("Salva o annulla le modifiche aperte prima di preparare il PDF o l’email.")}</p>}

      {!isEditable && (
        <OrdineInBreve
          righe={items} caricamentoRighe={isItemsLoading} seguito={order.status !== "bozza" && order.status !== "annullato"}
          totale={senzaPrezzi ? undefined : totaliRighe.totale} importoDaConfermare={importiInAttesa}
          fatturato={mostraContabilita ? fatturato : undefined}
          richiesta={rdo ? { testo: richiestaOrigine?.rfq_number || t("Apri la richiesta"), apri: () => navigate(rdo) }
            : origineOrdine.isError ? { testo: t("Lettura non disponibile") } : undefined}
          originale={order.attachment_url ? { testo: t("Apri l’originale"), apri: () => setOriginaleFornitoreAperto(true) }
            : rdo && richiestaOrigine && "haOriginale" in richiestaOrigine && richiestaOrigine.haOriginale && permissions.canViewCosts
              ? { testo: t("Apri l’originale"), apri: () => navigate(`${rdo}?originale=aggiudicata`) }
              : { testo: t("non allegato") }}
          bolle={ddtOrdine.isLoading ? { testo: t("Caricamento…") }
            : ddtOrdine.isError ? { testo: t("Non lette: riprova"), apri: () => void ddtOrdine.refetch() }
            : ddtList.length === 1 ? { testo: ddtList[0].numero_ddt || t("Apri la bolla"), apri: () => navigate(`/azienda/ddt/${ddtList[0].id}`) }
            : ddtList.length > 1 ? { testo: t("{n} bolle", { n: ddtList.length }), apri: () => sezioneDdt.current?.scrollIntoView({ block: "start" }) }
            : puoRegistrareDDT && order.status !== "annullato" && order.status !== "bozza" ? { testo: t("Registra bolla"), aggiungi: true, apri: () => setDdtDialogOpen(true) }
            : { testo: t("nessuna") }}
          fatture={!mostraContabilita || contabilita.isLoading || contabilita.isError ? undefined
            : fattureOrdine.length === 1 ? { testo: t("n. {numero}", { numero: fattureOrdine[0].numero_fattura ?? "—" }), apri: () => navigate(`/azienda/documenti/fatture-ricevute?fattura=${encodeURIComponent(fattureOrdine[0].id)}`) }
            : fattureOrdine.length > 1 ? { testo: t("{n} documenti", { n: fattureOrdine.length }), apri: () => apriSezione("contabilita-fornitura-oda") }
            : { testo: t("nessuna") }}
        />
      )}
      <AttivitaAcquistoCard attivita={attivitaOda({status:order.status,prezziPendenti:totaliRighe.daConfermare,righe:items.length,email:documentoInvio.destinatario.email,consegna:order.expected_delivery_date,conferma:!!order.attachment_url})}/>

      {/* Da 1280 px la colonna di destra sta accanto a tutto: DDT e contabilità salgono sotto le note
          invece di aspettare che finisca. Sul telefono i riquadri restano in quest'ordine.
          In modifica gli articoli prendono tutta la larghezza: coi campi la tabella è più larga della
          colonna e il totale restava fuori, a destra. */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_auto_1fr]">
        <div className={cn("min-w-0", isEditable && "xl:col-span-2")}>
          {/* La tabella arriva ai bordi, quindi il riquadro non ha rientro: titolo, testi e colonne lo mettono da sé, uguale agli altri. */}
          <QuoteCard noHeader className="!p-0">
            <div className="box-content flex min-h-[2.125rem] flex-wrap items-center justify-between gap-3 px-4 pb-2 pt-3">
              <h3 className="flex items-center gap-2 text-[15px] font-bold leading-5 text-slate-900">
                <span data-ui="card-barra" className="block w-1 h-4 rounded-sm bg-gradient-to-b from-orange-500 to-eic-amber" />
                <span className="text-orange-500"><Package className="h-4 w-4" /></span>
                {t("Articoli")}
              </h3>
              {mostraRicezione && (soloResidui || items.some(daRicevere)) && <Button variant="outline" size="sm" aria-pressed={soloResidui}
                onClick={() => setOrdineFiltroResidui(soloResidui ? null : order.id)}>
                {t("Solo righe da ricevere")}
              </Button>}
              {isEditable && order.status !== "ricevuto" && <>
                <Button size="sm" variant="outline" className="ml-auto" disabled={documentBusy} onClick={() => setCorpo(true)}>+ Fornitura a corpo</Button>
                <Dialog open={corpo} onOpenChange={v => { if (!addItem.isPending) setCorpo(v); }}>
                  <DialogContent>
                    <DialogHeader><DialogTitle>Fornitura a corpo</DialogTitle>
                      <DialogDescription>Un solo importo per tutte le voci. Per registrare i pezzi separatamente scrivi una quantità e un articolo per riga, ad esempio 7 travi.</DialogDescription>
                    </DialogHeader>
                    <form className="grid gap-4" onSubmit={async e => {
                      e.preventDefault();
                      if (addItem.isPending) return;
                      const form = new FormData(e.currentTarget);
                      const description = String(form.get("voci") ?? "").trim();
                      const prezzo = numeroScritto(String(form.get("totale") ?? "")) ?? 0;
                      if (!description || !(prezzo > 0)) return;
                      try {
                        const base = {purchase_order_id:order.id, description, quantity:1,
                          unit_of_measure:"corpo",unit_price:prezzo,price_pending:false,
                          vat_rate: documentoInvio.inversioneContabile ? 0 : Number(form.get("iva")),
                          sort_order: Math.max(0,...items.map(i=>i.sort_order ?? 0))+1};
                        if (form.has("separa")) {
                          const righe = description.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(s=>s.match(/^([1-9]\d{0,5})\s+(.+)$/));
                          if (righe.some(r=>!r)) {
                            toast.error("Indica su ogni riga prima il numero intero di pezzi e poi il materiale.");
                            return;
                          }
                          await addItem.mutateAsync([{...base,description:"Fornitura a corpo · materiali sotto elencati"},
                            ...righe.map((r,i)=>({...base,description:r![2],quantity:Number(r![1]),unit_of_measure:"pz",
                              unit_price:0,sort_order:base.sort_order+i+1,notes:"Prezzo incluso nella fornitura a corpo"}))]);
                        } else await addItem.mutateAsync(base);
                        setCorpo(false);
                      } catch { /* Il messaggio viene mostrato dalla mutation. */ }
                    }}>
                      <label>Articoli e quantità<textarea name="voci" required rows={6} className="block w-full rounded-md border p-2" placeholder={"7 travi HEB 140\n2 tubolari\n4 piastre da saldare"} /></label>
                      <label><input type="checkbox" name="separa" /> Crea righe separate per i materiali a prezzo incluso, oltre alla riga con il totale</label>
                      <label>Totale imponibile (€)<input name="totale" inputMode="decimal" required pattern="[0-9]+([.,][0-9]{1,2})?|[0-9]{1,3}([.][0-9]{3})+(,[0-9]{1,2})?" title="1.250,50" placeholder="390,00" className="block w-full rounded-md border p-2" /></label>
                      {!documentoInvio.inversioneContabile && <label>IVA (%)<input type="number" name="iva" min="0" max="100" step="0.01" required defaultValue="22" className="block w-full rounded-md border p-2" /></label>}
                      <Button disabled={addItem.isPending}>{t("Aggiungi")}</Button>
                    </form>
                  </DialogContent>
                </Dialog>
              </>}
              {isEditable && order.status !== "ricevuto" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={addItem.isPending}
                  onClick={() => addItem.mutate({
                    purchase_order_id: order.id,
                    description: "Nuovo articolo",
                    quantity: 1,
                    unit_price: 0,
                    price_pending: true,
                    vat_rate: documentoInvio.inversioneContabile ? 0 : 22,
                  })}
                >
                  <Plus className="h-3.5 w-3.5" /> {t("Aggiungi")}
                </Button>
              )}
            </div>
            {(!senzaPrezzi || isEditable) && (
              <p className="px-4 pb-3 text-xs text-muted-foreground max-sm:hidden">
                {[
                  !senzaPrezzi && (isEditable ? t("Prezzi di acquisto IVA esclusa. I prezzi mancanti restano da confermare.") : t("Prezzi di acquisto IVA esclusa.")),
                  isEditable && items.some((i) => Number(i.quantity_received) > 0) && t("Le righe già ricevute non possono essere eliminate o sostituite."),
                  isEditable && order.status !== "bozza" && t("Se l’ordine cambia, prepara una nuova email dalle azioni rapide."),
                ].filter(Boolean).join(" ")}
              </p>
            )}
            {totaliRighe.daConfermare > 0 && <p role="status" className="mx-4 mb-3 text-xs font-medium text-orange-800">{totaliRighe.daConfermare === 1 ? t("{n} voce con prezzo da confermare. Gli importi visibili comprendono solo le voci già valorizzate.", { n: 1 }) : t("{n} voci con prezzi da confermare. Gli importi visibili comprendono solo le voci già valorizzate.", { n: totaliRighe.daConfermare })}</p>}
            {!senzaPrezzi && <OdaScontoFinale order={order} items={items} editable={isEditable} />}
            <div className="border-t border-slate-100">
              {isItemsLoading ? (
                <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
              ) : items.length === 0 ? (
                <p className="text-center py-8 text-muted-foreground text-sm">{t("Nessun articolo. Clicca \"Aggiungi\" per iniziare.")}</p>
              ) : articoliVisibili.length === 0 ? (
                <p className="p-5 text-sm">{t("Tutti gli articoli sono stati ricevuti.")}</p>
              ) : (
                <>
                {/* Telefono (collaudo 23/11/2026): l'elenco da leggere — cosa, quanto, cosa manca
                    da ricevere, quanto costa. La tabella da 790px scorreva di lato; si apre con
                    «Modifica articoli» per chi deve correggere prezzi o quantità da qui. */}
                {!tabellaSuTelefono && (
                  <div className="sm:hidden">
                    <ul aria-label={t("Articoli dell’ordine")} className="divide-y">
                      {articoliVisibili.map((item) => {
                        const mancano = Math.max(0, Number(item.quantity) - Number(item.quantity_received ?? 0));
                        return (
                          <li key={item.id} className="flex items-start gap-3 px-4 py-2.5">
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-medium leading-snug">{item.description || t("Articolo senza nome")}</span>
                              <span className="block text-xs text-muted-foreground">
                                {Number(item.quantity).toLocaleString(intlCampo(), { useGrouping: true })} {item.unit_of_measure || ""}
                                {mostraRicezione && (mancano > 0 ? " · " + t("da ricevere {mancano}", { mancano: mancano.toLocaleString(intlCampo(), { useGrouping: true }) }) : ` ${t("· ricevuto")}`)}
                              </span>
                            </span>
                            {!senzaPrezzi && (
                              <span className="shrink-0 text-right text-sm font-semibold tabular-nums">
                                {item.price_pending ? <span className="text-xs font-medium text-orange-800">{t("Da confermare")}</span> : fmtEur(Number(item.line_total ?? 0))}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {!senzaPrezzi && (
                      <div className="border-t px-4 py-2.5">
                        <p className="flex items-baseline justify-between text-sm font-bold">
                          <span>{totaliRighe.daConfermare ? t("Totale parziale") : t("Totale")}</span>
                          <span className="tabular-nums">{importiInAttesa ? t("Da confermare") : fmtEur(totaliRighe.totale)}</span>
                        </p>
                        {/* Le righe sono senza IVA e il totale no: senza questa riga i due numeri sembrano non tornare. */}
                        {!importiInAttesa && (
                          <p className="text-right text-xs tabular-nums text-muted-foreground">
                            {t("Imponibile {importo}", { importo: fmtEur(totaliRighe.imponibile) })} · {documentoInvio.inversioneContabile ? t("Inversione contabile") : t("IVA {importo}", { importo: fmtEur(totaliRighe.iva) })}
                          </p>
                        )}
                      </div>
                    )}
                    {isEditable && (
                      <div className="border-t px-4 py-2.5">
                        <Button variant="outline" className="w-full" onClick={() => setTabellaSuTelefono(true)}>{t("Modifica articoli")}</Button>
                      </div>
                    )}
                  </div>
                )}
                <div className={cn("overflow-x-auto", !tabellaSuTelefono && "max-sm:hidden")} role="region" aria-label={t("Articoli dell’ordine")} tabIndex={0}>
                  <table className={cn("w-full text-sm", isEditable && "min-w-[790px]")}>
                    <thead className="text-xs text-muted-foreground [&_th]:h-9 [&_th]:whitespace-nowrap"><tr className="border-b bg-muted/50">
                      <th className="text-left p-2 pl-4 font-medium">{t("Descrizione")}</th>
                      <th className="text-right p-2 font-medium w-20">{t("Ordinato")}</th>
                      {isEditable && <th className="text-left p-2 font-medium w-16">UM</th>}
                      {mostraRicezione && <><th className="p-2 text-right font-medium"><a href="#ddt-ricezione-oda" className="hover:underline" title={t("Apri le ricezioni per registrare o rettificare la merce")}>{t("Ricevuto")}</a></th><th className="p-2 text-right font-medium">{t("Da ricevere")}</th></>}
                      {!senzaPrezzi && <th className="text-right p-2 font-medium w-24">{t("Prezzo")}</th>}
                      {!senzaPrezzi && conSconti && <th className="text-right p-2 font-medium w-16">{t("Sc.%")}</th>}
                      {!senzaPrezzi && <th className="text-right p-2 font-medium w-16">{t("IVA%")}</th>}
                      {!senzaPrezzi && <th className={cn("text-right p-2 font-medium w-24", !isEditable && "sm:pr-4")}>{t("Totale netto")}</th>}
                      {isEditable && <th className="p-2" aria-label={t("Stato prezzo e azioni")}></th>}

                    </tr></thead>
                    <tbody>
                      {articoliVisibili.map((item) => (
                        <PurchaseOrderItemRow
                          senzaPrezzi={senzaPrezzi}
                          conSconti={conSconti}
                          // La quantita' ricevuta cambia anche da fuori questa
                          // riga (scansione barcode, DDT, passaggio a
                          // "ricevuto"). Includendola nella key la casella
                          // riparte dal valore vero invece di restare ferma a
                          // quello letto all'apertura della pagina, mentre la
                          // barra di avanzamento sopra diceva un'altra cosa.
                          key={`${item.id}:${item.quantity_received}`}
                          vociFornitore={vociFornitore}
                          supplierId={order.supplier_id}
                          commessaPrincipaleId={order.order_id}
                          item={item}
                          residuiDestinazioni={residuiDestinazioni?.[item.id]}
                          isEditable={isEditable}
                          quantitaBloccata={order.status === "ricevuto"}
                          rettifica={{ righe: items, sconto: { tipo: order.order_discount_type ?? "none", valore: Number(order.order_discount_value ?? 0) }, updatedAt: order.updated_at }}
                          inversioneContabile={!!documentoInvio.inversioneContabile}
                          showReceived={mostraRicezione}
                          onUpdate={(updates) => updateItem.mutateAsync({ id: item.id, updates })}
                          onDelete={() => deleteItem.mutate(item.id)}
                        />
                      ))}
                    </tbody>
                    {!senzaPrezzi && <tfoot aria-label={t("Totali intero ordine")}>
                      <tr className="border-t bg-muted/30">
                        <td colSpan={colonnePrimaDelTotale} className="p-2 pl-4 text-right font-medium">{soloResidui ? t("Imponibile intero ordine:") : t("Imponibile:")}</td>
                        <td className={cn("p-2 text-right font-medium", !isEditable && "sm:pr-4")}>{importiInAttesa ? t("Da confermare") : fmtEur(totaliRighe.imponibile)}</td>
                        {isEditable && <td></td>}
                      </tr>
                      <tr className="bg-muted/30">
                        <td colSpan={colonnePrimaDelTotale} className="p-2 pl-4 text-right text-muted-foreground">{t("IVA:")}</td>
                        <td className={cn("p-2 text-right text-muted-foreground", !isEditable && "sm:pr-4")}>{documentoInvio.inversioneContabile ? t("Inversione contabile") : importiInAttesa ? t("Da confermare") : fmtEur(totaliRighe.iva)}</td>
                        {isEditable && <td></td>}
                      </tr>
                      <tr className="bg-muted/30 border-t">
                        <td colSpan={colonnePrimaDelTotale} className="p-2 pl-4 text-right font-bold">{totaliRighe.daConfermare ? t("Totale parziale:") : t("Totale:")}</td>
                        <td className={cn("p-2 text-right font-bold", !isEditable && "sm:pr-4")}>{importiInAttesa ? t("Da confermare") : fmtEur(totaliRighe.totale)}</td>
                        {isEditable && <td></td>}
                      </tr>
                    </tfoot>}
                  </table>
                </div>
                </>
              )}
            </div>
          </QuoteCard>
        </div>

        <div className="min-w-0 space-y-3">
      {arrivoOpen && arrivoPossibile && (
        <Suspense fallback={null}>
          <OdaArrivoMerceSheet
            inline
            popup
            open
            onOpenChange={setArrivoOpen}
            odaId={order.id}
            companyId={effectiveCompany?.id ?? ""}
            warehouseId={order.delivery_warehouse_id ?? null}
            mostraDocumento={false}
            onOpenDdt={puoRegistrareDDT ? () => { setArrivoOpen(false); setDdtDialogOpen(true); } : undefined}
          />
        </Suspense>
      )}


          <OdaDettagliCard key={`dettagli-${order.id}`} documento={documentoInvio} fornitore={{ nome: supplier?.name, email: emailPerOrdini(supplier) }} orderId={order.order_id} internalNotes={order.internal_notes} condizioniFornitore={condizioniFornitore} paymentMethod={order.payment_method || supplier?.payment_method} canEdit={isEditable} aliquotaFornitore={supplier?.vat_rate} onImpostaIvaRighe={aliquota=>impostaIvaRighe.mutateAsync(aliquota)} onEditingChange={editing=>setEditingDetailsId(editing ? order.id : null)} onSave={patch=>update.mutateAsync({id:order.id,updates:patch})} />

          <OdaNoteCard canEdit={isEditable} key={`note-${order.id}`} onEditingChange={editing=>setEditingNotesId(editing ? order.id : null)} notes={noteOrdine(order.notes)} onSave={notes => update.mutateAsync({id:order.id,updates:{notes}})} />
        </div>

        {/* Right: Preview / Info */}
        <div className={cn("min-w-0 space-y-3", isEditable ? "xl:row-span-2" : "xl:col-start-2 xl:row-span-3 xl:row-start-1")}>
          <OdaFornitoreCard key={order.supplier_id} supplier={supplier} canEdit={isEditable} />

          <QuoteCard title={t("Info ordine")} icon={<CalendarClock className="h-4 w-4" />}>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">{t("Data emissione")}</span>
                <span className="font-medium text-slate-900">{format(new Date(order.issue_date), "dd/MM/yyyy", { locale: dateFnsCampo() })}</span>
              </div>
              {order.expected_delivery_date && (
                <div className="flex justify-between">
                  <span className="text-slate-500">{t("Consegna prevista")}</span>
                  <span className="font-medium text-slate-900">{format(new Date(order.expected_delivery_date), "dd/MM/yyyy", { locale: dateFnsCampo() })}</span>
                </div>
              )}
              {order.actual_delivery_date && (
                <div className="flex justify-between">
                  <span className="text-slate-500">{t("Consegna effettiva")}</span>
                  <span className="font-medium text-slate-900">{format(new Date(order.actual_delivery_date), "dd/MM/yyyy", { locale: dateFnsCampo() })}</span>
                </div>
              )}
              {/* Commessa: collegabile e cambiabile anche DOPO la creazione —
                  gli ordini dimenticati "generici" sono la regola, non
                  l'eccezione. Cambiandola, il costo gia' generato la segue. */}
              <div className="space-y-1 pt-1">
                <span className="text-slate-500">{t("Commessa (facoltativa)")}</span>
                {!order.order_id && <div className="rounded-lg border border-orange-100 bg-orange-50 px-3 py-2 text-xs text-orange-900"><p className="font-semibold">{order.ticket_id ? t("Ordine collegato a un intervento") : t("Acquisto per magazzino / materiali di consumo")}</p><p className="mt-1">{order.ticket_id ? t("La commessa è facoltativa. La destinazione della merce si gestisce separatamente.") : t("Nessuna commessa necessaria. Potrai collegarla anche in seguito.")}</p></div>}
                <CommessaCombobox
                  value={order.order_id}
                  disabled={!permissions.canEditOrders || update.isPending || editingDetails}
                  onChange={handleCommessaChange}
                  nessunaLabel={order.ticket_id ? t("Nessuna commessa collegata") : t("Magazzino / consumo (senza commessa)")}
                  className="h-8 text-xs"
                />
                {order.order_id && permissions.canEditOrders && <Button size="sm" variant="ghost" className="h-auto w-full justify-start whitespace-normal px-0 py-2 text-left text-xs text-slate-600 hover:bg-transparent hover:underline" disabled={update.isPending || editingDetails} onClick={()=>handleCommessaChange(null)}><Package className="h-3.5 w-3.5 shrink-0" />{t("Togli dalla commessa: è per il magazzino")}</Button>}
              </div>

            </div>
          </QuoteCard>

        </div>

      <div className="min-w-0 space-y-3">
      <section id="ddt-ricezione-oda" aria-label={t("Ricezione, documenti e contabilità")} className={cn("grid min-w-0 gap-3 [&>*]:min-w-0", (order.attachment_url || infoOrigine.vuoleDocumento || permissions.canViewMargins) && "md:grid-cols-2")}>
        <div className="min-w-0 space-y-3">
          <section ref={sezioneDdt} aria-label={t("Bolle collegate all’ordine")} className="scroll-mt-4">
          <QuoteCard
            title={
              <span className="flex items-center gap-2">
                {t("Bolle collegate")}
                {ddtList.length > 0 && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-700">{ddtList.length}</span>
                )}
              </span>
            }
            icon={<FileCheck className="h-4 w-4" />}
            action={puoRegistrareDDT && order.status !== "annullato" && (
              <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => setDdtDialogOpen(true)}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {t("Registra")}
              </Button>
            )}
          >
            <div>
              {ddtList.length > 3 && <p className="mt-1 text-xs text-muted-foreground">{riepilogoBolle}</p>}
              {ddtOrdine.isError ? (
                <p role="alert" className="py-3 text-xs text-destructive">{t("Bolle non disponibili.")} <button type="button" className="underline" onClick={() => void ddtOrdine.refetch()}>{t("Riprova")}</button></p>
              ) : ddtOrdine.isLoading ? (
                <p role="status" className="py-3 text-xs text-muted-foreground">{t("Caricamento bolle…")}</p>
              ) : ddtList.length === 0 ? (
                <p className="py-3 text-center text-xs text-slate-500">{t("Nessuna bolla registrata")}</p>
              ) : (
                <div className="space-y-1.5 mt-2 max-h-80 overflow-y-auto pr-1">
                  {(ddtList as (DocumentoQuantitaDDT & {
                    id: string;
                    numero_ddt: string;
                    data_ricezione: string;
                    quantita_ricevuta: number;
                    stato: DDTStato;
                    note: string | null;
                    attachments?: unknown[] | null;
                    ddt_file_url?: string | null;
                    has_damages?: boolean;
                    destinazione?: "magazzino" | "cantiere" | null;
                    arrivo: ArrivoBolla;
                  })[]).map((ddt) => {
                    const attachCount =
                      (Array.isArray(ddt.attachments) ? ddt.attachments.length : 0) +
                      (ddt.ddt_file_url ? 1 : 0);
                    return (
                      <div key={ddt.id} className="flex items-center gap-1 rounded-md border bg-muted/25">
                      <button
                        type="button"
                        onClick={() => navigate(`/azienda/ddt/${ddt.id}`)}
                        className="w-full flex items-start justify-between p-2 rounded-md bg-slate-50 hover:bg-slate-100 text-xs gap-2 text-left transition-colors group border border-transparent hover:border-orange-200"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate font-medium text-slate-900">{ddt.numero_ddt}</p>
                            <ExternalLink className="h-3 w-3 text-slate-400 opacity-0 group-hover:opacity-100 shrink-0" />
                          </div>
                          <p className="text-slate-500 mt-0.5">
                            {ddt.data_ricezione?.split("-").reverse().join("/")} ·{" "}
                            <QuantitaDDTCollegato ddt={ddt} />
                            {/* Dove è andata la merce: in magazzino (giacenza) o dritta in cantiere. */}
                            {ddt.destinazione && ` · ${ddt.destinazione === "cantiere" ? t("in cantiere") : t("in magazzino")}`}
                          </p>
                          {(attachCount > 0 || ddt.has_damages) && (
                            <div className="flex items-center gap-1.5 mt-1">
                              {attachCount > 0 && (
                                <span className="text-[10px] text-slate-500 flex items-center gap-0.5">
                                  <Paperclip className="h-2.5 w-2.5" />
                                  {attachCount}
                                </span>
                              )}
                              {ddt.has_damages && (
                                <span className="text-[10px] text-rose-600 flex items-center gap-0.5">
                                  <AlertTriangle className="h-2.5 w-2.5" />
                                  {t("danni")}
                                </span>
                              )}
                            </div>
                          )}
                          {ddt.note && <p className="text-slate-500 italic truncate mt-0.5">{ddt.note}</p>}
                        </div>
                        <DDTStatusBadge stato={ddt.stato} arrivo={ddt.arrivo} size="sm" className="shrink-0" />
                      </button>
                      <Button type="button" variant="ghost" size="icon" className="mr-1 size-8 shrink-0 text-primary"
                        aria-label={t("Confronta bolla {numero_ddt}", { numero_ddt: String(ddt.numero_ddt ?? "") })} title={t("Confronta con l’ordine")}
                        onClick={() => apriConfrontoDdt(ddt.id)}>
                        <ArrowLeftRight className="size-4" aria-hidden="true" />
                      </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            {effectiveCompany?.id && <CollegaRicezioneDdt key={`${effectiveCompany.id}:${order.id}:${user?.id ?? ""}`} odaId={order.id} companyId={effectiveCompany.id} userId={user?.id} abilitato={permissions.canEditWarehouse && !permissions.solaLettura} />}
          </QuoteCard>
          </section>

          {/* Costo + fattura generati da questo ordine */}
          {mostraContabilita && (
            <div id="contabilita-fornitura-oda" className="scroll-mt-4">
              <OdaAccountingCard odaId={order.id} totaleOrdine={Number(order.total)} stato={order.status} righe={items} mostraQuantita={false} />
            </div>
          )}

        </div>
        {(order.attachment_url || infoOrigine.vuoleDocumento || permissions.canViewMargins) && <div className="min-w-0 space-y-3">
          {/* La prova dell'ordine quando non e' partito da qui: conferma del
              sito, modulo firmato, scontrino del banco. */}
          {(order.attachment_url || infoOrigine.vuoleDocumento) && (
            <OdaDocumentoCard
              odaId={order.id}
              commessaId={order.order_id ?? null}
              label={infoOrigine.documentoLabel ?? t("Conferma originale del fornitore")}
              attachmentUrl={(order as { attachment_url?: string | null }).attachment_url}
              riferimento={(order as { supplier_reference?: string | null }).supplier_reference}
              riferimentoLabel={infoOrigine.riferimentoLabel}
              onChange={async (attachment_url) => { await update.mutateAsync({ id: order.id, updates: { attachment_url } }); }}
            />
          )}

          {/* Quanto pesa questo ordine sulla commessa: il conto si fa QUI,
              mentre si ordina, non a fine lavori quando e' tardi. Mostra il
              valore della commessa e l'incidenza in %: e' un dato di margine. */}
          {permissions.canViewMargins && (
            <OdaImpattoCommessaCard
              odaId={order.id}
              orderId={order.order_id}
              imponibileOrdine={Number(order.subtotal)}
              statoOrdine={order.status}
            />
          )}

        </div>}
      </section>
      </div>
      </div>
      <StoricoAcquistiCard tipo="oda" id={order.id} revisionKey={JSON.stringify([order.updated_at,items,order.attachment_url])}/>
      {order.status !== "annullato" && <ControlloDocumentoCard obiettivo={{ purchaseOrderId: order.id }} tipo="conferma" onApri={id=>{setVerificaDocumentoId(id);setVerifyDialogOpen(true);}} />}
      <VerificationHistoryCard purchaseOrderId={order.id} />
      {originaleFornitoreAperto && <Dialog open onOpenChange={aperto => { if (!aperto) setOriginaleFornitoreAperto(false); }}>
        <DialogContent className={`${CLASSE_DIALOG_CONFRONTO} max-w-5xl`}>
          <DialogHeader className="shrink-0 border-b px-4 py-3 pr-12">
            <DialogTitle>{t("Documento originale del fornitore")}</DialogTitle>
            <DialogDescription>{order.oda_number}</DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col p-3 sm:p-4">
            <OriginaliOrdineConfronto companyId={order.company_id} ordineId={order.id} numero={order.oda_number}
              attachmentUrl={order.attachment_url} tipo="fornitore" adatta />
          </div>
        </DialogContent>
      </Dialog>}
      {conversazioniOpen && effectiveCompany && order.supplier_id && <ConversazioniDocumentoDialog open onOpenChange={setConversazioniOpen} companyId={effectiveCompany.id} persona={{tipo:"fornitore",id:order.supplier_id,nome:supplier?.name??t("Fornitore"),email:emailPerOrdini(supplier)}} documento={{tipo:"oda",id:order.id,numero:order.oda_number}} onScrivi={()=>openSend("testo")}/>}
      {previewOpen&&<DocumentoAnteprimaDialog documento={documentoInvio} onClose={()=>setPreviewOpen(false)}/>}

      {/* Verify Purchase Order Dialog */}
      {misureAperte && (
        <OrdinaComunqueDialog
          odaId={order.id}
          righe={misureAperte.righe}
          onChiudi={() => setMisureAperte(null)}
          onFatto={() => { const poi = misureAperte.poi; setMisureAperte(null); queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.detail(order.id) }); poi(); }}
        />
      )}
      {verifyDialogOpen&&<ConfrontoConfermaOrdineDialog companyId={order.company_id} obiettivo={{purchaseOrderId:order.id}} inizialeId={verificaDocumentoId} onClose={()=>{setVerifyDialogOpen(false);setVerificaDocumentoId(undefined);}}/>}

      {/* Invio al fornitore — stesso compositore email del resto dell'app:
          oggetto e corpo arrivano precompilati ma restano modificabili, si
          possono allegare i documenti della commessa e scegliere il mittente. */}
      <DocumentoEmailDialog
        key={`${effectiveCompany?.id}:${sendMode}`}
        tracking={{tipo:"oda",id:order.id}}
        modo={sendMode}
        documento={documentoInvio}
        open={sendOpen}
        onOpenChange={setSendOpen}
        context={composeContext}
        orderId={order.order_id}
        onSent={() => {
          // Lo stato avanza solo a email partita. Un ordine gia' confermato che
          // viene rimandato non deve tornare indietro a "inviato".
          if (order.status === "bozza") {
            updateStatus.mutate({ id: order.id, status: "inviato" });
          } else {
            queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.detail(order.id) });
          }
        }}
      />

      {/* DDT Wizard — nuovo dialog procedurale multi-step con upload foto/PDF */}
      <NewDDTDialog
        open={ddtDialogOpen}
        onOpenChange={setDdtDialogOpen}
        prefillPurchaseOrderId={odaId ?? null}
      />

      {/* MP2 P1a — ricezione via scansione QR/barcode (skip step 1-2 grazie a lockedOdaId) */}
      <Suspense fallback={null}>
        {receiveScanOpen && (
          <OdaReceiveSheet
            open={receiveScanOpen}
            onOpenChange={setReceiveScanOpen}
            lockedOdaId={order.id}
          />
        )}
      </Suspense>
    </div>
  );
}

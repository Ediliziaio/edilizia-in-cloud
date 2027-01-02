import { stageCommercialUpload } from "@/lib/commercial/storage";
import { createAuthorizedOrder } from "@/lib/authorization/orders";
import { collegaCommessaAllaGara, leggiGaraVinta } from "@/lib/orders/commessaDaGara";
import { withAbortableClientTimeout } from "@/lib/query-timeout";
import {StatoPipelineIniziale} from "@/components/orders/StatoPipelineIniziale";
import {usePipelineLocali,richiestaPipelineLocale,type PipelineLocale} from "@/lib/orders/pipelineLocali";
import {PIPELINE_PRINCIPALE,verificaPipelineCreazione,assegnaPipelineNuovaCommessa,statoDiPartenza} from "@/lib/orders/pipelineCreazione";
import { mostraPipelinePrincipale } from "@/lib/orders/pipelinePrincipale";
import {verificaPianoSal} from "@/lib/orders/pianoSalAperto";
import {verificaSupportoPianoSal} from "@/lib/orders/pianoSalServizio";
import {calcolaIvaContratto, IVA_MISTA, serializzaIvaMista} from "@/lib/orders/ivaMista";
import {verificaSupportoIvaMista} from "@/lib/orders/ivaMistaServizio";
import { righeDelPreventivo } from "@/lib/orders/preventiviDelCliente";
import { COLONNE_RIGHE_LAVORO, righeDaLavoroPrecedente, totaleDelleRighe } from "@/lib/orders/righeDaLavoroPrecedente";
import { verificaCostoSuPiano, modalitaCostoFinanziaria, costoDaSottrarreAlSaldo, type ModalitaCostoFinanziaria } from "@/lib/finanziamenti/costoFinanziaria";
import { verificaSupportoModalitaFinanziaria } from "@/lib/finanziamenti/verificaSupportoModalita";
import { ContractOfficeAssignments } from "@/components/orders/ContractOfficeAssignments";
import { useContractWorkflowProfile } from "@/hooks/useContractWorkflowProfile";
import { Fragment, useState, useEffect, useCallback, useRef, useMemo, type ReactNode } from "react";
import { logger } from "@/utils/logger";
import { friendlyPostgresError } from "@/lib/postgresErrors";
import { parseDecimalIT, formatDecimalIT } from "@/lib/parseDecimalIT";
import { rigaConQuantitaIntera } from "@/lib/orders/quantitaIntera";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuotePrefill } from "@/hooks/useQuotePrefill";
import { serieGiaInCommessa, SERIE_GIA_IN_COMMESSA } from "@/lib/preventivi/versioniPreventivo";
import { improntaPreventivo, preventivoNonVinto, riagganciaRighe, SOLO_DA_UN_VINTO } from "@/lib/preventivi/prefillPreventivo";
import { annullaVintoConLaCommessa, clienteDelPreventivo, clienteSceltoPerLaCommessa, ricordaClientePerLaCommessa, segnaVintoConLaCommessa } from "@/lib/orders/vintoConLaCommessa";
import { ImportFromQuotePicker } from "@/components/orders/ImportFromQuotePicker";
import { codiceNormalizzato, indirizzoCantiereDalContratto, trovaClienteDaContratto, type ClienteAnagrafica } from "@/lib/clienti/clienteDaContratto";
import { ContractImportDialog } from "@/components/orders/ContractImportDialog";
import { BUCKET_ORIGINALI_AI, collegaOriginaleAi } from "@/lib/orders/documentImportAi";
import { computoInCommessa } from "@/lib/orders/computoInCommessa";
import { contractImponibile, scontoGlobaleDaApplicare, contractToInstallments, contractInstallmentWarning, contractNeedsAllocation, deriveIvaPct, parseContractExtract, articoliDalContratto, type ContractExtract } from "@/lib/orders/contractExtract";
import { prepareContract, contractPreparationNotes, fasiDalContratto, dateLavoriDalContratto, storedContractFromDraft, dataFirmaVerificata, type StoredContractFile } from "@/lib/orders/contractPreparation";
import { ContractPreparationCard } from "@/components/orders/ContractPreparationCard";
import { saveContractOfficeTasks } from "@/lib/orders/contractOfficeTasks";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Banknote, ChevronRight, ArrowLeft, ArrowRight, CalendarIcon, Plus, Trash2, AlertTriangle, ClipboardList, CheckCircle2, Sparkles } from "lucide-react";
import { AvvisoPipelineDaAssegnare } from "@/components/orders/AvvisoPipelineDaAssegnare";
import { dimenticaPipelineDaAssegnare, ricordaPipelineDaAssegnare } from "@/lib/orders/pipelineDaAssegnare";
import { useOrderDraft, bozzaHaContenuto, type OrderDraftData } from "@/hooks/useOrderDraft";
import { useBonusFiscaliFlags } from "@/hooks/useBonusFiscaliFlags";
import { type BonusLine, serializeBonusLines } from "@/lib/orders/bonusFiscali";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { format, parseISO } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useVertical } from "@/hooks/useVertical";
import { applyPlaybookToOrder } from "@/lib/orderPlaybook";
import { collegaPreventivoAllaCommessa } from "@/lib/orders/collegaPreventivoAllaCommessa";
import { useCompanyCustomers, type CompanyCustomer } from "@/hooks/useCompanyCustomers";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  QuotePageHeader,
  QuoteCard,
} from "@/components/marketing/preventivi/ui/builderUI";
import { CreateCustomerDialog } from "@/components/orders/CreateCustomerDialog";
import { PulsanteCreaConSilvio } from "@/components/silvio-commessa/PulsanteCreaConSilvio";
import { fontiDaLink } from "@/components/silvio-commessa/useBozzaSilvio";
import { fontiDalLink } from "../../../shared/silvio-commessa/ingressi.ts";
import { GeneraleNellaNuovaCommessa } from "@/components/orders/generali/GeneraleNellaNuovaCommessa";
import { OrderItemsList, OrderItem } from "@/components/orders/OrderItemsList";
import { PulsanteDalComputo, PulsanteMaterialiAI, type ComputoDaCollegare } from "@/components/orders/articoli/AltreFontiMateriali";
import { FinancialSummary, PaymentType } from "@/components/orders/FinancialSummary";
import { ScegliPianoPagamento } from "@/components/orders/ScegliPianoPagamento";
import {SalPlanInfo} from "@/components/orders/SalPlanInfo";
import { OrderAttachments } from "@/components/orders/OrderAttachments";
import { PendingFilesUpload, type PendingFile } from "@/components/orders/PendingFilesUpload";
import { useCartelleDocumenti } from "@/hooks/useCartelleDocumenti";
import { cartellaDelFileInCoda, percorsoDocumento } from "@/lib/commesse/documentiCommessa";
import { ambitoFileInCoda } from "@/lib/commesse/ambitoDocumento";
import { riduciFile } from "@/lib/commesse/riduciFoto";
import { caricaMiniatura } from "@/lib/commesse/miniatura";
import { SalespersonSelect } from "@/components/salespeople/SalespersonSelect";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useTrack, ANALYTICS_EVENTS } from "@/hooks/useTrack";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { AssignedToSelect } from "@/components/orders/AssignedToSelect";
import { usePermissions } from "@/hooks/usePermissions";
import { useOrderAuthorization } from "@/hooks/useOrderAuthorization";
import { salvaRiferimentiPa, useClientePa } from "@/hooks/useRiferimentiPaCommessa";
import { SezioneRiferimentiPa } from "@/components/orders/riferimentiPa/SezioneRiferimentiPa";
import { bozzaHaErrori, pianoSalvataggio, type BozzaRiferimentoPa } from "@/lib/orders/riferimentiPa";
import {
  type OrderStatus,
  type Installment,
  createDefaultInstallments,
  installmentsToLegacyColumns,
  prefillExpectedDates,
} from "@/lib/orderUtils";
import { orderSchema, orderDefaultValues, type OrderFormValues } from "@/lib/orderSchema";
import { primoErroreForm } from "@/lib/form/primoErroreForm";
import { WarehouseSelect } from "@/components/warehouse/WarehouseSelect";
import { SedeSelect } from "@/components/sedi/SedeSelect";
import { FasiDiPartenzaSelect } from "@/components/orders/FasiDiPartenzaSelect";
import { useFasiDiPartenza } from "@/hooks/useFasiDiPartenza";
import { fasiPerCommessa, type FaseModello } from "@/lib/orders/modelliFasi";
import { dataValida, fasiDaBozza, salvaFasiDiPartenza, type SettimanaLavorativa } from "@/lib/orders/pianificazioneAvvio";
import { fasiColPiano, pianificaFasi } from "@/lib/orders/pianoFasiNuovaCommessa";
import { dateAlleFasiCreate } from "@/lib/orders/dateFasiCreate";
import { calendarioCantiere } from "@/lib/orders/sottofasi";
import { articoliDalPiano, pianoOperativoContratto } from "@/lib/orders/pianoOperativoContratto";
import { salvaPianoOperativoContratto } from "@/lib/orders/salvaPianoOperativoContratto";
import { collegaAnalisiAllaCommessa, verificaAnalisiPerNuovaCommessa } from "@/lib/orders/lettureContrattoSalvate";
import { useCalendarioCantiere } from "@/hooks/useCalendarioCantiere";
import { PianificazioneCommessa } from "@/components/orders/PianificazioneCommessa";
import { AnteprimaFasiCommessa } from "@/components/orders/AnteprimaFasiCommessa";
import { CreateOrderActions } from "@/components/orders/CreateOrderActions";
import { ClienteCombobox } from "@/components/orders/ClienteCombobox";
import { aliquotaAbituale } from "@/lib/orders/nuovaCommessaProposte";
import AddressAutocomplete, { type AddressData } from "@/components/shared/AddressAutocomplete";
import { indirizzoCantiereDaTesto, testoIndirizzoCantiere, indirizzoCantiereDaBozza, coordinateIndirizzoCantiere } from "@/lib/orders/indirizzoCantiere";
import { Skeleton } from "@/components/ui/skeleton";
import { useComeSiPagaDiPartenza } from "@/hooks/useComeSiPagaDiPartenza";
import { rateDaModello, ricalcolaRatePercentuali, type ModelloPagamento } from "@/lib/orders/modelliPagamento";
import { conSaldoFinale, importoSaldoFinale, senzaRateVuote, sommaRateNonSaldo } from "@/lib/orders/saldoFinale";
import { datiLavoroDaEmessa, riconciliaEmessa } from "@/lib/fatturazione/collegamentiImportate";
import { isNotaCredito } from "@/lib/fatturazione/registroVendite";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

/** Le rate con cui si apre il modulo: quelle del modello scelto dall'azienda per le commesse nuove (importi a zero finché non c'è il totale), o le due di sempre. */
const rateDiPartenza = (modello: ModelloPagamento | null): Installment[] =>
  modello ? rateDaModello(modello, 0) : createDefaultInstallments('standard', 2);

// Spostata in src/lib/orders/quantitaIntera.ts (la usa anche Silvio): resta esportata da qui.
export { rigaConQuantitaIntera };

/** Una frase tradotta con dentro degli elementi (grassetto, link): i {segnaposto} diventano quegli elementi. */
const conElementi = (testo: string, elementi: Record<string, ReactNode>): ReactNode[] =>
  testo.split(/\{(\w+)\}/).map((pezzo, i) => i % 2 === 1 && pezzo in elementi ? <Fragment key={i}>{elementi[pezzo]}</Fragment> : <Fragment key={i}>{i % 2 === 1 ? `{${pezzo}}` : pezzo}</Fragment>);

function CreateOrderInner({ modelloIniziale }: { modelloIniziale: ModelloPagamento | null }) {
  const t = useT();
  const navigate = useNavigate();
  const { user, effectiveCompany } = useAuth();
  const { vertical } = useVertical();
  const queryClient = useQueryClient();
  const permessi = usePermissions();
  const { onlyAssignedWork: onlyAssigned, canViewCosts, canEditOrders, canEditCustomers } = permessi;
  const orderAccess = useOrderAuthorization();
  const creationOnly = orderAccess.scoped && (!canEditOrders || !orderAccess.edit);
  const { canCreateOrder, isScopriPlan, currentPlan, remainingOrders } = useSubscriptionLimits({ includeUsageCounts: "orders" });
  const track = useTrack();

  // ── Prefill da preventivo (?quote_id): additivo, attivo solo se presente ──
  const [searchParams] = useSearchParams();
  const customerIdDaUrl = searchParams.get("customer_id");
  const pipelineDaPercorso=searchParams.get("pipeline")||PIPELINE_PRINCIPALE;
  const invoiceId = searchParams.get("invoice_id");
  const invoiceSource = useQuery({
    queryKey: ["commessa-da-emessa",effectiveCompany?.id,invoiceId], enabled: !!invoiceId && !!effectiveCompany?.id, retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("invoices").select("id, invoice_number, document_type, issue_date, order_id, invoice_lines(description, sort_order)")
        .eq("id",invoiceId!).eq("company_id",effectiveCompany!.id).is("deleted_at",null).not("external_provider","is",null).single();
      if (error) throw error;
      const match = await riconciliaEmessa(effectiveCompany!.id,invoiceId!);
      if (match.status !== "ok" || !match.customer_id) throw new Error(match.motivo || t("Crea o collega prima il cliente dal dettaglio della fattura."));
      return { ...data, customerId: match.customer_id };
    },
  });
  const invoiceAppliedRef = useRef<string | null>(null);
  const garaApplicataRef = useRef(false);
  // Preventivo da importare: parte da ?quote_id ma è scegliibile anche in pagina
  // tramite il selettore ImportFromQuotePicker.
  // Fermo all'apertura, come la bozza che ne dipende.
  const [preventivoDaUrl] = useState(() => searchParams.get("quote_id"));
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | null>(
    searchParams.get("quote_id"),
  );
  const { data: quotePrefill, error: errorePreventivo } = useQuotePrefill(selectedQuoteId);
  // Un indirizzo con una bozza (?quote_id=…): niente precompilato e niente commessa finché non è vinto.
  const preventivoDaVincere = !!quotePrefill && preventivoNonVinto(quotePrefill.stato);
  // Il link della chat di Silvio e di WhatsApp (?silvio=1&fonte=…): il popup si apre già con le fonti.
  const fontiSilvio = useMemo(() => fontiDalLink(searchParams), [searchParams]);
  const appliedQuoteRef = useRef<string | null>(null);
  // La bozza ripresa era già nata da questo preventivo: con quale impronta, se era già stato riportato.
  const bozzaDelPreventivoRef = useRef<{ id: string; impronta: string | null; contratto: boolean } | null>(null);
  const [preventivoApplicato, setPreventivoApplicato] = useState<string | null>(null);
  // «Cancella bozza» fa ripartire dal preventivo, anche se è lo stesso di prima.
  const [ripartenze, setRipartenze] = useState(0);

  // Dati iniziali per il dialog "Nuovo cliente" quando si arriva da un preventivo
  // (il preventivo ha un unico campo "cliente" → split in nome/cognome).
  const quoteCustomerInitial = (() => {
    const c = quotePrefill?.client;
    if (!c || !c.name.trim()) return undefined;
    return {
      fullName: c.name.trim(),
      email: c.email || undefined,
      phone: c.phone || undefined,
      address: c.address || undefined,
      fiscalCode: c.fiscalCode || undefined,
      vatNumber: c.vatNumber || undefined,
      tipo: c.tipo === "pa" ? "PA" as const : c.tipo === "azienda" || (!c.tipo && !!c.company.trim()) ? "B2B" as const : c.tipo === "privato" ? "B2C" as const : undefined,
    };
  })();

  // ── react-hook-form ──────────────────────────────────────────
  const form = useForm<z.input<typeof orderSchema>, unknown, OrderFormValues>({
    resolver: zodResolver(orderSchema),
    defaultValues: {...orderDefaultValues,pipeline_id:pipelineDaPercorso},
  });

  const { control, watch, setValue, getValues, reset, handleSubmit: rhfHandleSubmit, formState: { errors } } = form;

  // Watch fields needed for computed values & effects — single call to avoid 13 subscriptions
  const {
    customer_id: customerId,
    payment_type: _paymentTypeRaw,
    total_amount: totalAmount,
    vat_rate: vatRate,
    vat_split: vatSplit,
    payment_terms: salPayment,
    financing_cost: financingCost,
    has_building_bonus: hasBuildingBonus,
    salesperson_id: salespersonId,
    salesperson_data: salespersonData,
    status_id: statusId,
    pipeline_id: pipelineId,
    pipeline_stage_id: pipelineStageId,
    expected_date: expectedDate,
    warehouse_arrival_date: warehouseArrivalDate,
    work_start_date: workStartDate,
    work_end_date: workEndDate,
    order_code: orderCode,
    description,
    internal_notes: internalNotes,
    assigned_to: assignedTo,
    destination_warehouse_id: destinationWarehouseId,
    sede_id: sedeId,
  } = watch();

  // Dati appalto e fatturazione PA: si scrivono qui e si salvano appena nasce la commessa.
  const [bozzeRiferimentiPa, setBozzeRiferimentiPa] = useState<BozzaRiferimentoPa[]>([]);
  const [riferimentiPaAttivi, setRiferimentiPaAttivi] = useState(false);
  const { data: clientePa = false } = useClientePa(customerId || null);
  const paymentType = _paymentTypeRaw as PaymentType;

  // ── Non-form state (arrays / UI) ────────────────────────────
  const [financingCostMode, setFinancingCostMode] = useState<ModalitaCostoFinanziaria | null>(null);
  const [installments, setInstallments] = useState<Installment[]>(() => rateDiPartenza(modelloIniziale));
  const [numInstallments, setNumInstallments] = useState(modelloIniziale?.righe.length ?? 2);
  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  const [computoDaCollegare, setComputoDaCollegare] = useState<ComputoDaCollegare | null>(null);
  // Un preventivo con computo porta già le voci: i materiali con l'AI sono proposti da soli (si possono togliere).
  const materialiAITolti = useRef(false);
  const [contrattoImportato, setContrattoImportato] = useState<ContractExtract | null>(null);
  const [contractSource, setContractSource] = useState<StoredContractFile | null>(null);
  const orderCodePrefilledRef = useRef(false);
  // Ripartizione della commessa su più bonus edilizi (pratiche distinte).
  const [bonusLines, setBonusLines] = useState<BonusLine[]>([]);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const { cartelle: cartelleDocumenti } = useCartelleDocumenti();
  const [showCreateCustomer, setShowCreateCustomer] = useState(false);
  // Quello scritto nella ricerca del cliente prima di «Nuovo cliente»: nome, telefono o email.
  const [nuovoDaRicerca, setNuovoDaRicerca] = useState<{ fullName?: string; phone?: string; email?: string } | undefined>(undefined);
  // ?action=import-contratto (dal flusso "Importa documento intelligente" di
  // Silvio): la pagina apre già col dialog contratto spalancato — un contratto
  // firmato diventa commessa, non preventivo.
  const [showContractImport, setShowContractImport] = useState(
    () => searchParams.get("action") === "import-contratto",
  );
  const [aiCustomerInitial, setAiCustomerInitial] = useState<
    { fullName?: string; email?: string; phone?: string; address?: string; fiscalCode?: string } | undefined
  >(undefined);
  const [createdOrderId, setCreatedOrderId] = useState<string | null>(null);

  // Auto-assign for staff with onlyAssigned
  useEffect(() => {
    if (onlyAssigned && user?.id) {
      setValue("assigned_to", user.id);
    }
  }, [onlyAssigned, user?.id, setValue]);

  const pipelineCommessa=usePipelineLocali(effectiveCompany?.id??"");
  const principale = mostraPipelinePrincipale(effectiveCompany?.id);
  const [pipelineDaCompletare,setPipelineDaCompletare]=useState(false);
  const [assegnazioneInCorso,setAssegnazioneInCorso]=useState(false);
  /** Finché la pipeline non è assegnata la commessa resta in un elenco: si ritrova comunque si riapra «Nuova commessa». */
  const ricordaPipeline=(commessa:string,values:{pipeline_id?:string;pipeline_stage_id?:string;order_code?:string;description?:string})=>{
    if(!effectiveCompany?.id||!values.pipeline_id||values.pipeline_id===PIPELINE_PRINCIPALE||!values.pipeline_stage_id)return;
    ricordaPipelineDaAssegnare(effectiveCompany.id,{commessa,nome:[values.order_code,values.description].map(v=>v?.trim()).filter(Boolean).join(" · "),pipelineId:values.pipeline_id,faseId:values.pipeline_stage_id});
  };

  // Calculate balance (deduct financing_cost for financing payment type)
  const total = parseDecimalIT(totalAmount);
  // Lo zero è un'aliquota valida, non l'assenza di un valore.
  const fiscal = calcolaIvaContratto(totalAmount ?? "", vatRate ?? "", vatSplit);
  const vat = fiscal.effectiveRate;
  const fCostForBalance = paymentType === 'financing' ? (parseDecimalIT(financingCost || "")) : 0;
  const totalWithVat = fiscal.gross;
  // Il saldo finale è l'ultima rata «balance»: i SAL intermedi tengono il loro importo
  // e si tolgono dal residuo (stessa regola della vista in sola lettura).
  const nonBalanceSum = sommaRateNonSaldo(installments);
  const balance = importoSaldoFinale(installments, totalWithVat, fCostForBalance, financingCostMode);
  const overAllocatedPayments = nonBalanceSum + costoDaSottrarreAlSaldo(fCostForBalance, financingCostMode) > totalWithVat + 0.01;
  const invalidOrderItems = orderItems.filter(
    (item) =>
      !item.name.trim() ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0 ||
      (item.purchase_price !== undefined && (!Number.isFinite(item.purchase_price) || item.purchase_price < 0)) ||
      (item.vat_rate !== undefined && (!Number.isFinite(item.vat_rate) || item.vat_rate < 0 || item.vat_rate > 100))
  );
  const completionChecks = [
    // Etichette brevi: accanto a «Crea commessa» si legge «Manca: cliente · importo».
    { label: "cliente", done: !!customerId },
    { label: "descrizione", done: !!description?.trim() && description.trim().length >= 3 },
    { label: "importo", done: total > 0 && !overAllocatedPayments },
    { label: "stato iniziale", done: !!statusId },
    { label: "righe da correggere", done: invalidOrderItems.length === 0 },
    ...(contrattoImportato ? [{ label: "IVA", done: !!vatRate?.trim() }, { label: "pagamenti", done: !!salPayment || (installments.length > 0 && !contractInstallmentWarning(conSaldoFinale(installments, balance, i => !!i.amount_from_contract), totalWithVat)) }] : []),
  ];

  // Payment type change handler
  const handlePaymentTypeChange = (type: PaymentType) => {
    setValue("payment_type", type);
    const defaultNum = type === 'financing' ? 3 : 2;
    setNumInstallments(defaultNum);
    setInstallments(createDefaultInstallments(type, defaultNum));
  };

  // «Come si paga questa commessa?»: lo stesso piano che si sceglieva solo dopo averla creata.
  const [scegliPiano, setScegliPiano] = useState(false);

  // Number of installments change handler
  const handleNumInstallmentsChange = (num: number) => {
    setNumInstallments(num);
    if (num === 0) { setInstallments([]); return; }
    const newInstallments = createDefaultInstallments(paymentType, num);
    const existingDeposits = installments.filter(i => i.type === 'deposit');
    const existingFinancing = installments.find(i => i.type === 'financing');
    const existingBalance = installments.find(i => i.type === 'balance');

    newInstallments.forEach((inst, idx) => {
      if (inst.type === 'deposit' && existingDeposits[idx]) {
        newInstallments[idx] = { ...inst, amount: existingDeposits[idx].amount, is_paid: existingDeposits[idx].is_paid, paid_date: existingDeposits[idx].paid_date, expected_date: existingDeposits[idx].expected_date };
      } else if (inst.type === 'financing' && existingFinancing) {
        newInstallments[idx] = { ...inst, amount: existingFinancing.amount, is_paid: existingFinancing.is_paid, paid_date: existingFinancing.paid_date, expected_date: existingFinancing.expected_date };
      } else if (inst.type === 'balance' && existingBalance) {
        newInstallments[idx] = { ...inst, is_paid: existingBalance.is_paid, paid_date: existingBalance.paid_date, expected_date: existingBalance.expected_date };
      }
    });
    // Date previste suggerite a 30/60/90gg per le rate nuove (modificabili)
    setInstallments(contrattoImportato ? newInstallments : prefillExpectedDates(newInstallments));
  };

  // Da una commessa generale o da una gara la bozza ha una chiave sua: non copre quella di una commessa libera.
  const [origineBozza] = useState(() => {
    const generale = searchParams.get("generale"), gara = searchParams.get("gara");
    return generale ? `generale-${generale}` : gara ? `gara-${gara}` : null;
  });
  // ── Draft auto-save ─────────────────────────────────────────
  const { loadDraft, saveDraft, clearDraft, draftRestored, setDraftRestored, dateToIso, isoToDate } = useOrderDraft(effectiveCompany?.id, undefined, preventivoDaUrl, origineBozza);
  const { bonusMultipli: bonusMultipliEnabled } = useBonusFiscaliFlags();
  // Le fasi con cui parte la commessa: il modello di partenza dell'azienda, se ne ha scelto uno.
  const fasiDiPartenza = useFasiDiPartenza();
  const workflowProfilo = useContractWorkflowProfile();
  const [officeAssignments,setOfficeAssignments] = useState<Record<string,string>>({});
  const pianoContratto = useMemo(() => contrattoImportato && workflowProfilo.data ? prepareContract(contrattoImportato, fasiDiPartenza.perContratto, workflowProfilo.data) : null, [contrattoImportato, fasiDiPartenza.perContratto, workflowProfilo.data]);
  const standardApplicatoRef = useRef<ContractExtract | null>(null);
  const scegliModelloFasi = fasiDiPartenza.scegli;
  const [fasiPersonalizzate, setFasiPersonalizzate] = useState<FaseModello[] | null>(null);
  // Le fasi in anteprima sono quelle lette dal contratto (15/11/2026): vale finché non si sceglie un modello.
  const [fasiDalContrattoAttive, setFasiDalContrattoAttive] = useState(false);
  // Le fasi del modello: per una commessa nuova, e per un preventivo da cui il server non ne ricava
  // (soli materiali: senza, la commessa nascerebbe senza fasi). Finché il preventivo si legge, niente.
  const fasiDalModello = !selectedQuoteId || quotePrefill?.fasiDalServer === false;
  const fasiDaCreare = useMemo(() => fasiPersonalizzate ?? (fasiDiPartenza.modello ? fasiPerCommessa(fasiDiPartenza.modello) : []), [fasiPersonalizzate, fasiDiPartenza.modello]);
  const [durataLavori, setDurataLavori] = useState("");
  const [settimanaLavorativa, setSettimanaLavorativa] = useState<SettimanaLavorativa>(5);
  // Le date delle fasi: una dopo l'altra sui giorni di lavoro della settimana scelta qui,
  // saltando le chiusure dell'azienda (o le feste nazionali).
  const { chiusure } = useCalendarioCantiere();
  const lavorativoCommessa = useMemo(() => calendarioCantiere({ sabato: settimanaLavorativa === 6, chiusure }), [settimanaLavorativa, chiusure]);
  useEffect(() => {
    if (!pianoContratto || pianoContratto.profilo === "standard" || !fasiDiPartenza.offerti.length || standardApplicatoRef.current === contrattoImportato) return;
    standardApplicatoRef.current = contrattoImportato;
    scegliModelloFasi(pianoContratto.organizzazione === "interventi_su_ordine" ? "" : pianoContratto.standardId ?? "");
    setFasiPersonalizzate(pianoContratto.cantiere);
  }, [pianoContratto, contrattoImportato, fasiDiPartenza.offerti.length, scegliModelloFasi]);
  const [cantiereAddress, setCantiereAddress] = useState("");
  const [cantiereAddressData, setCantiereAddressData] = useState<AddressData | null>(null);
  const cantiereTouchedRef = useRef(false);
  // L'indirizzo letto dal contratto (14/11/2026): vale prima di quello in anagrafica, anche quando il cliente
  // si aggancia dopo la lettura. Lo toglie solo una modifica a mano o un modulo azzerato.
  const indirizzoContrattoRef = useRef<string | null>(null);
  const lastCantiereCustomerRef = useRef<string | null>(null);
  const createdOrderIdRef = useRef<string | null>(null);
  const draftSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load draft on mount
  useEffect(() => {
    createdOrderIdRef.current = null;
    appliedQuoteRef.current = null;
    bozzaDelPreventivoRef.current = null;
    setPreventivoApplicato(null);
    setPipelineDaCompletare(false);
    setCreatedOrderId(null);
    reset({ ...orderDefaultValues,pipeline_id:pipelineDaPercorso, assigned_to: onlyAssigned ? user?.id ?? "" : "" });
    setFinancingCostMode(null);
    setInstallments(rateDiPartenza(modelloIniziale));
    setNumInstallments(modelloIniziale?.righe.length ?? 2);
    setOrderItems([]);
    setBonusLines([]);
    setPendingFiles([]);
    setContrattoImportato(null);
    setOfficeAssignments({});
    setContractSource(null);
    standardApplicatoRef.current = null;
    setDraftRestored(false);
    fasiDiPartenza.scegli(null);
    setFasiPersonalizzate(null);
    setFasiDalContrattoAttive(false);
    setDurataLavori("");
    setSettimanaLavorativa(5);
    setCantiereAddress("");
    setCantiereAddressData(null);
    cantiereTouchedRef.current = false;
    indirizzoContrattoRef.current = null;
    lastCantiereCustomerRef.current = null;
    // Da una commessa generale o da una gara si riprende solo la loro bozza (`origineBozza`), mai quella di un'altra commessa.
    const draft = loadDraft();
    if (!draft || !bozzaHaContenuto(draft)) return;
    if (draft.quoteId) {
      // Scelto dal selettore: senza questo tornavano le righe ma non il collegamento, e la commessa nasceva sciolta.
      setSelectedQuoteId(draft.quoteId);
      bozzaDelPreventivoRef.current = { id: draft.quoteId, impronta: draft.preventivoApplicato ?? null, contratto: !!draft.contractExtract };
      setPreventivoApplicato(draft.preventivoApplicato ?? null);
      materialiAITolti.current = draft.materialiDalComputoTolti === true;
    }
    reset({
      customer_id: draft.customerId || "",
      order_code: draft.orderCode || "",
      description: draft.description || "",
      internal_notes: draft.internalNotes || "",
      status_id: draft.statusId || "",
      pipeline_id:draft.pipelineId??PIPELINE_PRINCIPALE,
      pipeline_stage_id:draft.pipelineStageId??"",
      salesperson_id: draft.salespersonId || "",
      salesperson_data: draft.salespersonData || null,
      assigned_to: draft.assignedTo || "",
      destination_warehouse_id: draft.destinationWarehouseId || null,
      sede_id: draft.sedeId ?? null,
      expected_date: isoToDate(draft.expectedDate),
      warehouse_arrival_date: isoToDate(draft.warehouseArrivalDate),
      work_start_date: isoToDate(draft.workStartDate),
      work_end_date: isoToDate(draft.workEndDate),
      payment_type: draft.paymentType || "standard",
      total_amount: draft.totalAmount || "",
      vat_rate: draft.vatRate ?? "22",
      vat_split: draft.vatSplit,
      payment_terms: draft.salPayment,
      financing_cost: draft.financingCost || "",
      has_building_bonus: draft.hasBuildingBonus || false,
    });
    setFinancingCostMode(modalitaCostoFinanziaria(draft.financingCostMode));
    if (Array.isArray(draft.installments)) {
      setInstallments(draft.installments);
      setNumInstallments(draft.installments.length);
    }
    if (draft.contractSource) setContractSource(storedContractFromDraft(draft.contractSource, effectiveCompany.id));
    if (draft.officeAssignments && typeof draft.officeAssignments === "object") setOfficeAssignments(draft.officeAssignments);
    if (draft.contractExtract) {
      const ex = parseContractExtract(draft.contractExtract);
      standardApplicatoRef.current = ex; // Conserva eventuali adattamenti manuali della bozza.
      setContrattoImportato(ex);
    }
    if (draft.orderItems?.length) setOrderItems(draft.orderItems);
    if (draft.bonusLines?.length) setBonusLines(draft.bonusLines);
    fasiDiPartenza.scegli(draft.modelloFasiId ?? null);
    const fasiInBozza = fasiDaBozza(draft.fasiLavoro);
    setFasiPersonalizzate(fasiInBozza);
    setFasiDalContrattoAttive(draft.fasiDalContratto === true && !!fasiInBozza);
    setDurataLavori(typeof draft.durataLavori === "string" ? draft.durataLavori : "");
    setSettimanaLavorativa(draft.settimanaLavorativa === 6 ? 6 : 5);
    if (typeof draft.cantiereAddress === "string") {
      setCantiereAddress(draft.cantiereAddress);
      setCantiereAddressData(indirizzoCantiereDaBozza(draft.cantiereAddressData, draft.cantiereAddress));
      cantiereTouchedRef.current = draft.cantiereAddressManuale ?? !!draft.cantiereAddress.trim();
      lastCantiereCustomerRef.current = draft.customerId || null;
    }
    if (typeof draft.commessaCreataId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(draft.commessaCreataId)) {
      createdOrderIdRef.current = draft.commessaCreataId;
      setCreatedOrderId(draft.commessaCreataId);
      setPipelineDaCompletare(draft.pipelineDaCompletare===true);
    }
    setDraftRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveCompany?.id]);

  // Recupera il contratto privato già analizzato dopo una riapertura della bozza.
  useEffect(() => {
    if (!contractSource || !effectiveCompany?.id || pendingFiles.some(p => p.file.name === contractSource.name)) return;
    if ((contractSource.bucket !== "order-attachments" && contractSource.bucket !== BUCKET_ORIGINALI_AI) || !contractSource.path.startsWith(`${effectiveCompany.id}/`) || contractSource.path.includes("..")) return;
    let cancelled = false;
    void supabase.storage.from(contractSource.bucket).download(contractSource.path).then(({data,error}) => {
      if (cancelled) return;
      if (error || !data) { toast.error(t("Contratto della bozza non recuperato"), { description: t("Ricarica il contratto prima di creare la commessa.") }); return; }
      const file = new File([data], contractSource.name, {type: contractSource.mime});
      setPendingFiles(prev => prev.some(p => p.file.name === file.name) ? prev : [...prev, {file, visibleToCustomer:false}]);
    });
    return () => { cancelled = true; };
    // pendingFiles non è una dipendenza: togliere un allegato a mano deve restare una scelta dell'utente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contractSource, effectiveCompany?.id]);

  // Prefill da preventivo: applicato una volta quando i dati sono pronti.
  // Gira dopo il draft-restore (fetch async) → ha la precedenza voluta
  // (chi arriva da un preventivo vuole quei dati). Se non c'è ?quote_id,
  // quotePrefill è undefined e questo effetto è un no-op.
  useEffect(() => {
    if (!quotePrefill || !selectedQuoteId || preventivoDaVincere) return;
    if (appliedQuoteRef.current === selectedQuoteId) return; // una volta per preventivo scelto
    // Finito nel cestino dopo la bozza: lo scollega l'effetto qui sotto.
    if (quotePrefill.eliminato && !preventivoDaUrl && bozzaDelPreventivoRef.current?.id === selectedQuoteId) return;
    appliedQuoteRef.current = selectedQuoteId;
    // Preventivo con computo: le voci ci sono già, i materiali da ordinare li propone l'AI appena creata.
    if (quotePrefill.computoDraftId && !materialiAITolti.current) {
      setComputoDaCollegare({ id: null, nome: quotePrefill.quoteNumber ? t("computo del preventivo {numero}", { numero: quotePrefill.quoteNumber }) : t("computo del preventivo"), dalPreventivo: true });
    }
    const impronta = improntaPreventivo(quotePrefill);
    setPreventivoApplicato(impronta);
    // Bozza ripresa: il preventivo era già qui dentro, e quello che è stato cambiato a mano non si tocca.
    const ripresa = bozzaDelPreventivoRef.current?.id === selectedQuoteId ? bozzaDelPreventivoRef.current.impronta : null;
    if (createdOrderIdRef.current) return;
    if (ripresa === impronta) { setOrderItems((righe) => riagganciaRighe(righe, quotePrefill.orderItems)); return; }
    if (ripresa) toast.info(t("Il preventivo è cambiato"), { description: [
      t("Descrizione, righe, importo e pagamenti della bozza sono stati aggiornati."),
      bozzaDelPreventivoRef.current?.contratto && t("I dati letti dal contratto importato sono stati tolti: se servono ancora, importalo di nuovo."),
    ].filter(Boolean).join(" "), duration: 10000 });
    setContrattoImportato(null);
    setOfficeAssignments({});
    setContractSource(null);
    if (quotePrefill.description) setValue("description", quotePrefill.description);
    setValue("total_amount", String(quotePrefill.totalAmount));
    setValue("vat_rate", String(quotePrefill.vatRate));
    setOrderItems(quotePrefill.orderItems);
    // Fasi di pagamento del preventivo → rate della commessa (già compilate).
    if (quotePrefill.installments.length > 0) {
      setInstallments(prefillExpectedDates(quotePrefill.installments));
      setNumInstallments(quotePrefill.installments.length);
    }
    // Preventivo con finanziamento → commessa in modalità finanziamento (il "Costo
    // Finanziaria"/commissione lo conferma l'utente: dipende dalla tabella finanziaria).
    if (quotePrefill.hasFinancing) setValue("payment_type", "financing");
    // Ripartizione bonus decisa in preventivo → arriva già divisa in commessa.
    if (quotePrefill.bonusLines.length > 0) {
      setBonusLines(quotePrefill.bonusLines);
      setValue("has_building_bonus", true);
    }
  }, [quotePrefill, selectedQuoteId, setValue, preventivoDaVincere, preventivoDaUrl, ripartenze, t]);

  // Il preventivo della bozza ripresa non c'è più (o non lo si può più vedere): si dice, e la commessa si può creare lo stesso.
  useEffect(() => {
    if (preventivoDaUrl || !selectedQuoteId || bozzaDelPreventivoRef.current?.id !== selectedQuoteId || createdOrderIdRef.current) return;
    if ((errorePreventivo as { code?: string } | null)?.code !== "PGRST116" && !quotePrefill?.eliminato) return;
    bozzaDelPreventivoRef.current = null;
    setPreventivoApplicato(null);
    setSelectedQuoteId(null);
    toast.warning(t("Il preventivo della bozza non è più disponibile"), { description: t("I dati restano qui, ma la commessa non sarà collegata a un preventivo."), duration: 10000 });
  }, [errorePreventivo, quotePrefill?.eliminato, preventivoDaUrl, selectedQuoteId, t]);

  // Import da preventivo via selettore: se ci sono già righe, chiede conferma
  // (la sostituzione è esplicita e voluta dall'utente).
  const handleImportQuote = (qid: string) => {
    if (
      orderItems.length > 0 &&
      !window.confirm(t("Sostituire le righe attuali con quelle del preventivo selezionato?"))
    ) {
      return;
    }
    // Scelto adesso: si riporta tutto, anche se è lo stesso della bozza ripresa.
    bozzaDelPreventivoRef.current = null;
    appliedQuoteRef.current = null;
    clienteDelPreventivoRef.current = null;
    setPreventivoApplicato(null);
    setSelectedQuoteId(qid);
    setRipartenze((n) => n + 1);
  };

  // Famiglie del listino prodotti con prezzo al mq: servono all'import
  // contratto per prezzare le voci dalle DIMENSIONI (L×H → mq × €/mq del
  // listino, vendita e acquisto) invece di lasciarle a zero.
  const { data: famiglieMq = [] } = useQuery({
    queryKey: ["families-mq-import", effectiveCompany?.id],
    enabled: !!effectiveCompany?.id,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabase
        .from("article_families")
        .select("id, nome, codice, modalita_prezzo_base, prezzo_base_vendita, prezzo_base_acquisto, vat_rate, supplier_id")
        .eq("company_id", effectiveCompany!.id)
        .eq("attivo", true)
        .is("deleted_at", null)
        .eq("modalita_prezzo_base", "mq");
      return data ?? [];
    },
  });

  /** Da "Confort PF2A 1270x2520 T05 Cassonetto" a famiglia+prezzi del listino:
   *  PF* = portafinestra, F* = finestra (i codici modello del fornitore), le
   *  dimensioni in mm danno i mq, il listino al mq da' vendita e costo. */
  const mappaVoceSuListino = (descrizione: string) => {
    // Dimensioni in mm, cm o metri: "1270x2520", "127x252", "1,27x2,52".
    const dims = descrizione.match(/(\d{1,4}(?:[.,]\d{1,2})?)\s*[xX×]\s*(\d{1,4}(?:[.,]\d{1,2})?)/);
    if (!dims) return null;
    const inMm = (raw: string) => {
      const n = Number(raw.replace(",", "."));
      if (!Number.isFinite(n) || n <= 0) return 0;
      if (n < 10) return Math.round(n * 1000); // metri
      if (n < 400) return Math.round(n * 10);  // centimetri
      return Math.round(n);                    // millimetri
    };
    const larghezza_mm = inMm(dims[1]);
    const altezza_mm = inMm(dims[2]);
    if (!larghezza_mm || !altezza_mm) return null;
    const isPortafinestra = /\bPF\w*\b|porta\s*finestra/i.test(descrizione);
    const isFinestra = isPortafinestra || /\bF\d?\w?\b|finestr/i.test(descrizione);
    if (!isFinestra) return null;
    const fam = famiglieMq.find((f) =>
      isPortafinestra ? /portafinestra/i.test(f.nome) : (/finestra/i.test(f.nome) && !/portafinestra/i.test(f.nome)),
    );
    if (!fam) return null;
    const mq = Math.round((larghezza_mm / 1000) * (altezza_mm / 1000) * 10000) / 10000;
    const vendita = fam.prezzo_base_vendita ? Math.round(mq * Number(fam.prezzo_base_vendita) * 100) / 100 : null;
    const acquisto = fam.prezzo_base_acquisto ? Math.round(mq * Number(fam.prezzo_base_acquisto) * 100) / 100 : null;
    return { fam, larghezza_mm, altezza_mm, mq, vendita, acquisto };
  };

  // AI: applica i dati estratti dal contratto / copia commissione alla commessa.
  const applyContractExtract = (ex: ContractExtract, sourceFile?: File | null, source?: StoredContractFile | null) => {
    if (!workflowProfilo.data) { toast.error(t("Configurazione aziendale non disponibile. Riprova prima di applicare il contratto.")); return; }
    setContractSource(source ?? null);
    setContrattoImportato(ex);
    standardApplicatoRef.current = null;
    // Il cantiere è dove dice il contratto: il suo indirizzo dei lavori, se no quello scritto accanto al cliente.
    const indirizzoContratto = indirizzoCantiereDalContratto(ex);
    indirizzoContrattoRef.current = indirizzoContratto;
    if (indirizzoContratto) {
      setCantiereAddress(indirizzoContratto);
      setCantiereAddressData(null);
      cantiereTouchedRef.current = true;
    }
    const piano = prepareContract(ex, fasiDiPartenza.perContratto, workflowProfilo.data);
    setValue("internal_notes", contractPreparationNotes(piano));
    setValue("customer_id", "");
    setValue("financing_cost", "");
    setFinancingCostMode(null);
    setValue("has_building_bonus", false);
    setValue("payment_type", "standard");
    for (const campo of ["work_start_date", "work_end_date", "expected_date", "warehouse_arrival_date"] as const) setValue(campo, undefined);
    // Le date dei lavori scritte nel contratto (15/11/2026): prima si cancellavano anche quando c'erano.
    const dateContratto = dateLavoriDalContratto(ex);
    if (dateContratto.inizio) setValue("work_start_date", parseISO(dateContratto.inizio));
    if (dateContratto.fine) setValue("work_end_date", parseISO(dateContratto.fine));
    // Le fasi di lavoro lette nel contratto: una proposta nell'anteprima, che si corregge o si sostituisce
    // con un modello. Solo per il lavoro singolo: i contratti su ordine hanno il loro standard (effetto sopra).
    // Da un computo le sottofasi (e gli importi) le crea il computo stesso alla creazione: qui solo le fasi,
    // altrimenti ogni lavorazione nascerebbe due volte.
    const exFasi = ex.origine_lettura === "computo" ? { ...ex, fasi_lavoro: (ex.fasi_lavoro ?? []).map((f) => ({ ...f, sottofasi: [] as string[] })) } : ex;
    const fasiContratto = piano.profilo === "standard" ? fasiDalContratto(exFasi) : [];
    if (fasiContratto.length) {
      setFasiPersonalizzate(fasiContratto);
      setFasiDalContrattoAttive(true);
    } else if (fasiDalContrattoAttive) {
      setFasiPersonalizzate(null);
      setFasiDalContrattoAttive(false);
    }
    setDurataLavori("");
    setOrderItems([]);
    const verifica = statuses.find(s => /da verificare|da confermare|bozza/i.test(s.name));
    setValue("status_id", verifica?.id ?? "");
    // Il contratto firmato va nei Documenti della commessa: entra nei file in
    // coda (non visibile al cliente) e viene caricato alla creazione.
    if (sourceFile) {
      setPendingFiles((prev) =>
        prev.some((p) => p.file.name === sourceFile.name && p.file.size === sourceFile.size)
          ? prev
          : [...prev, { file: sourceFile, visibleToCustomer: false }],
      );
    }
    if (ex.descrizione_lavori) {
      // Il contratto descrive i lavori con un paragrafo intero ("chiavi in
      // mano" incluso): come TITOLO della commessa diventava un h1 di sette
      // righe. Titolo asciutto (taglio all'ultima virgola entro ~100 char),
      // testo integrale conservato nelle note interne.
      const full = ex.descrizione_lavori.trim();
      let titolo = full;
      if (full.length > 110) {
        const cutComma = full.lastIndexOf(",", 100);
        const cutSpace = full.lastIndexOf(" ", 100);
        const cut = cutComma >= 40 ? cutComma : (cutSpace >= 40 ? cutSpace : 100);
        titolo = full.slice(0, cut).replace(/[\s,;:]+$/, "");
      }
      setValue("description", titolo);
    }
    const imp = contractImponibile(ex);
    // Formato IT: l'imponibile arriva dall'estrazione AI del contratto e
    // `String(1.234)` produrrebbe una stringa riletta poi come 1234.
    setValue("total_amount", imp != null ? formatDecimalIT(imp) : "");
    // Aliquota: dichiarata dal documento, o DEDOTTA dai totali (ivato/imponibile
    // → agganciata a 4/5/10/22). L'aritmetica del modello qui aveva già mentito.
    const ivaContratto = deriveIvaPct(ex);
    setValue("vat_rate", ivaContratto != null ? String(ivaContratto) : "");
    // Da un computo gli articoli non si creano qui: i materiali da ordinare li calcola «Genera dal computo»
    // (scomposizioni, quantità, fasi), che troverà il computo già salvato nella commessa.
    if ((ex.voci.length > 0 || (ex.posizioni_allegato?.length ?? 0) > 0) && !contractNeedsAllocation(ex) && ex.origine_lettura !== "computo") {
      if (ex.natura_documento !== "offerta_fornitore") {
        setOrderItems(articoliDalPiano(pianoOperativoContratto(ex)).map(item => {
          const match = mappaVoceSuListino(item.name);
          return { ...item, vat_rate: ivaContratto ?? undefined, family_id: match?.fam.id ?? null,
            supplier_id: match?.fam.supplier_id ?? undefined, standard_cost: match?.acquisto ?? undefined };
        }));
      } else {
      // Le righe "Totale infissi / Totale accessori" sono subtotali del
      // contratto, non merce: come articoli confondevano e doppiavano.
      // Solo i materiali (con o senza posa) diventano articoli: lavori, servizi, oneri e sconti restano nelle
      // fasi (17/11/2026: dal computo entravano anche «Riunioni di formazione» e il bagno chimico a noleggio).
      // Con l'allegato a posizioni (serramenti) gli articoli sono le posizioni, con quantità e misure; la riga a
      // corpo che rimanda all'allegato è il prezzo di vendita, non merce (17/11/2026).
      const { posizioni, voci: vociVere } = articoliDalContratto(ex);
      const itemsPosizioni = posizioni.map<OrderItem>((p, idx) => ({
        name: p.nome,
        riferimento: p.riferimento,
        quantity: p.quantita,
        status: "da_ordinare",
        position: idx,
        // Prezzo compreso nel totale a corpo del contratto: non si inventa una ripartizione.
        unit_price: 0,
        vat_rate: ivaContratto ?? undefined,
        family_id: null,
        axis_selections: null,
        misure_preventivo: p.larghezza_mm && p.altezza_mm
          ? { larghezza_mm: p.larghezza_mm, altezza_mm: p.altezza_mm, mq: Math.round((p.larghezza_mm * p.altezza_mm) / 10_000) / 100 }
          : null,
        measure_status: null,
      }));
      const itemsMerce = [...itemsPosizioni, ...vociVere.map<OrderItem>((v, i) => {
        const idx = itemsPosizioni.length + i;
        const match = mappaVoceSuListino(v.descrizione ?? "");
        return rigaConQuantitaIntera<OrderItem>({
          name: v.descrizione,
          quantity: v.quantita || 1,
          status: "da_ordinare",
          position: idx,
          // Il prezzo concordato prevale sul listino corrente; il listino
          // completa soltanto un prezzo non letto nel documento.
          unit_price: v.prezzo_unitario_eur > 0 ? v.prezzo_unitario_eur : (match?.vendita ?? v.prezzo_unitario_eur),
          purchase_price: match?.acquisto ?? undefined,
          // Sconto globale del documento (es. sconto rivenditore 15%) → per riga.
          discount_percent: scontoGlobaleDaApplicare(ex) ?? undefined,
          vat_rate: ivaContratto ?? undefined,
          // Fornitore dalla famiglia del listino: senza, il pannello "Ordina
          // ai fornitori" non vede l'articolo e l'OdA non parte.
          supplier_id: match?.fam.supplier_id ?? undefined,
          family_id: match?.fam.id ?? null,
          axis_selections: null,
          misure_preventivo: match
            ? { larghezza_mm: match.larghezza_mm, altezza_mm: match.altezza_mm, mq: match.mq }
            : null,
          measure_status: null,
        });
      })];
      // Imballaggio/trasporto/oneri: voci a sé, senza sconto (nel documento
      // sono calcolati DOPO lo sconto merce).
      const itemsAltriCosti = ex.altri_costi.map<OrderItem>((a, i) => ({
        name: a.descrizione,
        quantity: 1,
        status: "da_ordinare",
        position: itemsMerce.length + i,
        unit_price: a.importo_eur,
        vat_rate: ivaContratto ?? undefined,
        family_id: null,
        axis_selections: null,
        misure_preventivo: null,
        measure_status: null,
      }));
      setOrderItems([...itemsMerce, ...itemsAltriCosti]);
      }
    }
    const insts = contractToInstallments(ex, imp ?? 0);
    setInstallments(insts);
    setNumInstallments(insts.length);
    if ((ex.modalita_pagamento ?? "").toLowerCase().includes("finanz")) setValue("payment_type", "financing");
    if (ex.cliente.nome_completo.trim() && !contractNeedsAllocation(ex)) {
      // Match sull'anagrafica PRIMA di proporre "nuovo cliente": codice fiscale o partita IVA, email, poi il nome
      // con le stesse parole in qualsiasi ordine (lib/clienti/clienteDaContratto, 14/11/2026). Prima bastava che
      // l'AI aggiungesse la città o un «Sig.» per aprire «Nuovo cliente» su un cliente che c'era già.
      void (async () => {
        let anagrafica: ClienteAnagrafica[] = customers;
        const codici = [ex.cliente.codice_fiscale, ex.cliente.partita_iva].map(codiceNormalizzato).filter((c) => c.length >= 11);
        if (codici.length && effectiveCompany?.id) {
          // L'elenco dei clienti non porta i codici: si leggono solo per chi ha quei codici.
          const varianti = [...new Set(codici.flatMap((c) => [c, `IT${c}`]))].join(",");
          const { data } = await supabase.from("profiles")
            .select("id, first_name, last_name, email, business_name, fiscal_code, vat_number")
            .eq("company_id", effectiveCompany.id)
            .or(`fiscal_code.in.(${varianti}),vat_number.in.(${varianti})`);
          const sonoClienti = new Set(customers.map((c) => c.id));
          const conCodice = ((data ?? []) as ClienteAnagrafica[]).filter((c) => sonoClienti.has(c.id));
          anagrafica = [...conCodice, ...customers.filter((c) => !conCodice.some((x) => x.id === c.id))];
        }
        const aggancio = trovaClienteDaContratto(ex.cliente, anagrafica);
        if (aggancio.esito === "trovato") {
          const c = aggancio.cliente;
          setValue("customer_id", c.id);
          toast.success(t("Cliente agganciato all'anagrafica esistente: {nome}", { nome: `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || c.business_name || c.email || "" }).trim(),
            { description: aggancio.per === "codice" ? t("Stesso codice fiscale o partita IVA.") : aggancio.per === "email" ? t("Stessa email.") : t("Stesso nome.") });
          return;
        }
        if (aggancio.esito === "ambiguo") {
          // Più clienti uguali: nessuno è scelto a caso, e non se ne crea un altro.
          toast.warning(t("{n} clienti corrispondono a «{nome}»", { n: aggancio.candidati.length, nome: ex.cliente.nome_completo }), { description: t("Scegli quello giusto dall'elenco Cliente."), duration: 10000 });
          return;
        }
        setAiCustomerInitial({
          fullName: ex.cliente.nome_completo,
          email: ex.cliente.email ?? undefined,
          phone: ex.cliente.telefono ?? undefined,
          address: ex.cliente.indirizzo ?? undefined,
          fiscalCode: ex.cliente.codice_fiscale ?? ex.cliente.partita_iva ?? undefined,
        });
        setShowCreateCustomer(true);
      })();
    }
  };

  const materialiTolti = materialiAITolti.current && !computoDaCollegare;
  const datiBozza = useMemo<Omit<OrderDraftData, "savedAt">>(() => ({
        quoteId: selectedQuoteId,
        preventivoApplicato: selectedQuoteId ? preventivoApplicato : null,
        materialiDalComputoTolti: materialiTolti,
        contractExtract: contrattoImportato,
      officeAssignments,
        contractSource,
        customerId: customerId || "",
        prefilledCustomerId: customerIdDaUrl,
        orderCode: orderCode || "",
        description: description || "",
        internalNotes: internalNotes || "",
        statusId: statusId || "",
        pipelineId:pipelineId||PIPELINE_PRINCIPALE,
        pipelineStageId:pipelineStageId||"",
        pipelineDaCompletare,
        salespersonId: salespersonId || "",
        salespersonData: (salespersonData as { commission_type: string; commission_value: number; compensation_mode?: string | null } | null) || null,
        assignedTo: assignedTo || "",
        destinationWarehouseId: destinationWarehouseId || null,
        sedeId: sedeId ?? null,
        expectedDate: dateToIso(expectedDate),
        warehouseArrivalDate: dateToIso(warehouseArrivalDate),
        workStartDate: dateToIso(workStartDate),
        workEndDate: dateToIso(workEndDate),
        cantiereAddress,
        cantiereAddressData,
        cantiereAddressManuale: cantiereTouchedRef.current,
        modelloFasiId: fasiDiPartenza.scelto ?? fasiDiPartenza.modello?.id ?? null,
        fasiLavoro: fasiPersonalizzate ?? (fasiDiPartenza.modello ? fasiDaCreare : null),
        fasiDalContratto: fasiDalContrattoAttive && fasiPersonalizzate !== null,
        durataLavori,
        settimanaLavorativa,
        paymentType: paymentType,
        totalAmount: totalAmount || "",
        vatRate: vatRate ?? "22",
        vatSplit,
        salPayment,
        financingCost: financingCost || "",
        financingCostMode,
        hasBuildingBonus: hasBuildingBonus || false,
        bonusLines,
        orderItems,
        installments,
      }), [customerId, customerIdDaUrl, orderCode, description, internalNotes, statusId, pipelineId, pipelineStageId, pipelineDaCompletare, salespersonId, salespersonData,
      assignedTo, destinationWarehouseId, sedeId,
      expectedDate, warehouseArrivalDate, workStartDate, workEndDate,
      paymentType, totalAmount, vatRate, vatSplit, salPayment,
      installments, financingCost, financingCostMode,
      hasBuildingBonus, bonusLines,
      orderItems, dateToIso, cantiereAddress, cantiereAddressData,
      fasiDiPartenza.scelto, fasiDiPartenza.modello, fasiPersonalizzate, fasiDaCreare, fasiDalContrattoAttive,
      durataLavori, settimanaLavorativa, contrattoImportato, contractSource, officeAssignments, selectedQuoteId, preventivoApplicato, materialiTolti]);

  // Anche il completamento usa questa fotografia: dopo la RPC la bozza conserva l'id già creato.
  useEffect(() => {
    if (createdOrderId || createdOrderIdRef.current) return;
    if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current);
    draftSaveTimer.current = setTimeout(() => saveDraft(datiBozza), 800);
    return () => { if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current); };
  }, [createdOrderId, saveDraft, datiBozza]);

  const clienteDelPreventivoRef = useRef<string | null>(null);
  const { data: customers = [], isFetched: clientiLetti } = useCompanyCustomers(effectiveCompany?.id);

  const handleClearDraft = useCallback(() => {
    if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current);
    orderCodePrefilledRef.current = false;
    setContrattoImportato(null);
    setOfficeAssignments({});
    setContractSource(null);
    standardApplicatoRef.current = null;
    clearDraft();
    reset({ ...orderDefaultValues, pipeline_id: pipelineDaPercorso,
      customer_id: customers.find(customer => customer.id === customerIdDaUrl)?.id ?? "",
      assigned_to: onlyAssigned ? user?.id ?? "" : "",
    });
    setFinancingCostMode(null);
    setInstallments(rateDiPartenza(modelloIniziale));
    setNumInstallments(modelloIniziale?.righe.length ?? 2);
    setOrderItems([]);
    setCantiereAddress("");
    setCantiereAddressData(null);
    cantiereTouchedRef.current = false;
    indirizzoContrattoRef.current = null;
    lastCantiereCustomerRef.current = null;
    scegliModelloFasi(null);
    setFasiPersonalizzate(null);
    setFasiDalContrattoAttive(false);
    setDurataLavori("");
    setSettimanaLavorativa(5);
    setBonusLines([]);
    setPendingFiles([]);
    // Resta il preventivo da cui si è partiti, riportato da capo; uno scelto dopo se ne va con la bozza.
    appliedQuoteRef.current = null;
    clienteDelPreventivoRef.current = null;
    bozzaDelPreventivoRef.current = null;
    // Anche i dati della fattura o della gara da cui si è aperta la pagina tornano, come all'apertura.
    invoiceAppliedRef.current = null;
    garaApplicataRef.current = false;
    materialiAITolti.current = false;
    setComputoDaCollegare(null);
    setPreventivoApplicato(null);
    setSelectedQuoteId(preventivoDaUrl);
    setRipartenze((n) => n + 1);
  }, [preventivoDaUrl, clearDraft, reset, modelloIniziale, scegliModelloFasi, customers, customerIdDaUrl, onlyAssigned, user?.id, pipelineDaPercorso]);


  // ── Cliente passato nell'indirizzo (?customer_id) ─────────────────────────
  // "Nuova commessa" dalla scheda cliente passava già l'identificativo e questa
  // pagina lo ignorava: si ripartiva dal picker vuoto e si sceglieva a mano il
  // cliente da cui si era appena usciti. Lo agganciamo, ma solo se esiste
  // davvero nell'anagrafica dell'azienda: un id inventato nell'URL non deve
  // selezionare niente.

  // «Nuovo ordine di lavoro» / «Nuova unità» dalla pagina di una commessa generale: alla fine la commessa ci entra dentro.
  const generaleDaUrl = searchParams.get("generale");
  const { data: generaleDaUrlNome } = useQuery({
    queryKey: ["generale-per-nuova-commessa", effectiveCompany?.id, generaleDaUrl],
    enabled: !!effectiveCompany?.id && !!generaleDaUrl,
    staleTime: 60_000,
    queryFn: async (): Promise<string | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any).from("orders").select("order_code, description")
        .eq("id", generaleDaUrl!).eq("company_id", effectiveCompany!.id).eq("workflow_kind", "generale").maybeSingle();
      return data ? [data.order_code, data.description].filter(Boolean).join(" · ") : null;
    },
  });
  // «Crea la commessa» da una gara vinta: si parte dal nome della gara, e alla fine la gara apre la sua commessa.
  const garaDaUrl = searchParams.get("gara");
  const { data: garaVinta } = useQuery({
    queryKey: ["gara-vinta-per-commessa", effectiveCompany?.id, garaDaUrl], enabled: !!effectiveCompany?.id && !!garaDaUrl, staleTime: 60_000,
    queryFn: () => leggiGaraVinta(effectiveCompany!.id, garaDaUrl!),
  });
  useEffect(() => {
    if (!garaVinta || garaApplicataRef.current) return;
    garaApplicataRef.current = true;
    if (!getValues("description")?.trim()) setValue("description", garaVinta.titolo);
    if (!getValues("internal_notes")?.trim()) setValue("internal_notes", garaVinta.nota);
  }, [garaVinta, getValues, setValue, ripartenze]);
  // Il cliente del preventivo: quello scelto per lui, se è fra i clienti dell'azienda. Solo se manca si apre
  // «Nuovo cliente» già compilato: fino al 28/12/2026 si apriva sempre, e nasceva un doppione.
  useEffect(() => {
    if (!quotePrefill || quotePrefill.eliminato || !selectedQuoteId || preventivoDaVincere || !clientiLetti) return;
    if (clienteDelPreventivoRef.current === selectedQuoteId) return;
    clienteDelPreventivoRef.current = selectedQuoteId;
    // Bozza ripresa: il cliente scelto a mano resta quello.
    if (bozzaDelPreventivoRef.current?.id === selectedQuoteId && getValues("customer_id")) return;
    const scelta = clienteDelPreventivo(quotePrefill.client, customers, clienteSceltoPerLaCommessa(selectedQuoteId));
    if (scelta === "nuovo") {
      // Quello dell'indirizzo lo mette l'effetto qui sotto.
      if (!customers.some((c) => c.id === customerIdDaUrl)) setShowCreateCustomer(true);
    } else if (scelta) setValue("customer_id", scelta.id, { shouldValidate: true });
  }, [quotePrefill, selectedQuoteId, preventivoDaVincere, clientiLetti, customers, customerIdDaUrl, getValues, setValue, ripartenze]);
  const customerDaUrlApplicatoRef = useRef(false);
  useEffect(() => {
    if (!customerIdDaUrl || customerDaUrlApplicatoRef.current) return;
    if (customers.length === 0) return; // anagrafica non ancora caricata
    const trovato = customers.find((c) => c.id === customerIdDaUrl);
    customerDaUrlApplicatoRef.current = true;
    if (!trovato) return;
    // Non sovrascrive una scelta già fatta (es. bozza ripresa).
    if (getValues("customer_id")) return;
    setValue("customer_id", trovato.id, { shouldValidate: true });
  }, [customerIdDaUrl, customers, getValues, setValue]);
  useEffect(() => {
    const f = invoiceSource.data;
    const key = `${effectiveCompany?.id}:${invoiceId}`;
    if (!f || invoiceAppliedRef.current === key || f.order_id || isNotaCredito(f.document_type)) return;
    invoiceAppliedRef.current = key;
    const prefill = datiLavoroDaEmessa(f);
    if (!getValues("customer_id")) setValue("customer_id",f.customerId,{ shouldValidate:true });
    if (!getValues("description")?.trim()) setValue("description",prefill.description);
    if (!getValues("internal_notes")?.trim()) setValue("internal_notes",prefill.internal_notes);
    // Non copia importo, incassi, date lavori, avanzamento o articoli da ordinare.
  }, [invoiceSource.data,effectiveCompany?.id,invoiceId,getValues,setValue,ripartenze]);

  // Nuovo lavoro per un cliente che c'è già: si riparte dalle righe di un suo lavoro precedente (09/11/2026).
  // Anche da un suo preventivo di tempo fa: si copiano le righe, senza legare la commessa a quel preventivo
  // (un preventivo può generare una sola commessa, e quello magari l'ha già fatta).
  const copiaDa = searchParams.get("copia_da");
  const copiaPreventivo = searchParams.get("copia_preventivo");
  const righeCopiate = useQuery({
    queryKey: ["righe-lavoro-precedente", copiaDa, copiaPreventivo], enabled: !!(copiaDa || copiaPreventivo) && !!effectiveCompany?.id, staleTime: Infinity,
    queryFn: async () => {
      if (copiaPreventivo) return righeDelPreventivo(supabase, effectiveCompany!.id, copiaPreventivo);
      const { data: origine, error: e } = await supabase.from("orders").select("id").eq("id", copiaDa!).eq("company_id", effectiveCompany!.id).maybeSingle();
      if (e || !origine) throw new Error("Lavoro non trovato");
      const { data, error } = await supabase.from("order_items").select(COLONNE_RIGHE_LAVORO).eq("order_id", copiaDa!).order("position", { ascending: true });
      if (error) throw error;
      return righeDaLavoroPrecedente(data ?? []);
    },
  });
  const righeCopiateRef = useRef(false);
  useEffect(() => {
    if (!righeCopiate.data || righeCopiateRef.current) return;
    righeCopiateRef.current = true;
    if (righeCopiate.data.length === 0) return;
    setOrderItems(righeCopiate.data);
    const totale = totaleDelleRighe(righeCopiate.data);
    if (totale > 0 && !parseDecimalIT(getValues("total_amount") ?? "")) setValue("total_amount", formatDecimalIT(totale));
    toast.success(t("{n} righe riprese", { n: righeCopiate.data.length }), { description: t("Correggi quantità e prezzi se serve.") });
  }, [righeCopiate.data, getValues, setValue]);

  // Clienti appena creati dal dialog inline. La query `useCompanyCustomers` viene
  // invalidata/rifetchata dopo la creazione; se quel refetch dovesse per qualsiasi
  // race non contenere ancora il nuovo cliente, lo perderemmo dal picker (bug reale:
  // "l'ho creato ma non lo vedo, e non voglio ricaricare"). Teniamo qui i nuovi
  // clienti in stato locale e li FONDIAMO nella lista renderizzata → il cliente
  // selezionato è SEMPRE visibile e selezionabile, a prescindere dalla cache.
  const [extraCustomers, setExtraCustomers] = useState<CompanyCustomer[]>([]);

  /* Chi, fra i clienti, e' un committente. Serve solo a dirlo: il menu li
     contiene tutti, e scegliendone uno da qui nascerebbe una commessa senza
     contratto ne' rendiconto. Niente cambio di firma alla RPC del picker, che
     e' usata da mezza applicazione: una query sua, leggera. */
  const { data: idCommittenti = new Set<string>() } = useQuery({
    queryKey: ["committenti-ids", effectiveCompany?.id],
    enabled: !!effectiveCompany?.id,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Set<string>> => {
      const { data } = await supabase
        .from("profiles").select("id")
        .eq("company_id", effectiveCompany!.id)
        .eq("customer_type", "appaltatore");
      return new Set(((data ?? []) as Array<{ id: string }>).map((r) => r.id));
    },
  });
  const customerOptions = useMemo(() => {
    const byId = new Map<string, CompanyCustomer>();
    for (const c of customers) byId.set(c.id, c);
    for (const c of extraCustomers) if (!byId.has(c.id)) byId.set(c.id, c);
    return Array.from(byId.values()).sort((a, b) => {
      const al = (a.last_name ?? "").toLowerCase(), bl = (b.last_name ?? "").toLowerCase();
      if (al !== bl) return al < bl ? -1 : 1;
      const af = (a.first_name ?? "").toLowerCase(), bf = (b.first_name ?? "").toLowerCase();
      return af < bf ? -1 : af > bf ? 1 : 0;
    });
  }, [customers, extraCustomers]);

  // ── Indirizzo cantiere (luogo dei lavori) precompilato dal cliente ──────────
  // Quando si seleziona un cliente, precompiliamo l'indirizzo del cantiere dalla
  // sua scheda: `site_address` (indirizzo cantiere) con fallback all'indirizzo di
  // fatturazione. Resta editabile (se il cantiere è altrove il commerciale lo
  // corregge). Alla creazione viene scritto su orders.indirizzo_lavori/work_address
  // con un UPDATE follow-up (la RPC atomica non ha queste colonne in whitelist).
  const { data: selectedCustomerAddr } = useQuery({
    queryKey: ["order-customer-address", customerId, effectiveCompany?.id],
    enabled: !!customerId && !!effectiveCompany?.id,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("address, city, postal_code, province, site_address, site_city, site_postal_code, site_province, site_lat, site_lng")
        .eq("id", customerId)
        .eq("company_id",effectiveCompany!.id)
        .maybeSingle();
      if (error) return null;
      return data as {
        address: string | null; city: string | null; postal_code: string | null; province: string | null;
        site_address: string | null; site_city: string | null; site_postal_code: string | null; site_province: string | null;
        site_lat: number | null; site_lng: number | null;
      } | null;
    },
  });
  const suggestedCantiere = useMemo(() => {
    const a = selectedCustomerAddr;
    if (!a) return "";
    const line = (street: string | null, cap: string | null, city: string | null, prov: string | null) =>
      [street, [cap, city].map((x) => (x ?? "").trim()).filter(Boolean).join(" "), prov]
        .map((x) => (x ?? "").trim())
        .filter(Boolean)
        .join(", ");
    const site = line(a.site_address, a.site_postal_code, a.site_city, a.site_province);
    return site || (invoiceId ? "" : line(a.address, a.postal_code, a.city, a.province));
  }, [selectedCustomerAddr,invoiceId]);
  useEffect(() => {
    if (!customerId) return;
    // Cambio cliente → riparte l'auto-compilazione (azzera il "toccato a mano").
    if (lastCantiereCustomerRef.current !== customerId) {
      cantiereTouchedRef.current = false;
      lastCantiereCustomerRef.current = customerId;
      setCantiereAddress("");
      setCantiereAddressData(null);
    }
    if (indirizzoContrattoRef.current) {
      setCantiereAddress(indirizzoContrattoRef.current);
      setCantiereAddressData(null);
      cantiereTouchedRef.current = true;
      return;
    }
    if (!cantiereTouchedRef.current && suggestedCantiere) {
      setCantiereAddress(suggestedCantiere);
      setCantiereAddressData(null);
    }
  }, [customerId, suggestedCantiere]);

  // ── Codice Commessa progressivo ────────────────────────────────────────────
  // Suggerimento auto-generato lato DB (prossimo_numero_commessa: {prefix}-{NNNN}
  // per azienda). Il campo resta editabile: se il commerciale scrive un codice
  // vince il manuale; se lo lascia vuoto, parte il progressivo.
  const { data: suggestedOrderCode } = useQuery({
    queryKey: ["prossimo-numero-commessa", effectiveCompany?.id],
    enabled: !!effectiveCompany?.id && !createdOrderId,
    staleTime: 0,
    // Senza memoria: alla seconda commessa usciva il codice appena usato, prima della rilettura.
    gcTime: 0,
    queryFn: async (): Promise<string | null> => {
      if (!effectiveCompany?.id) return null;
      const { data, error } = await supabase.rpc(
        "prossimo_numero_commessa" as never,
        { p_company_id: effectiveCompany.id } as never,
      );
      if (error) return null;
      return (data as string | null) ?? null;
    },
  });

  // Pre-compila UNA volta il codice quando è una commessa nuova e il campo è vuoto.
  // La RPC è asincrona → risolve DOPO l'eventuale ripristino bozza (sincrono al
  // mount): così rispetta un codice già presente (bozza o digitato) e non lo tocca.
  useEffect(() => {
    if (orderCodePrefilledRef.current || createdOrderId || !suggestedOrderCode) return;
    if ((getValues("order_code") || "").trim() !== "") {
      orderCodePrefilledRef.current = true;
      return;
    }
    orderCodePrefilledRef.current = true;
    setValue("order_code", suggestedOrderCode, { shouldDirty: false });
  }, [suggestedOrderCode, createdOrderId, draftRestored, getValues, setValue]);

  // Fetch order statuses for the company
  const { data: statuses = [], isLoading: statiInCaricamento, isError: erroreStati, refetch: ricaricaStati } = useQuery({
    queryKey: ["order-statuses", effectiveCompany?.id, "creazione"],
    queryFn: ({ signal }) => withAbortableClientTimeout(async (segnaleLettura) => {
      if (!effectiveCompany?.id) return [];

      const { data, error } = await supabase
        .from("order_statuses")
        .select("id, name, color, position, is_default")
        .eq("company_id", effectiveCompany.id)
        .order("position")
        .abortSignal(segnaleLettura);

      if (error) throw error;
      return data as OrderStatus[];
    }, "Stati iniziali commessa", 20_000, signal),
    enabled: !!effectiveCompany?.id,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

  // Set default status when statuses are loaded
  useEffect(() => {
    if (statuses.length > 0 && !statusId && !contrattoImportato) {
      setValue("status_id", statuses.find((status) => status.is_default)?.id ?? statuses[0].id);
    }
  }, [statuses, statusId, contrattoImportato, setValue]);

  // 2026-05-26 (audit fix P0): timezone bug.
  // PRIMA: `d.toISOString().split("T")[0]` convertiva una Date locale in UTC.
  // Utente italiano (CET/CEST) che selezionava "30 ottobre" alle 23:30 →
  // toISOString → "2026-10-29T22:00:00Z" → DB salvava expected_date="2026-10-29".
  // La data si "spostava indietro di un giorno" per scelte fatte a fine giornata.
  // ORA: format(d, "yyyy-MM-dd") da date-fns usa fuso orario locale.
  const toDateStr = (d: Date | undefined): string | null =>
    d ? format(d, "yyyy-MM-dd") : null;

  const inizioLavori = dataValida(workStartDate) ? format(workStartDate, "yyyy-MM-dd") : null;
  const fineLavori = dataValida(workEndDate) ? format(workEndDate, "yyyy-MM-dd") : null;
  const pianoFasi = useMemo(
    () => pianificaFasi(fasiDaCreare, { inizio: inizioLavori, fine: fineLavori, lavorativo: lavorativoCommessa }),
    [fasiDaCreare, inizioLavori, fineLavori, lavorativoCommessa],
  );

  // La nuova commessa parte dall'aliquota che l'azienda usa di più, finché nessuno la sceglie:
  // una bozza, un preventivo, un contratto o una fattura portano già la loro.
  const ivaToccataRef = useRef(false);
  const { data: aliquotaProposta } = useQuery({
    queryKey: ["aliquota-abituale", effectiveCompany?.id],
    enabled: !!effectiveCompany?.id,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("vat_rate")
        .eq("company_id", effectiveCompany!.id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return aliquotaAbituale((data ?? []).map((o) => o.vat_rate));
    },
  });
  const ivaDaAbitudine = !!aliquotaProposta && !ivaToccataRef.current && !draftRestored && !selectedQuoteId && !contrattoImportato && !invoiceId;
  useEffect(() => {
    if (!ivaDaAbitudine || !aliquotaProposta) return;
    const nuova = String(aliquotaProposta.aliquota);
    if (getValues("vat_rate") === nuova) return;
    setValue("vat_rate", nuova);
    setInstallments((prev) => ricalcolaRatePercentuali(prev, parseDecimalIT(getValues("total_amount")) * (1 + aliquotaProposta.aliquota / 100)));
  }, [ivaDaAbitudine, aliquotaProposta, getValues, setValue]);

  const contractDraftIdRef = useRef<string | null>(null);
  const [altriDettagliAperti, setAltriDettagliAperti] = useState(false);
  useEffect(() => {
    if (salespersonId || destinationWarehouseId || sedeId) setAltriDettagliAperti(true);
  }, [salespersonId, destinationWarehouseId, sedeId]);
  // Create order mutation
  const createOrderMutation = useMutation({
    mutationFn: async (options?: {contractDraft?: boolean}) => {
      if (!orderAccess.create) throw new Error(t("Non hai il permesso di creare commesse."));
      if (creationOnly && (contractSource || contrattoImportato || pendingFiles.length || (computoDaCollegare?.id && !computoDaCollegare.dalPreventivo))) {
        throw new Error(t("Per allegati, contratti e computi usa le rispettive sezioni autorizzate della commessa."));
      }
      if (createdOrderIdRef.current) {
        const id = createdOrderIdRef.current;
        if (contractSource && effectiveCompany?.id) await collegaAnalisiAllaCommessa(effectiveCompany.id, id, contractSource);
        if (contrattoImportato && effectiveCompany?.id && contrattoImportato.origine_lettura !== "computo" && contrattoImportato.natura_documento !== "offerta_fornitore" && !contractNeedsAllocation(contrattoImportato)) {
          await salvaPianoOperativoContratto({ companyId: effectiveCompany.id, orderId: id, piano: pianoOperativoContratto(contrattoImportato),
            fasi: fasiColPiano(fasiDaCreare, pianoFasi), articoli: orderItems.map((a, position) => ({ ...a, position })) });
        }
        const originaleInCommessa = contractSource && effectiveCompany?.id && user?.id
          ? await collegaOriginaleAi(supabase, id, effectiveCompany.id, user.id, contractSource) : null;
        return { id, success: true, originaleInCommessa };
      }
      if (!effectiveCompany?.id) throw new Error("Company not found");

      if (contrattoImportato && !workflowProfilo.data) throw new Error(t("Attendi il caricamento della configurazione aziendale prima di salvare."));
      const values = getValues();
      if (creationOnly && (!principale || values.pipeline_id !== PIPELINE_PRINCIPALE)) {
        throw new Error(t("Le pipeline personalizzate richiedono anche il permesso di gestire la commessa. Con il solo permesso di creazione usa la pipeline Principale."));
      }
      const sceltaPipeline={pipelineId:values.pipeline_id,faseId:values.pipeline_id===PIPELINE_PRINCIPALE?values.status_id:values.pipeline_stage_id};
      if (!principale && sceltaPipeline.pipelineId === PIPELINE_PRINCIPALE) throw new Error(t("Scegli la tipologia della commessa prima di salvare."));
      if(sceltaPipeline.pipelineId!==PIPELINE_PRINCIPALE){
        const attuale=await richiestaPipelineLocale<{pipeline:PipelineLocale[]}>(effectiveCompany.id);
        const errore=verificaPipelineCreazione(sceltaPipeline,attuale.pipeline,statuses);
        if(errore)throw new Error(errore);
      } else if(values.status_id && !statuses.some(s=>s.id===values.status_id))throw new Error(t("Lo stato iniziale non è più disponibile. Scegli uno stato dall’elenco."));
      if (contractSource) await verificaAnalisiPerNuovaCommessa(effectiveCompany.id, contractSource);

      if (options?.contractDraft) {
        if (!pianoContratto || pianoContratto.organizzazione !== "interventi_su_ordine" || values.description.trim().length < 3) throw new Error(t("Importa e verifica il contratto prima di salvarlo in bozza."));
        contractDraftIdRef.current ??= crypto.randomUUID();
        const draftId = contractDraftIdRef.current;
        const {error} = await (supabase as any).from("orders").insert({id:draftId,company_id:effectiveCompany.id,created_by:user!.id,
          workflow_kind:"contratto",description:values.description.trim(),order_code:values.order_code.trim()||null,
          internal_notes:contractPreparationNotes(pianoContratto),work_description:pianoContratto.extract.descrizione_lavori,
          status:"bozza",current_status_id:statuses.find(s=>/da verificare/i.test(s.name))?.id??null,
          total_amount:0,vat_rate:null,payment_type:null,customer_id:null});
        if(error && error.code!=="23505") throw error;
        if(error) {
          const check=await (supabase as any).from("orders").select("id").eq("id",draftId).eq("company_id",effectiveCompany.id).eq("workflow_kind","contratto").single();
          if(check.error || !check.data) throw error;
        }
        createdOrderIdRef.current=draftId; setCreatedOrderId(draftId);
        ricordaPipeline(draftId,values);
        setPipelineDaCompletare(values.pipeline_id!==PIPELINE_PRINCIPALE);
        saveDraft({...datiBozza,commessaCreataId:draftId,pipelineDaCompletare:values.pipeline_id!==PIPELINE_PRINCIPALE});
        if (contractSource) await collegaAnalisiAllaCommessa(effectiveCompany.id, draftId, contractSource);

        try { await saveContractOfficeTasks(effectiveCompany.id,draftId,user!.id,pianoContratto.ufficio,officeAssignments); }
        catch { toast.warning(t("Bozza salvata: verifica gli adempimenti d’ufficio nel dettaglio prima di proseguire.")); }
        return {id:draftId,success:true};
      }
      if (invoiceId) {
        if (!invoiceSource.data || isNotaCredito(invoiceSource.data.document_type)) throw new Error(t("Questa fattura non può generare una nuova commessa."));
        const fresh = await riconciliaEmessa(effectiveCompany.id,invoiceId);
        if (fresh.status !== "ok" || fresh.order_id || fresh.customer_id !== values.customer_id) throw new Error(t("Verifica il cliente e la commessa già collegata prima di creare un nuovo lavoro."));
        if (!cantiereAddress.trim()) throw new Error(t("Conferma l’indirizzo effettivo del cantiere: non viene dedotto dalla fattura."));
      }
      const totalVal = parseDecimalIT(values.total_amount);
      if (!values.vat_rate.trim()) throw new Error(t("Conferma l’IVA prima di salvare."));
      if (contrattoImportato && !salPayment && !installments.length) throw new Error(t("Conferma il piano dei pagamenti prima di salvare."));
      if (contrattoImportato && values.pipeline_id===PIPELINE_PRINCIPALE && !values.status_id) throw new Error(t("Conferma lo stato iniziale della commessa: la lettura del documento non prova che sia firmato."));
      const fiscalForSave = calcolaIvaContratto(values.total_amount, values.vat_rate, values.vat_split);
      if (fiscalForSave.error) throw new Error(fiscalForSave.error);
      if (values.vat_rate === IVA_MISTA) await verificaSupportoIvaMista();
      if (values.payment_terms) {
        const issue=verificaPianoSal(values.payment_terms,installments,fiscalForSave.gross);
        if(issue)throw new Error(issue);
        await verificaSupportoPianoSal();
      }
      const vatValue = fiscalForSave.effectiveRate;
      const fCost = parseDecimalIT(values.financing_cost || "");
      if (values.payment_type === "financing" && fCost > 0 && !financingCostMode) {
        throw new Error(t("Scegli se il costo della finanziaria è trattenuto o pagato separatamente."));
      }
      if (financingCostMode) {
        verificaCostoSuPiano(fCost, financingCostMode, installments);
        await verificaSupportoModalitaFinanziaria();
      }

      // Compute legacy columns from installments for backward compat
      // Solo il saldo finale prende il residuo (se il contratto non ne dichiara già l'importo):
      // i SAL intermedi restano col loro importo.
      const installmentsForSave = conSaldoFinale(senzaRateVuote(installments), balance, i => !!i.amount_from_contract);
      const rateContrattoIncomplete = contrattoImportato && !salPayment ? contractInstallmentWarning(installmentsForSave, totalWithVat) : null;
      if (rateContrattoIncomplete) throw new Error(rateContrattoIncomplete);
      const legacy = installmentsToLegacyColumns(installmentsForSave);

      const creationIsAtomic = orderAccess.scoped;
      const cantiere = cantiereAddress.trim();
      const coordinateIniziali = coordinateIndirizzoCantiere(cantiereAddressData, cantiere);
      if (!cantiereAddressData && cantiere === suggestedCantiere && selectedCustomerAddr?.site_lat != null && selectedCustomerAddr?.site_lng != null) {
        coordinateIniziali.work_lat = selectedCustomerAddr.site_lat;
        coordinateIniziali.work_lng = selectedCustomerAddr.site_lng;
      }
      const orderData = {
        company_id: effectiveCompany.id,
        customer_id: values.customer_id,
        order_code: (values.order_code || "").trim() || null,
        description: values.description,
        total_amount: totalVal,
        ...legacy,
        payment_type: values.payment_type,
        balance_amount: balance,
        expected_date: toDateStr(values.expected_date),
        internal_notes: values.internal_notes || null,
        current_status_id: values.status_id,
        vat_rate: vatValue,
        ...(values.payment_terms ? {payment_terms:values.payment_terms} : {}),
        ...(values.vat_rate === IVA_MISTA && values.vat_split ? {vat_breakdown: serializzaIvaMista(values.vat_split)} : {}),
        warehouse_arrival_date: toDateStr(values.warehouse_arrival_date),
        work_start_date: toDateStr(values.work_start_date),
        work_end_date: toDateStr(values.work_end_date),
        financing_cost: fCost,
        ...(financingCostMode ? { financing_cost_mode: financingCostMode } : {}),
        has_building_bonus: values.has_building_bonus,
        assigned_to: values.assigned_to || null,
        destination_warehouse_id: values.destination_warehouse_id || null,
        sede_id: values.sede_id || null,
        ...(creationIsAtomic ? {
          bonus_lines: values.has_building_bonus && bonusMultipliEnabled ? serializeBonusLines(bonusLines) : [],
          indirizzo_lavori: cantiere || null, work_address: cantiere || null,
          ...coordinateIniziali,
          workflow_kind: pianoContratto?.organizzazione === "interventi_su_ordine" ? "contratto" : "commessa",
          initial_phases: fasiDalModello ? fasiColPiano(fasiDaCreare, pianoFasi) : [],
          initial_pa: pianoSalvataggio(bozzeRiferimentiPa, []).inserire,
          riferimenti_pa_attivi: riferimentiPaAttivi,
          initial_pipeline_id: values.pipeline_id,
          ...(selectedQuoteId && !fasiDalModello ? { initial_quote_calendar: {
            saturday: settimanaLavorativa === 6, closures: [...chiusure],
          } } : {}),
        } : {}),
      };

      // Le quantità restano vere (12,5 m²); solo un articolo di magazzino con
      // decimali diventa 1 × il totale, perché il magazzino conta pezzi interi
      // (vedi rigaConQuantitaIntera).
      const itemsPayload = orderItems.map(rigaConQuantitaIntera).map((item, index) => ({
        name: item.name,
        description: item.description || null,
        quantity: item.quantity,
        unita_misura: item.unita_misura?.trim() || null,
        riferimento: item.riferimento ?? null,
        specifiche: item.specifiche ?? null,
        status: item.status,
        position: index,
        supplier_id: item.supplier_id || null,
        purchase_price: item.purchase_price || 0,
        ...(selectedQuoteId && item.origine_preventivo_id ? { origine_preventivo_id: item.origine_preventivo_id } : {}),
        vat_rate: item.vat_rate ?? 22,
        stock_item_id: item.stock_item_id || null,
        unit_price: item.unit_price ?? 0,
        discount_percent: item.discount_percent ?? 0,
        standard_cost: item.standard_cost ?? 0,
        // Aggancio al listino, arrivo previsto e distinta: viaggiano con la voce
        // così la commessa nasce con gli stessi dati che il modulo mostra.
        article_template_id: item.article_template_id || null,
        product_code: item.product_code || null,
        categoria: item.categoria || null,
        delivery_date: item.delivery_date || null,
        posizioni: item.posizioni?.length ? item.posizioni : null,
        is_paid: item.is_paid || false,
        paid_date: item.paid_date || null,
        payment_method: item.payment_method || null,
        deposit_amount: item.deposit_amount || 0,
        deposit_paid: item.deposit_paid || false,
        deposit_paid_date: item.deposit_paid_date || null,
        balance_amount: item.balance_amount || 0,
        balance_paid: item.balance_paid || false,
        balance_paid_date: item.balance_paid_date || null,
        balance_expected_date: item.balance_expected_date || null,
        deposit_expected_date: item.deposit_expected_date || null,
        // ── spina misure (prodotti su misura): porta famiglia/assi/misura iniziale dal preventivo ──
        family_id: item.family_id || null,
        axis_selections: item.axis_selections ?? null,
        misure_preventivo: item.misure_preventivo ?? null,
        measure_status: item.measure_status || null,
        // Le posizioni su misura: gli articoli normali non mandano queste chiavi.
        ...(item.gruppo_id ? {
          gruppo_id: item.gruppo_id, riferimento: item.riferimento ?? null,
          specifiche: item.specifiche ?? null, prezzo_fonte: item.prezzo_fonte ?? null,
        } : {}),
      }));

      const salespersonPayload = (values.salesperson_id && values.salesperson_data)
        ? {
            salesperson_id: values.salesperson_id,
            commission_type: values.salesperson_data.commission_type,
            commission_value: values.salesperson_data.commission_value,
            compensation_mode: values.salesperson_data.compensation_mode || null,
          }
        : null;

      // Installments payload for the new table.
      // Gli ultimi quattro campi mancavano: la pagina di creazione mostra il
      // selettore dell'evento di cantiere (per questo riceve `statiCommessa`),
      // ma la rata arrivava al database come "data fissa" senza stato agganciato.
      // La scelta si perdeva in silenzio, e ricompariva solo se qualcuno
      // riapriva la commessa e la risalvava. `create_order_atomic` questi campi
      // li legge da sempre.
      const installmentsPayload = installmentsForSave.map((i, idx) => ({
        // Tolte le rate vuote, le posizioni restano in fila (0, 1, 2…).
        position: idx,
        label: i.label,
        type: i.type,
        amount: i.amount,
        is_paid: i.is_paid,
        paid_date: i.paid_date || null,
        expected_date: i.expected_date || null,
        trigger_evento: i.trigger_evento || 'data_fissa',
        trigger_status_id: i.trigger_status_id || null,
        trigger_numero: i.trigger_numero ?? null,
        giorni_preavviso: i.giorni_preavviso ?? 7,
        importo_da_misurare: i.importo_da_misurare ?? false,
        trigger_soglia: i.trigger_soglia ?? null,
        trigger_fase: i.trigger_fase ?? null,
        termine_giorni: i.termine_giorni ?? 0,
        termine_fine_mese: i.termine_fine_mese ?? false,
      }));

      // Solo da un vinto. Un vinto nella forma vecchia si riscrive adesso; se poi la creazione viene rifiutata,
      // qui sotto torna com'era.
      if (selectedQuoteId && preventivoDaVincere) throw new Error(t(SOLO_DA_UN_VINTO));
      if (selectedQuoteId && await serieGiaInCommessa(effectiveCompany.id, selectedQuoteId)) throw new Error(t(SERIE_GIA_IN_COMMESSA));
      let versionePreventivo = quotePrefill?.version;
      if (selectedQuoteId && quotePrefill?.diventaVinto) {
        versionePreventivo = await segnaVintoConLaCommessa(effectiveCompany.id, selectedQuoteId, quotePrefill.version);
        queryClient.setQueryData(["quote-prefill", selectedQuoteId], { ...quotePrefill, diventaVinto: false, version: versionePreventivo });
      }

      const createOrderAtomic = supabase.rpc.bind(supabase) as unknown as (
        fn: "create_order_atomic" | "crea_commessa_preventivo_atomic",
        args: Record<string, unknown>
      ) => Promise<{ data: { order_id: string } | null; error: { message: string } | null }>;
      const { data, error } = creationIsAtomic ? {
        data: await createAuthorizedOrder({companyId:effectiveCompany.id,data:orderData,items:itemsPayload,installments:installmentsPayload,salesperson:salespersonPayload,
          ...(selectedQuoteId ? {quote:{id:selectedQuoteId,version:quotePrefill?.version}} : {})}),error:null,
      } : await createOrderAtomic(selectedQuoteId ? "crea_commessa_preventivo_atomic" : "create_order_atomic", {
        p_order_data: orderData,
        p_items: itemsPayload,
        p_salesperson: salespersonPayload,
        ...(selectedQuoteId ? { p_quote_id: selectedQuoteId, p_quote_version: versionePreventivo } : { p_user_id: user!.id }),
        p_installments: installmentsPayload,
      });

      if (error) {
        // Commessa rifiutata: niente vinto falso, il preventivo torna com'era.
        if (selectedQuoteId && quotePrefill?.diventaVinto && versionePreventivo !== undefined) {
          const versione = await annullaVintoConLaCommessa(effectiveCompany.id, selectedQuoteId, versionePreventivo, quotePrefill.stato);
          if (versione !== null) queryClient.setQueryData(["quote-prefill", selectedQuoteId], { ...quotePrefill, version: versione });
        }
        throw error;
      }
      const result = data as unknown as { id: string; success: boolean; originaleInCommessa?: StoredContractFile | null };
      if (!result || !result.id) {
        throw new Error("Risposta inattesa dalla funzione atomica");
      }
      // La commessa esiste già: un errore nelle operazioni successive non deve abilitarne una seconda.
      createdOrderIdRef.current = result.id;
      ricordaPipeline(result.id,values);
      setCreatedOrderId(result.id);
      if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current);
      setPipelineDaCompletare(values.pipeline_id!==PIPELINE_PRINCIPALE);
      saveDraft({ ...datiBozza, commessaCreataId: result.id,pipelineDaCompletare:values.pipeline_id!==PIPELINE_PRINCIPALE });
      if (contractSource) {
        try { await collegaAnalisiAllaCommessa(effectiveCompany.id, result.id, contractSource); }
        catch (e) { toast.warning(t("Commessa creata: analisi da collegare"), { description: e instanceof Error ? e.message : t("Riprova il completamento."), duration: 12000 }); return { ...result, fasiDaVerificare: true }; }
      }


      // Collega il preventivo di origine alla commessa (se creata da un preventivo via
      // ?quote_id / "Importa da preventivo") → la commessa mostrerà il "Preventivo collegato", il blocca prezzo la
      // segue, e la pagina del preventivo (che non offre una seconda commessa) rilegge la commessa collegata.
      if (selectedQuoteId) {
        const { collegata } = await collegaPreventivoAllaCommessa({
          queryClient,
          orderId: result.id,
          quoteId: selectedQuoteId,
          quoteNumber: quotePrefill?.quoteNumber ?? null,
          customerId: values.customer_id || null,
          linkAlreadyConfirmed: creationIsAtomic,
        });
        ricordaClientePerLaCommessa(selectedQuoteId, null);
        // Stato e «Apri commessa» nel preventivo e negli elenchi.
        void queryClient.invalidateQueries({ predicate: (q) => ["module-quote", "hub-commessa", "quote-prefill"].includes(String(q.queryKey[0])) || String(q.queryKey[0]).startsWith("unified-prev") });
        if (!collegata) {
          toast.warning(t("La commessa è stata creata, ma non risulta collegata al preventivo"), {
            description: t("Dal preventivo potresti rivedere «Crea commessa»: controlla di non farne una seconda."),
            duration: 12000,
          });
        }
        // Le fasi nate dai capitoli del preventivo prendono le date dall'inizio lavori, come quelle del modello.
        const dateErr = creationIsAtomic ? null : await dateAlleFasiCreate(result.id, { inizio: inizioLavori, fine: fineLavori, lavorativo: lavorativoCommessa }, {
          leggiFasi: (id) => supabase.from("order_work_phases").select("id, position, start_date, end_date").eq("order_id", id),
          // order_work_subphases non è nei tipi generati: come in useSottofasi.
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          leggiSottofasi: (ids) => (supabase as any).from("order_work_subphases").select("phase_id, position, giorni, in_parallelo").in("phase_id", ids),
          scriviDate: (id, date) => supabase.from("order_work_phases").update(date).eq("id", id),
        });
        if (dateErr) {
          console.warn("[CreateOrder] date delle fasi dal preventivo non scritte:", dateErr);
          toast.warning(t("Fasi senza date"), { description: t("La commessa è stata creata: le date delle fasi si mettono dal Cantiere."), duration: 10000 });
        }
      }

      // La lettura AI non certifica una firma. Il contratto firmato nasce solo
      // dopo la verifica esplicita dell'utente e della data effettiva di firma.
      // Il file non confermato resta tra gli allegati della commessa.
      // L'originale letto dall'AI aspetta fuori dalla commessa (documenti-smart): ora che la commessa esiste
      // entra nei suoi documenti, registrato come «vendita», e il contratto firmato punta a quella copia.
      let originaleInCommessa: StoredContractFile | null = null;
      if (contractSource && contrattoImportato && !selectedQuoteId) {
        try {
          originaleInCommessa = await collegaOriginaleAi(supabase, result.id, effectiveCompany!.id, user!.id, contractSource);
          // Viaggia con l'esito fino a onSuccess: la copia in coda dello stesso file non si carica una seconda volta.
          result.originaleInCommessa = originaleInCommessa;
        } catch (e) {
          toast.warning(t("Commessa creata, ma l'originale del contratto non è nei documenti"), { description: messaggioErrore(e), duration: 12000 });
        }
      }
      const firmaConfermata = dataFirmaVerificata(contractSource, new Date().toLocaleDateString("en-CA"));
      if (!selectedQuoteId && contrattoImportato && originaleInCommessa && firmaConfermata && contrattoImportato.natura_documento !== "offerta_fornitore") {
        const collegaContratto = supabase.rpc.bind(supabase) as unknown as (
          fn: "contratto_importato_collega", args: Record<string, unknown>,
        ) => Promise<{ error: { message: string } | null }>;
        const { error: erroreContratto } = await collegaContratto("contratto_importato_collega", {
          p_order: result.id,
          p_path: originaleInCommessa.path,
          p_nome: originaleInCommessa.name,
          p_mime: originaleInCommessa.mime,
          p_firmato_il: firmaConfermata,
        });
        if (erroreContratto) {
          toast.warning(t("Commessa creata, ma il contratto non è stato registrato"), { description: erroreContratto.message, duration: 12000 });
        }
      }

      // v8.6.42 — sede_id non è nel RPC create_order_atomic, viene
      // settato con un UPDATE follow-up (best-effort, non blocca l'ordine).
      // La colonna orders.sede_id è FK opzionale (vedi migration create_sedi_system).
      // Stesso trattamento per il magazzino di competenza: il selettore in
      // pagina esisteva da sempre ma la RPC non lo gestisce, e fino a questa
      // migration la colonna non c'era proprio — quello che l'utente sceglieva
      // si perdeva in silenzio.
      const fuoriRpc: Record<string, unknown> = {};
      if (values.sede_id) fuoriRpc.sede_id = values.sede_id;
      if (values.destination_warehouse_id) {
        fuoriRpc.destination_warehouse_id = values.destination_warehouse_id;
      }
      if (!creationIsAtomic && Object.keys(fuoriRpc).length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error: sedeErr } = await (supabase as any)
          .from("orders")
          .update(fuoriRpc)
          .eq("id", result.id);
        if (sedeErr) {
          console.warn("[CreateOrder] update sede/magazzino fallito (ordine creato comunque):", sedeErr.message);
          toast.warning(t("Commessa creata, ma sede e magazzino non sono stati salvati: impostali dalla commessa."));
        }
      }

      // Ripartizione bonus → order_bonus_lines (tabella a sé, non in whitelist
      // della RPC atomica). Best-effort: la commessa è già creata, un errore qui
      // non deve farla sparire — ma lo diciamo, perché senza righe le causali
      // dei bonifici parlanti non esistono.
      if (!creationIsAtomic && values.has_building_bonus && bonusMultipliEnabled && bonusLines.length > 0 && result.id) {
        const payload = serializeBonusLines(bonusLines).map((r) => ({
          ...r,
          order_id: result.id,
          company_id: effectiveCompany.id,
        }));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error: bonusErr } = await (supabase as any).from("order_bonus_lines").insert(payload);
        if (bonusErr) {
          console.warn("[CreateOrder] salvataggio ripartizione bonus fallito:", bonusErr.message);
          toast.error(t("Ripartizione bonus non salvata"), {
            description: t("La commessa è stata creata: riapri la scheda e reinserisci la divisione tra agevolazioni."),
          });
        }
      }

      // Indirizzo cantiere → orders.indirizzo_lavori + work_address (best-effort,
      // non blocca l'ordine). La RPC atomica non ha queste colonne in whitelist.
      if (!creationIsAtomic && cantiere && result.id) {
        const patch: Record<string, unknown> = { indirizzo_lavori: cantiere, work_address: cantiere, ...coordinateIndirizzoCantiere(cantiereAddressData, cantiere) };
        if (!cantiereAddressData && cantiere === suggestedCantiere && selectedCustomerAddr?.site_lat != null && selectedCustomerAddr?.site_lng != null) {
          patch.work_lat = selectedCustomerAddr.site_lat;
          patch.work_lng = selectedCustomerAddr.site_lng;
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error: cantErr } = await (supabase as any).from("orders").update(patch).eq("id", result.id);
        if (cantErr) { console.warn("[CreateOrder] update indirizzo cantiere fallito (ordine creato comunque):", cantErr.message); toast.warning(t("Commessa creata, ma l'indirizzo del cantiere non è stato salvato: impostalo dalla commessa.")); }
      }

      if (!creationIsAtomic && pianoContratto?.organizzazione === "interventi_su_ordine" && result.id) {
        const {error: contractKindError} = await (supabase as any).from("orders").update({workflow_kind:"contratto"}).eq("id",result.id).eq("company_id",effectiveCompany.id);
        if(contractKindError) toast.warning(t("Commessa creata: usa «Organizza come contratto con interventi» nel dettaglio per completare il collegamento."));
      }
      // Le fasi scelte nel modulo (o quelle di partenza dell'azienda): fasi e sottofasi in un colpo
      // solo, dal server. Come le altre scritture dopo la RPC, un errore non fa sparire la commessa.
      if (pianoContratto?.ufficio.length && result.id) {
        try {
          await saveContractOfficeTasks(effectiveCompany.id, result.id, user!.id, pianoContratto.ufficio, officeAssignments);
        } catch (error) {
          toast.error(t("Commessa creata, adempimenti di ufficio da completare"), { description: t("Non creare una seconda commessa. Il riepilogo è nelle note interne: verifica le attività della commessa."), duration: 15000 });
          logger.error("Salvataggio adempimenti contratto", error);
        }
      }
      const pianoImportato = contrattoImportato && contrattoImportato.origine_lettura !== "computo" && contrattoImportato.natura_documento !== "offerta_fornitore" && !contractNeedsAllocation(contrattoImportato);
      if (pianoImportato && contrattoImportato) {
        try {
          await salvaPianoOperativoContratto({ companyId: effectiveCompany.id, orderId: result.id, piano: pianoOperativoContratto(contrattoImportato),
            fasi: fasiColPiano(fasiDaCreare, pianoFasi), articoli: orderItems.map((a, position) => ({ ...a, position })) });
        } catch (e) {
          toast.warning(t("Commessa creata: collegamenti del piano da completare"), { description: e instanceof Error ? e.message : t("Riprova dalla commessa già creata."), duration: 12000 });
          return { ...result, fasiDaVerificare: true };
        }
      } else if (!creationIsAtomic && fasiDalModello && fasiDaCreare.length && result.id) {
        const fasiConDate = fasiColPiano(fasiDaCreare, pianoFasi);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const fasiErr = await salvaFasiDiPartenza(result.id, fasiConDate, (nome, args) => (supabase as any).rpc(nome, args));
        if (fasiErr) {
          console.warn("[CreateOrder] fasi di partenza non aggiunte (ordine creato comunque):", fasiErr);
          toast.error("Fasi non aggiunte", {
            description: t("La commessa è stata creata. Verifica le fasi nel Cantiere prima di aggiungerle di nuovo."),
            duration: 15000,
          });
          return { ...result, fasiDaVerificare: true };
        }
      }

      // Il computo caricato in «Carica contratto» diventa il computo della commessa, con fasi, sottofasi e voci
      // con gli importi (17/11/2026): non si ricarica nella scheda Computo, e «Genera dal computo» lo trova già.
      if (contrattoImportato?.origine_lettura === "computo" && contrattoImportato.voci.length && result.id) {
        const sorgente = originaleInCommessa ?? contractSource;
        if (sorgente) {
          try {
            const esito = await computoInCommessa(result.id, effectiveCompany!.id, user?.id, sorgente, contrattoImportato);
            toast.success(t("Computo salvato nella commessa: {lavorazioni} lavorazioni in {fasi} fasi", { lavorazioni: esito.lavorazioni, fasi: esito.fasi }), {
              description: t("Con gli importi del computo. I materiali si generano dalla scheda Materiali con «Genera dal computo», senza ricaricarlo."),
              duration: 10000,
            });
          } catch (e) {
            toast.warning(t("Commessa creata, computo da caricare nella scheda Computo"), { description: messaggioErrore(e), duration: 15000 });
          }
        }
      }

      return result;
    },
    onSuccess: async (order) => {
      if (invoiceId && effectiveCompany?.id) {
        try {
          const linked = await riconciliaEmessa(effectiveCompany.id,invoiceId,true,order.id);
          if (linked.status !== "ok") throw new Error(linked.motivo);
          queryClient.invalidateQueries({queryKey:["fatture-emesse-importate",effectiveCompany.id]});
          queryClient.invalidateQueries({queryKey:["collegamenti-emessa",effectiveCompany.id,invoiceId]});
        } catch {
          toast.error(t("Commessa creata, collegamento fattura da completare"), { description:t("Non creare un'altra commessa. Apri il dettaglio della fattura e collega quella appena salvata."), duration:15000 });
        }
      }
      if (generaleDaUrl && generaleDaUrlNome) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error: generaleErr } = await (supabase as any).rpc("commessa_generale_collega", { p_generale_id: generaleDaUrl, p_commesse: [order.id] });
        if (generaleErr) {
          toast.error(t("Commessa creata, ma non è entrata nella commessa generale"), { description: t("Non crearne un'altra: aprila dalla generale con «Collega commesse»."), duration: 15000 });
        } else {
          queryClient.invalidateQueries({ queryKey: ["commessa-generale-riepilogo", generaleDaUrl] });
        }
      }
      if (garaDaUrl) {
        try { await collegaCommessaAllaGara(garaDaUrl, order.id); queryClient.invalidateQueries({ queryKey: ["gare"] }); }
        catch (e) { toast.error(t("Commessa creata, ma non è collegata alla gara"), { description: t("Non crearne un'altra: collegala dalla gara, nel passo «Esito». {errore}", { errore: messaggioErrore(e) }), duration: 15000 }); }
      }
      if (!orderAccess.scoped && (bozzeRiferimentiPa.length || riferimentiPaAttivi)) {
        try {
          // Il cliente PA accende la sezione da sé (trigger sul database): qui solo l'interruttore a mano.
          await salvaRiferimentiPa(order.id, bozzeRiferimentiPa, [], riferimentiPaAttivi ? true : undefined);
        } catch (e) {
          toast.error(t("Commessa creata, dati appalto da completare"), { description: t("Non creare un'altra commessa: inseriscili dalla Panoramica. {errore}", { errore: e instanceof Error ? e.message : "" }), duration: 15000 });
        }
      }
      let pipelineNonAssegnata=false;
      const sceltaPipeline={pipelineId:getValues("pipeline_id"),faseId:getValues("pipeline_stage_id")};
      if(sceltaPipeline.pipelineId!==PIPELINE_PRINCIPALE){
        try {await assegnaPipelineNuovaCommessa(sceltaPipeline,order.id,pipelineCommessa.assegnaFase);setPipelineDaCompletare(false);if(effectiveCompany?.id)dimenticaPipelineDaAssegnare(effectiveCompany.id,order.id);}
        catch(error){pipelineNonAssegnata=true;setPipelineDaCompletare(true);toast.error(t("Commessa creata, assegnazione alla pipeline da completare"),{description:t("La commessa esiste già: usa Riprova assegnazione, senza crearne un’altra. {errore}",{errore:error instanceof Error?error.message:""}),duration:15000});}
      }
      // La pipeline rimasta indietro sta nel suo elenco: tenuta anche in bozza, «Nuova commessa» si riapriva sempre
      // su questa commessa, coi campi spenti.
      if("fasiDaVerificare" in order && order.fasiDaVerificare)saveDraft({...datiBozza,commessaCreataId:order.id,pipelineDaCompletare:pipelineNonAssegnata});
      else clearDraft();
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["letture-contratto-salvate"] });
      queryClient.invalidateQueries({ queryKey: ["margin"] });
      queryClient.invalidateQueries({ queryKey: ["break-even"] });
      queryClient.invalidateQueries({ queryKey: ["cruscotto"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["cashflow"] });
      setCreatedOrderId(order.id);

      // Playbook automatico: se l'azienda ha attivato l'interruttore, crea le
      // attività standard della commessa. Wrap in try/catch: non deve MAI
      // rompere la creazione (idempotente lato helper).
      try {
        if (effectiveCompany?.id) {
          const { data: comp } = await supabase
            .from("companies").select("playbook_auto_apply").eq("id", effectiveCompany.id).maybeSingle();
          if (pianoContratto?.organizzazione !== "interventi_su_ordine" && (comp as { playbook_auto_apply?: boolean } | null)?.playbook_auto_apply) {
            await applyPlaybookToOrder({ companyId: effectiveCompany.id, orderId: order.id, vertical, baseDate: new Date(), assignedTo: getValues("assigned_to") || null });
          }
        }
      } catch { /* non bloccare la creazione della commessa */ }

      // v8.6.89 — analytics
      // 2026-05-26 (audit fix P0): `values` non è in scope qui (era una const
      // della mutationFn). Inoltre le chiavi erano in italiano (importo_totale,
      // cliente_id) mentre il form schema usa nomi inglesi (total_amount,
      // customer_id). Risultato: ReferenceError silenzioso interrompeva
      // onSuccess → niente navigate, niente upload allegati, niente toast.
      // FIX: leggo i values direttamente dal form via getValues(), e wrap
      // in try/catch così un fail analytics non rompe il flow utente.
      try {
        const formValues = getValues();
        track(ANALYTICS_EVENTS.ORDER_CREATED, {
          order_id: order.id,
          order_value: parseDecimalIT(formValues.total_amount),
          has_customer: !!formValues.customer_id,
          plan_slug: currentPlan?.slug,
        });
      } catch (analyticsErr) {
        // Non-blocking: i log analytics non devono fermare il salvataggio
        logger.warn("[CreateOrder] analytics track failed", analyticsErr);
      }

      // Upload pending files
      if (!creationOnly && pendingFiles.length > 0) {
        let uploaded = 0;
        const originaleInCommessa = order.originaleInCommessa ?? null;
        for (const pf of pendingFiles) {
          // L'originale del contratto è già entrato nei documenti con collegaOriginaleAi.
          if (originaleInCommessa && pf.file.name === originaleInCommessa.name && (originaleInCommessa.size == null || pf.file.size === originaleInCommessa.size)) { uploaded++; continue; }
          try {
            const { file } = await riduciFile(pf.file);
            const filePath = percorsoDocumento(order.id, file.name);
            await stageCommercialUpload({companyId:effectiveCompany!.id,bucket:"order-attachments",path:filePath,sourceType:"order",sourceId:order.id});
            const { error: uploadError } = await supabase.storage
              .from("order-attachments")
              .upload(filePath, file, { contentType: file.type || undefined });
            if (uploadError) throw uploadError;
            const miniatura = await caricaMiniatura("order-attachments", filePath, file);
            const cartellaId = cartellaDelFileInCoda(pf, cartelleDocumenti);

            const { error: dbError } = await supabase
              .from("order_attachments")
              .insert({
                order_id: order.id,
                file_name: file.name,
                file_url: filePath,
                file_type: file.type || "application/octet-stream",
                file_size: file.size,
                uploaded_by: user!.id,
                visible_to_customer: pf.visibleToCustomer,
                folder_id: cartellaId,
                access_scope: ambitoFileInCoda(pf, cartellaId, cartelleDocumenti, permessi),
                thumb_path: miniatura,
              } as never);
            if (dbError) {
              await supabase.storage.from("order-attachments").remove(miniatura ? [filePath, miniatura] : [filePath]);
              throw dbError;
            }
            uploaded++;
          } catch (err) {
            logger.error("File upload error:", err);
            toast.error(t("Errore caricamento"), { description: t("Errore nel caricare \"{nome}\".", { nome: pf.file.name }) });
          }
        }
        setPendingFiles([]);
        queryClient.invalidateQueries({ queryKey: ["order-attachments", order.id] });
        if (!("fasiDaVerificare" in order && order.fasiDaVerificare)) toast.success(t("Commessa creata"), { description: t("{caricati} di {totale} documenti caricati.", { caricati: uploaded, totale: pendingFiles.length }) });
      } else {
        if (!("fasiDaVerificare" in order && order.fasiDaVerificare)) toast.success(t("Commessa creata"), { description: t("La commessa è stata creata con successo.") });
      }

      if(pipelineNonAssegnata)return;
      // Creation-only access keeps its successful receipt without opening a
      // detail page whose consultation was not granted.
      if(!orderAccess.read) return;

      // Auto-navigate to the new order detail
      if ("fasiDaVerificare" in order && order.fasiDaVerificare) return;
      if (computoDaCollegare) {
        // Il computo si aggancia alla commessa appena nata e si apre l'anteprima dei materiali.
        if (!creationOnly && computoDaCollegare.id) {
          const { error: erroreComputo } = await supabase.from("computo_uploads").update({ order_id: order.id }).eq("id", computoDaCollegare.id).is("order_id", null);
          if (erroreComputo) toast.warning(t("Commessa creata, ma il computo non si è collegato"), { description: t("Lo ricarichi dal dettaglio della commessa.") });
        }
        navigate(`/azienda/ordini/${order.id}?tab=articoli&genera=1`);
        return;
      }
      // Arrivati da «Nuovo contratto» sulla scheda del cliente: finita la commessa si apre il contratto.
      if (searchParams.get("contratto") === "1") { navigate(`/azienda/ordini/${order.id}?contratto=1`); return; }
      navigate(`/azienda/ordini/${order.id}${"fasiDaVerificare" in order && order.fasiDaVerificare ? "?tab=cantiere&vista_cantiere=lavorazioni" : ""}`);
    },
    onError: (error) => {
      if (createdOrderIdRef.current) {
        toast.warning(t("Commessa creata: alcuni dettagli sono da verificare"), {
          description: t("Apri la commessa già creata. Non è necessario crearne un’altra."), duration: 15000,
        });
        logger.error("[CreateOrder] completamento successivo alla creazione fallito", error);
        return;
      }
      // 2026-05-27 (audit fix P1): mapping errori postgres → messaggi
      // italiani user-friendly. Prima l'utente edile vedeva stringhe come
      // "duplicate key value violates unique constraint orders_order_code_key"
      // senza capire cosa fare.
      const { title, description } = friendlyPostgresError(error, {
        operation: "creazione commessa",
      });
      toast.error(title, { description });
      logger.error("Create order error:", error);
    },
  });

  const onSubmit = (values: OrderFormValues) => {
    // Enter sul form bypassa il disabled del bottone submit: guardia esplicita
    if (createOrderMutation.isPending || createdOrderIdRef.current) return;
    if (!orderAccess.create) { toast.error(t("Non hai il permesso di creare commesse.")); return; }
    if (!principale && values.pipeline_id === PIPELINE_PRINCIPALE) {
      toast.error(t("Scegli la tipologia della commessa prima di salvare."));
      return;
    }
    if ((clientePa || riferimentiPaAttivi) && bozzeRiferimentiPa.some(bozzaHaErrori)) {
      toast.error(t("Dati appalto da correggere"), { description: t("Un CIG, un CUP o un codice ufficio non ha il formato giusto: correggilo o svuotalo.") });
      return;
    }
    if (contrattoImportato && !salPayment && !installments.length) {
      toast.error(t("Pagamenti da confermare"), { description: t("Il contratto non dichiara un piano di rate. Definiscilo esplicitamente prima di salvare.") });
      return;
    }
    if (contrattoImportato && values.pipeline_id===PIPELINE_PRINCIPALE && !values.status_id) {
      toast.error(t("Conferma lo stato iniziale"),{description:t("La lettura del documento non prova che sia firmato. Scegli lo stato corretto prima di salvare.")});
      return;
    }
    const rateContrattoIncomplete = contrattoImportato && !salPayment ? contractInstallmentWarning(conSaldoFinale(installments, balance, i => !!i.amount_from_contract), totalWithVat) : null;
    if (rateContrattoIncomplete) {
      toast.error(t("Pagamenti da verificare"), {description:rateContrattoIncomplete});
      return;
    }
    if (fasiDalModello && fasiDaCreare.some((fase) => !fase.nome.trim() || fase.sottofasi.some((sotto) => !sotto.nome.trim()))) {
      toast.error(t("Completa i nomi delle fasi"), { description: t("Dai un nome a ogni fase oppure rimuovi quelle che non servono.") });
      return;
    }
    const totalVal = parseDecimalIT(values.total_amount);
    if (totalVal <= 0) {
      toast.error(t("Importo non valido"), { description: t("L'importo totale deve essere maggiore di zero.") });
      return;
    }

    if (invalidOrderItems.length > 0) {
      toast.error(t("Articoli non validi"), { description: t("Verifica nome, quantità, costo d'acquisto e IVA di tutte le righe.") });
      return;
    }

    if (overAllocatedPayments) {
      toast.error(t("Scadenze non coerenti"), { description: t("Acconti, finanziamento e costi finanziaria superano il totale IVA inclusa.") });
      return;
    }

    // Warning: expected dates in the past
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    installments.forEach(inst => {
      if (inst.expected_date && new Date(inst.expected_date) < now) {
        toast.info(t("Attenzione"), { description: t("La data prevista di \"{rata}\" è nel passato.", { rata: inst.label }) });
      }
    });

    createOrderMutation.mutate({});
  };

  // Gli errori vanno presi dall'argomento che passa react-hook-form, non dalla
  // variabile `errors` del render: al primo clic quella è ancora vuota (si
  // riempie al render dopo) e "Crea Commessa" non faceva niente senza dire
  // perché. E un errore su un campo annidato — i dati del venditore — non ha
  // un `.message` in cima: restava muto a ogni clic. primoErroreForm scende
  // nell'albero e, se proprio non trova un testo, dice almeno quale campo.
  const onFormError = (formErrors: object) => {
    const primo = primoErroreForm(formErrors);
    if (!primo) return;
    toast.error(t("Commessa non salvata"), { description: `${primo.campo}: ${primo.messaggio}` });
  };

  const handleCustomerCreated = (newCustomerId: string, _customerName?: string, customer?: CompanyCustomer) => {
    // Fonde il cliente appena creato nella lista locale (garantisce visibilità
    // immediata anche se il refetch della cache è ancora in volo o stale).
    if (customer) {
      setExtraCustomers((prev) => (prev.some((c) => c.id === customer.id) ? prev : [...prev, customer]));
    } else {
      setExtraCustomers((prev) =>
        prev.some((c) => c.id === newCustomerId)
          ? prev
          : [...prev, { id: newCustomerId, first_name: _customerName ?? t("Nuovo cliente"), last_name: null, email: null }],
      );
    }
    setValue("customer_id", newCustomerId, { shouldValidate: true });
    ricordaClientePerLaCommessa(selectedQuoteId, newCustomerId);
  };

  // v8.6.84 — Wall di blocco creazione ordini esteso a TUTTI i piani limitati
  // (non solo Scopri). Esempio: render-only / render-serramenti con max_orders=3.
  if (invoiceId && !createdOrderId) {
    if (invoiceSource.isPending) return <Skeleton className="h-48" />;
    if (invoiceSource.isError) return <Alert variant="destructive"><AlertDescription>{invoiceSource.error instanceof Error ? invoiceSource.error.message : t("Fattura non disponibile.")} <Button variant="link" onClick={() => navigate("/azienda/documenti/emesse-importate")}>{t("Torna alle fatture")}</Button></AlertDescription></Alert>;
    if (invoiceSource.data?.order_id || isNotaCredito(invoiceSource.data?.document_type)) return <Alert><AlertDescription>{t("Il documento è già collegato oppure è una nota di credito: non genera un nuovo cantiere.")} <Button variant="link" onClick={() => navigate(invoiceSource.data?.order_id ? `/azienda/ordini/${invoiceSource.data.order_id}` : "/azienda/documenti/emesse-importate")}>{t("Apri collegamento")}</Button></AlertDescription></Alert>;
  }
  const avvisoPipeline = effectiveCompany?.id && !createOrderMutation.isPending && <AvvisoPipelineDaAssegnare azienda={effectiveCompany.id} esclusa={createdOrderId} lette={!pipelineCommessa.caricamento && !pipelineCommessa.errore} assegnate={pipelineCommessa.fasiPerCommessa} assegna={pipelineCommessa.assegnaFase} />;
  if (!canCreateOrder && !createdOrderId) {
    return (
      <div className="max-w-lg mx-auto mt-12 space-y-4 px-4">
        {avvisoPipeline}
        {isScopriPlan ? (
          <UpgradeScopriWall type="max_orders" inline />
        ) : (
          <div className="rounded-xl border border-orange-200 bg-orange-50 p-6 text-center space-y-4">
            <div className="text-4xl">🏗️</div>
            <div>
              <h3 className="font-semibold text-base text-gray-900 mb-1">
                {t("Hai raggiunto il limite di commesse attive")}
              </h3>
              <p className="text-sm text-gray-600 max-w-md mx-auto leading-relaxed">
                {conElementi(t("Il piano {piano} include un massimo di {massimo} contemporaneamente."), {
                  piano: <strong>{currentPlan?.name ?? t("corrente")}</strong>,
                  massimo: <strong>{t("{n} commesse attive", { n: currentPlan?.max_orders ?? 3 })}</strong>,
                })}{" "}
                {t("Completa o archivia una commessa esistente per crearne di nuove, oppure passa a un piano superiore.")}
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 flex-wrap">
              {/* Dal telefono l'abbonamento non si gestisce (regola dell'utente, 25/09/2026). */}
              <Button
                onClick={() => navigate("/azienda/impostazioni/abbonamento")}
                className="gap-2 max-md:hidden"
              >
                <Sparkles className="h-4 w-4" />
                {t("Gestisci abbonamento")}
                <ArrowRight className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                onClick={() => navigate("/azienda/ordini")}
              >
                {t("Vai alle commesse")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {remainingOrders <= 0
                ? t("0 commesse rimanenti su questo piano")
                : t("{n} commesse rimanenti", { n: remainingOrders })}
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {generaleDaUrl && generaleDaUrlNome && <GeneraleNellaNuovaCommessa generaleId={generaleDaUrl} importo={totalAmount ? parseDecimalIT(totalAmount) : null} />}
      {invoiceId && <Alert><AlertDescription>{t("Lavoro da fattura importata {numero}. Conferma indirizzo cantiere e importo del contratto: il documento può essere un acconto. Nessun incasso o avanzamento viene presunto.", { numero: invoiceSource.data?.invoice_number ?? "" })}</AlertDescription></Alert>}
      {preventivoDaVincere && !createdOrderId && <Alert><AlertDescription className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1 basis-64"><strong>{t("Preventivo non ancora vinto")}.</strong> {t(SOLO_DA_UN_VINTO)}</span>
        <Button type="button" variant="outline" size="sm" className="min-h-11 md:min-h-9" onClick={() => navigate("/azienda/marketing/preventivi")}>{t("Torna ai preventivi")}</Button>
      </AlertDescription></Alert>}
      {/* Header */}
      <QuotePageHeader
        icon={<ClipboardList className="h-5 w-5" />}
        title={t("Nuova Commessa")}
        subtitle={!selectedQuoteId ? undefined : preventivoDaVincere && !createdOrderId ? undefined : t("Dal preventivo: rivedi righe e misure qui sotto.")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Le due partenze più usate stanno in testa, non in un riquadro con la spiegazione (14/11/2026). */}
            <ImportFromQuotePicker
              onSelect={handleImportQuote}
              disabled={createOrderMutation.isPending || !!createdOrderId}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 text-xs md:h-9"
              onClick={() => setShowContractImport(true)}
              disabled={creationOnly || createOrderMutation.isPending || !!createdOrderId}
            >
              <Sparkles className="h-3.5 w-3.5 text-orange-600" />
              {t("Carica contratto (AI)")}
            </Button>
            {/* Lotto 1.5: lo stesso lavoro con Silvio, che legge le fonti. Il modulo classico resta qui sotto. */}
            {!creationOnly && !createdOrderId && (
              <PulsanteCreaConSilvio size="sm" variant="outline" className="h-11 text-xs md:h-9" apriSubito={!!fontiSilvio}
                iniziale={fontiSilvio?.length ? fontiDaLink(fontiSilvio) : selectedQuoteId ? { tipo: "preventivo", id: selectedQuoteId } : null} />
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(-1)}
              className="text-xs max-md:hidden"
            >
              <ArrowLeft className="h-3.5 w-3.5 mr-1" />
              {t("Indietro")}
            </Button>
          </div>
        }
      />

      {createdOrderId && !createOrderMutation.isPending && <Alert className="border-blue-200 bg-blue-50">
        <CheckCircle2 className="h-4 w-4 text-blue-700" />
        <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-blue-900">{t("Questa commessa è già stata creata. Aprila per verificare o completare i dettagli.")}</span>
          <div className="flex flex-wrap gap-2">
          {pipelineDaCompletare && !pipelineCommessa.fasiPerCommessa[createdOrderId] && <Button type="button" size="sm" disabled={assegnazioneInCorso} onClick={async()=>{
            if(assegnazioneInCorso||!createdOrderId)return;
            setAssegnazioneInCorso(true);
            try {
              const scelta={pipelineId:getValues("pipeline_id"),faseId:getValues("pipeline_stage_id")};
              await assegnaPipelineNuovaCommessa(scelta,createdOrderId,pipelineCommessa.assegnaFase);
              setPipelineDaCompletare(false);
              if(effectiveCompany?.id)dimenticaPipelineDaAssegnare(effectiveCompany.id,createdOrderId);
              // La bozza resta solo se c'era ancora qualcosa da completare: riscriverla fermerebbe «Nuova commessa» qui.
              if(contrattoImportato&&loadDraft()?.commessaCreataId===createdOrderId)saveDraft({...datiBozza,commessaCreataId:createdOrderId,pipelineDaCompletare:false});
              else clearDraft();
              toast.success(t("Pipeline assegnata alla commessa esistente"));
            }catch(error){toast.error(t("Assegnazione non completata"),{description:error instanceof Error?error.message:t("Riprova o verifica la pipeline dalla bacheca.")});}
            finally{setAssegnazioneInCorso(false);}
          }}>{assegnazioneInCorso?t("Assegnazione…"):t("Riprova assegnazione pipeline")}</Button>}
          <Button type="button" variant="outline" size="sm" className="h-9 bg-white text-xs" disabled={!orderAccess.read} onClick={() => navigate(`/azienda/ordini/${createdOrderId}?tab=cantiere&vista_cantiere=lavorazioni`)}>{t("Apri commessa")}</Button>
          {!creationOnly && contrattoImportato && <Button type="button" variant="outline" size="sm" className="h-9 bg-white text-xs" disabled={createOrderMutation.isPending} onClick={() => createOrderMutation.mutate({})}>{t("Completa collegamenti")}</Button>}
          </div>

        </AlertDescription>
      </Alert>}

      {avvisoPipeline}

      {/* Draft restored banner */}
      {draftRestored && !createdOrderId && (
        <Alert className="border-orange-300 bg-orange-50 dark:border-orange-900 dark:bg-orange-950/40">
          <AlertTriangle className="h-4 w-4 text-orange-600" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-orange-900 dark:text-orange-200 font-medium">
              {t("Bozza recuperata — i dati precedenti sono stati ripristinati.")}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 shrink-0 border-orange-300 text-xs hover:bg-orange-100"
              onClick={handleClearDraft}
            >
              <Trash2 className="h-3 w-3 mr-1" />
              {t("Cancella bozza")}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <form onSubmit={rhfHandleSubmit(onSubmit, onFormError)} className="space-y-4 md:pb-24">
        {contrattoImportato && !workflowProfilo.data && <p role="status">{workflowProfilo.isError ? t("Configurazione aziendale non disponibile: riprova prima di salvare il contratto.") : t("Caricamento configurazione aziendale…")}</p>}
        {pianoContratto && <ContractPreparationCard piano={pianoContratto} confermati={{ cliente: !!customerId, importo: total > 0, iva: !!vatRate?.trim(), rate: installments.length > 0 }} nascondi={["cliente", "importo", "iva", "rate"]} />}
        {!creationOnly && pianoContratto?.organizzazione === "interventi_su_ordine" && <div className="rounded-lg border border-orange-200 bg-orange-50 p-4 text-sm"><p>{t("Puoi salvare il contratto in bozza e completare cliente, quota economica, IVA e pagamenti dopo la conferma. La bozza non genera ricavi o rate.")}</p><Button type="button" className="mt-3" variant="outline" disabled={createOrderMutation.isPending || !!createdOrderId} onClick={()=>createOrderMutation.mutate({contractDraft:true})}>{t("Salva bozza del contratto da verificare")}</Button></div>}
        {pianoContratto?.ufficio.length ? <ContractOfficeAssignments companyId={effectiveCompany?.id} steps={pianoContratto.ufficio} value={officeAssignments} onChange={setOfficeAssignments} /> : null}
        <fieldset disabled={!orderAccess.create || createOrderMutation.isPending || !!createdOrderId} className="min-w-0 space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Main Form */}
          <QuoteCard title={t("Cliente e lavoro")} icon={<ClipboardList className="h-4 w-4" />}>
            <div className="space-y-4">
              {/* Customer with inline creation */}
              <div data-silvio-passo="cliente" data-silvio-pronto={customerId ? "si" : "no"} className="space-y-2">
                <Label htmlFor="customer">{t("Cliente *")}</Label>
                <div className="flex gap-2">
                  <Controller
                    control={control}
                    name="customer_id"
                    render={({ field }) => (
                      <ClienteCombobox
                        id="customer"
                        clienti={customerOptions}
                        value={field.value || ""}
                        // Se la pagina riparte vale questa scelta, non il cliente del preventivo.
                        onChange={(id) => { field.onChange(id); ricordaClientePerLaCommessa(selectedQuoteId, id); }}
                        onNuovo={canEditOrders || canEditCustomers ? (testo) => {
                          setNuovoDaRicerca(
                            !testo ? undefined
                              : testo.includes("@") ? { email: testo }
                              : /^[\d\s+().-]+$/.test(testo) ? { phone: testo }
                              : { fullName: testo },
                          );
                          setShowCreateCustomer(true);
                        } : undefined}
                      />
                    )}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => { setNuovoDaRicerca(undefined); setShowCreateCustomer(true); }}
                    title={t("Nuovo cliente")}
                    disabled={!canEditOrders && !canEditCustomers}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                {errors.customer_id && (
                  <p className="text-sm text-destructive">{errors.customer_id.message}</p>
                )}
                {/* Il menu dei clienti contiene anche i committenti: da qui
                    nascerebbe una commessa normale, senza contratto, senza
                    listino e senza rendiconto — e non comparirebbe fra i
                    «Lavori che ti passa» sulla sua scheda. Non si blocca (un
                    committente puo' anche comprarti qualcosa), ma si dice. */}
                {idCommittenti.has(customerId || "") && (
                  <div className="rounded-lg border border-orange-200 bg-orange-50/60 px-3 py-2 text-xs text-orange-900 dark:text-orange-200">
                    {conElementi(t("Questo è un {committente}: un'impresa che ti passa lavori. Se il lavoro te lo passa lui, aprilo come {link}: avrà il suo listino, il rendiconto e la fattura col loro numero d'ordine. Da qui nasce una commessa normale, senza niente di tutto questo."), {
                      committente: <strong>{t("committente")}</strong>,
                      link: (
                        <Link
                          to={`/azienda/ordini/nuovo-lavoro-appaltatore?committente=${customerId}`}
                          className="font-medium underline underline-offset-2"
                        >
                          {t("lavoro in appalto")}
                        </Link>
                      ),
                    })}
                  </div>
                )}
              </div>

              {/* Indirizzo cantiere (luogo dei lavori) — precompilato dal cliente */}
              <div data-silvio-passo="cantiere" className="space-y-2">
                <AddressAutocomplete
                  label={t("Indirizzo cantiere / luogo dei lavori")}
                  searchPlaceholder={t("Cerca via, civico o città...")}
                  editableSearch
                  disabled={createOrderMutation.isPending}
                  value={cantiereAddressData ?? indirizzoCantiereDaTesto(cantiereAddress)}
                  onChange={(address) => {
                    cantiereTouchedRef.current = true;
                    indirizzoContrattoRef.current = null;
                    setCantiereAddressData(address);
                    setCantiereAddress(testoIndirizzoCantiere(address));
                  }}
                />
              </div>

              {/* Description */}
              <Controller
                control={control}
                name="description"
                render={({ field }) => (
                  <div data-silvio-passo="descrizione" className="space-y-2">
                    <Label htmlFor="description">{t("Descrizione Lavoro *")}</Label>
                    <Textarea
                      id="description"
                      {...field}
                      placeholder={t("Descrivi il lavoro da eseguire...")}
                      rows={3}
                      maxLength={1000}
                    />
                    {errors.description && (
                      <p className="text-sm text-destructive">{errors.description.message}</p>
                    )}
                  </div>
                )}
              />

              {/* Nascono già compilati: si guardano, di solito non si toccano. */}
              <div className="space-y-4 border-t border-slate-100 pt-4 dark:border-border">
              {/* La fase locale non viene mai usata come FK dello stato principale. */}
              <StatoPipelineIniziale
                pipeline={creationOnly ? [] : pipelineCommessa.pipeline}
                principale={principale}
                statiPrincipali={statuses}
                statiPrincipaliInCaricamento={statiInCaricamento}
                erroreStatiPrincipali={erroreStati}
                onRiprovaStati={() => void ricaricaStati()}
                value={{pipelineId:pipelineId||PIPELINE_PRINCIPALE,faseId:pipelineId===PIPELINE_PRINCIPALE?statusId||"":pipelineStageId||""}}
                disabled={createOrderMutation.isPending||!!createdOrderId}
                caricamento={pipelineCommessa.caricamento}
                errore={pipelineCommessa.errore}
                onRiprova={()=>void pipelineCommessa.riprova()}
                onChange={scelta=>{
                  setValue("pipeline_id",scelta.pipelineId,{shouldDirty:true,shouldValidate:true});
                  if(scelta.pipelineId===PIPELINE_PRINCIPALE){setValue("status_id",scelta.faseId,{shouldDirty:true,shouldValidate:true});setValue("pipeline_stage_id","",{shouldValidate:true});}
                  else {setValue("pipeline_stage_id",scelta.faseId,{shouldDirty:true,shouldValidate:true});if(!statuses.some(s=>s.id===getValues("status_id")))setValue("status_id",statoDiPartenza(statuses));}
                }}
              />
              {creationOnly && <p className="text-sm text-muted-foreground" role={!principale ? "alert" : undefined}>{t("Le pipeline personalizzate richiedono anche il permesso di gestire la commessa. Con il solo permesso di creazione usa la pipeline Principale.")}</p>}
              {(errors.pipeline_stage_id||errors.status_id)&&<p role="alert" className="text-sm text-destructive">{errors.pipeline_stage_id?.message||errors.status_id?.message}</p>}

                <div className="grid items-start gap-4 sm:grid-cols-2">
              {/* Order Code */}
              <Controller
                control={control}
                name="order_code"
                render={({ field }) => (
                  <div className="space-y-2">
                    <Label htmlFor="orderCode">{t("Codice Commessa")}</Label>
                    <Input
                      id="orderCode"
                      {...field}
                      placeholder={suggestedOrderCode || t("es. O-0001")}
                      maxLength={50}
                    />
                  </div>
                )}
              />
              {/* Assigned To Select */}
              <AssignedToSelect
                value={assignedTo || ""}
                onChange={(val) => setValue("assigned_to", val)}
                disabled={onlyAssigned}
              />
                </div>
              </div>

              {/* Internal Notes */}
              <Controller
                control={control}
                name="internal_notes"
                render={({ field }) => (
                  <div className="space-y-2">
                    <Label htmlFor="notes">{t("Note Interne")}</Label>
                    <Textarea
                      id="notes"
                      {...field}
                      placeholder={t("Note visibili solo all'azienda...")}
                      rows={2}
                      maxLength={20000}
                    />
                  </div>
                )}
              />

              {/* Li usano in pochi (3, 0 e 1 commessa su 115): chiusi, si aprono da soli se c'è un valore. */}
              <details className="group" open={altriDettagliAperti} onToggle={(e) => setAltriDettagliAperti(e.currentTarget.open)}>
                <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-slate-700 [&::-webkit-details-marker]:hidden">
                  <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" />
                  {t("Altri dettagli")}
                  <span className="text-xs font-normal text-muted-foreground">{t("venditore, magazzino, sede")}</span>
                </summary>
                <div className="mt-3 space-y-4">
              {/* Salesperson Select */}
              <SalespersonSelect
                value={salespersonId || ""}
                onChange={(id, salesperson) => {
                  setValue("salesperson_id", id);
                  setValue("salesperson_data", salesperson ? {
                    commission_type: salesperson.commission_type,
                    commission_value: salesperson.commission_value,
                    compensation_mode: salesperson.compensation_mode || null,
                  } : null);
                }}
              />

              {/* Magazzino destinazione materiali */}
              <div className="space-y-2">
                <Label>{t("Magazzino Destinazione Materiali")}</Label>
                <WarehouseSelect
                  value={destinationWarehouseId}
                  onChange={(id) => setValue("destination_warehouse_id", id)}
                  nullable
                  placeholder={t("Magazzino predefinito")}
                />
              </div>

              {/* v8.6.42 — Sede operativa (showroom/magazzino/ufficio) per
                  analytics disaggregati su cruscotto e marginalità. */}
              <SedeSelect
                label={t("Sede operativa")}
                placeholder={t("Sede operativa (opzionale)")}
                value={sedeId}
                onChange={(id) => setValue("sede_id", id)}
                className="space-y-2"
              />
                </div>
              </details>
            </div>
          </QuoteCard>

          {/* Una sola colonna di destra: pulsante, riepilogo e SAL insieme. Messi uno per uno nella
              griglia, il pulsante prendeva la colonna da solo e il riepilogo finiva sotto (04/11). */}
          <div className="min-w-0 space-y-4">
          <ScegliPianoPagamento
            aperto={scegliPiano}
            totaleLordo={parseDecimalIT(totalAmount || "") * (1 + vat / 100)}
            sostituisce={installments.length > 0}
            onChiudi={() => setScegliPiano(false)}
            onScegli={(rate,piano) => { setValue("payment_terms",piano??undefined,{shouldDirty:true});setValue("payment_type","standard");setInstallments(rate);setNumInstallments(rate.length); }}
          />

          <div data-silvio-passo="importo" className="min-w-0">
          <FinancialSummary
            nuova
            azioniTestata={
              <Button type="button" variant="outline" size="sm" onClick={() => setScegliPiano(true)}>
                <Banknote className="mr-1.5 h-4 w-4" />
                {installments.length > 0 ? t("Cambia come si paga") : t("Come si paga")}
              </Button>
            }
            daContratto={!!contrattoImportato}
            dateCommessa={{
              created_at: new Date().toISOString(),
              warehouse_arrival_date: toDateStr(watch("warehouse_arrival_date")),
              work_start_date: toDateStr(watch("work_start_date")),
              work_end_date: toDateStr(watch("work_end_date")),
              expected_date: toDateStr(watch("expected_date")),
            }}
            statiCommessa={statuses}
            totalAmount={totalAmount || ""}
            vatRate={vatRate ?? ""}
            salPayment={salPayment}
            vatSplit={vatSplit}
            onVatSplitChange={value => {
              setValue("vat_split", value, {shouldDirty:true});
              setInstallments(prev => ricalcolaRatePercentuali(prev, calcolaIvaContratto(getValues("total_amount"), IVA_MISTA, value).gross));
            }}
            paymentType={paymentType}
            installments={installments}
            // Aggiungere o togliere una rata non passa da handleNumInstallmentsChange, che rifà il piano da capo.
            onInstallmentsChange={(rate) => { setInstallments(rate); setNumInstallments(rate.length); }}
            numInstallments={numInstallments}
            onNumInstallmentsChange={handleNumInstallmentsChange}
            // Le rate che vengono da un modello seguono il totale e l'IVA.
            onTotalAmountChange={(val) => {
              setValue("total_amount", val);
              setInstallments((prev) => ricalcolaRatePercentuali(prev, calcolaIvaContratto(val, getValues("vat_rate"), getValues("vat_split")).gross));
            }}
            notaIva={ivaDaAbitudine && aliquotaProposta && vatRate === String(aliquotaProposta.aliquota)
              ? t("Usata in {commesse} delle ultime {totale} commesse.", { commesse: aliquotaProposta.commesse, totale: aliquotaProposta.totale })
              : undefined}
            onVatRateChange={(val) => {
              ivaToccataRef.current = true;
              setValue("vat_rate", val);
              setInstallments((prev) => ricalcolaRatePercentuali(prev, calcolaIvaContratto(getValues("total_amount"), val, getValues("vat_split")).gross));
            }}
            onPaymentTypeChange={type=>{if(type!=="standard")setValue("payment_terms",undefined);handlePaymentTypeChange(type);}}
            balance={balance}
            hasBuildingBonus={hasBuildingBonus}
            onHasBuildingBonusChange={(val) => setValue("has_building_bonus", val)}
            bonusMultipliEnabled={bonusMultipliEnabled}
            bonusLines={bonusLines}
            onBonusLinesChange={setBonusLines}
            datiCausale={{ pivaImpresa: effectiveCompany?.vat_number ?? null }}
            financingCostMode={financingCostMode}
            onFinancingCostModeChange={setFinancingCostMode}
            financingCost={financingCost || ""}
            onFinancingCostChange={(val) => setValue("financing_cost", val)}
          />
          </div>
          {effectiveCompany?.id && installments.some(r=>r.trigger_evento==="sal_numero") && <SalPlanInfo creating companyId={effectiveCompany.id} installments={installments}/>}
          </div>
        </div>

        {/* Fin qui serve per creare la commessa; da qui in giù si può completare anche dopo. */}
        <div className="flex items-center gap-3 pt-1 text-sm">
          <span className="font-semibold text-foreground">{t("Facoltativo")}</span>
          <span className="text-muted-foreground max-sm:hidden">{t("Lo puoi completare anche dopo, dalla commessa.")}</span>
          <span aria-hidden="true" className="h-px flex-1 bg-border" />
        </div>
        <SezioneRiferimentiPa
          clientePa={clientePa}
          attivo={riferimentiPaAttivi}
          onAttivoChange={setRiferimentiPaAttivi}
          bozze={bozzeRiferimentiPa}
          onChange={setBozzeRiferimentiPa}
          disabilitato={createOrderMutation.isPending}
        />

        <QuoteCard
          title={t("Pianificazione lavori")}
          icon={<CalendarIcon className="h-4 w-4" />}
        >
          <div className="grid gap-5 lg:grid-cols-2 lg:gap-6">
          <PianificazioneCommessa
            date={{ work_start_date: workStartDate, work_end_date: workEndDate, expected_date: expectedDate, warehouse_arrival_date: warehouseArrivalDate }}
            onData={(campo, valore) => setValue(campo, valore, { shouldDirty: true, shouldValidate: true })}
            durata={durataLavori} onDurata={setDurataLavori}
            settimana={settimanaLavorativa} onSettimana={setSettimanaLavorativa}
            erroreFine={errors.work_end_date?.message}
          />
          {/* Fasi di lavoro: facoltative, di partenza quelle scelte dall'azienda nelle Impostazioni. */}
          {fasiDalModello && <div className="min-w-0 border-t border-slate-100 pt-4 dark:border-border lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
            <div><FasiDiPartenzaSelect offerti={fasiDiPartenza.offerti} valore={fasiDiPartenza.scelta} dalContratto={fasiDalContrattoAttive && fasiPersonalizzate !== null} onChange={(id) => { fasiDiPartenza.scegli(id); setFasiPersonalizzate(null); setFasiDalContrattoAttive(false); }} /></div>
            <AnteprimaFasiCommessa modello={fasiDiPartenza.modello} fasi={fasiDaCreare} personalizzate={fasiPersonalizzate !== null} onChange={setFasiPersonalizzate} onRipristina={() => { setFasiPersonalizzate(null); setFasiDalContrattoAttive(false); }} piano={pianoFasi} dalContratto={fasiDalContrattoAttive && fasiPersonalizzate !== null} />
          </div>}
          </div>
        </QuoteCard>

        {/* Order Items */}
        {quotePrefill && quotePrefill.workLines.length > 0 && <div className="rounded-2xl border bg-card px-4 py-3 text-sm shadow-sm sm:px-6"><strong>{t("{n} lavorazioni dal preventivo", { n: quotePrefill.workLines.length })}</strong><p className="mt-1 text-muted-foreground">{inizioLavori ? t("Verranno create come fasi in Cantiere, una dopo l'altra dall'inizio dei lavori. Qui sotto trovi soltanto i materiali; il totale contrattuale resta quello del preventivo.") : t("Verranno create come fasi in Cantiere. Qui sotto trovi soltanto i materiali; il totale contrattuale resta quello del preventivo.")}</p><ul className="mt-2 list-inside list-disc">{quotePrefill.workLines.map((r,i)=><li key={i}>{r.name}</li>)}</ul></div>}
        {computoDaCollegare ? (
          <p className="flex items-center justify-between gap-2 rounded-2xl border bg-card px-4 py-3 text-sm shadow-sm sm:px-6">
            <span className="min-w-0"><Sparkles className="mr-1.5 inline h-3.5 w-3.5 text-orange-600" aria-hidden />
              {t("Materiali da ordinare dal {nome}: appena la commessa è creata li genero, fase per fase, e l'AI propone quelli delle voci che le regole non riconoscono. Li rivedi prima di salvarli.", { nome: computoDaCollegare.nome })}</span>
            <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => { materialiAITolti.current = true; setComputoDaCollegare(null); }}>{t("Togli")}</Button>
          </p>
        ) : null}
        <OrderItemsList
          items={orderItems}
          onItemsChange={setOrderItems}
          editable={!createdOrderId}
          showStatusControls={false}
          vista="compatta"
          canViewCosts={canViewCosts}
          azioneTestata={!creationOnly && !computoDaCollegare ? (
            <PulsanteMaterialiAI quoteNumber={quotePrefill?.quoteNumber} conComputo={!!quotePrefill?.computoDraftId} onScegli={setComputoDaCollegare} />
          ) : undefined}
          altreFonti={!creationOnly ? (
            <>
              <span className="text-xs text-muted-foreground">{t("Oppure")}</span>
              <PulsanteMaterialiAI quoteNumber={quotePrefill?.quoteNumber} conComputo={!!quotePrefill?.computoDraftId} onScegli={setComputoDaCollegare} />
              <PulsanteDalComputo companyId={effectiveCompany?.id} onScegli={setComputoDaCollegare} />
              <PulsanteCreaConSilvio size="sm" variant="outline" etichetta={t("Chiedi a Silvio")} iniziale={selectedQuoteId ? { tipo: "preventivo", id: selectedQuoteId } : null} />
            </>
          ) : undefined}
        />

        </fieldset>
        {/* Order Attachments */}
        {creationOnly ? (
          <Alert><AlertDescription>{t("Per allegati, contratti e computi usa le rispettive sezioni autorizzate della commessa.")}</AlertDescription></Alert>
        ) : createdOrderId && !createOrderMutation.isPending ? (
          <OrderAttachments orderId={createdOrderId} editable={true} />
        ) : (
          <fieldset disabled={createOrderMutation.isPending} className="min-w-0"><PendingFilesUpload files={pendingFiles} onFilesChange={setPendingFiles} disabled={createOrderMutation.isPending} /></fieldset>
        )}

        {/* Actions */}
        <CreateOrderActions
          canCreate={orderAccess.create && !preventivoDaVincere}
          canOpenCreated={orderAccess.read}
          pending={createOrderMutation.isPending}
          created={!!createdOrderId}
          onCancel={() => navigate("/azienda/ordini")}
          onOpenCreated={() => navigate(`/azienda/ordini/${createdOrderId}`)}
          checks={completionChecks}
          totale={total > 0 ? new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(total * (1 + vat / 100)) : undefined}
        />
      </form>

      {/* Create Customer Dialog */}
      {/* Montaggio condizionale: il dialog nasce SOLO all'apertura (quando i dati
          del preventivo sono già caricati) → niente remount che cancella l'input. */}
      {(canEditOrders || canEditCustomers) && showCreateCustomer && (
        <CreateCustomerDialog
          key={aiCustomerInitial ? "ai-contract" : nuovoDaRicerca ? "ricerca" : (selectedQuoteId ?? "new")}
          open
          onOpenChange={(o) => { setShowCreateCustomer(o); if (!o) setNuovoDaRicerca(undefined); }}
          onCustomerCreated={handleCustomerCreated}
          onClienteEsistente={(c) => { setValue("customer_id", c.id, { shouldValidate: true }); ricordaClientePerLaCommessa(selectedQuoteId, c.id); }}
          initialValues={aiCustomerInitial ?? nuovoDaRicerca ?? quoteCustomerInitial}
          defaultCreatePortalAccount={(aiCustomerInitial ?? quoteCustomerInitial) ? false : undefined}
        />
      )}

      {!creationOnly && showContractImport && (
        <ContractImportDialog
          open
          onOpenChange={setShowContractImport}
          companyId={effectiveCompany?.id ?? null}
          onApply={applyContractExtract}
          initialAnalysisId={searchParams.get("analysis_id")}
        />
      )}
    </div>
  );
}

/**
 * Aspetta di sapere con quale modello di pagamento parte l'azienda (una lettura breve, quasi sempre già in
 * memoria), poi apre il modulo: lo stato iniziale delle rate si decide una volta sola, alla prima apertura.
 * Una bozza o un preventivo importato la sostituiscono, come hanno sempre fatto con le rate di partenza.
 */
function CreateOrderConPartenza() {
  const { pronto, modello } = useComeSiPagaDiPartenza();
  if (!pronto) return <Skeleton className="h-96 w-full" />;
  return <CreateOrderInner modelloIniziale={modello} />;
}

export default function CreateOrder() {
  const {effectiveCompany}=useAuth();
  const t = useT();
  return (
    <ErrorBoundary title={t("Errore nella creazione commessa")}>
      <CreateOrderConPartenza key={effectiveCompany?.id} />
    </ErrorBoundary>
  );
}

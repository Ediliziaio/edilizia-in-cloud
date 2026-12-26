import {ScegliPianoPagamento} from "@/components/orders/ScegliPianoPagamento";
import {pianoSalDaOrdine, verificaPianoSal, type PianoSalAperto} from "@/lib/orders/pianoSalAperto";
import {verificaSupportoPianoSal} from "@/lib/orders/pianoSalServizio";
import {calcolaIvaContratto, ivaMistaDaOrdine, IVA_MISTA, lordoPattuitoConQuote, serializzaIvaMista, type QuoteIvaMista} from "@/lib/orders/ivaMista";
import {verificaSupportoIvaMista} from "@/lib/orders/ivaMistaServizio";
import { emailDaMostrare, nomeCliente } from "@/lib/orders/nuovaCommessaProposte";
import { verificaCostoSuPiano, modalitaCostoFinanziaria, type ModalitaCostoFinanziaria } from "@/lib/finanziamenti/costoFinanziaria";
import { verificaSupportoModalitaFinanziaria } from "@/lib/finanziamenti/verificaSupportoModalita";
import { useState, useEffect, useCallback, useRef } from "react";
import { logger } from "@/utils/logger";
import { parseDecimalIT, formatDecimalIT } from "@/lib/parseDecimalIT";
import { agreedContractValue } from "@/lib/orders/contractValue";
import { geocodeBestEffort } from "@/lib/geo/geocodeBestEffort";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { eInterna } from "@/lib/orders/commessaInterna";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarIcon, Plus, Trash2, AlertTriangle, ClipboardList, HardHat, MapPin, Package, FileText } from "lucide-react";
import { useOrderDraft } from "@/hooks/useOrderDraft";
import { ConflittoModifica, isConflittoModifica } from "@/lib/concorrenza";
import type { Json } from "@/integrations/supabase/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { format } from "date-fns";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyCustomers, type CompanyCustomer } from "@/hooks/useCompanyCustomers";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import {
  QuotePageHeader,
  QuoteCard,
  QuotePrimaryButton,
} from "@/components/marketing/preventivi/ui/builderUI";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import { CreateCustomerDialog } from "@/components/orders/CreateCustomerDialog";
import { OrderItemsList, OrderItem } from "@/components/orders/OrderItemsList";
import { FinancialSummary, PaymentType } from "@/components/orders/FinancialSummary";
import { useBonusFiscaliFlags } from "@/hooks/useBonusFiscaliFlags";
import { type BonusLine, parseBonusLines, serializeBonusLines } from "@/lib/orders/bonusFiscali";
import { conSaldoFinale, importoSaldoFinale } from "@/lib/orders/saldoFinale";
import { FinestraOltreContratto } from "@/components/orders/VendutoOltreContratto";
import { limiteDaErrore, oltreContratto, type LimiteVenduto } from "@/lib/orders/limiteVenduto";
import { OrderAttachments } from "@/components/orders/OrderAttachments";
import { SalespersonSelect } from "@/components/salespeople/SalespersonSelect";
import { AssignedToSelect } from "@/components/orders/AssignedToSelect";
import { WarehouseSelect } from "@/components/warehouse/WarehouseSelect";
import { SedeSelect } from "@/components/sedi/SedeSelect";
import { usePermissions } from "@/hooks/usePermissions";
import { useOrderMoneyAuthorization } from "@/hooks/useOrderMoneyAuthorization";
import { useOrderAuthorization } from "@/hooks/useOrderAuthorization";
import { saveAuthorizedOrder } from "@/lib/authorization/orders";
import { salvaRiferimentiPa, useClientePa, useRiferimentiPaCommessa } from "@/hooks/useRiferimentiPaCommessa";
import { SezioneRiferimentiPa } from "@/components/orders/riferimentiPa/SezioneRiferimentiPa";
import { bozzaDaRiga, bozzaHaErrori, type BozzaRiferimentoPa } from "@/lib/orders/riferimentiPa";
import { useFattureByOrdine } from "@/hooks/billing/useFatturaOrdineLink";
import {
  type OrderCustomer as Customer,
  type OrderItemData,
  type Installment,
  mapDbItemToOrderItem,
  createDefaultInstallments,
  buildInstallmentsFromLegacy,
  prefillExpectedDates,
} from "@/lib/orderUtils";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface OrderData {
  /** Serve a capire se una bozza locale è più vecchia del record. */
  updated_at: string | null;
  /** Contatore che il trigger versione_riga incrementa a ogni UPDATE. */
  version: number | null;
  id: string;
  customer_id: string;
  order_code: string | null;
  description: string;
  total_amount: number;
  deposit_amount: number;
  deposit_2_amount: number;
  financing_amount: number;
  payment_type: string;
  balance_amount: number;
  expected_date: string | null;
  internal_notes: string | null;
  vat_rate: number;
  vat_breakdown?: unknown;
  payment_terms?: unknown;
  workflow_kind?: "commessa" | "contratto" | "intervento" | "generale";
  warehouse_arrival_date: string | null;
  work_start_date: string | null;
  work_end_date: string | null;
  // ── Modulo Appaltatori ─────────────────────────────────────────
  order_type: "cliente" | "appaltatore_lavoro" | null;
  work_address: string | null;
  indirizzo_lavori?: string | null;
  work_description: string | null;
  materials_location: string | null;
  /* I campi che decidono come si valorizza il lavoro. C'erano alla creazione
     e in modifica non si vedevano: chi sbagliava doveva rifare la commessa. */
  valorizzazione?: "a_corpo" | "a_misura" | null;
  tetto_importo?: number | null;
  appalto_contratto_id?: string | null;
  riferimento_committente?: string | null;
  deposit_paid: boolean;
  deposit_paid_date: string | null;
  deposit_expected_date: string | null;
  deposit_2_paid: boolean;
  deposit_2_paid_date: string | null;
  deposit_2_expected_date: string | null;
  balance_paid: boolean;
  balance_paid_date: string | null;
  balance_expected_date: string | null;
  financing_paid: boolean | null;
  financing_paid_date: string | null;
  financing_expected_date: string | null;
  financing_cost: number | null;
  financing_cost_mode?: ModalitaCostoFinanziaria | null;
  has_building_bonus: boolean;
  destination_warehouse_id?: string | null;
  sede_id?: string | null;
  assigned_to: string | null;
}

// Default STABILI (riferimento costante a livello di modulo). Con il default
// inline `= []`, react-query restituisce un NUOVO array ad ogni render finché la
// query è in caricamento → la dipendenza dell'useEffect [order, dbInstallments]
// cambia ad ogni render → setInstallments → re-render → loop infinito
// (React #185 "Maximum update depth exceeded") sulla pagina di modifica commessa.
const EMPTY_DB_INSTALLMENTS: (Installment & { id: string })[] = [];
const EMPTY_ORDER_ITEMS: OrderItemData[] = [];
const EMPTY_BONUS_LINES: BonusLine[] = [];

function EditOrderInner({ onRestoreOriginal }: { onRestoreOriginal: () => void }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, effectiveCompany } = useAuth();
  const queryClient = useQueryClient();
  const t = useT();
  const { onlyAssignedWork: onlyAssigned, canViewCosts, canViewOrderAmounts, canEditOrders, canEditCustomers } = usePermissions();
  const orderAccess = useOrderAuthorization();
  const moneyAccess = useOrderMoneyAuthorization();
  const headerOnly = (orderAccess.scoped && !canEditOrders) || (moneyAccess.scoped && !moneyAccess.full);
  // Chi modifica la commessa senza «Venduto e importi» riceve totale, IVA e rate vuoti (la vista
  // li nasconde). Rimandarli indietro azzerava il totale e rifaceva il piano con un «Saldo» da 0
  // (14/11/2026): la parte economica per loro non si mostra e non si salva.
  const puoImporti = canViewOrderAmounts && !headerOnly;

  const [customerId, setCustomerId] = useState("");
  const [orderCode, setOrderCode] = useState("");
  const [description, setDescription] = useState("");
  const [expectedDate, setExpectedDate] = useState<Date | undefined>();
  const [internalNotes, setInternalNotes] = useState("");

  const [warehouseArrivalDate, setWarehouseArrivalDate] = useState<Date | undefined>();
  const [workStartDate, setWorkStartDate] = useState<Date | undefined>();
  const [workEndDate, setWorkEndDate] = useState<Date | undefined>();

  // ── Modulo Appaltatori (visibili solo se order_type='appaltatore_lavoro') ──
  const [workAddress, setWorkAddress] = useState("");
  // Le coordinate dell'indirizzo scelto tra i suggerimenti: valgono finché il testo resta quello scelto.
  const [workCoords, setWorkCoords] = useState<{ testo: string; lat: number; lng: number } | null>(null);
  const [workDescription, setWorkDescription] = useState("");
  const [materialsLocation, setMaterialsLocation] = useState("");
  const [orderTypeState, setOrderTypeState] = useState<"cliente" | "appaltatore_lavoro">("cliente");
  const [valorizzazione, setValorizzazione] = useState<"a_corpo" | "a_misura">("a_corpo");
  const [tettoImporto, setTettoImporto] = useState("");
  const [riferimentoCommittente, setRiferimentoCommittente] = useState("");
  // Dati appalto e fatturazione PA (righe di order_riferimenti_pa): si caricano una volta e si
  // salvano col modulo, dopo commessa_salva.
  const riferimentiPa = useRiferimentiPaCommessa(id);
  const [bozzeRiferimentiPa, setBozzeRiferimentiPa] = useState<BozzaRiferimentoPa[] | null>(null);
  const [riferimentiPaAttivi, setRiferimentiPaAttivi] = useState<boolean | null>(null);
  const { data: clientePaModifica } = useClientePa(customerId || null);
  // Prima lettura: le bozze partono dalle righe salvate (stato aggiornato durante il render, una volta sola).
  if (riferimentiPa.data && bozzeRiferimentiPa === null) {
    setBozzeRiferimentiPa(riferimentiPa.data.righe.map(bozzaDaRiga));
    setRiferimentiPaAttivi(riferimentiPa.data.attivi);
  }

  // Financial state
  const [paymentType, setPaymentType] = useState<PaymentType>('standard');
  const [totalAmount, setTotalAmount] = useState("");
  const [vatRate, setVatRate] = useState("22");
  const [salPayment,setSalPayment]=useState<PianoSalAperto>();
  const [scegliPagamento,setScegliPagamento]=useState(false);
  const [vatSplit, setVatSplit] = useState<QuoteIvaMista>();
  const [financingCostMode, setFinancingCostMode] = useState<ModalitaCostoFinanziaria | null>(null);
  const [financingCost, setFinancingCost] = useState("");
  const [hasBuildingBonus, setHasBuildingBonus] = useState(false);
  // Ripartizione su più agevolazioni (opt-in azienda).
  const [bonusLines, setBonusLines] = useState<BonusLine[]>([]);

  // Dynamic installments
  const [installments, setInstallments] = useState<Installment[]>(
    createDefaultInstallments('standard', 2)
  );
  const [numInstallments, setNumInstallments] = useState(2);

  // Order items state
  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  const hydratedItems = useRef<OrderItemData[] | null>(null);
  const hydratedSalesperson = useRef<unknown>(undefined);
  const hydratedFinancial = useRef<{ order: OrderData; installments: (Installment & { id: string })[]; bonus: BonusLine[] } | null>(null);

  const [showCreateCustomer, setShowCreateCustomer] = useState(false);
  // Clienti appena creati dal dialog inline: tenuti in stato locale e fusi nella
  // lista, così il nuovo cliente è subito selezionabile anche se il refetch della
  // cache è ancora in volo (stesso fix di CreateOrder).
  const [extraCustomers, setExtraCustomers] = useState<CompanyCustomer[]>([]);

  const [salespersonId, setSalespersonId] = useState("");
  const [salespersonData, setSalespersonData] = useState<{
    commission_type: string;
    commission_value: number;
    compensation_mode?: string | null;
  } | null>(null);

  const [assignedTo, setAssignedTo] = useState("");
  // Magazzino di competenza: dove arriva la merce e quindi chi la gestisce.
  const [destinationWarehouseId, setDestinationWarehouseId] = useState<string | null>(null);
  // v8.6.42 — Sede operativa: si poteva scegliere solo alla creazione, in
  // modifica non c'era né il campo né il salvataggio (09/12/2026).
  const [sedeId, setSedeId] = useState<string | null>(null);

  const { loadDraft, saveDraft, clearDraft, draftRestored, setDraftRestored, dateToIso, isoToDate } = useOrderDraft(effectiveCompany?.id, id);
  const [dataLoaded, setDataLoaded] = useState(false);
  const { bonusMultipli: bonusMultipliEnabled } = useBonusFiscaliFlags();

  // Varianti approvate: fanno parte di quanto il cliente deve, come nella scheda della commessa.
  // Il saldo si salva solo dopo averle lette: senza, verrebbe calcolato sul solo contratto.
  const {
    data: variazioniApprovate = 0,
    isPending: variazioniInLettura,
    isError: variazioniInErrore,
    refetch: rileggiVariazioni,
  } = useQuery({
    queryKey: ["edit-order-variazioni-approvate", effectiveCompany?.id, id],
    enabled: !!id && !!effectiveCompany?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ordini_variazione")
        .select("status, impatto_economico")
        .eq("order_id", id!)
        .eq("company_id", effectiveCompany!.id);
      if (error) throw error;
      return agreedContractValue(0, data ?? []);
    },
  });

  // Calculate balance
  const total = parseDecimalIT(totalAmount);
  const fiscal = calcolaIvaContratto(totalAmount, vatRate, vatSplit);
  const vat = fiscal.effectiveRate;
  const fCostForBalance = paymentType === "financing" ? (parseDecimalIT(financingCost)) : 0;
  const totalWithVat = lordoPattuitoConQuote(total + variazioniApprovate, vat, fiscal);
  // Il saldo finale è l'ultima rata «balance»: i SAL intermedi tengono il loro importo
  // e si tolgono dal residuo (stessa regola della vista in sola lettura).
  const balance = importoSaldoFinale(installments, totalWithVat, fCostForBalance, financingCostMode);

  // Payment type change handler
  const handlePaymentTypeChange = (type: PaymentType) => {
    setPaymentType(type);
    const defaultNum = type === 'financing' ? 3 : 2;
    setNumInstallments(defaultNum);
    setInstallments(createDefaultInstallments(type, defaultNum));
  };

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
    setInstallments(order?.workflow_kind === "contratto" ? newInstallments : prefillExpectedDates(newInstallments));
  };

  // Stati commessa dell'azienda: servono alla rata che scade "quando la
  // commessa arriva a…" (in nuova commessa la scelta c'era già).
  const { data: statiCommessa = [] } = useQuery({
    queryKey: ["order-statuses", effectiveCompany?.id],
    enabled: !!effectiveCompany?.id,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_statuses")
        .select("id, name")
        .eq("company_id", effectiveCompany!.id)
        .order("position");
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; name: string }>;
    },
  });

  // Fetch order data
  const { data: order, isLoading: orderLoading } = useQuery({
    queryKey: ["order", id],
    queryFn: async () => {
      if (!effectiveCompany?.id) throw new Error("Azienda non trovata");
      const { data, error } = await supabase
        .from("orders")
        .select("*")
        .eq("id", id!)
        .eq("company_id", effectiveCompany.id)
        .single();
      if (error) throw error;
      return data as unknown as OrderData;
    },
    enabled: !!id && !!user && !!effectiveCompany?.id,
  });

  // Fetch order installments
  const { data: documentiCollegati = [], isError: erroreDocumentiCollegati } = useFattureByOrdine(id);

  const letturaRate = useQuery({
    queryKey: ["order-installments", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_installments")
        .select("*")
        .eq("order_id", id!)
        .order("position");
      if (error) throw error;
      return (data || []) as unknown as (Installment & { id: string })[];
    },
    enabled: !!id && !!user && !headerOnly,
  });

  // Fetch righe bonus (ripartizione tra agevolazioni)
  const letturaBonus = useQuery({
    queryKey: ["order-bonus-lines", id],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("order_bonus_lines")
        .select("*")
        .eq("order_id", id!)
        .order("position");
      if (error) throw error;
      return parseBonusLines(data);
    },
    enabled: !!id && !!user && !headerOnly,
  });

  /* Il nome del contratto d'appalto: solo per mostrarlo. Query a parte perche'
     `appalto_contratti` non e' nei tipi generati. */
  const { data: nomeContratto = null } = useQuery({
    queryKey: ["appalto-contratto-nome", order?.appalto_contratto_id],
    enabled: !!order?.appalto_contratto_id,
    queryFn: async (): Promise<string | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any)
        .from("appalto_contratti").select("nome")
        .eq("id", order!.appalto_contratto_id!).maybeSingle();
      return (data?.nome as string | undefined) ?? null;
    },
  });

  // Fetch order items
  const letturaVoci = useQuery({
    queryKey: ["order-items", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_items")
        .select("*")
        .eq("order_id", id!)
        .order("position");
      if (error) throw error;
      return data as OrderItemData[];
    },
    enabled: !!id && !!user && !headerOnly,
  });

  // Fetch existing salesperson
  const letturaVenditore = useQuery({
    queryKey: ["order-salesperson", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_salespeople")
        .select(`
          id, salesperson_id, commission_type, commission_value,
          salesperson:salespeople(first_name, last_name, commission_type, commission_value, compensation_mode)
        `)
        .eq("order_id", id!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!id && !!user && !headerOnly,
  });

  const dbInstallments = letturaRate.data ?? EMPTY_DB_INSTALLMENTS;
  const dbBonusLines = letturaBonus.data ?? EMPTY_BONUS_LINES;
  const existingItems = letturaVoci.data ?? EMPTY_ORDER_ITEMS;
  const existingSalesperson = letturaVenditore.data;

  // Il salvataggio riscrive per intero rate, righe bonus, materiali e venditore: finché non sono letti il modulo non
  // si riempie e non si apre, altrimenti finirebbero cancellati (o in una bozza sbagliata). Chi non vede gli importi
  // non riscrive rate e bonus: per lui non contano.
  const installmentsLoaded = letturaRate.isSuccess, bonusLoaded = letturaBonus.isSuccess;
  const itemsLoaded = letturaVoci.isSuccess, salespersonLoaded = letturaVenditore.isSuccess;
  const daRiscrivere = headerOnly ? [] : [...(puoImporti ? [letturaRate, letturaBonus] : []), letturaVoci, letturaVenditore];
  const nonLette = daRiscrivere.filter((q) => q.isLoadingError);
  const daLeggere = daRiscrivere.some((q) => q.isPending || q.isLoadingError);

  useEffect(() => {
    hydratedSalesperson.current = existingSalesperson;
    if (existingSalesperson) {
      setSalespersonId(existingSalesperson.salesperson_id);
      setSalespersonData({
        commission_type: existingSalesperson.commission_type,
        commission_value: existingSalesperson.commission_value,
        compensation_mode: existingSalesperson.salesperson?.compensation_mode || null,
      });
    }
  }, [existingSalesperson]);

  // Versione della commessa che l'utente ha davanti. Serve a non sovrascrivere
  // il lavoro di un collega che ha salvato mentre questa pagina era aperta.
  // Si aggiorna quando il modulo si riempie dai dati del server e dopo ogni
  // salvataggio andato a buon fine.
  const versioneCaricataRef = useRef<number | null>(null);

  // Populate order items. Sta prima del modulo: letti insieme, i materiali della bozza ritrovata vincono su questi.
  useEffect(() => {
    hydratedItems.current = existingItems;
    if (existingItems.length > 0 && !draftRestored) {
      setOrderItems(existingItems.map(mapDbItemToOrderItem));
    }
  }, [existingItems, draftRestored]);

  // Populate form when order data is loaded
  useEffect(() => {
    if (!order || order.workflow_kind === "generale" || daLeggere) return;
    hydratedFinancial.current = { order, installments: dbInstallments, bonus: dbBonusLines };
    if (versioneCaricataRef.current === null) {
      versioneCaricataRef.current = order.version ?? null;
    }

    // Try to restore draft — solo se è più recente dell'ultima modifica del
    // record, altrimenti è la fotografia di una vecchia apertura di pagina.
    const draft = loadDraft(order.updated_at);
    if (draft) {
      setCustomerId(draft.customerId || order.customer_id);
      setOrderCode(draft.orderCode || "");
      setDescription(draft.description || "");
      setInternalNotes(draft.internalNotes || "");
      setSalespersonId(draft.salespersonId || "");
      setSalespersonData(draft.salespersonData || null);
      setExpectedDate(isoToDate(draft.expectedDate));
      setWarehouseArrivalDate(isoToDate(draft.warehouseArrivalDate));
      setWorkStartDate(isoToDate(draft.workStartDate));
      setWorkEndDate(isoToDate(draft.workEndDate));
      setPaymentType(draft.paymentType || "standard");
      setTotalAmount(draft.totalAmount || "");
      setVatRate(draft.vatRate ?? (order.workflow_kind === "contratto" ? "" : "22"));
      setVatSplit(draft.vatSplit);
      setSalPayment(draft.salPayment);
      setFinancingCost(draft.financingCost || "");
      setFinancingCostMode(modalitaCostoFinanziaria(draft.financingCostMode === undefined ? order.financing_cost_mode : draft.financingCostMode));
      setHasBuildingBonus(draft.hasBuildingBonus || false);
      if (draft.bonusLines?.length) setBonusLines(draft.bonusLines);
      if (Array.isArray(draft.installments)) {
        setInstallments(draft.installments);
        setNumInstallments(draft.installments.length);
      }
      if (draft.orderItems?.length) setOrderItems(draft.orderItems);
      // Campi non sempre presenti nella bozza → ripristina da bozza o dal record DB,
      // altrimenti al salvataggio verrebbero azzerati (assegnazione persa, tipo→cliente).
      setAssignedTo(draft.assignedTo ?? order.assigned_to ?? "");
      setDestinationWarehouseId(draft.destinationWarehouseId === undefined ? order.destination_warehouse_id ?? null : draft.destinationWarehouseId);
      setSedeId(draft.sedeId === undefined ? order.sede_id ?? null : draft.sedeId);
      setOrderTypeState(order.order_type === "appaltatore_lavoro" ? "appaltatore_lavoro" : "cliente");
      setWorkAddress(order.work_address?.trim() || order.indirizzo_lavori || "");
      setWorkDescription(order.work_description || "");
      setMaterialsLocation(order.materials_location || "");
      setValorizzazione(order.valorizzazione === "a_misura" ? "a_misura" : "a_corpo");
      setTettoImporto(order.tetto_importo ? formatDecimalIT(order.tetto_importo) : "");
      setRiferimentoCommittente(order.riferimento_committente || "");
      setDraftRestored(true);
      setDataLoaded(true);
      return;
    }

    // No draft — load from DB
    setCustomerId(order.customer_id);
    setOrderCode(order.order_code || "");
    setDescription(order.description);
    // Formato IT anche in ingresso: `String(1.234)` rimetterebbe nel campo
    // una stringa ambigua, riletta come 1234 al primo blur (fix 2026-07-25).
    setTotalAmount(formatDecimalIT(order.total_amount));
    setPaymentType((order.payment_type as PaymentType) || 'standard');
    setInternalNotes(order.internal_notes || "");
    setVatRate(ivaMistaDaOrdine(order) ? IVA_MISTA : order.vat_rate == null ? (order.workflow_kind === "contratto" ? "" : "22") : String(order.vat_rate));
    setVatSplit(ivaMistaDaOrdine(order) ?? undefined);
    setSalPayment(pianoSalDaOrdine(order)??undefined);
    if (order.expected_date) setExpectedDate(new Date(order.expected_date));
    if (order.warehouse_arrival_date) setWarehouseArrivalDate(new Date(order.warehouse_arrival_date));
    if (order.work_start_date) setWorkStartDate(new Date(order.work_start_date));
    if (order.work_end_date) setWorkEndDate(new Date(order.work_end_date));
    setFinancingCost(order.financing_cost > 0 ? formatDecimalIT(order.financing_cost) : "");
    setFinancingCostMode(modalitaCostoFinanziaria(order.financing_cost_mode));
    setHasBuildingBonus(order.has_building_bonus || false);
    // Ripartizione bonus già salvata sulla commessa.
    if (dbBonusLines.length > 0) setBonusLines(dbBonusLines);
    setAssignedTo(order.assigned_to || "");
    setDestinationWarehouseId(order.destination_warehouse_id ?? null);
    setSedeId(order.sede_id ?? null);
    // Modulo Appaltatori
    setOrderTypeState(order.order_type === "appaltatore_lavoro" ? "appaltatore_lavoro" : "cliente");
    setWorkAddress(order.work_address?.trim() || order.indirizzo_lavori || "");
    setWorkDescription(order.work_description || "");
    setMaterialsLocation(order.materials_location || "");
    setValorizzazione(order.valorizzazione === "a_misura" ? "a_misura" : "a_corpo");
    setTettoImporto(order.tetto_importo ? formatDecimalIT(order.tetto_importo) : "");
    setRiferimentoCommittente(order.riferimento_committente || "");

    // Load installments from DB table, or build from legacy
    if (dbInstallments.length > 0) {
      setInstallments(dbInstallments.map(i => ({
        id: i.id,
        position: i.position,
        label: i.label,
        type: i.type as Installment['type'],
        amount: i.amount,
        is_paid: i.is_paid,
        paid_date: i.paid_date,
        expected_date: i.expected_date,
        // Senza questi tre l'evento scelto non si rivedeva riaprendo la
        // commessa, e il salvataggio successivo lo riportava a "data precisa".
        trigger_evento: i.trigger_evento,
        trigger_status_id: i.trigger_status_id,
        trigger_numero: i.trigger_numero,
        giorni_preavviso: i.giorni_preavviso,
        importo_da_misurare: i.importo_da_misurare ?? false,
        trigger_soglia: i.trigger_soglia ?? null,
        trigger_fase: i.trigger_fase ?? null,
        termine_giorni: i.termine_giorni ?? 0,
        termine_fine_mese: i.termine_fine_mese ?? false,
      })));
      setNumInstallments(dbInstallments.length);
    } else {
      const legacyInstallments = order.workflow_kind === "contratto" && !order.deposit_amount && !order.deposit_2_amount && !order.balance_amount && !order.financing_amount ? [] : buildInstallmentsFromLegacy(order);
      setInstallments(legacyInstallments);
      setNumInstallments(legacyInstallments.length);
    }

    setDataLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, dbInstallments, dbBonusLines, daLeggere]);

  // Auto-heal: in alcune aperture lo state perde il cliente (race load/draft
  // già nota — il guard sull'auto-save sotto ne è la cicatrice) e l'utente si
  // ritrovava "Seleziona un cliente" su una commessa che il cliente CE L'HA:
  // submit bloccata finché non lo risceglieva a mano. Se la commessa ha un
  // customer_id e lo state è vuoto, riagganciamo quello — mai un cliente
  // diverso da quello già salvato, quindi nessun rischio di scrittura errata.
  useEffect(() => {
    if (dataLoaded && customerId === "" && order?.customer_id) {
      setCustomerId(order.customer_id);
    }
  }, [dataLoaded, customerId, order?.customer_id]);

  // Auto-save draft — solo DOPO la prima modifica dell'utente.
  // Il primo giro dopo il caricamento non è una modifica: è la pagina che si
  // popola dal database. Salvarlo creava una bozza a ogni apertura, che poi
  // vinceva sul database alla riapertura successiva.
  // La fotografia dei dati come sono arrivati dal database: finché il modulo
  // combacia con quella, non c'è nulla di non salvato da conservare.
  const impronteIniziale = useRef<string | null>(null);
  // Finché nessuno ha toccato tastiera o mouse, quello che cambia non è una
  // modifica: è il modulo che si popola (query che tornano, numeri che si
  // formattano). La fotografia si aggiorna, e si congela al primo tocco vero.
  const utenteHaToccato = useRef(false);
  useEffect(() => {
    const segna = () => { utenteHaToccato.current = true; };
    window.addEventListener("pointerdown", segna, true);
    window.addEventListener("keydown", segna, true);
    return () => {
      window.removeEventListener("pointerdown", segna, true);
      window.removeEventListener("keydown", segna, true);
    };
  }, []);
  useEffect(() => {
    if (!dataLoaded) return;
    if (customerId === "" && order?.customer_id) return;
    const bozza = {
      customerId, orderCode, description, internalNotes, statusId: "",
      assignedTo,
      salespersonId, salespersonData,
      expectedDate: dateToIso(expectedDate),
      warehouseArrivalDate: dateToIso(warehouseArrivalDate),
      workStartDate: dateToIso(workStartDate),
      workEndDate: dateToIso(workEndDate),
      paymentType, totalAmount, vatRate, vatSplit, salPayment,
      financingCost,
      financingCostMode,
      destinationWarehouseId,
      sedeId,
      hasBuildingBonus,
      bonusLines,
      orderItems,
      installments,
    };
    const impronta = JSON.stringify(bozza);
    // Prima che l'utente tocchi qualcosa la fotografia si riallinea a ogni giro:
    // così l'assestamento del modulo non viene scambiato per una modifica.
    if (!utenteHaToccato.current || impronteIniziale.current === null) {
      impronteIniziale.current = impronta;
      return;
    }
    // Nessuna differenza rispetto al database: niente bozza. Così aprire la
    // pagina e uscire non lascia dietro una fotografia che poi vince sui dati veri.
    if (impronta === impronteIniziale.current) return;
    saveDraft(bozza);
  }, [customerId, orderCode, description, internalNotes, salespersonId, salespersonData,
      expectedDate, warehouseArrivalDate, workStartDate, workEndDate,
      paymentType, totalAmount, vatRate, vatSplit, salPayment,
      installments, financingCost, financingCostMode, destinationWarehouseId, sedeId,
      hasBuildingBonus, bonusLines,
      orderItems, dataLoaded, saveDraft, dateToIso, order?.customer_id]);

  const handleClearDraft = useCallback(() => {
    clearDraft();
    // Ricostruisci tutto il modulo dal database, come alla prima apertura.
    // Il reset parziale ometteva assegnazione, magazzino e trigger delle rate;
    // l'autosave con l'impronta precedente ricreava subito la bozza eliminata.
    onRestoreOriginal();
  }, [clearDraft, onRestoreOriginal]);

  const { data: customers = [], isLoading: isLoadingCustomers } = useCompanyCustomers(effectiveCompany?.id);

  // Fetch the order's customer directly
  const { data: orderCustomer } = useQuery({
    queryKey: ["order-customer", order?.customer_id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, first_name, last_name, email")
        .eq("id", order!.customer_id)
        .eq("company_id", effectiveCompany!.id)
        .maybeSingle();
      if (error) throw error;
      return data as Customer | null;
    },
    enabled: !!order?.customer_id && !!effectiveCompany?.id,
    staleTime: 5 * 60 * 1000,
  });

  const allCustomers = (() => {
    const seen = new Set(customers.map((c) => c.id));
    const head: CompanyCustomer[] = [];
    // Il cliente attuale della commessa + i clienti appena creati vanno in testa,
    // così sono sempre selezionabili anche se non ancora nella lista dalla RPC.
    if (orderCustomer && !seen.has(orderCustomer.id)) { head.push(orderCustomer); seen.add(orderCustomer.id); }
    for (const c of extraCustomers) {
      if (!seen.has(c.id)) { head.push(c); seen.add(c.id); }
    }
    return head.length > 0 ? [...head, ...customers] : customers;
  })();

  const [sottoFasi, setSottoFasi] = useState<{ customerId?: string; limite: LimiteVenduto | null } | null>(null);

  // Update order mutation
  const updateOrderMutation = useMutation({
    // customerId via argomento, NON dallo state: setCustomerId nel submit è
    // async e la closure leggerebbe il valore vecchio (rischio customer_id
    // vuoto scritto a DB quando scatta l'auto-heal della race cliente).
    mutationFn: async (args?: { customerId?: string; motivo?: string }) => {
      if (!orderAccess.edit) throw new Error(t("Non hai il permesso di modificare questa commessa."));
      if (!effectiveCompany?.id) throw new Error(t("Azienda non trovata"));
      if (order?.workflow_kind === "intervento") throw new Error(t("Gli importi si gestiscono sul contratto di origine."));
      if (puoImporti && order?.workflow_kind === "contratto" && (!vatRate.trim() || (!salPayment && !installments.length))) throw new Error(t("Conferma IVA e piano dei pagamenti prima di salvare i dati economici del contratto."));
      // Solo il saldo finale prende il residuo: i SAL intermedi restano col loro importo.
      if (puoImporti && paymentType === "financing" && parseDecimalIT(financingCost) > 0 && !financingCostMode &&
          (order?.payment_type !== paymentType || Number(order?.financing_cost ?? 0) !== parseDecimalIT(financingCost))) {
        throw new Error(t("Scegli se il costo della finanziaria è trattenuto o pagato separatamente."));
      }
      if (puoImporti && order?.financing_cost_mode && !financingCostMode) throw new Error(t("Scegli come viene pagato il costo della finanziaria."));
      if (puoImporti && financingCostMode) {
        verificaCostoSuPiano(parseDecimalIT(financingCost), financingCostMode, installments);
        await verificaSupportoModalitaFinanziaria();
      }
      if (puoImporti && (salPayment || pianoSalDaOrdine(order))) {
        if(salPayment){const issue=verificaPianoSal(salPayment,installments,totalWithVat);if(issue)throw new Error(issue);}
        await verificaSupportoPianoSal();
      }
      if (puoImporti && fiscal.error) throw new Error(fiscal.error);
      if (puoImporti && (vatRate === IVA_MISTA || ivaMistaDaOrdine(order))) await verificaSupportoIvaMista();
      const installmentsForSave = conSaldoFinale(installments, balance);

      // Un solo giro sul database invece di una ventina di scritture in fila.
      // `commessa_salva` fa tutto dentro una transazione sola: testata, rate,
      // righe bonus, voci, giacenza di magazzino con i movimenti relativi e
      // venditore. Prima, se la rete cadeva a metà sequenza, la commessa
      // restava salvata a metà: le rate cancellate e non reinserite, il
      // magazzino scaricato per voci mai scritte.
      //
      // Le colonne piatte (deposit_amount, balance_amount, …) NON si passano:
      // la funzione le ricava dalle rate e rifiuta chi prova a scriverle a
      // mano. Erano la fonte del disallineamento fra le rate e i totali che
      // il cruscotto legge da quelle colonne.
      // `Json` e non `unknown`: la firma della RPC adesso e' tipizzata, e il
      // compilatore controlla che qui non finisca qualcosa che non sa serializzare.
      const campi: Record<string, Json> = {
        customer_id: args?.customerId || customerId,
        order_code: orderCode.trim() || null,
        description,
        total_amount: total,
        payment_type: paymentType,
        expected_date: expectedDate ? format(expectedDate, "yyyy-MM-dd") : null,
        internal_notes: internalNotes || null,
        vat_rate: vat,
        ...((salPayment || pianoSalDaOrdine(order)) ? {payment_terms:salPayment ? {...salPayment}:null} : {}),
        ...((vatRate === IVA_MISTA || ivaMistaDaOrdine(order)) ? {vat_breakdown: vatRate === IVA_MISTA && vatSplit ? serializzaIvaMista(vatSplit) as unknown as Json : null} : {}),
        warehouse_arrival_date: warehouseArrivalDate ? format(warehouseArrivalDate, "yyyy-MM-dd") : null,
        work_start_date: workStartDate ? format(workStartDate, "yyyy-MM-dd") : null,
        work_end_date: workEndDate ? format(workEndDate, "yyyy-MM-dd") : null,
        financing_cost: parseDecimalIT(financingCost),
        ...(financingCostMode ? { financing_cost_mode: financingCostMode } : {}),
        has_building_bonus: hasBuildingBonus,
        destination_warehouse_id: destinationWarehouseId || null,
        sede_id: sedeId || null,
        assigned_to: assignedTo || null,
      };
      // L'indirizzo cantiere si modifica per ogni tipo di commessa (campo
      // visibile anche per il cliente standard, 09/12/2026): solo i campi
      // specifici dell'appalto restano no-op per gli ordini cliente.
      campi.work_address = workAddress.trim() || null;
      if (workAddress.trim() !== (order?.work_address?.trim() || order?.indirizzo_lavori?.trim() || "")) {
        campi.work_lat = workCoords?.testo === workAddress.trim() ? workCoords.lat : null;
        campi.work_lng = workCoords?.testo === workAddress.trim() ? workCoords.lng : null;
      }
      // Modulo Appaltatori — persistiamo solo se l'ordine è già di tipo
      // appaltatore_lavoro: per ordini cliente standard manteniamo i campi
      // a NULL (no-op silenzioso anche se l'utente li avesse riempiti).
      if (orderTypeState === "appaltatore_lavoro") {
        campi.work_description = workDescription.trim() || null;
        campi.materials_location = materialsLocation.trim() || null;
        /* Il tetto e il loro numero d'ordine si correggono anche dopo: alla
           creazione c'erano e in modifica no, quindi un errore di battitura
           costringeva a rifare la commessa. La valorizzazione invece NON si
           tocca da qui: cambiarla a lavoro iniziato riscriverebbe il senso
           delle righe gia' rendicontate e delle rate. */
        campi.tetto_importo = valorizzazione === "a_misura" && tettoImporto.trim()
          ? parseDecimalIT(tettoImporto)
          : (valorizzazione === "a_misura" ? null : (order?.tetto_importo ?? null));
        campi.riferimento_committente = riferimentoCommittente.trim() || null;
      }

      // Senza «Venduto e importi» la testata economica resta com'è sul database.
      if (!puoImporti) {
        for (const k of ["total_amount", "vat_rate", "vat_breakdown", "payment_terms", "payment_type", "tetto_importo", "financing_cost", "financing_cost_mode"]) delete campi[k];
      }
      if (!canViewCosts) {
        delete campi.financing_cost;
        delete campi.financing_cost_mode;
      }

      const rate = installmentsForSave.map((i, idx) => ({
        // Con l'id la rata si aggiorna al suo posto: prima si cancellava e si
        // reinseriva, e si perdevano fattura, movimento di banca e prima nota
        // legati alla rata (25/09/2026).
        ...(i.id ? { id: i.id } : {}),
        position: i.position ?? idx,
        label: i.label,
        type: i.type,
        amount: i.amount,
        is_paid: i.is_paid,
        paid_date: i.paid_date || null,
        expected_date: i.expected_date || null,
        // Evento del cantiere a cui la rata è agganciata: senza questi tre
        // campi il delete+insert perderebbe la scelta a ogni salvataggio.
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

      // Con la funzione bonus spenta la card non si vede: mandare un elenco,
      // anche vuoto, cancellerebbe righe che l'utente non ha avuto modo di
      // guardare. `null` dice alla funzione di non toccarle. Spegnere il bonus
      // edilizio, invece, le azzera davvero: quella è una scelta esplicita.
      const righeBonus = !bonusMultipliEnabled
        ? null
        : hasBuildingBonus ? serializeBonusLines(bonusLines) : [];

      // Solo gli id che esistono davvero su questa commessa: la funzione
      // rifiuta una voce il cui id non le appartiene, e nel modulo può esserci
      // l'id di una riga che nel frattempo è stata cancellata altrove.
      const idEsistenti = new Set(existingItems.map(i => i.id));
      const voci = orderItems.map((item) => ({
        id: item.id && idEsistenti.has(item.id) ? item.id : null,
        name: item.name,
        description: item.description || null,
        quantity: item.quantity,
        status: item.status,
        supplier_id: item.supplier_id || null,
        purchase_price: item.purchase_price || 0,
        vat_rate: item.vat_rate ?? 22,
        stock_item_id: item.stock_item_id || null,
        standard_cost: item.standard_cost ?? 0,
        article_template_id: item.article_template_id || null,
        product_code: item.product_code || null,
        categoria: item.categoria || null,
        // Arrivo previsto e distinta: il modulo li carica dalla riga e li
        // rimanda uguali, così un salvataggio li conserva.
        delivery_date: item.delivery_date || null,
        posizioni: (item.posizioni?.length ? item.posizioni : null) as unknown as Json,
        is_paid: item.is_paid || false,
        paid_date: item.paid_date || null,
        payment_method: item.payment_method || null,
        deposit_amount: item.deposit_amount || 0,
        deposit_paid: item.deposit_paid || false,
        deposit_paid_date: item.deposit_paid_date || null,
        deposit_expected_date: item.deposit_expected_date || null,
        balance_amount: item.balance_amount || 0,
        balance_paid: item.balance_paid || false,
        balance_paid_date: item.balance_paid_date || null,
        balance_expected_date: item.balance_expected_date || null,
        // Unità sulle righe nuove o che ce l'hanno; il su misura porta anche gruppo e misure.
        ...(item.unita_misura ? { unita_misura: item.unita_misura } : {}),
        ...(item.gruppo_id ? {
          gruppo_id: item.gruppo_id, riferimento: item.riferimento ?? null, family_id: item.family_id ?? null,
          axis_selections: (item.axis_selections ?? null) as unknown as Json,
          misure_preventivo: (item.misure_preventivo ?? null) as unknown as Json,
          measure_status: item.measure_status ?? null, specifiche: item.specifiche ?? null, prezzo_fonte: item.prezzo_fonte ?? null,
        } : {}),
      }));

      // La provvigione la calcola il server, con un trigger su
      // order_salespeople: passarla da qui verrebbe comunque sovrascritta.
      // Oggetto vuoto = nessun venditore, la funzione stacca quello esistente.
      const venditore = salespersonId && salespersonData
        ? {
            salesperson_id: salespersonId,
            commission_type: salespersonData.commission_type,
            commission_value: salespersonData.commission_value,
          }
        : {};

      // Omission preserves native child data. A confirmed, intentionally empty
      // array remains meaningful only for an authorized and completed reader.
      const childCommands = {
        ...(!headerOnly && puoImporti && installmentsLoaded && hydratedFinancial.current?.installments === dbInstallments ? { rates: rate } : {}),
        ...(!headerOnly && puoImporti && bonusLoaded && hydratedFinancial.current?.bonus === dbBonusLines ? { bonus: righeBonus } : {}),
        ...(!headerOnly && itemsLoaded && hydratedItems.current === existingItems ? { items: voci } : {}),
        ...(!headerOnly && salespersonLoaded && hydratedSalesperson.current === existingSalesperson ? { salesperson: venditore } : {}),
      };

      let error: { code?: string; message?: string } | null = null;
      if (orderAccess.scoped) {
        try {
          await saveAuthorizedOrder({
            companyId: effectiveCompany.id, orderId: id!, version: versioneCaricataRef.current,
            patch: campi, ...childCommands,
          });
        } catch (failure) { error = failure as { code?: string; message?: string }; }
      } else {
        const salvataggio = {
        p_commessa: id!,
        p_campi: campi,
        // `null` = rate e righe bonus restano come sono: chi non vede gli importi non le riscrive.
        p_rate: childCommands.rates ?? null,
        p_bonus: childCommands.bonus ?? null,
        p_voci: childCommands.items ?? null,
        p_venditore: childCommands.salesperson ?? null,
        // Guardia sulla modifica concorrente: se un collega ha salvato mentre
        // questa pagina era aperta la versione non combacia, e la funzione si
        // ferma invece di sovrascrivere il suo lavoro.
        p_versione: versioneCaricataRef.current,
      };
      // Col motivo: il contratto scende sotto il venduto delle fasi e chi salva l'ha confermato.
      ({ error } = args?.motivo
        ? await supabase.rpc("commessa_salva_sotto_fasi", { ...salvataggio, p_motivo: args.motivo })
        : await supabase.rpc("commessa_salva", salvataggio));

      }
      if (error) {
        // Niente è stato scritto: la pagina chiede il motivo e risalva (20291231180800). È una
        // domanda, non un errore: lanciandolo l'app mostrerebbe anche «Operazione non riuscita».
        if (!args?.motivo && oltreContratto(error)) return { sottoFasi: limiteDaErrore(error) };
        // PT409 è il conflitto di versione (40001 resta compatibile coi vecchi server): lo diciamo con il messaggio che la
        // pagina sa già mostrare, non con l'errore grezzo di Postgres.
        if (["PT409", "40001"].includes(error.code ?? "")) throw new ConflittoModifica("commessa");
        // La funzione rifiuta con messaggi in italiano che servono a chi salva
        // («campo non scrivibile da qui», «una delle voci non appartiene a
        // questa commessa»). Vanno incartati in un Error: il gestore mostra il
        // messaggio solo se lo è, e l'oggetto grezzo di PostgREST non lo è —
        // finirebbero tutti dietro un generico «si è verificato un errore».
        throw new Error(
          (error.message ?? t("Errore durante il salvataggio della commessa"))
            .replace(/^commessa_salva:\s*/, ""),
        );
      }
      // Dati appalto e fatturazione PA: prima di rileggere la versione, perché accendere la
      // sezione aggiorna la riga della commessa.
      if (!headerOnly && bozzeRiferimentiPa && riferimentiPa.data) {
        try {
          await salvaRiferimentiPa(id!, bozzeRiferimentiPa, riferimentiPa.data.righe,
            riferimentiPaAttivi !== riferimentiPa.data.attivi ? !!riferimentiPaAttivi : undefined);
        } catch (e) {
          toast.error(t("Commessa salvata, dati appalto no"), { description: messaggioErrore(e), duration: 12000 });
        }
        queryClient.invalidateQueries({ queryKey: ["order-riferimenti-pa", id] });
      }

      // La versione va riletta, non incrementata di uno: un solo salvataggio
      // ne consuma parecchie, perche' i trigger che riallineano i totali dalle
      // rate e dalle voci aggiornano a loro volta la riga della commessa.
      // Misurato su una commessa vera: da 1 a 8 con un salvataggio senza
      // modifiche. Se la pagina resta aperta, il salvataggio successivo deve
      // partire da questa, altrimenti si autoaccusa di conflitto.
      {
        const { data: riletta } = await supabase
          .from("orders")
          .select("version")
          .eq("id", id!)
          .maybeSingle();
        versioneCaricataRef.current = riletta?.version ?? null;
      }

      // Geocoding automatico cantiere (best-effort, in background):
      // aggiorna work_lat/lng senza bloccare né far fallire il salvataggio.
      // Indirizzo scelto tra i suggerimenti: le sue coordinate, senza ricalcolarle.
      if (orderTypeState === "appaltatore_lavoro" && workAddress.trim()) {
        const scelte = workCoords && workCoords.testo === workAddress.trim() ? { lat: workCoords.lat, lng: workCoords.lng } : null;
        void (scelte ? Promise.resolve(scelte) : geocodeBestEffort([workAddress])).then(async (coords) => {
          if (!coords) return;
          const risultato = await supabase
            .from("orders")
            .update({ work_lat: coords.lat, work_lng: coords.lng } as never)
            .eq("id", id!)
            .eq("company_id", effectiveCompany.id)
            .eq("work_address", workAddress.trim());
          if (!risultato.error) {
            void queryClient.invalidateQueries({ queryKey: ["cantiere-indirizzo", id] });
            void queryClient.invalidateQueries({ queryKey: ["distanza-cantieri"] });
          }
        }).catch(() => { /* geocoding best-effort: non bloccante */ });
      }
      return null;
    },
    onSuccess: (daConfermare, args) => {
      if (daConfermare) {
        setSottoFasi({ customerId: args?.customerId, limite: daConfermare.sottoFasi });
        return;
      }
      clearDraft();
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["order", id] });
      queryClient.invalidateQueries({ queryKey: ["cantiere-indirizzo", id] });
      queryClient.invalidateQueries({ queryKey: ["distanza-cantieri"] });
      queryClient.invalidateQueries({ queryKey: ["order-items", id] });
      queryClient.invalidateQueries({ queryKey: ["order-salesperson", id] });
      queryClient.invalidateQueries({ queryKey: ["order-installments", id] });
      queryClient.invalidateQueries({ queryKey: ["order-bonus-lines", id] });
      queryClient.invalidateQueries({ queryKey: ["margin"] });
      queryClient.invalidateQueries({ queryKey: ["break-even"] });
      queryClient.invalidateQueries({ queryKey: ["cruscotto"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["cashflow"] });
      toast.success(t("Commessa aggiornata"), { description: t("La commessa è stata aggiornata con successo.") });
      navigate(`/azienda/ordini/${id}`);
    },
    onError: (error) => {
      if (isConflittoModifica(error)) {
        // Non è un errore tecnico: è una persona che ha salvato prima di te.
        // La bozza locale resta, così quello che hai scritto non si perde.
        toast.error(t("Qualcun altro ha salvato questa commessa"), {
          description: error.message,
          duration: 10000,
          action: { label: t("Ricarica"), onClick: () => window.location.reload() },
        });
        logger.warn("Conflitto di modifica sulla commessa", { id });
        return;
      }
      toast.error(t("Errore"), {
        description: error instanceof Error ? error.message : t("Si è verificato un errore durante l'aggiornamento della commessa."),
      });
      logger.error("Update order error:", error);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Anti doppio-submit: il submit via Invio non passa dal bottone (disabled),
    // quindi senza questa guardia la mutation può partire due volte.
    if (updateOrderMutation.isPending) return;
    if (!orderAccess.edit) { toast.error(t("Non hai il permesso di modificare questa commessa.")); return; }
    // Il saldo dipende dalle varianti approvate: si salva solo quando sono state lette.
    if (variazioniInLettura || variazioniInErrore) {
      if (variazioniInErrore) toast.error(t("Non riesco a leggere i lavori extra: riprova prima di salvare"));
      return;
    }

    // Se lo state ha perso il cliente ma la commessa ne ha già uno salvato,
    // usiamo quello (vedi auto-heal sopra): bloccare qui costringeva l'utente
    // a riselezionare un cliente che non è mai cambiato.
    const effectiveCustomerId = customerId || order?.customer_id || "";
    if (!effectiveCustomerId) {
      toast.error(t("Campo obbligatorio"), { description: t("Seleziona un cliente.") });
      return;
    }
    if (!customerId) setCustomerId(effectiveCustomerId);
    if (!description.trim()) {
      toast.error(t("Campo obbligatorio"), { description: t("Inserisci una descrizione del lavoro.") });
      return;
    }
    // Per i lavori per appaltatore (sola manodopera) l'importo può essere 0
    // perché spesso il compenso è gestito a SAL/contratto separato.
    // Senza «Venduto e importi» il totale non si vede né si salva: non si controlla.
    if (puoImporti && orderTypeState !== "appaltatore_lavoro" && total <= 0) {
      toast.error(t("Importo non valido"), { description: t("L'importo totale deve essere maggiore di zero.") });
      return;
    }
    if (puoImporti && (vat < 0 || vat > 100)) {
      toast.error(t("IVA non valida"), { description: t("L'IVA deve essere un valore tra 0 e 100.") });
      return;
    }
    if (puoImporti && (parseDecimalIT(financingCost)) < 0) {
      toast.error(t("Costo finanziaria non valido"), { description: t("Il costo finanziaria non può essere negativo.") });
      return;
    }
    if (workStartDate && workEndDate && workEndDate < workStartDate) {
      toast.error(t("Date lavori non valide"), {
        description: t("La data di fine lavori non può precedere quella di inizio."),
      });
      return;
    }
    if (!headerOnly && itemsLoaded && orderItems.length > 0) {
      const invalidItems = orderItems.filter(
        (item) => !item.name.trim() || item.quantity < 1 || (item.purchase_price !== undefined && item.purchase_price < 0)
      );
      if (invalidItems.length > 0) {
        toast.error(t("Articoli non validi"), { description: t("Verifica che tutti gli articoli abbiano un nome, quantità ≥ 1 e prezzo d'acquisto non negativo.") });
        return;
      }
    }

    if (!headerOnly && (bozzeRiferimentiPa ?? []).some(bozzaHaErrori)) {
      toast.error(t("Dati appalto da correggere"), { description: t("Un CIG, un CUP o un codice ufficio non ha il formato giusto: correggilo o svuotalo.") });
      return;
    }

    updateOrderMutation.mutate({ customerId: effectiveCustomerId });
  };

  const handleCustomerCreated = (newCustomerId: string, customerName?: string, customer?: CompanyCustomer) => {
    const record: CompanyCustomer = customer
      ? { id: customer.id, first_name: customer.first_name, last_name: customer.last_name, email: customer.email ?? null }
      : { id: newCustomerId, first_name: customerName ?? "Nuovo cliente", last_name: null, email: null };
    setExtraCustomers((prev) => (prev.some((c) => c.id === record.id) ? prev : [...prev, record]));
    setCustomerId(newCustomerId);
  };

  const caricamento = (
    <div className="flex items-center justify-center h-64">
      <p className="text-muted-foreground">{t("Caricamento commessa...")}</p>
    </div>
  );
  if (orderLoading) return caricamento;

  if (!order) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">{t("Commessa non trovata")}</p>
        <Button className="mt-4" onClick={() => navigate("/azienda/ordini")}>
          {t("Torna alle commesse")}
        </Button>
      </div>
    );
  }

  if (order.workflow_kind === "generale") return <Navigate replace to={`/azienda/ordini/${id}?modifica-generale=1`} />;
  if (eInterna(order)) return <Navigate replace to={`/azienda/ordini/${id}?modifica-interna=1`} />;
  if (order.workflow_kind === "intervento") return <section className="space-y-3 p-6"><h1 className="text-xl font-semibold">{t("Intervento operativo")}</h1><p>{t("Modifica lavorazioni, date, squadra e mezzi dal cantiere. I dati economici si gestiscono sul contratto di origine.")}</p><Button onClick={()=>navigate(`/azienda/ordini/${id}?tab=cantiere`)}>{t("Apri il cantiere dell’intervento")}</Button></section>;
  if (nonLette.length > 0) {
    return (
      <Alert variant="destructive" role="alert">
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>{t("Alcuni dati della commessa non si sono caricati: salvare adesso li cancellerebbe.")}</span>
          <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => nonLette.forEach((q) => void q.refetch())}>
            {t("Riprova")}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (daLeggere) return caricamento;

  return (
    <div className="space-y-6">
      {/* Header */}
      <QuotePageHeader
        icon={<ClipboardList className="h-5 w-5" />}
        title={t("Modifica Commessa")}
        subtitle={t("Aggiorna i dettagli della commessa")}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(-1)}
            className="text-xs max-md:hidden"
          >
            <ArrowLeft className="h-3.5 w-3.5 mr-1" />
            {t("Indietro")}
          </Button>
        }
      />

      {/* Draft restored banner */}
      {draftRestored && (
        <Alert className="border-amber-300 bg-amber-50">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          <AlertDescription className="flex items-center justify-between">
            <span className="text-amber-900 font-medium">
              {t("Bozza recuperata — le modifiche non salvate sono state ripristinate.")}
            </span>
            <Button type="button" variant="outline" size="sm" className="ml-4 shrink-0 border-amber-300 hover:bg-amber-100" onClick={handleClearDraft}>
              <Trash2 className="h-3 w-3 mr-1" />
              {t("Ripristina originale")}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <form onSubmit={handleSubmit} className="space-y-6 md:pb-20">
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Main Form */}
          <QuoteCard title={t("Dettagli Commessa")} icon={<ClipboardList className="h-4 w-4" />}>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="orderCode">{t("Codice Commessa")}</Label>
                <Input id="orderCode" value={orderCode} onChange={(e) => setOrderCode(e.target.value)} placeholder={t("es. ORD-2026-001")} />
              </div>

              {/* Su un lavoro in appalto il committente NON si cambia.
                  Il menu elencava tutti i clienti finali: spostando il lavoro
                  da un committente a una famiglia restavano appesi al vecchio
                  il contratto, il listino, ogni riga di rendiconto e i
                  rendiconti gia' mandati — e il trigger dei prezzi avrebbe
                  rifiutato ogni riga nuova («la tariffa appartiene a un altro
                  contratto»). Si sbaglia una volta e non si torna indietro. */}
              {orderTypeState === "appaltatore_lavoro" ? (
                <div className="space-y-2">
                  <Label>{t("Committente")}</Label>
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2">
                    <HardHat className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="font-medium" dir="auto">
                      {(() => {
                        const c = allCustomers.find((x) => x.id === (customerId || order?.customer_id));
                        return c
                          ? nomeCliente(c)
                          : t("Committente");
                      })()}
                    </span>
                    {(customerId || order?.customer_id) && (
                      <Link
                        to={`/azienda/committenti/${customerId || order?.customer_id}`}
                        className="ml-auto text-xs font-medium text-blue-700 underline-offset-2 hover:underline"
                      >
                        {t("Apri la sua scheda")}
                      </Link>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t("Non si cambia: da lui scendono il contratto, il listino e tutte le righe già rendicontate. Se il lavoro è di un altro committente, aprine uno nuovo.")}
                  </p>
                </div>
              ) : (
              <div className="space-y-2">
                <Label htmlFor="customer">{t("Cliente *")}</Label>
                <div className="flex gap-2">
                  <Select
                    value={customerId && allCustomers.some(c => c.id === customerId) ? customerId : "__none__"}
                    onValueChange={(value) => setCustomerId(value === "__none__" ? "" : value)}
                    disabled={!orderAccess.customer}
                  >
                    <SelectTrigger id="customer" className="flex-1">
                      <SelectValue placeholder={isLoadingCustomers ? t("Caricamento...") : t("Seleziona un cliente")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__" disabled>{t("Seleziona un cliente")}</SelectItem>
                      {allCustomers.map((customer) => (
                        <SelectItem key={customer.id} value={customer.id}>
                          {nomeCliente(customer)}{emailDaMostrare(customer.email) ? ` (${emailDaMostrare(customer.email)})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" size="icon" disabled={!canEditOrders && !canEditCustomers} onClick={() => setShowCreateCustomer(true)} title={t("Nuovo cliente")}>
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              )}

              {/* Indirizzo cantiere per le commesse cliente standard: in
                  creazione si poteva scegliere, in modifica il campo non
                  c'era e il salvataggio lo azzerava in silenzio anche se
                  compilato (09/12/2026). Per l'appalto il campo è nella
                  sua card più sotto, con gli altri dati del lavoro. */}
              {orderTypeState !== "appaltatore_lavoro" && (
                <div className="space-y-2">
                  <Label htmlFor="workAddressCliente" className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" />
                    {t("Indirizzo cantiere / luogo dei lavori")}
                  </Label>
                  <CampoIndirizzo
                    id="workAddressCliente"
                    value={workAddress}
                    onChange={setWorkAddress}
                    onScegli={(a) => {
                      setWorkAddress(a.testo);
                      setWorkCoords(a.lat != null && a.lng != null ? { testo: a.testo, lat: a.lat, lng: a.lng } : null);
                    }}
                    placeholder={t("Via del cantiere, 5 — 20100 Milano")}
                    maxLength={250}
                  />
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="description">{t("Descrizione Lavoro *")}</Label>
                <Textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("Descrivi il lavoro da eseguire...")} rows={4} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="notes">{t("Note Interne")}</Label>
                <Textarea id="notes" value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} placeholder={t("Note visibili solo all'azienda...")} rows={3} />
              </div>

              {!headerOnly && <SalespersonSelect
                value={salespersonId}
                disabled={!salespersonLoaded}
                onChange={(sid, salesperson) => {
                  setSalespersonId(sid);
                  setSalespersonData(salesperson ? {
                    commission_type: salesperson.commission_type,
                    commission_value: salesperson.commission_value,
                    compensation_mode: salesperson.compensation_mode || null,
                  } : null);
                }}
              />}

              <AssignedToSelect value={assignedTo} onChange={setAssignedTo} disabled={onlyAssigned || !orderAccess.assign} />

              {/* Magazzino di competenza: chi gestisce quel magazzino vede la
                  commessa. Alla creazione c'era già, in modifica mancava. */}
              <div className="space-y-2">
                <Label>{t("Magazzino Destinazione Materiali")}</Label>
                <WarehouseSelect
                  value={destinationWarehouseId}
                  onChange={setDestinationWarehouseId}
                  nullable
                  placeholder={t("Magazzino predefinito")}
                />
              </div>

              {/* v8.6.42 — Sede operativa: si poteva scegliere solo alla
                  creazione, in modifica non c'era né il campo né il
                  salvataggio (09/12/2026). */}
              <SedeSelect
                label={t("Sede operativa")}
                placeholder={t("Sede operativa (opzionale)")}
                value={sedeId}
                onChange={setSedeId}
                className="space-y-2"
              />
            </div>
          </QuoteCard>

          {/* A misura l'importo e' una STIMA e le rate non esistono: il wizard
              di creazione lo dice e le toglie, la modifica invece mostrava
              «Importo Totale *», IVA, bonus edilizio, acconti e saldo — cioe'
              proprio quello che genera una previsione di incasso falsa.
              Quello che fatturi esce dal rendiconto. */}
          {!puoImporti ? (
            <QuoteCard title={t("Importi e pagamenti")} icon={<HardHat className="h-4 w-4" />}>
              <p className="text-sm text-muted-foreground">
                {t("Importo, IVA e piano dei pagamenti li vede e li modifica chi ha il permesso «Venduto e importi». Salvando da qui restano come sono. Per averlo, chiedi al titolare dell'azienda.")}
              </p>
            </QuoteCard>
          ) : orderTypeState === "appaltatore_lavoro" && valorizzazione === "a_misura" ? (
            <QuoteCard
              title={t("Quanto vale questo lavoro")}
              icon={<HardHat className="h-4 w-4" />}
              subtitle={t("A misura: l'importo vero esce dal rendiconto, non da qui.")}
            >
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="stimaAppalto">{t("Importo stimato (€)")}</Label>
                  <Input
                    id="stimaAppalto"
                    inputMode="decimal"
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value)}
                    placeholder="0,00"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("Quanto pensi di fare. Serve a te per sapere se il lavoro conviene: non è quello che fatturerai.")}
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="tettoAppalto">{t("Tetto concordato (€)")}</Label>
                  <Input
                    id="tettoAppalto"
                    inputMode="decimal"
                    value={tettoImporto}
                    onChange={(e) => setTettoImporto(e.target.value)}
                    placeholder={t("Nessun limite")}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("Oltre questa cifra la commessa avvisa. Lascialo vuoto se non c'è un limite.")}
                  </p>
                </div>
              </div>
              <p className="mt-3 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                {t("Niente rate qui: su un lavoro a misura una scadenza sull'importo stimato diventerebbe una previsione di incasso falsa. La scadenza arriva con la fattura del rendiconto, calcolata sui giorni di pagamento del contratto.")}
              </p>
            </QuoteCard>
          ) : (
          <div className="space-y-3">
          {scegliPagamento && <ScegliPianoPagamento aperto={scegliPagamento} totaleLordo={totalWithVat} sostituisce={installments.length>0} onChiudi={()=>setScegliPagamento(false)} onScegli={async(rate,piano)=>{
            const {data:links,error}=await supabase.from("sal_records").select("id").eq("order_id",id!).eq("company_id",effectiveCompany!.id).not("installment_id","is",null).limit(1);
            if(error||links?.length){toast.error(t("Piano non sostituito"),{description:error?t("Non riesco a verificare i SAL collegati. Riprova."):t("Ci sono SAL già collegati alle rate: conserva i pagamenti registrati e modifica le singole quote.")});return;}
            setSalPayment(piano??undefined);setPaymentType("standard");setInstallments(rate);setNumInstallments(rate.length);
          }}/>}
          <FinancialSummary
            readOnly={headerOnly || !installmentsLoaded}
            azioniTestata={<Button type="button" variant="outline" size="sm" disabled={headerOnly || !installmentsLoaded || erroreDocumentiCollegati || documentiCollegati.length>0 || dbInstallments.some(r=>r.is_paid||!!r.documento_fiscale_id)} onClick={()=>setScegliPagamento(true)}>{t("Cambia come si paga")}</Button>}
            hasLinkedInvoices={documentiCollegati.length > 0 || dbInstallments.some(rata => !!rata.documento_fiscale_id)}
            invoiceLinksError={erroreDocumentiCollegati}
            daContratto={order.workflow_kind === "contratto"}
            dateCommessa={{
              warehouse_arrival_date: warehouseArrivalDate ? warehouseArrivalDate.toLocaleDateString("en-CA") : null,
              work_start_date: workStartDate ? workStartDate.toLocaleDateString("en-CA") : null,
              work_end_date: workEndDate ? workEndDate.toLocaleDateString("en-CA") : null,
              expected_date: expectedDate ? expectedDate.toLocaleDateString("en-CA") : null,
            }}
            statiCommessa={statiCommessa}
            totalAmount={totalAmount}
            vatRate={vatRate}
            salPayment={salPayment}
            vatSplit={vatSplit}
            onVatSplitChange={setVatSplit}
            paymentType={paymentType}
            installments={installments}
            // Aggiungere o togliere una rata non passa da handleNumInstallmentsChange, che rifà il piano da capo.
            onInstallmentsChange={(rate) => { setInstallments(rate); setNumInstallments(rate.length); }}
            numInstallments={numInstallments}
            onNumInstallmentsChange={handleNumInstallmentsChange}
            onTotalAmountChange={setTotalAmount}
            onVatRateChange={setVatRate}
            onPaymentTypeChange={type=>{if(type!=="standard")setSalPayment(undefined);handlePaymentTypeChange(type);}}
            balance={balance}
            hasBuildingBonus={hasBuildingBonus}
            onHasBuildingBonusChange={setHasBuildingBonus}
            bonusMultipliEnabled={bonusMultipliEnabled}
            bonusLines={bonusLines}
            onBonusLinesChange={setBonusLines}
            datiCausale={{
              pivaImpresa: effectiveCompany?.vat_number ?? null,
              cfBeneficiario: null,
            }}
            financingCostMode={financingCostMode}
            onFinancingCostModeChange={setFinancingCostMode}
            financingCost={financingCost}
            onFinancingCostChange={setFinancingCost}
          />
          </div>
          )}
          {puoImporti && variazioniApprovate !== 0 && (
            <p className="mt-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              {t("Lavori extra approvati: {importo} IVA esclusa.", { importo: `${variazioniApprovate > 0 ? "+" : ""}${formatDecimalIT(variazioniApprovate)} €` })}{" "}
              {t("Il saldo le comprende, come nella scheda della commessa.")}
            </p>
          )}
        </div>

        {/* Fuori dalla griglia a due colonne: dentro occupava tutta la colonna
            di destra al posto del riepilogo economico, che finiva spinto
            sotto i Dettagli Commessa invece di stargli accanto (09/12/2026). */}
        {!headerOnly && bozzeRiferimentiPa && (
          <SezioneRiferimentiPa
            clientePa={!!clientePaModifica}
            attivo={!!riferimentiPaAttivi}
            onAttivoChange={setRiferimentiPaAttivi}
            bozze={bozzeRiferimentiPa}
            onChange={setBozzeRiferimentiPa}
            fonti={riferimentiPa.data?.fonti}
            disabilitato={updateOrderMutation.isPending}
          />
        )}

        {/* Customer Dates Card */}
        <QuoteCard
          title={t("Tempistiche per il Cliente")}
          icon={<CalendarIcon className="h-4 w-4" />}
        >
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-2">
                <Label>{t("Data Prevista")}</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={cn("w-full justify-start text-left font-normal border-slate-200 hover:border-orange-300 hover:bg-orange-50/40", !expectedDate && "text-slate-400")}>
                      <CalendarIcon className="mr-2 h-4 w-4 text-orange-500" />
                      {expectedDate ? format(expectedDate, "d MMMM yyyy", { locale: dateFnsCampo() }) : <span>{t("Seleziona data")}</span>}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar mode="single" selected={expectedDate} onSelect={setExpectedDate} autoFocus className="pointer-events-auto" />
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2">
                <Label>{t("Arrivo Merce in Magazzino")}</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={cn("w-full justify-start text-left font-normal border-slate-200 hover:border-orange-300 hover:bg-orange-50/40", !warehouseArrivalDate && "text-slate-400")}>
                      <CalendarIcon className="mr-2 h-4 w-4 text-orange-500" />
                      {warehouseArrivalDate ? format(warehouseArrivalDate, "d MMMM yyyy", { locale: dateFnsCampo() }) : <span>{t("Seleziona data")}</span>}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar mode="single" selected={warehouseArrivalDate} onSelect={setWarehouseArrivalDate} autoFocus className="pointer-events-auto" />
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2">
                <Label>{t("Inizio Lavori")}</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={cn("w-full justify-start text-left font-normal border-slate-200 hover:border-orange-300 hover:bg-orange-50/40", !workStartDate && "text-slate-400")}>
                      <CalendarIcon className="mr-2 h-4 w-4 text-orange-500" />
                      {workStartDate ? format(workStartDate, "d MMMM yyyy", { locale: dateFnsCampo() }) : <span>{t("Seleziona data")}</span>}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar mode="single" selected={workStartDate} onSelect={setWorkStartDate} autoFocus className="pointer-events-auto" />
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2">
                <Label>{t("Fine Lavori")}</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={cn("w-full justify-start text-left font-normal border-slate-200 hover:border-orange-300 hover:bg-orange-50/40", !workEndDate && "text-slate-400")}>
                      <CalendarIcon className="mr-2 h-4 w-4 text-orange-500" />
                      {workEndDate ? format(workEndDate, "d MMMM yyyy", { locale: dateFnsCampo() }) : <span>{t("Seleziona data")}</span>}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar mode="single" selected={workEndDate} onSelect={setWorkEndDate} autoFocus className="pointer-events-auto" />
                  </PopoverContent>
                </Popover>
              </div>
          </div>
        </QuoteCard>

        {/* ── Modulo Appaltatori — campi specifici per lavoro manodopera ── */}
        {orderTypeState === "appaltatore_lavoro" && (
          <QuoteCard
            title={t("Lavoro per appaltatore")}
            icon={<HardHat className="h-4 w-4" />}
            subtitle={t("Il lavoro che un'impresa committente ti ha passato.")}
          >
            <div className="space-y-4">
              {/* Come viene pagato e con che contratto: alla creazione sono la
                  scelta che decide tutto il resto, e in modifica non si
                  vedevano nemmeno. Restano in sola lettura — cambiarli a
                  lavoro iniziato riscriverebbe il senso delle righe gia'
                  rendicontate — ma almeno si leggono. */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border bg-muted/40 px-3 py-2">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    {t("Come viene pagato")}
                  </p>
                  <p className="mt-0.5 text-sm font-medium">
                    {valorizzazione === "a_misura" ? t("A misura") : t("A corpo")}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {valorizzazione === "a_misura"
                      ? t("Vale quello che rendiconti. Non si cambia da qui: le righe già rendicontate cambierebbero senso.")
                      : t("Importo concordato. Il lavoro in più si rendiconta a parte, segnato fuori contratto.")}
                  </p>
                </div>
                <div className="rounded-lg border bg-muted/40 px-3 py-2">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    {t("Contratto")}
                  </p>
                  <p className="mt-0.5 text-sm font-medium" dir="auto">
                    {nomeContratto ?? (order?.appalto_contratto_id ? "—" : t("Nessuno"))}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {t("Da qui scendono listino, ritenuta e regime IVA.")}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="rifCommittente">{t("Loro numero d'ordine")}</Label>
                <Input
                  id="rifCommittente"
                  value={riferimentoCommittente}
                  onChange={(e) => setRiferimentoCommittente(e.target.value)}
                  placeholder={t("es. ORD-2026/118-A")}
                  maxLength={120}
                />
                <p className="text-xs text-muted-foreground">
                  {t("Va in testa alla fattura. Molti committenti senza il loro riferimento non pagano.")}
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="workAddress" className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" />
                  {t("Indirizzo cantiere")}
                </Label>
                <CampoIndirizzo
                  id="workAddress"
                  value={workAddress}
                  onChange={setWorkAddress}
                  onScegli={(a) => {
                    setWorkAddress(a.testo);
                    setWorkCoords(a.lat != null && a.lng != null ? { testo: a.testo, lat: a.lat, lng: a.lng } : null);
                  }}
                  placeholder={t("Via del cantiere, 5 — 20100 Milano")}
                  maxLength={250}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="workDescription" className="flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5" />
                  {t("Cosa va fatto (briefing operativo)")}
                </Label>
                <Textarea
                  id="workDescription"
                  value={workDescription}
                  onChange={(e) => setWorkDescription(e.target.value)}
                  placeholder={t("Smontaggio infissi, posa, sigillature, ripristino imbotti...")}
                  rows={4}
                  maxLength={2000}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="materialsLocation" className="flex items-center gap-1.5">
                  <Package className="h-3.5 w-3.5" />
                  {t("Posizione materiali")}
                </Label>
                <Input
                  id="materialsLocation"
                  value={materialsLocation}
                  onChange={(e) => setMaterialsLocation(e.target.value)}
                  placeholder={t("Magazzino appaltatore / cantiere stesso / deposito X")}
                  maxLength={200}
                />
              </div>
            </div>
          </QuoteCard>
        )}

        {/* Order Items */}
        {!headerOnly && <OrderItemsList
          items={orderItems}
          onItemsChange={setOrderItems}
          editable={itemsLoaded}
          showStatusControls={false}
          vista="compatta"
          canViewCosts={canViewCosts}
        />}

        {/* Order Attachments */}
        {!headerOnly && <OrderAttachments orderId={id!} editable={true} />}
        {headerOnly && <Alert><AlertDescription>{t("Questo permesso consente la testata della commessa. Articoli, provvigioni, documenti e piano dei pagamenti si gestiscono dalle rispettive sezioni autorizzate.")}</AlertDescription></Alert>}

        {variazioniInErrore && (
          <Alert variant="destructive" role="alert">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription className="flex items-center justify-between gap-3">
              <span>{t("Non riesco a leggere i lavori extra: riprova prima di salvare")}</span>
              <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => rileggiVariazioni()}>
                {t("Riprova")}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {/* Actions */}
        {/* Come in Nuova Commessa: dal computer in basso a destra, a fianco del pulsante di Silvio (prima ci finiva sotto);
            dal telefono in fondo al modulo, senza una fascia bianca che copre i campi. */}
        <div className="z-20 flex justify-end gap-3 rounded-xl border border-slate-200 bg-white p-3 md:fixed md:bottom-4 md:right-24 md:px-3 md:py-2 md:shadow-lg">
          <Button type="button" variant="outline" onClick={() => navigate(`/azienda/ordini/${id}`)}>
            {t("Annulla")}
          </Button>
          <QuotePrimaryButton type="submit" disabled={!orderAccess.edit || updateOrderMutation.isPending || variazioniInLettura || variazioniInErrore}>
            {updateOrderMutation.isPending ? t("Salvataggio...") : t("Salva Modifiche")}
          </QuotePrimaryButton>
        </div>
      </form>

      {(canEditOrders || canEditCustomers) && <CreateCustomerDialog
        open={showCreateCustomer}
        onOpenChange={setShowCreateCustomer}
        onCustomerCreated={handleCustomerCreated}
      />}

      {sottoFasi && (
        <FinestraOltreContratto
          descrizione={t("Con un contratto di {importo} le fasi superano contratto e lavori extra approvati.", { importo: formatCurrency(total) })}
          limite={sottoFasi.limite}
          conferma={(motivo) => updateOrderMutation.mutateAsync({ customerId: sottoFasi.customerId, motivo })}
          onChiudi={() => setSottoFasi(null)}
        />
      )}
    </div>
  );
}

export default function EditOrder() {
  const [revision, setRevision] = useState(0);
  const restoreOriginal = useCallback(() => setRevision((value) => value + 1), []);
  const t = useT();
  return (
    <ErrorBoundary title={t("Errore nella modifica commessa")}>
      <EditOrderInner key={revision} onRestoreOriginal={restoreOriginal} />
    </ErrorBoundary>
  );
}

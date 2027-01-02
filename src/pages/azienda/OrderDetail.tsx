import { useSezioniSpente } from "@/hooks/useSezioni";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { fatturataPerIntero, pianoQuadrato, scartoDocumenti } from "@/lib/orders/consuntivoCommessa";
import { quotaBonificoParlante } from "@/lib/orders/bonusFiscali";
import { ritenutaCommessa, trattenutaConto } from "@/lib/orders/ritenutaCommessa";
import { fattureConBonifico, riepilogoBonificiCommessa } from "@/lib/orders/quadraturaCassaCommessa";
import { calculateGrossFromNet } from "@/lib/vatUtils";
import { useRitenuteBonificiCommessa } from "@/hooks/useRitenuteBonifici";
import { useOrderBonusLines } from "@/hooks/useOrderBonusLines";
import { commessaModificata } from "@/lib/programmazione/aggiornaCalendario";
import { usePipelineLocali } from "@/lib/orders/pipelineLocali";
import { mostraPipelinePrincipale } from "@/lib/orders/pipelinePrincipale";
import { usePianoRateVerificato } from "@/hooks/usePianoRateVerificato";
import { letturaMaterialiPerFase } from "@/hooks/useMaterialiPerFase";
import { useMaterialProcurement } from "@/hooks/useMaterialProcurement";
import { articoliPerAvvisi } from "@/lib/orders/avvisiMateriali";
import { incassoParzialeDaVerificare } from "@/lib/fatturazione/incassoDaVerificare";
import type { PropostaCommessaMappa } from "@/components/calendar/mappa/servizio";
import { articoliPerEditor, useDatiArticoliCommessa, useScritturaArticoliCommessa } from "@/hooks/useArticoliCommessaEditor";
import { pianoSalDaOrdine } from "@/lib/orders/pianoSalAperto";
import { calcolaQuoteIva, ivaMistaDaOrdine, lordoPattuitoConQuote } from "@/lib/orders/ivaMista";
import { incassiConFatture } from "@/lib/orders/incassiConFatture";
import { applicaQuoteAlleRate, type QuotaFatturaRata } from "@/lib/orders/quoteFatturaRate";
import "@/components/orders/income-workspace.css";
import { FattureCommessaCard } from "@/components/orders/FattureCommessaCard";
import "@/components/orders/cost-workspace.css";
import { BankOrderMovements } from "@/components/tesoreria/BankOrderMovements";
import { OrderPaymentStatus } from "@/components/orders/OrderPaymentStatus";
import { nomeCliente as nomeClienteProfilo } from "@/lib/orders/nuovaCommessaProposte";
import { costoDaSottrarreAlSaldo, type ModalitaCostoFinanziaria } from "@/lib/finanziamenti/costoFinanziaria";
import { PlanimetrieAssociate } from "@/components/planimetrie/PlanimetrieAssociate";
import { IncarichiCantiere } from '@/components/sicurezza/IncarichiCantiere';
import type { Tables, TablesUpdate } from "@/integrations/supabase/types";
import { EntityCustomFieldsSection } from "@/components/shared/EntityCustomFieldsSection";
import { LegacyWorkReview } from "@/components/orders/LegacyWorkReview";
import {OrderTrashConfirmDialog} from '@/components/orders/OrderTrashConfirmDialog';
import { ContractInterventions } from "@/components/orders/ContractInterventions";
import { PercorsoGenerale } from "@/components/orders/generali/PercorsoGenerale";
import { ContractCosts } from "@/components/orders/ContractCosts";
import { useOrderContractLink } from "@/hooks/useOrderContractLink";
import { useGeneraleDellaCommessa, useImpostazioniCommesseGenerali, useIncassiUnita } from "@/hooks/useCommesseGenerali";
import { useSchedaDellaCommessa } from "@/hooks/useManutenzioniNelleCommesse";
import { FeatureRoute } from "@/components/auth/FeatureRoute";
import { avanzamentoFasi, seminaSchedaCommessa, type SchedaCommessa } from "@/lib/orders/schedaCommessa";
import { DuplicaLavoroDialog } from "@/components/orders/DuplicaLavoroDialog";
import { useState, useMemo, useCallback, useRef, lazy, Suspense, type ReactNode } from "react";
import { useParams, useNavigate, Link, useLocation, useSearchParams } from "react-router-dom";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { AlertTriangle, BellRing, BookOpen, ChevronDown, ClipboardList, StickyNote, ListPlus, AlertCircle, Package, Receipt, Truck, FileText, FileWarning, MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { OrderSurveysCard } from "@/components/orders/OrderSurveysCard";
import { OrderMaterialUsageCard } from "@/components/orders/OrderMaterialUsageCard";
import { OrderWarehouseExitsCard } from "@/components/orders/OrderWarehouseExitsCard";
import { PreventivoOrigineCommessa } from "@/components/orders/PreventivoOrigineCommessa";
import { OrderScheduleBadge } from "@/components/orders/OrderScheduleBadge";
import { OrderNotesDialog } from "@/components/orders/OrderNotesDialog";
import { OrderMeasureControl } from "@/components/orders/OrderMeasureControl";
import { useOrderVariations } from "@/hooks/useOrderVariations";
import { agreedContractValue, variantiApprovateDatate } from "@/lib/orders/contractValue";
import { EsposizioneCommessa } from "@/components/orders/EsposizioneCommessa";
import { AltroIncassiCommessa } from "@/components/orders/AltroIncassiCommessa";
import { PrevisioneCassaMateriali, haScenarioMateriali } from "@/components/orders/PrevisioneCassaMateriali";
import { OrderCommissions } from "@/components/orders/OrderCommissions";
import { IncassiMarginiCommessa, IvaRitenuteCommessa } from "@/components/orders/IncassiMarginiCommessa";
import { formatDateTime, formatCurrency } from "@/lib/formatters";
import { differenceInDays, parseISO, isBefore, startOfDay, format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { tariffePersonaleVisibili, consultazioneNegata, contoCommessaCompleto } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { useOrderAuthorization } from "@/hooks/useOrderAuthorization";
import { useOrderMoneyAuthorization } from "@/hooks/useOrderMoneyAuthorization";
import { OrderAuthorizedMoney } from "@/components/orders/OrderAuthorizedMoney";
import { orderStatusAction } from "@/lib/authorization/orderAccess";
import { changeAuthorizedOrderStatus, saveAuthorizedOrder } from "@/lib/authorization/orders";
import {OrderCustomerChange} from '@/components/orders/OrderCustomerChange';
import {useCompanyCustomers} from '@/hooks/useCompanyCustomers';
import {withMinimumOrderCustomer} from '@/lib/orders/minimumCustomerContext';
import { toast } from "sonner";
import { OperativitaMateriali } from "@/components/orders/OperativitaMateriali";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { QuoteCard } from "@/components/marketing/preventivi/ui/builderUI";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { OrderItem } from "@/components/orders/OrderItemsList";
import { OrderSerialsTrackingCard } from "@/components/orders/OrderSerialsTrackingCard";
import { PaymentType } from "@/components/orders/FinancialSummary";
import { SilvioAcquisti } from "@/components/orders/SilvioAcquisti";
import { AttivitaCommessa } from "@/components/orders/AttivitaCommessa";
import { LinkedAppointments } from "@/components/appointments/LinkedAppointments";
import { type OrderStatus, type Installment, deleteOrderCascading, commessaTrattenutaDaiDocumenti, buildInstallmentsFromLegacy } from "@/lib/orderUtils";
import { dataAttesaRata } from "@/lib/orders/rateEventi";
import { useFattureByOrdine } from "@/hooks/billing/useFatturaOrdineLink";
import { useTrasmissioneFatture } from "@/hooks/billing/useTrasmissioneFatture";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { OrderCommessaSummary } from "@/components/orders/OrderCommessaSummary";
const CommessaGeneraleDettaglio = lazy(() => import("@/components/orders/generali/CommessaGeneraleDettaglio").then(m => ({ default: m.CommessaGeneraleDettaglio })));
const ContrattoAIDialog = lazy(() => import("@/components/orders/ContrattoAIDialog").then(m => ({ default: m.ContrattoAIDialog })));
const FasiUfficio = lazy(() => import("@/components/orders/FasiUfficio").then(m => ({ default: m.FasiUfficio })));
const ProntezzaCommessa = lazy(() => import("@/components/orders/ProntezzaCommessa"));
const SchedaManutenzione = lazy(() => import("@/pages/azienda/ImpiantoDetail").then(m => ({ default: m.SchedaManutenzione })));
const SubappaltatoriCommessa = lazy(() => import("@/components/orders/SubappaltatoriCommessa").then(m => ({ default: m.SubappaltatoriCommessa })));
const OrdineRapportiniCampo = lazy(() => import("@/components/orders/OrdineRapportiniCampo").then(m => ({ default: m.OrdineRapportiniCampo })));
const RendicontiGiornalieri = lazy(() => import("@/components/orders/RendicontiGiornalieri").then(m => ({ default: m.RendicontiGiornalieri })));
const caricaMaterialiPerFase = () => import("@/components/orders/materiali/MaterialiPerFase");
const MaterialiPerFase = lazy(caricaMaterialiPerFase);
// Le viste di economia e cantiere si caricano quando si aprono (31/10/2026):
// prima erano tutte nel pacchetto del dettaglio, oltre 1 MB scaricato anche
// per guardare solo la panoramica.
const OrderWorkPhases = lazy(() => import("@/components/orders/OrderWorkPhases").then((m) => ({ default: m.OrderWorkPhases })));
const CronoprogrammaCommessa = lazy(() => import("@/components/orders/CronoprogrammaCommessa").then((m) => ({ default: m.CronoprogrammaCommessa })));
const OrdineSAL = lazy(() => import("@/components/orders/OrdineSAL").then((m) => ({ default: m.OrdineSAL })));
const OrderErrors = lazy(() => import("@/components/orders/OrderErrors").then((m) => ({ default: m.OrderErrors })));
const RendicontoAppalto = lazy(() => import("@/components/orders/RendicontoAppalto").then((m) => ({ default: m.RendicontoAppalto })));
const SicurezzaCommessa = lazy(() => import("@/components/sicurezza/SicurezzaCommessa").then((m) => ({ default: m.SicurezzaCommessa })));
const PianoMezziCantiere = lazy(() => import("@/components/mezzi/PianoMezziCantiere").then((m) => ({ default: m.PianoMezziCantiere })));
const IndirizzoCommessa = lazy(() => import("@/components/orders/CantiereLogistica").then((m) => ({ default: m.IndirizzoCommessa })));
const CantiereLogistica = lazy(() => import("@/components/orders/CantiereLogistica").then((m) => ({ default: m.CantiereLogistica })));
const TracciaCommessa = lazy(() => import("@/components/orders/TracciaCommessa"));
const PrevistoRealeCommessa = lazy(() => import("@/components/orders/PrevistoRealeCommessa").then((m) => ({ default: m.PrevistoRealeCommessa })));
const OrderEconomicsSummary = lazy(() => import("@/components/orders/OrderEconomicsSummary").then((m) => ({ default: m.OrderEconomicsSummary })));
const OrderAcceptanceReports = lazy(() => import("@/components/orders/OrderAcceptanceReports").then((m) => ({ default: m.OrderAcceptanceReports })));
const OreEPersone = lazy(() => import("@/components/orders/OreEPersone").then((m) => ({ default: m.OreEPersone })));
const OrePrevisteLavorazioni = lazy(() => import("@/components/orders/BudgetManodopera").then(m => ({ default: m.OrePrevisteLavorazioni })));
const OrderLaborEconomics = lazy(() => import("@/components/orders/OrderLaborEconomics").then((m) => ({ default: m.ManodoperaCommessa })));
const OrderDitteEconomics = lazy(() => import("@/components/orders/OrderLaborEconomics").then((m) => ({ default: m.OrderDitteEconomics })));
const OrderResourceStatistics = lazy(() => import("@/components/orders/OrderResourceStatistics").then((m) => ({ default: m.OrderResourceStatistics })));
const TimelineCantiere = lazy(() => import("@/components/orders/TimelineCantiere").then((m) => ({ default: m.TimelineCantiere })));
const GiornaleLavoriContenuto = lazy(() => import("@/pages/azienda/GiornaleLavori").then((m) => ({ default: m.GiornaleLavoriContenuto })));
const ProblemiApertiGiornale = lazy(() => import("@/components/orders/ProblemiApertiGiornale").then((m) => ({ default: m.ProblemiApertiGiornale })));
const vistaInCaricamento = (
  <div className="space-y-3" aria-busy="true">
    <Skeleton className="h-10 w-full" />
    <Skeleton className="h-40 w-full" />
  </div>
);
/** Alto quanto i numeri che sta per mostrare: quando arrivano, quello che c'è sotto non si sposta. */
const numeriInCaricamento = (suUnaRiga: boolean) => (
  <Skeleton aria-busy="true" className={suUnaRiga ? "h-[54px] w-full rounded-xl" : "h-[232px] w-full rounded-xl max-sm:h-[520px]"} />
);
import { OrderFinancialOverview } from "@/components/orders/OrderFinancialOverview";
import { subappaltiNonMaturati } from "@/lib/orders/numeriCommessa";
import { RiepilogoAppaltoCommessa } from "@/components/orders/RiepilogoAppaltoCommessa";
import { totaliCommessaAppalto, totaliDaSalClassici, type RigaPerTotali, type SalPerTotali } from "@/lib/appalto/rendiconto";
import { useConteggiCommessa } from "@/hooks/useConteggiCommessa";
import { useFinestraPigra } from "@/hooks/useFinestraPigra";
import { useAvanzamentoCommessa } from "@/hooks/useAvanzamentoCommessa";
import { OrderDetailNavigation } from "@/components/orders/OrderDetailNavigation";
import { SezioniDiario } from "@/components/orders/SezioniDiario";
import { OrderViewTransition } from "@/components/orders/OrderViewTransition";
import { useOrderDetailNavigation } from "@/hooks/useOrderDetailNavigation";
import { CantiereViewNav, VISTE_SOLO_SCHERMO_GRANDE } from "@/components/orders/CantiereViewNav";
import { OrderWorkspaceNav } from "@/components/orders/OrderWorkspaceNav";
import { OrderDisclosure } from "@/components/orders/OrderDisclosure";
import { mostraSalAlCliente, CANTIERE_VIEWS, ECONOMIA_VIEWS, MATERIALI_VIEWS, COSTI_VIEWS, isOrderDetailTab, type OrderDetailSection } from "@/lib/orders/detailNavigation";
import { mostraRendicontoAlCommittente } from "@/lib/orders/modalitaLavoro";
import { ModalitaLavoroCard } from "@/components/orders/ModalitaLavoroCard";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { OrderAssistenzaTab, OrderAssistenzaAlert } from "@/components/orders/OrderAssistenzaTab";
// ── New sub-components ──────────────────────────────────────────
import { DatiCommessaTelefono, OrdineDetailHeader } from "@/components/orders/OrdineDetailHeader";
import { StrisciaSilvioCommessa } from "@/components/silvio-commessa/StrisciaSilvioCommessa";
import { CompletaConSilvio } from "@/components/silvio-commessa/CompletaConSilvio";
import { PianoDiVoloCommessa } from "@/components/silvio-commessa/PianoDiVoloCommessa";
import { OrderStatusWorkflow } from "@/components/orders/OrderStatusWorkflow";
import { VerificaChiusuraCommessa } from "@/components/orders/VerificaChiusuraCommessa";
import { avvisoAlCliente, statoConclusivo } from "@/lib/orders/statoCommessa";
import { ritardoLavori } from "@/lib/orders/etichettePipeline";
import { OrderProcurementTools } from "@/components/orders/OrdineArticoli";
import { OrderAttachments } from "@/components/orders/OrderAttachments";
import { rateSal, ultimoSalConfermato, lordoSalConfermato } from "@/lib/orders/consuntivoCommessa";
import { totaliQuadro } from "@/lib/orders/quadroPagamenti";
import { QuadroPagamentiCommessa, UsciteCommessa, useQuadroPagamenti } from "@/components/orders/QuadroPagamentiCommessa";
import { OrdineEconomico } from "@/components/orders/OrdineEconomico";
import { MESSAGGIO_PERMESSI } from "@/lib/userErrorMessage";
import { OrdineCliente } from "@/components/orders/OrdineCliente";
import { CommessaInternaDialog } from "@/components/orders/CommessaInternaDialog";
import { SpesoSuPrevisto } from "@/components/orders/SpesoSuPrevisto";
import { useBudgetInterna } from "@/hooks/useCommessaInterna";
import { eInterna } from "@/lib/orders/commessaInterna";
import { OrdineTempistiche } from "@/components/orders/OrdineTempistiche";
import { InlineEditableDatesCard } from "@/components/orders/InlineEditableDatesCard";
import { OrdineAppaltatoreLavoroCard } from "@/components/orders/OrdineAppaltatoreLavoroCard";
import { RiquadroRiferimentiPa } from "@/components/orders/riferimentiPa/RiquadroRiferimentiPa";
import { OrdineFirma } from "@/components/orders/OrdineFirma";
import { OrdineNote } from "@/components/orders/OrdineNote";
import { LinkedPurchaseOrdersCard } from "@/components/orders/LinkedPurchaseOrdersCard";
import { ArrivoCommessaCard } from "@/components/ddt/ArrivoCommessaCard";
import { OrderRichiesteOfferta } from "@/components/orders/OrderRichiesteOfferta";
import { DocumentiInPopup } from "@/components/orders/DocumentiInPopup";
import { documentoDaPercorso } from "@/lib/orders/documentoPopup";
import { useConteggioRichiesteCommessa } from "@/hooks/useSupplierRfqs";
import { OrdineVariazione } from "@/components/orders/OrdineVariazione";
import { LavoriExtraPopup } from "@/components/orders/LavoriExtraPopup";
import { LavoroExtraDaPreventivo } from "@/components/orders/LavoroExtraDaPreventivo";
import { ImportaDaPreventivoCommessa } from "@/components/orders/ImportaDaPreventivoCommessa";
import { LeggiContrattoCommessa } from "@/components/orders/LeggiContrattoCommessa";

import { useOrdinePDF, type OrdinePDFProps } from "@/hooks/useOrdinePDF";
import { RiepilogoPdfDialog, type SceltaRiepilogo } from "@/components/orders/RiepilogoPdfDialog";
import { AffidaContrattoDaCommessa } from "@/components/orders/AffidaContrattoDialog";
import { OrderQuickActions } from "@/components/orders/OrderQuickActions";
import { OrderOperationalPanel } from "@/components/orders/OrderOperationalPanel";
import { OrderFilesDialog } from "@/components/orders/OrderFilesDialog";
import { AzioniSubito } from "@/components/orders/telefono/AzioniSubito";
import { TaskDialog } from "@/components/tasks/TaskDialog";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { useVertical } from "@/hooks/useVertical";
import { getOrderPlaybook, PLAYBOOK_LABELS, applyPlaybookToOrder, flussoDaApplicare } from "@/lib/orderPlaybook";


import { AvvisoDalCantiere, DaApprovareAvviso, DaApprovareCommessa } from "@/components/orders/DaApprovareCommessa";
import { AvvisoCommessa, VoceAvviso } from "@/components/orders/AvvisoCommessa";
import { AzioneRiga, RigaScheda } from "@/components/orders/RigaScheda";
import { CollaudiDalCantiere } from "@/components/orders/CollaudiDalCantiere";
import { conIncassiUnita, incassiDellaCommessa, nettoUnitaInLordo } from "@/lib/orders/incassiCommessa";
import { riepilogoFattureCommessa } from "@/lib/orders/fattureCommessa";
import { caricaImportiFinanziari } from '@/lib/orders/importiFinanziari';
import { costoMaterialiIvato } from "@/lib/orders/cassaMateriali";
import { OrderBolleDdtCard, OrderFattureFornitoriCard, useBolleCommessa, useFattureFornitoriCommessa } from "@/components/orders/OrderDocumentiFornitore";
import { OrderCostiCommessaCard } from "@/components/orders/OrderCostiCommessa";

import { OrdineFotoCantiere } from "@/components/campo/OrdineFotoCantiere";
import { WhatsAppActivityFeed } from "@/components/whatsapp/WhatsAppActivityFeed";
import { CreaFatturaDialog } from "@/components/orders/CreaFatturaDialog";
import { FatturazioneSpentaDialog } from "@/components/orders/FatturazioneSpentaDialog";
import { EditorFatturaCommessa } from "@/components/orders/EditorFatturaCommessa";
import { CantiereDaOrganizzare } from "@/components/orders/CantiereDaOrganizzare";
import type { ControlloAvvio } from "@/lib/orders/nuovaCommessa";
import { CreaDDTDialog } from "@/components/orders/CreaDDTDialog";
import { OrderUsciteCard } from "@/components/orders/OrderUsciteCard";
import { CreaProformaDialog } from "@/components/orders/CreaProformaDialog";
import { CreaNotaCreditoDialog } from "@/components/orders/CreaNotaCreditoDialog";
import { downloadNativePDF } from "@/lib/fatturazione/generatePDF";

import { useIsMobile } from "@/hooks/use-mobile";
import { consumiInProva } from "@/lib/orders/consumoAcquisto";
import { useFotografiaConto } from "@/hooks/useFotografiaConto";
import { useLetturaConto } from "@/hooks/useLetturaConto";
import { useCommessaCampoSync } from "@/hooks/useCommessaCampoSync";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
// ── Giornale Tab Content ─────────────────────────────────────────

// ── Order Alert logic ────────────────────────────────────────────

interface OrderAlert {
  type: 'urgent' | 'warning' | 'info';
  title: string;
  description: string;
  icon: React.ReactNode;
  /** true = alert rata scaduta: mostra il bottone "Sollecita ora" (apre il
   *  sollecito precompilato di OrderQuickActions via sollecitoRef). */
  sollecitabile?: boolean;
  section?: OrderDetailSection;
}

function parseValidOrderDate(value: string | null): Date | null {
  if (!value) return null;
  const parsed = parseISO(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getOrderAlerts(
  t: ReturnType<typeof useT>,
  order: { expected_date: string | null; warehouse_arrival_date: string | null },
  items: { name: string; status: string }[],
  installments: { label: string; amount: number; is_paid: boolean; expected_date?: string | null }[] = []
): OrderAlert[] {
  const alerts: OrderAlert[] = [];
  const today = startOfDay(new Date());

  // "Prossima azione" incassi: la rata scaduta (urgente) o il prossimo
  // incasso atteso — così la cosa più importante si legge in testata senza
  // scendere fino al tab Finanza.
  const nonPagateConData = installments
    .filter(i => !i.is_paid && i.amount > 0 && i.expected_date)
    .sort((a, b) => (a.expected_date! < b.expected_date! ? -1 : 1));
  if (nonPagateConData.length > 0) {
    const prossima = nonPagateConData[0];
    const dataRata = parseValidOrderDate(prossima.expected_date!);
    if (dataRata) {
      const giorni = differenceInDays(startOfDay(dataRata), today);
      if (giorni < 0) {
        alerts.push({
          type: 'urgent',
          title: t(Math.abs(giorni) === 1 ? "Rata scaduta da {n} giorno" : "Rata scaduta da {n} giorni", { n: Math.abs(giorni) }),
          description: t("{rata} di {importo} era previsto il {data} — sollecita l'incasso.", { rata: prossima.label, importo: formatCurrency(prossima.amount), data: format(dataRata, "dd/MM/yyyy") }),
          icon: <AlertTriangle className="h-4 w-4" />,
          sollecitabile: true,
          section: "section-pagamenti",
        });
      } else if (giorni <= 14) {
        alerts.push({
          type: 'info',
          title: giorni === 0 ? t("Incasso previsto oggi") : t(giorni === 1 ? "Prossimo incasso tra {n} giorno" : "Prossimo incasso tra {n} giorni", { n: giorni }),
          section: "section-pagamenti",
          description: t("{rata} di {importo} previsto il {data}.", { rata: prossima.label, importo: formatCurrency(prossima.amount), data: format(dataRata, "dd/MM/yyyy") }),
          icon: <AlertCircle className="h-4 w-4" />,
        });
      }
    }
  }

  const itemsDaOrdinare = items.filter(i => i.status === 'da_ordinare');
  const itemsOrdinati = items.filter(i => i.status === 'ordinato');
  const itemsNonPronti = items.filter(i => i.status === 'da_ordinare' || i.status === 'ordinato');

  if (order.expected_date && itemsNonPronti.length > 0) {
    const parsedExpectedDate = parseValidOrderDate(order.expected_date);
    if (parsedExpectedDate) {
      const expectedDate = startOfDay(parsedExpectedDate);
      const daysUntilPosa = differenceInDays(expectedDate, today);
      if (daysUntilPosa <= 7) {
        const itemNames = itemsNonPronti.slice(0, 3).map(i => i.name).join(', ');
        const nonPronti = itemsNonPronti.length;
        alerts.push({
          type: 'urgent',
          title: daysUntilPosa <= 0 ? t("Posa scaduta!") : daysUntilPosa === 1 ? t("Posa prevista domani!") : t("Posa prevista tra {n} giorni", { n: daysUntilPosa }),
          description: nonPronti > 3
            ? t("{n} articoli non ancora pronti: {nomi} e altri {altri}", { n: nonPronti, nomi: itemNames, altri: nonPronti - 3 })
            : nonPronti > 1
              ? t("{n} articoli non ancora pronti: {nomi}", { n: nonPronti, nomi: itemNames })
              : t("{n} articolo non ancora pronto: {nomi}", { n: nonPronti, nomi: itemNames }),
          icon: <AlertTriangle className="h-4 w-4" />,
        });
      }
    }
  }

  if (order.warehouse_arrival_date && itemsOrdinati.length > 0) {
    const parsedArrivalDate = parseValidOrderDate(order.warehouse_arrival_date);
    if (parsedArrivalDate) {
      const arrivalDate = startOfDay(parsedArrivalDate);
      if (isBefore(arrivalDate, today)) {
        alerts.push({
          type: 'warning',
          title: t("Merce in ritardo"),
          description: t(itemsOrdinati.length > 1 ? "{n} articoli dovrebbero essere già arrivati in magazzino" : "{n} articolo dovrebbe essere già arrivato in magazzino", { n: itemsOrdinati.length }),
          icon: <AlertCircle className="h-4 w-4" />,
        });
      }
    }
  }

  if (itemsDaOrdinare.length > 0 && alerts.length === 0) {
    const itemNames = itemsDaOrdinare.slice(0, 3).map(i => i.name).join(', ');
    alerts.push({
      type: 'info',
      title: t(itemsDaOrdinare.length > 1 ? "{n} articoli da ordinare" : "{n} articolo da ordinare", { n: itemsDaOrdinare.length }),
      description: itemsDaOrdinare.length > 3 ? t("{nomi} e altri {altri}", { nomi: itemNames, altri: itemsDaOrdinare.length - 3 }) : itemNames,
      icon: <Package className="h-4 w-4" />,
    });
  }

  return alerts;
}

// ── Types ────────────────────────────────────────────────────────

interface OrderDetail extends Pick<Tables<"orders">, "status" | "percentuale_avanzamento" | "quote_number" | "customer_id" | "assigned_to" | "company_id"> {
  deleted_at?: string | null;
  id: string;
  order_code: string | null;
  description: string;
  total_amount: number;
  client_name?: string | null;
  client_email?: string | null;
  client_phone?: string | null;
  client_address?: string | null;
  indirizzo_lavori?: string | null;
  deposit_amount: number;
  deposit_2_amount: number;
  financing_amount: number;
  payment_type: string;
  balance_amount: number;
  expected_date: string | null;
  created_at: string;
  updated_at: string;
  current_status_id: string | null;
  tipo_lavoro?: string | null;
  version?: number;
  internal_notes: string | null;
  vat_rate: number;
  warehouse_arrival_date: string | null;
  work_start_date: string | null;
  work_end_date: string | null;
  /** Stato di evasione: «completed» chiude il cantiere anche con l'avanzamento sotto il 100%. */
  fulfillment_status?: string | null;
  work_start_time?: string | null;
  work_end_time?: string | null;
  /** Preventivo da cui nasce la commessa: la sua firma è la data del contratto. */
  quote_id?: string | null;
  /** Come si misura e si fattura: decide quali documenti l'app propone (SAL, rendiconto). */
  modalita_lavoro?: string | null;
  // ── Modulo Appaltatori (default: order_type='cliente') ─────────────
  order_type: "cliente" | "appaltatore_lavoro" | "interna" | null;
  work_address: string | null;
  work_description: string | null;
  materials_location: string | null;
  /** Fase 2 del modulo: come viene pagato l'appalto e con quale contratto. */
  valorizzazione?: "a_corpo" | "a_misura" | null;
  appalto_contratto_id?: string | null;
  tetto_importo?: number | null;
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
  customer: {
    id: string;
    business_name?: string | null;
    first_name: string;
    last_name: string;
    email: string;
    phone: string | null;
    address: string | null;
  } | null;
}

interface StatusHistoryEntry {
  id: string;
  status_id: string;
  changed_at: string;
  changed_by: string;
  status: { name: string; color: string };
}

interface OrderDocumentSummary {
  id: string;
  file_name: string;
  file_url: string;
  file_type: string;
  file_size: number;
  visible_to_customer: boolean;
  created_at: string;
  thumb_path?: string | null;
}

interface LinkedFiscalDocument {
  origine?:"nativa"|"importata";
  importo_pagato?:number;
  importo_associato?:number|null;
  stornato?:number;
  id: string;
  numero: string;
  data_emissione: string;
  stato: string;
  tipo: string;
  totale_da_pagare: number;
}

// ── Inner Component ───────────────────────────────────────────────

function OrderDetailInner() {
  const isMobile = useIsMobile();
  const { id } = useParams<{ id: string }>();
  const propostaMappa = (useLocation().state as { propostaMappa?: PropostaCommessaMappa } | null)?.propostaMappa;
  const navigate = useNavigate();
  const t = useT();
  const { user, effectiveCompany, role, viewAsRole, viewAsUserId } = useAuth();
  const nativePermissions = usePermissions();
  const moneyAccess = useOrderMoneyAuthorization();
  const permissions = useMemo(() => moneyAccess.scoped
    ? { ...nativePermissions, canViewOrderAmounts: nativePermissions.canViewOrderAmounts && moneyAccess.full }
    : nativePermissions, [moneyAccess.scoped, moneyAccess.full, nativePermissions]);
  const orderAccess = useOrderAuthorization();
  const { spenta } = useSezioniSpente();

  // Solo la selezione della scheda corrente, anche quando il conto viene rimontato
  // durante la verifica delle fonti. Nessun importo o bozza oltre la vita della pagina.
  const aperturaConto = useMemo(() => ({
    chiave: JSON.stringify([effectiveCompany?.id, user?.id, id]),
    voci: new Set<string>(),
  }), [effectiveCompany?.id, user?.id, id]);
  const puoScrivereRate = (!!permissions.canEditOrders || !!permissions.canManagePayments) && !permissions.solaLettura;
  // Dalla scheda committente: un preventivo accettato da trasformare in lavoro extra su questa commessa.
  const [parametriUrl, setParametriUrl] = useSearchParams();
  const lavoroExtraDa = parametriUrl.get("lavoro_extra_da");
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  // Le letture più frequenti della scheda arrivano in una richiesta sola e vanno
  // nella memoria sotto le chiavi dei componenti (vedi lib/orders/schedaCommessa).
  // Finché non arriva, le letture della pagina aspettano; se non riesce, ognuna
  // legge da sola come prima.
  // Le schede miste includono il costo della manodopera anche per chi entra da Margini.
  const costiNegati = consultazioneNegata(permissions, "can_view_costs.2");
  const riepilogoNegato = costiNegati || consultazioneNegata(permissions, "can_view_costs.3");
  const conEconomia = permissions.canViewMargins;
  const conTicket = permissions.canViewTickets;
  const ambitoEconomico = JSON.stringify([companyId, user?.id, role, viewAsRole, viewAsUserId,
    permissions.actionPermissionsRevision, permissions.canViewCosts, permissions.canViewOrderAmounts,
    permissions.canViewMargins, permissions.canViewWarehouse, permissions.canViewBilling, riepilogoNegato,
    permissions.canViewOrderPayables, permissions.canViewOrderPaymentStatus, permissions.canManagePurchasing,
    contoCommessaCompleto(permissions)]);
  const schedaAbilitata = !!id && !!user && !!companyId && !permissions.isLoading;
  const scheda = useQuery({
    queryKey: ["scheda-commessa", id, companyId, conEconomia, conTicket, user?.id, ambitoEconomico],
    enabled: schedaAbilitata,
    retry: false,
    staleTime: 60_000,
    // Tolta appena si esce: a ogni apertura una lettura nuova riempie di nuovo i pezzi.
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("scheda_commessa" as never, {
        p_order_id: id, p_company_id: companyId, p_con_economia: conEconomia, p_con_ticket: conTicket,
      } as never).abortSignal(signal);
      signal.throwIfAborted();
      if (error) throw error;
      const letta = data as unknown as SchedaCommessa | null;
      if (letta) seminaSchedaCommessa(queryClient, letta, { id: id!, companyId: companyId!, ambitoEconomico });
      return letta ? true : false;
    },
  });
  const schedaPronta = !!id && !!companyId && (scheda.isSuccess || scheda.isError);
  // Quello che si vede solo dentro una scheda o una finestra si legge quando serve: quando si apre, o appena il
  // puntatore arriva sul suo pulsante. Aprendo la commessa si legge quello che si vede (24/12/2026).
  const [inArrivo, setInArrivo] = useState<ReadonlySet<string>>(() => new Set());
  const inAnticipo = (cosa: string) => setInArrivo(prima => prima.has(cosa) ? prima : new Set(prima).add(cosa));
  // Materiali è la scheda più pesante: si comincia a leggerla quando il puntatore ci arriva sopra.
  const anticipaScheda = (tab: string) => {
    inAnticipo(tab);
    if (tab !== "articoli" || !schedaPronta) return;
    caricaMaterialiPerFase().catch((): void => undefined);
    void queryClient.prefetchQuery(letturaMaterialiPerFase(companyId, id));
  };
  const contractLink = useOrderContractLink(schedaPronta ? id : undefined);
  const manutenzioniAccese = useImpostazioniCommesseGenerali().modelli.includes("manutenzione");
  const generaleDi = useGeneraleDellaCommessa(schedaPronta ? id : undefined);
  const inManutenzioni = generaleDi.data?.modello === "manutenzione";
  // La scheda ha le stesse porte della sua rotta in Assistenza: permesso «Manutenzioni» e funzione attiva.
  const schedaManutenzione = useSchedaDellaCommessa(id, inManutenzioni && !!permissions.canViewManutenzione);
  // Commessa di un'unità in vendita: caparre, acconti e saldi registrati sull'unità contano come incassato.
  const incassiUnita = useIncassiUnita(id);
  const isNativeBilling = (effectiveCompany as { billing_mode?: string } | null | undefined)?.billing_mode === "native";
  // Fattura, proforma, DDT e note di credito dal sistema: lo stesso stato in testata e nella sezione (15/11/2026).
  const documentiBloccati = !isNativeBilling || permissions.solaLettura;
  const motivoDocumentiBloccati = permissions.solaLettura ? t("Accesso in sola lettura") : t("Per creare fatture, proforma, bolla e note di credito dal sistema attiva la fatturazione nativa in Impostazioni > Fatturazione.");

  const { getPDFBlob, isGenerating: isGeneratingPDF } = useOrdinePDF();
  const [riepilogoAperto, setRiepilogoAperto] = useState(false);
  // true mentre carichiamo on-demand i dati ricchi del PDF (vedi handleDownloadPDF)
  const [pdfPreparing, setPdfPreparing] = useState(false);
  const [opsOpen, setOpsOpen] = useState(false);
  const [pianoOre, setPianoOre] = useState<string | null>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const [dateDialogOpen, setDateDialogOpen] = useState(false);
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [affidaDitteOpen, setAffidaDitteOpen] = useState(false);
  const [applyingPlaybook, setApplyingPlaybook] = useState(false);
  const { vertical } = useVertical();

  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [rendicontoDaAprire, setRendicontoDaAprire] = useState<string | null>(null);
  const [editedNotes, setEditedNotes] = useState("");
  const [duplicateDialogOpen, setDuplicateDialogOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [firmaOpen, setFirmaOpen] = useState(false);
  const [creaFatturaOpen, setCreaFatturaOpen] = useState(false);
  // La rata da cui si è cliccato «Crea fattura»; null = la prima ancora da fatturare.
  const [rataDaFatturare, setRataDaFatturare] = useState<string | null>(null);
  // Il SAL da cui si è premuto «Crea fattura» (22/12/2026): la finestra si apre già su quel verbale.
  const [salDaFatturare, setSalDaFatturare] = useState<string | null>(null);
  const [fatturazioneSpenta, setFatturazioneSpenta] = useState(false);
  // Le finestre del menu «Importa» delle varianti: da un preventivo accettato, o dal contratto letto con l'AI.
  const [importaVariante, setImportaVariante] = useState<"preventivo" | "contratto" | null>(null);
  const [fatturaInEditor, setFatturaInEditor] = useState<string | null>(null);
  const chiudiEditorFattura = useCallback(() => setFatturaInEditor(null), []);
  const [creaDDTOpen, setCreaDDTOpen] = useState(false);
  const [creaProformaOpen, setCreaProformaOpen] = useState(false);
  const [creaNotaCreditoOpen, setCreaNotaCreditoOpen] = useState(false);
  const [statusChangeDialog, setStatusChangeDialog] = useState<{
    open: boolean; targetStatusId: string | null; targetStatusName: string;
  }>({ open: false, targetStatusId: null, targetStatusName: "" });

  // Fetch order details
  const { data: storedOrder, isLoading: orderLoading } = useQuery({
    queryKey: [...queryKeys.orders.detail(id), effectiveCompany?.id, user?.id],
    queryFn: async ({ signal }) => {
      if (!effectiveCompany?.id) throw new Error("Azienda non trovata");
      const { data, error } = await supabase
        .from("orders")
        .select(`*, customer:profiles!orders_customer_id_fkey(id, first_name, last_name, business_name, email, phone, address)`)
        .eq("id", id!)
        .eq("company_id", effectiveCompany.id)
        .setHeader("x-azienda-scheda", effectiveCompany.id)
        .abortSignal(signal)
        .single();
      if (error) throw error;
      return data as OrderDetail;
    },
    enabled: !!id && !!user && !!effectiveCompany?.id,
    staleTime: 120_000,
    gcTime: 10 * 60 * 1000,
  });

  // The minimum customer right does not open the CRM profile. Reuse its
  // minimum picker for the CURRENT link when that embed is unavailable.
  // Inherited sessions make no additional request. Do not send to an old
  // quote snapshot after a customer change.
  const needsMinimumCustomer=orderAccess.scoped && !!storedOrder?.customer_id && !storedOrder?.customer;
  const minimumCustomers=useCompanyCustomers(effectiveCompany?.id,needsMinimumCustomer);
  const order=useMemo(()=>withMinimumOrderCustomer(storedOrder,needsMinimumCustomer,minimumCustomers.data),[storedOrder,needsMinimumCustomer,minimumCustomers.data]);

  // I crediti delle commesse a misura: sulle altre il conto viene dalle rate, e questa lettura non serviva a niente.
  const importiFinanziari=useQuery({queryKey:['commessa-importi-finanziari',companyId,id],enabled:!!companyId && !!id && permissions.canViewOrderAmounts && order?.order_type==='appaltatore_lavoro' && order.valorizzazione==='a_misura',
    queryFn:async()=>(await caricaImportiFinanziari(companyId!,[{id:id!}]))[0],staleTime:30000});

  const usaFoto = !!order && !!user && !riepilogoNegato && permissions.canViewMargins && permissions.canViewCosts &&
    permissions.canViewOrderAmounts && !permissions.isLoading && !permissions.loadError && !permissions.actionPolicyInvalid;
  const foto = useFotografiaConto(id, companyId, ambitoEconomico, usaFoto);
  const letturaConto = { ambitoEconomico, foto, ...useLetturaConto(!riepilogoNegato && permissions.canViewMargins && permissions.canViewCosts ? id : undefined, companyId) };
  useCommessaCampoSync(id, companyId, !!order && !!user);

  /**
   * Il «Rendiconto» esiste solo sulle commesse in appalto: sulle altre non
   * avrebbe niente da mostrare, e una vista vuota è peggio di una vista in meno.
   */
  const inAppalto = order?.order_type === "appaltatore_lavoro";
  /** Lavoro dell'azienda per sé: costi, ore e materiali sì; cliente, prezzo, fatture e incassi no. */
  const interna = eInterna(order);
  const budgetInterna = useBudgetInterna(id, interna && !!permissions.canViewCosts);
  const modificaInterna = parametriUrl.get("modifica-interna") === "1";
  const apriModificaInterna = (aperta: boolean) => setParametriUrl((p) => { const n = new URLSearchParams(p); if (aperta) n.set("modifica-interna", "1"); else n.delete("modifica-interna"); return n; }, { replace: true });

  /**
   * I conti del cantiere in appalto per l'intestazione. Query sua, leggera
   * (cinque colonne), e solo quando serve: sulle commesse normali non parte.
   */
  const righeAppalto = useQuery({
    /* Sotto la stessa radice del rendiconto: l'invalidazione di React Query
       e' per prefisso, cosi' aggiungere o confermare una riga aggiorna anche
       l'intestazione, senza che il rendiconto debba conoscerla. */
    queryKey: ["appalto-rendiconto", id, "riepilogo-commessa", companyId, permissions.canViewCosts, permissions.canViewMargins],
    enabled: !!id && !!companyId && inAppalto && permissions.canViewOrderAmounts,
    queryFn: async () => {
      const campi = ["importo", "stato", "extra_contratto", "appalto_sal(stato)"];
      if (permissions.canViewCosts) campi.push("costo_interno");
      if (permissions.canViewCosts && permissions.canViewMargins) campi.push("margine");
      type RigaConSal = RigaPerTotali & { appalto_sal?: { stato?: string | null } | null };
      const data = await leggiTutteLeRighe((da, a, opzioniPagina) => supabase
        .from("appalto_rendiconto_righe")
        .select(campi.join(","), opzioniPagina)
        .eq("order_id", id!).eq("company_id", companyId!)
        .order("id").range(da, a).overrideTypes<RigaConSal[], { merge: false }>());
      /* Lo stato del rendiconto arriva annidato: lo appiattiamo qui, cosi' i
         conti restano una funzione pura che si prova senza PostgREST. */
      return data
        .map((r) => ({ ...r, costo_interno: r.costo_interno ?? null, margine: r.margine ?? null, sal_stato: r.appalto_sal?.stato ?? null }));
    },
  });
  /* Una commessa in appalto può andare avanti coi SAL classici invece che coi rendiconti
     (08/12/2026): senza righe l'intestazione diceva «Rendicontato 0 €» con i SAL emessi. */
  const salAppalto = useQuery({
    queryKey: ["appalto-rendiconto", id, "sal-classici", companyId],
    enabled: !!id && !!companyId && inAppalto && permissions.canViewOrderAmounts && righeAppalto.isSuccess && righeAppalto.data.length === 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sal_records_visibili")
        .select("stato, importo_totale, numero_sal")
        .eq("order_id", id!);
      if (error) throw error;
      return (data ?? []) as SalPerTotali[];
    },
  });
  const totaliAppalto = useMemo(
    () => (righeAppalto.data?.length ?? 0) === 0 && (salAppalto.data?.length ?? 0) > 0
      ? totaliDaSalClassici(salAppalto.data!)
      : totaliCommessaAppalto(righeAppalto.data ?? []),
    [righeAppalto.data, salAppalto.data],
  );


  /**
   * Il nome del contratto d'appalto. Query a parte invece di un join nel
   * `select("*")`: `appalto_contratti` non e' nei tipi generati e la stringa di
   * select tipizzata si rifiuterebbe.
   */
  const contrattoAppalto = useQuery({
    queryKey: ["appalto-contratto-commessa", order?.appalto_contratto_id],
    enabled: !!order?.appalto_contratto_id,
    staleTime: 10 * 60 * 1000,
    queryFn: async (): Promise<{ nome: string; modo_fatturazione: "per_commessa" | "mensile_cumulativa" } | null> => {
      const { data, error } = await supabase
        .from("appalto_contratti")
        .select("nome, modo_fatturazione")
        .eq("id", order!.appalto_contratto_id)
        .maybeSingle();
      if (error) throw error;
      return (data as { nome: string; modo_fatturazione: "per_commessa" | "mensile_cumulativa" } | null) ?? null;
    },
  });
  const variationsEnabled = permissions.canViewOrderAmounts || permissions.canViewMargins;
  const variations = useOrderVariations(id, effectiveCompany?.id, variationsEnabled && schedaPronta);
  // Solo se le varianti non sono mai arrivate (18/12/2026): una rilettura fallita dopo un salvataggio
  // sostituiva tutta la commessa con l'avviso e chiudeva il pop-up in cui si stava lavorando.
  const varianteNonLetta = variations.isError && !variations.data;
  // The page stays on its loading/error shell until variants are resolved too.
  const { activeTab, activeCantiereView, sezioneDiario: sezioneRichiesta, activeEconomiaView, activeMaterialiView, activeCostiView, navigateTo } = useOrderDetailNavigation(
    !!order?.id && !orderLoading && !(variationsEnabled && (variations.isPending || varianteNonLetta)),
  );
  const schedaServe = (tab: string) => activeTab === tab || inArrivo.has(tab);
  // Numeri accanto alle sotto-schede (Diario 16, Collaudo 1, Ordini d'acquisto 3…): una sola richiesta, e solo
  // quando si va in Cantiere o in Materiali, dove si vedono.
  const { data: conteggiViste } = useConteggiCommessa(id, companyId, !!order && (schedaServe("cantiere") || schedaServe("articoli")));
  const { data: conteggioOfferte } = useConteggioRichiesteCommessa(id, companyId, activeTab === "articoli");
  const { data: bolleCommessa } = useBolleCommessa(id ?? "", activeTab === "articoli");
  const { data: fattureCommessa } = useFattureFornitoriCommessa(id ?? "", activeTab === "costi" && !!permissions.canViewCosts);
  // Keep any desktop-only view fallback; Cronoprogramma also has a mobile agenda.
  // Il giornale ha il suo permesso e il suo piano, come la pagina generale. Mentre il piano si
  // sta ancora leggendo la vista resta: i dati li protegge comunque il database.
  const accessoCantieriAvanzati = useFeatureAccess("cantieri_avanzati");
  const vedeGiornale = permissions.canViewGiornaleLavori && (accessoCantieriAvanzati.isLoading || accessoCantieriAvanzati.isEnabled || accessoCantieriAvanzati.isPreview);
  const sezioneDiario = sezioneRichiesta === "giornale" && !vedeGiornale ? "rapportini" : sezioneRichiesta;
  const vistaCantiere = (isMobile && VISTE_SOLO_SCHERMO_GRANDE.has(activeCantiereView)) ? "lavorazioni" : activeCantiereView;
  // Senza «Venduto e importi» il contratto arriva vuoto: sommarci le sole varianti approvate dava un totale inventato
  // (rata scaduta in Panoramica, contratto nelle varianti e in «Crea fattura»).
  const agreedAmount = permissions.canViewOrderAmounts ? agreedContractValue(order?.total_amount ?? 0, variations.data ?? []) : 0;
  const variantiDatate = useMemo(() => variantiApprovateDatate(variations.data ?? []), [variations.data]);

  // Fetch order installments from DB
  const { data: dbInstallments = [], isPending: rateInLettura, isError: installmentsError, isLoadingError: rateNonLette, refetch: rileggiRate } = useQuery({
    queryKey: [...queryKeys.orders.installments(id), "quote-v1"],
    queryFn: async () => {
      // Con la fattura interna della rata: numero e stato, per mostrarla.
      const { data, error } = await supabase
        .from("order_installments" as never)
        .select("*, documento_quota_lorda, documento_quota_offset, fattura:documenti_fiscali(id, numero, stato, importo_pagato)")
        .eq("order_id", id!)
        .order("position");
      if (error) throw error;
      const rate = (data || []) as unknown as (Installment & { id: string })[];
      if (!rate.some(r => r.documento_quota_lorda != null)) return rate;
      const quote = await supabase.rpc('rate_fattura_quote' as never, {p_order_id:id!} as never);
      if (quote.error) throw quote.error;
      return applicaQuoteAlleRate(rate,(quote.data ?? []) as unknown as QuotaFatturaRata[]);
    },
    enabled: !!id && !!user && !!order?.id && schedaPronta,
    staleTime: 120_000,
    gcTime: 10 * 60 * 1000,
  });

  // A misura gli incassi sono i crediti, non le rate: finché non sono arrivati i numeri sono in arrivo, non zero.
  const installmentsPending = rateInLettura || importiFinanziari.isLoading;
  // Una lettura fallita non è «nessuna rata»: SAL e fatture aspettano, invece di ripiegare sugli importi vecchi dell'ordine.
  const statoRate = rateNonLette ? "errore" : installmentsPending ? "in_caricamento" : "pronto";

  // «SAL al cliente» solo dove serve (15/11/2026): vedi mostraSalAlCliente.
  const salDellaCommessa = useQuery({
    queryKey: ["sal-presenza", id, companyId, permissions.canViewOrderAmounts],
    enabled: !!id && !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const qui = await supabase.from("sal_records").select("id, installment_id", { count: "exact", head: !permissions.canViewOrderAmounts }).eq("company_id", companyId!).eq("order_id", id!);
      // Se non si legge, la vista resta: meglio una vista in più che un SAL che non si trova.
      if (qui.error) return { qui: 1, azienda: true, pubblico: false };
      const legami = qui.count === qui.data?.length ? qui.data : null;
      // Con un SAL la vista c'è di sicuro: le altre due domande servono solo quando qui non ce ne sono.
      if ((qui.count ?? 0) > 0) return { legami, qui: qui.count ?? 0, azienda: true, pubblico: false };
      const [azienda, pubblico] = await Promise.all([
        supabase.from("sal_records").select("id").eq("company_id", companyId!).limit(1),
        supabase.from("computo_uploads").select("id").eq("order_id", id!).eq("lavoro_pubblico", true).limit(1),
      ]);
      if (azienda.error) return { qui: 1, azienda: true, pubblico: false };
      return { legami, qui: 0, azienda: (azienda.data ?? []).length > 0, pubblico: !pubblico.error && (pubblico.data ?? []).length > 0 };
    },
  });
  const [contoAperto, setContoAperto] = useState<string | null>(null);
  const visteEconomiche = useMemo(
    () => ECONOMIA_VIEWS.filter(v => {
      // Dal 28/11/2026 è `orders.modalita_lavoro` a dire quali documenti si propongono; finché una
      // commessa resta al valore di partenza vale la regola di prima (il rendiconto solo in appalto).
      if (v.value === "rendiconto") return mostraRendicontoAlCommittente({ modalita: order?.modalita_lavoro, inAppalto });
      if (v.value === "sal") return mostraSalAlCliente({
        salEsistenti: salDellaCommessa.data?.qui ?? 1,
        modalita: order?.modalita_lavoro,
        inAppalto,
        figliaDiGenerale: !!(order as { commessa_generale_id?: string | null } | undefined)?.commessa_generale_id,
        rate: dbInstallments,
        aziendaUsaSal: salDellaCommessa.data?.azienda ?? true,
        lavoroPubblico: salDellaCommessa.data?.pubblico ?? false,
      });
      return true;
    }),
    [inAppalto, salDellaCommessa.data, order, dbInstallments],
  );

  // Build installments for display
  const displayInstallments: Installment[] = useMemo(() => {
    if (dbInstallments.length > 0) {
      return dbInstallments.map(i => ({
        id: i.id,
        position: i.position,
        label: i.label,
        type: i.type as Installment['type'],
        amount: i.amount,
        is_paid: i.is_paid,
        paid_date: i.paid_date,
        expected_date: i.expected_date,
        trigger_evento: i.trigger_evento,
        trigger_status_id: i.trigger_status_id,
        trigger_numero: i.trigger_numero,
        giorni_preavviso: i.giorni_preavviso,
        // Termine, soglia, fase e «a misura» (15/11/2026): senza, cambiare una rata dalla scheda li azzerava a tutte.
        trigger_soglia: i.trigger_soglia ?? null,
        trigger_fase: i.trigger_fase ?? null,
        termine_giorni: i.termine_giorni ?? null,
        termine_fine_mese: i.termine_fine_mese ?? null,
        importo_da_misurare: i.importo_da_misurare ?? null,
        documento_fiscale_id: i.documento_fiscale_id ?? null,
        invoice_id: i.invoice_id ?? null,
        documento_quota_lorda: i.documento_quota_lorda,
        documento_quota_offset: i.documento_quota_offset,
        quota_fattura_esigibile: i.quota_fattura_esigibile,
        quota_fattura_residua: i.quota_fattura_residua,
        quota_fattura_non_esigibile: i.quota_fattura_non_esigibile,
        fattura: i.fattura ?? null,
      }));
    }
    // Il piano di ripiego nasce dagli importi dell'ordine: a chi non li vede darebbe un «Saldo 0,00 €» che non esiste.
    if (!order || !permissions.canViewOrderAmounts) return [];
    return buildInstallmentsFromLegacy(order);
  }, [dbInstallments, order, permissions.canViewOrderAmounts]);

  // Gli allegati degli articoli si vedono in Materiali e nella finestra «Documenti».
  const { orderItems, orderItemsPending, orderItemsError, attachments, refetchAttachments, allegatiInCaricamento } =
    useDatiArticoliCommessa(id, !!user && !!order?.id && schedaPronta, schedaServe("articoli") || filesOpen || inArrivo.has("documenti"));

  const archivioPipeline = usePipelineLocali(effectiveCompany?.id ?? "");
  const fasePipelineId = id ? archivioPipeline.fasiPerCommessa[id] : undefined;
  const pipelineCommessa = archivioPipeline.pipeline.find(p => p.fasi.some(f => f.id === fasePipelineId));
  const nomePipelineCommessa = archivioPipeline.caricamento ? t("Caricamento pipeline…")
    : archivioPipeline.errore || archivioPipeline.aggiornamentoFallito ? t("Pipeline da verificare")
    : pipelineCommessa?.nome ?? (fasePipelineId ? t("Pipeline non disponibile")
    : mostraPipelinePrincipale(effectiveCompany?.id) ? t("Principale") : t("Senza pipeline"));
  const fasePipelineCommessa = pipelineCommessa?.fasi.find(f => f.id === fasePipelineId)?.name;

  // Fetch order statuses
  const { data: statuses = [] } = useQuery({
    queryKey: queryKeys.orders.statuses(effectiveCompany?.id),
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];
      const { data, error } = await supabase
        .from("order_statuses").select("id, name, icon, color, position, is_support_phase")
        .eq("company_id", effectiveCompany.id).order("position");
      if (error) throw error;
      return data as OrderStatus[];
    },
    enabled: !!effectiveCompany?.id && schedaPronta,
    staleTime: 600_000,
    gcTime: 30 * 60 * 1000,
  });

  // Progresso cantiere: conteggio fasi lavorazioni completate/totali. Alimenta
  // la riga sotto lo stepper — per le ristrutturazioni l'avanzamento vero vive
  // nelle fasi, non negli stati commerciali. Query minima (solo status);
  // invalidata da useOrderWorkPhases a ogni modifica delle fasi.
  const { data: phaseProgress, isLoading: phaseProgressLoading, isError: phaseProgressError } = useQuery({
    queryKey: ["order-phases-progress", id],
    queryFn: async () => {
      // order_work_phases non è nei tipi generati (colonna creata via MCP)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("order_work_phases")
        .select("status, percentuale")
        .eq("order_id", id);
      if (error) throw error;
      // Completata = status O percentuale al 100: testata e semaforo misurano
      // la stessa cosa. La media alimenta eseguito-vs-incassato e la proiezione
      // del margine a fine lavori.
      return avanzamentoFasi((data ?? []) as { status: string; percentuale: number | null }[]);
    },
    enabled: !!id && schedaPronta,
    staleTime: 30_000,
  });

  const { daMostrare: avanzamentoDellaCommessa } = useAvanzamentoCommessa(schedaPronta ? id : undefined);

  // Fetch status history
  const { data: statusHistory = [] } = useQuery({
    queryKey: ["order-status-history", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_status_history")
        .select(`id, status_id, changed_at, changed_by, status:order_statuses(name, color)`)
        .eq("order_id", id!)
        .order("changed_at", { ascending: false });
      if (error) throw error;
      return data as StatusHistoryEntry[];
    },
    enabled: !!id && !!user && schedaPronta,
    staleTime: 120_000,
    gcTime: 10 * 60 * 1000,
  });

  // Fetch linked fatture
  // Stessa regola di `rate_piano_da_verificare`: senza «Venduto e importi» né fatturazione il database rifiuta sempre.
  // Prima quelle persone vedevano in ogni scheda «Il piano rate è da verificare», con un «Riprova» inutile.
  const incassiRiservati = !permissions.isLoading && !permissions.loadError && !permissions.canViewOrderAmounts && !permissions.canViewBilling;
  // Le fatture complete e la verifica del piano non provengono da scheda_commessa.
  // Partono alla conferma della commessa corrente, senza aspettare gli allegati.
  const leggiIncassi = schedaAbilitata && !permissions.loadError && !incassiRiservati &&
    order?.id === id && order?.company_id === companyId;
  const fattureCommessaQuery = useFattureByOrdine(leggiIncassi ? id : undefined);
  const fattureCollegate = fattureCommessaQuery.data ?? [];
  // La trattenuta della banca sui bonifici parlanti: dal registro per chi può leggerlo, altrimenti si calcola. Si vede solo nel conto economico.
  const registroBonificiLeggibile = permissions.isAdmin || (role === "accountant" && permissions.canViewPrimaNota);
  const fattureBonifico = fattureConBonifico(fattureCollegate);
  const bonificiCommessa = useRitenuteBonificiCommessa(fattureBonifico.map(f => f.id),
    registroBonificiLeggibile && permissions.canViewOrderAmounts && fattureBonifico.some(f => Number(f.importo_pagato) > 0));
  const righeBonus = useOrderBonusLines(id, schedaPronta && !!order?.has_building_bonus && permissions.canViewOrderAmounts);
  const fattureConInvio = useTrasmissioneFatture(companyId, id, fattureCollegate, permissions.canViewBilling && schedaServe("finanza"));
  // Le finestre che leggono dati propri: si montano quando servono, non con la pagina.
  const finestraNote = useFinestraPigra(notesOpen);
  const finestraFattura = useFinestraPigra(creaFatturaOpen || (permissions.canViewBilling && !documentiBloccati && schedaServe("finanza")));
  const campiAggiuntivi = useFinestraPigra(false);
  const fattureSoloNative = fattureCommessaQuery.isSuccess && fattureCommessaQuery.ambito === "native";
  const quoteFattureIncerte = fattureCollegate.filter(f => f.quota_da_verificare);
  const totaliFatture = riepilogoFattureCommessa(fattureCollegate);
  const quadroQuery = useQuadroPagamenti(schedaPronta && permissions.canViewCosts ? id ?? "" : "");
  const quadro = usaFoto ? foto?.quadro ?? null : quadroQuery.isSuccess && !quadroQuery.isPlaceholderData ? quadroQuery.data : null;
  const pagamentiQuadro = quadro ? totaliQuadro(quadro) : null;
  const salIvato = quadro && permissions.canViewOrderAmounts ? lordoSalConfermato(quadro.sal_cliente) : null;
  const salConfermato = quadro && permissions.canViewOrderAmounts ? ultimoSalConfermato(quadro.sal_cliente) : null;
  const importiFattureIncompleti = Object.values(totaliFatture).some(importo => importo == null);
  const pianoRateVerifica = usePianoRateVerificato(companyId, id, leggiIncassi);
  // Durante una rilettura vale l'ultima risposta: prima l'intera vista Margini spariva e tornava a ogni controllo.
  // Con le rate non lette niente totali né «Come si paga questa commessa?»: scegliere un piano cancellerebbe quelle vere.
  const pianoRateAffidabile = statoRate === "pronto" && pianoRateVerifica.isSuccess && pianoRateVerifica.data === false && !pianoRateVerifica.isPlaceholderData;
  const incassiAffidabili = fattureCommessaQuery.isSuccess && !fattureSoloNative && quoteFattureIncerte.length === 0 && !importiFattureIncompleti && pianoRateAffidabile;

  const { data: documentiCommessa = [] } = useQuery<OrderDocumentSummary[]>({
    queryKey: ["order-documents-summary", id, "tutti"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_attachments")
        .select("id, file_name, file_url, file_type, file_size, visible_to_customer, created_at, thumb_path")
        .eq("order_id", id!)
        .order("created_at", { ascending: false })
        // Era .limit(8): la finestra Documenti mostrava gli ultimi 8 file come se fossero tutti.
        .limit(500);
      if (error) throw error;
      // thumb_path non è ancora nei tipi generati.
      return (data ?? []) as unknown as OrderDocumentSummary[];
    },
    // Serve solo alla finestra Documenti: si legge quando la si apre.
    enabled: !!id && !!user && filesOpen,
    staleTime: 120_000,
    gcTime: 10 * 60 * 1000,
  });

  // Prossima mossa = prossima task APERTA della commessa. La fonte è il sistema
  // task reale (card "Attività"): così assegnare = creare l'attività della persona.
  // Qui la mostriamo in cima per decisione rapida, senza duplicare il sistema.
  const { data: prossimaTask, isLoading: taskLoading, isError: taskError } = useQuery<{
    id: string; title: string; due_date: string | null; assigned_to: string | null;
    assigned?: { first_name?: string | null; last_name?: string | null } | null;
  } | null>({
    queryKey: ["order-next-task", id],
    enabled: !!id && !!companyId && schedaPronta,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("id, title, due_date, status, assigned_to, assigned:profiles!tasks_assigned_to_fkey(first_name, last_name)")
        .eq("company_id", companyId!)
        .eq("order_id", id!)
        // Fuori sia il chiuso sia il "In attesa": un passo del flusso non
        // ancora sbloccato non e' la prossima mossa di nessuno.
        .not("status", "in", "(completata,in_attesa)")
        .order("due_date", { ascending: true, nullsFirst: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data ?? null;
    },
  });

  // NB: i dati "ricchi" del PDF (giornale lavori, diario, varianti, ODA,
  // squadre, SAL…) NON si caricano più qui: prima erano 11 query sparate a
  // ogni apertura pagina per un export usato di rado. Ora si caricano
  // on-demand dentro handleDownloadPDF al click su "Scarica PDF".

  // Update status mutation
  const updateStatusMutation = useMutation({
    mutationFn: async (newStatusId: string) => {
      if (!orderAccess[orderStatusAction(statuses,order??{},newStatusId)]) throw new Error(t("Non hai il permesso di modificare questa commessa."));
      if (orderAccess.scoped) {
        await changeAuthorizedOrderStatus({ companyId: effectiveCompany!.id, orderId: id!, statusId: newStatusId, version: order?.version });
        return;
      }
      const { error } = await supabase.rpc("change_order_status", {
        p_order_id: id!,
        p_new_status_id: newStatusId,
        p_changed_by: user!.id,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(id) });
      queryClient.invalidateQueries({ queryKey: ["order-status-history", id] });
      commessaModificata(queryClient, effectiveCompany?.id);
      queryClient.invalidateQueries({ queryKey: queryKeys.calendarOrders.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      toast.success(t("Stato aggiornato"));
      setStatusChangeDialog({ open: false, targetStatusId: null, targetStatusName: "" });
    },
    onError: (e: unknown) => { const m = (e as { message?: string } | null)?.message; toast.error(m ? t("Stato non aggiornato: {motivo}", { motivo: m }) : t("Errore nell'aggiornamento dello stato.")); },
  });

  // Update notes mutation
  const updateNotesMutation = useMutation({
    mutationFn: async (notes: string) => {
      if (!orderAccess.edit) throw new Error(t("Non hai il permesso di modificare questa commessa."));
      if (orderAccess.scoped) {
        await saveAuthorizedOrder({ companyId: effectiveCompany!.id, orderId: id!, version: order?.version,
          patch: { internal_notes: notes || null } });
        return;
      }
      const { error } = await supabase
        .from("orders")
        .update({ internal_notes: notes || null })
        .eq("id", id!)
        .eq("company_id", effectiveCompany!.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(id) });
      toast.success(t("Note salvate"));
      setIsEditingNotes(false);
    },
    onError: () => { toast.error(t("Errore nel salvataggio delle note.")); },
  });

  // Delete order mutation — richiede il permesso "Elimina Ordini" (can_delete_orders)
  const deleteOrderMutation = useMutation({
    mutationFn: (scollega: boolean = false) => {
      const companyId = effectiveCompany?.id;
      if (!companyId) throw new Error(t("Nessuna azienda selezionata."));
      if (!orderAccess.trash) {
        throw new Error(t("Non hai il permesso di eliminare le commesse (chiedi all'amministratore)."));
      }
      return deleteOrderCascading(id!, companyId, scollega, orderAccess.scoped);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      commessaModificata(queryClient, effectiveCompany?.id);
      queryClient.invalidateQueries({ queryKey: queryKeys.calendarOrders.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.margin.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.breakEven.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.cruscotto.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.cashflow.all });
      toast.success(t("Commessa spostata nel cestino"));
      navigate("/azienda/ordini");
    },
    onError: (error) => {
      // Il rifiuto «ci sono documenti collegati» lo gestisce la seconda conferma del dialog: qui
      // un toast rosso in più direbbe solo che il primo passo è andato come previsto.
      if (commessaTrattenutaDaiDocumenti(error)) return;
      toast.error(t("Errore nell'eliminazione della commessa."), {
        description: error instanceof Error ? error.message : undefined,
      });
    },
  });

  // Payment toggle mutation — unified: always writes to order_installments.
  // For legacy orders without DB installments, auto-migrates them on first toggle.
  const updatePaymentMutation = useMutation({
    mutationFn: async ({ installment, paid }: { installment: Installment; paid: boolean }) => {
      // Data LOCALE (en-CA → YYYY-MM-DD): evita di registrare il pagamento al
      // giorno UTC (a notte fonda, in Italia, sarebbe ieri).
      const today = new Date().toLocaleDateString("en-CA");

      if (installment.id) {
        // Installment already in DB — update directly (trigger syncs legacy cols)
        const { data: righe, error } = await supabase
          .from("order_installments")
          .update({ is_paid: paid, paid_date: paid ? today : null })
          .eq("id", installment.id)
          .select("id");
        if (error) throw error;
        if (!righe?.length) throw new Error(MESSAGGIO_PERMESSI);
      } else {
        // @deprecated Legacy path: order has no installments in DB yet.
        // Auto-migrate all legacy installments to order_installments table,
        // then update the target one.
        // Idempotency check: verify no installments already exist (prevents duplicates on double-click)
        const { count } = await supabase
          .from("order_installments" as never)
          .select("id", { count: "exact", head: true })
          .eq("order_id", id!);
        if (count && count > 0) {
          // Installments were already migrated (race condition / double-click).
          // Reload and update the target one by position+type.
          const { data: existing } = await supabase
            .from("order_installments" as never)
            .select("id, position, type")
            .eq("order_id", id!);
          const match = ((existing || []) as Array<{ id: string; position: number; type: string }>).find(
            (r) => r.position === installment.position && r.type === installment.type
          );
          if (match) {
            const { error } = await supabase
              .from("order_installments" as never)
              .update({ is_paid: paid, paid_date: paid ? today : null } as never)
              .eq("id", match.id);
            if (error) throw error;
          }
        } else {
          const legacyInstallments = buildInstallmentsFromLegacy(order!);
          const rows = legacyInstallments.map((inst) => ({
            order_id: id!,
            position: inst.position,
            label: inst.label,
            type: inst.type,
            amount: inst.amount,
            is_paid: inst.position === installment.position && inst.type === installment.type ? paid : inst.is_paid,
            paid_date: inst.position === installment.position && inst.type === installment.type
              ? (paid ? today : null)
              : (inst.paid_date || null),
            expected_date: inst.expected_date || null,
          }));
          const { error } = await supabase.from("order_installments" as never).insert(rows as never);
          if (error) throw error;
        }
      }
    },
    onSuccess: (_, { paid, installment }) => {
      refreshFinancialQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.installments(id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      // Una rata legata a una fattura interna muove anche la fattura: incasso,
      // prima nota, scadenza (trigger allinea_fattura_da_rata, 25/09/2026).
      if (installment.documento_fiscale_id) {
        queryClient.invalidateQueries({ queryKey: queryKeys.documentiFiscali.all });
        queryClient.invalidateQueries({ queryKey: ["movimenti-cassa"] });
        queryClient.invalidateQueries({ queryKey: queryKeys.primaNota.all });
        queryClient.invalidateQueries({ queryKey: queryKeys.scadenzario.all });
        queryClient.invalidateQueries({ queryKey: ["cashflow"] });
      }
      const numero = installment.fattura?.numero;
      toast.success(paid ? t("{rata} segnato come pagato", { rata: installment.label }) : t("{rata} segnato come da pagare", { rata: installment.label }), {
        description: installment.documento_fiscale_id && numero && !numero.startsWith("Bozza")
          ? (paid ? t("Incasso registrato sulla fattura n. {numero}.", { numero }) : t("Incasso tolto dalla fattura n. {numero}.", { numero }))
          // Il database non incassa una bozza: senza dirlo, la rata è pagata e i totali restano a zero.
          : paid && installment.documento_fiscale_id && numero?.startsWith("Bozza")
            ? t("La sua fattura è ancora una bozza: l'incasso entra nei totali quando la emetti.")
            : undefined,
      });
    },
    onError: (error) => {
      // Gli errori del database non sono Error: il motivo sta in .message
      // (per esempio «la rata è incassata con la fattura n. …»).
      const motivo = (error as { message?: string } | null)?.message;
      toast.error(t("Errore"), {
        description: motivo || t("Impossibile aggiornare lo stato del pagamento."),
      });
    },
  });

  // Guard SINCRONO: `isPending` è async → due click nello stesso tick lo vedono
  // ancora false e, sul path legacy (count→insert non atomico, nessun UNIQUE su
  // order_installments), inserirebbero DUE volte tutte le rate = pagamenti
  // raddoppiati. Il ref blocca la seconda chiamata nello stesso tick.
  const paymentTogglingRef = useRef(false);
  // Ponte verso il "Sollecita pagamento" di OrderQuickActions: l'alert rata
  // scaduta lo apre a un click, senza cercarlo nel menu azioni.
  const sollecitoRef = useRef<(() => void) | null>(null);
  const handleInstallmentPaidToggle = (installment: Installment, paid: boolean) => {
    if (paymentTogglingRef.current || updatePaymentMutation.isPending) return;
    paymentTogglingRef.current = true;
    updatePaymentMutation.mutate(
      { installment, paid },
      { onSettled: () => { paymentTogglingRef.current = false; } },
    );
  };

  // SAL semplificato: data incasso/prevista modificabile direttamente dal
  // dettaglio (solo rate già su DB — id presente). Scrittura immediata.
  const updateInstallmentDateMutation = useMutation({
    mutationFn: async ({ installment, field, date }: { installment: Installment; field: 'paid_date' | 'expected_date'; date?: Date }) => {
      if (!installment.id) throw new Error(t("Rata non ancora salvata"));
      // en-CA = YYYY-MM-DD locale (mai toISOString: bug UTC serale)
      const value = date ? date.toLocaleDateString('en-CA') : null;
      const patch: Pick<TablesUpdate<"order_installments">, 'paid_date' | 'expected_date'> = { [field]: value };
      const { data: righe, error } = await supabase
        .from("order_installments")
        .update(patch)
        .eq("id", installment.id)
        .select("id");
      if (error) throw error;
      // Nessuna riga scritta = la regola non l'ha concessa: lo si dice, niente «aggiornata».
      if (!righe?.length) throw new Error(MESSAGGIO_PERMESSI);
    },
    onSuccess: (_, { field }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.installments(id) });
      toast.success(field === 'paid_date' ? t("Data incasso aggiornata") : t("Data prevista aggiornata"));
    },
    onError: (error) => {
      toast.error(t("Errore"), {
        description: error instanceof Error ? error.message : t("Impossibile aggiornare la data."),
      });
    },
  });

  const handleInstallmentDateChange = (installment: Installment, field: 'paid_date' | 'expected_date', date?: Date) => {
    if (updateInstallmentDateMutation.isPending) return;
    updateInstallmentDateMutation.mutate({ installment, field, date });
  };

  const { updateSingleItemMutation, addItemMutation, addLaborMutation, onSalvaForniture } = useScritturaArticoliCommessa(id!);
  const handleItemUpdate = (item: OrderItem) => { updateSingleItemMutation.mutate(item); };

  const ultimoCambioDa = statusHistory[0]?.changed_by ?? null;
  const { data: ultimoAutoreStato = null } = useQuery({
    queryKey: ["order-status-autore", ultimoCambioDa],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("first_name, last_name, email").eq("id", ultimoCambioDa!).maybeSingle();
      return [data?.first_name, data?.last_name].filter(Boolean).join(" ").trim() || data?.email || null;
    },
    enabled: !!ultimoCambioDa,
    staleTime: 300_000,
  });
  const { data: avvisoCambioAttivo = true } = useQuery({
    queryKey: ["avviso-cambio-fase", effectiveCompany?.id],
    queryFn: async () => {
      const { data } = await supabase.from("companies").select("avvisa_cliente_cambio_fase").eq("id", effectiveCompany!.id).maybeSingle();
      return (data as { avvisa_cliente_cambio_fase?: boolean } | null)?.avvisa_cliente_cambio_fase !== false;
    },
    enabled: statusChangeDialog.open && !!effectiveCompany?.id,
    staleTime: 300_000,
  });

  const handleStatusChange = (statusId: string) => {
    if (statusId === order?.current_status_id) return;
    const targetStatus = statuses.find((s) => s.id === statusId);
    setStatusChangeDialog({ open: true, targetStatusId: statusId, targetStatusName: targetStatus?.name || "" });
  };
  const confirmStatusChange = () => { if (statusChangeDialog.targetStatusId) updateStatusMutation.mutate(statusChangeDialog.targetStatusId); };
  const handleEditNotes = () => { setEditedNotes(order?.internal_notes || ""); setIsEditingNotes(true); };
  const handleSaveNotes = () => { updateNotesMutation.mutate(editedNotes); };

  // Applica playbook commessa: crea in blocco le attività standard del mestiere
  // (task reali, scadenze relative alla data commessa). Idempotente: salta i
  // titoli già presenti. Le task compaiono nella card "Attività" e si assegnano.
  const { data: haFlussoDaApplicare = false } = useQuery({
    queryKey: ["order-flusso-da-applicare", id, vertical],
    queryFn: () => flussoDaApplicare({ companyId: companyId!, orderId: id!, vertical }),
    // A commessa conclusa la voce non si propone: non serve nemmeno chiederlo.
    enabled: !!id && !!companyId && schedaPronta && permissions.canViewOrders && !!order && !statoConclusivo(statuses, order.current_status_id),
    staleTime: 60_000,
  });

  const handleApplyPlaybook = async () => {
    if (!order || !companyId) return;
    setApplyingPlaybook(true);
    try {
      const { created, playbookKey } = await applyPlaybookToOrder({
        companyId,
        orderId: id!,
        vertical,
        // Da oggi: su una commessa vecchia le scadenze sarebbero già tutte passate.
        baseDate: new Date(),
        assignedTo: ((order as { assigned_to?: string | null }).assigned_to) ?? null,
      });
      if (created === 0) {
        toast.info(t("Le attività del processo standard sono già presenti su questa commessa."));
        return;
      }
      toast.success(t("{n} attività create dal flusso \"{flusso}\". Le trovi nella card Attività.", { n: created, flusso: PLAYBOOK_LABELS[playbookKey] }));
      queryClient.invalidateQueries({ queryKey: ["order-next-task", id] });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
      invalidateOfficeWorkspace(queryClient, id);
      queryClient.invalidateQueries({ queryKey: ["order-flusso-da-applicare", id] });
    } catch (e) {
      toast.error(t("Errore nell'applicare il processo standard: {motivo}", { motivo: e instanceof Error ? e.message : t("riprova") }));
    } finally {
      setApplyingPlaybook(false);
    }
  };


  const materialItems = orderItems.filter(item => !item.natura_riga || item.natura_riga === "materiale");
  const displayItems = articoliPerEditor(materialItems, attachments);

  const economicsItems = displayItems.map(item => ({
    name: item.name, quantity: item.quantity, purchase_price: item.purchase_price,
    vat_rate: item.vat_rate, unit_price: item.unit_price,
    discount_percent: item.discount_percent, standard_cost: item.standard_cost,
  }));

  const resolvedInstallments = useMemo(() => {
    if (!order || !permissions.canViewOrderAmounts) return [];
    // Stessa matematica delle card rate: l'ULTIMA rata 'balance' vale il
    // residuo calcolato, le intermedie il loro importo. Senza questa mappa
    // l'alert diceva una cifra e la lista Pagamenti un'altra.
    const totaleIvato = agreedAmount * (1 + (order.vat_rate ?? 22) / 100);
    // Il costo della finanziaria si toglie solo se si paga a finanziamento (come il piano rate).
    const costoFin = order.payment_type === "financing" ? order.financing_cost ?? 0 : 0;
    const posSaldo = displayInstallments.reduce<number | null>(
      (acc, i) => (i.type === "balance" ? Math.max(acc ?? i.position, i.position) : acc),
      null,
    );
    const altre = displayInstallments
      .filter(i => !(i.type === "balance" && i.position === posSaldo))
      .reduce((s, i) => s + i.amount, 0);
    const saldoCalcolato = Math.max(0, totaleIvato - altre - costoDaSottrarreAlSaldo(costoFin, order.financing_cost_mode));
    const conImportiMostrati = displayInstallments.map(i =>
      i.type === "balance" && i.position === posSaldo ? { ...i, amount: saldoCalcolato } : i.type === "financing" && order.financing_cost_mode === "trattenuto" ? { ...i, amount: Math.max(0, i.amount - costoFin) } : i,
    );
    // Una rata agganciata a un evento del cantiere non ha una data propria:
    // la scadenza si calcola dalle date della commessa e si sposta con loro.
    // Senza questo passaggio l'alert non vedrebbe mai quelle rate.
    const conDataEffettiva = conImportiMostrati.map((i) => ({
      ...i,
      expected_date: dataAttesaRata(i.trigger_evento, i.expected_date, {
        created_at: order.created_at,
        warehouse_arrival_date: order.warehouse_arrival_date,
        work_start_date: order.work_start_date,
        work_end_date: order.work_end_date,
        expected_date: order.expected_date,
      }) ?? i.expected_date,
    }));
    return conDataEffettiva;
  }, [order, displayInstallments, agreedAmount, permissions.canViewOrderAmounts]);
  const ordiniArticoli = useMaterialProcurement(displayItems, activeTab === "panoramica" && displayItems.length > 0, companyId);
  const orderAlerts = useMemo<OrderAlert[]>(() => {
    if (!order) return [];
    // Finché gli ordini non sono letti non si avvisa di niente: «da ordinare» potrebbe essere merce già arrivata.
    const avvisi = getOrderAlerts(t, order, ordiniArticoli.data ? articoliPerAvvisi(displayItems, ordiniArticoli.data) : [], resolvedInstallments);
    return ordiniArticoli.isError
      ? [...avvisi, { type: "info", title: `${t("Materiali")} · ${t("Stato non letto")}`, description: t("Riprova tra poco."), icon: <AlertCircle className="h-4 w-4" /> }]
      : avvisi;
  }, [t, order, displayItems, ordiniArticoli.data, ordiniArticoli.isError, resolvedInstallments]);

  const handleAttachmentsRefresh = () => { refetchAttachments(); };

  const formatAttachmentType = (documento: OrderDocumentSummary) => {
    const name = documento.file_name.toLowerCase();
    if (name.includes("collaudo") || name.includes("verbale")) return t("Collaudo");
    if (name.includes("contratto")) return t("Contratto");
    if (name.includes("ddt")) return t("Bolla");
    if (documento.file_type.includes("image")) return t("Foto");
    return t("Documento");
  };

  const handleDownloadFiscalDocument = async (documento: LinkedFiscalDocument) => {
    try {
      await downloadNativePDF(documento.id, documento.numero || "documento");
      toast.info(t("Stampa richiesta"), { description: t("Per salvare il file scegli «Salva come PDF» nel dialogo del browser. Il file non viene scaricato automaticamente."), duration: 12000 });
    } catch (error) {
      toast.error(t("Download non riuscito"), {
        description: error instanceof Error ? error.message : t("Apri il documento e riprova dal dettaglio."),
      });
    }
  };

  const handleOpenOrderDocument = async (documento: OrderDocumentSummary) => {
    const { data, error } = await supabase.storage
      .from("order-attachments")
      .createSignedUrl(documento.file_url, 3600);

    if (error || !data?.signedUrl) {
      toast.error(t("Documento non scaricabile"), {
        description: t("Il file potrebbe essere stato spostato o eliminato."),
      });
      return;
    }

    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };

  // Raccoglie tutti i dati "ricchi" (in parallelo) e costruisce gli opts del PDF.
  // Condiviso tra "Scarica PDF" (download) e "Invia PDF al cliente" (blob → email).
  const gatherPdfOpts = useCallback(async ({ perCliente = false, gruppi = null }: { perCliente?: boolean; gruppi?: string[] | null } = {}): Promise<OrdinePDFProps | null> => {
    if (!order) return null;
    const [
      laborEmployees, laborTeams, salList, salespeople, purchaseOrders,
      campoAssignmentsRaw, giornaleLavori, odv, vc, diaryEvents, diaryMessages,
      bonusLinesRes,
    ] = await Promise.all([
      supabase.from("order_employees").select("*, employee:employees(first_name, last_name)").eq("order_id", id!),
      supabase.from("order_external_teams").select("*, external_team:external_teams(name)").eq("order_id", id!),
      supabase.from("sal_records").select("*, sal_voci(*)").eq("order_id", id!).order("numero_sal"),
      supabase.from("order_salespeople").select("*, salesperson:salespeople(first_name, last_name)").eq("order_id", id!),
      supabase.from("purchase_orders").select("id, oda_number, status, total, suppliers(name)").eq("order_id", id!).order("created_at", { ascending: false }),
      // Due trappole che rendevano la squadra di cantiere SEMPRE vuota (anche nel
      // PDF): `subappaltatore:external_teams(name)` su una colonna che non esiste
      // (PGRST200) e `profiles(…)` senza hint con DUE FK verso profiles
      // (user_id e assigned_by → PGRST201 "more than one relationship").
      supabase.from("order_campo_assignments").select("*, user:profiles!order_campo_assignments_user_id_fkey(first_name, last_name)").eq("order_id", id!),
      supabase.from("giornale_lavori").select("*, giornale_foto(id, url, storage_path, caption)").eq("order_id", id!).order("data_lavori", { ascending: false }),
      supabase.from("ordini_variazione").select("*").eq("order_id", id!).order("created_at", { ascending: false }),
      supabase.from("varianti_cliente").select("*").eq("order_id", id!).order("created_at", { ascending: false }),
      supabase.from("order_events").select("id, event_type, payload, actor_name, created_at").eq("order_id", id!).order("created_at", { ascending: false }).limit(100),
      supabase.from("order_messages").select("id, channel, direction, subject, body, to_name, status, sent_by_name, created_at").eq("order_id", id!).order("created_at", { ascending: false }).limit(100),
      // Ripartizione bonus: nel PDF diventa la lista dei bonifici parlanti da
      // fare, causale compresa. Fetchata solo al click su "Scarica PDF".
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase as any).from("order_bonus_lines").select("*").eq("order_id", id!).order("position"),
    ]);
    // Conto per voce, fasi e pagamenti con gli stessi calcoli di Economia: solo a chi vede i costi.
    // Se non si legge il PDF esce lo stesso, senza quelle sezioni.
    const dossier = !riepilogoNegato && permissions.canViewCosts && !perCliente
      ? await Promise.all([import("@/lib/orders/dossierEconomico"), import("@/lib/orders/contoEconomicoCommessa"),
        // Gli ordini nella loro voce, come nella scheda Economia: lo stesso conto in ogni documento.
        import("@/hooks/useImpegniAcquisti").then((m) => m.leggiImpegniAcquisti(effectiveCompany!.id, id!))])
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .then(([m, c, ordini]) => m.caricaDossierEconomico(supabase as any, id!, { acquistiPerVoce: c.acquistiPerVoce(ordini.dettaglio) }))
        .catch((e): null => { console.error("[OrderDetail] dossier economico non letto:", e); return null; })
      : null;
    const dati = await import("@/lib/orders/riepilogoCommessaDati")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .then((m) => m.caricaDatiRiepilogo(supabase as any, id!, {
        vedeCosti: permissions.canViewCosts,
        vedeFatture: permissions.canViewBilling,
        vedeSubappalti: permissions.canViewCosts && permissions.canViewSubappaltatoriAmministrazione,
        vedeSicurezza: permissions.canViewSicurezzaCantiere,
      }, { perCliente, companyId: effectiveCompany?.id ?? null }));
    // Letture della pagina finite male: il PDF lo dice, non le fa passare per sezioni vuote.
    const lettureFallite = ([
      ["Dipendenti", laborEmployees], ["Subappaltatori", laborTeams], ["SAL", salList], ["Provvigioni", salespeople],
      ["Ordini di acquisto", purchaseOrders], ["Personale di cantiere", campoAssignmentsRaw], ["Giornale lavori", giornaleLavori],
      ["Lavori extra", odv], ["Lavori extra", vc], ["Diario", diaryEvents], ["Diario", diaryMessages], ["Bonus", bonusLinesRes],
    ] as Array<[string, { error?: unknown } | null]>).filter(([, res]) => res?.error).map(([nome]) => nome);
    if (permissions.canViewCosts && !perCliente && !dossier) lettureFallite.push("Conto economico");
    dati.nonLette = [...new Set([...dati.nonLette, ...lettureFallite])];
    const campoAssignments = ((campoAssignmentsRaw.data ?? []) as Array<Record<string, unknown>>).map((d) => ({
      ...d,
      subappaltatore: null as { nome?: string } | null,
    }));
    return {
      order,
      items: orderItems,
      laborEmployees: laborEmployees.data ?? [],
      laborTeams: laborTeams.data ?? [],
      salList: salList.data ?? [],
      salespeople: salespeople.data ?? [],
      purchaseOrders: purchaseOrders.data ?? [],
      campoAssignments,
      installments: displayInstallments,
      bonusLines: (bonusLinesRes?.data as unknown[]) ?? [],
      giornaleLavori: giornaleLavori.data ?? [],
      varianti: [...(odv.data ?? []), ...(vc.data ?? [])],
      diaryEvents: diaryEvents.data ?? [],
      diaryMessages: diaryMessages.data ?? [],
      statuses,
      companyName: effectiveCompany?.name,
      // Il PDF rispetta la visibilità finanziaria di chi lo genera: costi e
      // margini/provvigioni vengono omessi a chi non è autorizzato.
      showCosts: permissions.canViewCosts,
      showMargins: permissions.canViewMargins,
      dossier,
      dati,
      perCliente,
      gruppi,
    };
  }, [order, id, orderItems, displayInstallments, statuses, effectiveCompany, permissions, riepilogoNegato]);

  const handleDownloadPDF = useCallback(() => {
    if (!order) return;
    if (!permissions.canViewOrderAmounts) {
      toast.error(t("Non hai i permessi per esportare il PDF economico della commessa."));
      return;
    }
    setRiepilogoAperto(true);
  }, [order, permissions.canViewOrderAmounts, t]);

  const preparaRiepilogo = useCallback(async (scelta: SceltaRiepilogo) => {
    setPdfPreparing(true);
    try {
      const opts = await gatherPdfOpts(scelta);
      return opts ? await getPDFBlob(opts) : null;
    } catch (e) {
      console.error("[OrderDetail] preparazione dati PDF fallita:", e);
      toast.error(t("Impossibile preparare i dati per il PDF. Riprova."));
      return null;
    } finally {
      setPdfPreparing(false);
    }
  }, [gatherPdfOpts, getPDFBlob, t]);

  // Genera il PDF come blob (per allegarlo all'email del cliente).
  const getPdfBlobForOrder = useCallback(async () => {
    if (!permissions.canViewOrderAmounts) {
      toast.error(t("Non hai i permessi per esportare il PDF economico della commessa."));
      return null;
    }
    try {
      // Questo PDF parte verso il cliente: solo la versione senza dati interni.
      const opts = await gatherPdfOpts({ perCliente: true });
      if (!opts) return null;
      return await getPDFBlob(opts);
    } catch (e) {
      console.error("[OrderDetail] generazione blob PDF fallita:", e);
      toast.error(t("Impossibile generare il PDF. Riprova."));
      return null;
    }
  }, [gatherPdfOpts, getPDFBlob, permissions.canViewOrderAmounts, t]);

  if (orderLoading || (schedaAbilitata && !schedaPronta) || (variationsEnabled && variations.isPending)) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Skeleton className="h-10 w-10 rounded" />
          <div className="space-y-2"><Skeleton className="h-7 w-[250px]" /><Skeleton className="h-4 w-[150px]" /></div>
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-6"><Skeleton className="h-[200px] w-full rounded-lg" /><Skeleton className="h-[150px] w-full rounded-lg" /></div>
          <div className="space-y-6"><Skeleton className="h-[120px] w-full rounded-lg" /><Skeleton className="h-[200px] w-full rounded-lg" /></div>
        </div>
      </div>
    );
  }

  if (variationsEnabled && varianteNonLetta) {
    return <div role="alert" className="p-6 space-y-3"><p>{t("Impossibile verificare i lavori extra della commessa. Gli importi non vengono mostrati per evitare saldi incompleti.")}</p><Button onClick={() => void variations.refetch()}>{t("Riprova")}</Button></div>;
  }

  if (!order) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">{t("Commessa non trovata")}</p>
        <Button className="mt-4" onClick={() => navigate("/azienda/ordini")}>{t("Torna alle commesse")}</Button>
      </div>
    );
  }

  if (order.deleted_at) {
    return <section className="m-4 rounded-xl border border-orange-200 bg-card p-6" aria-label={t("Commessa nel cestino")}>
      <h1 className="text-xl font-semibold">{order.order_code} · {t("Commessa nel cestino")}</h1>
      <p className="mt-2" dir="auto">{order.description}</p>
      <p className="mt-3 text-sm">{t("Questa commessa è stata cestinata. Le azioni operative e i solleciti sono sospesi. Documenti e storico restano conservati; per riprendere il lavoro ripristina la commessa dal cestino.")}</p>
      <Button className="mt-4" onClick={() => navigate("/azienda/ordini")}>{t("Torna alle commesse")}</Button>
    </section>;
  }

  // La commessa generale usa la vista consolidata e i moduli operativi condivisi con le commesse collegate.
  if (contractLink.data?.workflow_kind === "generale") {
    return <div className="md:px-6 md:py-4"><Suspense fallback={<Skeleton className="h-40 w-full rounded-lg" />}><CommessaGeneraleDettaglio generaleId={id!} /></Suspense></div>;
  }

  // Dentro una commessa «Manutenzioni»: la scheda della manutenzione, non le schede di un cantiere.
  // Un lavoro fuori contratto della stessa macro non ha una scheda e resta una commessa normale.
  if ((manutenzioniAccese && generaleDi.isLoading) || (inManutenzioni && schedaManutenzione.isLoading)) {
    return <div className="space-y-4 p-1" aria-busy="true"><Skeleton className="h-8 w-72" /><Skeleton className="h-40 w-full rounded-lg" /></div>;
  }
  if (inManutenzioni && schedaManutenzione.data) {
    return <div className="md:px-6 md:py-4"><FeatureRoute featureKey="cantieri_avanzati"><Suspense fallback={<Skeleton className="h-40 w-full rounded-lg" />}>
      <SchedaManutenzione id={schedaManutenzione.data} macro={{ id: generaleDi.data!.id, nome: generaleDi.data!.nome ?? t("Manutenzioni"), clienteId: generaleDi.data!.clienteId ?? null }} />
    </Suspense></FeatureRoute></div>;
  }

  const operationalIntervention = contractLink.data?.workflow_kind === "intervento";
  const contractFinancePending = contractLink.data?.workflow_kind === "contratto" && (order.vat_rate == null || agreedAmount <= 0);
  // Da telefono due viste, come sul resto (regola mobile). Su interventi e contratti da confermare
  // i pagamenti stanno sul contratto, come in Economia: restano le fatture e i costi registrati qui.
  const visteCosti = COSTI_VIEWS.filter(v =>
    (!isMobile || v.value === "tutte" || v.value === "altri" || v.value === "manodopera")
    && (!(operationalIntervention || contractFinancePending) || v.value === "fornitori" || v.value === "altri"));
  const vistaCosti = visteCosti.some(v => v.value === activeCostiView) ? activeCostiView : visteCosti[0].value;
  const contractFinanceNotice = <QuoteCard title={operationalIntervention ? t("Intervento operativo") : t("Dati economici da confermare")}><p className="text-sm text-slate-600">{operationalIntervention ? t("Importi, IVA, SAL e pagamenti si gestiscono sul contratto di origine. Qui si organizzano le lavorazioni.") : t("Conferma cliente di fatturazione, quota economica, aliquota e regime IVA e pagamenti. La bozza non applica aliquote o rate predefinite.")}</p>{!operationalIntervention && permissions.canEditOrders && <Button variant="link" className="mt-2 h-auto p-0" onClick={()=>navigate(`/azienda/ordini/${id}/modifica`)}>{t("Completa i dati del contratto")}</Button>}</QuoteCard>;

  // Incassato e da incassare: una regola sola, la stessa del piano rate (incassiDellaCommessa).
  const vatSplit = ivaMistaDaOrdine(order);
  const quoteIva = vatSplit && calcolaQuoteIva(vatSplit);
  const inputIncassi = {
    installments: displayInstallments,
    totalAmount: agreedAmount,
    vatRate: order.vat_rate ?? 22,
    totalePattuitoLordo: quoteIva?.net === Number(order.total_amount)
      ? lordoPattuitoConQuote(agreedAmount, order.vat_rate ?? 22, quoteIva) : undefined,
    paymentType: order.payment_type,
    financingCost: order.financing_cost,
    financingCostMode: order.financing_cost_mode,
    varianti: variantiDatate,
  };
  // Con l'IVA mista le rate valgono l'IVA vera del contratto: il SAL «con l'IVA» usa la stessa, non l'aliquota scritta sulla commessa.
  const aliquotaSal = inputIncassi.totalePattuitoLordo && agreedAmount > 0 ? (inputIncassi.totalePattuitoLordo / agreedAmount - 1) * 100 : order.vat_rate ?? 22;
  const incassiDocumenti = incassiAffidabili ? incassiConFatture(inputIncassi, fattureCollegate) : null;
  const incassiBase = conIncassiUnita(incassiDocumenti ?? incassiDellaCommessa(inputIncassi), incassiUnita.data?.cassa ?? 0, order.vat_rate ?? 22, nettoUnitaInLordo(incassiUnita.data?.permute ?? 0, order.vat_rate ?? 22));
  const aMisura=order.order_type==='appaltatore_lavoro' && order.valorizzazione==='a_misura';
  const creditiMisura=importiFinanziari.data?.crediti_misura;
  const incassi=aMisura?{totaleLordo:creditiMisura?.fatturato??0,incassatoLordo:creditiMisura?.incassato??0,daIncassareLordo:creditiMisura?.residuo??0,incassatoNetto:(creditiMisura?.incassato??0)/(1+(order.vat_rate??22)/100),costoFinanziaria:0}:incassiBase;
  const collectedAmount = incassi.incassatoNetto;
  const incassiRate = incassiDellaCommessa(inputIncassi);
  const cassaIncerta = !!scartoDocumenti(totaliFatture);
  const usaPiano = !aMisura && !incassiUnita.data?.cassa && !incassiUnita.data?.permute &&
    incassiAffidabili && pianoQuadrato(totaliFatture, incassiRate.incassatoLordo);
  const collectedGross = usaPiano ? incassiRate.incassatoLordo : incassi.incassatoLordo;
  const quotaParlante = righeBonus.isSuccess ? quotaBonificoParlante(righeBonus.data) : righeBonus.isError ? 1 : null;
  const ritenutaBanca = !permissions.canViewOrderAmounts ? null : ritenutaCommessa({
    incassato: collectedGross,
    conBonus: !!order.has_building_bonus,
    quotaParlante,
    registro: cassaIncerta ? "errore" : !registroBonificiLeggibile ? "riservato" : bonificiCommessa.isError ? "errore" : bonificiCommessa.isLoading ? "in_caricamento"
      : riepilogoBonificiCommessa(fattureBonifico, bonificiCommessa.data ?? []),
    rate: displayInstallments,
  });
  const lavoriConclusi = order.status !== "annullato" && (order.status === "completato" ||
    order.fulfillment_status === "completed" || statoConclusivo(statuses, order.current_status_id));
  const chiusaEFatturata = lavoriConclusi && !aMisura && permissions.canViewOrderAmounts && fattureCommessaQuery.isSuccess && !fattureSoloNative &&
    !!quadro && quadro.sal_cliente.length === 0 &&
    fatturataPerIntero(totaliFatture, inputIncassi.totalePattuitoLordo ?? calculateGrossFromNet(agreedAmount, order.vat_rate ?? 22).grossAmount);
  const incassoSenzaAttribuzione = incassoParzialeDaVerificare(fattureCommessaQuery.error);
  const avvisoQuoteFatture = incassiRiservati ? <p role="status" className="px-1 text-sm text-muted-foreground">{t("Rate, fatture e incassi li vede chi ha il permesso «Venduto e importi».")}</p>
    : fattureSoloNative ? <p role="status" className="rounded-lg border p-4 text-sm text-muted-foreground">{t("Sono visibili solo i documenti del gestionale. I totali delle fatture della commessa non sono disponibili con questo accesso.")}</p>
    : fattureCommessaQuery.isPending || pianoRateVerifica.isPending || pianoRateVerifica.isFetching || statoRate === "in_caricamento" ? vistaInCaricamento : <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-2xl border bg-card px-4 py-2.5 text-sm">
    <p className="min-w-0 flex-1 basis-80">{t(incassoSenzaAttribuzione ? "Un incasso di una fattura condivisa non è attribuibile con certezza a questa commessa. I totali non sono disponibili." : !pianoRateAffidabile ? "Il piano rate è da verificare: gli importi non coincidono con le fatture collegate oppure non è stato possibile verificarli." : importiFattureIncompleti && quoteFattureIncerte.length === 0 ? "Importi di alcune fatture da verificare." : fattureCommessaQuery.isError && quoteFattureIncerte.length === 0 ? "Fatture non disponibili. Riprova." : "I totali degli incassi non sono disponibili: verifica la ripartizione delle fatture tra le commesse.")}{!pianoRateAffidabile && !incassoSenzaAttribuzione && permissions.canViewBilling && <> {t("Finché non è a posto non si creano fatture nuove.")}</>}</p>
    {!pianoRateAffidabile && !incassoSenzaAttribuzione && <Button variant="outline" size="sm" className="h-8" onClick={() => { void pianoRateVerifica.refetch(); if (rateNonLette) void rileggiRate(); }}>{t("Riprova")}</Button>}
    {quoteFattureIncerte.length > 0 && <div className="flex basis-full flex-wrap gap-x-4 gap-y-1">{quoteFattureIncerte.map(f => <Link key={f.id} className="font-medium underline" to={`/azienda/documenti/${f.id}/dettaglio`}>{t("Apri fattura {numero}", { numero: f.numero })}</Link>)}</div>}
    {fattureCommessaQuery.isError && !incassoSenzaAttribuzione && <Button variant="outline" size="sm" className="h-8" onClick={() => void fattureCommessaQuery.refetch()}>{t("Riprova fatture")}</Button>}
  </div>;
  // Un comando per la fattura e un menu per gli altri documenti (22/12/2026). «Crea fattura» c'è sempre, per chi
  // ha «Fatturazione»: se la fatturazione del gestionale è spenta il clic dice perché e porta ad accenderla.
  // `altre` sono gli strumenti occasionali della sezione: stanno nello stesso menu, non in un pulsante ciascuno (23/12/2026).
  const azioniFattureCliente = (altre?: ReactNode) => (<div className="flex flex-wrap items-center gap-2">
    {(permissions.canViewBilling || permissions.canEditOrders || permissions.canViewWarehouse) && (documentiBloccati && !altre ? null :
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm"><MoreHorizontal className="h-3.5 w-3.5" aria-hidden /><span className="max-sm:sr-only">{altre ? t("Altro") : t("Altri documenti")}</span></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!documentiBloccati && <>
            {permissions.canViewBilling && (<DropdownMenuItem onSelect={() => setCreaProformaOpen(true)}><FileText className="mr-2 h-3.5 w-3.5" />Proforma</DropdownMenuItem>)}
            <DropdownMenuItem onSelect={() => setCreaDDTOpen(true)}><Truck className="mr-2 h-3.5 w-3.5" />{t("Bolla")}</DropdownMenuItem>
            {permissions.canViewBilling && (<DropdownMenuItem onSelect={() => setCreaNotaCreditoOpen(true)}><FileWarning className="mr-2 h-3.5 w-3.5" />{t("Nota di credito")}</DropdownMenuItem>)}
            {altre && <DropdownMenuSeparator />}
          </>}
          {altre}
        </DropdownMenuContent>
      </DropdownMenu>
    )}
    {permissions.canViewBilling && (
      <Button size="sm" disabled={permissions.solaLettura} title={documentiBloccati ? motivoDocumentiBloccati : undefined}
        onClick={() => isNativeBilling ? setCreaFatturaOpen(true) : setFatturazioneSpenta(true)}><Receipt className="h-4 w-4" />{t("Crea fattura")}</Button>
    )}
  </div>);

  const cashTotalGross = Math.max(0,incassi.totaleLordo-nettoUnitaInLordo(incassiUnita.data?.permute??0,order.vat_rate??22));
  const trattenuta = !permissions.canViewOrderAmounts ? null : trattenutaConto({
    ritenuta: ritenutaBanca,
    conBonus: !!order.has_building_bonus,
    quotaParlante,
    incassato: collectedGross,
    totaleLordo: cashTotalGross,
    quotaIniziale: agreedAmount > 0 ? Number(order.total_amount ?? 0) / agreedAmount : 1,
    rate: displayInstallments,
  });
  // Stessa base della lista. La media locale serve se il dato di commessa manca.
  const avanzamentoPct = avanzamentoDellaCommessa(foto ? foto.avanzamento : order.percentuale_avanzamento ?? phaseProgress?.avgPct ?? null);

  const vaiAllaFinanza = (section: OrderDetailSection = "section-pagamenti") => {
    navigateTo({ tab: "finanza", section });
  };

  // «Cantiere da organizzare»: ogni cosa che manca porta dove si sistema.
  const vaiAvvio = (chiave: ControlloAvvio) => {
    if (chiave === "indirizzo") modificaCommessa();
    else if (chiave === "date") navigateTo({ tab: "panoramica", section: "section-pianificazione" });
    else if (chiave === "fasi") navigateTo({ tab: "cantiere", section: "section-lavorazioni" });
    else if (chiave === "chi") navigateTo({ tab: "cantiere", section: "section-squadra" });
    else vaiAllaFinanza("section-pagamenti");
  };

  // ── Cassa della commessa ───────────────────────────────────────────────────
  // Timeline acconto → materiali → saldo. Evidenzia il fabbisogno di anticipo
  // quando l'acconto incassato non copre il costo dei fornitori (capitale
  // circolante immobilizzato fino al saldo di fine lavori).
  // Materiali IVA inclusa, come gli incassi con cui si confrontano.
  const costoMaterialiGross = costoMaterialiIvato(displayItems);
  const saldoResiduoGross = usaPiano ? incassiRate.daIncassareLordo : incassi.daIncassareLordo;
  // Avviso di chiusura: la cifra solo a chi vede gli importi e solo se gli incassi sono stati letti; mai uno zero di ripiego.
  const daIncassareAllaChiusura = interna || operationalIntervention ? undefined
    : permissions.canViewOrderAmounts && !contractFinancePending && incassiAffidabili && !installmentsPending && !installmentsError
      && !incassiUnita.isLoading && !incassiUnita.isError && (!aMisura || creditiMisura) ? saldoResiduoGross : null;
  // One data/permission boundary, placed in the active Cantiere layout only.
  // Framework contracts keep their intervention workspace, without losing figures.
  /** Il selettore delle sezioni sta dentro il riquadro, accanto ai numeri. */
  const sezioniDiario = id ? <SezioniDiario orderId={id} value={sezioneDiario} nRapportini={conteggiViste?.rapportini}
    vedeGiornale={vedeGiornale} nGiornale={conteggiViste?.giornale}
    onChange={(v) => navigateTo({ tab: "cantiere", cantiereView: "diario", sezioneDiario: v })} /> : null;
  const figureResponsabilita = companyId && id ? <div id="section-figure-responsabilita" className="scroll-mt-24"><ErrorBoundary><IncarichiCantiere key={`${companyId}:${id}`} companyId={companyId} orderId={id} compact /></ErrorBoundary></div> : null;
  const saldoDate =
    displayInstallments
      .filter((i) => !i.is_paid && i.expected_date)
      .map((i) => i.expected_date as string)
      .sort()
      .pop() ?? order.work_end_date ?? null;

  const statoCommessa = (
    <OrderStatusWorkflow
              key={id}
              orderId={id!}
              canEdit={(orderAccess.edit || orderAccess.archive) && !!effectiveCompany?.id}
              canChangeStatus={(target)=>orderAccess[orderStatusAction(statuses,order,target)]}
              workProgress={!phaseProgressLoading && !phaseProgressError ? phaseProgress : undefined}
              statuses={statuses}
              pipelineName={nomePipelineCommessa}
              pipelinePhase={fasePipelineCommessa}
              currentStatusId={order.current_status_id}
              statusHistory={statusHistory}
              onStatusChange={orderAccess.edit || orderAccess.archive ? handleStatusChange : undefined}
              ultimoAutore={ultimoAutoreStato}
              formatoData={formatDateTime}
              inFascia={!isMobile}
            />
  );

  const modificaCommessa = () => (interna ? apriModificaInterna(true) : navigate(`/azienda/ordini/${id}/modifica`));
  const puoStimareOre = permissions.canEditOrders && !permissions.solaLettura && permissions.canViewEmployees && !permissions.isLoading && tariffePersonaleVisibili(permissions);
  const puoCompletare = permissions.canEditOrders && !permissions.solaLettura && !operationalIntervention && !interna;
  const commessaFinita = lavoriConclusi || order.status === "annullato";
  // Da telefono la striscia non c'è: il ritardo si legge sotto lo stato, con la stessa regola.
  const ritardoTelefono = !isMobile || commessaFinita || phaseProgressLoading || phaseProgressError ? 0
    : ritardoLavori({ work_end_date: order.work_end_date, expected_date: order.expected_date, fasiPipeline: phaseProgress ?? null });
  const azioniRapide = effectiveCompany?.id ? (
    <OrderQuickActions
      senzaCliente={interna}
      inline={isMobile}
      inTestata={!isMobile}
      orderId={id!}
      orderCode={order.order_code}
      companyId={effectiveCompany.id}
      customer={
        order.customer
          ? {
              id: order.customer.id,
              name:
                nomeClienteProfilo(order.customer) ||
                "Cliente",
              // Il profilo può non avere il recapito scritto sulla commessa.
              phone: order.customer.phone || order.client_phone,
              email: order.customer.email || order.client_email,
            }
          : { name: order.client_name || "Cliente", phone: order.client_phone, email: order.client_email }
      }
      workAddress={order.work_address || order.indirizzo_lavori}
      getPdfBlob={getPdfBlobForOrder}
      canSharePdf={permissions.canViewOrderAmounts}
      paymentDue={(() => {
        const unpaid = displayInstallments.filter(
          (i) => !i.is_paid && i.amount > 0,
        );
        if (unpaid.length === 0) return null;
        const next = [...unpaid].sort((a, b) => {
          const da = a.expected_date
            ? new Date(a.expected_date).getTime()
            : Infinity;
          const db = b.expected_date
            ? new Date(b.expected_date).getTime()
            : Infinity;
          return da - db;
        })[0];
        const residuo = unpaid.reduce((s, i) => s + i.amount, 0);
        return {
          amount: next?.amount ?? residuo,
          dueDate: next?.expected_date ?? null,
          label: next?.label ?? null,
        };
      })()}
      sollecitoRef={sollecitoRef}
      onCreateTask={permissions.canViewOrders ? () => setTaskDialogOpen(true) : undefined}
      onAffidaDitte={!operationalIntervention && permissions.canEditOrders && permissions.canViewCosts && permissions.canViewSubappaltatoriAmministrazione && !permissions.solaLettura ? () => setAffidaDitteOpen(true) : undefined}
      // Applica flusso solo se manca qualcosa e la commessa non è già chiusa.
      onApplyPlaybook={permissions.canViewOrders && haFlussoDaApplicare && !statoConclusivo(statuses, order.current_status_id) ? handleApplyPlaybook : undefined}
      applyingPlaybook={applyingPlaybook}
      playbookLabel={PLAYBOOK_LABELS[getOrderPlaybook(vertical).key]}
      onOpenOps={() => setOpsOpen(true)}
      onOpenFiles={() => setFilesOpen(true)}
      onOpenNotes={() => setNotesOpen(true)}
      anticipa={{ files: () => inAnticipo("documenti"), notes: finestraNote.prepara, invoice: documentiBloccati ? undefined : finestraFattura.prepara }}
      onOpenFirma={() => setFirmaOpen(true)}
      onModifica={orderAccess.edit && !operationalIntervention ? modificaCommessa : undefined}
      onOpenRegistro={() => navigate(`/azienda/ordini/${id}/diario`)}
      onScaricaPdf={interna ? undefined : handleDownloadPDF}
      scaricaPdfBusy={pdfPreparing || isGeneratingPDF}
      onDuplica={orderAccess.create && !operationalIntervention && !interna ? () => setDuplicateDialogOpen(true) : undefined}
      onElimina={orderAccess.trash ? () => setDeleteConfirmOpen(true) : undefined}
      onCreateInvoice={permissions.canViewBilling && !interna ? () => {
        if (isNativeBilling && !permissions.solaLettura) setCreaFatturaOpen(true);
        else if (!permissions.solaLettura) setFatturazioneSpenta(true);
      } : undefined}
      invoiceDisabled={permissions.solaLettura}
      invoiceHint={documentiBloccati ? motivoDocumentiBloccati : t("Prepara una fattura collegata alla commessa")}
      // Accanto al motivo, dove si sistema: solo per chi può farlo davvero.
      invoiceRimedio={!isNativeBilling && !permissions.solaLettura && (permissions.isAdmin || permissions.canEditSettingsProfile)
        ? { label: t("Apri impostazioni"), onClick: () => navigate("/azienda/impostazioni/fatturazione") } : undefined}
      contattaRimedio={permissions.solaLettura ? undefined : order.customer
        ? !permissions.canViewCustomers || !permissions.canEditCustomers ? undefined : { label: t("Completa anagrafica"), onClick: () => navigate(`/azienda/clienti/${order.customer!.id}`) }
        : puoCompletare && !inAppalto ? { label: t("Collega cliente"), onClick: () => navigate(`/azienda/ordini/${id}/modifica`) } : undefined}
    />
  ) : null;

  // Lo stesso contesto per le varianti in Economia e per il popup «Lavori extra» delle Lavorazioni.
  const puoImportareNellaCommessa = permissions.canEditOrders && permissions.canViewOrderAmounts && !permissions.solaLettura && !operationalIntervention && !interna;
  const contestoVarianti = { currentNet: permissions.canViewOrderAmounts ? agreedAmount : undefined, vatRate: order.vat_rate ?? undefined, customerName: [order.customer?.first_name, order.customer?.last_name].filter(Boolean).join(" "), customerEmail: order.customer?.email ?? undefined, orderCode: order.order_code, companyName: effectiveCompany?.name, customerAddress: order.customer?.address ?? undefined, siteAddress: order.indirizzo_lavori || order.work_address || undefined };
  const contoProps = {
    aperturaConto,
    fattureVerificate: lavoriConclusi && !aMisura && !interna && permissions.canViewBilling && permissions.canViewOrderAmounts
      ? fattureCommessaQuery.isSuccess && !fattureSoloNative && !cassaIncerta &&
        fatturataPerIntero(totaliFatture, inputIncassi.totalePattuitoLordo ?? calculateGrossFromNet(agreedAmount, order.vat_rate ?? 22).grossAmount)
      : undefined,
    quoteId: order.quote_id,
    salConfermato: salConfermato,
    fatturataPerIntero: chiusaEFatturata,
    trattenuta,
    orderId: id!,
    totalAmount: order.total_amount,
    vatRate: order.vat_rate ?? 22,
    items: economicsItems,
    collectedAmount: collectedAmount,
    cassaIncerta: cassaIncerta,
    cashCollected: collectedGross,
    cashTotal: cashTotalGross,
    itemsLoading: orderItemsPending,
    avanzamentoPct: avanzamentoPct,
    workStartDate: order.work_start_date,
    workEndDate: order.work_end_date,
    letturaConto,
    baseIva: permissions.canViewOrderAmounts && !aMisura && !interna ? {
      pattuito: agreedAmount, salIvato, aliquota: order.vat_rate ?? 22, lordoMisto: inputIncassi.totalePattuitoLordo,
    } : undefined,
    stimaAbilitata: !aMisura && !interna && !commessaFinita,
    fulfillmentStatus: lavoriConclusi ? "completed" : null,
    currentStatusId: order.current_status_id,
  };
  // 18/12/2026: bolle, ordini e documenti citati nel conto si aprono in un pop-up sopra, non portano fuori
  // (dal pop-up del conto un clic su «ODA-…» chiudeva conto, voce e fattura insieme).
  const contoEconomico = <DocumentiInPopup orderId={id!}><OrderEconomicsSummary {...contoProps} /></DocumentiInPopup>;
  const contoVisibile = incassiAffidabili && contoCommessaCompleto(permissions) && contractLink.data?.workflow_kind !== "contratto";
  const puoAprireConto = contoVisibile &&
    visteEconomiche.some(v => v.value === "margini") && !inAppalto && !operationalIntervention && !interna;
  const mostraConto = puoAprireConto && contoAperto === id;
  const nomeCliente = order.customer
    ? nomeClienteProfilo(order.customer)
    : interna ? t("Commessa interna") : order.client_name?.trim() || (order.customer_id ? t("Cliente non disponibile") : inAppalto ? t("Committente non collegato") : t("Cliente da collegare"));
  const referente = order.order_type === "appaltatore_lavoro" && order.customer?.business_name
    ? [order.customer.first_name, order.customer.last_name].filter(Boolean).join(" ") : undefined;

  return (
    // Presentazione condivisa per testata, navigazione e riepiloghi delle commesse.
    <div id="order-detail-overview" className="commessa-workspace min-h-screen scroll-mt-4">
      {/* Dentro una commessa generale: torna alla generale e passa alle commesse sorelle. */}
      <PercorsoGenerale orderId={id!} />
      {moneyAccess.scoped && (!nativePermissions.canViewOrderAmounts || !moneyAccess.full) && companyId &&
        <OrderAuthorizedMoney orderId={id!} companyId={companyId} access={moneyAccess} />}
      {interna && modificaInterna && permissions.canEditOrders && !permissions.solaLettura && !(permissions.canViewCosts && budgetInterna.isPending) && (
        <CommessaInternaDialog onClose={() => apriModificaInterna(false)}
          commessa={{ id: id!, nome: order.description, budget: budgetInterna.isError ? undefined : budgetInterna.data ?? null, indirizzo: order.work_address || order.indirizzo_lavori || "" }} />
      )}

      {lavoroExtraDa && permissions.canEditOrders && permissions.canViewOrderAmounts && companyId && (
        <LavoroExtraDaPreventivo quoteId={lavoroExtraDa} orderId={id!} companyId={companyId} context={contestoVarianti}
          onChiudi={() => setParametriUrl((p) => { const n = new URLSearchParams(p); n.delete("lavoro_extra_da"); return n; }, { replace: true })} />
      )}

      {/* ── New Header (breadcrumb + title + actions) ──────────── */}
      <OrdineDetailHeader
        orderCode={order.order_code || "—"}
        descrizione={order.description}
        indirizzo={<ErrorBoundary><Suspense fallback={null}><IndirizzoCommessa key={id} orderId={id!} compatto /></Suspense></ErrorBoundary>}
        dataCreazione={order.created_at}
        nomeCliente={nomeCliente}
        referente={referente}
        orderType={order.order_type}
        onModifica={modificaCommessa}
        canEdit={orderAccess.edit && !operationalIntervention}
        azioniTelefono={isMobile ? azioniRapide : undefined}
        onNuovaAttivita={permissions.canViewOrders ? () => setTaskDialogOpen(true) : undefined}
        // Tutto in alto a destra, accanto a «Modifica» (23/12/2026): prima erano due righe intere sotto la testata.
        azioni={isMobile ? undefined : azioniRapide}
        // Fase 2: «Completa al 34 %» e «Completa con Silvio», dietro lo stesso interruttore.
        // Da telefono no: è lavoro da scrivania e occupava la prima schermata.
        completezza={isMobile ? undefined : <CompletaConSilvio orderId={id!} companyId={companyId} orderCode={order.order_code} puoModificare={permissions.canEditOrders}
          chiusa={["completato", "annullato"].includes(String(order.status)) || !!operationalIntervention || interna} />}
      />

      {/* Lotto 1.5: «Silvio ha preparato N cose», con «Annulla tutto». Solo se l'ha fatta Silvio. */}
      <StrisciaSilvioCommessa orderId={id!} companyId={companyId} puoModificare={permissions.canEditOrders} />
      <PianoDiVoloCommessa orderId={id!} companyId={companyId} puoModificare={permissions.canEditOrders} />

      {/* Niente fondo né margini propri: <main> ha già i suoi. Con un fondo diverso la pagina sembrava un
          quadrato appoggiato sopra, e i riquadri non erano in linea con le altre schede (23/12/2026). */}
      {/* La barra delle schede sta sopra i numeri (23/12/2026): fuori dalla Panoramica i numeri si riducono a
          una riga, e con la barra sotto ogni cambio di scheda l'avrebbe fatta saltare via da sotto il mouse. */}
      <div className="py-2 sm:py-3">
        <Tabs
          className="commessa-schede space-y-3 sm:space-y-4"
          value={activeTab}
          onValueChange={(value) => {
            if (isOrderDetailTab(value)) navigateTo({ tab: value });
          }}
        >
          <OrderDetailNavigation selected={activeTab} operational={contractLink.data?.workflow_kind === "intervento" || interna} conCosti={!!permissions.canViewCosts} onAnticipa={anticipaScheda} />
          {isMobile && <DatiCommessaTelefono orderCode={order.order_code || "—"} nomeCliente={nomeCliente} referente={referente} orderType={order.order_type} dataCreazione={order.created_at} />}
          {isMobile && activeTab === "panoramica" && <AzioniSubito senzaCliente={interna} telefono={order.customer?.phone || order.client_phone}
            indirizzo={order.indirizzo_lavori || order.work_address} onDocumenti={() => setFilesOpen(true)} onPreparaDocumenti={() => inAnticipo("documenti")} />}
        {/* Da telefono i numeri della commessa solo in Panoramica ed Economia: nelle schede di
            lavoro (Cantiere, Materiali, Costi) erano 220px ripetuti prima di ciò che si cerca
            (collaudo 23/11/2026). Da tablet e computer restano ovunque. */}
        {(!isMobile || activeTab === "panoramica" || activeTab === "finanza") && (interna ? (permissions.canViewCosts && <SpesoSuPrevisto orderId={id!}
          onApriCosti={() => navigateTo({ tab: "costi", costiView: "tutte" })}
          onModificaBudget={permissions.canEditOrders && !permissions.solaLettura ? modificaCommessa : undefined} />) : incassiRiservati ? null : !incassiAffidabili ? (avvisoQuoteFatture === vistaInCaricamento ? numeriInCaricamento(isMobile || activeTab !== "panoramica") : avvisoQuoteFatture) : inAppalto ? (
          <RiepilogoAppaltoCommessa
            totali={totaliAppalto}
            valorizzazione={order.valorizzazione ?? null}
            /* A corpo il concordato e' l'importo della commessa, varianti
               approvate comprese: e' quello che il committente ti deve. */
            totalAmount={agreedAmount}
            tettoImporto={order.tetto_importo ?? null}
            committenteId={order.customer_id ?? null}
            canViewAmounts={permissions.canViewOrderAmounts}
            canViewMargins={!costiNegati && permissions.canViewMargins}
            caricamento={righeAppalto.isPending || (salAppalto.fetchStatus === "fetching" && !salAppalto.data)}
            onApriRendiconto={() => navigateTo({ tab: "finanza", economiaView: totaliAppalto.fonte === "sal" ? "sal" : "rendiconto" })}
            suUnaRiga={isMobile || activeTab !== "panoramica"}
          />
        ) : operationalIntervention || contractFinancePending ? contractFinanceNotice : <OrderFinancialOverview
          chiusa={lavoriConclusi}
          letturaConto={letturaConto}
          salIvato={salIvato}
          proiezione={companyId && contoVisibile && permissions.canViewOrderPayables ? {
            azienda: companyId, inizio: order.work_start_date, fine: order.work_end_date,
            cassa: permissions.canViewOrderPaymentStatus && !cassaIncerta && !!pagamentiQuadro &&
              Math.round(pagamentiQuadro.incassato * 100) === Math.round(collectedGross * 100) &&
              Math.round((pagamentiQuadro.incassato + pagamentiQuadro.daIncassare) * 100) === Math.round(cashTotalGross * 100),
          } : undefined}
          leggiConsumi={consumiInProva(companyId, import.meta.env.VITE_COMMESSA_CONSUMI_PILOTA) && permissions.canViewWarehouse && permissions.canManagePurchasing && permissions.canViewBilling}
          andamento={activeTab === "panoramica" && !interna && !aMisura && order.status !== "annullato"}
          avanzamentoPct={commessaFinita ? null : avanzamentoPct}
          suUnaRiga={isMobile || activeTab !== "panoramica"}
          onSetAmount={puoCompletare ? () => navigate(`/azienda/ordini/${id}/modifica`) : undefined}
          puoCompletare={puoCompletare}
          salAssenti={!!quadro && permissions.canViewOrderAmounts && quadro.sal_cliente.length === 0}
          fattureAssenti={permissions.canViewBilling && fattureCommessaQuery.isSuccess && fattureCollegate.length === 0}
          orderId={id!}
          totalAmount={agreedAmount}
          vatRate={order.vat_rate ?? 22}
          totalePattuitoConIvaMista={inputIncassi.totalePattuitoLordo}
          items={economicsItems}
          itemsLoading={orderItemsPending}
          itemsError={orderItemsError}
          installments={displayInstallments}
          installmentsLoading={installmentsPending}
          installmentsError={installmentsError}
          rateSal={quadro && permissions.canViewOrderAmounts && salDellaCommessa.data?.legami && !aMisura
            ? rateSal(quadro.sal_cliente, salDellaCommessa.data.legami, quadro.rate) : null}
          salConfermato={salConfermato}
          fatturataPerIntero={chiusaEFatturata}
          subappaltiNonMaturati={quadro ? subappaltiNonMaturati(quadro.uscite) : null}
          quadro={pagamentiQuadro}
          fatture={permissions.canViewBilling && fattureCollegate.length ? totaliFatture : null}
          onOpenOrders={permissions.canViewCosts ? () => navigateTo({ tab: "articoli", materialiView: "acquisti" }) : undefined}
          onOpenCosts={() => navigateTo({ tab: "costi", costiView: "tutte" })}
          origineBudget={!permissions.isLoading && user?.id && permissions.canViewPreventivi && companyId && order.quote_id
            ? { azienda: companyId, preventivo: order.quote_id, ambito: ambitoEconomico } : undefined}
          onOpenLabor={puoCompletare && puoStimareOre ? () => {
            setPianoOre(id!);
            navigateTo({ tab: "cantiere", section: "section-lavorazioni" });
          } : visteCosti.some(v => v.value === "manodopera")
            ? () => navigateTo({ tab: "costi", costiView: "manodopera", section: "section-manodopera-costi" }) : undefined}
          onOpenBudget={() => navigateTo({ tab: "cantiere", section: "section-lavorazioni" })}
          onOpenSal={() => vaiAllaFinanza("section-sal")}
          collectedGross={collectedGross}
          cashTotalGross={cashTotalGross}
          financingCostMode={order.financing_cost_mode}
                  financingCost={order.payment_type === 'financing' ? order.financing_cost ?? 0 : 0}
          varianti={variantiDatate}
          canViewAmounts={permissions.canViewOrderAmounts}
          canViewMargins={!riepilogoNegato && permissions.canViewMargins && contractLink.data?.workflow_kind !== "contratto"}
          canViewCosts={permissions.canViewCosts}
          onOpenStatement={puoAprireConto ? () => setContoAperto(id!) : undefined}
          onOpenEconomics={() => navigateTo({ tab: "finanza", section: "section-conto-economico" })}
          onOpenPayments={() => vaiAllaFinanza()}
        />)}
        {mostraConto && <Dialog open onOpenChange={open => { if (!open) setContoAperto(null); }}>
          <DialogContent className="w-[96vw] max-w-[1480px] max-h-[92dvh] gap-0 p-0 [&>button.absolute]:z-20"
            // Un collegamento a un'altra scheda di questa commessa: si chiude il conto, che altrimenti la coprirebbe.
            onClickCapture={(e) => {
              if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              const a = (e.target as HTMLElement).closest?.("a[href]");
              const href = a?.getAttribute("href");
              if (!href || a?.getAttribute("target") === "_blank" || documentoDaPercorso(href)) return;
              if (href.split(/[?#]/)[0] === `/azienda/ordini/${id}`) setContoAperto(null);
            }}>
            <DialogHeader className="shrink-0 border-b bg-background px-4 py-3 pr-14 sm:pl-6">
              <DialogTitle><span className="sm:hidden">{t("Conto economico")}</span><span className="hidden sm:inline">{t("Conto economico della commessa")}</span></DialogTitle>
              <DialogDescription className="max-sm:sr-only">{t("Ricavi, costi e margini al netto IVA. Incassi e pagamenti IVA inclusa.")}</DialogDescription>
            </DialogHeader>
            <div className="p-3 sm:p-5">
              <ErrorBoundary fallback={<p role="alert">{t("Conto economico non disponibile.")}</p>}>
                <Suspense fallback={vistaInCaricamento}>{contoEconomico}</Suspense>
              </ErrorBoundary>
            </div>
          </DialogContent>
        </Dialog>}
        {/* Da telefono niente quattro riquadri: bastano la parte blu e le schede. */}
        {!isMobile && <OrderCommessaSummary
          statusName={statuses.find(status => status.id === order.current_status_id)?.name}
          statusColor={statuses.find(status => status.id === order.current_status_id)?.color}
          progress={phaseProgress}
          progressLoading={phaseProgressLoading}
          progressError={phaseProgressError}
          workStartDate={order.work_start_date}
          workEndDate={order.work_end_date}
          expectedDate={order.expected_date}
          nextTask={prossimaTask}
          taskLoading={taskLoading}
          taskError={taskError}
          onOpenWork={() => navigateTo({ tab: "cantiere", section: "section-lavorazioni" })}
          onOpenPlanning={() => navigateTo({ tab: "panoramica", section: "section-pianificazione" })}
          onOpenTasks={() => prossimaTask?.title?.startsWith("Ufficio contratto · ") ? navigateTo({tab:"cantiere",section:"section-ufficio"}) : navigate(prossimaTask?.id ? `/azienda/attivita?attivita=${prossimaTask.id}` : "/azienda/attivita")}
          onAddTask={permissions.canViewOrders && !commessaFinita ? () => setTaskDialogOpen(true) : undefined}
          chiusa={commessaFinita}
          statoControllo={statoCommessa}
          // Il semaforo dei tempi non dice niente su una commessa già finita.
          tempi={phaseProgress && phaseProgress.total > 0 && phaseProgress.done === phaseProgress.total ? null : <OrderScheduleBadge orderId={id!} soloRitardo={!order.work_start_date && !order.work_end_date && !order.expected_date} className="-my-px block truncate whitespace-nowrap rounded px-1.5 py-0 text-[10px] leading-3" />}
        />}
        {contractLink.data?.workflow_kind === "contratto" && <ContractCosts key={id} contractId={id!} financeConfirmed={!contractFinancePending} />}
        {contractLink.data?.workflow_kind === "intervento" && <ContractInterventions key={id} orderId={id!} />}

          {/* Tab: Panoramica */}
          <TabsContent value="panoramica" className="order-detail-tab-panel riquadri-commessa space-y-3 mt-4">
            {!interna && <OrderPaymentStatus orderId={id!} />}
            <OrderViewTransition viewKey="panoramica">
            {isMobile && <div className="riquadro-commessa rounded-xl border bg-card px-4 py-2">{statoCommessa}
              {ritardoTelefono > 0 && <p className="pb-1 text-sm font-bold text-red-700 dark:text-red-300">{ritardoTelefono === 1 ? t("In ritardo di 1 giorno") : t("In ritardo di {n} giorni", { n: ritardoTelefono })}</p>}
            </div>}
            {contractLink.data?.workflow_kind !== "intervento" && !interna && <ContractInterventions key={id} orderId={id!} />}
            {/* Modulo Appaltatori — pannello dedicato per lavori di sola
                manodopera. Non viene montato per ordini cliente standard. */}
            {order.order_type === "appaltatore_lavoro" && (
              <OrdineAppaltatoreLavoroCard
                workAddress={order.work_address}
                workDescription={order.work_description}
                materialsLocation={order.materials_location}
                workStartDate={order.work_start_date}
                workEndDate={order.work_end_date}
                valorizzazione={order.valorizzazione}
                tettoImporto={order.tetto_importo}
                riferimentoCommittente={order.riferimento_committente}
                nomeContratto={contrattoAppalto.data?.nome ?? null}
                mostraImporti={permissions.canViewOrderAmounts}
                onApriRendiconto={permissions.canViewOrderAmounts
                  ? () => navigateTo({ tab: "finanza", economiaView: "rendiconto" })
                  : undefined}
              />
            )}

            <div className="riquadri-griglia grid gap-3 lg:grid-cols-2" data-order-overview-columns>
              {/* A sinistra ciò che aspetta qualcuno, a destra i dati (23/12/2026). Prima erano sei avvisi a tutta
                  larghezza e otto riquadri con un dato ciascuno. */}
              <div className="flex flex-col gap-3">
                <LinkedAppointments key={id} orderId={id!} editable={permissions.canEditOrders} defaultAddress={order.work_address || order.customer?.address}
                  onNuovaAttivita={permissions.canViewOrders && !commessaFinita ? () => setTaskDialogOpen(true) : undefined}
                  prima={<>
                    {orderAlerts.length > 0 && <AvvisoCommessa nome={t("Da controllare")}>
                      {orderAlerts.map(alert => <VoceAvviso key={alert.title} icona={alert.icon} titolo={alert.title} dettaglio={alert.description} urgente={alert.type === "urgent"}
                        azione={alert.section === "section-pagamenti" ? t("Apri pagamenti") : t("Verifica materiali")}
                        onAzione={() => navigateTo({ tab: alert.section === "section-pagamenti" ? "finanza" : "articoli", section: alert.section ?? "section-materiali" })}
                        altro={alert.sollecitabile && (order.customer?.phone || order.customer?.email) && <Button variant="outline" className="h-8 min-h-0 shrink-0 gap-1.5 border-red-300 px-2.5 text-xs font-semibold text-red-700 max-md:hidden" onClick={() => sollecitoRef.current?.()}><BellRing className="h-3.5 w-3.5" />{t("Sollecita ora")}</Button>} />)}
                    </AvvisoCommessa>}
                    <DaApprovareAvviso orderId={id!} onOpen={() => navigateTo({ tab: "cantiere", section: "section-rapportini" })} />
                    <OrderAssistenzaAlert orderId={id!} onOpen={() => navigateTo({ tab: "cantiere", section: "section-assistenza" })} />
                    {/* Cantiere da organizzare: cosa manca a una commessa appena nata (indirizzo, date, fasi,
                        chi lavora, pagamenti), secondo le scelte dell'azienda. Sparisce da solo. */}
                    {contractLink.data?.workflow_kind !== "contratto" && order.status !== "completato" && (
                      <CantiereDaOrganizzare
                        orderId={id!}
                        indirizzo={order.indirizzo_lavori || order.work_address}
                        inizio={order.work_start_date}
                        fine={order.work_end_date}
                        fasi={phaseProgressLoading || phaseProgressError ? null : (phaseProgress?.total ?? 0)}
                        rate={installmentsPending || installmentsError ? null : displayInstallments.length}
                        puoModificare={permissions.canEditOrders}
                        puoConfigurare={permissions.canEditSettingsOrders}
                        /* L'appalto a misura non ha rate finche' non c'e' un rendiconto:
                           chiederle sarebbe un promemoria che non si chiude mai. */
                        senzaRate={order.valorizzazione === "a_misura" || interna || !permissions.canViewOrderAmounts}
                        onVai={vaiAvvio}
                      />
                    )}
                    <AttivitaCommessa orderId={id!} editable={permissions.canEditOrders} />
                  </>}
                  /* Un controllo, non un compito: sta in fondo, e a lavori finiti non serve. */
                  dopo={activeTab === "panoramica" && (!commessaFinita || parametriUrl.has("giorno")) && companyId && id === order.id && order.company_id === companyId && permissions.canViewOrders && !permissions.isLoading && !permissions.loadError && (
                      <Suspense fallback={null}>
                        <ProntezzaCommessa key={`${companyId}:${order.id}`} companyId={companyId} orderId={order.id} />
                      </Suspense>
                    )}
                />
                {/* Le note riempiono la colonna fino in fondo ai dati accanto: niente vuoto sotto le cose da fare. */}
                <section id="section-note" aria-label={t("Note interne")} className="scroll-mt-24">
                  {permissions.canEditOrders ? (
                    <OrdineNote
                      notes={order.internal_notes}
                      isEditing={isEditingNotes}
                      editedNotes={editedNotes}
                      isSaving={updateNotesMutation.isPending}
                      onEdit={handleEditNotes}
                      onSave={handleSaveNotes}
                      onCancel={() => setIsEditingNotes(false)}
                      onNotesChange={setEditedNotes}
                    />
                  ) : (
                    <QuoteCard title={t("Note interne")} icon={<StickyNote className="h-4 w-4" />}><p className="whitespace-pre-wrap break-words text-sm text-slate-600" dir="auto">{order.internal_notes || t("Nessuna nota interna")}</p></QuoteCard>
                  )}
                </section>
              </div>
              <section aria-labelledby="dati-commessa" className="riquadro-commessa rounded-xl border bg-card">
                <div className="riquadro-commessa-testa flex items-center px-4 pb-1 pt-2.5">
                  <h2 id="dati-commessa" className="riquadro-commessa-titolo flex items-center"><FileText className="h-4 w-4 text-orange-500" aria-hidden="true" />{t("Dati della commessa")}</h2>
                </div>
                <div className="divide-y">
              {needsMinimumCustomer && minimumCustomers.isLoading && <p role="status" className="text-sm text-muted-foreground">{t("Caricamento clienti…")}</p>}
              {needsMinimumCustomer && minimumCustomers.isError && <p role="alert" className="text-sm text-destructive">{t("Clienti non caricati.")} <Button variant="link" onClick={()=>void minimumCustomers.refetch()}>{t("Riprova")}</Button></p>}
                  {!interna && <OrdineCliente
                puoAprireAnagrafica={permissions.canViewCustomers}
                action={!inAppalto && effectiveCompany?.id ? <OrderCustomerChange companyId={effectiveCompany.id} orderId={order.id}
                  version={order.version} customerId={order.customer_id} canEdit={orderAccess.customer}
                  onSaved={()=>{void queryClient.invalidateQueries({queryKey:queryKeys.orders.detail(id)});void queryClient.invalidateQueries({queryKey:queryKeys.orders.all})}}/> : undefined}
                    customer={order.customer}
                    clienteCollegato={!!order.customer_id}
                    modificaClienteUrl={!inAppalto && !operationalIntervention && permissions.canEditOrders && !permissions.solaLettura ? `/azienda/ordini/${id}/modifica` : undefined}
                    ruolo={inAppalto ? "committente" : "cliente"}
                    snapshot={{ name: order.client_name, email: order.client_email, phone: order.client_phone }}
                    indirizzoLavori={order.indirizzo_lavori || order.work_address}
                  />}
                  <section id="section-pianificazione" aria-label={t("Date del cantiere")} className="scroll-mt-24">
                    <OrdineTempistiche
                      orderId={order.id}
                      expectedDate={order.expected_date}
                      warehouseArrivalDate={order.warehouse_arrival_date}
                      workStartDate={order.work_start_date}
                      workEndDate={order.work_end_date}
                      workStartTime={order.work_start_time}
                      workEndTime={order.work_end_time}
                      updatedAt={order.updated_at}
                      onRequestEdit={() => setDateDialogOpen(true)}
                    />
                  </section>
                  <RigaScheda icona={<ClipboardList />} nome={t("Lavoro previsto")} azione={
                    <AzioneRiga aria-label={t("Registro della commessa")} onClick={() => navigateTo({ tab: "cantiere", section: "section-diario" })}><BookOpen aria-hidden="true" />{t("Registro")}</AzioneRiga>
                  }>
                    <p className="whitespace-pre-wrap break-words" dir="auto">{order.work_description || order.description || t("Descrizione non inserita")}</p>
                  </RigaScheda>
                  {/* Come si misura e si fattura (28/11/2026): decide quali documenti l'app propone. */}
                  {id && !interna && <ModalitaLavoroCard orderId={id} puoModificare={permissions.canEditOrders} />}
                  {id && <details className="group/campi" onToggle={(e) => { if (e.currentTarget.open) campiAggiuntivi.prepara(); }}>
                    <summary onPointerEnter={campiAggiuntivi.prepara} onFocus={campiAggiuntivi.prepara} className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-semibold leading-5 [&::-webkit-details-marker]:hidden"><ListPlus className="h-4 w-4 text-orange-500" aria-hidden="true" />{t("Campi aggiuntivi della commessa")}<ChevronDown className="ml-auto h-4 w-4 text-[color:var(--blu)] transition-transform group-open/campi:rotate-180" aria-hidden="true" /></summary>
                    <section className="px-4 pb-3"><p className="mb-2 text-xs text-muted-foreground">{t("Dati interni, senza modificare importi, contratto o documento cliente.")}</p>{campiAggiuntivi.montata && <EntityCustomFieldsSection entityType="order" entityId={id} />}</section>
                  </details>}
                </div>
              </section>
              {/* Dati appalto e fatturazione PA: CIG, CUP, ufficio, contratto/ordine. Si vede per i clienti PA,
                  se acceso a mano o se contratto generale / computo hanno già dei codici. */}
              {id && !interna && <RiquadroRiferimentiPa orderId={id} puoModificare={permissions.canEditOrders} />}
            </div>
            {/* Da telefono i documenti si aprono dall'icona in testata: qui erano quasi mille pixel. */}
            {!isMobile && <div id="section-documenti" className="scroll-mt-24">
              <OrderAttachments key={id} orderId={id!} orderCode={order.order_code} editable={permissions.canEditOrders}
                documentiCollegati={<>
                  <PreventivoOrigineCommessa quoteId={order.quote_id} quoteNumber={order.quote_number} companyId={companyId} />
                  <PlanimetrieAssociate companyId={companyId} tipo="commessa" schedaId={id} nascondiSeVuoto />
                </>}
                actions={permissions.canEditOrders && effectiveCompany?.id && id ? <>
                  {!interna && <Suspense fallback={<Skeleton className="h-40 w-full rounded-lg" />}><ContrattoAIDialog orderId={id} companyId={effectiveCompany.id} /></Suspense>}
                  {puoImportareNellaCommessa && <LeggiContrattoCommessa orderId={id} companyId={effectiveCompany.id} perCommittente={inAppalto} etichetta={t("Leggi un contratto firmato")} />}
                </> : undefined}
              />
            </div>}
            </OrderViewTransition>
          </TabsContent>

          {/* Materiali: acquisti, consegne, uscite e matricole. Le lavorazioni sono in Cantiere. */}
          <TabsContent value="articoli" className="commessa-cost-workspace order-detail-tab-panel space-y-4 mt-4">
            {permissions.canEditOrders && effectiveCompany?.id && <LegacyWorkReview items={orderItems} orderId={id!} companyId={effectiveCompany.id} showAmounts={permissions.canViewOrderAmounts} />}
            <div id="materiali-workspace" className="commessa-subnav-sticky scroll-mt-24 space-y-2">
              <OrderWorkspaceNav senzaDescrizione label={t("Viste dei materiali")} views={MATERIALI_VIEWS} value={activeMaterialiView} onChange={materialiView => navigateTo({ tab: "articoli", materialiView })} counts={{ articoli: displayItems.length, offerte: conteggioOfferte, acquisti: conteggiViste?.ordiniAcquisto, bolle: bolleCommessa?.length }} />
            </div>
            {activeTab === "articoli" && activeMaterialiView === "articoli" && companyId && id && permissions.canViewWarehouse && !permissions.isLoading &&
              <OperativitaMateriali azienda={companyId} ordine={id} apriConto={puoAprireConto ? () => setContoAperto(id) : undefined} />}
            <DocumentiInPopup orderId={id!}>
            <OrderViewTransition viewKey={activeMaterialiView} descrizione={t(MATERIALI_VIEWS.find(v => v.value === activeMaterialiView)?.description ?? "")}>
            {activeMaterialiView === "articoli" && <>
            {/* Un solo elenco degli articoli, diviso per fase (23/10/2026): materiali,
                lavorazioni e descrizioni, con validazione del tecnico, acquisti e
                prezzi. Aggiungere, modificare, duplicare e allegare si fa da qui:
                il vecchio «Articoli della Commessa» qui sotto non c'è più. */}
            <ErrorBoundary fallback={<p role="alert" className="rounded-2xl border bg-card p-4 text-sm">{t("Articoli per fase non disponibili. Ricarica la pagina per riprovare.")}</p>}>
              <Suspense fallback={<p className="p-4 text-sm text-slate-600">{t("Carico gli articoli per fase…")}</p>}>
                <MaterialiPerFase
                  orderId={id!}
                  orderCode={order.order_code}
                  // Silvio sugli acquisti (31/10/2026): cosa ordinare e cosa serve presto, accanto ad «Aggiungi articolo».
                  silvio={permissions.canEditOrders ? <SilvioAcquisti className="tap-compact px-2.5 text-xs" orderId={id!} orderCode={order.order_code}
                    onAzione={(a) => navigateTo(a === "acquisti" ? { tab: "articoli", materialiView: "acquisti" } : { tab: "articoli", materialiView: "articoli" })} /> : undefined}
                  editor={{
                    items: displayItems,
                    companyId: effectiveCompany?.id || "",
                    onItemsChange: (newItems) => {
                      const nuove = newItems.filter((ni) => !ni.id);
                      if (nuove.length > 0) addItemMutation.mutate(nuove);
                    },
                    onSalvaForniture,
                    onItemUpdate: handleItemUpdate,
                    onAttachmentsRefresh: handleAttachmentsRefresh,
                    onAddLabor: (labor) => addLaborMutation.mutate(labor),
                  }}
                />
              </Suspense>
            </ErrorBoundary>
            <div id="section-materiali" className="scroll-mt-24">
              {/* Controllo misure: solo se ci sono articoli su misura (altrimenti null) */}
              <ErrorBoundary fallback={<p role="alert" className="rounded-2xl border bg-card p-4 text-sm">{t("Controllo misure non disponibile. Ricarica la pagina per riprovare.")}</p>}>
                <OrderMeasureControl orderId={id!} onProponiVariante={() => navigateTo({ tab: "finanza", economiaView: "varianti" })} />
              </ErrorBoundary>
            </div>
            {/* Quanti sono e quanto costano: da computer lo dice già la barra dell'elenco (conteggio e
                totale); da telefono quella barra non c'è, e lo si legge qui sotto. */}
            {permissions.canViewCosts && displayItems.length > 0 && (
              <p className="flex items-baseline justify-between gap-3 px-1 text-sm text-muted-foreground md:hidden">
                <span>{t(displayItems.length === 1 ? "{n} articolo" : "{n} articoli", { n: displayItems.length })}</span>
                <span>{t("Costo")} <strong className="tabular-nums text-foreground">{formatCurrency(displayItems.reduce(
                  (somma, i) => somma + (Number(i.purchase_price) || 0) * (Number(i.quantity) || 0), 0))}</strong></span>
              </p>
            )}

            <Button variant="link" size="sm" className="h-auto px-1 text-[13px] text-muted-foreground"
              onClick={() => navigateTo({ tab: "cantiere", section: "section-lavorazioni" })}>
              {t("Lavorazioni e manodopera in Cantiere")}
            </Button>
            </>}
            {activeMaterialiView === "magazzino" && <div id="section-magazzino" className="space-y-4 scroll-mt-24">
              <OrderMaterialUsageCard orderId={id!} showCosts={permissions.canViewCosts} />
              <OrderUsciteCard orderId={id!} canViewCosts={permissions.canViewCosts} />
              {!permissions.isLoading && permissions.canViewWarehouse && companyId && id && <OrderWarehouseExitsCard companyId={companyId} orderId={id} />}
              <OrderSerialsTrackingCard orderId={id!} orderItems={materialItems} />
            </div>}
            {activeMaterialiView === "bolle" && <div id="section-bolle" className="space-y-4 scroll-mt-24">
              <OrderBolleDdtCard vista orderId={id!} puoAprireDocumenti={permissions.canViewBilling} />
            </div>}
            {activeMaterialiView === "offerte" && <div id="section-offerte" className="scroll-mt-24">
              <OrderRichiesteOfferta orderId={id!} orderCode={order.order_code} />
            </div>}
            {activeMaterialiView === "acquisti" && <div id="section-acquisti" className="space-y-4 scroll-mt-24">
              <ArrivoCommessaCard orderId={id!} />
              <OrderProcurementTools orderId={id!} orderCode={order.order_code} items={displayItems} ordini={(riepilogo) => permissions.canViewCosts ? (
              <LinkedPurchaseOrdersCard
                riepilogo={riepilogo}
                orderId={id!}
                orderCode={order.order_code}
                items={displayItems}
              />
            ) : <p className="rounded-lg border bg-white p-4 text-sm text-slate-600">{t("Il tuo ruolo non permette di consultare gli ordini d’acquisto di questa commessa.")}</p>} />
            </div>}
            </OrderViewTransition>
            </DocumentiInPopup>
          </TabsContent>

          {/* Fatture e costi: tutto quello che esce dalla commessa, diviso per chi lo riceve. */}
          <TabsContent value="costi" className="commessa-cost-workspace order-detail-tab-panel space-y-4 mt-4">
            {!permissions.canViewCosts ? <p className="rounded-lg border bg-white p-4 text-sm text-slate-600">{t("Il tuo ruolo non permette di consultare fatture e costi di questa commessa.")}</p> : <>
            <div id="costi-workspace" className="commessa-subnav-sticky scroll-mt-24">
              <OrderWorkspaceNav senzaDescrizione label={t("Viste di fatture e costi")} views={visteCosti} value={vistaCosti} onChange={costiView => navigateTo({ tab: "costi", costiView })} counts={{ fornitori: fattureCommessa?.filter(f => f.legame !== "suggerita").length }} />
            </div>
            <DocumentiInPopup orderId={id!}>
            <OrderViewTransition viewKey={vistaCosti} descrizione={t(COSTI_VIEWS.find(v => v.value === vistaCosti)?.description ?? "")}>
            <Suspense fallback={vistaInCaricamento}>
            {vistaCosti === "tutte" && <div id="section-uscite" className="scroll-mt-24">
              <UsciteCommessa orderId={id!} puoModificare={permissions.canEditOrders} onApriSubappalti={() => navigateTo({ tab: "costi", costiView: "subappaltatori" })} onApriMezzi={() => navigateTo({ tab: "cantiere", section: "section-mezzi" })} />
            </div>}
            {vistaCosti === "fornitori" && <div id="section-fatture-fornitori" className="space-y-4 scroll-mt-24">
              <OrderFattureFornitoriCard vista orderId={id!} mostraImporti={permissions.canViewCosts} puoAprireFatture={permissions.canViewBilling} puoModificare={permissions.canEditOrders} onApriCosti={() => navigateTo({ tab: "costi", costiView: "altri" })} />
            </div>}
            {vistaCosti === "subappaltatori" && <div id="section-subappaltatori" className="space-y-4 scroll-mt-24">
              <SubappaltatoriCommessa orderId={id!} onApriCantiere={() => navigateTo({ tab: "cantiere", cantiereView: "lavorazioni" })} />
              <OrderDitteEconomics orderId={id!} />
            </div>}
            {vistaCosti === "manodopera" && <OrderLaborEconomics orderId={id!} />}
            {vistaCosti === "altri" && <div id="section-altri-costi" className="space-y-4 scroll-mt-24">
              <OrderCostiCommessaCard vista orderId={id!} puoModificare={permissions.canEditOrders} />
            </div>}
            </Suspense>
            </OrderViewTransition>
            </DocumentiInPopup>
            </>}
          </TabsContent>

          {/* Tab: Finanza */}
          <TabsContent value="finanza" className="order-detail-tab-panel space-y-4 mt-4">
            {interna ? <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">{t("Una commessa interna non ha fatture né incassi. Le spese sono in «Costi».")}</p> : operationalIntervention || contractFinancePending ? contractFinanceNotice : <>
            <div id="economia-workspace" className="commessa-subnav-sticky scroll-mt-24">
              <OrderWorkspaceNav senzaDescrizione label={t("Viste economiche")} views={visteEconomiche} value={activeEconomiaView} onChange={economiaView => navigateTo({ tab: "finanza", economiaView })} />
            </div>
            <OrderViewTransition viewKey={activeEconomiaView} descrizione={t(ECONOMIA_VIEWS.find(v => v.value === activeEconomiaView)?.description ?? "")}>
            <Suspense fallback={vistaInCaricamento}>
            {activeEconomiaView === "sal" && <div id="section-sal" className="scroll-mt-24">
                {companyId && <OrdineSAL orderId={id!} companyId={companyId}
                  showPaymentProgress={false} orderTotalAmount={agreedAmount}
                  onApriBozzaFattura={setFatturaInEditor}
                  onCreaFattura={permissions.canViewBilling && !permissions.solaLettura ? ({ salId, rataId }) => {
                    if (!isNativeBilling) { setFatturazioneSpenta(true); return; }
                    setSalDaFatturare(salId); setRataDaFatturare(rataId); setCreaFatturaOpen(true);
                  } : undefined}
                  onApriVarianti={() => navigateTo({ tab: "finanza", economiaView: "varianti" })}
                  installments={displayInstallments} statoRate={statoRate} onRiprovaRate={() => void rileggiRate()} vatRate={aliquotaSal}
                  financingCostMode={order.financing_cost_mode}
                  financingCost={order.payment_type === "financing" ? (order.financing_cost ?? 0) : 0} />}
            </div>}
            {/* ── Card commessa: ognuna isolata in ErrorBoundary (fallback vuoto) così
               un errore in una NON può buttare giù il dettaglio commessa. ── */}
            {/* Conto economico: riepilogo a colpo d'occhio, sempre in cima */}
            {/* Conto economico = costi + margine → solo a chi può vederli. */}
            {activeEconomiaView === "margini" && !incassiAffidabili && <>
              {avvisoQuoteFatture}
              {!fattureSoloNative && !fattureCommessaQuery.isPending && !pianoRateVerifica.isPending && permissions.canViewCosts && <p className="text-sm text-muted-foreground">{t("«Chi finanzia il cantiere», trattenute e provvigioni tornano visibili quando il controllo qui sopra è a posto.")}</p>}
            </>}
            {activeEconomiaView === "margini" && !mostraConto && contoVisibile && (
              <ErrorBoundary fallback={<p role="alert" className="rounded-2xl border bg-card p-4 text-sm">{t("Conto economico non disponibile. Ricarica la pagina per riprovare.")}</p>}>
                {contoEconomico}
              </ErrorBoundary>
            )}
            {activeEconomiaView === "margini" && permissions.canViewCosts && permissions.canViewPreventivi && permissions.canViewWarehouse &&
              permissions.canViewOrderAmounts && permissions.canViewOrderPayables && !costiNegati && !riepilogoNegato && companyId && user && (
                <ErrorBoundary fallback={<p role="alert">Tracciabilità non disponibile.</p>}>
                  <TracciaCommessa modifica={permissions.canEditOrders} key={id} azienda={companyId} utente={user.id} ordine={id!}
                    gestisci={permissions.canViewEmployees && !consultazioneNegata(permissions,"can_view_costs.3")
                      ? ()=>navigateTo({tab:"cantiere",cantiereView:"lavorazioni"}) : undefined} />
                </ErrorBoundary>
              )}
            {/* Previsione dei lavori dalla pianta, salvata con la commessa, contro costi e giorni veri (24/11/2026). */}
            {activeEconomiaView === "margini" && permissions.canViewCosts && !costiNegati && (
              <ErrorBoundary fallback={null}>
                <PrevistoRealeCommessa orderId={id!} workStartDate={order.work_start_date} workEndDate={order.work_end_date}
                  chiusa={commessaFinita && order.status !== "annullato"}
                  economia={permissions.canViewMargins && permissions.canViewOrderAmounts && !riepilogoNegato && !orderItemsPending && !orderItemsError && order.status !== "annullato"
                    ? { totale: order.total_amount, items: economicsItems } : undefined} />
              </ErrorBoundary>
            )}

            {activeEconomiaView === "rendiconto" && mostraRendicontoAlCommittente({ modalita: order.modalita_lavoro, inAppalto }) && (
              <ErrorBoundary fallback={<p role="alert" className="rounded-2xl border bg-card p-4 text-sm">{t("Rendiconto non disponibile. Ricarica la pagina per riprovare.")}</p>}>
                <div id="section-rendiconto" className="scroll-mt-24">
                  <RendicontoAppalto
                    orderId={id!}
                    contrattoId={order.appalto_contratto_id ?? null}
                    committenteId={order.customer_id ?? null}
                    modoFatturazione={contrattoAppalto.data?.modo_fatturazione ?? null}
                    valorizzazione={order.valorizzazione}
                    tettoImporto={order.tetto_importo}
                    importoCommessa={order.total_amount}
                    puoModificare={permissions.canEditOrders}
                    vedeImporti={permissions.canViewOrderAmounts}
                  />
                </div>
              </ErrorBoundary>
            )}

            {/* Piano rate: destinazione dei link dalla Panoramica. */}
            {activeEconomiaView === "pagamenti" && <div className="commessa-income-workspace space-y-4">
            {/* Lo stato in una lettura (01/11/2026): i quattro numeri, poi le rate del cliente, poi i SAL
                emessi. Blocca prezzo e bonus in fondo; IVA, ritenute, provvigioni e «Chi finanzia il
                cantiere» in Margini e costi; le uscite in Fatture e costi. */}
            {!incassiAffidabili ? <>{!fattureSoloNative && avvisoQuoteFatture}{!fattureCommessaQuery.isError && !fattureCommessaQuery.isPending && <FattureCommessaCard documents={fattureCollegate} installments={displayInstallments} onRetry={() => { void fattureCommessaQuery.refetch(); }} onDownload={handleDownloadFiscalDocument} actions={azioniFattureCliente()} pianoIncerto={!pianoRateAffidabile} soloNative={fattureSoloNative} avvisoSopra={!fattureSoloNative} />}</> : <QuadroPagamentiCommessa
              orderId={id!}
              mostraIncassi={permissions.canViewOrderAmounts}
              mostraUscite={permissions.canViewCosts}
              onApriUscite={() => navigateTo({ tab: "costi", costiView: "tutte" })}
              conIva={false}
              vistaUnificata
              documenti={(permissions.canViewOrderAmounts || permissions.canViewBilling) ? <div id="section-fatturazione" className="scroll-mt-24"><FattureCommessaCard documents={fattureCollegate} installments={displayInstallments} loading={fattureCommessaQuery.isPending} error={fattureCommessaQuery.isError} onRetry={() => { void fattureCommessaQuery.refetch(); }} onDownload={handleDownloadFiscalDocument} actions={azioniFattureCliente()} /></div> : undefined}
              incassi={permissions.canViewOrderAmounts ? () => (
                <div id="section-pagamenti" className="scroll-mt-24">
                  <span id="section-fatturazione" className="block scroll-mt-24" />
                  <OrdineEconomico
                    salPayment={pianoSalDaOrdine(order)}
                    vatSplit={ivaMistaDaOrdine(order)}
                    orderId={id!}
                    totaliIncassi={{incassato: collectedGross, daIncassare: saldoResiduoGross}}
                    fatture={{documents: fattureConInvio, loading: fattureCommessaQuery.isPending, error: fattureCommessaQuery.isError, onRetry: () => { void fattureCommessaQuery.refetch(); }, onDownload: handleDownloadFiscalDocument, actions: azioniFattureCliente, onCreaFattura: permissions.canViewBilling && !documentiBloccati ? (rata) => { setRataDaFatturare(rata.id || `pos-${rata.position}`); setCreaFatturaOpen(true); } : undefined}}
                    totalAmount={agreedAmount}
                    vatRate={order.vat_rate ?? 22}
                    paymentType={(order.payment_type as PaymentType) || "standard"}
                    installments={displayInstallments}
                    hasBuildingBonus={order.has_building_bonus}
                    bonusLines={righeBonus.data}
                    financingCostMode={order.financing_cost_mode}
              financingCost={order.financing_cost ?? undefined}
                    collectedAmount={collectedAmount}
                    varianti={variantiDatate}
                    // Rate: le scrive chi ha «Modifica commesse» o «Pagamenti» (regola del database,
                    // 14/11/2026). Chi vede solo gli importi legge lo stato, senza interruttori.
                    onInstallmentPaidToggle={puoScrivereRate ? handleInstallmentPaidToggle : undefined}
                    onInstallmentDateChange={puoScrivereRate ? handleInstallmentDateChange : undefined}
                    orderCode={order.order_code}
                    conPrimaNota={permissions.canViewPrimaNota && puoScrivereRate}
                    clienteNome={order.customer ? nomeClienteProfilo(order.customer) : null}
                    customerId={order.customer_id}
                    pivaImpresa={effectiveCompany?.vat_number ?? null}
                  />
                </div>
              ) : undefined}
            />}
            {permissions.canViewTesoreria && effectiveCompany?.id && <BankOrderMovements company={effectiveCompany.id} order={id!} richiudibile />}
            <AltroIncassiCommessa
              orderId={id!}
              vatRate={order.vat_rate ?? 22}
              hasBuildingBonus={order.has_building_bonus}
              customerId={order.customer_id}
              saldoPagato={displayInstallments.some((i) => i.type === "balance" && i.is_paid)}
              pivaImpresa={effectiveCompany?.vat_number ?? null}
              conImporti={permissions.canViewOrderAmounts}
              onIvaRitenute={() => vaiAllaFinanza(permissions.canViewOrderAmounts && permissions.canViewCosts ? "section-iva-commessa" : "section-ritenute")}
            />
            </div>}

            {/* Chi finanzia il cantiere sta subito sotto il conto economico (22/12/2026): in fondo,
                dopo trattenute e provvigioni, non lo trovava nessuno. */}
            {activeEconomiaView === "margini" && incassiAffidabili && permissions.canViewOrderAmounts && permissions.canViewCosts && (
              <ErrorBoundary fallback={<p role="alert" className="rounded-2xl border bg-card p-4 text-sm">{t("Movimenti di cassa non disponibili. Ricarica la pagina per riprovare.")}</p>}>
                <EsposizioneCommessa
                  debitiQuadro={pagamentiQuadro?.daPagare}
                  orderId={id!}
                  totalAmount={agreedAmount}
                  vatRate={order.vat_rate ?? 22}
                  financingCostMode={order.financing_cost_mode}
                  financingCost={order.payment_type === 'financing' ? order.financing_cost ?? 0 : 0}
                  installments={displayInstallments}
                  varianti={variantiDatate}
                  cashTotalGross={cashTotalGross}
                  avanzamentoPct={avanzamentoPct}
                  anchorId="esposizione-commessa"
                  scenarioMateriali={!cassaIncerta && haScenarioMateriali(collectedGross, costoMaterialiGross)
                    ? <PrevisioneCassaMateriali senzaCard incassato={collectedGross} materiali={costoMaterialiGross} saldoResiduo={saldoResiduoGross} saldoData={saldoDate} rate={resolvedInstallments} />
                    : undefined}
                />
              </ErrorBoundary>
            )}

            {activeEconomiaView === "margini" && incassiAffidabili && permissions.canViewOrderAmounts && permissions.canViewCosts && (
              <ErrorBoundary fallback={<p role="alert" className="rounded-lg border bg-background p-4 text-sm">{t("IVA, trattenute e cassa non disponibili.")}</p>}>
                <IncassiMarginiCommessa orderId={id!} rate={displayInstallments} documenti={fattureCollegate}
                  statoIncassi={installmentsError || fattureCommessaQuery.isError ? "errore"
                    : installmentsPending || fattureCommessaQuery.isPending ? "in_caricamento" : "pronto"}
                  residuoContratto={Math.max(0, Math.round((cashTotalGross - collectedGross) * 100) / 100)}
                  incassato={collectedGross}
                  conCommerciali={permissions.canViewMargins}
                  conRitenuteBancarie={registroBonificiLeggibile}
                  apriRegistroBancario={permissions.canViewPrimaNota}
                  vaiA={vaiAllaFinanza} />
              </ErrorBoundary>
            )}

            {/* Senza il riquadro completo IVA e ritenute restano raggiungibili: le ritenute non dipendono dai costi. */}
            {activeEconomiaView === "margini" && !(incassiAffidabili && permissions.canViewOrderAmounts && permissions.canViewCosts) && (
              <IvaRitenuteCommessa orderId={id!} conIva={permissions.canViewOrderAmounts && permissions.canViewCosts} />
            )}

            {/* Margini e costi (01/11/2026): dopo il conto economico, le provvigioni dei venditori (sono un
                costo). Stavano in fondo agli incassi, dove nessuno le trovava. */}
            {activeEconomiaView === "margini" && incassiAffidabili && permissions.canViewMargins && permissions.canViewOrderAmounts && !spenta("provvigioni") && (
              <ErrorBoundary fallback={<p role="alert" className="rounded-2xl border bg-card p-4 text-sm">{t("Provvigioni non disponibili. Ricarica la pagina per riprovare.")}</p>}>
                <div id="section-provvigioni" className="scroll-mt-24">
                  <OrderCommissions orderId={id!} totalAmount={agreedAmount} collectedAmount={collectedAmount} readOnly={permissions.solaLettura} />
                </div>
              </ErrorBoundary>
            )}
            {/* Errori e perdite: il riquadro parla dell'azienda (ultimi 12 mesi)
                e si registra al computer. */}
            {/* Le perdite sono importi di costo: solo a chi può vedere costi o margini. */}
            {activeEconomiaView === "margini" && !costiNegati && (permissions.canViewCosts || permissions.canViewMargins) && !isMobile && <div>
              <OrderErrors orderId={id!} />
            </div>}
            {activeEconomiaView === "margini" && !(permissions.canViewCosts || permissions.canViewMargins) && <p className="rounded-lg border bg-white p-4 text-sm text-slate-600">{t("Il tuo ruolo non permette di consultare costi e margini. Puoi aprire le altre viste consentite.")}</p>}
            {activeEconomiaView === "varianti" && effectiveCompany?.id && <div id="section-varianti" className="scroll-mt-24">
              {/* Per privato e committente (14/11/2026): un preventivo accettato diventa lavoro extra, un contratto
                  letto con l'AI aggiorna importo, voci e rate. Solo a chi modifica le commesse e ne vede gli importi. */}
              {puoImportareNellaCommessa && (
                <>
                  <ImportaDaPreventivoCommessa orderId={id!} companyId={effectiveCompany.id} customerId={order.customer_id ?? null}
                    aperto={importaVariante === "preventivo"} onAperto={(o) => setImportaVariante(o ? "preventivo" : null)}
                    onScelto={(quoteId) => setParametriUrl((p) => { const n = new URLSearchParams(p); n.set("lavoro_extra_da", quoteId); return n; }, { replace: true })} />
                  <LeggiContrattoCommessa orderId={id!} companyId={effectiveCompany.id} perCommittente={inAppalto}
                    aperto={importaVariante === "contratto"} onAperto={(o) => setImportaVariante(o ? "contratto" : null)} />
                </>
              )}
              <OrdineVariazione orderId={id!} companyId={effectiveCompany.id} context={contestoVarianti} onOpenDocuments={()=>navigateTo({tab:"panoramica",section:"section-documenti"})}
                onFase={() => navigateTo({ tab: "cantiere", cantiereView: "lavorazioni" })}
                importa={puoImportareNellaCommessa ? {
                  daPreventivo: order.customer_id ? () => setImportaVariante("preventivo") : undefined,
                  daContratto: () => setImportaVariante("contratto"),
                } : undefined} />
            </div>}

            {/* Le uscite verso fornitori, subappalti, ditte, professionisti, noleggi e
                costi extra stanno in Fatture e costi (UsciteCommessa). */}
            {/* Fatture e documenti fiscali della commessa: stavano nella
                Panoramica, lontani da incassi e scadenze a cui appartengono.
                Il database li mostra a chi vede gli importi della commessa o
                ha «Fatturazione», e li crea solo con «Fatturazione» (i DDT
                anche con commesse o magazzino): qui la stessa regola. */}

            </Suspense>
            </OrderViewTransition>
            </>}
          </TabsContent>

          {/* Un solo percorso operativo su desktop e mobile. Nessuna duplicazione dei dati. */}
          <TabsContent value="cantiere" className="order-detail-tab-panel mt-2 space-y-3 sm:mt-4 sm:space-y-4">
            {contractLink.data?.workflow_kind === "contratto" ? <>
              <section id="section-squadra" aria-label={t("Organizzazione del contratto")} className="space-y-3 scroll-mt-24">
                <h2 className="text-base font-semibold">{t("Organizzazione")}</h2>
                {figureResponsabilita}
              </section>
              <ContractInterventions key={id} orderId={id!} />
            </> : <>
            <div id="cantiere-workspace" className="commessa-subnav-sticky scroll-mt-24">
              <CantiereViewNav
                value={vistaCantiere}
                onChange={cantiereView => navigateTo({ tab: "cantiere", cantiereView })}
                counts={{ lavorazioni: conteggiViste?.lavorazioni, diario: conteggiViste?.rapportini }}
              />
            </div>
            <OrderViewTransition viewKey={vistaCantiere} descrizione={t(CANTIERE_VIEWS.find(v => v.value === vistaCantiere)?.description ?? "")}>
            <Suspense fallback={vistaInCaricamento}>
            {vistaCantiere === "lavorazioni" && <>
            <div id="section-lavorazioni" className="scroll-mt-24">
              <OrderWorkPhases key={id} orderId={id!} orderCode={order.order_code}
                view={vistaCantiere}
                logisticaIntegrata
                orePreviste={puoStimareOre ? ids => ids.length > 0 && <Suspense fallback={null}>
                  <OrePrevisteLavorazioni orderId={id!} ids={ids} aperto={pianoOre === id}
                    cambia={apri => setPianoOre(apri ? id! : null)} />
                </Suspense> : undefined}
                propostaMappa={propostaMappa?.orderId === id && propostaMappa?.company === companyId ? propostaMappa : undefined}
                importoContratto={agreedAmount}
                organizationContent={figureResponsabilita}
                onApriCronoprogramma={() => navigateTo({ tab: "cantiere", cantiereView: "cronoprogramma" })}
                lavoriExtra={permissions.canViewOrderAmounts && !interna && effectiveCompany?.id ? <LavoriExtraPopup onArea={area=>area==="cronoprogramma"
                  ? navigateTo({tab:"cantiere",cantiereView:"cronoprogramma"})
                  : vaiAllaFinanza(area==="sal"?"section-sal":"section-fatturazione")} orderId={id!} companyId={effectiveCompany.id} context={contestoVarianti}
                  className="h-9 px-2.5 font-medium max-sm:px-2 max-sm:[&_svg]:hidden"
                  onOpenDocuments={()=>navigateTo({tab:"panoramica",section:"section-documenti"})} /> : undefined} />
            </div>
            </>}
            {vistaCantiere === "sicurezza" && <div id="section-sicurezza" className="scroll-mt-24">
              {permissions.canViewSicurezzaCantiere && companyId
                ? <ErrorBoundary><SicurezzaCommessa key={id} companyId={companyId} orderId={id!} nomeCommessa={[order.order_code, order.description].filter(Boolean).join(" · ")} /></ErrorBoundary>
                : <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{t("Per vedere i documenti di sicurezza serve il permesso «Sicurezza cantiere». Chiedilo al titolare.")}</p>}
            </div>}
            {vistaCantiere === "cronoprogramma" && <div id="section-cronoprogramma" className="scroll-mt-24">
              <ErrorBoundary>
                <CronoprogrammaCommessa
                  key={id}
                  orderId={id!}
                  order={order}
                  onOpenLavorazioni={() => navigateTo({ tab: "cantiere", cantiereView: "lavorazioni" })}
                  onOpenDate={permissions.canEditOrders ? () => setDateDialogOpen(true) : undefined}
                />
              </ErrorBoundary>
            </div>}
            {vistaCantiere === "ufficio" && <div id="section-ufficio" className="space-y-4 scroll-mt-24">
              <ErrorBoundary><Suspense fallback={<Skeleton className="h-40 w-full rounded-lg" />}><FasiUfficio key={id} orderId={id!} /></Suspense></ErrorBoundary>
            </div>}
            {vistaCantiere === "sopralluoghi" && <div id="section-sopralluoghi" className="scroll-mt-24"><ErrorBoundary><OrderSurveysCard key={id} orderId={id!} orderCode={order.order_code} clientId={order.customer_id} clientName={order.client_name} address={order.indirizzo_lavori || order.work_address} /></ErrorBoundary></div>}
            {vistaCantiere === "squadra" && <div id="section-statistiche" className="space-y-4 scroll-mt-24">
              <ErrorBoundary><OreEPersone key={id} orderId={id!} inizioLavori={order.work_start_date ?? order.created_at} /></ErrorBoundary>
              {/* Squadre, ditte e costi del personale: il riepilogo di prima, chiuso finché non serve. */}
              <OrderDisclosure title={t("Squadre, ditte e costi del personale")}>
                <OrderResourceStatistics key={id} orderId={id!} annidato onManage={() => navigateTo({ tab: "cantiere", cantiereView: "lavorazioni" })} />
              </OrderDisclosure>
            </div>}
            {vistaCantiere === "lavorazioni" && <div id="section-mezzi" className="scroll-mt-36 space-y-3 md:scroll-mt-24">
              <ErrorBoundary><CantiereLogistica key={id} orderId={id!} showSiteEquipment={false} mostraIndirizzo={false} /></ErrorBoundary>
              <ErrorBoundary><PianoMezziCantiere key={id} orderId={id!} conViaggi /></ErrorBoundary>
            </div>}
            {vistaCantiere === "diario" && sezioneDiario === "giornale" && <div id="section-giornale" className="scroll-mt-24 space-y-3">
              <ErrorBoundary><GiornaleLavoriContenuto key={id} orderIdFisso={id!} sezioni={sezioniDiario} /></ErrorBoundary>
            </div>}
            {vistaCantiere === "diario" && sezioneDiario === "rendiconti" && <div id="section-rendiconti" className="scroll-mt-24 space-y-3">
              <ErrorBoundary><RendicontiGiornalieri key={id} orderId={id!} sezioni={sezioniDiario} apriId={rendicontoDaAprire} onApriConsumato={() => setRendicontoDaAprire(null)} /></ErrorBoundary>
            </div>}
            {vistaCantiere === "diario" && sezioneDiario === "rapportini" && <>
            <div id="section-rapportini" className="scroll-mt-24 space-y-3 sm:space-y-4">
              <div id="rapportini-campo-elenco" className="scroll-mt-24"><OrdineRapportiniCampo orderId={id!} sezioni={sezioniDiario} avvisi={<AvvisoDalCantiere orderId={id!} />} onApriRendiconto={(rid) => { setRendicontoDaAprire(rid); navigateTo({ tab: "cantiere", cantiereView: "diario", sezioneDiario: "rendiconti" }); }} /></div>
              <DaApprovareCommessa orderId={id!} />
            </div>
            <div id="section-foto" className="space-y-4 scroll-mt-24">
              <OrdineFotoCantiere orderId={id!} />
              {/* Chiuse finché non servono: i loro dati si chiedono alla prima apertura. */}
              <OrderDisclosure title={t("Aggiornamenti WhatsApp")}>
                <WhatsAppActivityFeed cantiereId={id!} />
              </OrderDisclosure>
            </div>
            {effectiveCompany?.id && <ProblemiApertiGiornale orderId={id!} companyId={effectiveCompany.id} />}
            {effectiveCompany?.id && (
              <OrderDisclosure id="section-diario" title={t("Storico della commessa · stati, lavori extra e SAL")}>
                <TimelineCantiere orderId={id!} companyId={effectiveCompany.id} adminView={true} />
              </OrderDisclosure>
            )}
            </>}
            {vistaCantiere === "collaudo" && companyId && <>
              <OrderAcceptanceReports
                key={id}
                orderId={id!}
                companyId={companyId}
                onOpenTasks={() => prossimaTask?.title?.startsWith("Ufficio contratto · ") ? navigateTo({tab:"cantiere",section:"section-ufficio"}) : navigate(prossimaTask?.id ? `/azienda/attivita?attivita=${prossimaTask.id}` : "/azienda/attivita")}
                customer={order.customer
                  ? [order.customer.first_name, order.customer.last_name].filter(Boolean).join(" ")
                  : order.client_name || ""}
              />
              <CollaudiDalCantiere orderId={id!} companyId={companyId} />
              <div id="section-assistenza" className="scroll-mt-24"><OrderAssistenzaTab orderId={id!} customerId={order.customer_id} /></div>
            </>}
            </Suspense>
            </OrderViewTransition>
            </>}
          </TabsContent>
        </Tabs>
      </div>

      {/* ── Dialogs ──────────────────────────────────────────── */}

      {/* Responsabile commessa (popup). Prossima azione e checklist rimosse:
          duplicavano le Attività (task con scadenza) e le fasi Lavorazioni. */}
      {effectiveCompany?.id && (
        <Dialog open={opsOpen} onOpenChange={setOpsOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{t("Responsabile commessa")}</DialogTitle>
              <DialogDescription>{t("Chi segue questa commessa in azienda.")}</DialogDescription>
            </DialogHeader>
            <OrderOperationalPanel
              orderId={id!}
              companyId={effectiveCompany.id}
              initialAssignedTo={order.assigned_to}
              canEdit={orderAccess.assign}
              saveAssignment={orderAccess.scoped ? async (assignedTo) => {
                await saveAuthorizedOrder({ companyId: effectiveCompany.id, orderId: id!, version: order.version,
                  patch: { assigned_to: assignedTo } });
              } : undefined}
              asCard={false}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Documenti e file della commessa (popup) */}
      <RiepilogoPdfDialog
        open={riepilogoAperto}
        onOpenChange={setRiepilogoAperto}
        occupato={pdfPreparing || isGeneratingPDF}
        onPrepara={preparaRiepilogo}
      />
      {dateDialogOpen && <InlineEditableDatesCard
        key={id}
        orderId={order.id}
        expectedDate={order.expected_date}
        warehouseArrivalDate={order.warehouse_arrival_date}
        workStartDate={order.work_start_date}
        workEndDate={order.work_end_date}
        workStartTime={order.work_start_time}
        workEndTime={order.work_end_time}
        updatedAt={order.updated_at}
        hideCard
        dialogOpen
        onDialogOpenChange={setDateDialogOpen}
        onOpenSchedule={() => navigateTo({ tab: "cantiere", cantiereView: "cronoprogramma" })}
      />}
      <OrderFilesDialog
        documentiCollegati={<>
                  <PreventivoOrigineCommessa quoteId={order.quote_id} quoteNumber={order.quote_number} companyId={companyId} />
                  <PlanimetrieAssociate companyId={companyId} tipo="commessa" schedaId={id} nascondiSeVuoto />
                </>}
        open={filesOpen}
        onOpenChange={setFilesOpen}
        fatture={fattureCollegate}
        documenti={documentiCommessa}
        gestioneAllegati={isMobile ? { orderId: id!, orderCode: order.order_code, editable: permissions.canEditOrders } : undefined}
        items={displayItems}
        inLettura={orderItems.length > 0 && allegatiInCaricamento}
        onOpenDocumento={handleOpenOrderDocument}
        formatDocType={formatAttachmentType}
        onDownloadFattura={handleDownloadFiscalDocument}
        onDownloadOrderPdf={handleDownloadPDF}
        pdfBusy={pdfPreparing || isGeneratingPDF}
      />

      {/* Note interne collaborative: thread + chat team di commessa (@menzioni + notifiche) */}
      {finestraNote.montata && <OrderNotesDialog
        open={notesOpen}
        onOpenChange={setNotesOpen}
        orderId={id!}
        orderCode={order.order_code}
      />}

      {/* Firma digitale (azione rapida): invio/gestione firma del cliente */}
      <Dialog open={firmaOpen} onOpenChange={setFirmaOpen}>
        <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto">
          {/* Il titolo lo mostra già la scheda firma qui sotto. */}
          <DialogHeader className="sr-only">
            <DialogTitle>{t("Firma digitale")}</DialogTitle>
          </DialogHeader>
          <OrdineFirma
            orderId={id!}
            customerEmail={order.customer?.email}
            customerName={
              order.customer
                ? nomeClienteProfilo(order.customer)
                : undefined
            }
          />
        </DialogContent>
      </Dialog>

      {/* Crea/assegna task dalle azioni rapide → task reale: l'attività
          compare nella lista del responsabile. Riusa il dialog standard. */}
      <TaskDialog workspace
        open={taskDialogOpen}
        onOpenChange={setTaskDialogOpen}
        task={
          taskDialogOpen
            ? {
                title: "", notes: "", status: "da_fare", priority: "normale",
                due_date: null, assigned_to: null,
                order_id: id ?? null, stock_item_id: null, cost_id: null,
                contact_id: null, opportunity_id: null, ticket_id: null,
                category: "ordini",
              }
            : null
        }
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: ["order-next-task", id] });
          queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
        }}
        defaultCategory="ordini"
        defaultOrderId={id}
        contesto={[order.order_code, order.customer && nomeClienteProfilo(order.customer)].filter(Boolean).join(" · ")}
        defaultActivityScope={activeTab === "cantiere" && vistaCantiere === "ufficio" ? "ufficio" : "generale"}
      />

      {/* Editor del playbook commessa (per-azienda, per mestiere) */}

      {/* Delete confirm (triggered by OrdineDetailHeader) */}
      <OrderTrashConfirmDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen} label={order.order_code} orderId={id} companyId={effectiveCompany?.id} onConfirm={(scollega)=>deleteOrderMutation.mutateAsync(scollega)} />

      {/* Status Change Dialog */}
      <Dialog
        open={statusChangeDialog.open}
        onOpenChange={(open) => setStatusChangeDialog({ ...statusChangeDialog, open })}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Conferma cambio stato")}</DialogTitle>
            <DialogDescription>
              {t("Vuoi cambiare lo stato della commessa a \"{stato}\"?", { stato: statusChangeDialog.targetStatusName })}{" "}
              {avvisoAlCliente(order?.customer_id, avvisoCambioAttivo)
                ? <strong className="font-medium text-foreground">{t("Il cliente riceverà un avviso.")}</strong>
                : t("Il cliente non riceverà avvisi.")}
            </DialogDescription>
          </DialogHeader>
          {statusChangeDialog.open && id && permissions.canEditOrders && statoConclusivo(statuses, statusChangeDialog.targetStatusId) && (
            <VerificaChiusuraCommessa orderId={id} articoli={materialItems}
              magazzino={!!permissions.canEditWarehouse} costi={!!permissions.canViewCosts}
              daIncassare={daIncassareAllaChiusura}
              apri={tab => {
                setStatusChangeDialog({ open: false, targetStatusId: null, targetStatusName: "" });
                navigateTo(tab === "articoli" ? { tab, materialiView: "articoli" } : { tab, costiView: "fornitori" });
              }} />
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() =>
                setStatusChangeDialog({ open: false, targetStatusId: null, targetStatusName: "" })
              }
            >
              {t("Annulla")}
            </Button>
            <Button onClick={confirmStatusChange} disabled={updateStatusMutation.isPending}>
              {updateStatusMutation.isPending ? t("Aggiornamento...") : t("Conferma")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DuplicaLavoroDialog tipo="commessa" sourceId={id!} open={duplicateDialogOpen} onOpenChange={setDuplicateDialogOpen}
        onDuplicato={(nuovoId) => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
          navigate(`/azienda/ordini/${nuovoId}`);
        }} />

      {/* Crea Fattura Dialog — smart prefill from order installments */}
      {affidaDitteOpen && effectiveCompany?.id && id && (
        <AffidaContrattoDaCommessa orderId={id} companyId={effectiveCompany.id} onChiudi={() => setAffidaDitteOpen(false)} />
      )}
      {finestraFattura.montata && <CreaFatturaDialog
        vatSplit={ivaMistaDaOrdine(order)}
        open={creaFatturaOpen}
        onApriBozza={setFatturaInEditor}
        indirizzoLavori={order.work_address || order.indirizzo_lavori}
        rataIniziale={rataDaFatturare}
        salIniziale={salDaFatturare}
        onOpenChange={(aperto) => { setCreaFatturaOpen(aperto); if (!aperto) { setRataDaFatturare(null); setSalDaFatturare(null); } }}
        orderId={id!}
        orderCode={order.order_code}
        orderDescription={order.description}
        totalAmount={agreedAmount}
        vatRate={order.vat_rate ?? 22}
        customerId={order.customer?.id ?? null}
        customerName={
          order.customer
            ? nomeClienteProfilo(order.customer)
            : "Cliente sconosciuto"
        }
        // Con il saldo calcolato, come nell'elenco: la rata salvata o di ripiego può valere 0.
        installments={resolvedInstallments}
        statoRate={statoRate}
      />}
      <FatturazioneSpentaDialog open={fatturazioneSpenta} onOpenChange={setFatturazioneSpenta} puoAttivare={permissions.isAdmin} />
      {fatturaInEditor && <EditorFatturaCommessa key={fatturaInEditor} id={fatturaInEditor} onChiudi={chiudiEditorFattura} />}

      {/* Crea DDT Dialog — prefill from order items */}
      <CreaDDTDialog
        open={creaDDTOpen}
        onOpenChange={setCreaDDTOpen}
        orderId={id!}
        orderCode={order.order_code}
        orderDescription={order.description}
        totalAmount={agreedAmount}
        vatRate={order.vat_rate ?? 22}
        customerId={order.customer?.id ?? null}
        customerName={
          order.customer
            ? nomeClienteProfilo(order.customer)
            : "Cliente sconosciuto"
        }
      />

      {/* Crea Proforma Dialog — prefill from order items */}
      <CreaProformaDialog
        open={creaProformaOpen}
        onOpenChange={setCreaProformaOpen}
        orderId={id!}
        orderCode={order.order_code}
        orderDescription={order.description}
        totalAmount={agreedAmount}
        vatRate={order.vat_rate ?? 22}
        customerId={order.customer?.id ?? null}
        customerName={
          order.customer
            ? nomeClienteProfilo(order.customer)
            : "Cliente sconosciuto"
        }
      />

      {/* Crea Nota di Credito Dialog — prefill from order items */}
      <CreaNotaCreditoDialog
        open={creaNotaCreditoOpen}
        onOpenChange={setCreaNotaCreditoOpen}
        orderId={id!}
        orderCode={order.order_code}
        orderDescription={order.description}
        totalAmount={agreedAmount}
        vatRate={order.vat_rate ?? 22}
        customerId={order.customer?.id ?? null}
        customerName={
          order.customer
            ? nomeClienteProfilo(order.customer)
            : "Cliente sconosciuto"
        }
      />
    </div>
  );
}

export default function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const t = useT();
  // Un indirizzo che non è una commessa (/ordini/nuova): il database rispondeva
  // 400 a ogni lettura e la pagina restava sui riquadri grigi per sempre.
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">{t("Commessa non trovata")}</p>
        <Button asChild className="mt-4"><Link to="/azienda/ordini">{t("Torna alle commesse")}</Link></Button>
      </div>
    );
  }
  return (
    <ErrorBoundary title={t("Errore nel dettaglio commessa")}>
      <OrderDetailInner />
    </ErrorBoundary>
  );
}

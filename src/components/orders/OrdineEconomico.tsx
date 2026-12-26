import type {PianoSalAperto} from "@/lib/orders/pianoSalAperto";
import type { QuoteIvaMista } from "@/lib/orders/ivaMista";
import { FattureIncassiElenco, type FattureIncassiDati } from "./FattureIncassiElenco";
import { Split } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { lazy, Suspense, useState } from "react";
import { type ModalitaCostoFinanziaria } from "@/lib/finanziamenti/costoFinanziaria";
import { FinancialSummaryReadOnly, type PaymentType } from "./FinancialSummary";
import type { BonusLine } from "@/lib/orders/bonusFiscali";
import type { VarianteDatata } from "@/lib/commissions";
import { usePermissions } from "@/hooks/usePermissions";
import type { Installment } from "@/lib/orderUtils";
import { PianoPagamentiAzioni } from "./PianoPagamentiAzioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const FatturaRateDialog = lazy(() => import("./FatturaRateDialog"));
const RataFatturaDialog = lazy(() => import("./RataFatturaDialog"));

interface OrdineEconomicoProps {
  fatture?: FattureIncassiDati;
  totaliIncassi?: {incassato: number; daIncassare: number};
  orderId: string;
  totalAmount: number;
  vatRate: number;
  salPayment?: PianoSalAperto|null;
  vatSplit?: QuoteIvaMista | null;
  paymentType: PaymentType;
  installments: Installment[];
  hasBuildingBonus: boolean;
  bonusLines?: BonusLine[];
  financingCost?: number;
  financingCostMode?: ModalitaCostoFinanziaria | null;
  collectedAmount: number;
  onInstallmentPaidToggle: (installment: Installment, paid: boolean) => void;
  onInstallmentDateChange?: (installment: Installment, field: 'paid_date' | 'expected_date', date?: Date) => void;
  /** Codice commessa per la descrizione della registrazione in Prima Nota. */
  orderCode?: string | null;
  /** true se chi guarda ha il permesso Prima Nota: abilita "Registra incasso". */
  conPrimaNota?: boolean;
  /** Nome cliente per il match banca↔rate (citato nelle causali). */
  clienteNome?: string | null;
  /** id del cliente: serve ai versamenti blocca prezzo (visibilità dal portale). */
  customerId?: string | null;
  /** P.IVA dell'impresa, per comporre le causali dei bonifici parlanti. */
  pivaImpresa?: string | null;
  /** Varianti approvate con la data, per il saldo già pagato. */
  varianti?: ReadonlyArray<VarianteDatata>;
}

// NB: niente card "Conto Economico" qui — il conto economico completo
// (consuntivo incluso) è già in OrderEconomicsSummary in cima alla pagina;
// duplicarlo qui mostrava gli stessi numeri due volte e sparava 4 query extra.
export function OrdineEconomico({
  orderId,
  fatture,
  totaliIncassi,
  totalAmount,
  vatRate,
  vatSplit,
  salPayment,
  paymentType,
  installments,
  hasBuildingBonus,
  bonusLines,
  financingCost,
  financingCostMode,
  onInstallmentPaidToggle,
  onInstallmentDateChange,
  orderCode,
  conPrimaNota,
  clienteNome,
  varianti,
}: OrdineEconomicoProps) {
  // Piano e rate del cliente. Bonus, blocca prezzo e IVA stanno in fondo alla vista (AltroIncassiCommessa),
  // le provvigioni in Margini e costi (01/11/2026).
  const permissions = usePermissions();
  const t = useT();
  const [quoteTarget, setQuoteTarget] = useState<{id?:string}|null>(null);
  const [invoiceTarget, setInvoiceTarget] = useState<{ installment: Installment; amount: number } | null>(null);
  const ripartisci = permissions.canViewBilling && !permissions.solaLettura
    ? <DropdownMenuItem onSelect={() => setQuoteTarget({})}><Split className="mr-2 h-3.5 w-3.5" aria-hidden />{t("Ripartisci fattura su più rate")}</DropdownMenuItem> : null;
  return (
    <div className="space-y-4 max-sm:space-y-3">
      {/* Come si paga: il piano da un modello, e il saldo salvato che non torna col totale. */}
      <PianoPagamentiAzioni
        salPayment={salPayment}
        orderId={orderId}
        totalAmount={totalAmount}
        vatRate={vatRate}
        paymentType={paymentType}
        financingCost={financingCost}
        financingCostMode={financingCostMode}
        installments={installments}
        puoModificare={permissions.canEditOrders}
      />
      <FinancialSummaryReadOnly
        vatSplit={vatSplit}
        salPayment={salPayment}
        totalAmount={totalAmount}
        totaliIncassi={totaliIncassi}
        elencoUnificato={fatture ? piano => <FattureIncassiElenco {...fatture} actions={typeof fatture.actions === "function" ? fatture.actions(ripartisci) : fatture.actions} piano={piano} /> : undefined}
        vatRate={vatRate}
        paymentType={paymentType}
        installments={installments}
        hasBuildingBonus={hasBuildingBonus}
        bonusLines={bonusLines}
        financingCost={financingCost}
        financingCostMode={financingCostMode}
        onInstallmentPaidToggle={onInstallmentPaidToggle}
        onInstallmentDateChange={onInstallmentDateChange}
        orderId={orderId}
        orderCode={orderCode}
        conPrimaNota={conPrimaNota}
        clienteNome={clienteNome}
        varianti={varianti}
        onManageInvoice={permissions.canViewBilling && !permissions.solaLettura ? (installment, amount) => setInvoiceTarget({ installment, amount }) : undefined}
      />
      {quoteTarget && <Suspense fallback={<p role="status">{t("Apertura ripartizione…")}</p>}><FatturaRateDialog orderId={orderId} invoiceId={quoteTarget.id} onClose={()=>setQuoteTarget(null)}/></Suspense>}
      {invoiceTarget && <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">{t("Apertura fatture…")}</p>}><RataFatturaDialog onManageAllocations={id=>{setInvoiceTarget(null);setQuoteTarget({id});}} orderId={orderId} {...invoiceTarget} onClose={() => setInvoiceTarget(null)} /></Suspense>}
    </div>
  );
}

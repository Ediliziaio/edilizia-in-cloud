import { type ModalitaCostoFinanziaria } from "@/lib/finanziamenti/costoFinanziaria";
import { SalTab } from "./SalTab";
import type { Installment } from "@/lib/orderUtils";

interface OrdineSALProps {
  orderId: string;
  companyId: string;
  orderTotalAmount?: number;
  /** Piano rate della commessa (Riepilogo Finanziario): se presente, SalTab
      mostra l'avanzamento incassi in cima alla sezione SAL. */
  installments?: Installment[];
  statoRate?: "pronto" | "in_caricamento" | "errore";
  onRiprovaRate?: () => void;
  vatRate?: number;
  /** Costo finanziaria già "gated" dal chiamante (0 se pagamento non financing). */
  financingCost?: number;
  financingCostMode?: ModalitaCostoFinanziaria | null;
  /** La vista commessa tiene gli incassi in Economia, senza scollegare le rate dai SAL. */
  showPaymentProgress?: boolean;
  onApriBozzaFattura?: (id: string) => void;
  onCreaFattura?: (da: { salId: string; rataId: string | null }) => void;
  onApriVarianti?: () => void;
}

export function OrdineSAL({
  orderId,
  companyId,
  orderTotalAmount,
  installments,
  statoRate,
  onRiprovaRate,
  vatRate,
  financingCost,
  financingCostMode,
  showPaymentProgress,
  onApriBozzaFattura,
  onCreaFattura,
  onApriVarianti,
}: OrdineSALProps) {
  return (
    <SalTab
      orderId={orderId}
      companyId={companyId}
      orderTotalAmount={orderTotalAmount}
      installments={installments}
      statoRate={statoRate}
      onRiprovaRate={onRiprovaRate}
      vatRate={vatRate}
      financingCost={financingCost}
      financingCostMode={financingCostMode}
      showPaymentProgress={showPaymentProgress}
      onApriBozzaFattura={onApriBozzaFattura}
      onCreaFattura={onCreaFattura}
      onApriVarianti={onApriVarianti}
    />
  );
}

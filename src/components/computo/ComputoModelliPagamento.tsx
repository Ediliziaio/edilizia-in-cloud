/**
 * I modelli di pagamento dell'azienda nel preventivo con computo (11/11/2026).
 *
 * Sono gli stessi con cui nascono le rate delle commesse, si decidono in Impostazioni → Modelli di
 * pagamento, e il piano si copia sul preventivo, non si collega (il modello cambia, il preventivo già
 * mandato no).
 *
 * Sta in un file suo perché legge l'azienda dal contesto di autenticazione: l'economia lo monta solo
 * quando il preventivo è agganciato a un'azienda vera, e disegna lei la scelta (22/12/2026).
 */
import type { ReactNode } from "react";
import { useModelliPagamento } from "@/hooks/useModelliPagamento";
import { rateDaModelloPagamento } from "@/lib/computo/economiaComputo";
import type { PianoPagamento } from "./PianiPagamento";

export default function ComputoModelliPagamento({ children, totaleCliente = null }: {
  /** Il totale che paga il cliente, se si sa: serve a tradurre «il resto» quando il modello ha importi fissi. */
  totaleCliente?: number | null;
  /** `null` mentre si caricano. */
  children: (piani: PianoPagamento[] | null) => ReactNode;
}) {
  const { modelli, isLoading } = useModelliPagamento();
  return <>{children(isLoading ? null : modelli.map(m => ({ chiave: m.id, nome: m.nome, rate: () => rateDaModelloPagamento(m.righe, totaleCliente) })))}</>;
}

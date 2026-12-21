import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { allPaymentRows } from "@/hooks/useSupplierPayments";
import { documentiDb as db } from "@/lib/ddt/documentiPersistenti";
import { costiPerDestinazione } from "@/lib/orders/quoteCostoCommessa";
import type { CostoDellaVoce } from "@/lib/orders/filtroDettaglioConto";

export type DocumentoCosto = {
  id: string;
  numero: string | null;
  data: string | null;
  fornitore?: string | null;
  righe?: unknown;
  conti?: Record<string, string> | null;
};
type Fattura = {
  id: string;
  company_cost_id: string;
  numero_fattura: string | null;
  data_fattura: string | null;
  cedente_ragione_sociale?: string | null;
  righe?: unknown;
  conti_righe?: Record<string, string> | null;
};

export function useDocumentiCostoCommessa(orderId: string, conRighe: boolean) {
  const { effectiveCompany, user } = useAuth();
  const azienda = effectiveCompany?.id;
  return useQuery({
    queryKey: ["company-costs", "commessa-dettaglio-voce", orderId, azienda, user?.id, conRighe],
    enabled: !!orderId && !!azienda,
    staleTime: 60_000,
    queryFn: async () => {
      const campi =
        "id, name, amount, category, order_id, allocations, purchase_order_id, order_external_team_id, order_work_phase_id, documento_riferimento, documento_data, ripartizione_categorie, conto_generale_id, supplier_id, suppliers(name, tipo)";
      const [diretti, ripartiti] = await Promise.all([
        allPaymentRows<CostoDellaVoce>((da, a) =>
          db
            .from("company_costs")
            .select(campi)
            .eq("company_id", azienda)
            .eq("order_id", orderId)
            .is("annullato_il", null)
            .order("id")
            .range(da, a),
        ),
        allPaymentRows<CostoDellaVoce>((da, a) =>
          db
            .from("company_costs")
            .select(campi)
            .eq("company_id", azienda)
            .contains("allocations", JSON.stringify([{ order_id: orderId }]))
            .is("annullato_il", null)
            .order("id")
            .range(da, a),
        ),
      ]);
      const costi = await costiPerDestinazione(
        db,
        [...new Map([...diretti, ...ripartiti].map((c) => [c.id, c])).values()],
        orderId,
      );
      const ambigui = new Set<string>();
      const fatture = new Map<string, DocumentoCosto>();
      for (let i = 0; i < costi.length; i += 100) {
        const blocco = costi.slice(i, i + 100).map((c) => c.id);
        const colonne =
          "id, company_cost_id, numero_fattura, data_fattura" +
          (conRighe ? ",cedente_ragione_sociale,righe,conti_righe" : "");
        const righe = await allPaymentRows<Fattura>((da, a) =>
          db
            .from("fatture_ricevute")
            .select(colonne)
            .eq("company_id", azienda)
            .in("company_cost_id", blocco)
            .order("id")
            .range(da, a),
        );
        for (const f of righe) {
          if (fatture.has(f.company_cost_id)) {
            ambigui.add(f.company_cost_id);
            continue;
          }
          fatture.set(f.company_cost_id, {
            id: f.id,
            numero: f.numero_fattura,
            data: f.data_fattura,
            fornitore: f.cedente_ragione_sociale,
            righe: f.righe,
            conti: f.conti_righe,
          });
        }
      }
      for (const id of ambigui) fatture.delete(id);
      return { costi, fatture };
    },
  });
}

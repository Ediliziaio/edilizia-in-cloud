import { usePermissions } from "@/hooks/usePermissions";
import { costiPersonale } from "@/lib/authorization/consultazioniAccess";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { allPaymentRows } from "@/hooks/useSupplierPayments";
import { documentiDb as db } from "@/lib/ddt/documentiPersistenti";
import { costiPerDestinazione } from "@/lib/orders/quoteCostoCommessa";
import { quotaDellaCommessa, type CostoDellaVoce } from "@/lib/orders/filtroDettaglioConto";

export type DocumentoCosto = {
  id: string;
  numero: string | null;
  iva?: number | null;
  imponibile?: number | null;
  totale?: number | null;
  quota?: number | null;
  tipo?: string | null;
  data: string | null;
  fornitore?: string | null;
  righe?: unknown;
  conti?: Record<string, string> | null;
};
type Fattura = {
  id: string;
  company_cost_id: string;
  numero_fattura: string | null;
  iva_totale?: number | null;
  imponibile_totale?: number | null;
  totale_documento?: number | null;
  tipo_documento?: string | null;
  data_fattura: string | null;
  cedente_ragione_sociale?: string | null;
  righe?: unknown;
  conti_righe?: Record<string, string> | null;
};

export function useDocumentiCostoCommessa(orderId: string, richiediRighe: boolean) {
  const permissions = costiPersonale(usePermissions());
  const autorizzato = !!permissions.canViewCosts && !permissions.isLoading && !permissions.loadError && !permissions.actionPolicyInvalid;
  const conRighe = autorizzato && richiediRighe && !!permissions.canViewOrderPayables;
  const { effectiveCompany, user } = useAuth();
  const azienda = effectiveCompany?.id;
  return useQuery({
    queryKey: ["company-costs", "commessa-dettaglio-voce", orderId, azienda, user?.id, conRighe, autorizzato, permissions.actionPermissionsRevision],
    enabled: autorizzato && !!orderId && !!azienda,
    staleTime: 60_000,
    queryFn: async () => {
      if (!autorizzato || !azienda || !orderId) throw new Error("Accesso negato");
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
      const perId = new Map(costi.map((c) => [c.id, c]));
      const ambigui = new Set<string>();
      const fatture = new Map<string, DocumentoCosto>();
      for (let i = 0; i < costi.length; i += 100) {
        const blocco = costi.slice(i, i + 100).map((c) => c.id);
        const colonne =
          "id, company_cost_id, numero_fattura, data_fattura" +
          (conRighe
            ? ",cedente_ragione_sociale,righe,conti_righe,iva_totale,imponibile_totale,totale_documento,tipo_documento"
            : "");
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
          const costo = perId.get(f.company_cost_id);
          fatture.set(f.company_cost_id, {
            iva: f.iva_totale,
            imponibile: f.imponibile_totale,
            totale: f.totale_documento,
            quota: costo ? quotaDellaCommessa(costo, orderId) : null,
            tipo: f.tipo_documento,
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

import { acquistiPerFase, ordiniSenzaArticoli, registrazioniPerFase, type RigaOdaFase, type RegistrazioneOda, type CostoDdt } from "@/lib/orders/costiFaseDdt";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { MovimentoMagazzino, RigaAcquisto } from "@/lib/orders/economiaFasi";
import type { RapportinoConMateriali } from "@/lib/distinta/consumiMateriali";
import { leggiRapportiniApprovati } from "@/lib/distinta/rapportiniApprovati";

/**
 * Costi sostenuti per le righe della commessa (06/10/2026): le righe degli
 * ordini d'acquisto già emessi e i movimenti di magazzino, per il costo
 * consuntivo delle fasi (economiaFasi). Gli stessi stati e la stessa regola di
 * v_ordine_marginalita. Si leggono solo con il permesso sui costi.
 * Con i materiali dei rapportini approvati: lo stesso articolo si posa su più
 * fasi, e il suo costo va a ognuna per la parte posata (economiaFasi, posaPerFase).
 * Anche i movimenti SENZA riga di contratto: il materiale che nessuna riga prevedeva porta la
 * fase dichiarata sul rapportino, e senza di loro quel costo non arrivava a nessuna lavorazione
 * (09/12/2026). Prima qui c'era un `.not("order_item_id", "is", null)` che li escludeva.
 */
const STATI_EMESSI = ["inviato", "confermato", "parziale", "ricevuto"];

// purchase_order_items e il filtro sulla tabella collegata non sono nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export function useCostiMaterialiFasi(orderId: string | null | undefined, abilitato: boolean) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: ["costi-materiali-fasi", companyId, orderId],
    enabled: abilitato && !!orderId && !!companyId,
    staleTime: 60_000,
    queryFn: async (): Promise<{
      acquisti: RigaAcquisto[];
      /** Di quale ordine è ogni riga: serve a sapere a chi va un reso. */
      righeOda: Array<{ order_item_id: string | null; purchase_order_id: string }>;
      registrazioniOda: ReturnType<typeof registrazioniPerFase>;
      movimenti: MovimentoMagazzino[];
      rapportini: RapportinoConMateriali[];
    }> => {
      const [acquisti, movimenti, rapportini, valori] = await Promise.all([
        readAllOrderRows<RigaOdaFase>((from, to) => db
          .from("purchase_order_items")
          .select("id, purchase_order_id, order_item_id, quantity, line_total, purchase_orders!inner(status, order_id)")
          // l'azienda oltre alla commessa: chi lavora su più aziende le vede tutte
          .eq("company_id", companyId)
          .eq("purchase_orders.order_id", orderId)
          .in("purchase_orders.status", STATI_EMESSI)
          .order("id").range(from, to)),
        readAllOrderRows<MovimentoMagazzino>((from, to) => db
          .from("warehouse_movements")
          .select("order_item_id, phase_id, movement_type, quantity, unit_cost, rientro_commessa, notes, stock_item_id, lot_number, costo_provvisorio")
          .eq("company_id", companyId).eq("order_id", orderId)
          // Anche i carichi degli ordini della commessa: dicono quale merce prelevata è già pagata
          // con l'ordine (economiaFasi). Come costo o come rientro non contano mai.
          .in("movement_type", ["carico", "scarico"]).order("id").range(from, to)),
        leggiRapportiniApprovati(companyId!, orderId!),
        readAllOrderRows<CostoDdt>((from, to) => supabase
          .rpc("costi_fase_ddt_diretto", { p_order_id: orderId! })
          .order("acquisto").range(from, to)),
      ]);
      const extra = ordiniSenzaArticoli(acquisti);
      const ids = [...extra];
      const costi: RegistrazioneOda[] = [];
      for (let i = 0; i < ids.length; i += 100) {
        costi.push(...await readAllOrderRows<RegistrazioneOda>((from, to) => db
          .from("company_costs")
          .select("id,purchase_order_id,order_work_phase_id,amount")
          .eq("company_id", companyId).eq("order_id", orderId)
          .is("annullato_il", null).is("order_external_team_id", null)
          .in("purchase_order_id", ids.slice(i, i + 100))
          .order("id").range(from, to)));
      }
      return {
        acquisti: acquistiPerFase(acquisti.filter(r => r.order_item_id), valori),
        righeOda: acquisti.map(({ order_item_id, purchase_order_id }) => ({ order_item_id, purchase_order_id })),
        registrazioniOda: registrazioniPerFase(extra, costi),
        movimenti: movimenti.map((m) => ({
          order_item_id: m.order_item_id,
          stock_item_id: m.stock_item_id,
          lot_number: m.lot_number,
          costo_provvisorio: m.costo_provvisorio,
          phase_id: m.phase_id ?? null,
          movement_type: m.movement_type,
          quantity: Number(m.quantity) || 0,
          unit_cost: m.unit_cost != null ? Number(m.unit_cost) : null,
          rientro_commessa: m.rientro_commessa,
          notes: m.notes,
        })),
        rapportini,
      };
    },
  });
}

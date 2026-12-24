import { useRef } from "react";
import { warehouseRequestStorage, WarehouseRequestSlot, warehouseRequestScope, warehouseRpc } from "@/lib/magazzino/protocolloMovimenti";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import { refreshMaterialQueries } from "@/lib/orders/refreshMaterialQueries";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { leggiRapportiniApprovati } from "@/lib/distinta/rapportiniApprovati";

/**
 * Quello che serve per dire quanto di ogni articolo è stato posato
 * (consumiMateriali): i rapportini approvati della commessa, con i loro
 * materiali, e i rientri in magazzino per articolo. Le divisioni tra le fasi
 * (note «Divisione tra le fasi:») non sono rientri: la merce passa da una riga
 * all'altra senza tornare in magazzino.
 */
// warehouse_movements.rientro_commessa non è nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const chiaveConsumi = (orderId: string) => ["consumi-materiali", orderId] as const;

export interface SaldoCantiere {
  riga: string;
  consegnati: number;
  usati: number;
  rientrati: number;
  disponibili: number | null;
}

/**
 * La merce presa dal magazzino senza dire per quale articolo della commessa (al netto dei rientri), per
 * articolo di magazzino: i saldi del database contano solo i prelievi agganciati a una riga.
 */
async function prelieviSenzaRiga(companyId: string, orderId: string): Promise<Map<string, { quantita: number; unita: string | null }>> {
  const netti = new Map<string, number>();
  for (let da = 0; ; da += 500) {
    const { data, error } = await db.from("warehouse_movements").select("id, stock_item_id, movement_type, quantity, notes")
      .eq("company_id", companyId).eq("order_id", orderId).is("order_item_id", null)
      .or("movement_type.eq.scarico,rientro_commessa.is.true").order("id").range(da, da + 499);
    if (error) throw error;
    for (const m of (data ?? []) as Array<{ stock_item_id: string; movement_type: string; quantity: number; notes: string | null }>) {
      // Lo scarico nato dal rapportino approvato è insieme consegna e consumo: in cantiere non resta
      // niente. Contato come sola consegna, 5 sacchi già usati risultavano «5 disponibili».
      if (/^(Divisione tra le fasi:|Dal rapportino del )/.test(m.notes ?? "")) continue;
      const q = Number(m.quantity) || 0;
      netti.set(m.stock_item_id, (netti.get(m.stock_item_id) ?? 0) + (m.movement_type === "scarico" ? q : -q));
    }
    if ((data ?? []).length < 500) break;
  }
  const presi = [...netti].filter(([, q]) => q > 0);
  const unita = new Map<string, string | null>();
  for (let i = 0; i < presi.length; i += 100) {
    const { data, error } = await db.from("warehouse_stock").select("id, unita_misura")
      .eq("company_id", companyId).in("id", presi.slice(i, i + 100).map(([id]) => id));
    if (error) throw error;
    for (const s of (data ?? []) as Array<{ id: string; unita_misura: string | null }>) unita.set(s.id, s.unita_misura);
  }
  return new Map(presi.map(([id, quantita]) => [id, { quantita, unita: unita.get(id) ?? null }]));
}

export function useConsumiMateriali(orderId: string | null | undefined, leggiSaldi = false, aggiornaAllaApertura = false) {
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: [...chiaveConsumi(orderId ?? ""), companyId, user?.id, leggiSaldi],
    enabled: !!orderId && !!companyId,
    ...(aggiornaAllaApertura ? { refetchOnMount: "always" as const } : {}),
    staleTime: 60_000,
    queryFn: async () => {
      const rapportini = await leggiRapportiniApprovati(companyId!, orderId!);
      const saldi = new Map<string, SaldoCantiere>();
      let prelievi = new Map<string, { quantita: number; unita: string | null }>();
      if (leggiSaldi) {
        for (let da = 0; ; da += 500) {
          const { data, error } = await supabase.rpc("saldi_materiali_cantiere", { p_order_id: orderId! })
            .order("riga").range(da, da + 499);
          if (error) return { rapportini, saldi: new Map<string, SaldoCantiere>(), prelievi, erroreSaldi: true };
          for (const saldo of data ?? []) saldi.set(saldo.riga, saldo);
          if (!data || data.length < 500) break;
        }
        prelievi = await prelieviSenzaRiga(companyId!, orderId!);
      }
      return { rapportini, saldi, prelievi, erroreSaldi: false };
    },
  });
}

/**
 * Fa rientrare in magazzino quello che il cantiere non ha posato: la commessa
 * paga il materiale rimasto in cantiere. Il protocollo 2 attribuisce ogni reso
 * all’uscita originale, con decimali e matricole; il servizio precedente mantiene
 * il proprio flusso per le righe non ancora migrate.
 */
export function useRientroMateriale(orderId: string) {
  const { effectiveCompany, user } = useAuth();
  const slots = useRef(new Map<string, WarehouseRequestSlot>());
  const qc = useQueryClient();
  return useMutation({
    // giaRientrati: quanti ne vedeva rientrati chi decide. Se nel frattempo è cambiato il database si ferma:
    // lo stesso avanzo non rientra due volte da due schede o da due colleghi.
    mutationFn: async (p: { riga: string; quantita: number; magazzino: string | null; giaRientrati: number;
      protocolVersion?: 2; stockItemId?: string; orderItemId?: string | null; serialNumbers?: string[] }) => {
      let data: unknown;
      if (p.protocolVersion === 2) {
        if (!effectiveCompany?.id || !p.stockItemId) throw new Error("Origine del materiale non verificata.");
        const scope = warehouseRequestScope(effectiveCompany.id, user?.id, "reso");
        if (!slots.current.has(scope)) slots.current.set(scope, new WarehouseRequestSlot(scope, warehouseRequestStorage()));
        const slot = slots.current.get(scope)!;
        const payload = { p_order_id: orderId, p_stock_item_id: p.stockItemId, p_order_item_id: p.orderItemId ?? null,
          p_quantity: p.quantita, p_serial_numbers: p.serialNumbers ?? [], p_expected_returned: p.giaRientrati };
        try {
          const result = await warehouseRpc("warehouse_return_material_v2", { ...payload, p_request_id: slot.request(payload) });
          if (result.error) throw result.error;
          data = result.data;
          if (!(data as { quantita?: number })?.quantita) throw new Error("Esito reso non disponibile: verifica i movimenti prima di riprovare.");
          slot.succeeded();
        } catch (error) { slot.failed(error); throw error; }
      } else {
        const result = await db.rpc("materiale_rientro_magazzino", { p_riga: p.riga, p_quantita: p.quantita, p_magazzino: p.magazzino, p_gia_rientrati: p.giaRientrati });
        if (result.error) throw result.error;
        data = result.data;
      }
      return data as { quantita: number; rientrati: number; warehouse_id: string };
    },
    onSuccess: (r) => {
      toast.success(`${Number(r.quantita).toLocaleString("it-IT", { useGrouping: true })} ${r.quantita === 1 ? "rientrato" : "rientrati"} in magazzino. Il reso è collegato al prelievo di origine.`);
      for (const k of [chiaveConsumi(orderId), ["materiali-per-fase", orderId], ["order-items", orderId], ["costi-materiali-fasi"],
        ["marginalita-cantieri"], ["marginalita-widget"], ["order-material-usage"], ["warehouses"], ["warehouse-stock"],
        // Il conto economico della commessa legge v_ordine_marginalita da qui (useOrderEconomicsBase).
        ["order-economics-canonical", orderId]]) {
        void qc.invalidateQueries({ queryKey: k });
      }
      qc.invalidateQueries({ queryKey: queryKeys.warehouse.all });
      qc.invalidateQueries({ queryKey: ["magazzino-live"] });
      refreshMaterialQueries(qc);
    },
    onError: (e: Error) => toast.error(e.message || "Rientro non registrato"),
  });
}


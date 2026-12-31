/** Cosa può scaricare dal magazzino una bolla creata dalla commessa, e le uscite già fatte da collegare. */
import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { aggiornaSaldi } from "@/lib/magazzino/aggiornaSaldi";
import { disponibilePerCommessa, sommaPrenotato } from "@/lib/magazzino/prenotatoCommessa";
import { unitaConsumoConfrontabile } from "@/lib/distinta/consumiMateriali";
import { testoDelNumero } from "@/lib/parseDecimalIT";

export interface ArticoloDaScaricare {
  /** Riga di commessa: è anche l'id della riga della bolla. */
  id: string; stock_item_id: string; nome: string; unita: string; magazzino: string;
  aMatricola: boolean; aPezzi: boolean; disponibile: number; uscito: number;
  /** Quantità proposta, vuota se le unità non si confrontano o è già tutto uscito. */
  proposta: string;
}
export interface UscitaDaCollegare { id: string; numero: string; data: string; articoli: number }

export function useMagazzinoBollaCommessa(orderId: string, companyId: string | undefined, attivo: boolean) {
  return useQuery({
    queryKey: ["magazzino-bolla-commessa", companyId, orderId],
    enabled: attivo && !!companyId && !!orderId,
    staleTime: 0,
    queryFn: async () => {
      const [righe, uscite] = await Promise.all([
        supabase.from("order_items").select("id, stock_item_id, quantity, unita_misura, fulfillment_status, warehouse_reserved_quantity")
          .eq("order_id", orderId).not("stock_item_id", "is", null).order("id").limit(1000),
        supabase.from("warehouse_uscite").select("id, numero, data, righe")
          .eq("company_id", companyId!).eq("order_id", orderId).eq("stato", "registrata").order("created_at", { ascending: false }).limit(50),
      ]);
      if (righe.error) throw righe.error;
      if (uscite.error) throw uscite.error;
      const daCollegare: UscitaDaCollegare[] = (uscite.data ?? []).map((u) => ({ id: u.id, numero: u.numero, data: u.data, articoli: Array.isArray(u.righe) ? u.righe.length : 0 }));
      const ids = [...new Set((righe.data ?? []).map((r) => r.stock_item_id!))];
      if (!ids.length) return { articoli: [] as ArticoloDaScaricare[], uscite: daCollegare };
      const [scorte, movimenti] = await Promise.all([
        supabase.from("warehouse_stock").select("id, name, unita_misura, tracking_mode, quantity_available, warehouses(name)").eq("company_id", companyId!).in("id", ids),
        supabase.from("warehouse_movements").select("stock_item_id, movement_type, quantity, rientro_commessa").eq("company_id", companyId!).eq("order_id", orderId).in("stock_item_id", ids).limit(1000),
      ]);
      if (scorte.error) throw scorte.error;
      if (movimenti.error) throw movimenti.error;
      // Il netto già uscito si toglie dalle righe nell'ordine in cui sono: non si scarica due volte la stessa merce.
      const uscito = new Map<string, number>();
      for (const m of movimenti.data ?? []) {
        const segno = m.movement_type === "scarico" ? 1 : m.movement_type === "carico" && m.rientro_commessa ? -1 : 0;
        uscito.set(m.stock_item_id!, (uscito.get(m.stock_item_id!) ?? 0) + segno * Number(m.quantity ?? 0));
      }
      const prenotato = sommaPrenotato(righe.data ?? []);
      const perId = new Map((scorte.data ?? []).map((s) => [s.id, s]));
      const libero = new Map((scorte.data ?? []).map((s) => [s.id, disponibilePerCommessa(s, prenotato)]));
      const articoli = (righe.data ?? []).flatMap((r): ArticoloDaScaricare[] => {
        const s = perId.get(r.stock_item_id!);
        if (!s) return [];
        const stessaUnita = unitaConsumoConfrontabile(r.unita_misura) === unitaConsumoConfrontabile(s.unita_misura);
        const gia = stessaUnita ? Math.max(0, Math.min(Number(r.quantity ?? 0), uscito.get(s.id) ?? 0)) : 0;
        if (gia) uscito.set(s.id, (uscito.get(s.id) ?? 0) - gia);
        const aPezzi = unitaConsumoConfrontabile(s.unita_misura) === "pz";
        const disponibile = libero.get(s.id) ?? 0;
        let q = stessaUnita && s.tracking_mode !== "serialized" ? Math.min(Number(r.quantity ?? 0) - gia, disponibile) : 0;
        q = Number((aPezzi ? Math.floor(q) : q).toPrecision(12));
        if (q > 0) libero.set(s.id, disponibile - q);
        return [{ id: r.id, stock_item_id: s.id, nome: s.name, unita: s.unita_misura ?? "pz", magazzino: s.warehouses?.name ?? "",
          aMatricola: s.tracking_mode === "serialized", aPezzi, disponibile: disponibilePerCommessa(s, prenotato), uscito: gia, proposta: q > 0 ? testoDelNumero(q) : "" }];
      });
      return { articoli, uscite: daCollegare };
    },
  });
}

export type MagazzinoDellaBolla =
  | { tipo: "scarica"; righe: { stock_item_id: string; order_item_id: string; quantity: number }[] }
  | { tipo: "collega"; uscitaId: string };

/** Ripetere dopo un errore di rete è sicuro: la richiesta tiene lo stesso numero e il server non scarica due volte. */
export function useMagazzinoDellaBolla(companyId: string | undefined) {
  const qc = useQueryClient();
  const richieste = useRef(new Map<string, string>());
  return useMutation({
    mutationFn: async ({ documentoId, scelta }: { documentoId: string; scelta: MagazzinoDellaBolla }) => {
      const chiave = documentoId + JSON.stringify(scelta);
      if (!richieste.current.has(chiave)) richieste.current.set(chiave, crypto.randomUUID());
      const { data, error } = scelta.tipo === "collega"
        ? await supabase.rpc("bolla_collega_uscita", { p_documento_id: documentoId, p_uscita_id: scelta.uscitaId })
        : await supabase.rpc("bolla_scarica_magazzino", { p_documento_id: documentoId, p_righe: scelta.righe, p_request_id: richieste.current.get(chiave)! });
      if (error) throw error;
      const uscite = (data as { uscite?: { numero: string }[] } | null)?.uscite;
      if (!uscite?.length) throw new Error("Esito dello scarico non disponibile. Riprova: il magazzino non viene scaricato due volte.");
      return uscite;
    },
    onSuccess: () => {
      if (companyId) aggiornaSaldi(qc, companyId);
      for (const chiave of ["warehouse-uscite", "warehouse-uscite-order", "order-material-usage", "magazzino-bolla-commessa"]) void qc.invalidateQueries({ queryKey: [chiave] });
    },
  });
}

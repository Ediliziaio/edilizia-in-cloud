import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";

/** La funzione è nuova e `types.ts` non la conosce ancora: si rigenera dal database, non a mano. */
const db = supabase as unknown as { rpc: (f: string, a: object) => Promise<{ data: unknown; error: Error | null }> };

/** Merce arrivata in cantiere con bolla diretta e non ancora fatturata.
 *
 * NON è un costo: il costo nasce con la fattura del fornitore, e il margine della commessa non
 * la conosce. È l'avviso di una spesa già certa che sta per arrivare — oggi invisibile.
 *
 * Il totale arriva da una funzione del database, non da una lettura di `ddt_righe`: così lo
 * vede anche chi segue la commessa senza avere davanti i prezzi dei fornitori riga per riga.
 * Il permesso vero lo controlla comunque il database (puo_vedere_costi); qui si evita solo di
 * chiedere un numero che verrebbe rifiutato. */
export interface MerceDaFatturare {
  importo: number;
  bolle: number;
  /** Righe senza importo né prezzo: il totale è per difetto, non è merce gratis. */
  righeSenzaValore: number;
  /** La fattura è arrivata, ma il suo costo non è su questa commessa: quasi sempre una
   * fattura che copre più cantieri, che un costo solo non sa dividere. Non è un'attesa:
   * è un lavoro da fare. Senza distinguerlo il materiale spariva da tutte e due le parti. */
  importoFuori: number;
  bolleFuori: number;
}

export function useMerceDaFatturare(orderId: string | undefined, ambito?: string) {
  const { canViewCosts, canManagePurchasing } = usePermissions();
  return useQuery({
    queryKey: ["merce-da-fatturare", orderId, ...(ambito ? [ambito] : [])],
    enabled: !!orderId && (canViewCosts || canManagePurchasing),
    staleTime: 60_000,
    queryFn: async (): Promise<MerceDaFatturare> => {
      const { data, error } = await db.rpc("commessa_merce_da_fatturare", { p_order_id: orderId });
      if (error) throw error;
      const riga = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
      return {
        importo: Number(riga?.importo ?? 0),
        bolle: Number(riga?.bolle ?? 0),
        righeSenzaValore: Number(riga?.righe_senza_valore ?? 0),
        importoFuori: Number(riga?.importo_fuori ?? 0),
        bolleFuori: Number(riga?.bolle_fuori ?? 0),
      };
    },
  });
}

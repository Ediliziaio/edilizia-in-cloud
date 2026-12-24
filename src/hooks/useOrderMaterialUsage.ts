import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { allPaymentRows } from './useSupplierPayments';
import { materialUsage, type DirectDelivery } from '@/lib/orders/materialUsage';

/** Inizio delle note dei movimenti scritti da dividi_scarico_magazzino. */
export const NOTA_DIVISIONE_FASI = 'Divisione tra le fasi:';

export function useOrderMaterialUsage(companyId: string | null | undefined, orderId: string) {
  return useQuery({
    queryKey: ['order-material-usage', orderId, companyId],
    enabled: !!companyId && !!orderId,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const [moves, reports, righe, dirette, righeOrdini] = await Promise.all([
        allPaymentRows((from, to) => supabase.from('warehouse_movements')
          .select('id,stock_item_id,movement_type,quantity,unit_cost,notes').eq('company_id', companyId!)
          .eq('order_id', orderId)
          // gli arrivi da ordine d'acquisto non sono resi dal cantiere
          .or('movement_type.eq.scarico,rientro_commessa.is.true').order('id').range(from, to)),
        allPaymentRows((from, to) => supabase.from('campo_rapportini')
          .select('id,stato,materiali_usati').eq('company_id', companyId!).eq('order_id', orderId)
          .eq('stato', 'approvato').order('id').range(from, to)),
        allPaymentRows((from, to) => supabase.from('order_items')
          .select('id,stock_item_id,name,unita_misura').eq('order_id', orderId).order('id').range(from, to)),
        // Le bolle confermate «in cantiere» non fanno un movimento di magazzino: senza, la merce arrivata
        // dal fornitore non compariva qui e «Articoli e misure» diceva un'altra quantità (23/12/2026).
        allPaymentRows((from, to) => supabase.from('ddt_consegne')
          .select('id,tipo,quantita,unita_misura,order_item_id,purchase_order_item_id,ddt_righe(descrizione)').eq('company_id', companyId!)
          .eq('order_id', orderId).eq('destinazione', 'cantiere').order('id').range(from, to)),
        allPaymentRows((from, to) => supabase.from('purchase_order_items')
          .select('id,order_item_id,stock_item_id,quantity,line_total,purchase_orders!inner(order_id,status)').eq('company_id', companyId!)
          .eq('purchase_orders.order_id', orderId).neq('purchase_orders.status', 'annullato').order('id').range(from, to)),
      ]);
      // I rapportini scritti dall'ufficio dicono l'articolo della commessa, non il prodotto di magazzino.
      const magazzinoDellaRiga = Object.fromEntries(righe.filter(r => r.stock_item_id).map(r => [r.id, r.stock_item_id as string]));
      const ids = [...new Set([...moves.map(m => m.stock_item_id), ...Object.values(magazzinoDellaRiga), ...righeOrdini.flatMap(r => r.stock_item_id ? [r.stock_item_id] : []), ...reports.flatMap(r =>
        Array.isArray(r.materiali_usati) ? r.materiali_usati.flatMap(m => m && typeof m === 'object' && !Array.isArray(m) && typeof m.stock_item_id === 'string' ? [m.stock_item_id] : []) : [])])];
      const names: Record<string, string> = {};
      const unita: Record<string, string | null> = {};
      for (let i = 0; i < ids.length; i += 50) {
        const stock = await allPaymentRows((from, to) => supabase.from('warehouse_stock').select('id,name,unita_misura')
          .eq('company_id', companyId!).in('id', ids.slice(i, i + 50)).order('id').range(from, to));
        for (const row of stock) { names[row.id] = row.name; unita[row.id] = row.unita_misura; }
      }
      // La divisione di una voce tra le fasi sposta la merce da una riga all'altra: non è uscita
      // né rientrata dal cantiere, quindi non entra in Consegnato e Reso.
      const movimenti = moves.filter(m => !(m.notes ?? '').startsWith(NOTA_DIVISIONE_FASI));
      return materialUsage(movimenti, reports, names, magazzinoDellaRiga, {
        dirette: dirette.map((c): DirectDelivery => ({ ...c, descrizione: c.ddt_righe?.descrizione ?? null })),
        righeOrdini, unita,
        articoli: Object.fromEntries(righe.map(r => [r.id, { name: r.name, unit: r.unita_misura }])),
      });
    },
  });
}

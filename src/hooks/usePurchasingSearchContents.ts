import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuth } from '@/contexts/AuthContext';
import { withAbortableClientTimeout } from '@/lib/query-timeout';
import type { PurchasingSearchUnits } from '@/lib/acquisti/documentSearchFields';

type TextRow = Record<string, unknown>;
const PAGE = 500;
const MAX_ROWS = 20_000;
export class PurchasingSearchError extends Error {
  constructor(public readonly kind: 'too-broad'|'unauthorized'|'unavailable', message: string) { super(message); }
}

/** All child pages for explicit visible parents, never a truncatable nested embed. */
export async function readPurchasingSearchRows(table: string, columns: string, parentColumn: string, parents: readonly string[], companyId: string, signal: AbortSignal): Promise<TextRow[]> {
  const batches = Array.from({length:Math.ceil(parents.length/100)}, (_,index) => parents.slice(index*100,index*100+100));
  const results: TextRow[][] = new Array(batches.length);
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  if(signal.aborted) cancel(); else signal.addEventListener('abort',cancel,{once:true});
  let cursor=0,total=0;
  try {
    // Independent parent batches overlap; each batch retains stable sequential pagination.
    await Promise.all(Array.from({length:Math.min(3,batches.length)},async()=>{
      while(cursor<batches.length){
        const index=cursor++, rows:TextRow[]=[];
        for(let from=0;;from+=PAGE){
          const {data,error}=await withAbortableClientTimeout(requestSignal=>supabase.from(table as never).select(columns)
            .eq('company_id',companyId).in(parentColumn,batches[index])
            .order('id').range(from,from+PAGE-1).abortSignal(requestSignal),'Ricerca contenuti acquisti',12_000,controller.signal);
          if(error) throw new PurchasingSearchError(error.code==='42501'?'unauthorized':'unavailable',error.code==='42501'?'Non hai accesso ai contenuti di questi documenti.':'Contenuti della ricerca non disponibili. Riprova.');
          if(!Array.isArray(data)) throw new PurchasingSearchError('unavailable','Contenuti della ricerca non disponibili. Riprova.');
          total+=data.length;
          if(total>MAX_ROWS) throw new PurchasingSearchError('too-broad','La ricerca supera 20.000 righe. Seleziona meno documenti con i filtri dell’elenco, poi riprova.');
          rows.push(...data as unknown as TextRow[]);
          if(data.length<PAGE) break;
        }
        results[index]=rows;
      }
    }));
    return results.flat();
  } catch(error) {
    controller.abort();
    throw error;
  } finally {
    signal.removeEventListener('abort',cancel);
  }
}
const textFields = (row: TextRow) => ['description','descrizione','sku','notes','note','misure_testo','riferimento','colore','apertura','unit_of_measure','unita_misura'].map(field => row[field]);
export function buildPurchasingSearchContents(kind: 'oda' | 'rfq', items: TextRow[], suppliers: TextRow[] = [], quotes: TextRow[] = []): Map<string, PurchasingSearchUnits> {
  const result = new Map<string, unknown[][]>();
  const add = (id: unknown, fields: unknown[]) => { if (typeof id!=='string') return; const group=result.get(id) ?? []; group.push(fields); result.set(id,group); };
  for (const item of items) add(item[kind==='oda'?'purchase_order_id':'rfq_id'],textFields(item));
  if (kind==='rfq') {
    const itemById = new Map(items.map(item=>[item.id,item]));
    const supplierById = new Map(suppliers.map(row=>[row.id,row]));
    for (const row of suppliers) {
      const contact = row.suppliers && typeof row.suppliers==='object' ? row.suppliers as TextRow : {};
      add(row.rfq_id,[contact.name,contact.email,row.note,row.disponibilita_note,row.condizioni_pagamento,row.validita_offerta]);
    }
    for (const quote of quotes) {
      const item=itemById.get(quote.rfq_item_id), supplier=supplierById.get(quote.rfq_supplier_id);
      if (!item || !supplier || item.rfq_id!==supplier.rfq_id) continue;
      const contact=supplier.suppliers && typeof supplier.suppliers==='object' ? supplier.suppliers as TextRow : {};
      add(item.rfq_id,[...textFields(item),quote.note,contact.name]);
    }
  }
  return result;
}
function usePurchasingSearchContents(kind: 'oda'|'rfq', parentIds: readonly string[], enabled: boolean) {
  const auth=useAuth();
  const companyId=auth.effectiveCompany?.id;
  const permissions=usePermissions();
  const allowed=permissions.isAdmin || permissions.canViewOrders || permissions.canManagePurchasing || auth.role==='accountant';
  const permissionsReady=!permissions.isLoading && !permissions.loadError;
  const active=enabled && !!companyId && allowed && permissionsReady;
  const permissionScope=[permissions.isAdmin,permissions.canViewOrders,permissions.canManagePurchasing,permissions.canViewCosts,permissions.solaLettura,permissions.isLoading,permissions.loadError];
  const idsKey=[...new Set(parentIds)].sort().join(',');
  const ids=useMemo(()=>idsKey ? idsKey.split(',') : [],[idsKey]);
  const query=useQuery({
    queryKey:[kind==='oda'?'purchase-orders':'supplier-rfqs',companyId,'search-contents-v1',auth.user?.id,auth.role,auth.userRoles?.join(','),auth.viewAsRole,auth.viewAsUserId,permissionScope,idsKey,active],
    enabled:active && ids.length>0,
    queryFn:async({signal})=>{
      if(kind==='oda') return buildPurchasingSearchContents(kind,await readPurchasingSearchRows('purchase_order_items','id, purchase_order_id, description, sku, notes, misure_testo, riferimento, colore, apertura, unit_of_measure','purchase_order_id',ids,companyId!,signal));
      const [items,suppliers]=await Promise.all([
        readPurchasingSearchRows('supplier_rfq_items','id, rfq_id, descrizione, sku, note, misure_testo, riferimento, colore, apertura, unita_misura','rfq_id',ids,companyId!,signal),
        readPurchasingSearchRows('supplier_rfq_suppliers','id, rfq_id, note, disponibilita_note, condizioni_pagamento, validita_offerta, suppliers(name, email)','rfq_id',ids,companyId!,signal),
      ]);
      const quotes=await readPurchasingSearchRows('supplier_rfq_quotes','id, rfq_supplier_id, rfq_item_id, note','rfq_supplier_id',suppliers.map(row=>String(row.id)),companyId!,signal);
      return buildPurchasingSearchContents(kind,items,suppliers,quotes);
    },
    retry:false,staleTime:0,gcTime:0,meta:{persist:false},
  });
  const empty=active && ids.length===0;
  const blocked=enabled && !!companyId && permissionsReady && !allowed;
  const ready=empty || (active && !query.isError && !query.isFetching && !!query.data);
  const emptyData=useMemo(()=>new Map<string,PurchasingSearchUnits>(),[]);
  return {...query,data:ready ? query.data ?? emptyData : undefined, error:!enabled?null:permissions.loadError?new PurchasingSearchError('unavailable','Permessi non disponibili. Ricarica la pagina e riprova.'):blocked?new PurchasingSearchError('unauthorized','Non hai accesso ai contenuti di questi documenti.'):query.error, isError:enabled && (!!permissions.loadError || (permissionsReady && (blocked || query.isError))), isSearching:enabled && !permissions.loadError && (!!permissions.isLoading || (active && !empty && (query.isPending || query.isFetching)))};
}
export const usePurchaseOrderSearchContents = (ids: readonly string[], enabled: boolean) => usePurchasingSearchContents('oda',ids,enabled);
export const useSupplierRfqSearchContents = (ids: readonly string[], enabled: boolean) => usePurchasingSearchContents('rfq',ids,enabled);

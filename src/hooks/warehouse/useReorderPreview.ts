import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useWarehouseProtocol, type ReorderCandidate } from './useWarehouseOperations';
import { warehouseRpc } from '@/lib/magazzino/protocolloMovimenti';

export function useReorderPreview(companyId: string, warehouseId: string | null, showCosts: boolean) {
 const protocol = useWarehouseProtocol(companyId);
 const v3 = !!protocol.data?.reorder;
 const candidates=useQuery({queryKey:['warehouse','reorder-preview',companyId,warehouseId,protocol.data?.version,showCosts],enabled:!!protocol.data,retry:false,staleTime:0,queryFn:async():Promise<ReorderCandidate[]>=>{
  if(v3){const r=await warehouseRpc('warehouse_reorder_preview_v3',{p_company_id:companyId,p_warehouse_id:warehouseId});if(r.error)throw r.error;
    if(!Array.isArray(r.data)) throw new Error("Anteprima non disponibile");
    return (r.data as ReorderCandidate[]).map(row => showCosts ? row : {...row, unitCost:null});}
  const r=await warehouseRpc('get_low_stock_alerts',{p_company_id:companyId});if(r.error)throw r.error;
  const alerts=r.data as {stock_item_id:string;name:string;quantity_available:number;min_stock_level:number;deficit:number;supplier_name:string|null}[];
  if(!alerts.length)return [];
  const meta=await supabase.from('warehouse_stock').select(`id,supplier_id,warehouse_id,unita_misura,tracking_mode${showCosts?',unit_cost':''}`).eq('company_id',companyId).in('id',alerts.map(a=>a.stock_item_id));if(meta.error)throw meta.error;
  const map=new Map((meta.data as unknown as {id:string;supplier_id:string|null;warehouse_id:string|null;unita_misura:string|null;tracking_mode:string;unit_cost?:number}[]).map(s=>[s.id,s]));
  return alerts.map(a=>{const s=map.get(a.stock_item_id);return {stockItemId:a.stock_item_id,name:a.name,warehouseId:s?.warehouse_id??null,unit:s?.unita_misura??null,tracking:s?.tracking_mode??'fungible',available:Number(a.quantity_available),reserved:0,minLevel:Number(a.min_stock_level),incoming:0,deficit:Number(a.deficit),suggested:Math.ceil(Number(a.deficit)),supplierId:s?.supplier_id??null,supplierName:a.supplier_name,unitCost:s?.unit_cost??null};});
 }});
 return { protocol, candidates, v3 };
}

export function daRiassortire(rows: ReorderCandidate[], warehouseId: string | null, visibili: Set<string>) {
  return rows.filter(r => visibili.has(r.stockItemId) && (!warehouseId || r.warehouseId === warehouseId)
    && r.deficit > 0 && r.suggested > 0);
}

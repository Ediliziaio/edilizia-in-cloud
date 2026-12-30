import { supabase } from "@/integrations/supabase/client";
import { operationalMaterialCoverage, type OperationalMaterial } from "@/lib/operations/materialCoverage";
import { normalizzaUnitaConfronto } from "@/lib/ddt/unitaConfronto";
import type { ProcurementCoverage } from "@/lib/orders/materialProcurement";

export function controllaFornitura(item:OperationalMaterial,ordini:ProcurementCoverage[],unita:string,quantita:number){
  if(!item.unita_misura || normalizzaUnitaConfronto(item.unita_misura)!==normalizzaUnitaConfronto(unita) || item.quantity!==quantita)
    throw new Error("Unità o quantità diversa dalla commessa. Controlla la riga.");
  const risultato=operationalMaterialCoverage(item,{state:"ready",data:ordini},{today:new Date().toISOString().slice(0,10)});
  const q=risultato.quantities;
  if(!q||risultato.state!=="verified"||q.stockOutsideReservation>0||q.purchaseDrafted>0)
    throw new Error("Verifica in commessa le scorte impegnate, gli ordini in bozza o le unità.");
  const disponibile=Math.round((q.reserved+q.supplierReceived)*1000)/1000;
  const ordinato=Math.round((q.required-q.procurementRemaining-disponibile)*1000)/1000;
  if(ordinato<0||Math.abs(q.procurementRemaining*1000-Math.round(q.procurementRemaining*1000))>0.00001
      ||q.purchaseIssued>q.required || q.purchaseIssued+q.reserved>q.required+0.000001)
    throw new Error("Controlla le quantità coperte prima di richiedere altro materiale.");
  return {disponibile:String(disponibile),ordinato:String(ordinato),nome:item.name};
}

export async function leggiFornitura(azienda:string,commessa:string,sku:string,unita:string,quantita:number){
  const segnale=AbortSignal.timeout(15000);
  const righe=await supabase.from("order_items")
    .select("id,order_id,name,product_code,status,quantity,quantity_received,unita_misura,stock_item_id,warehouse_supply_quantity,warehouse_reserved_quantity,fulfillment_status,measure_status,axis_selections,misure_da_ordinare,misure_preventivo,posizioni,order:orders!order_items_order_id_fkey!inner(company_id)")
    .eq("order.company_id",azienda).eq("order_id",commessa).eq("product_code",sku).limit(2).abortSignal(segnale);
  if(righe.error||righe.data?.length!==1)throw new Error("Serve una sola riga visibile con questo codice in commessa.");
  const item=righe.data[0];
  const ordini=await supabase.from("purchase_order_items")
    .select("id,order_item_id,quantity,quantity_received,unit_of_measure,purchase_orders!inner(id,oda_number,status,issue_date,expected_delivery_date,actual_delivery_date)",{count:"exact"})
    .eq("company_id",azienda).eq("purchase_orders.company_id",azienda).eq("order_item_id",item.id).limit(500).abortSignal(segnale);
  if(ordini.error||!ordini.data||ordini.count!==ordini.data.length)throw new Error("Ordini incompleti. Verifica gli acquisti.");
  return controllaFornitura(item as unknown as OperationalMaterial,ordini.data as unknown as ProcurementCoverage[],unita,quantita);
}

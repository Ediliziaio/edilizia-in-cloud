import { z } from "zod";
import { coordinate } from "../../../shared/mappa-operativa/calcoli";
import { supabase } from "@/integrations/supabase/client";
import { operationalMaterialCoverage, type OperationalMaterial } from "./materialCoverage";
import type { ProcurementCoverage } from "@/lib/orders/materialProcurement";
import { fontiNonVerificate, giornoOperativoValido, UUID_OPERATIVO, valutaProntezza, type FonteStato, type MotivoProntezza, type ProntezzaCommessa } from "./readiness";
import { motiviMaterialiNativi, motiviRisorseNative } from "./resourceReadiness";
import { statoPianoMezzo } from "@/lib/mezzi/pianoCantiere";
import type { Giornata, Intervento } from "@/lib/programmazione/giornata";
import type { ProblemaGiornate } from "@/lib/programmazione/salvataggi";

export const MAX_READINESS_ORDERS = 100;
export interface SnapshotProgrammaOperativo { companyId:string; giorno:string; versione:number; stato:"bozza"|"pubblicata"; modificataDopo:boolean; interventi:Intervento[] }
export interface EsitoProntezzaOperativa { evaluatedAt:string; byOrder:Record<string,ProntezzaCommessa>; programmaConfermato:SnapshotProgrammaOperativo|null; orderIdsConfermati:string[]; ordiniConfermati:Record<string,{codice:string|null;descrizione:string|null;punto?:{lat:number;lng:number}|null;indirizzo?:string|null}> }
export interface PermessiProntezza { programma: boolean; risorse: boolean; mezzi: boolean; materiali: boolean }
const uuid = z.string().regex(UUID_OPERATIVO);
/** «24:00» è la fine di un turno che passa la mezzanotte: il server la salva così. */
const time = z.string().regex(/^(?:(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?|24:00(?::00)?)$/).nullable();
const intervento = z.object({ id:uuid, tipo:z.enum(["commessa","sopralluogo","manutenzione","commissione","altro"]), orderId:uuid.nullable(), persone:z.array(uuid).max(500), mezzi:z.array(uuid).max(100), capoId:uuid.nullable(), inizio:time, fine:time,
  titolo:z.string(), codice:z.string().nullable(), indirizzo:z.string().nullable(), faseId:uuid.nullable(), note:z.string().nullable(), esterni:z.array(uuid).optional(), servono:z.number().int().positive().nullable().optional(), richiede:z.array(z.string()).optional(),punto:z.object({lat:z.number().min(-90).max(90),lng:z.number().min(-180).max(180)}).nullable().optional() });
const programma = z.object({ esiste:z.boolean(),stato:z.enum(["bozza","pubblicata"]),versione:z.number().int().nonnegative(),modificata_dopo:z.boolean(),completa:z.boolean().optional(),interventi:z.array(intervento).max(1000) });
const preflight = z.object({versioni:z.record(z.string(),z.number().int().nonnegative()),problemi:z.array(z.object({giorno:z.string(),tipo:z.string(),bloccante:z.boolean(),personaId:uuid.optional(),interventoId:uuid.optional()})).max(10000)});
const sourceError = (error: unknown): FonteStato => {
  const value=error as {code?:string;status?:number}|null;
  return {stato:value?.code==="42501"||value?.status===403?"denied":"error",updatedAt:null};
};
const ready = (updatedAt: string): FonteStato => ({stato:"ready",updatedAt});
/** All requests use the user's native client, own company header and cancellation signal.
 * Nothing is written; program publication, HR hours, purchases and safety decisions are untouched. */
export async function leggiProntezzaOperativa({companyId,giorno,orderIds,permessi,signal}: {companyId:string;giorno:string;orderIds:string[];permessi:PermessiProntezza;signal:AbortSignal}):Promise<EsitoProntezzaOperativa> {
  if(!UUID_OPERATIVO.test(companyId)||!giornoOperativoValido(giorno)||orderIds.some(id=>!UUID_OPERATIVO.test(id)))throw new Error("Ambito operativo non valido");
  const ids=[...new Set(orderIds)].sort();if(ids.length>MAX_READINESS_ORDERS)throw new Error("Troppi cantieri: restringi la vista per verificare la prontezza");
  signal.throwIfAborted();
  const now=new Date().toISOString();
  const inputs=Object.fromEntries(ids.map(orderId=>[orderId,{companyId,orderId,giorno,evaluatedAt:now,fonti:fontiNonVerificate(),motivi:[] as MotivoProntezza[]} ]));
  let programmaConfermato:SnapshotProgrammaOperativo|null=null;
  if(!permessi.programma){for(const value of Object.values(inputs))value.fonti.programma={stato:"denied",updatedAt:null};return {evaluatedAt:now,byOrder:Object.fromEntries(ids.map(id=>[id,valutaProntezza(inputs[id])])),programmaConfermato:null,orderIdsConfermati:[],ordiniConfermati:{}};}
  // Re-read current visibility. A caller's stale list can never authorize an order.
  const visible=new Set<string>();const ordiniConfermati:EsitoProntezzaOperativa["ordiniConfermati"]={};
  for(let offset=0;offset<ids.length;offset+=25){
    const {data,error}=await supabase.from("orders").select("id,order_code,description,work_lat,work_lng,work_address,indirizzo_lavori").eq("company_id",companyId).is("deleted_at",null).in("id",ids.slice(offset,offset+25)).setHeader("x-azienda-scheda",companyId).abortSignal(signal);
    if(error)throw error;for(const row of data??[]){visible.add(row.id);ordiniConfermati[row.id]={codice:row.order_code,descrizione:row.description,punto:coordinate(row.work_lat,row.work_lng),indirizzo:row.work_address||row.indirizzo_lavori};}
  }
  signal.throwIfAborted();
  let g:Giornata|null=null;let version:number|null=null;
  try{
    const {data,error}=await supabase.rpc("programmazione_leggi" as never,{p_company_id:companyId,p_giorno:giorno} as never).setHeader("x-azienda-scheda",companyId).abortSignal(signal);
    if(error)throw error;const value=programma.parse(data);version=value.versione;g={giorno,interventi:value.interventi as Intervento[]};
    programmaConfermato={companyId,giorno,versione:value.versione,stato:value.stato,modificataDopo:value.modificata_dopo,interventi:g.interventi.filter(i=>i.orderId===null||visible.has(i.orderId))};
    for(const id of ids){const input=inputs[id];if(!visible.has(id))continue;
      if(!value.esiste){input.fonti.programma={stato:"unknown",updatedAt:null};continue;}
      input.fonti.programma=value.completa!==true?{stato:"partial",updatedAt:now}:ready(now);
      if(value.stato!=="pubblicata"||value.modificata_dopo)input.motivi.push({codice:"programma_da_confermare",fonte:"programma",livello:"verifica",testo:"Il programma è in bozza o è cambiato dopo la pubblicazione.",azioneUrl:`/azienda/ordini?tab=programmazione&giorno=${giorno}`});
      if(!g.interventi.some(i=>i.orderId===id))input.motivi.push({codice:"programma_assente",fonte:"programma",livello:"verifica",testo:"Il cantiere non ha un intervento nel programma salvato per questo giorno.",azioneUrl:`/azienda/ordini?tab=programmazione&giorno=${giorno}`});
    }
  }catch(error){if(signal.aborted)throw error;for(const id of ids)if(visible.has(id))inputs[id].fonti.programma=sourceError(error);}
  const eligible=ids.filter(id=>visible.has(id));
  const resources=async()=>{
    if(!g||version===null)return;
    const current=g;let hrState:FonteStato=permessi.risorse?{stato:"unknown",updatedAt:null}:{stato:"denied",updatedAt:null};
    let problemi:ProblemaGiornate[]=[];
    if(permessi.risorse)try{
      const {data,error}=await supabase.rpc("programmazione_verifica_giorni" as never,{p_company_id:companyId,p_giornate:[current]} as never).setHeader("x-azienda-scheda",companyId).abortSignal(signal);
      if(error)throw error;const result=preflight.parse(data);
      if(result.versioni[giorno]!==version){programmaConfermato=null;for(const id of eligible){inputs[id].fonti.programma={stato:"partial",updatedAt:now};inputs[id].fonti.risorse={stato:"unknown",updatedAt:null};inputs[id].motivi=inputs[id].motivi.filter(reason=>reason.fonte!=="programma"&&reason.fonte!=="risorse");inputs[id].motivi.push({codice:"programma_cambiato",fonte:"programma",livello:"verifica",testo:"Il programma è cambiato durante la verifica. Aggiorna prima di decidere.",azioneUrl:`/azienda/ordini?tab=programmazione&giorno=${giorno}`});}return;}
      hrState=ready(now);problemi=result.problemi as ProblemaGiornate[];
    }catch(error){if(signal.aborted)throw error;hrState=sourceError(error);}
    type Piano={order_id:string;mezzo_id:string;dal:string;al:string|null;annullato:boolean;rientrato_il:string|null};
    const piani:Piano[]=[];const mezzi:Array<{id:string;stato:string}>=[];let mezziState:FonteStato=permessi.mezzi?ready(now):{stato:"denied",updatedAt:null};
    if(permessi.mezzi)try{
      for(let offset=0;offset<eligible.length;offset+=25){
        const r=await supabase.from("mezzi_piani_cantiere").select("order_id,mezzo_id,dal,al,annullato,rientrato_il").eq("company_id",companyId).in("order_id",eligible.slice(offset,offset+25))
          .eq("annullato",false).is("rientrato_il",null).lte("dal",giorno).or(`al.gte.${giorno},al.is.null`).order("id").limit(501).setHeader("x-azienda-scheda",companyId).abortSignal(signal);
        if(r.error)throw r.error;if((r.data??[]).length>500)mezziState={stato:"partial",updatedAt:now};piani.push(...((r.data??[]).slice(0,500)as Piano[]).filter(p=>statoPianoMezzo(p,giorno)==="Nel periodo previsto"));
      }
      const allRequested=[...new Set([...current.interventi.filter(i=>i.orderId&&visible.has(i.orderId)).flatMap(i=>i.mezzi),...piani.map(p=>p.mezzo_id)])];
      if(allRequested.length>500)mezziState={stato:"partial",updatedAt:now};const requested=allRequested.slice(0,500);
      for(let offset=0;offset<requested.length;offset+=50){const r=await supabase.from("mezzi").select("id,stato").eq("company_id",companyId).in("id",requested.slice(offset,offset+50)).setHeader("x-azienda-scheda",companyId).abortSignal(signal);if(r.error)throw r.error;mezzi.push(...(r.data??[]));}
      if(requested.some(id=>!mezzi.some(m=>m.id===id))||mezzi.some(m=>!["in_servizio","fuori_servizio","in_officina"].includes(m.stato)))mezziState={stato:"partial",updatedAt:now};
    }catch(error){if(signal.aborted)throw error;mezziState=sourceError(error);}
    for(const id of eligible){
      const scheduled=current.interventi.some(i=>i.orderId===id);
      const facts=motiviRisorseNative(id,current,problemi,mezzi,piani).filter(reason=>
        ["piano_doppio_mezzo","mezzo_non_disponibile"].includes(reason.codice)?permessi.mezzi:hrState.stato==="ready");
      const bothReady=hrState.stato==="ready"&&mezziState.stato==="ready"&&scheduled;
      const someReady=[hrState,mezziState].some(s=>s.stato==="ready"||s.stato==="partial");
      inputs[id].fonti.risorse=bothReady?ready(now):someReady&&(scheduled||facts.length)?{stato:"partial",updatedAt:now}
        :hrState.stato==="denied"&&mezziState.stato==="denied"?{stato:"denied",updatedAt:null}
          :!scheduled?{stato:"unknown",updatedAt:null}:{stato:"error",updatedAt:null};
      inputs[id].motivi.push(...facts);
      inputs[id].motivi=[...new Map(inputs[id].motivi.map(r=>[r.codice,r])).values()];
    }
  };
  const materials=async()=>{
    if(!permessi.materiali){for(const id of eligible)inputs[id].fonti.materiali={stato:"denied",updatedAt:null};return;}
    try{
      type Item=OperationalMaterial&{id:string;order_id:string};const items:Item[]=[];let truncated=false;
      for(let offset=0;offset<eligible.length;offset+=25){
        const {data,error}=await supabase.from("order_items").select("id,order_id,name,quantity,quantity_received,unita_misura,stock_item_id,warehouse_supply_quantity,warehouse_reserved_quantity,fulfillment_status,measure_status,axis_selections,misure_da_ordinare,misure_preventivo,posizioni,order:orders!order_items_order_id_fkey!inner(company_id)")
          .eq("order.company_id",companyId).in("order_id",eligible.slice(offset,offset+25)).order("id").limit(501).setHeader("x-azienda-scheda",companyId).abortSignal(signal);
        if(error)throw error;truncated ||= (data??[]).length>500;items.push(...((data??[]).slice(0,500)as unknown as Item[]));
      }
      const coverages:ProcurementCoverage[]=[];
      for(let offset=0;offset<items.length;offset+=50){
        const {data,error}=await supabase.from("purchase_order_items").select("id,order_item_id,quantity,quantity_received,unit_of_measure,purchase_orders!inner(id,oda_number,status,issue_date,expected_delivery_date,actual_delivery_date)")
          .eq("company_id",companyId).eq("purchase_orders.company_id",companyId).in("order_item_id",items.slice(offset,offset+50).map(i=>i.id)).order("id").limit(501).setHeader("x-azienda-scheda",companyId).abortSignal(signal);
        if(error)throw error;truncated ||= (data??[]).length>500;coverages.push(...((data??[]).slice(0,500)as unknown as ProcurementCoverage[]));
      }
      for(const id of eligible){
        const own=items.filter(i=>i.order_id===id);
        // An empty bill of materials is not an explicit confirmation that none is required.
        inputs[id].fonti.materiali=own.length?{stato:truncated?"partial":"ready",updatedAt:now}:{stato:"unknown",updatedAt:null};
        const facts=own.map(item=>operationalMaterialCoverage(item,{state:"ready",data:coverages},{today:new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(new Date()),dueDay:giorno,evaluatedAt:now}));
        if(facts.some(f=>f.state!=="verified"))inputs[id].fonti.materiali={stato:"partial",updatedAt:now};
        inputs[id].motivi.push(...motiviMaterialiNativi(id,facts));
      }
    }catch(error){if(signal.aborted)throw error;for(const id of eligible)inputs[id].fonti.materiali=sourceError(error);}
  };
  await Promise.all([resources(),materials()]);signal.throwIfAborted();
  return {evaluatedAt:now,byOrder:Object.fromEntries(ids.map(id=>{
    if(!visible.has(id)){inputs[id].fonti=fontiNonVerificate("denied");inputs[id].motivi=[];}
    return[id,valutaProntezza(inputs[id])];
  })),programmaConfermato,orderIdsConfermati:eligible,ordiniConfermati};
}

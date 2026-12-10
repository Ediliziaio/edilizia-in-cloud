import { SyncPermanentError } from "./sync-queue";
export interface MaterialiFineGiornata { stato: "non_risposto" | "nessuna_necessita_dichiarata"; revision: number; updated_at: string | null }
export interface CantiereFineGiornataServer {
 order_id: string; codice: string | null; squadra_id: string | null; squadra_nome: string | null;
 rapportino_inviato: boolean; materiali: MaterialiFineGiornata;
}
export interface FineGiornataServer { company_id: string; user_id: string; giorno: string; can_write: boolean; cantieri: CantiereFineGiornataServer[] }
export const scopeMateriali = (orderId: string, squadraId?: string | null) => squadraId ? `${orderId}:${squadraId}` : orderId;
export function validaFineGiornata(value: unknown, companyId: string, userId: string, giorno: string): FineGiornataServer {
 const v=value as FineGiornataServer | null;
 if(!v || v.company_id!==companyId || v.user_id!==userId || v.giorno!==giorno || typeof v.can_write!=="boolean" || !Array.isArray(v.cantieri) || v.cantieri.some(c=>!c || typeof c.order_id!=="string" || !(c.squadra_id===null || typeof c.squadra_id==="string") || typeof c.rapportino_inviato!=="boolean" || !c.materiali || !["non_risposto","nessuna_necessita_dichiarata"].includes(c.materiali.stato) || !Number.isSafeInteger(c.materiali.revision) || c.materiali.revision<0)) throw new Error("Risposta fine giornata non verificabile.");
 if(new Set(v.cantieri.map(c=>scopeMateriali(c.order_id,c.squadra_id))).size!==v.cantieri.length)throw new Error("Ambiti fine giornata duplicati.");
 return v;
}
type RpcClient={rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:{code?:string;message:string}|null}>};
export async function inviaMaterialiFineGiornata(db: RpcClient, payload: Record<string, unknown>, requestId: string) {
 const {data,error}=await db.rpc("campo_fine_giornata_materiali_salva",{p_company:payload.company_id,p_order:payload.order_id,p_giorno:payload.giorno,p_squadra:payload.squadra_id??null,p_stato:payload.stato,p_expected_revision:payload.expected_revision,p_request_id:requestId});
 if(error){if(["PT409","40001","42501","22023","22P02"].includes(error.code??""))throw new SyncPermanentError(error.message,error.code);throw new Error(error.message);}
 const r=data as Record<string,unknown>|null;
 if(!r || r.request_id!==requestId || r.company_id!==payload.company_id || r.order_id!==payload.order_id || r.giorno!==payload.giorno || (r.squadra_id??null)!==(payload.squadra_id??null) || r.stato!==payload.stato || !Number.isSafeInteger(r.revision) || Number(r.revision)!==Number(payload.expected_revision)+1)throw new Error("Il server non ha confermato la risposta: la copia locale resta in attesa.");
 return r;
}

import { supabase } from "@/integrations/supabase/client";
import { leggiPagineDrive } from "@/lib/leggiPagineDrive";

/** Keep the database cursor verbatim: timestamps can contain sub-millisecond precision. */
export function leggiAllegatiDrive(companyId: string, completa: boolean, signal: AbortSignal, dopo?: {id:string;created_at:string}) {
  let ultima = dopo;
  const limite = dopo ? 500 : 80;
  return leggiPagineDrive(async (da,a) => {
    const risposta = await supabase.rpc("drive_allegati_commesse_pagina", {
      p_company_id: companyId, p_limit: a-da+1,
      p_prima_data: ultima?.created_at ?? null, p_dopo_id: ultima?.id ?? null,
    }).abortSignal(signal);
    const fine = risposta.data?.at(-1);
    if (!risposta.error && fine) {
      if (ultima && fine.id === ultima.id && fine.created_at === ultima.created_at) {
        return { data: [], error: { message: "La lettura dei documenti non è avanzata. Riprova." } };
      }
      ultima = { id: fine.id, created_at: fine.created_at };
    }
    return risposta;
  }, limite, completa, signal);
}


// Partizioni disgiunte per commessa. Le due letture sono eseguite con la
// sessione utente e le RLS di orders_visibili e order_attachments.
export type RigaStoricoDrive=Awaited<ReturnType<typeof leggiAllegatiDrive>>["data"][number];
export async function storicoPerCommessa(companyId:string, signal:AbortSignal, dopo:{id:string;created_at:string},
  ricevuti?:(righe:RigaStoricoDrive[])=>void) {
  const riprendi = () => leggiAllegatiDrive(companyId,true,signal,dopo);
  const codici = new Map<string,string>();
  let cursore: string | undefined;
  for (;;) {
    signal.throwIfAborted();
    let q = supabase.from("orders_visibili").select("id,order_code")
      .eq("company_id",companyId).is("deleted_at",null).order("id").limit(500);
    if(cursore) q=q.gt("id",cursore);
    const {data,error} = await q.abortSignal(signal);
    if(error || !data?.length) {
      if(error || !codici.size) return riprendi();
      break;
    }
    const prima=codici.size;
    for(const o of data) if(o.id) codici.set(o.id,o.order_code??"");
    cursore=data.at(-1)?.id??undefined;
    if(!cursore || prima===codici.size) return riprendi();
    if(data.length<500) break;
  }
  const ids=[...codici.keys()];
  // Per aziende con migliaia di commesse quasi vuote conviene il cursore globale.
  if(ids.length>1200) return riprendi();
  // Una prima partizione piccola restituisce subito documenti utilizzabili.
  const gruppi:string[][]=[];
  if(ids.length>32) gruppi.push(ids.splice(0,6));
  // Distribuzione uniforme, anche nell'ultima ondata di richieste.
  const passo=Math.ceil(ids.length/Math.ceil(ids.length/36));
  for(let i=0;i<ids.length;i+=passo) gruppi.push(ids.slice(i,i+passo));
  let prossimo=0;
  let fallito=false;
  let usaGruppi=true;
  async function gruppo(ordini:string[]) {
    let ultimo:{id:string;order_id:string}|undefined;
    return leggiPagineDrive(async (da,a)=>{
      if(usaGruppi){
        const risposta=await supabase.rpc("drive_storico_gruppo",{
          p_company_id:companyId,p_orders:ordini,p_until:dopo.created_at,
          p_after_order:ultimo?.order_id??null,p_after_id:ultimo?.id??null,
        }).abortSignal(signal);
        if(!risposta.error){
          if(risposta.data?.length) ultimo=risposta.data.at(-1);
          return risposta;
        }
        // Compatibilità con database precedenti e rollback della migrazione.
        if(!["PGRST202","42883"].includes(risposta.error.code))return risposta;
        usaGruppi=false;
      }
      let q=supabase.from("order_attachments")
        .select("id,order_id,file_name,file_type,file_size,file_url,created_at,uploaded_by,access_scope")
        .in("order_id",ordini).lte("created_at",dopo.created_at).order("order_id").order("id").limit(a-da+1);
      // Entrambi i valori sono UUID restituiti da Postgres, mai input utente.
      if(ultimo) q=q.or("order_id.gt."+ultimo.order_id+",and(order_id.eq."+ultimo.order_id+",id.gt."+ultimo.id+")");
      const {data,error}=await q.abortSignal(signal);
      if(!error && data?.length) ultimo=data.at(-1);
      return {data:data?.map(r=>({...r,order_code:codici.get(r.order_id)??""}))??[],error};
    },500,true,signal);
  }
  const pagine: Awaited<ReturnType<typeof gruppo>>[]=[];
  async function leggi() {
    while(!fallito && prossimo<gruppi.length) {
      const i=prossimo++;
      const pagina=await gruppo(gruppi[i]);
      if(pagina.error) fallito=true;
      else {pagine[i]=pagina;if(!signal.aborted && !fallito && pagina.data.length) ricevuti?.(pagina.data);}
    }
  }
  await Promise.all(Array.from({length:Math.min(4,gruppi.length)},leggi));
  signal.throwIfAborted();
  if(fallito) return riprendi();
  // Le righe al confine temporale sono deduplicate da unisciPagineDrive.
  return {data:pagine.flatMap(p=>p.data),error:null,altre:false};
}

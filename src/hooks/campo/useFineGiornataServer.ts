import {useEffect,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {useOfflineSync} from "./useOfflineSync";
import {syncQueue,type SyncItem} from "@/lib/campo/sync-queue";
import {scopeMateriali,validaFineGiornata,type CantiereFineGiornataServer} from "@/lib/campo/fineGiornataServer";
export function useFineGiornataServer(companyId:string,userId:string,giorno:string){
 const sync=useOfflineSync({companyId});
 const [locali,setLocali]=useState<SyncItem[]>([]);const [localiPronti,setLocaliPronti]=useState(false);const [erroreLocale,setErroreLocale]=useState(false);
 const query=useQuery({queryKey:["campo-fine-giornata-server",companyId,userId,giorno],queryFn:async()=>{
  const {data,error}=await supabase.rpc("campo_fine_giornata_stato" as never,{p_company:companyId,p_giorno:giorno} as never).setHeader("x-azienda-scheda",companyId);
  if(error)throw error;return validaFineGiornata(data,companyId,userId,giorno);
 },staleTime:0,refetchInterval:15_000,refetchIntervalInBackground:false,refetchOnWindowFocus:"always",refetchOnReconnect:"always"});
 useEffect(()=>{let active=true,lettura=0;const leggi=()=>{const versione=++lettura;void syncQueue.getAll().then(items=>{if(active&&versione===lettura){setErroreLocale(false);setLocaliPronti(true);setLocali(items.filter(i=>i.type==="fine_giornata_materiali"&&i.status!=="done"&&(i.payload as Record<string,unknown>).company_id===companyId&&(i.payload as Record<string,unknown>).user_id===userId&&(i.payload as Record<string,unknown>).giorno===giorno));}}).catch(()=>{if(active&&versione===lettura){setErroreLocale(true);setLocaliPronti(false);}});};
  leggi();const a=syncQueue.on("change",()=>{leggi();void query.refetch();});const b=syncQueue.on("processed",()=>{leggi();void query.refetch();});
  return()=>{active=false;a();b();};
 // The query identity is immutable for the mounted responsible card.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[companyId,userId,giorno]);
 const pendente=(c:CantiereFineGiornataServer)=>locali.find(i=>{const p=i.payload as Record<string,unknown>;return scopeMateriali(String(p.order_id),p.squadra_id as string|null)===scopeMateriali(c.order_id,c.squadra_id);});
 const dichiara=async(c:CantiereFineGiornataServer,nessuna:boolean)=>{
  if(query.isPending||query.isError||query.isFetching||!query.data||pendente(c))throw new Error("Rileggi lo stato prima di rispondere.");
  await sync.enqueue("fine_giornata_materiali",{company_id:companyId,user_id:userId,order_id:c.order_id,squadra_id:c.squadra_id,giorno,stato:nessuna?"nessuna_necessita_dichiarata":"non_risposto",expected_revision:c.materiali.revision});
 };
 const rileggiConflitto=async(c:CantiereFineGiornataServer)=>{
  const item=pendente(c);
  if(item?.status!=="failed"||item.errorCode!=="40001")throw new Error("Questa risposta richiede una verifica, non può essere scartata automaticamente.");
  const fresh=await query.refetch();
  if(fresh.isError||!fresh.data)throw new Error("Impossibile rileggere il server: risposta locale conservata.");
  const latest=(await syncQueue.getAll()).find(i=>i.id===item.id);
  if(!latest||latest.type!=="fine_giornata_materiali"||latest.status!=="failed"||latest.errorCode!=="40001")throw new Error("La risposta è cambiata: rileggi i controlli.");
  const p=latest.payload as Record<string,unknown>;
  if(p.company_id!==companyId||p.user_id!==userId||p.giorno!==giorno)throw new Error("Risposta fuori dal contesto corrente.");
  await syncQueue.remove(latest.id);
 };
 return {...query,locali,localiPronti,erroreLocale,pendente,dichiara,rileggiConflitto,sync:sync.sync};
}

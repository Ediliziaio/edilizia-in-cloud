import {useEffect,useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";

export function useEstereRealtime(company:string){
 const client=useQueryClient();
 const [online,setOnline]=useState<string|null>(null);
 useEffect(()=>{
   if(!company||typeof supabase.channel!=="function")return;
   let active=true;
   let timer:ReturnType<typeof setTimeout>|undefined;
   // Un solo ciclo di lettura alla volta, anche durante le importazioni massive.
   let running=false;
   let pending=false;
   const refresh=()=>{
     if(!active)return;
     pending=true;
     if(running||timer)return;
     timer=setTimeout(async()=>{
       pending=false;
       running=true;
       timer=undefined;
       const keys=[["estere",company],["originale-estero",company],["saldo-estero",company],["fatture-ricevute-pagamento","saldi",company],["scadenzario","list",company],["scadenzario","summary",company],["fatture-ricevute",company],["fattura-ricevuta-riepilogo",company]];
       try {
         await Promise.allSettled(keys.map(queryKey=>
           client.invalidateQueries({queryKey},{cancelRefetch:false})));
       } finally {
         running=false;
         if(pending)refresh();
       }
     },400);
   };
   let recupero:ReturnType<typeof setTimeout>|undefined;
   const channel=supabase.channel("estere-"+company+"-"+crypto.randomUUID());
   // Solo tabelle pubblicate: una che non lo è fa rifiutare tutto il canale (note_credito_storni non
   // lo è; le sue modifiche passano comunque da finanza_revisioni).
   for(const table of ["documenti_fiscali","fatture_ricevute","company_costs"])
     channel.on("postgres_changes",{event:"*",schema:"public",table,filter:"company_id=eq."+company},refresh);
   channel.subscribe(status=>{
     if(!active)return;
     setOnline(status==="SUBSCRIBED"?company:null);
     clearTimeout(recupero);
     if(status==="SUBSCRIBED"){
       refresh();
       // Copri anche gli eventi tra il primo caricamento e l’attivazione della replica.
       recupero=setTimeout(refresh,2400);
     }
   });
   return ()=>{active=false;clearTimeout(recupero);clearTimeout(timer);void supabase.removeChannel(channel)};
 },[client,company]);
 return online===company;
}
export function descrizioneSdi(codice?:string|null){
 const nomi:Record<string,string>={AT:"In attesa",NS:"Scartata · controlla il motivo",RC:"Consegnata",MC:"Mancata consegna",EC02:"Rifiutata",EC01:"Accettata"};
 return codice?nomi[codice]??codice:"Nessun esito SdI";
}

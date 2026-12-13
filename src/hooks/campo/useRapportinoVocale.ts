import {useCallback,useEffect,useRef,useState}from"react";
import {supabase}from"@/integrations/supabase/client";
import {useAuth}from"@/contexts/AuthContext";
import {isOnline}from"@/lib/campo/network-status";
import {campoWorkDay,validWorkDay}from"@/lib/campo/workDay";
import {normalizeVoiceProposal}from"@/lib/campo/voiceProposal";
import {improntaAudio,percorsoVoce,uuidVoce}from"@/lib/campo/voiceOperation";
import {CAMPO_AUDIO_MAX_SECONDI,CAMPO_AUDIO_MIN_SECONDI}from"@/lib/campo/dettaTesto";
export type{DatiEstratti,MaterialeUsato}from"@/lib/campo/voiceProposal";
import type{DatiEstratti,SafetyAlertStatus}from"@/lib/campo/voiceProposal";
export interface RapportinoVocaleDraft{data_lavoro?:string;safety_alert_status?:SafetyAlertStatus;id?:string;operation_id?:string;trascrizione:string;dati_estratti:DatiEstratti;audio_url?:string;audio_duration_sec:number}
interface State{uploading:boolean;transcribing:boolean;draft:RapportinoVocaleDraft|null;error:string|null}
const EMPTY:State={uploading:false,transcribing:false,draft:null,error:null};
/** The canonical recording carries its durable operation ID; a retry first reconciles its server receipt. */
export function useRapportinoVocale(context?:{orderId?:string|null;workDay?:string}){
 const{user,effectiveCompany}=useAuth();const companyId=effectiveCompany?.id;
 const scope=JSON.stringify([companyId,user?.id,context?.orderId,context?.workDay]);
 const currentScope=useRef(scope);currentScope.current=scope;const resultScope=useRef(scope);const mounted=useRef(true);const busy=useRef(false);
 const audioRef=useRef<{blob:Blob;scope:string;order:string;day:string;operation:string;path:string;url:string;uploaded:boolean}|null>(null);
 const[state,setState]=useState<State>(EMPTY);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{audioRef.current=null;setState(EMPTY);},[scope]);
 const processAudio=useCallback(async(blob:Blob,durationSec:number,mimeType:string,orderId?:string|null,workDay?:string,operationId?:string):Promise<RapportinoVocaleDraft|null>=>{
  if(busy.current)return null;const day=workDay??campoWorkDay();
  if(!user?.id||!companyId||!orderId){setState(s=>({...s,error:"Scegli un cantiere assegnato e verifica la sessione."}));return null;}
  if(!isOnline()){setState(s=>({...s,error:"La voce richiede internet. L’originale resta sul telefono."}));return null;}
  if(!validWorkDay(day)){setState(s=>({...s,error:"Giornata non valida."}));return null;}
  if(!blob.size||blob.size>10*1024*1024||!Number.isFinite(durationSec)||durationSec<CAMPO_AUDIO_MIN_SECONDI||durationSec>CAMPO_AUDIO_MAX_SECONDI||!/^audio\//.test(mimeType)){setState(s=>({...s,error:`Usa una registrazione audio da ${CAMPO_AUDIO_MIN_SECONDI} secondi a ${CAMPO_AUDIO_MAX_SECONDI/60} minuti, fino a 10 MB.`}));return null;}
  busy.current=true;const requestScope=scope;const current=()=>mounted.current&&currentScope.current===requestScope;
  setState(s=>({...s,uploading:true,transcribing:false,error:null}));
  try{
   let audio=audioRef.current;
   if(!audio||audio.blob!==blob||audio.scope!==scope||audio.order!==orderId||audio.day!==day||(operationId&&audio.operation!==operationId)){
    const operation=operationId??crypto.randomUUID();if(!uuidVoce(operation))throw new Error("Identità della registrazione non valida.");
    const path=percorsoVoce(user.id,day,operation,mimeType);const{data}=supabase.storage.from("campo-audio").getPublicUrl(path);
    audio={blob,scope,order:orderId,day,operation,path,url:data.publicUrl,uploaded:false};audioRef.current=audio;
   }
   const hash=await improntaAudio(blob);if(!current())return null;
   const{data:rawReceipt,error:readError}=await supabase.rpc("campo_voce_ricevuta"as never,{p_company:companyId,p_operation:audio.operation}as never).setHeader("x-azienda-scheda",companyId);
   if(!current())return null;if(readError)throw new Error("Non riesco a verificare la ricevuta vocale. L’originale è conservato; nessun nuovo consumo avviato.");
   const receipt=rawReceipt as {stato?:string;order_id?:string;giorno?:string;manifest?:{audio_path?:string;audio_sha256?:string;duration_sec?:number};result?:Record<string,unknown>}|null;
   let parsed:Record<string,unknown>;
   if(receipt?.stato==="completed"){
    if(receipt.order_id!==orderId||receipt.giorno!==day||receipt.manifest?.audio_path!==audio.path||receipt.manifest.audio_sha256!==hash||receipt.manifest.duration_sec!==durationSec||!receipt.result)throw new Error("La ricevuta appartiene a un’altra registrazione: originale conservato.");
    parsed=receipt.result;
   }else{
    if(receipt?.stato!=="new")throw new Error("Elaborazione già presa in carico: esito da verificare. Non avvio una seconda trascrizione; l’originale è conservato.");
    if(!audio.uploaded){const{error}=await supabase.storage.from("campo-audio").upload(audio.path,blob,{contentType:mimeType,upsert:false});if(!current())return null;
     const exists=error&&((error as{statusCode?:string}).statusCode==="409"||/already exists|duplicate/i.test(error.message));
     if(error&&!exists)throw new Error("Non riesco a caricare l’audio. La registrazione è conservata.");audio.uploaded=true;}
    setState(s=>({...s,uploading:false,transcribing:true}));
    const{data,error}=await supabase.functions.invoke("parse-rapportino-ai",{headers:{"x-azienda-scheda":companyId},body:{company_id:companyId,operation_id:audio.operation,work_day:day,audio_url:audio.url,audio_path:audio.path,audio_sha256:hash,order_id:orderId,duration_sec:durationSec}});
    if(!current())return null;if(error||data?.error)throw new Error("Esito della trascrizione non confermato. Riprendi per verificare la ricevuta; non viene ripetuto un consumo già avviato.");
    parsed=data;
   }
   if(parsed.operation_id!==audio.operation||typeof parsed.rapportino_id!=="string")throw new Error("Ricevuta server incompleta: conservo la registrazione per la verifica.");
   const proposal=normalizeVoiceProposal(parsed);if(!proposal.trascrizione&&!proposal.dati_estratti.lavorazione&&!proposal.dati_estratti.note)throw new Error("Non ho riconosciuto il racconto. L’originale resta disponibile.");
   const draft={...proposal,id:parsed.rapportino_id,operation_id:audio.operation,data_lavoro:day,audio_url:audio.url,audio_duration_sec:durationSec};
   resultScope.current=requestScope;setState(s=>({...s,draft}));return draft;
  }catch(error){if(!current())return null;setState(s=>({...s,error:error instanceof Error?error.message:"Trascrizione non riuscita: originale conservato."}));return null;}
  finally{busy.current=false;if(current())setState(s=>({...s,uploading:false,transcribing:false}));}
 },[user?.id,companyId,scope]);
 const resetDraft=useCallback(()=>setState(EMPTY),[]);
 return{...state,draft:resultScope.current===scope?state.draft:null,processAudio,resetDraft};
}

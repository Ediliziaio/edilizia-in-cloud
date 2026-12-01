import { useEffect, useRef, useState } from "react";
import { companyWaInvoke } from "@/hooks/useCompanyWhatsappLocale";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
export function CompanyWhatsappQueueAttachment({companyId,sessionId,value,onChange}:{companyId?:string;sessionId?:string;value:any;onChange:(value:any)=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const current=useRef({companyId,sessionId});
 useEffect(()=>{current.current={companyId,sessionId};},[companyId,sessionId]);
 return <div className="space-y-2">
  <Input type="file" aria-label="Foto o PDF per l’automazione" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={!companyId||!sessionId||busy} onChange={async event=>{
   const file=event.target.files?.[0];event.target.value="";if(!file||!companyId||!sessionId)return;
   if(!["image/jpeg","image/png","image/webp","application/pdf"].includes(file.type)||!file.size||file.size>8_000_000){setError("Usa JPEG, PNG, WebP o PDF, massimo 8 MB");return;}
   const scope={companyId,sessionId};setBusy(true);setError("");
   try{
    const bytes=new Uint8Array(await file.arrayBuffer());let binary="";for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
    const asset=await companyWaInvoke<{id:string;mimeType:string;size:number;expiresAt:string}>("queue_media_upload",scope.companyId,{session_id:scope.sessionId,media_base64:btoa(binary),media_type:file.type});
    if(current.current.companyId===scope.companyId&&current.current.sessionId===scope.sessionId)onChange({...asset,name:file.name,sessionId:scope.sessionId});
   }catch(e){setError(e instanceof Error?e.message:"Caricamento non riuscito");}finally{setBusy(false);}
  }}/>
  {busy&&<p role="status" className="text-xs">Caricamento allegato…</p>}
  {value?.id&&<div className="flex items-center gap-2 text-xs"><span>{value.name||"Allegato caricato"}</span><Button type="button" size="sm" variant="ghost" onClick={()=>onChange(null)}>Rimuovi</Button></div>}
  {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
  <p className="text-xs text-muted-foreground">Scegli prima la sessione. JPEG, PNG, WebP o PDF fino a 8 MB. Con allegato il testo è una didascalia di massimo 1024 caratteri. Ricarica l’allegato dopo 90 giorni.</p>
 </div>;
}

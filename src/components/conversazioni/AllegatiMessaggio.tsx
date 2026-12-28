import { PdfMessaggio } from "./PdfMessaggio";
import { useRef,useState,type MouseEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { companyWaInvoke } from '@/hooks/useCompanyWhatsappLocale';
import { urlMediaSicuro,tipoAllegato,type AllegatoConversazione } from '@/lib/conversazioni/allegati';
import { Button } from '@/components/ui/button';
import { Dialog,DialogContent,DialogTitle,DialogDescription } from '@/components/ui/dialog';
import { AudioLines,Download,FileText,Image as ImageIcon,Paperclip,RefreshCw,Expand,Play,Pause } from 'lucide-react';
import { useT } from '@/lib/campo/lingua/LinguaCampo';
const allowedBuckets=new Set(['email-attachments','order-attachments','whatsapp-media','openwa-media','company-openwa-media','messaging-attachments']);
/** I collegamenti durano dieci minuti: dopo nove se ne chiede uno nuovo. */
const DURATA_LINK=540000;
function Allegato({file,companyId,onRiprova}:{file:AllegatoConversazione;companyId:string;onRiprova?:()=>void}){
 const t=useT();const [renewing,setRenewing]=useState(false);const [failed,setFailed]=useState(false),[preview,setPreview]=useState(false),[speed,setSpeed]=useState(1);const [playing,setPlaying]=useState(false),[elapsed,setElapsed]=useState(0),[duration,setDuration]=useState(0);const audio=useRef<HTMLAudioElement>(null);const kind=tipoAllegato(file);
 const link=useQuery({queryKey:['inbox-file',companyId,file.companyWaMessageId??file.path??file.url,file.bucket],enabled:!!(file.url||file.path||file.companyWaMessageId),staleTime:DURATA_LINK,retry:false,queryFn:async()=>{
  if(file.companyWaMessageId){const result=await companyWaInvoke<{url:string}>('media',companyId,{message_id:file.companyWaMessageId});const url=urlMediaSicuro(result.url);if(!url)throw Error('Allegato non disponibile');return url;}
  if(file.path&&file.bucket&&allowedBuckets.has(file.bucket)){const {data,error}=await supabase.storage.from(file.bucket).createSignedUrl(file.path,600);if(error||!data?.signedUrl)throw Error('Allegato non disponibile');return data.signedUrl;}
  const url=urlMediaSicuro(file.url);if(!url)throw Error('Allegato non disponibile');return url;
 }});
 const url=renewing?undefined:link.data;const Icon=kind==='audio'?AudioLines:kind==='image'?ImageIcon:kind==='pdf'?FileText:Paperclip;
 const apri=async(e:MouseEvent<HTMLAnchorElement>)=>{
  if(!(file.path||file.companyWaMessageId)||Date.now()-link.dataUpdatedAt<DURATA_LINK)return;
  // La scheda si apre subito, dentro il clic: aperta dopo la risposta la bloccherebbe il browser.
  e.preventDefault();const scheda=window.open('about:blank','_blank');if(scheda)scheda.opener=null;
  const nuovo=await link.refetch();
  if(nuovo.isError||!nuovo.data){scheda?.close();setFailed(true);return;}
  if(scheda)scheda.location.href=nuovo.data;else window.location.assign(nuovo.data);
 };
 const unavailable=!renewing&&(failed||link.isError||(!file.url&&!file.path&&!file.companyWaMessageId));
 return <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white/90 text-slate-800">
  {(kind!=='audio'||!url||unavailable)&&<div className="flex items-center gap-2 px-3 py-2"><span className="rounded-lg bg-blue-50 p-2 text-blue-700"><Icon className="size-4"/></span><div className="min-w-0 flex-1"><p className="truncate text-xs font-medium" title={file.nome}>{file.nome}</p><p className="text-[10px] text-slate-400">{kind==='audio'?t('Messaggio audio'):kind==='image'?t('Immagine'):kind==='pdf'?'PDF':kind==='video'?t('Video'):t('Allegato')}{file.dimensione?` · ${file.dimensione<1048576?Math.ceil(file.dimensione/1024)+' KB':(file.dimensione/1048576).toFixed(1)+' MB'}`:''}</p></div>{url&&!unavailable&&<a href={url} onClick={apri} download={file.nome} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label={`${t('Apri o scarica')} ${file.nome}`} className="rounded-md p-1.5 hover:bg-slate-100"><Download className="size-4"/></a>}</div>}
  {unavailable?<div className="border-t px-3 py-2 text-xs text-slate-500"><p>{t('File non disponibile o collegamento scaduto.')}</p>{(file.path||file.url||file.companyWaMessageId||onRiprova)&&<Button size="sm" variant="ghost" className="mt-1 h-7 px-0 text-xs" onClick={async()=>{setRenewing(true);setFailed(false);setPlaying(false);setElapsed(0);setDuration(0);try{if(file.path||file.url||file.companyWaMessageId)await link.refetch();onRiprova?.();}finally{setRenewing(false);}}}><RefreshCw className="mr-1 size-3"/>{t('Riprova')}</Button>}</div>:!url?<p role="status" className="px-3 pb-2 text-xs text-slate-400">{t('Caricamento allegato…')}</p>:<>
   {kind==='pdf'&&<Button type="button" className="w-full" variant="outline" size="sm" onClick={async()=>{
     if(file.path||file.companyWaMessageId){
       const fresh=await link.refetch();
       if(fresh.isError||!fresh.data){setFailed(true);return;}
     }
     setPreview(true);
   }}><Expand className="size-4"/>{t("Anteprima PDF")}</Button>}
   {kind==='image'&&<button type="button" className="relative block w-full bg-slate-50" aria-label={`${t('Ingrandisci')} ${file.nome}`} onClick={()=>setPreview(true)}><img src={url} alt={file.nome} loading="lazy" referrerPolicy="no-referrer" className="max-h-52 w-full object-contain" onError={()=>setFailed(true)}/><Expand className="absolute bottom-2 right-2 size-6 rounded bg-white/90 p-1"/></button>}
   {kind==='audio'&&<div className="flex w-full min-w-[220px] max-w-sm items-center gap-2 px-2.5 py-2"><audio ref={audio} preload="none" src={url} aria-label={`${t('Audio')} ${file.nome}`} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)} onLoadedMetadata={()=>{const seconds=audio.current?.duration??0;setDuration(Number.isFinite(seconds)?seconds:0);if(audio.current)audio.current.playbackRate=speed;}} onDurationChange={()=>{const seconds=audio.current?.duration??0;if(Number.isFinite(seconds))setDuration(seconds);}} onTimeUpdate={()=>setElapsed(audio.current?.currentTime??0)} onError={()=>setFailed(true)}/><Button variant="default" size="icon" className="size-8 shrink-0 rounded-full" aria-label={`${playing?t('Pausa'):t('Riproduci')} ${file.nome}`} onClick={async()=>{if(!audio.current)return;if(playing)audio.current.pause();else try{await audio.current.play();}catch{setFailed(true);}}}>{playing?<Pause className="size-3.5"/>:<Play className="ml-0.5 size-3.5"/>}</Button><div className="min-w-0 flex-1"><p className="mb-1 truncate text-[11px] font-medium" title={file.nome}>{file.nome}</p><input type="range" min={0} max={duration||1} step={0.1} value={Math.min(elapsed,duration||1)} disabled={!duration} aria-label={t('Avanzamento audio')} className="block h-1 w-full cursor-pointer accent-blue-600" onChange={e=>{const time=Number(e.target.value);if(audio.current)audio.current.currentTime=time;setElapsed(time);}}/><div className="mt-1 flex justify-between text-[10px] tabular-nums text-slate-400"><span>{Math.floor(elapsed/60)}:{String(Math.floor(elapsed%60)).padStart(2,'0')}</span><span>{Math.floor(duration/60)}:{String(Math.floor(duration%60)).padStart(2,'0')}</span></div></div><button type="button" aria-label={t('Velocità di riproduzione')} className="h-8 min-w-8 shrink-0 rounded-full bg-slate-100 px-1.5 text-[10px] font-medium hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600" onClick={()=>{const rate=speed===1?1.5:speed===1.5?2:1;setSpeed(rate);if(audio.current)audio.current.playbackRate=rate;}}>{speed}×</button><a href={url} onClick={apri} download={file.nome} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label={`${t('Apri o scarica')} ${file.nome}`} className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Download className="size-3.5"/></a></div>}
   {kind==='video'&&<video controls preload="none" src={url} aria-label={file.nome} className="max-h-64 w-full" onError={()=>setFailed(true)}/>}
  </>}
  {preview&&url&&kind==='pdf'&&<Dialog open onOpenChange={setPreview}>
    <DialogContent className="max-w-4xl max-h-[95dvh] overflow-auto">
      <DialogTitle className="break-all pr-6 text-sm">{file.nome}</DialogTitle>
      <DialogDescription><a className="underline" href={url} onClick={apri} download={file.nome} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{t("Apri o scarica")}</a></DialogDescription>
      <PdfMessaggio key={url} url={url} nome={file.nome}/>
    </DialogContent>
  </Dialog>}
  {preview&&url&&kind==='image'&&<Dialog open onOpenChange={setPreview}><DialogContent className="max-w-4xl"><DialogTitle className="pr-6 text-sm">{file.nome}</DialogTitle><DialogDescription className="sr-only">{t('Immagine allegata al messaggio.')}</DialogDescription><img src={url} alt={file.nome} className="max-h-[75dvh] w-full object-contain" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/></DialogContent></Dialog>}
 </div>;
}
export function AllegatiMessaggio({files,companyId,onRiprova}:{files:AllegatoConversazione[];companyId:string;onRiprova?:()=>void}){const [all,setAll]=useState(false);const t=useT();if(!files.length)return null;return <div aria-label={t('Allegati del messaggio')} className="mt-2 space-y-2">{files.slice(0,all?files.length:4).map(file=><Allegato key={file.id} file={file} companyId={companyId} onRiprova={onRiprova}/>)}{files.length>4&&<Button size="sm" variant="ghost" className="h-7 text-xs" onClick={()=>setAll(v=>!v)}>{all?t('Mostra meno'):t('Mostra tutti gli allegati')} ({files.length})</Button>}</div>;}

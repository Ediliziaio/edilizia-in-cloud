import { inviaDaCasella } from "@/lib/email/inviaDaCasella";
import { conFirma, senzaFirma } from "@/lib/email/firma";
import { FirmaInFondo } from "@/components/email/FirmaInFondo";
import { AnteprimaAllegatoBozza } from './AnteprimaAllegatoBozza';
import { useConversationMailFiles } from '@/hooks/useConversationMailFiles';
import { contestoBozza,type BozzaEmail } from '@/lib/conversazioni/bozzaEmail';
import { segnalaBozza } from '@/lib/conversazioni/bozze';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from '@/components/ui/select';
import { Mail,Paperclip,Send,X,Maximize2,FileText } from 'lucide-react';
import { useT } from '@/lib/campo/lingua/LinguaCampo';
import type { ComposeContext } from '@/pages/azienda/email/components/EmailComposeDialog';
import type { Interlocutore } from '@/lib/conversazioni/aziendali';

type Props={hideChannelLabel?:boolean;companyId:string;persona:Interlocutore;risposta?:ComposeContext;onSent:()=>void;onAvanzato:(context:ComposeContext)=>void;onAnnullaRisposta:()=>void};
export function PartnerComposer({companyId,persona,risposta,onSent,onAvanzato,onAnnullaRisposta,hideChannelLabel=false}:Props){
 const t=useT();const {user}=useAuth();const key=`conv-draft:${user?.id}:${companyId}:${persona.tipo}:${persona.id}:${risposta?.source?.id??'new'}`;
 const [draft,setDraft]=useState(()=>{try{const raw=sessionStorage.getItem(key);if(raw){const saved=JSON.parse(raw);if(typeof saved?.subject==='string'&&typeof saved?.body==='string')return saved as BozzaEmail;}}catch{/* Storage optional. */}if(persona.tipo==='cliente'||persona.tipo==='contatto'){try{const prefix=`conversation-draft:${user?.id}:${companyId}:${persona.tipo}:${persona.id}:`;return {subject:sessionStorage.getItem(prefix+'email-subject')??'',body:sessionStorage.getItem(prefix+'email-body')??'',accountId:sessionStorage.getItem(prefix+'mittente')??undefined} as BozzaEmail;}catch{/* Optional legacy draft. */}}return {subject:risposta?.source?.subject?`Re: ${risposta.source.subject.replace(/^re:\s*/i,'')}`:'',body:''} as BozzaEmail;});
 const fileBozza=useConversationMailFiles(key);const fileInput=useRef<HTMLInputElement>(null);const sendLock=useRef(false);
 const [sender,setSender]=useState(draft.accountId??'');const [sending,setSending]=useState(false);const [error,setError]=useState('');const outboxId=useRef<string|null>(draft.outboxId??null);
 const accounts=useQuery({queryKey:['conv-compose-accounts',user?.id,companyId,'firma'],enabled:!!user?.id,staleTime:300000,queryFn:async()=>{const {data,error}=await supabase.from('v_email_oauth_connections_meta').select('id,email_address,provider,signature_html,signature_text').eq('company_id',companyId).eq('user_id',user!.id).eq('status','active');if(error)throw error;return data??[];}});
 const accountId=accounts.data?.find(a=>a.id===sender)?.id??accounts.data?.[0]?.id;
 const firma=accounts.data?.find(a=>a.id===accountId);const [firmaAttiva,setFirmaAttiva]=useState(true);
 useEffect(()=>{try{sessionStorage.setItem(key,JSON.stringify({...draft,accountId,pendingFileCount:fileBozza.files.length}));if(persona.tipo==='cliente'||persona.tipo==='contatto'){const prefix=`conversation-draft:${user?.id}:${companyId}:${persona.tipo}:${persona.id}:`;for(const field of ['email-subject','email-body','mittente'])sessionStorage.removeItem(prefix+field);}segnalaBozza();}catch{/* Keep the in-memory draft if storage is unavailable. */}},[key,draft,accountId,fileBozza.files.length,persona.tipo,persona.id,user?.id,companyId]);
 const to=draft.to?draft.to[0]:risposta?.source?.from_email??persona.email;
 const toLabel=draft.to?draft.to.join(', '):to;
 const baseContext:ComposeContext={storicoScheda:persona.tipo==='cliente'||persona.tipo==='contatto',...(risposta??{mode:'new'}),initialTo:to?[to]:[],initialSubject:draft.subject,initialBody:draft.body,...(persona.tipo==='fornitore'||persona.tipo==='subappaltatore'?{interlocutore:{tipo:persona.tipo,id:persona.id}}:{})};
 const context=contestoBozza({...draft,accountId},baseContext,fileBozza.files,key);
 const rich=!!((draft.to?.length??0)>1||draft.bodyHtml||draft.attachments?.length||draft.cc?.length||draft.bcc?.length||fileBozza.files.length);
 const apriEditor=()=>onAvanzato({...context,initialOutboxId:outboxId.current??draft.outboxId});
 async function invia(){if(rich){apriEditor();return;}if(sendLock.current||sending||!user?.id||!to||!accountId||!draft.subject.trim()||!draft.body.trim())return;sendLock.current=true;setSending(true);setError('');try{
  const html=draft.body.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').split('\n').map(l=>`<p>${l||'<br/>'}</p>`).join('');
  const scritto={html,text:draft.body.trim()};const messaggio=firmaAttiva?conFirma(scritto,firma):senzaFirma(scritto);
  const payload={company_id:companyId,user_id:user.id,oauth_connection_id:accountId,to_emails:[to],cc_emails:[] as string[],bcc_emails:[] as string[],subject:draft.subject.trim(),body_text:messaggio.text,body_html:messaggio.html,attachments:[] as never[],status:'queued' as const,origine:'conversazioni',interlocutore_context:context.interlocutore,thread_id:risposta?.source?.thread_id??null,in_reply_to_id:risposta?.source?.id??null};
  if(outboxId.current){const {data:updated,error}=await supabase.from('email_outbox').update(payload).eq('id',outboxId.current).eq('company_id',companyId)
    .in('status',['draft','failed']).lt('attempts',3).select('id').maybeSingle();
    if(error)throw error;
    if(!updated)throw new Error(t('Verifica lo storico prima di riprovare. Il messaggio potrebbe essere già partito.'));}else{const {data,error}=await supabase.from('email_outbox').insert(payload).select('id').single();if(error)throw error;outboxId.current=data.id;}
  await inviaDaCasella(outboxId.current!);
  outboxId.current=null;setDraft({subject:'',body:''});fileBozza.update([]);try{sessionStorage.removeItem(key);segnalaBozza();}catch{/* Optional storage. */}onSent();
 }catch(e){const savedOutboxId=outboxId.current;setDraft(d=>({...d,outboxId:savedOutboxId}));setError(e instanceof Error?e.message:t('Invio non riuscito. Il testo è conservato.'));}finally{sendLock.current=false;setSending(false);}}
 const client=persona.tipo==='cliente'||persona.tipo==='contatto';
 return <form aria-label={client?t('Scrivi email'):t('Scrivi al fornitore o subappaltatore')} className="shrink-0 space-y-2 border-t bg-white px-3 py-2.5" onSubmit={e=>{e.preventDefault();void invia();}}>
  {!hideChannelLabel&&<div className="flex items-center justify-between gap-2 text-xs"><span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2 py-1 font-medium text-blue-700"><Mail className="size-3.5"/>{risposta?.source?t('Risposta email'):t('Email')}</span>{risposta?.source&&<Button type="button" size="sm" variant="ghost" className="h-6 text-xs" onClick={onAnnullaRisposta}><X className="mr-1 size-3"/>{t('Nuovo messaggio')}</Button>}</div>}
  {accounts.isError?<p role="alert" className="text-xs text-red-700">{t('Non riesco a caricare i mittenti.')} <button type="button" className="underline" onClick={()=>void accounts.refetch()}>{t('Riprova')}</button></p>:<div className="flex min-w-0 items-center gap-2">{accountId&&<Select value={accountId} onValueChange={setSender}><SelectTrigger aria-label={t('Account email mittente')} className="h-8 w-[45%] text-xs"><SelectValue/></SelectTrigger><SelectContent>{accounts.data?.map(a=><SelectItem key={a.id!} value={a.id!}>{a.email_address??a.provider}</SelectItem>)}</SelectContent></Select>}<span className="min-w-0 flex-1 truncate text-xs text-slate-500" title={toLabel??''}>{t('A')}: {toLabel??t('Email non indicata')}</span></div>}
  {!accounts.isPending&&!accounts.isError&&!accountId&&<p className="text-xs text-amber-700">{t('Collega una casella email nelle impostazioni per inviare. Il messaggio resta in bozza.')}</p>}
  <Input aria-label={t('Oggetto del messaggio')} placeholder={t('Oggetto…')} value={draft.subject} onChange={e=>setDraft(d=>({...d,subject:e.target.value}))} disabled={sending} className="h-8 text-sm"/>
  <div className="flex items-end gap-2"><TestoCheCresce minRighe={2} maxAltezza={280} aria-label={client?t('Messaggio email'):t('Messaggio al fornitore')} placeholder={t('Scrivi un messaggio…')} value={draft.body} onChange={e=>setDraft(d=>({...d,body:e.target.value,bodyHtml:undefined}))} disabled={sending} className="text-sm"/><Button type="submit" size={rich?"sm":"icon"} className="shrink-0" aria-label={rich?t('Rivedi e invia email'):t('Invia email')} title={rich?t('Rivedi e invia email'):t('Invia email')} disabled={sending||fileBozza.loading||(!rich&&(!accountId||!to||!draft.subject.trim()||!draft.body.trim()))}><Send className="size-4"/>{rich&&<span className="hidden sm:inline">{t('Rivedi e invia')}</span>}</Button></div>
  {firma&&!rich&&<FirmaInFondo firma={firma} attiva={firmaAttiva} onAttiva={setFirmaAttiva} compatta/>}
  <input ref={fileInput} type="file" multiple className="hidden" aria-label={t('Allegati della bozza')} onChange={e=>{const selected=Array.from(e.target.files??[]);const valid=selected.filter(file=>file.size<=25*1024*1024);if(valid.length!==selected.length)setError(t('Ogni allegato può avere una dimensione massima di 25 MB.'));fileBozza.update([...fileBozza.files,...valid]);e.target.value='';}}/>
  {(fileBozza.files.length>0||!!draft.attachments?.length)&&<div className="flex flex-wrap gap-1.5">{fileBozza.files.map((file,i)=><span key={`${file.name}:${i}`} className="inline-flex max-w-full items-center gap-1 rounded-lg border bg-slate-50 px-2 py-1 text-[11px]"><Paperclip className="size-3 shrink-0"/><AnteprimaAllegatoBozza file={file}/><button type="button" aria-label={`${t('Rimuovi')} ${file.name}`} onClick={()=>fileBozza.update(fileBozza.files.filter((_,index)=>index!==i))}><X className="size-3"/></button></span>)}{draft.attachments?.map(file=><span key={file.storage_path} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px]"><AnteprimaAllegatoBozza stored={file}/><button type="button" aria-label={`${t('Rimuovi')} ${file.name}`} onClick={()=>setDraft(d=>({...d,attachments:d.attachments?.filter(a=>a.storage_path!==file.storage_path)}))}><X className="size-3"/></button></span>)}</div>}
  <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex gap-1"><Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-slate-500" disabled={sending||fileBozza.loading} onClick={()=>fileInput.current?.click()}><Paperclip className="mr-1 size-3.5"/>{t('Allega file')}</Button><Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-slate-500" disabled={sending||fileBozza.loading} onClick={()=>onAvanzato({...context,initialOutboxId:outboxId.current??draft.outboxId,openTemplates:true})}><FileText className="mr-1 size-3.5"/>{t('Template')}</Button><Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-slate-500" disabled={sending||fileBozza.loading} onClick={apriEditor}><Maximize2 className="mr-1 size-3.5"/>{t('Apri editor')}</Button></div><span className="text-[10px] text-slate-400">{sending?t('Invio…'):t('Bozza su questo dispositivo')}</span></div>
  {fileBozza.error&&<p role="alert" className="text-xs text-amber-700">{t('Non riesco a conservare gli allegati sul dispositivo. Mantieni aperta questa conversazione e riprova.')}</p>}
  {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
 </form>;
}

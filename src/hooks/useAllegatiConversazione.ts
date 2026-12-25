import { useWhatsAppAccess } from "@/hooks/useWhatsAppAccess";
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { allegatoMedia,leggiAllegati,type DettagliMessaggio } from '@/lib/conversazioni/allegati';
type Ref={fonte:string;id:string;testo?:string|null;mediaUrl?:string|null};
const columns:Record<string,string>={whatsapp_messages:'id,message_type,media_url,media_storage_path,metadata,from_phone,to_phone',openwa_messages:'id,media_url,contact_name,contact_phone,direction',messaging_messages:'id,media_url,message_type,sender_name,metadata',email_inbox:'id,attachments,from_email,from_name,to_email',email_outbox:'id,attachments,to_emails,user_id,oauth_connection_id',company_openwa_messages:'id,media_path,media_type'};
export function useAllegatiConversazione(companyId:string|null|undefined,refs:Ref[]){
 const access=useWhatsAppAccess();
 const signature=JSON.stringify(refs.filter(r=>columns[r.fonte]).map(r=>[r.fonte,r.id,r.mediaUrl??'']).sort());
 const groups=useMemo(()=>{const groups=new Map<string,string[]>();for(const [table,id]of JSON.parse(signature) as string[][])groups.set(table,[...groups.get(table)??[],id]);return groups;},[signature]);
 return useQuery({queryKey:['inbox-allegati',companyId,signature,access.key],enabled:!!companyId&&groups.size>0,staleTime:60000,refetchInterval:60000,refetchIntervalInBackground:false,retry:false,queryFn:async()=>{
  const result=new Map<string,DettagliMessaggio>();const failures:string[]=[];
  await Promise.all([...groups].map(async([table,ids])=>{if(['whatsapp_messages','company_openwa_messages'].includes(table)&&!access.overlayRead)return;try{
   for(let index=0;index<ids.length;index+=100){
    // Table names and selected fields are fixed above; row visibility is always native RLS.
    const db=supabase as unknown as {from:(name:string)=>{select:(columns:string)=>{in:(column:string,ids:string[])=>{eq:(column:string,value:string)=>PromiseLike<{data:Record<string,unknown>[]|null;error:unknown}>}&PromiseLike<{data:Record<string,unknown>[]|null;error:unknown}>}}};
    const query=db.from(table).select(columns[table]).in('id',ids.slice(index,index+100));
    const {data,error}=await (['messaging_messages','openwa_messages'].includes(table)?query:query.eq('company_id',companyId!));if(error)throw error;
    const senderByUser=new Map<string,string>(),senderByAccount=new Map<string,string>();
    if(table==='email_outbox'&&data?.length){
     const users=[...new Set(data.flatMap(r=>typeof r.user_id==='string'?[r.user_id]:[]))],accounts=[...new Set(data.flatMap(r=>typeof r.oauth_connection_id==='string'?[r.oauth_connection_id]:[]))];
     await Promise.all([users.length?(async()=>{const {data:people}=await supabase.from('profiles').select('id,first_name,last_name').in('id',users);for(const p of people??[])senderByUser.set(p.id,[p.first_name,p.last_name].filter(Boolean).join(' '));})():Promise.resolve(),accounts.length?(async()=>{const {data:senders}=await supabase.from('v_email_oauth_connections_meta').select('id,email_address').eq('company_id',companyId!).in('id',accounts);for(const a of senders??[])if(a.id&&a.email_address)senderByAccount.set(a.id,a.email_address);})():Promise.resolve()]);
    }
    for(const row of data??[]){const id=String(row.id);const metadata=row.metadata&&typeof row.metadata==='object'?row.metadata as Record<string,unknown>:{};const files=leggiAllegati(row.attachments,`${table}:${id}`);
     if(table==='messaging_messages' && Array.isArray(metadata.attachments)){
       for(const item of leggiAllegati(metadata.attachments, `${table}:${id}:social`)){
         if(item.url && !files.some(f=>f.url===item.url)) files.push({...item,path:undefined,bucket:undefined});
       }
     }
     if(table==='company_openwa_messages'&&row.media_path)files.push({id:`${table}:${id}:media`,nome:String(row.media_path).split('/').pop()??'Allegato WhatsApp',mime:String(row.media_type??''),companyWaMessageId:id});
     else {const path=typeof row.media_storage_path==='string'&&row.media_storage_path.startsWith(companyId+'/')?row.media_storage_path:table==='openwa_messages'&&typeof row.media_url==='string'&&!/^https?:/.test(row.media_url)&&!row.media_url.includes('..')?row.media_url:undefined;
      const media=allegatoMedia(typeof row.media_url==='string'?row.media_url:undefined,'',`${table}:${id}:media`,String(metadata.mime_type??row.message_type??'')||undefined,path,table==='openwa_messages'?'openwa-media':path?'whatsapp-media':undefined);if(media && (!files.length || (media.url && !files.some(f=>f.url===media.url)))){if(typeof metadata.filename==='string')media.nome=metadata.filename;files.push(media);}}
     result.set(`${table}:${id}`,{allegati:files,mittente:String((row.from_name&&row.from_email?`${row.from_name} <${row.from_email}>`:row.from_name??row.from_email)??row.from_phone??row.sender_name??(table==='email_outbox'?[senderByUser.get(String(row.user_id)),senderByAccount.get(String(row.oauth_connection_id))].filter(Boolean).join(' '):null)??(row.direction==='outbound'||row.direction==='out'?null:row.contact_name??row.contact_phone)??'')||undefined,destinatario:String(row.to_email??row.to_phone??(Array.isArray(row.to_emails)?row.to_emails.join(', '):''))||undefined});
    }
   }
  }catch{failures.push(table);}}));return {messaggi:result,errori:failures};
 }});
}

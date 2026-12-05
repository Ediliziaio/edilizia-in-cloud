import { leggiAllegati } from './allegati';
import { companyWaInvoke,type CompanyWaMessage } from "@/hooks/useCompanyWhatsappLocale";
import { supabase } from '@/integrations/supabase/client';
import type { ConversazioneListItem, ConversazioneMessaggio } from '@/hooks/useConversazioni';
import type { InvioEmailScheda } from '@/hooks/useInviiEmailScheda';
import { nomiAllegati, testoRicerca, unisciMessaggi, type ConversazioniAdapter, type Interlocutore, type MessaggioAziendale } from './aziendali';

type RpcResult<T>={data:T|null;error:{message:string}|null};
async function rpc<T>(name:string,args:Record<string,unknown>):Promise<T> {
 const call=supabase.rpc.bind(supabase) as unknown as (name:string,args:Record<string,unknown>)=>Promise<RpcResult<T>>;
 const {data,error}=await call(name,args);if(error)throw new Error(error.message);return data as T;
}
type Partner={tipo:'fornitore'|'subappaltatore';id:string;nome:string;email:string|null;telefono:string|null;indirizzi:string[]};
type PartnerMessage={source:string;id:string;direzione:'in'|'out';oggetto:string|null;testo:string|null;ts:string;stato:string;allegati:unknown;doc_tipo:string|null;doc_id:string|null;thread_id:string|null;mittente:string|null;destinatario:string|null};
export function adapterAziendale(companyId:string,conWhatsAppLocale=false):ConversazioniAdapter {
 type Cursor={before:string;before_id:string};
 type PaginaWa={threads:CompanyWaMessage[];next_cursor:Cursor|null};
 const cursori=new Map<number,Cursor|null>([[0,null]]);
 const messaggiCursori=new Map<string,Map<number,Cursor|null>>();
 let lista:Promise<ConversazioneListItem[]>|null=null;let letta=0;
 function legacy(){if(!lista||Date.now()-letta>30_000){letta=Date.now();lista=rpc<ConversazioneListItem[]>('conversazioni_lista',{p_company_id:companyId}).catch(e=>{lista=null;throw e;});}return lista;}
 return {
  async aggiorna(p,patch){const {error}=await supabase.from('conversazioni').upsert({company_id:companyId,entita_tipo:p.tipo,entita_id:p.id,...patch,updated_at:new Date().toISOString()},{onConflict:'company_id,entita_tipo,entita_id'});if(error)throw error;lista=null;},
  async elenco(cerca,pagina,tipo){
   const [partners,vecchie,locali]=await Promise.all([
    (!tipo||tipo==='fornitore'||tipo==='subappaltatore')?rpc<Partner[]>('conversazioni_partner',{p_company_id:companyId,p_cerca:cerca,p_offset:pagina*50,p_tipo:tipo??null}):Promise.resolve([]),(tipo==='fornitore'||tipo==='subappaltatore')?Promise.resolve([]):legacy(),
    conWhatsAppLocale&&(!tipo||tipo==='numero')&&cursori.has(pagina)?companyWaInvoke<PaginaWa>('threads',companyId,{...cursori.get(pagina),limit:50}):Promise.resolve({threads:[],next_cursor:null}),
   ]);
   if(locali.next_cursor)cursori.set(pagina+1,locali.next_cursor);
   const q=testoRicerca(cerca);
   // The existing guarded full-text RPC preserves commercial/contact visibility.
   const content=q.length>=3&&vecchie.length?await rpc<Array<{entita_tipo:string;entita_id:string}>>('conversazioni_cerca',{p_company_id:companyId,p_query:cerca}):[];
   const keys=new Set(content.map(p=>`${p.entita_tipo}:${p.entita_id}`));
   const clienti=vecchie.filter(p=>(!tipo||p.entita_tipo===tipo)&&(!q||testoRicerca([p.nome,p.email,p.telefono,p.anteprima].join(' ')).includes(q)||keys.has(`${p.entita_tipo}:${p.entita_id}`)));
   const numeri:Interlocutore[]=locali.threads.filter(m=>testoRicerca(`${m.chat_id} ${m.body}`).includes(q)).map((m):Interlocutore=>({tipo:'numero',id:`${m.session_id}|${m.chat_id}`,nome:`+${m.chat_id?.split('@')[0]??''}`,email:null,telefono:m.chat_id?.split('@')[0],anteprima:m.body,whatsappLocale:{sessionId:m.session_id,chatId:m.chat_id!}}));
   const sommari=partners.length?await rpc<Array<{id:string;tipo:string;stato:'aperta'|'chiusa';assegnato_a:string|null;non_letti:number;ultimo_ts:string|null;anteprima:string|null}>>('conversazioni_partner_sommari',{p_company_id:companyId,p_persone:partners.map(p=>({tipo:p.tipo,id:p.id}))}):[];
   const righe:Interlocutore[]=[...numeri,...partners.map(p=>{const m=sommari.find(m=>m.id===p.id&&m.tipo===p.tipo);return {...p,email:p.email||p.indirizzi[0]||null,nonLetti:m?.non_letti??0,stato:m?.stato??'aperta',assegnatoA:m?.assegnato_a,ultimoTs:m?.ultimo_ts,ultimoCanale:m?.ultimo_ts?'email' as const:null,anteprima:m?.anteprima};}),...clienti.slice(pagina*50,(pagina+1)*50).map(p=>({tipo:p.entita_tipo,id:p.entita_id,nome:p.nome||p.email||'Senza nome',email:p.email,telefono:p.telefono,anteprima:p.anteprima,nonLetti:p.non_letti,stato:p.stato==='chiusa'?'chiusa':'aperta',assegnatoA:p.assegnato_a,ultimoTs:p.ultimo_ts,ultimoCanale:p.ultimo_canale}))];
   return {righe:righe.sort((a,b)=>a.nome.localeCompare(b.nome,'it')),altre:!!locali.next_cursor||partners.length===50||clienti.length>(pagina+1)*50};
  },
  async messaggi(p,documento,pagina){
   if(p.whatsappLocale){
    const cursor=messaggiCursori.get(p.id)??new Map<number,Cursor|null>([[0,null]]);messaggiCursori.set(p.id,cursor);
    if(pagina>0&&!cursor.has(pagina))return {righe:[],altre:false};
    const result=await companyWaInvoke<{messages:CompanyWaMessage[];next_cursor:Cursor|null}>('thread_messages',companyId,{session_id:p.whatsappLocale.sessionId,chat_id:p.whatsappLocale.chatId,...cursor.get(pagina),limit:50});
    if(result.next_cursor)cursor.set(pagina+1,result.next_cursor);
    return {righe:result.messages.map((m):MessaggioAziendale=>({id:m.id,fonte:'company_openwa_messages',canale:'whatsapp',direzione:m.direction==='inbound'?'in':'out',testo:m.body,data:m.created_at,stato:m.status})),altre:!!result.next_cursor};
   }
   if(p.tipo==='numero')return {righe:[],altre:false};
   if(p.tipo==='fornitore'||p.tipo==='subappaltatore'){
    const rows=await rpc<PartnerMessage[]>('conversazioni_partner_messaggi',{p_company_id:companyId,p_tipo:p.tipo,p_id:p.id,p_documento_tipo:documento?.tipo??null,p_documento_id:documento?.id??null,p_offset:pagina*100});
    return {righe:unisciMessaggi(rows.map(m=>({id:m.id,fonte:m.source,canale:'email',direzione:m.direzione,oggetto:m.oggetto,testo:m.testo,data:m.ts,stato:m.stato,allegati:nomiAllegati(m.allegati),fileAllegati:leggiAllegati(m.allegati,`${m.source}:${m.id}`),documento:m.doc_tipo&&m.doc_id?{tipo:m.doc_tipo,id:m.doc_id}:null,threadId:m.thread_id,mittente:m.mittente,destinatario:m.destinatario}))),altre:rows.length===100};
   }
   if(pagina>0)return {righe:[],altre:false};
   const [rows,inviate]=await Promise.all([
    rpc<ConversazioneMessaggio[]>('conversazione_timeline',{p_entita_tipo:p.tipo,p_entita_id:p.id}),
    rpc<InvioEmailScheda[]>('scheda_email_inviate',{p_tipo:p.tipo,p_id:p.id,p_limite:200}),
   ]);
   return {righe:unisciMessaggi([...rows.map(m=>({id:m.ref_id,fonte:m.ref_tabella,canale:m.canale,direzione:m.direzione,oggetto:m.oggetto,testo:m.testo,data:m.ts})),...inviate.filter(m=>!rows.some(r=>r.ref_tabella==='email_delivery_log'&&r.ref_id===m.id)).map(m=>({id:m.id,fonte:'email_delivery_log',canale:'email' as const,direzione:'out' as const,oggetto:m.oggetto,testo:m.tipo_invio?`Invio dal gestionale · ${m.tipo_invio}`:null,data:m.inviata_il,stato:m.stato,allegati:m.allegati??[],mittente:m.mittente,destinatario:m.destinatario}))]),altre:false};
  },
 };
}

import type {QuoteChatRequest} from '../../../supabase/functions/_shared/quoteConversation';
/** Compatibilità del solo proxy locale con il lettore remoto precedente:
 * gli zeri restano fatti confermati e protetti, mai quantità ignote o nuove righe.
 * Il documento originale e le sue 63 righe non vengono modificati. */
export function quoteLegacyZeroContext(request:QuoteChatRequest):QuoteChatRequest {
 const zeros=request.lines.filter(line=>line.quantity===0);
 if(!zeros.length)return request;
 const facts=zeros.map(line=>({id:line.id,title:line.title,quantity:0,unit:line.unit}));
 let text=`QUANTITÀ ZERO ESPLICITE DEL DOCUMENTO, CONFERMATE E PROTETTE: ${JSON.stringify(facts)}. Queste voci restano nel computo completo, con importo zero. Non chiedere la quantità, non stimarla, non modificarle e non ricrearle. Per correggerle l’utente usa l’editor della voce.`;
 const extra:QuoteChatRequest['messages']=[];
 while(text.length){extra.push({role:'assistant',text:text.slice(0,3000)});text=text.slice(3000);}
 const messages=[...request.messages.slice(0,-1),...extra,request.messages.at(-1)!];
 if(messages.length>20||messages.reduce((n,m)=>n+m.text.length,0)>24000)throw new Error('Contesto completo troppo ampio per il servizio AI configurato. Nessun dato eliminato.');
 const context={...request.context,brief:request.context?.brief??'',plan:request.context?.plan??null,protectedLineIds:[...new Set([...(request.context?.protectedLineIds??[]),...zeros.map(line=>line.id)])]};
 return {...request,lines:request.lines.filter(line=>line.quantity!==0),messages,context};
}

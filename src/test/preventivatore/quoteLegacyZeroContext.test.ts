import {expect,it} from 'vitest';
import {quoteLegacyZeroContext} from '@/lib/preventivi/quoteLegacyZeroContext';
import type {QuoteChatRequest} from '../../../supabase/functions/_shared/quoteConversation';
const row=(id:string,quantity:number)=>({id,title:'Punto luce',description:'Dati originali',quantity,unit:'cad',quantityBasis:'File originale',referenceId:null as null});
const request:QuoteChatRequest={version:1,companyId:'d2000000-0000-4000-a000-000000000002',sessionId:crypto.randomUUID(),turnId:crypto.randomUUID(),revision:0,sourceId:null,messages:[{role:'user',text:'Verifica senza cambiare le righe'}],lines:[row('zero',0),row('work',20)]};
it('conserva gli zeri come evidenza protetta e non trasforma né altera il documento',()=>{
 const before=structuredClone(request),wire=quoteLegacyZeroContext(request);
 expect(request).toEqual(before);expect(wire.lines).toEqual([request.lines[1]]);
 expect(wire.context?.protectedLineIds).toContain('zero');expect(wire.messages.at(-1)).toEqual(request.messages.at(-1));
 expect(wire.messages[0].text).toContain('"quantity":0');expect(wire.messages[0].text).toContain('non modificarle');
 expect(wire.lines.every(line=>line.quantity===null||line.quantity>=0.01)).toBe(true);
});
it('non cambia le richieste compatibili e non tronca il contesto per farlo entrare',()=>{
 const normal={...request,lines:[row('work',20)]};expect(quoteLegacyZeroContext(normal)).toBe(normal);
 expect(()=>quoteLegacyZeroContext({...request,messages:[...Array.from({length:20},()=>({role:'assistant' as const,text:'dato'})),request.messages[0]]})).toThrow('troppo ampio');
});

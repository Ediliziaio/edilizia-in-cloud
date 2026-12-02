import {beforeEach,expect,it,vi} from 'vitest';
import {voceVuota} from '@/lib/computo/editorNativo';
const db=vi.hoisted(()=>({tables:{} as Record<string,unknown[]>,errorTable:'',calls:[] as {table:string;columns:string;filters:unknown[][]}[]}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:(table:string)=>{
 const call={table,columns:'',filters:[] as unknown[][]};db.calls.push(call);
 const query={select:(columns:string)=>{call.columns=columns;return query;},eq:(...args:unknown[])=>{call.filters.push(args);return query;},ilike:(...args:unknown[])=>{call.filters.push(args);return query;},or:(...args:unknown[])=>{call.filters.push(args);return query;},order:()=>query,limit:()=>query,abortSignal:()=>Promise.resolve({data:db.tables[table]??[],error:table===db.errorTable?{message:'offline'}:null})};
 return query;
}}}));
import {leggiPrezziAzienda} from '@/lib/computo/listinoPrezziAzienda';
const row={...voceVuota(),descrizione:'Posa corrugato',unita:'ml',quantita:'85',prezzo:'4.2'};
const tariffa={id:'tariffa',company_id:'tenant',nome:'Posa corrugato',descrizione:'',codice:'MAN-01',unita:'ml',unita_fatturazione:'pz',prezzo_vendita:5,attivo:true,attiva:true};
beforeEach(()=>{db.calls=[];db.errorTable='';db.tables={rst_listino_voci:[],tariffe_aziendali:[tariffa]};});
it('trova anche Manodopera e servizi e usa l’unità aziendale senza trasformare il costo in vendita',async()=>{
 const refs=await leggiPrezziAzienda('tenant',row,new AbortController().signal);
 expect(refs[0]).toMatchObject({code:'MAN-01',price:5,unit:'ml',sourceName:'Il mio listino · Manodopera e servizi'});
 for(const c of db.calls){expect(c.filters).toContainEqual(['company_id','tenant']);expect(c.columns).not.toMatch(/costo|ricarico|custom_field/);}
});
it('esclude voci archiviate e righe di altre aziende anche se il client le restituisse',async()=>{
 db.tables.tariffe_aziendali=[{...tariffa,company_id:'altra'},{...tariffa,attivo:false},{...tariffa,attiva:false}];
 db.tables.rst_listino_voci=[{id:'estranea',company_id:'altra',descrizione:'Posa corrugato',prezzo_unitario:1,unita_misura:'ml'}];
 expect(await leggiPrezziAzienda('tenant',row,new AbortController().signal)).toEqual([]);
});
it('conserva il prezzo mancante e distingue le lavorazioni dalle tariffe',async()=>{
 db.tables.tariffe_aziendali=[{...tariffa,prezzo_vendita:null}];
 db.tables.rst_listino_voci=[{id:'lavorazione',company_id:'tenant',codice:'LAV-01',descrizione:'Posa corrugato',prezzo_unitario:6,unita_misura:'ml'}];
 const refs=await leggiPrezziAzienda('tenant',row,new AbortController().signal);
 expect(refs.find(r=>r.id==='tariffa')?.price).toBeNull();
 expect(refs.find(r=>r.id==='lavorazione')).toMatchObject({price:6,sourceName:'Il mio listino · Lavorazioni'});
});
it('un errore di lettura non viene presentato come assenza di prezzi',async()=>{
 db.errorTable='tariffe_aziendali';await expect(leggiPrezziAzienda('tenant',row,new AbortController().signal)).rejects.toThrow('non disponibile');
});

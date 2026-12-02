import { webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { posVuoto } from '../../../supabase/functions/_shared/posModello';
import { leggiFonteAppPos, confrontaFontiEmissionePos, type FonteAppPos } from '../../../supabase/functions/_shared/posVariazioni';
import { verificaVariazioniPos } from '../../../supabase/functions/_shared/posVariazioniServer';
import { sha256Hex } from '../../../supabase/functions/_shared/improntaDocumento';
import type { preparaPosDaApp } from '../../../supabase/functions/_shared/posDatiApp';
const companyId='11111111-1111-4111-8111-111111111111', posId='22222222-2222-4222-8222-222222222222', orderId='33333333-3333-4333-8333-333333333333';
const id='44444444-4444-4444-8444-444444444444', token='55555555-5555-4555-8555-555555555555';
const p={companyId,posId,orderId,revisione:2};
function fonte(): FonteAppPos {return {tipo:'dati_app_rilevati_durante_preparazione',commessa:{id:orderId,company_id:companyId},contenuto_rilevato:posVuoto(),contesto:{mezzi:[],subappaltatori:[],fasi:[],organico:[]},riferimenti:{attestati:[]}};}
afterEach(()=>vi.unstubAllGlobals());
async function laboratorio() {
 vi.stubGlobal('crypto',webcrypto);
 const prima=fonte(), dopo=fonte();
 const text=JSON.stringify(prima), bytes=new TextEncoder().encode(text), hash=await sha256Hex(bytes);
 const e={id,token,company_id:companyId,pos_id:posId,revisione:1,stato:'completa',origine:'approvazione_corrente',emesso_il:'2026-12-01T10:00:00Z',manifest:{versione:1,emissioneId:id,companyId,posId,revisione:1,origine:'approvazione_corrente',file:[{ruolo:'fonti',path:`${companyId}/${id}/${token}/fonti.json`,sha256:hash,dimensione:bytes.length}],psc:undefined as unknown}};
 const letture: unknown[][]=[];
 const avvio={stato:'non_previsto',psc:null as unknown};
 const download=vi.fn(async()=>({data:{size:bytes.length,arrayBuffer:async()=>bytes.buffer},error:null}));
 let presente=true, erroreAvvio=false;
 const db={from:(table:string)=>{
  const q={select:(...a:unknown[])=>{letture.push([table,'select',...a]);return q;},eq:(...a:unknown[])=>{letture.push([table,'eq',...a]);return q;},lte:(...a:unknown[])=>{letture.push([table,'lte',...a]);return q;},order:()=>q,limit:()=>q,maybeSingle:async()=>({data:table==='pos_emissioni'?(presente?e:null):avvio,error:table==='sicurezza_avvio_commessa'&&erroreAvvio?new Error('rete'):null})};return q;
 },storage:{from:(b:string)=>{expect(b).toBe('pos-emissioni');return {download};}}};
 const rileva=vi.fn(async()=>({order:dopo.commessa,contenuto:dopo.contenuto_rilevato,contesto:dopo.contesto,fonti:dopo.riferimenti})) as unknown as typeof preparaPosDaApp;
 return {db,e,avvio,download,prima,dopo,rileva,letture,nessuna:()=>{presente=false;},erroreAvvio:()=>{erroreAvvio=true;}};
}
describe('Monitoraggio fonti POS senza scritture',()=>{
 it('riconosce solo baseline originali della stessa azienda e commessa, anche nel pacchetto esteso',()=>{
  expect(leggiFonteAppPos({fonti_app:fonte()},companyId,orderId)).toEqual(fonte());
  expect(leggiFonteAppPos(fonte(),'altra',orderId)).toBeNull();
  expect(leggiFonteAppPos(fonte(),companyId,'altra')).toBeNull();
  expect(leggiFonteAppPos({tipo:'contenuto_archiviato'},companyId,orderId)).toBeNull();
 });
 it('nessuna emissione significa non verificabile, senza scaricare o rielaborare tutte le fonti',async()=>{const l=await laboratorio();l.nessuna();expect((await verificaVariazioniPos(l.db,p,l.rileva)).stato).toBe('non_verificabile');expect(l.download).not.toHaveBeenCalled();expect(l.rileva).not.toHaveBeenCalled();});
 it('ripetere il controllo restituisce lo stesso risultato senza mutazioni, con filtri tenant e revisione',async()=>{const l=await laboratorio();const ora=new Date('2026-12-02T10:00:00Z');const a=await verificaVariazioniPos(l.db,p,l.rileva,ora);expect(await verificaVariazioniPos(l.db,p,l.rileva,ora)).toEqual(a);expect(a.stato).toBe('nessuna_variazione');expect(l.letture).toContainEqual(['pos_emissioni','eq','company_id',companyId]);expect(l.letture).toContainEqual(['sicurezza_avvio_commessa','eq','order_id',orderId]);expect(l.letture).toContainEqual(['pos_emissioni','lte','revisione',2]);expect(JSON.stringify(a)).not.toContain('file_path');});
 it('le personalizzazioni del POS non sono un input del confronto: si confrontano le fonti congelate',async()=>{const l=await laboratorio();const risultato=await verificaVariazioniPos(l.db,{...p,contenuto:{opera:{descrizione_attivita:'Adattata dal tecnico'}}} as typeof p,l.rileva);expect(risultato.voci).toEqual([]);});
 it('segnala gruppi e sezioni, senza restituire nominativi o documenti HR',async()=>{const l=await laboratorio();(l.dopo.contenuto_rilevato as ReturnType<typeof posVuoto>).impresa.datore_lavoro='Nome riservato';l.dopo.contesto.mezzi=[{nome:'Gru',targa:'ABC'}];l.dopo.riferimenti.attestati=[{id:'segreto',titolo:'Corso'}];const r=await verificaVariazioniPos(l.db,p,l.rileva);expect(r.stato).toBe('da_riesaminare');expect(r.voci.map(x=>x.id)).toEqual(['impresa','mezzi','attestati']);expect(JSON.stringify(r)).not.toContain('Nome riservato');expect(JSON.stringify(r)).not.toContain('segreto');});
 it('l’ordine dei record non produce allarmi; rimozioni, duplicati e quantità restano diversi',()=>{const a=fonte(),b=fonte();a.contesto.mezzi=[{nome:'A'},{nome:'B'}];b.contesto.mezzi=[{nome:'B'},{nome:'A'}];expect(confrontaFontiEmissionePos(a,b)).toEqual([]);b.contesto.mezzi=[{nome:'B'}];expect(confrontaFontiEmissionePos(a,b).map(x=>x.id)).toEqual(['mezzi']);b.contesto.mezzi=[{nome:'A'},{nome:'B'},{nome:'A'}];expect(confrontaFontiEmissionePos(a,b)).toHaveLength(1);});
 it('rileva la validità delle nomine anche con contenuto identico, ignorando il solo updated_at',()=>{const a=fonte(),b=fonte();a.riferimenti.incarichi=[{id:'incarico',ruolo:'rspp',al:'2027-12-31',updated_at:'prima'}];b.riferimenti.incarichi=[{id:'incarico',ruolo:'rspp',al:'2027-12-31',updated_at:'dopo'}];expect(confrontaFontiEmissionePos(a,b)).toEqual([]);b.riferimenti.incarichi=[{id:'incarico',ruolo:'rspp',al:'2026-12-03'}];expect(confrontaFontiEmissionePos(a,b).map(x=>x.id)).toEqual(['incarichi']);a.riferimenti.figure_candidati=[{id:'figura',ruolo:'rspp',scadenza:'2028-01-01'}];b.riferimenti.figure_candidati=[{id:'figura',ruolo:'rspp',scadenza:'2027-01-01'}];expect(confrontaFontiEmissionePos(a,b).map(x=>x.id)).toContain('validita_figure');});
 it('non segue percorsi iniettati o riferimenti di un’altra azienda',async()=>{const l=await laboratorio();l.e.manifest.file[0].path='altra/fonte.json';await expect(verificaVariazioniPos(l.db,p,l.rileva)).rejects.toThrow(/riferimento/);expect(l.download).not.toHaveBeenCalled();});
 it('rifiuta un’identità emissione di un altro tenant prima dello storage',async()=>{const l=await laboratorio();l.e.company_id='altra';await expect(verificaVariazioniPos(l.db,p,l.rileva)).rejects.toThrow(/Identità/);expect(l.download).not.toHaveBeenCalled();});
 it('un file mancante o troppo grande non diventa nessuna variazione',async()=>{const l=await laboratorio();l.e.manifest.file[0].dimensione=9*1024*1024;await expect(verificaVariazioniPos(l.db,p,l.rileva)).rejects.toThrow(/riferimento/);expect(l.download).not.toHaveBeenCalled();});
 it('l’impronta è verificata sui byte e le fonti attuali non si leggono se non corrisponde',async()=>{const l=await laboratorio();l.e.manifest.file[0].sha256='f'.repeat(64);await expect(verificaVariazioniPos(l.db,p,l.rileva)).rejects.toThrow(/impronta/);expect(l.rileva).not.toHaveBeenCalled();});
 it('due file fonti non vengono scelti arbitrariamente',async()=>{const l=await laboratorio();l.e.manifest.file.push({...l.e.manifest.file[0]});await expect(verificaVariazioniPos(l.db,p,l.rileva)).rejects.toThrow(/riferimento/);});
 it('PSC da decidere resta un avviso e non viene interpretato come non previsto',async()=>{const l=await laboratorio();l.avvio.stato='da_valutare';expect((await verificaVariazioniPos(l.db,p,l.rileva)).voci.map(x=>x.id)).toEqual(['psc_da_definire']);});
 it('la lettura PSC interrotta impedisce un esito verde',async()=>{const l=await laboratorio();l.erroreAvvio();await expect(verificaVariazioniPos(l.db,p,l.rileva)).rejects.toThrow(/decisione/);});
 it('una fonte attuale di altra commessa non viene confrontata',async()=>{const l=await laboratorio();l.dopo.commessa.id='altra';await expect(verificaVariazioniPos(l.db,p,l.rileva)).rejects.toThrow(/complete/);});
 it('il trascorrere di una scadenza dalla data di emissione genera riesame, senza inventare la validità dei documenti',async()=>{const l=await laboratorio();l.dopo.riferimenti.figure_candidati=[{id:'figura',scadenza:'2026-12-01'}];expect((await verificaVariazioniPos(l.db,p,l.rileva,new Date('2026-12-01T22:00:00Z'))).voci.map(x=>x.id)).not.toContain('scadenze');expect((await verificaVariazioniPos(l.db,p,l.rileva,new Date('2026-12-01T23:30:00Z'))).voci.map(x=>x.id)).toContain('scadenze');l.dopo.riferimenti.figure_candidati=[{id:'figura',scadenza:'2026-11-30'}];expect((await verificaVariazioniPos(l.db,p,l.rileva,new Date('2026-12-02T10:00:00Z'))).voci.map(x=>x.id)).not.toContain('scadenze');});
 it('un nuovo PSC richiede riesame e il cambio hash viene rilevato',async()=>{const l=await laboratorio();const psc={archivio:'sicurezza_documenti',id:'psc-1',company_id:companyId,order_id:orderId,titolo:'PSC',file_name:'psc.pdf',file_path:`${companyId}/psc.pdf`,data_documento:'2026-12-01',revisione:'1',sha256:'a'.repeat(64)};l.avvio.stato='previsto';l.avvio.psc=psc;expect((await verificaVariazioniPos(l.db,p,l.rileva)).voci.map(x=>x.id)).toEqual(['psc']);l.e.manifest.psc=psc;expect((await verificaVariazioniPos(l.db,p,l.rileva)).stato).toBe('nessuna_variazione');l.avvio.psc={...psc,sha256:'b'.repeat(64)};expect((await verificaVariazioniPos(l.db,p,l.rileva)).stato).toBe('da_riesaminare');});
});

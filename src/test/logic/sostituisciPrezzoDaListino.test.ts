import{describe,it,expect}from'vitest';
import{readFileSync}from'node:fs';
import{sostituisciPrezzoDaListino}from'@/lib/preventivi/sostituisciPrezzoDaListino';
import{progressioneIniziale,type ProgressioneVoce}from'@/lib/preventivi/progressioneVoce';
const snapshot={version:1 as const,origin:'catalogue'as const,reference:{sourceId:'src',sourceName:'Synthetic',edition:'2026',id:'ref',code:'A',description:'Synthetic',unit:'mq',price:25},acquiredAt:'2026-12-01T10:00:00Z',manualOverride:false,basis:null as string|null};
const row=()=>({id:'row',analisi_riga_id:'stable',descrizione:'Descrizione da conservare',quantita:12.5,unita_misura:'mq',prezzo_unitario:10,costo_materiali:null as number|null,costo_manodopera:null as number|null,
 progressione_dati:{...progressioneIniziale({quantita:12.5,vendita:10,costo:null}),costo:{stato:'attesa_fornitore'as const,motivo:'Private reason',offertaId:'private-id',offertaRigaId:'private-row'}},
 provenienza_prezzo:{...snapshot,manualOverride:true},ambiente:'Bagno',misure:{larghezza:2.5},sconto_pct:5});
const choice=()=>({unita_misura:'mq',sourceUnit:'m²',prezzo_unitario:25,provenienza_prezzo:snapshot,listino_voce_id:'new-source',costo_materiali:999,costo_manodopera:999,quantita:1000,descrizione:'Nuovo titolo da non imporre'});
describe('sostituzione esplicita di prezzo e fonte',()=>{
 it('sostituisce una sola riga preservando identità, quantità, testi, misure e costi privati',()=>{
  const original=row(),other={...row(),id:'other',analisi_riga_id:'other-stable'};const before=structuredClone(original);
  const result=sostituisciPrezzoDaListino([original,other],'stable',[choice()]);expect(result.errore).toBeUndefined();
  const next=result.voci!;expect(next).toHaveLength(2);expect(next[1]).toBe(other);expect(next[0]).toMatchObject({id:'row',analisi_riga_id:'stable',quantita:12.5,descrizione:original.descrizione,unita_misura:'mq',costo_materiali:null as number|null,costo_manodopera:null as number|null,ambiente:'Bagno',misure:{larghezza:2.5},prezzo_unitario:25,listino_voce_id:'new-source'});
  expect(next[0].progressione_dati.costo).toEqual(original.progressione_dati.costo);expect(next[0].provenienza_prezzo?.manualOverride).toBe(false);expect(original).toEqual(before);
  next[0].progressione_dati.costo.motivo='Copy only';expect(original.progressione_dati.costo.motivo).toBe('Private reason');
 });
 it('mantiene la quantità mancante invece di prendere quella del selettore',()=>{const result=sostituisciPrezzoDaListino([{...row(),quantita:null}],'stable',[choice()]);expect(result.voci![0].quantita).toBeNull();});
 it('non aggiunge righe su target assente o selezione multipla',()=>{expect(sostituisciPrezzoDaListino([row()],'missing',[choice()]).errore).toBe('assente');expect(sostituisciPrezzoDaListino([row()],'stable',[choice(),choice()]).errore).toBe('selezione');});
 it.each(['kg','mc',null,''])('usa la vera unità di origine %s senza fidarsi del mapping mq del selettore',sourceUnit=>{expect(sostituisciPrezzoDaListino([row()],'stable',[{...choice(),sourceUnit}]).errore).toBe('unita');});
 it('anche senza sourceUnit usa l’unità della fotografia prima del mapping del selettore',()=>{expect(sostituisciPrezzoDaListino([row()],'stable',[{...choice(),sourceUnit:undefined,provenienza_prezzo:{...snapshot,reference:{...snapshot.reference,unit:'kg'}}}]).errore).toBe('unita');});
 it('uno zero esplicito rimane zero e un prezzo mancante rimane aperto',()=>{
  const zero=sostituisciPrezzoDaListino([row()],'stable',[{...choice(),prezzo_unitario:0,provenienza_prezzo:{...snapshot,reference:{...snapshot.reference,price:0}}}]);expect(zero.voci![0].prezzo_unitario).toBe(0);
  const pending=sostituisciPrezzoDaListino([row()],'stable',[{...choice(),prezzo_unitario:0,provenienza_prezzo:{...snapshot,reference:{...snapshot.reference,price:null}}}]);expect(pending.voci![0].prezzo_unitario).toBeNull();expect(pending.voci![0].progressione_dati.vendita.stato).toBe('da_definire');
 });
 it.each([NaN,Infinity,-1])('respinge prezzo invalido %s senza aggiornare',prezzo_unitario=>expect(sostituisciPrezzoDaListino([row()],'stable',[{...choice(),prezzo_unitario}]).errore).toBe('prezzo'));
 it('un prezzo diverso dalla fotografia è marcato come override senza cambiare la fonte',()=>{const r=sostituisciPrezzoDaListino([row()],'stable',[{...choice(),prezzo_unitario:30}]);expect(r.voci![0].provenienza_prezzo).toMatchObject({manualOverride:true,reference:{price:25}});expect(snapshot.manualOverride).toBe(false);});
 it('i vecchi editor senza metadati privati non ne inventano durante una scelta commerciale',()=>{const{progressione_dati:_p,...raw}=row();const legacy:typeof raw&{progressione_dati?:ProgressioneVoce|null}=raw;const r=sostituisciPrezzoDaListino([legacy],'stable',[choice()]);expect(r.voci![0].progressione_dati?.costo).toBeUndefined();});
 it.each(['bagni','tetti','climatizzazione','elettrico','termoidraulico','pavimenti','piscine','ristrutturazione'])('%s collega il Provider e il picker alla sostituzione comune',module=>{
  const src=readFileSync(`src/components/${module}/ComputoEditor/ComputoEditor.tsx`,'utf8');expect(src).toContain('onListino:id=>{setTargetPrezzo(id);setGlobalPickerOpen(true);}');expect(src).toContain('sostituisciPrezzoDaListino(value,targetPrezzo,scelte)');expect(src).toContain('if(!open)setTargetPrezzo(null)');
 });
});

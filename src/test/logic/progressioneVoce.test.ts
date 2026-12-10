import {describe,it,expect} from 'vitest';
import {progressioneIniziale,progressionePubblica,importoProgressivo,validaProgressioni,riepilogoProgressivo,puntiDaCompletare} from '@/lib/preventivi/progressioneVoce';
import {fotografaRevisione} from '@/lib/computo/revisioniComputo';
import {bozzaVuota,voceVuota} from '@/lib/computo/editorNativo';
import {calcTotaliComputo} from '@/lib/preventivi/calcoliComputo';
const p=()=>progressioneIniziale({quantita:2,vendita:50,costo:30});
describe('contratto unico dati progressivi',()=>{
 it('distingue assenza, zero intenzionale e costo mancante',()=>{
  const aperta=progressioneIniziale({quantita:2,vendita:null,costo:null});
  expect(importoProgressivo({quantita:2,prezzo:null,progressione:aperta})).toBeNull();
  const zero=progressioneIniziale({quantita:2,vendita:0,costo:0});
  expect(importoProgressivo({quantita:2,prezzo:0,progressione:zero})).toBe(0);
  expect(riepilogoProgressivo([{id:'a',quantita:2,prezzo:0,costoUnitario:0,progressione:zero}])).toMatchObject({totaleCompleto:true,margineCompleto:true});
 });
 it('mantiene quattro stati indipendenti e non divulga metadati dei costi',()=>{
  const value={...p(),materiale:{stato:'attesa_fornitore' as const,motivo:'Modello da scegliere'},costo:{stato:'attesa_fornitore' as const,motivo:'RISERVATO',fornitoreId:'privato'}};
  expect(puntiDaCompletare([{id:'a',progressione:value}],false).map(v=>v.campo)).toEqual(['materiale']);
  expect(JSON.stringify(progressionePubblica(value))).not.toMatch(/RISERVATO|privato|"costo"/);
 });
 it('il corpo ha un importo confermato senza inventare quantità',()=>{
  const value={...p(),basePrezzo:'corpo' as const,quantita:{stato:'attesa_misura' as const}};
  expect(importoProgressivo({quantita:null,prezzo:125,progressione:value})).toBe(125);
  expect(importoProgressivo({quantita:null,prezzo:125,progressione:{...value,basePrezzo:'misura'}})).toBeNull();
 });
 it('omaggio e incluso altrove non azzerano automaticamente i costi',()=>{
  const value={...p(),trattamento:'omaggio' as const};
  expect(riepilogoProgressivo([{id:'a',quantita:2,prezzo:50,costoUnitario:30,progressione:value}])).toMatchObject({subtotaleValorizzato:0,costiConosciuti:60,margineParziale:-60});
  expect(importoProgressivo({quantita:2,prezzo:50,progressione:{...value,trattamento:'compreso',compresoInId:'padre'}})).toBe(0);
 });
 it('rifiuta inclusioni fuori documento, cicli e alternative selezionate insieme',()=>{
  const included={...p(),trattamento:'compreso' as const,compresoInId:'b'};
  expect(validaProgressioni([{id:'a',progressione:included}])).toContain('La voce che contiene l’importo deve appartenere allo stesso preventivo.');
  expect(validaProgressioni([{id:'a',progressione:included},{id:'b',progressione:{...included,compresoInId:'a'}}]).join(' ')).toContain('ciclo');
  const alt={...p(),partecipazione:'alternativa' as const,gruppoAlternativa:'infissi',alternativaSelezionata:true};
  expect(validaProgressioni([{id:'a',progressione:alt},{id:'b',progressione:alt}]).join(' ')).toContain('al massimo una');
 });
 it('un costo indicativo noto non rende definitivo il margine',()=>{
  const progressione={...p(),costo:{stato:'indicativo' as const}};
  expect(riepilogoProgressivo([{id:'a',quantita:1,prezzo:100,costoUnitario:60,progressione}])).toMatchObject({totaleCompleto:true,costiConosciuti:60,costiIndicativi:1,margineCompleto:false,margineParziale:null});
 });
 it('le revisioni conservano gli stati pubblici ma non i costi privati',()=>{
  const bozza=bozzaVuota();bozza.voci=[{...voceVuota(),quantita:'2',prezzo:'50',progressione_dati:{...p(),costo:{stato:'attesa_fornitore',motivo:'SEGRETO'}}}];
  const revision=fotografaRevisione(bozza,'Rev. 1');
  expect(revision.voci[0].progressione_dati?.vendita.stato).toBe('confermato');
  expect(JSON.stringify(revision)).not.toContain('SEGRETO');
 });
 it('un costo zero confermato mantiene completo il margine negli otto verticali',()=>{
  const value=progressioneIniziale({quantita:1,vendita:100,costo:0});
  expect(calcTotaliComputo([{capitolo_nome:'A',quantita:1,prezzo_unitario:100,sconto_pct:0,costo_materiali:0,costo_manodopera:0,progressione_dati:value}],{sconto_pct:0,iva_pct:22})).toMatchObject({costiCompleti:true,righeSenzaCosto:0});
 });
 it('calcola il parziale sulle sole voci complete dopo sconto e conta quelle aperte',()=>{
  const rows=[{id:'a',quantita:2,prezzo:50,costoUnitario:30,progressione:p()},{id:'b',quantita:1,prezzo:null,costoUnitario:null,progressione:progressioneIniziale({quantita:1,vendita:null,costo:null})}];
  expect(riepilogoProgressivo(rows,10)).toMatchObject({subtotaleValorizzato:100,totaleCompleto:false,vociEconomicheAperte:1,vociCostoAperto:1,margineParziale:30,ricavoParziale:90});
  expect(riepilogoProgressivo([{...rows[0],progressione:{...p(),vendita:{stato:'indicativo'}}}])).toMatchObject({indicativeIncluse:1,totaleCompleto:false});
 });
});

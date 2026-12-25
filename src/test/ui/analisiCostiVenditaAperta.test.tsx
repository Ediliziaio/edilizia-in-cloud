import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AnalisiCostiDialog from '@/components/quotes/AnalisiCostiDialog';
import { analisiVuota, type VoceAnalisi } from '@/lib/preventivi/analisiCosti';
vi.mock('@/lib/campo/lingua/LinguaCampo',()=>({useT:()=> (text:string)=>text,intlCampo:()=> 'it-IT'}));
vi.mock('@/components/quotes/StimaCostiPanel',()=>({default:():null=>null}));
vi.mock('@/components/quotes/ProposteCostiMultiple',()=>({default:():null=>null}));
vi.mock('@/components/quotes/CalendarioPreventivo',()=>({default:():null=>null}));
afterEach(cleanup);
const voce:VoceAnalisi={id:'voce',descrizione:'Posa serramento',fase:'Lavori',quantita:1,unita:'pz',prezzo:null,vendita:null,costoUnitario:100,inclusa:true};
async function apri(costoUnitario:number|null){
 render(<AnalisiCostiDialog title="Preventivo locale" numero="P-1" revisione="Bozza" open onOpenChange={vi.fn()} analisi={analisiVuota()} voci={[{...voce,costoUnitario}]} imponibile={0} />);
 fireEvent.keyDown(screen.getByRole('button',{name:'Altro'}),{key:'Enter'});
 fireEvent.click(await screen.findByRole('menuitem',{name:'Simula totale'}));
}
const valore=(nome:string)=>screen.getByText(nome).parentElement?.textContent;
describe('riepilogo essenziale',()=>{
 it('mantiene mancanti costo e margine senza presentare uno zero come dato completo',()=>{
  render(<AnalisiCostiDialog title="Preventivo locale" numero="P-1" revisione="Bozza" open onOpenChange={vi.fn()} analisi={analisiVuota()} voci={[{...voce,costoUnitario:null}]} imponibile={0} />);
  expect(valore('Costo stimato')).toContain('—');
  expect(valore('Margine previsto')).toContain('—');
  expect(screen.getByRole('status').textContent).toContain('Il margine sarà disponibile');
  expect(screen.queryByRole('menuitem',{name:'Simula totale'})).toBeNull();
 });
});
describe('prezzo obiettivo con vendita ancora da definire',()=>{
 it('propone125 da costo100 e margine20 senza rendere definitivo il margine attuale',async()=>{
  await apri(100);
  expect(valore('Vendita netta obiettivo')).toContain('125,00');
  expect(screen.queryByText('Completa i costi delle lavorazioni incluse per calcolare l’obiettivo.')).toBeNull();
  expect(valore('Margine previsto')).toContain('—');
 });
 it('non propone un prezzo quando anche il costo è ancora mancante',async()=>{
  await apri(null);
  expect(valore('Vendita netta obiettivo')).toContain('—');
  expect(screen.getByText('Completa i costi delle lavorazioni incluse per calcolare l’obiettivo.')).toBeTruthy();
 });
});
describe('voce in detrazione',()=>{
 const apriDetrazione=(costoUnitario:number)=>render(<AnalisiCostiDialog title="Preventivo locale" numero="P-1" revisione="Bozza" open onOpenChange={vi.fn()} analisi={analisiVuota()} imponibile={800}
  voci={[{...voce,quantita:10,prezzo:100,vendita:1000,costoUnitario:60},{...voce,id:'vano',descrizione:'Vano porta',detrazione:true,quantita:-2,prezzo:100,vendita:-200,costoUnitario}]} />);
 it('toglie ricavo e costo: non è in perdita se il prezzo copre il costo',()=>{
  apriDetrazione(60);
  expect(valore('Margine previsto')).toContain('320,00');
  expect(screen.queryByText(/^In perdita/)).toBeNull();
 });
 it('resta in perdita se il prezzo è sotto il costo',()=>{
  apriDetrazione(150);
  expect(screen.getByText(/^In perdita/).textContent).toContain('1');
 });
});

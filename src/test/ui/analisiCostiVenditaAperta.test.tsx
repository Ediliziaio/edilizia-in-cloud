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
 fireEvent.keyDown(screen.getByRole('button',{name:'Altre opzioni'}),{key:'Enter'});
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

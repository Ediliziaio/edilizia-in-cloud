import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analisiVuota, type VoceAnalisi } from '@/lib/preventivi/analisiCosti';
import { bozzaVuota } from '@/lib/computo/editorNativo';
import AnalisiCostiSilvio from '@/components/computo/AnalisiCostiSilvio';
const mock = vi.hoisted(() => ({ salva: vi.fn(), aggiorna: vi.fn(), analisi: null as unknown, versione: 1, economia: null as unknown }));
vi.mock('@/hooks/useAnalisiCostiPreventivo', () => ({ risorseDaTariffaAnalisi: vi.fn(), useAnalisiCostiPreventivo: () => ({analisi:mock.analisi,versione:mock.versione,attesa:false,salva:mock.salva,aggiorna:mock.aggiorna}) }));
vi.mock('@/lib/preventivi/analisiCostiEditor', () => ({ economiaAnalisiComputo: () => mock.economia }));
vi.mock('@/lib/campo/lingua/LinguaCampo', () => ({ useT: () => (s:string) => s, intlCampo: () => 'it-IT' }));
vi.mock('@/components/quotes/ConfrontoConsuntivoCosti', () => ({ ConfrontoConsuntivoCosti: (): null => null }));
vi.mock('@/components/quotes/PropostaComposizioneSilvio', () => ({ default: ({onApplica,voce}:{onApplica:(r:unknown[])=>void;voce:VoceAnalisi}) => <><p>Composizione di {voce.descrizione}</p><button onClick={()=>onApplica([])}>Conferma struttura di prova</button></> }));
vi.mock('@/components/quotes/ProposteCostiMultiple', () => ({ default: (): null => null }));
vi.mock('@/components/computo/ConfrontoModificaCostoSilvio', () => ({ default: (): null => null }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const voce: VoceAnalisi = { id:'voce',descrizione:'Posa serramento',fase:'Lavori',quantita:1,unita:'pz',prezzo:null,vendita:null,costoUnitario:null,inclusa:true };
function prepara() {
 mock.analisi=analisiVuota(); mock.versione=1; mock.economia={voci:[voce],imponibile:0};
 return { companyId:'azienda-a',draftId:'bozza-a',bozza:bozzaVuota(),puoModificare:true,generaComposizione:vi.fn() };
}
describe('analisi costi essenziale e proposte isolate', () => {
 it('il completamento rispetta la ricerca e non apre una lavorazione nascosta',()=>{
  const props=prepara();mock.economia={voci:[voce,{...voce,id:'seconda',descrizione:'Posa pavimenti'}],imponibile:0};render(<AnalisiCostiSilvio {...props}/>);
  fireEvent.change(screen.getByRole('searchbox',{name:'Cerca nell’analisi costi'}),{target:{value:'pavimenti'}});
  fireEvent.click(screen.getByRole('button',{name:'Completa un costo'}));expect(screen.getByRole('region',{name:'Inserisci costo interno'})).toHaveTextContent('Posa pavimenti');
 });
 it('mostra tre trattini per prezzi e costi totalmente mancanti', () => {
  render(<AnalisiCostiSilvio {...prepara()} />);
  expect(screen.getAllByRole('definition').slice(0,6).filter(e=>e.textContent==='—')).toHaveLength(3);
  expect(screen.getByRole('status').textContent).toContain('Il margine sarà disponibile');
 });
 it('invalida la composizione prima della conferma se cambia azienda', () => {
  const props=prepara(); const view=render(<AnalisiCostiSilvio {...props} />);
  fireEvent.click(screen.getByRole('button',{name:'Componi con Silvio'}));
  expect(screen.getByRole('button',{name:'Conferma struttura di prova'})).toBeTruthy();
  view.rerender(<AnalisiCostiSilvio {...props} companyId="azienda-b" />);
  expect(screen.queryByRole('button',{name:'Conferma struttura di prova'})).toBeNull();
  expect(mock.salva).not.toHaveBeenCalled();
 });
 it('invalida la composizione se arriva una nuova versione', () => {
  const props=prepara(); const view=render(<AnalisiCostiSilvio {...props} />);
  fireEvent.click(screen.getByRole('button',{name:'Componi con Silvio'}));
  mock.versione=2; view.rerender(<AnalisiCostiSilvio {...props} />);
  expect(screen.queryByRole('button',{name:'Conferma struttura di prova'})).toBeNull();
  expect(mock.salva).not.toHaveBeenCalled();
 });
});

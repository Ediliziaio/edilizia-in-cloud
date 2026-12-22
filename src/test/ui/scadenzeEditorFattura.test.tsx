import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useReducer } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorPagamentoSection } from '@/pages/azienda/fatturazione/editor/EditorPagamentoSection';
import { editorReducer, useEditorState, type EditorState } from '@/pages/azienda/fatturazione/editor/useEditorState';
import type { DocumentoFiscale } from '@/types/fatturazione';
import { generateXML } from '../../../supabase/functions/_shared/generateXML';
import { ogniXmlNelloSchema } from '../helpers/xsdSuOgniXml';

// Ogni XML generato qui passa dallo schema XSD ufficiale FatturaPA 1.2.2.
vi.mock('../../../supabase/functions/_shared/generateXML', async (originale) =>
  (await import('../helpers/xsdSuOgniXml')).conRegistro(await originale()));
ogniXmlNelloSchema();

const fake = vi.hoisted(() => ({ salva: vi.fn() }));
vi.mock('@/hooks/useAnagraficaAzienda', () => ({ useAnagraficaAzienda: (): { data: null } => ({ data: null }) }));
vi.mock('@/hooks/useDocumentiFiscali', () => ({ useUpdateDocumento: () => ({ mutateAsync: fake.salva, isPending: false }) }));
const base = { id: 'test', company_id:'azienda-sintetica', version:1, stato:'emessa', tipo:'fattura', numero:'1/250', data_emissione:'2026-12-04',
 metodo_pagamento_codice:'MP05', totale_da_pagare:122, totale_documento:122, imponibile_totale:100, iva_totale:22, subtotale:100,
 righe:[{ id:'r1', numero_linea:1, descrizione:'Test', quantita:1, prezzo_unitario:100, aliquota_iva:'22', imponibile:100, imposta:22, totale_riga:122 }],
 scadenze_pagamento:[], cliente_snapshot:{ ragione_sociale:'Cliente sintetico' } } as DocumentoFiscale;
function monta(extra: Partial<DocumentoFiscale> = {}, disabled = false) {
 let state:EditorState = {};
 function Editor() {
  const [s,d] = useReducer(editorReducer, {...base,...extra,_initialized:true});state=s;
  return <EditorPagamentoSection state={s} dispatch={d} disabled={disabled}/>;
 }
 render(<Editor/>);return ()=>state;
}
beforeEach(()=>fake.salva.mockReset().mockResolvedValue({...base,version:2}));
afterEach(()=>{cleanup();vi.useRealTimers();});
describe('scadenze nell’editor fatture',()=>{
 it('30 giorni dal 4 dicembre mostra il 3 gennaio e aggiorna anche la scadenza del documento',()=>{
  const leggi=monta({ data_scadenza:'2026-12-10' });
  fireEvent.click(screen.getByRole('button',{name:'30gg'}));
  expect(leggi().scadenze_pagamento?.[0].data_scadenza).toBe('2027-01-03');
  expect(leggi().data_scadenza).toBe('2027-01-03');
 });
 it('30/60 ripartisce ai centesimi e mostra entrambe le date calcolate dalla fattura',()=>{
  const leggi=monta({totale_da_pagare:100.01});
  fireEvent.click(screen.getByRole('button',{name:/^30\/60$/}));
  expect(leggi().scadenze_pagamento?.map(r=>[r.data_scadenza,r.importo])).toEqual([['2027-01-03',50.01],['2027-02-02',50]]);
  expect(leggi().data_scadenza).toBe('2027-01-03');
 });
 it('60/90 fa due rate a 60 e 90 giorni dalla fattura, ripartite ai centesimi',()=>{
  const leggi=monta({totale_da_pagare:100.01});
  fireEvent.click(screen.getByRole('button',{name:/^60\/90$/}));
  expect(leggi().scadenze_pagamento?.map(r=>[r.data_scadenza,r.importo])).toEqual([['2027-02-02',50.01],['2027-03-04',50]]);
  expect(leggi().data_scadenza).toBe('2027-02-02');
 });
 it('le rate del 60/90 arrivano nell’XML: bonifico a rate (TP01), due scadenze con date e importi, conto su entrambe',()=>{
  const leggi=monta({totale_da_pagare:122,iban_pagamento:'IT60X0542811101000000123456',nome_banca:'Banca sintetica'});
  fireEvent.click(screen.getByRole('button',{name:/^60\/90$/}));
  const doc=leggi();
  const xml=generateXML({...doc,
    riepilogo_iva:[{aliquota:'22',imponibile:100,imposta:22,esigibilita:'I'}],
    cliente_snapshot:{ragione_sociale:'Cliente sintetico',partita_iva:'01234567890',indirizzo_nazione:'IT',indirizzo_via:'Via Verdi 1',indirizzo_cap:'00100',indirizzo_comune:'Roma'}},
   {ragione_sociale:'Impresa sintetica',partita_iva:'09876543210',regime_fiscale:'RF01',indirizzo_via:'Via Roma 1',indirizzo_cap:'00100',indirizzo_comune:'Roma'},'00001');
  const pagamento=xml.slice(xml.indexOf('<DatiPagamento>'),xml.lastIndexOf('</DatiPagamento>'));
  expect(pagamento.match(/<DatiPagamento>/g)).toHaveLength(1);
  expect(pagamento).toContain('<CondizioniPagamento>TP01</CondizioniPagamento>');
  expect([...pagamento.matchAll(/<DataScadenzaPagamento>([^<]+)<\/DataScadenzaPagamento>\s*<ImportoPagamento>([^<]+)</g)].map(r=>[r[1],r[2]])).toEqual([['2027-02-02','61.00'],['2027-03-04','61.00']]);
  expect(pagamento.match(/<ModalitaPagamento>MP05<\/ModalitaPagamento>/g)).toHaveLength(2);
  expect(pagamento.match(/<IBAN>IT60X0542811101000000123456<\/IBAN>/g)).toHaveLength(2);
 });
 it('aggiungere una scadenza usa il residuo, non di nuovo l’intero documento',()=>{
  const leggi=monta({ scadenze_pagamento:[{numero_rata:1,data_scadenza:'2027-01-03',importo:50,metodo_pagamento:'MP05',pagato:false}] });
  fireEvent.click(screen.getByRole('button',{name:/^Scadenza$/}));
  expect(leggi().scadenze_pagamento?.[1].importo).toBe(72);
 });
 it('la scelta della data principale tiene allineata l’unica rata senza ricalcolare prezzi e IVA',()=>{
  const s={...base,totale_documento:123,totale_da_pagare:123,scadenze_pagamento:[{numero_rata:1,data_scadenza:'2027-01-03',importo:123,metodo_pagamento:'MP05',pagato:false}]} as EditorState;
  const dopo=editorReducer(s,{type:'SET_FIELD',field:'data_scadenza',value:'2027-02-02'});
  expect(dopo.scadenze_pagamento?.[0].data_scadenza).toBe('2027-02-02');
  expect(dopo.totale_documento).toBe(123);
 });
 it('salva la sola scadenza modificata di una emessa, non ritrasmette il totale alle guardie delle rate',async()=>{
  const {result}=renderHook(()=>useEditorState(base));
  act(()=>result.current.dispatch({type:'SET_FIELD',field:'data_scadenza',value:'2027-02-02'}));
  await act(async()=>{await result.current.saveNow();});
  expect(fake.salva).toHaveBeenCalledWith({id:'test',version:1,data_scadenza:'2027-02-02',originale:base});
  await waitFor(()=>expect(result.current.isDirty).toBe(false));
 });
 it('inserire 60 giorni calcola immediatamente la data senza alterare importi o numerazione',()=>{
  const leggi=monta();fireEvent.click(screen.getByRole('button',{name:'30gg'}));
  fireEvent.change(screen.getByRole('spinbutton',{name:'Giorni dalla fattura per la rata 1'}),{target:{value:'60'}});
  expect(leggi().scadenze_pagamento?.[0].data_scadenza).toBe('2027-02-02');
  expect(leggi().data_scadenza).toBe('2027-02-02');expect(leggi().totale_documento).toBe(122);expect(leggi().numero).toBe('1/250');
 });
 it('svuotare o inserire giorni non validi non salva date invalide',()=>{
  const leggi=monta();fireEvent.click(screen.getByRole('button',{name:'30gg'}));
  const input=screen.getByRole('spinbutton',{name:'Giorni dalla fattura per la rata 1'});
  for(const value of ['', '-1','1.5','3651']) fireEvent.change(input,{target:{value}});
  expect(leggi().data_scadenza).toBe('2027-01-03');
 });
 it('dopo rimozione e aggiunta le rate hanno numeri univoci',()=>{
  const leggi=monta();fireEvent.click(screen.getByRole('button',{name:/^30\/60$/}));
  fireEvent.click(screen.getAllByRole('button',{name:'Rimuovi la scadenza'})[0]);
  fireEvent.click(screen.getByRole('button',{name:/^Scadenza$/}));
  expect(leggi().scadenze_pagamento?.map(r=>r.numero_rata)).toEqual([1,2]);
 });
 it('una fattura trasmessa resta non modificabile',async()=>{
  const {result}=renderHook(()=>useEditorState({...base,stato:'consegnata',sdi_stato:'RC'}));
  await act(async()=>{await result.current.saveNow();});
  expect(result.current.puoSalvare).toBe(false);expect(fake.salva).not.toHaveBeenCalled();
 });
});

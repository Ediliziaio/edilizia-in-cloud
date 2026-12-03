import {useState} from 'react';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,describe,it,expect,vi} from 'vitest';
import {ProgressioneVoceEditor,DaCompletarePreventivo} from '@/components/preventivi/ProgressioneVoceEditor';
import {progressioneIniziale,type ProgressioneVoce} from '@/lib/preventivi/progressioneVoce';
vi.mock('@/lib/campo/lingua/LinguaCampo',()=>({useT:()=> (text:string)=>text}));
afterEach(cleanup);
describe('controlli progressivi negli editor esistenti',()=>{
 it('modifica stati indipendenti e offre azione per il dato aperto',()=>{
  const apri=vi.fn();
  function Editor(){const[p,setP]=useState<ProgressioneVoce>(progressioneIniziale({quantita:2,vendita:null,costo:null,materiale:''}));return <><ProgressioneVoceEditor value={p} onChange={setP} quantita={2} vendita={null} costo={null} voceId="a" vediCosti/><DaCompletarePreventivo voci={[{id:'a',nome:'Infisso',progressione:p}]} vediCosti onApri={apri}/></>;}
  render(<Editor/>);
  fireEvent.change(screen.getByLabelText('Materiale o soluzione · Stato'),{target:{value:'attesa_fornitore'}});
  expect(screen.getByLabelText('Quantità · Stato')).toHaveValue('confermato');
  expect(screen.getByLabelText('Prezzo di vendita · Stato')).toHaveValue('da_definire');
  fireEvent.click(screen.getByText(/^Da completare/));
  fireEvent.click(screen.getAllByRole('button',{name:'Completa il dato'})[0]);
  expect(apri).toHaveBeenCalledWith('a','materiale');
 });
 it('non espone i motivi dei costi senza autorizzazione',()=>{
  const p={...progressioneIniziale({quantita:1,vendita:100}),costo:{stato:'attesa_fornitore' as const,motivo:'RISERVATO-PREZZO'}};
  render(<><ProgressioneVoceEditor value={p} onChange={vi.fn()} quantita={1} vendita={100} voceId="a"/><DaCompletarePreventivo voci={[{id:'a',nome:'Infisso',progressione:p}]} onApri={vi.fn()}/></>);
  expect(screen.queryByLabelText('Costo aziendale · Stato')).toBeNull();
  expect(screen.queryByText(/RISERVATO-PREZZO/)).toBeNull();
 });
});


it('mostra solo un comando compatto, apre il pannello e restituisce il focus con Escape',async()=>{
 const p=progressioneIniziale({quantita:2,vendita:null});
 render(<DaCompletarePreventivo voci={[{id:'a',nome:'Infisso',progressione:p}]} onApri={vi.fn()}/>);
 const trigger=screen.getByRole('button',{name:/Da completare/});
 expect(trigger).toHaveAttribute('aria-expanded','false');
 expect(screen.queryByRole('dialog')).toBeNull();
 expect(screen.queryByRole('button',{name:'Completa il dato'})).toBeNull();
 trigger.focus();fireEvent.click(trigger);
 const panel=await screen.findByRole('dialog',{name:'Da completare'});
 expect(trigger).toHaveAttribute('aria-expanded','true');
 fireEvent.keyDown(panel,{key:'Escape'});
 await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
 expect(trigger).toHaveFocus();
});

it('chiude il pannello senza sottrarre il focus al campo da completare',async()=>{
 const p=progressioneIniziale({quantita:2,vendita:null});
 render(<><DaCompletarePreventivo voci={[{id:'a',nome:'Infisso',progressione:p}]} onApri={()=>screen.getByRole('textbox',{name:'Prezzo della voce'}).focus()}/><input aria-label="Prezzo della voce"/></>);
 fireEvent.click(screen.getByRole('button',{name:/Da completare/}));
 fireEvent.click(await screen.findByRole('button',{name:'Completa il dato'}));
 await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
 expect(screen.getByRole('textbox',{name:'Prezzo della voce'})).toHaveFocus();
});

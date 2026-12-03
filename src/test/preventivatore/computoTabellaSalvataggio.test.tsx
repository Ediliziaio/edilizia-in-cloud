import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ComputoSilvioAi from '@/components/computo/ComputoSilvioAi';
import { bozzaVuota, calcolaVoce, voceVuota, type VoceEditor } from '@/lib/computo/editorNativo';
import { progressioneIniziale } from '@/lib/preventivi/progressioneVoce';
import { rigaDaVoce } from '@/lib/computo/righePerSilvio';
import { computoChatDocument, reconcileComputoDraft } from '@/lib/preventivi/wizardAiDraft';
import { patchChatLine } from '@/lib/preventivi/quoteChatDocument';
import { quoteMissingData } from '@/lib/preventivi/quoteMissingData';
import { economiaAnalisiComputo } from '@/lib/preventivi/analisiCostiEditor';
import { analisiVuota, analizzaPreventivo, soldi } from '@/lib/preventivi/analisiCosti';

const mock = vi.hoisted(() => ({ call:vi.fn(), load:vi.fn(), save:vi.fn() }));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({effectiveCompany:{id:'d2000000-0000-4000-a000-000000000002'},user:{id:'owner'}})}));
vi.mock('@/lib/preventivi/wizardQuoteTransport',()=>({createWizardQuoteChatTransport:()=>mock.call}));
vi.mock('@/lib/preventivi/wizardAiMemory',()=>({createWizardAiMemory:()=>({load:mock.load,save:mock.save,remove:vi.fn()})}));
vi.mock('@/lib/prezzario/queries',()=>({usePrezzarioFonti:()=>({data:[] as unknown[],isFetching:false,error:null as Error|null})}));
beforeEach(()=>{mock.load.mockReset().mockResolvedValue(null);mock.save.mockReset().mockResolvedValue({revision:1});mock.call.mockReset();});
afterEach(cleanup);
function mount(voce:VoceEditor,onApply=vi.fn()) {
  const bozza={...bozzaVuota(),voci:[voce]};
  return {bozza,onApply,...render(<ComputoSilvioAi companyId="d2000000-0000-4000-a000-000000000002" draftId="a1000000-0000-4000-a000-000000000077" bozza={bozza} open presentation="main-chat" onApply={onApply} onOpenChange={vi.fn()} renderPdf={async()=>''} chiavePdf="test" />)};
}
it.each([
  ['Bagno · demolizione','mq','8.5','42.35',359.98],
  ['Tinteggiatura','mq','135.52','8.9',1206.13],
  ['Massetto','mc','4.125','125',515.63],
  ['Parete cartongesso','mq','12.75','37.2',474.3],
  ['Punti elettrici','cad','0','53.69',0],
  ['Serramenti','cad','3','430.15',1290.45],
  ['Ripristino compreso','mq','20','0',0],
  ['Copertura','mq','35.75','42.125',1505.97],
  ['Tracce per impianti','ml/cm','105.5','2.43',256.37],
  ['Oneri percentuali','%','1250','5',62.5],
] as const)('%s: modifica, revisione, salvataggio e riapertura mantengono importi e costi',async(title,unit,quantity,price,expected)=>{
  const voce={...voceVuota(),id:'row',capitolo:'Prova',descrizione:title,unita:unit,quantita:'2',prezzo:'40',costo:'3',progressione_dati:progressioneIniziale({quantita:2,vendita:40,costo:3})};
  const view=mount(voce);
  await screen.findByRole('spinbutton',{name:'Quantità voce 1'});
  fireEvent.change(screen.getByRole('spinbutton',{name:'Quantità voce 1'}),{target:{value:quantity}});
  fireEvent.change(screen.getByRole('spinbutton',{name:'Prezzo voce 1'}),{target:{value:price}});
  expect(screen.getByLabelText('Importo netto voce 1').textContent!.replaceAll('.','')).toContain(expected.toFixed(2).replace('.',','));
  const review=screen.getByRole('button',{name:'Rivedi e salva'});
  await waitFor(()=>expect(review).toBeEnabled());fireEvent.click(review);
  fireEvent.click(screen.getByRole('button',{name:'Salva preventivo'}));
  await waitFor(()=>expect(view.onApply).toHaveBeenCalledOnce());
  const saved=JSON.parse(JSON.stringify(view.onApply.mock.calls[0][0])) as VoceEditor[];
  expect(calcolaVoce(saved[0]).importo).toBe(expected);expect(saved[0].costo).toBe('3');
  const e=economiaAnalisiComputo({...view.bozza,voci:saved});
  expect(e.imponibile).toBe(expected);
  const result=analizzaPreventivo(analisiVuota(),e.voci,e.imponibile);
  expect(soldi(result.margine!)).toBeCloseTo(expected-soldi(result.costo),2);
  view.unmount();mount(saved[0]);
  expect(await screen.findByRole('spinbutton',{name:'Quantità voce 1'})).toHaveValue(Number(quantity));
  expect(screen.getByRole('spinbutton',{name:'Prezzo voce 1'})).toHaveValue(Number(price));
  expect(mock.call).not.toHaveBeenCalled();
});
it('preserva unità composte native e non le richiede di nuovo a Silvio',()=>{
  const native=rigaDaVoce({...voceVuota(),id:'row',capitolo:'Tracce',descrizione:'Tracce',unita:'ml/cm',quantita:'100',prezzo:'2.43'},0,'demo','draft');
  const seed=computoChatDocument([native],'Tracce');
  expect(quoteMissingData(seed,true).filter(x=>x.field==='unit')).toEqual([]);
  const changed=patchChatLine(seed,'row',{price:2.5});
  expect(reconcileComputoDraft([native],seed,changed,{companyId:'demo',projectId:'draft'},{},{allowIncomplete:true}).rows[0].unita_misura).toBe('ml/cm');
});
it('un cambio da corpo a misura non conserva il moltiplicatore fisso',()=>{
  const native=rigaDaVoce({...voceVuota(),id:'row',capitolo:'Prova',descrizione:'Opera',unita:'corpo',corpo:true,quantita:'1',prezzo:'400'},0,'demo','draft');
  let doc=computoChatDocument([native],'Opera');
  doc=patchChatLine(doc,'row',{unit:'mq'});doc=patchChatLine(doc,'row',{quantity:2,price:100});
  expect(doc.lines[0].progressione_dati?.basePrezzo).toBe('misura');
});
it('un’unità fisica diversa non riutilizza il costo legacy nella nuova unità',()=>{
  const native=rigaDaVoce({...voceVuota(),id:'row',capitolo:'Prova',descrizione:'Opera',unita:'mq',quantita:'2',prezzo:'40',costo:'12'},0,'demo','draft');
  const seed=computoChatDocument([native],'Opera');let changed=patchChatLine(seed,'row',{unit:'mc'});changed=patchChatLine(changed,'row',{quantity:3,price:100,included:true});
  expect(()=>reconcileComputoDraft([native],seed,changed,{companyId:'demo',projectId:'draft'},{},{allowIncomplete:true,protectedUnitIds:['row']})).toThrow('verifica prima costi');
  expect(native.costo_materiali).toBe(0); // No private cost value enters the chat seed/fingerprint.
});

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuoteChatRequest, QuoteChatResult } from '../../../supabase/functions/_shared/quoteConversation';
import { bozzaVuota, type VoceEditor } from '@/lib/computo/editorNativo';
import ComputoSilvioAi from '@/components/computo/ComputoSilvioAi';
import { readLocalQuoteSnapshot } from '@/lib/preventivi/localQuoteMemory';
import type { WizardAiSavedDraft, WizardAiSnapshot } from '@/lib/preventivi/wizardAiMemory';
const mocks = vi.hoisted(() => ({ call:vi.fn(), load:vi.fn(), save:vi.fn(), remove:vi.fn() }));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({effectiveCompany:{id:'d2000000-0000-4000-a000-000000000002',name:'Demo'},user:{id:'owner'}})}));
vi.mock('@/lib/preventivi/wizardQuoteTransport',()=>({createWizardQuoteChatTransport:()=>mocks.call}));
vi.mock('@/lib/preventivi/wizardAiMemory',()=>({createWizardAiMemory:()=>({load:mocks.load,save:mocks.save,remove:mocks.remove})}));
vi.mock('@/lib/prezzario/queries',()=>({usePrezzarioFonti:()=>({data:[] as unknown[],isFetching:false,error:null as null,refetch:vi.fn()})}));
const companyId='d2000000-0000-4000-a000-000000000002', draftId='c2000000-0000-4000-a000-000000000077';
let saved:WizardAiSavedDraft|null=null;
beforeEach(()=>{
  saved=null; mocks.call.mockReset(); mocks.load.mockReset().mockResolvedValue(null); mocks.remove.mockReset();
  mocks.save.mockReset().mockImplementation(async(_scope:unknown,_revision:unknown,fingerprint:string,state:WizardAiSnapshot,chapters:Record<string,string>)=>{
    saved={...structuredClone(state),snapshot:readLocalQuoteSnapshot(state.snapshot),version:1,revision:crypto.randomUUID(),fingerprint,chapters:{...chapters}};
    return saved;
  });
});
afterEach(cleanup);
describe('computo creato in chat → salvataggio nativo → nuova apertura della stessa chat',()=>{
  it.each([false,true])('riprende senza false modifiche e conserva una vera variazione (incompleto: %s)',async incomplete=>{
    mocks.call.mockImplementation(async(r:QuoteChatRequest):Promise<QuoteChatResult>=>({version:1,turnId:r.turnId,revision:r.revision,model:'test',simulated:false,references:[],turn:{version:1,title:'Rinnovo bagno',message:'Ho preparato due lavorazioni.',questions:[],warnings:[],searches:[],proposals:[
      {id:'demolition',title:'Demolizione pavimento bagno',description:'Demolizione del pavimento esistente del bagno.',unit:'m²',quantity:6,quantityBasis:'Sei metri quadrati dichiarati',referenceId:null,...(incomplete?{}:{userPrice:{amount:25,quote:'demolizione 6 mq a 25 euro/mq'}})},
      {id:'floor',title:'Posa pavimento bagno',description:'Posa del nuovo pavimento nel bagno.',unit:'m²',quantity:incomplete?null:6,quantityBasis:incomplete?'Da misurare':'Sei metri quadrati dichiarati',referenceId:null,...(incomplete?{}:{userPrice:{amount:80,quote:'posa 6 mq a 80 euro/mq'}})},
    ]}}));
    const apply=vi.fn();
    const first=render(<ComputoSilvioAi companyId={companyId} draftId={draftId} bozza={bozzaVuota()} open presentation="main-chat" autoStart initialInput={incomplete?'Prepara un bagno, demolizione 6 mq con prezzo da definire, posa da misurare e prezzare.':'Prepara un bagno, demolizione 6 mq a 25 euro/mq e posa 6 mq a 80 euro/mq.'} onApply={apply} onOpenChange={vi.fn()} renderPdf={async()=>'blob:test'} chiavePdf="saved-roundtrip"/>);
    await screen.findByRole('region',{name:'Lavorazioni preparate da Silvio'},{timeout:30000});
    fireEvent.click(screen.getByRole('button',{name:'Usa queste lavorazioni'}));
    fireEvent.click(screen.getByRole('button',{name:'Rivedi e salva'}));
    fireEvent.click(screen.getByRole('button',{name:'Salva preventivo'}));
    await waitFor(()=>expect(apply).toHaveBeenCalledOnce());
    const nativeRows=apply.mock.calls[0][0] as VoceEditor[];
    await waitFor(()=>expect(saved?.snapshot.document.lines.every(line=>line.draftIncluded)).toBe(true));
    expect(saved!.snapshot.document.lines.every(line=>!line.included)).toBe(true);
    first.unmount();
    mocks.load.mockImplementation(async()=>saved);
    const native={...bozzaVuota(),titolo:'Rinnovo bagno',voci:nativeRows};
    render(<ComputoSilvioAi companyId={companyId} draftId={draftId} bozza={native} open presentation="main-chat" onApply={apply} onOpenChange={vi.fn()} renderPdf={async()=>'blob:test'} chiavePdf="saved-roundtrip"/>);
    const table=await screen.findByRole('table',{name:'Lavorazioni del computo'},{timeout:30000});
    const review=screen.getByRole('button',{name:'Rivedi e salva'});
    expect(review).toBeDisabled(); expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(table).queryByText('Modifica proposta')).not.toBeInTheDocument();
    expect(mocks.call).toHaveBeenCalledOnce();
    fireEvent.click(within(table).getByRole('button',{name:/^Demolizione pavimento bagno/}));
    expect(screen.getByRole('spinbutton',{name:'Prezzo voce 1'})).toHaveValue(incomplete?null:25);
    fireEvent.change(screen.getByRole('spinbutton',{name:'Prezzo voce 1'}),{target:{value:'30'}});
    await waitFor(()=>expect(review).toBeEnabled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(review);
    expect(within(screen.getByRole('region',{name:'Riepilogo modifiche prima di applicare'})).getAllByRole('spinbutton',{name:/^Prezzo voce/})).toHaveLength(1);
    expect(native.voci.map(row=>row.prezzo)).toEqual(incomplete?['','']:['25','80']);
    expect(native.voci[1].quantita).toBe(incomplete?'':'6');
  },30000);
});

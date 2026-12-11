import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {render,screen,waitFor,fireEvent,cleanup} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {changeFormControl} from '@/test/helpers/changeFormControl';
import type {ContestoAssenza} from '@/lib/personale/assenzePresenze';
const state=vi.hoisted(()=>({rpc:vi.fn(),saved:vi.fn(),pending:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:state.rpc}}));
import {RegistraAssenzaPresenze} from '@/components/personale/RegistraAssenzaPresenze';
const base:ContestoAssenza={orePreviste:8,chiuso:false,giornata:{ore_lavorate:6,ore_straordinario:0,updated_at:'version'},richieste:[],registro:[],ferieGiorni:20,permessiOre:40,oreGiornaliere:8};
function mount(ctx=base){state.rpc.mockImplementation(async(name:string)=>name==='hr_contesto_assenza_presenze'?{data:ctx,error:null}:{data:'ok',error:null});render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><RegistraAssenzaPresenze company="demo" persona="laura" giorno="2026-12-10" oggi="2026-12-10" onSaved={state.saved} onPendingChange={state.pending}/></QueryClientProvider>);}
beforeEach(()=>vi.clearAllMocks());afterEach(cleanup);
it('prefills the missing two hours, previews coverage and saves an approved absence atomically',async()=>{
 mount();await screen.findByLabelText('Ore di assenza');expect(screen.getByLabelText('Ore di assenza')).toHaveValue(2);
 changeFormControl(screen.getByLabelText('Causale'),{target:{value:'permesso'}});
 expect(screen.getByText('38 h')).toBeInTheDocument();expect(screen.getByText('0 h')).toBeInTheDocument();
 changeFormControl(screen.getByLabelText('Motivo'),{target:{value:'Permesso concordato'}});
 fireEvent.click(screen.getByRole('button',{name:'Salva assenza e giornata'}));
 await waitFor(()=>expect(state.saved).toHaveBeenCalledOnce());
 expect(state.rpc).toHaveBeenCalledWith('hr_salva_assenza_presenze',expect.objectContaining({p_tipo:'permesso',p_ore_assenza:2,p_ore_lavorate:6,p_versione_giornata:'version',p_richiesta:null}));
});
it('blocks overcoverage and closed-month writes',async()=>{
 mount();await screen.findByLabelText('Ore di assenza');changeFormControl(screen.getByLabelText('Ore di assenza'),{target:{value:'4'}});
 changeFormControl(screen.getByLabelText('Motivo'),{target:{value:'Permesso concordato'}});
 expect(screen.getByRole('button',{name:'Salva assenza e giornata'})).toBeDisabled();expect(screen.getByRole('alert')).toHaveTextContent('superano');
 cleanup();mount({...base,chiuso:true});await screen.findByLabelText('Ore di assenza');expect(screen.getByRole('button',{name:'Salva assenza e giornata'})).toBeDisabled();
});
it('cancels the selected approval with its concurrency version and previews a refund',async()=>{
 mount({...base,permessiOre:38,richieste:[{id:'req',tipo:'permesso',stato:'approvata',data_inizio:'2026-12-10',data_fine:'2026-12-10',ore_richieste:2,consumo_permessi:2,updated_at:'request-version'}]});
 await screen.findByLabelText('Ore di assenza');changeFormControl(screen.getByLabelText('Causale'),{target:{value:'annulla'}});
 expect(screen.getByText('40 h')).toBeInTheDocument();expect(screen.getByText('2 h')).toBeInTheDocument();
 changeFormControl(screen.getByLabelText('Motivo'),{target:{value:'Annullamento concordato'}});fireEvent.click(screen.getByRole('button',{name:'Salva assenza e giornata'}));
 await waitFor(()=>expect(state.saved).toHaveBeenCalledOnce());expect(state.rpc).toHaveBeenCalledWith('hr_salva_assenza_presenze',expect.objectContaining({p_tipo:'annulla',p_ore_assenza:0,p_richiesta:'req',p_versione_richiesta:'request-version'}));
});

it('subtracts leave from individual schedule hours and preserves an explicit work variation',async()=>{
 mount({...base,orePreviste:4,oreGiornaliere:4,giornata:{...base.giornata!,source:'orario',ore_lavorate:4}});
 await screen.findByLabelText('Ore di assenza');
 changeFormControl(screen.getByLabelText('Ore di assenza'),{target:{value:'1'}});
 expect(screen.getByLabelText('Ore lavorate totali')).toHaveValue(3);
 changeFormControl(screen.getByLabelText('Ore lavorate totali'),{target:{value:'2'}});
 changeFormControl(screen.getByLabelText('Ore di assenza'),{target:{value:'0.5'}});
 expect(screen.getByLabelText('Ore lavorate totali')).toHaveValue(2);
});

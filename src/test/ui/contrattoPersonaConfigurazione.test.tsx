import '@testing-library/jest-dom/vitest';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {cleanup,render,screen,fireEvent,waitFor} from '@testing-library/react';
import {setupRadixMenus,scegliNelMenu} from '@/test/helpers/radixMenus';
setupRadixMenus();
import {ContrattoPersonaSection} from '@/components/hr/ContrattoPersonaSection';
vi.mock('@/components/hr/SaldiCassaSection',()=>({SaldiCassaSection:():null=>null}));
const state=vi.hoisted(()=>({data:[] as unknown[],save:vi.fn(),pending:false,edit:true,error:false}));
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>({canEditPersone:state.edit,solaLettura:!state.edit,isLoading:false})}));
vi.mock('@/hooks/useContrattiPersonale',()=>({useContrattiPersonale:()=>({data:state.data,isLoading:false,isError:state.error,refetch:vi.fn(),salva:{mutateAsync:state.save,isPending:state.pending}})}));
vi.mock('sonner',()=>({toast:{success:vi.fn(),error:vi.fn()}}));
beforeEach(()=>{state.data=[];state.save.mockReset().mockResolvedValue({});state.pending=false;state.edit=true;state.error=false;});
afterEach(cleanup);
it('saves the individual calendar with its explicit date and keeps zero non-working days',async()=>{
 render(<ContrattoPersonaSection companyId="c" profiloId="p"/>);
 fireEvent.click(screen.getByRole('button',{name:'Configura contratto'}));
 for(const [label,value] of [['CCNL applicato','Metalmeccanici'],['Versione / riferimento contrattuale','Scelta aziendale'],['Livello','L2']])fireEvent.change(screen.getByLabelText(label),{target:{value}});
 await scegliNelMenu('Qualifica','Operaio');
 fireEvent.input(screen.getByLabelText('Decorrenza'),{target:{value:'2027-01-01'}});
 fireEvent.change(screen.getByLabelText('Lunedì'),{target:{value:'240'}});
 fireEvent.click(screen.getByRole('button',{name:'Salva nuova versione'}));
 await waitFor(()=>expect(state.save).toHaveBeenCalledOnce());
 expect(state.save.mock.calls[0][0]).toMatchObject({dal:'2027-01-01',attesa:0,dati:{ccnl:'Metalmeccanici',minutiSettimana:[0,240,0,0,0,0,0]}});
});
it('does not present a future assignment as current and preserves an effective earlier version',()=>{
 state.data=[{id:'future',profilo_id:'p',revisione:2,valido_dal:'2099-01-01',dati:{ccnl:'Futuro',versioneCcnl:'2',qualifica:'operaio'}},{id:'old',profilo_id:'p',revisione:1,valido_dal:'2020-01-01',dati:{ccnl:'Attuale',versioneCcnl:'1',qualifica:'impiegato'}}];
 render(<ContrattoPersonaSection companyId="c" profiloId="p"/>);
 expect(screen.getByText('Attuale · 1')).toBeInTheDocument();expect(screen.getByText(/1 versioni con decorrenza futura/)).toBeInTheDocument();
});
it('prevents further edits during save and hides edit capability for read-only access',()=>{
 const view=render(<ContrattoPersonaSection companyId="c" profiloId="p"/>);
 fireEvent.click(screen.getByRole('button',{name:'Configura contratto'}));state.pending=true;view.rerender(<ContrattoPersonaSection companyId="c" profiloId="p"/>);
 expect(screen.getByLabelText('CCNL applicato')).toBeDisabled();expect(screen.getByRole('button',{name:'Annulla'})).toBeDisabled();
 cleanup();state.pending=false;state.edit=false;render(<ContrattoPersonaSection companyId="c" profiloId="p"/>);expect(screen.getByRole('button',{name:'Configura contratto'})).toBeDisabled();
});

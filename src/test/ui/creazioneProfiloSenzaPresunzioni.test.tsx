import {it,expect,vi} from 'vitest';
import {renderHook,act} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {useCreateHrProfilo} from '@/hooks/useCreateHrProfilo';
const mock=vi.hoisted(()=>({insert:vi.fn(),single:vi.fn()}));
vi.mock('@/hooks/useEffectiveCompanyId',()=>({useEffectiveCompanyId:()=> 'azienda-demo'}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:()=>({insert:(value:unknown)=>{mock.insert(value);return {select:()=>({single:mock.single})};}})}}));
vi.mock('sonner',()=>({toast:{success:vi.fn(),error:vi.fn()}}));
it('persists unknown contract, calendar and balances as unknown; preserves explicit inputs including zero',async()=>{
 mock.single.mockResolvedValue({data:{id:'persona-demo'},error:null});
 const query=new QueryClient({defaultOptions:{mutations:{retry:false}}});
 const wrapper=({children}:{children:React.ReactNode})=><QueryClientProvider client={query}>{children}</QueryClientProvider>;
 const {result}=renderHook(()=>useCreateHrProfilo(),{wrapper});
 await act(async()=>{await result.current.mutateAsync({nome:'Persona',cognome:'Inventata'});});
 expect(mock.insert.mock.calls[0][0]).toMatchObject({company_id:'azienda-demo',ccnl:null,ore_settimanali:null,ore_giornaliere:null,giorni_lavorativi:[],ferie_residue:null,permessi_residui_ore:null,nazionalita:null});
 await act(async()=>{await result.current.mutateAsync({nome:'Altra',cognome:'Inventata',ccnl:'Commercio Confcommercio',ore_giornaliere:4,giorni_lavorativi:['lun','mar'],ferie_residue:0,permessi_residui_ore:0});});
 expect(mock.insert.mock.calls[1][0]).toMatchObject({ccnl:'Commercio Confcommercio',ore_giornaliere:4,giorni_lavorativi:['lun','mar'],ferie_residue:0,permessi_residui_ore:0});
 query.clear();
});

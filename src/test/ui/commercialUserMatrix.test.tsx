import {it,expect,vi} from 'vitest';
import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {COMMERCIAL_ACTIONS} from '@/lib/commercial/access';
const mock=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('@/lib/commercial/api',()=>({commercialRpc:mock.rpc}));
import {CommercialUserAccessMatrix} from '@/components/commercial/CommercialUserAccessMatrix';
it('uses only admin preview RPC and lets an administrator inspect denial reasons without changing session',async()=>{mock.rpc.mockResolvedValue({revision:2,resources:[{id:'p',actions:Object.fromEntries(COMMERCIAL_ACTIONS.map(a=>[a,a==='view']))}]});const inspect=vi.fn();const client=new QueryClient({defaultOptions:{queries:{retry:false}}});render(<QueryClientProvider client={client}><CommercialUserAccessMatrix companyId="c" subjectId="u" type="pipeline" resources={[{resource_id:'p',name:'Private showroom'}]} onInspect={inspect}/></QueryClientProvider>);const button=await screen.findByRole('button',{name:'Private showroom: Assegnare opportunità: Accesso negato'});expect(mock.rpc).toHaveBeenCalledWith('commercial_subject_capabilities',{p_company_id:'c',p_subject_id:'u',p_resource_type:'pipeline',p_resource_ids:['p']});fireEvent.click(button);expect(inspect).toHaveBeenCalledWith('p','assign');expect(screen.getAllByRole('button')).toHaveLength(12);cleanup();});

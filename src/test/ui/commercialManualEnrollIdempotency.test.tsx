import {afterEach,it,expect,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
const mock=vi.hoisted(()=>({invoke:vi.fn(),close:vi.fn()}));
vi.mock('sonner',()=>({toast:{success:vi.fn(),error:vi.fn()}}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:'actual-actor'}})}));
vi.mock('@/lib/campo/lingua/LinguaCampo',()=>({useT:()=> (text:string)=>text,dateFnsCampo:():undefined=>undefined}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{functions:{invoke:mock.invoke},from:(table:string)=>{
 const data=table==='marketing_contacts'?[{id:'contact-a',first_name:'Ada',last_name:'Test',email:'ada@example.invalid'},{id:'contact-b',first_name:'Bea',last_name:'Test',email:'bea@example.invalid'}]:{config_json:{trigger_event:'contact_created'}};
 const q:any={select:()=>q,eq:()=>q,is:()=>q,order:()=>q,limit:()=>q,or:()=>q,maybeSingle:async()=>({data,error:null as null}),then:(resolve:any)=>Promise.resolve({data,error:null as null}).then(resolve)};return q;
}}}));
import {EnrollContactDialog} from '@/components/flow-builder/tabs/WorkflowCronologia';
afterEach(()=>{cleanup();mock.invoke.mockReset();mock.close.mockReset();sessionStorage.clear();});
function mount(){const client=new QueryClient({defaultOptions:{queries:{retry:false}}});const page=(open=true)=><QueryClientProvider client={client}><EnrollContactDialog open={open} onClose={mock.close} flowId="flow" companyId="company"/></QueryClientProvider>;const view=render(page());return {view,page};}
async function pick(name='Ada'){fireEvent.click(await screen.findByRole('button',{name:new RegExp(name+' Test')}));}
async function send(){fireEvent.click(screen.getByRole('button',{name:'Iscrivi'}));await waitFor(()=>expect(mock.invoke).toHaveBeenCalled());await waitFor(()=>expect(screen.queryByRole('button',{name:'Iscrizione...'})).not.toBeInTheDocument());}
it('retains the request key across an uncertain receipt and dialog reopen, then resets it only after confirmation',async()=>{
 mock.invoke.mockResolvedValueOnce({data:null,error:new Error('Lost HTTP receipt')}).mockResolvedValue({data:{completed:true,enrolled:1,enrollment_ids:['original']},error:null});
 const {view,page}=mount();await pick();await send();const first=mock.invoke.mock.calls[0][1].body;
 fireEvent.click(screen.getByRole('button',{name:'Annulla'}));view.rerender(page(false));view.rerender(page());await pick();await send();
 const second=mock.invoke.mock.calls[1][1].body;expect(second.request_key).toBe(first.request_key);expect(first.request_key).toMatch(/^[a-f0-9-]{36}$/);expect(mock.close).toHaveBeenCalled();
 await pick();await send();expect(mock.invoke.mock.calls[2][1].body.request_key).not.toBe(first.request_key);
});
it('keeps distinct contact operations separate while preserving the previous uncertain operation key',async()=>{
 mock.invoke.mockResolvedValue({data:null,error:new Error('Lost HTTP receipt')});mount();await pick();await send();const first=mock.invoke.mock.calls[0][1].body.request_key;
 await pick('Bea');await send();expect(mock.invoke.mock.calls[1][1].body.request_key).not.toBe(first);
 await pick();await send();expect(mock.invoke.mock.calls[2][1].body.request_key).toBe(first);
});
it('locks the selected operation during the HTTP request and does not issue duplicate requests',async()=>{
 let finish!:(value:unknown)=>void;mock.invoke.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));mount();await pick();fireEvent.click(screen.getByRole('button',{name:'Iscrivi'}));
 await waitFor(()=>expect(mock.invoke).toHaveBeenCalledTimes(1));expect(screen.getByRole('button',{name:'Annulla'})).toBeDisabled();expect(screen.getByRole('textbox')).toBeDisabled();expect(screen.getByRole('button',{name:/Bea Test/})).toBeDisabled();
 finish({data:{completed:true,enrolled:1},error:null});await waitFor(()=>expect(mock.close).toHaveBeenCalledTimes(1));expect(mock.invoke).toHaveBeenCalledTimes(1);
});
it('retains the actor-scoped operation across a real component unmount and reload-equivalent mount',async()=>{
 mock.invoke.mockResolvedValueOnce({data:null,error:new Error('Lost HTTP receipt')}).mockResolvedValue({data:{completed:true,enrolled:1,enrollment_ids:['original']},error:null});
 const first=mount();await pick();await send();const key=mock.invoke.mock.calls[0][1].body.request_key;first.view.unmount();
 expect(Object.keys(sessionStorage).some(k=>k.includes('actual-actor'))).toBe(true);expect(JSON.stringify(sessionStorage)).not.toContain('ada@example.invalid');
 mount();await pick();await send();expect(mock.invoke.mock.calls[1][1].body.request_key).toBe(key);expect(sessionStorage.length).toBe(0);
});
it('does not acknowledge an old or uncertain response without the durable completion receipt',async()=>{
 mock.invoke.mockResolvedValueOnce({data:{enrolled:1},error:null}).mockResolvedValue({data:{completed:true,enrolled:1},error:null});
 mount();await pick();await send();const key=mock.invoke.mock.calls[0][1].body.request_key;expect(mock.close).not.toHaveBeenCalled();
 await send();expect(mock.invoke.mock.calls[1][1].body.request_key).toBe(key);expect(mock.close).toHaveBeenCalledTimes(1);
});

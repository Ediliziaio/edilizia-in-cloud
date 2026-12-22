import { changeFormControl } from "@/test/helpers/changeFormControl";
import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {afterEach,it,expect,vi} from 'vitest';
import {InboundAutomationWebhooks} from '@/components/settings/InboundAutomationWebhooks';
const calls=vi.hoisted(()=>({invoke:vi.fn(async()=>({data:{id:'endpoint',secret:'fake-secret-once'},error:null}))}));
vi.mock('@/hooks/useSettingsDraftGuard',()=>({useSettingsDraftGuard:()=>()=>true}));
vi.mock('sonner',()=>({toast:{success:vi.fn(),error:vi.fn()}}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{functions:{invoke:calls.invoke},from:(table:string)=>{const q:any=new Proxy({},{get:(_,m)=>m==='then'?(resolve:any)=>Promise.resolve({data:table==='automation_flows'?[{id:'flow',name:'Lead aziendali',status:'draft'}]:[],error:null}).then(resolve):()=>q});return q;}}}));
afterEach(()=>{cleanup();calls.invoke.mockClear()});
const mount=(canManage=true)=>render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><InboundAutomationWebhooks companyId="company" canManage={canManage}/></QueryClientProvider>);
it('creates an endpoint only through the authenticated server action and shows the secret once',async()=>{
  mount();await screen.findByText('Nessun ingresso configurato.');
  fireEvent.click(screen.getByText('Crea un ingresso'));
  changeFormControl(screen.getByLabelText('Nome',{selector:'#inbound-name'}),{target:{value:'Lead dal sito'}});
  changeFormControl(screen.getByLabelText('Automazione da far partire'),{target:{value:'flow'}});
  changeFormControl(screen.getByLabelText('Email'),{target:{value:'cliente.email'}});
  fireEvent.click(screen.getByRole('button',{name:'Crea ingresso'}));
  await screen.findByText('Copia adesso la chiave: non si vedrà più');
  expect(calls.invoke).toHaveBeenCalledWith('automation-webhook-config',{body:expect.objectContaining({company_id:'company',action:'create',flow_id:'flow',mapping_json:expect.objectContaining({entity_mode:'contact_upsert',contact_fields:expect.objectContaining({email:'cliente.email'})})})});
  fireEvent.click(screen.getByText("L'ho salvata"));
  expect(screen.queryByLabelText("Chiave dell'ingresso")).toBeNull();
});
it('read-only users cannot create or change an endpoint',async()=>{
  mount(false);await screen.findByText('Nessun ingresso configurato.');
  expect(screen.getByRole('button',{name:'Crea un ingresso'})).toBeDisabled();
  expect(calls.invoke).not.toHaveBeenCalled();
});
it('the example follows the chosen fields, without sending a webhook or creating a lead',async()=>{
  mount();await screen.findByText('Nessun ingresso configurato.');
  fireEvent.click(screen.getByText('Crea un ingresso'));
  const letto=()=>document.querySelector('[role="status"][aria-label="Cosa leggiamo noi"]')?.textContent;
  expect(letto()).toContain('"email": "mario@example.com"');
  changeFormControl(screen.getByLabelText('Dati mandati dall\'altro programma'),{target:{value:'{'}});
  expect(letto()).toContain('Il testo non è un JSON valido.');
  expect(calls.invoke).not.toHaveBeenCalled();
});
it('refuses a contact map without email and phone before calling the server',async()=>{
  mount();await screen.findByText('Nessun ingresso configurato.');
  fireEvent.click(screen.getByText('Crea un ingresso'));
  changeFormControl(screen.getByLabelText('Nome',{selector:'#inbound-name'}),{target:{value:'Lead dal sito'}});
  changeFormControl(screen.getByLabelText('Automazione da far partire'),{target:{value:'flow'}});
  for(const campo of ['Email','Telefono'])changeFormControl(screen.getByLabelText(campo),{target:{value:''}});
  fireEvent.click(screen.getByRole('button',{name:'Crea ingresso'}));
  expect((await screen.findByRole('alert')).textContent).toContain('Mappa almeno email o telefono');
  expect(calls.invoke).not.toHaveBeenCalled();
});

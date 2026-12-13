import {afterEach,it,expect,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {MemoryRouter,Route,Routes,useNavigate} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
const mock=vi.hoisted(()=>({invoke:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{functions:{invoke:mock.invoke}}}));
import PublicAppointmentManage from '@/pages/public/PublicAppointmentManage';
function Page(){const navigate=useNavigate();return <><button onClick={()=>navigate('/appuntamento/second')}>Altro appuntamento</button><PublicAppointmentManage/></>;}
afterEach(()=>{cleanup();mock.invoke.mockReset();});
it.each([false,true])('isolates manage outcome when token changes, including a late cancellation receipt=%s',async late=>{
 let finish!: (value:unknown)=>void;
 const receipt=new Promise(resolve=>{finish=resolve;});
 mock.invoke.mockImplementation(async(_name:string,{body}:{body:{action:string;token:string}})=>{
  if(body.action==='view')return {data:{advanced:true,appointment:{id:body.token,appointment_date:'2099-12-10',appointment_time:'10:00:00',timezone:'Europe/Rome',status:'confermato',calendar_name:body.token==='first'?'Primo appuntamento':'Secondo appuntamento',duration_minutes:30,cancel_notice_minutes:0,reschedule_notice_minutes:0}},error:null};
  if(late)return receipt;
  return {data:{stato:'annullato'},error:null};
 });
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/appuntamento/first']}><Routes><Route path="/appuntamento/:token" element={<Page/>}/></Routes></MemoryRouter></QueryClientProvider>);
 await screen.findByRole('heading',{name:'Primo appuntamento'});
 fireEvent.click(screen.getByRole('button',{name:'Disdici'}));fireEvent.click(screen.getByRole('button',{name:'Disdici'}));
 if(!late)await screen.findByText('Appuntamento disdetto');
 fireEvent.click(screen.getByRole('button',{name:'Altro appuntamento'}));
 await screen.findByRole('heading',{name:'Secondo appuntamento'});
  if(late){await act(async()=>{finish({data:{stato:'annullato'},error:null});});await screen.findByRole('button',{name:"Sposta l'appuntamento"});}
 expect(screen.queryByText('Appuntamento disdetto')).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Disdici'})).toBeEnabled();
});

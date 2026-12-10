import {it,expect,vi,afterEach} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter,Routes,Route,useNavigate} from 'react-router-dom';
import {DEFAULT_BOOKING_SETTINGS} from '@/lib/commercial/booking';
const mock=vi.hoisted(()=>({invoke:vi.fn(),from:vi.fn(()=>{throw Error('Advanced page must not query legacy resources');})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{functions:{invoke:mock.invoke},from:mock.from}}));
// Select the primary slot label: its visitor-time conversion may repeat another slot's hour.
vi.mock('@/components/ui/calendar',()=>({Calendar:({onSelect}:{onSelect:(date:Date)=>void})=><button onClick={()=>onSelect(new Date(Date.now()+86400000))}>Giorno disponibile</button>}));
import PublicBooking from '@/pages/public/PublicBooking';
function BookingNavigation({to}:{to:string}){const navigate=useNavigate();return <><button onClick={()=>navigate(to)}>Altro link</button><PublicBooking/></>;}
afterEach(()=>{cleanup();mock.invoke.mockReset();mock.from.mockClear();window.sessionStorage.clear();});
it('requires explicit contact details for an advanced personal link instead of submitting only an untrusted contact id',async()=>{
 mock.invoke.mockImplementation(async(_name:string,{body}:{body:Record<string,unknown>})=>({data:body.action==='metadata'?{advanced:true,booking_nonce:'nonce',calendar:{id:'advanced',name:'Advanced',booking_slug:'advanced',duration_minutes:30,timezone:'Europe/Rome',booking_settings:{...DEFAULT_BOOKING_SETTINGS,published:true,privacy:{required:false,text:'Privacy',version:'1'}}},sites:[]}:{slots:['10:00']},error:null}));
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/prenota/advanced?c=untrusted&name=Visitatore']}><Routes><Route path="/prenota/:slug" element={<PublicBooking/>}/></Routes></MemoryRouter></QueryClientProvider>);
 fireEvent.click(await screen.findByRole('button',{name:'Giorno disponibile'}));fireEvent.click(await screen.findByRole('button',{name:/^10:00/}));
 expect(screen.getByRole('button',{name:'Conferma prenotazione'})).toBeDisabled();
 expect(screen.getByText(/Lascia almeno email o telefono/)).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText(/Email/),{target:{value:'visitor@example.invalid'}});
 expect(screen.getByRole('button',{name:'Conferma prenotazione'})).toBeEnabled();
});
it('selects a site, books its effective slug and sends explicit consent, nonce and stable idempotency',async()=>{
 let attempts=0;
 mock.invoke.mockImplementation(async(name:string,{body}:{body:Record<string,unknown>})=>{
  if(body.action==='metadata')return {data:{advanced:true,booking_nonce:'signed-nonce',calendar:body.sede_slug?{id:'c',name:'Showroom Milano',booking_slug:'milano-effective',duration_minutes:30,timezone:'Europe/Rome',booking_settings:{...DEFAULT_BOOKING_SETTINGS,published:true,attribution_enabled:true,privacy:{required:true,text:'Ho letto la privacy',version:'2'},form_fields:[{key:'product',label:'Prodotto',type:'text',required:true}]}}:null,sites:[{id:'s1',nome:'Milano',slug:'milano',booking_slug:'milano-effective'},{id:'s2',nome:'Roma',slug:'roma',booking_slug:'roma-effective'}]},error:null};
  if(name==='public-booking-slots')return {data:{slots:['10:00']},error:null};
  if(name==='public-booking-crea'){attempts++;return attempts===1?{data:null,error:{message:'Retry'}}:{data:{ok:true,status:'pending_assignment',manage_url:'https://example.test/gestisci/token'},error:null};}
  throw Error('Unexpected request');
 });
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/prenota/company?utm_source=ads']}><Routes><Route path="/prenota/:slug" element={<PublicBooking/>}/></Routes></MemoryRouter></QueryClientProvider>);
 fireEvent.click(await screen.findByRole('button',{name:/Milano/}));fireEvent.click(await screen.findByRole('button',{name:'Giorno disponibile'}));fireEvent.click(await screen.findByRole('button',{name:/^10:00/}));
 fireEvent.change(screen.getByLabelText(/Nome \*/),{target:{value:'Ada'}});fireEvent.change(screen.getByLabelText(/Email/),{target:{value:'ada@example.test'}});fireEvent.change(screen.getByLabelText(/Prodotto/),{target:{value:'Finestre'}});
 const submit=screen.getByRole('button',{name:'Conferma prenotazione'});expect(submit).toBeDisabled();fireEvent.click(screen.getByRole('checkbox',{name:/Ho letto la privacy/}));expect(submit).toBeEnabled();fireEvent.click(submit);
 await waitFor(()=>expect(mock.invoke.mock.calls.filter(([name])=>name==='public-booking-crea')).toHaveLength(1));await waitFor(()=>expect(submit).toBeEnabled());fireEvent.click(submit);
 await screen.findByText('Prenotazione ricevuta');const requests=mock.invoke.mock.calls.filter(([name])=>name==='public-booking-crea').map(([,args])=>args.body);expect(requests[0]).toMatchObject({slug:'milano-effective',booking_nonce:'signed-nonce',website:'',privacy_accepted:true,privacy_version:'2',custom_fields:{product:'Finestre'},attribution:{}});expect(requests[0].request_key).toBe(requests[1].request_key);expect(mock.from).not.toHaveBeenCalled();
});

it.each([
 ['/prenota/second?name=Nuovo&email=new@example.invalid','second'],
 ['/prenota/first?c=other&name=Nuovo&email=new@example.invalid','first'],
])('starts a new form after navigating to %s, without carrying the previous confirmation or personal data',async(to,expectedSlug)=>{
 mock.invoke.mockImplementation(async(name:string,{body}:{body:Record<string,unknown>})=>{
  if(body.action==='metadata')return {data:{advanced:true,booking_nonce:'nonce',calendar:{id:body.slug,name:'Calendar '+body.slug,booking_slug:body.slug,duration_minutes:30,timezone:'Europe/Rome',booking_settings:{...DEFAULT_BOOKING_SETTINGS,published:true,privacy:{required:false,text:'Privacy',version:'1'}}},sites:[]},error:null};
  if(name==='public-booking-slots')return {data:{slots:['10:00']},error:null};
  if(name==='public-booking-crea')return {data:{ok:true,status:'confirmed',manage_url:'https://fixture.invalid/manage/previous'},error:null};
  throw Error('Unexpected request');
 });
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/prenota/first?name=Vecchio&email=old@example.invalid']}><Routes><Route path="/prenota/:slug" element={<BookingNavigation to={to}/>}/></Routes></MemoryRouter></QueryClientProvider>);
 fireEvent.click(await screen.findByRole('button',{name:'Giorno disponibile'}));fireEvent.click(await screen.findByRole('button',{name:/^10:00/}));
 fireEvent.click(screen.getByRole('button',{name:'Conferma prenotazione'}));await screen.findByText('Prenotazione confermata');
 fireEvent.click(screen.getByRole('button',{name:'Altro link'}));
 await screen.findByRole('heading',{name:'Calendar '+expectedSlug});
 expect(screen.queryByText('Prenotazione confermata')).not.toBeInTheDocument();expect(screen.queryByRole('link',{name:'Gestisci appuntamento'})).not.toBeInTheDocument();
 fireEvent.click(await screen.findByRole('button',{name:'Giorno disponibile'}));fireEvent.click(await screen.findByRole('button',{name:/^10:00/}));
 expect(screen.getByLabelText(/Nome \*/)).toHaveValue('Nuovo');expect(screen.getByLabelText(/Email/)).toHaveValue('new@example.invalid');
});
it('clears only a cancelled operation key and confirms only a subsequent new request',async()=>{
 let attempts=0;
 mock.invoke.mockImplementation(async(name:string,{body}:{body:Record<string,unknown>})=>{
  if(body.action==='metadata')return {data:{advanced:true,booking_nonce:'nonce',calendar:{id:'inactive-cal',name:'Synthetic showroom',booking_slug:'inactive-effective',duration_minutes:30,timezone:'Europe/Rome',booking_settings:{...DEFAULT_BOOKING_SETTINGS,published:true,privacy:{required:true,text:'Ho letto la privacy',version:'1'}}},sites:[]},error:null};
  if(name==='public-booking-slots')return {data:{slots:['10:00']},error:null};
  if(name==='public-booking-crea'){attempts++;return attempts===1?{data:null,error:{message:'Conflict',context:new Response(JSON.stringify({error:'Appuntamento annullato',code:'booking_request_inactive'}),{status:409})}}:{data:{ok:true,status:'confirmed'},error:null};}
  throw Error('Unexpected request');
 });
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/prenota/inactive-effective']}><Routes><Route path="/prenota/:slug" element={<PublicBooking/>}/></Routes></MemoryRouter></QueryClientProvider>);
 fireEvent.click(await screen.findByRole('button',{name:'Giorno disponibile'}));fireEvent.click(await screen.findByRole('button',{name:/^10:00/}));
 fireEvent.change(screen.getByLabelText(/Nome \*/),{target:{value:'Synthetic'}});fireEvent.change(screen.getByLabelText(/Email/),{target:{value:'synthetic@example.invalid'}});fireEvent.click(screen.getByRole('checkbox',{name:/Ho letto la privacy/}));
 const submit=screen.getByRole('button',{name:'Conferma prenotazione'});fireEvent.click(submit);
 await waitFor(()=>expect(attempts).toBe(1));await waitFor(()=>expect(submit).toBeEnabled());
 expect(screen.queryByText('Prenotazione confermata')).not.toBeInTheDocument();
 fireEvent.click(submit);await screen.findByText('Prenotazione confermata');
 const calls=mock.invoke.mock.calls.filter(([name])=>name==='public-booking-crea').map(([,args])=>args.body);
 expect(calls[0].request_key).not.toBe(calls[1].request_key);expect(mock.from).not.toHaveBeenCalled();
});

it('keeps the submitted date, time and contact details locked until the booking receipt arrives',async()=>{
 let confirm!: (value:unknown)=>void;
 const receipt=new Promise(resolve=>{confirm=resolve;});
 mock.invoke.mockImplementation(async(name:string,{body}:{body:Record<string,unknown>})=>{
  if(body.action==='metadata')return {data:{advanced:true,booking_nonce:'nonce',calendar:{id:'pending-cal',name:'Pending showroom',booking_slug:'pending',duration_minutes:30,timezone:'Europe/Rome',booking_settings:{...DEFAULT_BOOKING_SETTINGS,published:true,privacy:{required:false,text:'Privacy',version:'1'}}},sites:[]},error:null};
  if(name==='public-booking-slots')return {data:{slots:['10:00','11:00']},error:null};
  if(name==='public-booking-crea')return receipt;
  throw Error('Unexpected request');
 });
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/prenota/pending']}><Routes><Route path="/prenota/:slug" element={<PublicBooking/>}/></Routes></MemoryRouter></QueryClientProvider>);
 fireEvent.click(await screen.findByRole('button',{name:'Giorno disponibile'}));fireEvent.click(await screen.findByRole('button',{name:/^10:00/}));
 fireEvent.change(screen.getByLabelText(/Nome \*/),{target:{value:'Synthetic'}});fireEvent.change(screen.getByLabelText(/Email/),{target:{value:'synthetic@example.invalid'}});
 fireEvent.click(screen.getByRole('button',{name:'Conferma prenotazione'}));
 await waitFor(()=>expect(mock.invoke.mock.calls.filter(([name])=>name==='public-booking-crea')).toHaveLength(1));
 expect(screen.getByRole('button',{name:'Giorno disponibile'})).toBeDisabled();
 for(const button of screen.getAllByRole('button',{name:/Cambia orario/}))expect(button).toBeDisabled();
 expect(screen.getByLabelText(/Nome \*/)).toBeDisabled();expect(screen.getByLabelText(/Email/)).toBeDisabled();
 confirm({data:{ok:true,status:'confirmed'},error:null});
 await screen.findByText('Prenotazione confermata');
 expect(screen.getByText('10:00')).toBeInTheDocument();
});

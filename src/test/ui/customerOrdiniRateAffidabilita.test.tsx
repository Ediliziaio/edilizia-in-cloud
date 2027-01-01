import { cleanup,render,screen } from '@testing-library/react';
import { MemoryRouter,Route,Routes } from 'react-router-dom';
import { afterEach,expect,it,vi } from 'vitest';
const state=vi.hoisted(()=>({rate:{} as Record<string,unknown>}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:'cliente'},profile:{company_id:'azienda'},company:{id:'azienda',name:'Azienda'}})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{}}));
vi.mock('@tanstack/react-query',()=>({useQuery:({queryKey}:{queryKey:string[]})=>{
 if(queryKey[0]==='customer-order')return {data:{id:'sana',company_id:'azienda',order_code:'O-1',description:'Commessa',total_amount:100,vat_rate:0,created_at:'2026-01-01',payment_type:'standard'},isLoading:false,isError:false};
 if(queryKey[0]==='customer-order-installments'||queryKey[0]==='customer-installments-due')return state.rate;
 if(queryKey[0]==='customer-orders')return {data:[],isLoading:false,isError:false};
 if(queryKey[0]==='customer-open-tickets')return {data:0};
 return {data:[]};
}}));
vi.mock('@/components/orders/OrderProgressTracker',()=>({OrderProgressTracker:(): null=>null}));
vi.mock('@/components/cliente/FotoCantiereCliente',()=>({FotoCantiereCliente:(): null=>null}));
vi.mock('@/components/cliente/VariantiDaApprovare',()=>({VariantiDaApprovare:(): null=>null}));
vi.mock('@/components/orders/CustomerFinancialSummary',()=>({CustomerFinancialSummary:({vatRate}:{vatRate:number})=> <div>Riepilogo finanziario visibile · IVA {vatRate}%</div>}));
vi.mock('@/components/orders/TimelineCantiere',()=>({TimelineCantiere:(): null=>null}));
vi.mock('@/components/orders/OrderAttachments',()=>({CustomerOrderAttachments:(): null=>null}));
vi.mock('@/components/orders/VariantiCard',()=>({VariantiCard:(): null=>null}));
import CustomerOrderDetail from '@/pages/cliente/CustomerOrderDetail';
import CustomerOrders from '@/pages/cliente/CustomerOrders';
function dettaglio(){return render(<MemoryRouter initialEntries={['/cliente/ordini/sana']}><Routes><Route path='/cliente/ordini/:id' element={<CustomerOrderDetail/>}/></Routes></MemoryRouter>)}
afterEach(()=>{cleanup();state.rate={}});
it.each([
 {data:{rate:[],pianiDaVerificare:[{order_id:'sana',company_id:'azienda'}]},isPending:false,isFetching:false,isPlaceholderData:false,isError:false},
 {data:undefined,isPending:false,isFetching:false,isPlaceholderData:false,isError:true},
 {data:{rate:[],pianiDaVerificare:[]},isPending:false,isFetching:true,isPlaceholderData:true,isError:false},
])('dettaglio non dichiara completati i pagamenti se il piano è incerto o indisponibile',result=>{
 state.rate=result;dettaglio();
 expect(screen.getByText('Pagamenti da verificare')).toBeInTheDocument();
 expect(screen.queryByText('Pagamenti completati')).toBeNull();
 expect(screen.queryByText('Riepilogo finanziario visibile')).toBeNull();
});
it('dettaglio sano conserva il riepilogo',()=>{
 state.rate={data:{rate:[],pianiDaVerificare:[]},isPending:false,isFetching:false,isPlaceholderData:false,isError:false};dettaglio();
 expect(screen.getByText('Pagamenti completati')).toBeInTheDocument();
 expect(screen.getByText('Riepilogo finanziario visibile · IVA 0%')).toBeInTheDocument();
});
it.each([
 {data:{count:1,incerto:true},isPending:false,isFetching:false,isPlaceholderData:false,isError:false},
 {data:undefined,isPending:false,isFetching:false,isPlaceholderData:false,isError:true},
])('riepilogo ordini segnala le scadenze incerte anziché mostrare un conteggio incompleto',result=>{
 state.rate=result;render(<MemoryRouter><CustomerOrders/></MemoryRouter>);
 expect(screen.getByText('Da verificare')).toBeInTheDocument();
 expect(screen.getByText('Pagamenti da verificare')).toBeInTheDocument();
});
it('riepilogo ordini in caricamento non suggerisce che le scadenze siano assenti',()=>{
 state.rate={data:undefined,isPending:true,isFetching:true,isPlaceholderData:false,isError:false};render(<MemoryRouter><CustomerOrders/></MemoryRouter>);
 expect(screen.getByText('Verifica pagamenti in corso')).toBeInTheDocument();
});
it('il controllo automatico mantiene il riepilogo delle rate già lette',()=>{
 state.rate={data:{rate:[],pianiDaVerificare:[]},isFetching:true,isFetchedAfterMount:true};
 dettaglio();
 expect(screen.getByText('Riepilogo finanziario visibile · IVA 0%')).toBeVisible();
});
it('mantiene le scadenze in evidenza durante il controllo automatico',()=>{
 state.rate={data:{count:1,incerto:false},isFetching:true,isFetchedAfterMount:true};
 render(<MemoryRouter><CustomerOrders/></MemoryRouter>);
 expect(screen.getByText('Ci sono pagamenti in scadenza')).toBeVisible();
});

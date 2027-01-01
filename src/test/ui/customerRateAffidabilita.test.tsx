import { cleanup,render,screen } from '@testing-library/react';
import { afterEach,expect,it,vi } from 'vitest';
const state=vi.hoisted(()=>({result:{} as Record<string,unknown>}));
vi.mock('@tanstack/react-query',()=>({useQuery:()=>state.result}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:'cliente'},profile:{company_id:'azienda'},company:{id:'azienda'}})}));
import CustomerInstallments from '@/pages/cliente/CustomerInstallments';
const sana={id:'r',order_id:'sana',company_id:'azienda',position:1,label:'Rata sana',type:'deposit',amount:100,residuo:75,is_paid:false,paid_date:null as null,expected_date:null as null,finanziamento:false,order:{id:'sana',order_code:'SANA',description:'Commessa sana',totale:100,incassato:25}};
afterEach(()=>{cleanup();state.result={}});
it('mostra le rate sane, avvisa per quelle incerte e non presenta aggregati parziali come complessivi',()=>{
 state.result={data:{rate:[sana],pianiDaVerificare:[{order_id:'incerta',company_id:'azienda'}]},isLoading:false,isFetching:false,isPlaceholderData:false,isError:false};
 render(<CustomerInstallments/>);
 expect(screen.getByRole('alert')).toHaveTextContent('Alcuni pagamenti sono da verificare');
 expect(screen.getByText('Rata sana')).toBeInTheDocument();
 expect(screen.queryByText('Totale dovuto')).toBeNull();
 expect(screen.queryByText('Avanzamento pagamenti')).toBeNull();
});
it('quando tutti i piani sono incerti non afferma che non esistano pagamenti',()=>{
 state.result={data:{rate:[],pianiDaVerificare:[{order_id:'incerta',company_id:'azienda'}]},isLoading:false,isFetching:false,isPlaceholderData:false,isError:false};
 render(<CustomerInstallments/>);
 expect(screen.getByRole('alert')).toHaveTextContent('Alcuni pagamenti sono da verificare');
 expect(screen.queryByText('Nessun pagamento registrato')).toBeNull();
});
it('errore o dati precedenti non diventano zero o pagamenti completati',()=>{
 state.result={data:undefined,isLoading:false,isFetching:false,isPlaceholderData:false,isError:true};
 render(<CustomerInstallments/>);
 expect(screen.getByRole('alert')).toHaveTextContent('I pagamenti non sono disponibili');
 expect(screen.queryByText('Nessun pagamento registrato')).toBeNull();
});
it('in attesa di nuova azienda non mostra i dati precedenti',()=>{
 state.result={data:{rate:[sana],pianiDaVerificare:[]},isLoading:false,isFetching:true,isPlaceholderData:true,isError:false};
 render(<CustomerInstallments/>);
 expect(screen.queryByText('Rata sana')).toBeNull();
 expect(screen.queryByText('Totale dovuto')).toBeNull();
});
it('conserva le rate già verificate mentre aggiorna la stessa azienda',()=>{
 state.result={data:{rate:[sana],pianiDaVerificare:[]},isFetching:true,isFetchedAfterMount:true};
 render(<CustomerInstallments/>);
 expect(screen.getByText('Rata sana')).toBeVisible();
});

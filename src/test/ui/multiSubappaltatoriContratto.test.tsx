import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AffidaContrattoDialog } from '@/components/orders/AffidaContrattoDialog';
import { chiaveAffidamenti } from '@/lib/subappaltatori/affidamentiCommessa';

const api=vi.hoisted(()=>({rpc:vi.fn(async()=>({data:[],error:null})),invoke:vi.fn(async()=>({data:{},error:null}))}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:api.rpc,functions:{invoke:api.invoke}}}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:'u'},effectiveCompany:{id:'c'}})}));
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>({canEditSettingsPricing:true,canViewOrderAmounts:true,canViewMargins:true})}));
vi.mock('@/hooks/use-mobile',()=>({useIsMobile:()=>false}));
vi.mock('@/components/orders/OfficeSelect',()=>({OfficeSelect:({label,value,onValueChange,options}:{label:string;value:string;onValueChange:(v:string)=>void;options:Array<{value:string;label:string}>})=><select aria-label={label} value={value} onChange={e=>onValueChange(e.target.value)}><option value="">—</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>}));
afterEach(()=>{cleanup();api.rpc.mockClear();});

it('prepara il contratto della seconda attività, senza prendere prezzo e quantità della prima',async()=>{
  const qc=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
  qc.setQueryData(chiaveAffidamenti('o'),[{id:'a',voce_id:'v',subappaltatore_id:'d',attivita:'Montaggio',quantita:300,prezzo_unitario:4,origine_prezzo:'manuale',comprende:'posa',stato:'bozza'}]);
  render(<MemoryRouter><QueryClientProvider client={qc}><AffidaContrattoDialog orderId="o" companyId="c" fasi={[{id:'f',name:'Ponteggi'}]}
    voci={[{id:'v',phase_id:'f',descrizione:'Ponteggi',unita:'mq',quantita:300,importo:18000,costo_materiali:0,costo_manodopera:0,tariffa_id:'t'}]}
    contratti={[]} schede={[]} dittaFissa={{id:'d',nome:'Rossi'}} onChiudi={vi.fn()} onFatto={vi.fn()} />
  </QueryClientProvider></MemoryRouter>);
  fireEvent.change(await screen.findByLabelText('Attività da affidare'),{target:{value:'Noleggio'}});
  fireEvent.click(screen.getByRole('checkbox',{name:'Scegli Ponteggi'}));
  expect(screen.getByLabelText('Quantità di Ponteggi')).toHaveValue('300');
  expect(screen.getByLabelText('Prezzo di Ponteggi')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('Prezzo di Ponteggi'),{target:{value:'8'}});
  await waitFor(()=>expect(screen.queryByText('Margine')).not.toBeInTheDocument());
  expect(screen.queryByLabelText('Ricorda i prezzi nel listino della ditta')).not.toBeInTheDocument();
  expect(api.rpc).not.toHaveBeenCalledWith('affidamento_prezzi_proposti',expect.anything());
});

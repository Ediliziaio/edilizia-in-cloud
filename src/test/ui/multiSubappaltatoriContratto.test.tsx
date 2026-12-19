import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AffidaContrattoDialog } from '@/components/orders/AffidaContrattoDialog';
import { chiaveAffidamenti } from '@/lib/subappaltatori/affidamentiCommessa';

const api=vi.hoisted(()=>({rpc:vi.fn(async()=>({data:[],error:null})),invoke:vi.fn(async()=>({data:{},error:null}))}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:()=>({select(){return this},eq(){return this},single:async()=>({data:{order_code:"Demo"},error: null as null})}),rpc:api.rpc,functions:{invoke:api.invoke}}}));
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

function richiestaLocale(offertaManuale=false){
  const salva=vi.fn();
  const qc=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
  qc.setQueryData(chiaveAffidamenti('o'),[]);
  render(<MemoryRouter><QueryClientProvider client={qc}><AffidaContrattoDialog orderId="o" companyId="c" fasi={[{id:'f',name:'Smontaggi'}]}
    voci={[{id:'v',phase_id:'f',descrizione:'Rimozione',unita:'m',quantita:51.9,importo:213.31,costo_materiali:0,costo_manodopera:0,tariffa_id:'t'}]}
    partenza={{ambiti:[],voci:['v'],soloRichiesta:true,offertaManuale}} suRichiesta={salva}
    contratti={[]} schede={[]} dittaFissa={{id:'d',nome:'Rossi'}} onChiudi={vi.fn()} onFatto={vi.fn()}/>
  </QueryClientProvider></MemoryRouter>);
  return salva;
}
it('richiesta parziale, cambio fornitura e salvataggio senza invio',async()=>{
  const salva=richiestaLocale();
  const campo=await screen.findByLabelText('Quantità di Rimozione');
  fireEvent.change(campo,{target:{value:'20,5'}});
  expect(screen.getByText('Restano 31,4 m')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Fornitura e posa'}));
  fireEvent.click(screen.getByRole('button',{name:'Salva bozza'}));
  await waitFor(()=>expect(salva).toHaveBeenCalledWith(expect.objectContaining({righe:[expect.objectContaining({quantita:20.5,comprende:'fornitura_e_posa'})]})));
  expect(api.invoke).not.toHaveBeenCalled();
});
it('mantiene la quantità scrivendo una attività e blocca gli eccessi',async()=>{
  richiestaLocale();
  const campo=await screen.findByLabelText('Quantità di Rimozione');
  fireEvent.change(campo,{target:{value:'18'}});
  fireEvent.click(screen.getByText(/Attività specifica sulla stessa voce/));
  fireEvent.change(screen.getByLabelText('Attività da affidare'),{target:{value:'Trasporto'}});
  expect(campo).toHaveValue('18');
  fireEvent.change(campo,{target:{value:'60'}});
  expect(screen.getByRole('button',{name:'Salva bozza'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Usa tutto'}));
  expect(campo).toHaveValue('51,9');
  expect(screen.getByRole('button',{name:'Salva bozza'})).toBeEnabled();
});

it('richiede un periodo coerente e conserva istruzioni e scadenza in bozza',async()=>{
  const salva=richiestaLocale();
  fireEvent.click(await screen.findByText('Date e istruzioni per la ditta'));
  const cambia=(nome:string,value:string)=>fireEvent.change(screen.getByLabelText(nome),{target:{value}});
  cambia('Inizio previsto','2099-04-04');
  cambia('Fine prevista','2099-04-03');
  const bottone=screen.getByRole('button',{name:'Salva bozza'});
  expect(bottone).toBeDisabled();
  cambia('Fine prevista','2099-04-07');
  cambia('Risposta entro','2000-01-01');
  expect(bottone).toBeDisabled();
  cambia('Risposta entro','2099-04-01');
  cambia('Istruzioni alla ditta','Accesso lato nord');
  fireEvent.click(bottone);
  await waitFor(()=>expect(salva).toHaveBeenCalledWith(expect.objectContaining({scadenza:'2099-04-01',istruzioni:'Accesso lato nord',periodo:{dal:'2099-04-04',al:'2099-04-07'}})));
});
it('offerta già ricevuta, passa ai prezzi senza proporre un PDF di richiesta',async()=>{
  const salva=richiestaLocale(true);
  expect(screen.queryByRole('button',{name:'Anteprima PDF'})).toBeNull();
  fireEvent.click(await screen.findByRole('button',{name:'Continua ai prezzi'}));
  await waitFor(()=>expect(salva).toHaveBeenCalledTimes(1));
});

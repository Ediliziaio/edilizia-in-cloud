import {beforeEach,afterEach,expect,it,vi}from'vitest';
import{render,screen,fireEvent,waitFor,cleanup}from'@testing-library/react';
import{QueryClient,QueryClientProvider}from'@tanstack/react-query';
import type{DocumentoFiscale}from'@/types/fatturazione';
const s=vi.hoisted(()=>({rpc:vi.fn(),invoke:vi.fn(),error:vi.fn(),refresh:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{auth:{getUser:async()=>({data:{user:{id:'u'}},error:null as null})},rpc:s.rpc,functions:{invoke:s.invoke}}}));
vi.mock('@/lib/campo/lingua/LinguaCampo',()=>({useT:()=>((key:string)=>key),intlCampo:()=> 'it-IT',dateFnsCampo:():undefined=>undefined}));
vi.mock('@/lib/orders/financialRefresh',()=>({refreshFinancialQueries:s.refresh}));
// I permessi di oggi, senza azioni configurate: le autorizzazioni vere devono dare lo stesso risultato di prima.
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, canManagePayments: true, canViewBilling: true, canViewPrimaNota: true, canViewTesoreria: true, canViewScadenzario: true, canReconcileBankTransactions: true }) }));
vi.mock('sonner',()=>({toast:{error:s.error,success:vi.fn(),warning:vi.fn()}}));
import{SegnaPagataImportataDialog}from'@/components/fatturazione/GestionaleEsterno';
const invoice={id:'i',numero:'QA',origine:'importata',tipo:'fattura',stato:'emessa',totale_da_pagare:100,importo_pagato:0,external_provider:'xml_import'}as DocumentoFiscale;
beforeEach(()=>{sessionStorage.clear();vi.clearAllMocks();});afterEach(cleanup);
it('risposta persa poi retry dall’interfaccia riusa la richiesta e aggiorna tutte le letture',async()=>{
 s.rpc.mockRejectedValueOnce(new Error('Risposta persa')).mockResolvedValueOnce({data:{esito:'registrato',pagamento_id:'p',replayed:true},error:null});
 const close=vi.fn(),qc=new QueryClient({defaultOptions:{mutations:{retry:false}}});
 render(<QueryClientProvider client={qc}><SegnaPagataImportataDialog fattura={invoice}companyId="c"onClose={close}/></QueryClientProvider>);
 fireEvent.change(screen.getByLabelText('Importo incassato'),{target:{value:'30,00'}});
 fireEvent.click(screen.getByRole('button',{name:'Registra acconto'}));await waitFor(()=>expect(s.error).toHaveBeenCalled());expect(close).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Registra acconto'}));await waitFor(()=>expect(close).toHaveBeenCalledOnce());
 expect(s.rpc.mock.calls[0][1].p_key).toBe(s.rpc.mock.calls[1][1].p_key);expect(s.rpc.mock.calls[1][1].p_importo).toBe(30);expect(s.refresh).toHaveBeenCalledWith(qc);expect(s.invoke).not.toHaveBeenCalled();
});
it('annullamento è bloccato durante un invio e ripristinato dopo errore',async()=>{
 let finish!:(v:{data:null;error:{message:string}})=>void;s.rpc.mockImplementation(()=>new Promise(r=>{finish=r}));
 const close=vi.fn(),qc=new QueryClient();render(<QueryClientProvider client={qc}><SegnaPagataImportataDialog fattura={invoice}companyId="c"onClose={close}/></QueryClientProvider>);
 fireEvent.click(screen.getByRole('button',{name:'Segna pagata'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Annulla'})).toBeDisabled());
 fireEvent.keyDown(document,{key:'Escape'});expect(close).not.toHaveBeenCalled();finish({data:null,error:{message:'Interrotto'}});await waitFor(()=>expect(screen.getByRole('button',{name:'Annulla'})).toBeEnabled());
});

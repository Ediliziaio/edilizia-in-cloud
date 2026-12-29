import { expect, it, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import MarkPaidDialog from '@/components/scadenzario/MarkPaidDialog';
import type { Scadenza } from '@/hooks/useScadenzario';
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:async():Promise<{data:unknown[];error:null}>=>({data:[],error:null})}}));
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>({solaLettura:false,canManagePayments:true,isAdmin:true})}));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }));
const wrap=({children}:{children:ReactNode})=><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}>{children}</QueryClientProvider>;
const base: Scadenza = {
 id:'demo', company_id:'demo', tipo:'incasso_cliente', direction:'entrata',description:'Prova incasso',amount:10,paid_amount:0,due_date:'2026-11-05',status:'da_pagare',
 paid_date:null,payment_method:null,invoice_id:null,order_id:null,supplier_id:null,cost_id:null,contact_id:null,order_item_id:null,prima_nota_entry_id:null,
 alert_days_before:0,alert_sent_at:null,is_auto_generated:false,auto_source:null,notes:null,is_recurring:false,created_at:'2026-11-05',updated_at:'2026-11-05',
};
it('UX-82: distingue incasso e pagamento senza registrare movimenti', () => {
 const confirm=vi.fn(); const props={open:true,onOpenChange:vi.fn(),onConfirm:confirm,isPending:false};
 const {rerender}=render(<MarkPaidDialog {...props} scadenza={base}/>,{wrapper:wrap});
 expect(screen.getByRole('heading',{name:'Registra incasso'})).toBeInTheDocument();
 expect(screen.getByLabelText('Importo incassato')).toHaveValue("10");
 rerender(<MarkPaidDialog {...props} scadenza={{...base,id:'uscita',direction:'uscita',tipo:'pagamento_fornitore'}}/>);
 expect(screen.getByRole('heading',{name:'Registra pagamento'})).toBeInTheDocument();
 expect(screen.getByLabelText('Importo pagato')).toHaveValue("10");
 expect(confirm).not.toHaveBeenCalled(); cleanup();
});

it("non conferma bonifici senza data o futuri", () => {
 const confirm=vi.fn();
 render(<MarkPaidDialog open scadenza={base} onOpenChange={vi.fn()} onConfirm={confirm} isPending={false}/>,{wrapper:wrap});
 const data=screen.getByLabelText(/Data incasso/);
 const registra=screen.getByRole('button',{name:'Registra'});
 for(const value of ["","2099-01-02"]){
   fireEvent.change(data,{target:{value}});
   expect(registra).toBeDisabled();
   fireEvent.click(registra);
 }
 expect(confirm).not.toHaveBeenCalled();
 fireEvent.change(data,{target:{value:"2025-12-28"}});
 fireEvent.click(registra);
 expect(confirm).toHaveBeenCalledWith(expect.objectContaining({paymentDate:"2025-12-28",accountLabel:"banca"}));
 cleanup();
});

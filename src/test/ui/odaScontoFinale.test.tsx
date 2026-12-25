import {beforeEach,describe,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import type {PurchaseOrder,PurchaseOrderItem} from '@/hooks/usePurchaseOrders';
const mocks=vi.hoisted(()=>({rpc:vi.fn(),refresh:vi.fn(),success:vi.fn(),error:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:mocks.rpc}}));
vi.mock('@/lib/orders/refreshMaterialQueries',()=>({refreshMaterialQueries:mocks.refresh}));
vi.mock('sonner',()=>({toast:{success:mocks.success,error:mocks.error}}));
import {OdaScontoFinale} from '@/components/orders/OdaScontoFinale';
const order={id:'oda',updated_at:'2026-12-04T10:00:00Z',order_discount_type:'none',order_discount_value:0}as PurchaseOrder;
const items=[{quantity:1,unit_price:100,vat_rate:22,quantity_received:0}]as PurchaseOrderItem[];
function draw(editable=true,rows=items){return render(<QueryClientProvider client={new QueryClient()}><OdaScontoFinale order={order} items={rows} editable={editable}/></QueryClientProvider>);}
beforeEach(()=>{vi.clearAllMocks();mocks.rpc.mockResolvedValue({error:null});});
describe('sconto finale ordine',()=>{
 it('mostra il totale aggiornato prima di salvare e invia versione corrente',async()=>{
  draw();fireEvent.change(screen.getByLabelText('Sconto finale'),{target:{value:'percent'}});
  fireEvent.change(screen.getByLabelText('Valore sconto'),{target:{value:'10 + 5'}});
  expect(screen.getByText('104,31 €')).toBeInTheDocument();expect(mocks.rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Applica sconto'}));
  await waitFor(()=>expect(mocks.rpc).toHaveBeenCalledWith('oda_sconto_finale_salva',{p_id:'oda',p_tipo:'percent',p_valore:14.5,p_updated_at:order.updated_at}));
  await waitFor(()=>expect(mocks.refresh).toHaveBeenCalled());
 });
 it('un conflitto non mostra successo e conserva il valore digitato',async()=>{
  mocks.rpc.mockResolvedValue({error:{code:'PT409',message:'Ordine modificato'}});draw();
  fireEvent.change(screen.getByLabelText('Sconto finale'),{target:{value:'amount'}});fireEvent.change(screen.getByLabelText('Valore sconto'),{target:{value:'10'}});
  fireEvent.click(screen.getByRole('button',{name:'Applica sconto'}));await waitFor(()=>expect(mocks.error).toHaveBeenCalled());
  expect(mocks.refresh).not.toHaveBeenCalled();expect(screen.getByLabelText('Valore sconto')).toHaveValue('10');
 });
 it('blocca importi fuori base prima della richiesta',()=>{
  draw();fireEvent.change(screen.getByLabelText('Sconto finale'),{target:{value:'amount'}});fireEvent.change(screen.getByLabelText('Valore sconto'),{target:{value:'101'}});
  expect(screen.getByRole('alert')).toBeInTheDocument();expect(screen.getByRole('button',{name:'Applica sconto'})).toBeDisabled();expect(mocks.rpc).not.toHaveBeenCalled();
 });
 it('«Nessuno» toglie lo sconto anche col valore cancellato',async()=>{
  draw();fireEvent.change(screen.getByLabelText('Sconto finale'),{target:{value:'amount'}});
  fireEvent.change(screen.getByLabelText('Valore sconto'),{target:{value:''}});
  expect(screen.getByRole('button',{name:'Applica sconto'})).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Sconto finale'),{target:{value:'none'}});
  fireEvent.click(screen.getByRole('button',{name:'Applica sconto'}));
  await waitFor(()=>expect(mocks.rpc).toHaveBeenCalledWith('oda_sconto_finale_salva',{p_id:'oda',p_tipo:'none',p_valore:0,p_updated_at:order.updated_at}));
 });
 it('non permette modifiche quando la merce è già ricevuta',()=>{draw(true,[{...items[0],quantity_received:1}]);expect(screen.queryByLabelText('Sconto finale')).not.toBeInTheDocument();});
 it('con prezzi pendenti non presenta un totale definitivo',()=>{draw(false,[{...items[0],price_pending:true,unit_price:0}]);expect(screen.getByText('Totale parziale:',{exact:false})).toBeInTheDocument();expect(screen.getByRole('status')).toHaveTextContent('Da confermare: 1');});
 it('rispetta la modalità sola lettura',()=>{draw(false);expect(screen.queryByRole('button')).not.toBeInTheDocument();});
 it('disabilita i campi durante invio per evitare effetti simultanei',()=>{
  mocks.rpc.mockReturnValue(new Promise(()=>{}));draw();fireEvent.click(screen.getByRole('button',{name:'Applica sconto'}));
  expect(screen.getByLabelText('Sconto finale')).toBeDisabled();expect(screen.getByRole('button')).toBeDisabled();expect(mocks.rpc).toHaveBeenCalledTimes(1);
 });
});

import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import OffertaRicevutaPicker from '@/components/preventivi/OffertaRicevutaPicker';
import {caricaOfferteRicevute} from '@/lib/preventivi/offerteRicevutePreventivo';
const f=vi.hoisted(()=>({company:'a',allowed:true,fail:false,calls:[] as string[],rows:{} as Record<string,Record<string,unknown>[]>}));
vi.mock('@/lib/campo/lingua/LinguaCampo',()=>({useT:()=> (s:string)=>s}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({effectiveCompany:{id:f.company},user:{id:'user'},role:'admin'})}));
vi.mock('@/hooks/useFeatureFlags',()=>({useFeatureFlags:()=>({isFeatureEnabled:()=>true,isLoading:false})}));
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>({canViewCosts:f.allowed,canViewMargins:f.allowed,canManagePurchasing:f.allowed,isAdmin:false})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:(table:string)=>{f.calls.push(table);const q={select:()=>q,eq:()=>q,in:()=>q,order:()=>q,range:()=>q,abortSignal:()=>Promise.resolve({data:f.rows[table]??[],error:f.fail?{message:'SECRET DB'}:null})};return q;}}}));
const rfq='11111111-1111-4111-8111-111111111111',quote='22222222-2222-4222-8222-222222222222';
beforeEach(()=>{f.company='a';f.allowed=true;f.fail=false;f.calls=[];f.rows={supplier_rfqs:[{id:rfq,titolo:'Infissi',rfq_number:'RDO-1'}],supplier_rfq_items:[{id:'item',rfq_id:rfq,descrizione:'Finestra',unita_misura:'pz'}],supplier_rfq_suppliers:[{id:'invitation',rfq_id:rfq,supplier_id:'supplier',status:'risposta',suppliers:{name:'Fornitore reale'}}],supplier_rfq_quotes:[{id:quote,rfq_supplier_id:'invitation',rfq_item_id:'item',prezzo_unitario:120,sconto_percentuale:10,disponibile:true}]};});
afterEach(cleanup);
function mount(unit='pz'){const onScegli=vi.fn();const client=new QueryClient({defaultOptions:{queries:{retry:false}}});const view=render(<QueryClientProvider client={client}><OffertaRicevutaPicker unita={unit} onScegli={onScegli} onClose={vi.fn()}/></QueryClientProvider>);return {...view,onScegli};}
describe('offerta reale nel costo privato del preventivo',()=>{
 it('richiede conferma perimetro e conserva relazione reale senza cambiare vendita',async()=>{const {onScegli}=mount();await screen.findByText('RDO-1 · Infissi');fireEvent.change(screen.getByRole('combobox'),{target:{value:rfq}});const choose=await screen.findByRole('button',{name:'Collega e usa il costo unitario indicativo'});expect(choose).toBeDisabled();fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(choose);expect(onScegli).toHaveBeenCalledWith(108,expect.objectContaining({stato:'indicativo',offertaId:rfq,offertaRigaId:quote,fornitoreId:'supplier'}));});
 it('non applica unità incompatibili',async()=>{mount('mq');await screen.findByText('RDO-1 · Infissi');fireEvent.change(screen.getByRole('combobox'),{target:{value:rfq}});const choose=await screen.findByRole('button',{name:'Collega e usa il costo unitario indicativo'});fireEvent.click(screen.getByRole('checkbox'));expect(choose).toBeDisabled();});
 it('esclude bozze, legami non confermati e righe di altre richieste',async()=>{f.rows.supplier_rfq_suppliers[0].status='bozza';expect(await caricaOfferteRicevute('a',rfq,new AbortController().signal)).toEqual([]);f.rows.supplier_rfq_suppliers[0].status='risposta';f.rows.supplier_rfq_items[0].rfq_id='other';expect(await caricaOfferteRicevute('a',rfq,new AbortController().signal)).toEqual([]);});
 it('errore fonte non diventa nessuna offerta e revoca permessi nasconde tutto',async()=>{f.fail=true;const {rerender}=mount();await screen.findByRole('alert');expect(screen.queryByText(/SECRET DB/)).toBeNull();f.allowed=false;rerender(<QueryClientProvider client={new QueryClient()}><OffertaRicevutaPicker unita="pz" onScegli={vi.fn()} onClose={vi.fn()}/></QueryClientProvider>);expect(screen.getByRole('alert')).toHaveTextContent('Non hai accesso');expect(screen.queryByRole('combobox')).toBeNull();});
});

import {describe,it,expect,vi,afterEach} from 'vitest';
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>({isAdmin:true})}));
vi.mock('@/hooks/useFeatureFlags',()=>({useFeatureFlags:()=>({isFeatureEnabled:()=>true})}));
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {DEFAULT_BOOKING_SETTINGS} from '@/lib/commercial/booking';
const mock=vi.hoisted(()=>({updates:[] as {table:string;value:unknown}[],can:vi.fn(()=>true)}));
vi.mock('@/hooks/useCommercialAccess',()=>({useCommercialCapabilities:()=>({can:mock.can,isPending:false,isError:false})}));
vi.mock('@/components/commercial/CommercialResourcePolicyEditor',()=>({CommercialResourcePolicyEditor:()=>null as null}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:(table:string)=>{let write=false;const result=()=>({error:null as null,data:write?null as null:table==='marketing_calendars'?{id:'c',name:'Showroom',booking_slug:'showroom',booking_pipeline_id:'p',booking_stage_id:'st',booking_sede_id:'s',timezone:'Europe/Rome',external_calendar_id:'external',booking_settings:{...DEFAULT_BOOKING_SETTINGS,published:false,privacy:{required:true,text:'Informativa',version:'1'}}}:table==='sedi'?[{id:'s',nome:'Milano',booking_capacity:2}]:table==='marketing_pipelines'?[{id:'p',name:'Vendite',marketing_pipeline_stages:[{id:'st',name:'Prenotato'}]}]:[{id:'hours'}]});const q:Record<string,unknown>={select:()=>q,eq:()=>q,single:()=>q,update:(value:unknown)=>{write=true;mock.updates.push({table,value});return q;},then:(resolve:(v:unknown)=>unknown)=>Promise.resolve(result()).then(resolve)};return q;}}}));
import {CommercialBookingWizard} from '@/components/commercial/CommercialBookingWizard';
afterEach(()=>{cleanup();mock.updates=[] as any[];mock.can.mockReturnValue(true);});
function mount(){const client=new QueryClient({defaultOptions:{queries:{retry:false}}});const share=vi.fn();render(<QueryClientProvider client={client}><CommercialBookingWizard companyId="co" calendarId="c" onClose={vi.fn()} onEditCalendar={vi.fn()} onAvailability={vi.fn()} onShare={share}/></QueryClientProvider>);return share;}
describe('Showroom configuration wizard',()=>{
 it('provides ten accessible steps and saves a nonpublic draft in a single calendar mutation',async()=>{mount();await screen.findByText(/Capienza condivisa della sede/);expect(screen.getByRole('navigation',{name:'Passaggi configurazione'}).querySelectorAll('button')).toHaveLength(10);fireEvent.click(screen.getByRole('button',{name:'Salva bozza'}));await waitFor(()=>expect(mock.updates).toHaveLength(1));expect(mock.updates[0]).toMatchObject({table:'marketing_calendars',value:{booking_pipeline_id:'p',booking_stage_id:'st',booking_sede_id:'s',booking_settings:{published:false,privacy:{required:true}}}});});
 it('publishes only after readiness checks and opens existing sharing',async()=>{const share=mount();await screen.findByText(/Capienza condivisa della sede/);fireEvent.click(screen.getByRole('button',{name:'10'}));fireEvent.click(screen.getByRole('button',{name:'Pubblica pagina di prenotazione'}));await waitFor(()=>expect(share).toHaveBeenCalledOnce());expect(mock.updates[0]).toMatchObject({value:{booking_settings:{published:true,capacity:2}}});});
 it('denies configuration when current resource capabilities are revoked',async()=>{mock.can.mockReturnValue(false);mount();await screen.findByRole('alert');expect(screen.queryByRole('button',{name:'Salva bozza'})).toBeNull();});
});

import '@testing-library/jest-dom/vitest';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {render,screen,fireEvent,cleanup,waitFor} from '@testing-library/react';
import Workspace from '@/components/quotes/dev/QuoteAssistedWorkspace';
import {emptyChatDocument,type QuoteChatTransport} from '@/lib/preventivi/quoteChatDocument';
import {emptyQuoteProject} from '@/lib/preventivi/quoteProject';
import {QUOTE_LISTINO_SOURCES} from '../../../supabase/functions/_shared/quoteListinoSource';
import {localSnapshot} from './localPlanFixtures';
const source='d2b340f0-5fac-5c1b-a53e-9e1cd60cd899';
vi.mock('@/lib/prezzario/queries',()=>({usePrezzarioFonti:()=>({data:[{id:'d2b340f0-5fac-5c1b-a53e-9e1cd60cd899',nome:'Prezzario Basilicata 2026',regione:'Basilicata',anno:2026,versione:'DGR 494/2026',stato:'pubblicato'}],isFetching:false,error:null as Error|null,isError:false})}));
beforeEach(()=>{Element.prototype.scrollIntoView=vi.fn();});afterEach(cleanup);
const transport=()=>vi.fn<QuoteChatTransport>().mockImplementation(async r=>({version:1,revision:r.revision,turnId:r.turnId,model:'test',simulated:false,references:[],turn:{version:1,title:'Prova fonte',message:'Uso la fonte già scelta.',questions:[],warnings:[],searches:[],proposals:[]}}));
function mount(call:ReturnType<typeof transport>,preferredSourceId?:string){
 render(<Workspace onBack={vi.fn()} companyId="d2000000-0000-4000-a000-000000000002" simulated={false} transport={call} embedded={{title:'Prova',document:emptyChatDocument(),project:emptyQuoteProject(),fixedSourceId:QUOTE_LISTINO_SOURCES.ristrutturazione.id,preferredSourceId,preview:()=>null,onChange:vi.fn()}}/>);
}
function send(){fireEvent.change(screen.getByRole('textbox',{name:'Messaggio all’assistente preventivi'}),{target:{value:'Descrivi il prossimo passaggio senza cambiare le voci.'}});fireEvent.click(screen.getByRole('button',{name:'Invia messaggio'}));}
it('la scelta in alto entra nel turno AI con nome e anno, senza una seconda richiesta del listino',async()=>{
 const call=transport();mount(call);
 fireEvent.click(screen.getByRole('combobox',{name:'Silvio · Fonte prezzi'}));fireEvent.click(await screen.findByRole('option',{name:'Prezzario regionale'}));
 fireEvent.click(screen.getByRole('combobox',{name:'Silvio · Regione'}));fireEvent.click(await screen.findByRole('option',{name:'Basilicata'}));
 fireEvent.click(screen.getByRole('combobox',{name:'Silvio · Edizione'}));fireEvent.click(await screen.findByRole('option',{name:'2026 · DGR 494/2026'}));send();
 await waitFor(()=>expect(call).toHaveBeenCalledOnce());expect(call.mock.calls[0][0].sourceId).toBe(source);
 expect(JSON.stringify(call.mock.calls[0][0].messages)).toContain('Fonte prezzi già scelta');
 expect(JSON.stringify(call.mock.calls[0][0].messages)).toContain('Prezzario Basilicata 2026');
});
it('eredita la fonte del computo prima del primo messaggio',async()=>{
 const call=transport();mount(call,source);
 expect(screen.getByRole('combobox',{name:'Silvio · Regione'})).toHaveTextContent('Basilicata');send();
 await waitFor(()=>expect(call).toHaveBeenCalledOnce());expect(call.mock.calls[0][0].sourceId).toBe(source);
});
it('il nuovo chiarimento scelto nel popup prevale sul campo vuoto della chat salvata, senza invio automatico',()=>{
 const call=transport();const initial:ReturnType<typeof localSnapshot>={...localSnapshot(),document:emptyChatDocument(),input:'',plan:null,rooms:[],selectedRoom:null,rectangle:null};
 render(<Workspace onBack={vi.fn()} companyId="d2000000-0000-4000-a000-000000000002" simulated={false} transport={call} embedded={{initial:{snapshot:initial,blob:null},title:'Prova',document:emptyChatDocument(),project:emptyQuoteProject(),initialInput:'Verifica il quadro e le alternative già trovate.',preview:()=>null,onChange:vi.fn()}}/>);
 expect(screen.getByRole('textbox',{name:'Messaggio all’assistente preventivi'})).toHaveValue('Verifica il quadro e le alternative già trovate.');expect(call).not.toHaveBeenCalled();
});
it('la modalità compatta tiene il listino in testata e apre i filtri su richiesta',async()=>{
 const {QuotePriceSourceBar}=await import('@/components/quotes/dev/QuotePriceSourceBar');
 render(<QuotePriceSourceBar compact sourceId={source} onSelect={vi.fn()}/>);
 expect(screen.queryByRole('combobox',{name:'Silvio · Regione'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Cambia fonte prezzi di Silvio'}));
 expect(await screen.findByRole('combobox',{name:'Silvio · Regione'})).toHaveTextContent('Basilicata');
});

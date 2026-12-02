import { cleanup,fireEvent,render,screen,within,waitFor } from '@testing-library/react';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { Dialog } from '@/components/ui/dialog';
import { PreparaBozzaPos } from '@/components/sicurezza/pos/PreparaBozzaPos';
import { posVuoto } from '../../../supabase/functions/_shared/posModello';
const m=vi.hoisted(()=>({fasi:[] as {id:string;name:string}[]}));
vi.mock('@/hooks/useFascicoloCantiere',()=>({useFasiFascicolo:()=>({data:m.fasi,isLoading:false,isError:false})}));
beforeEach(()=>{
 m.fasi=[];Element.prototype.hasPointerCapture??=()=>false;Element.prototype.setPointerCapture??=()=>{};Element.prototype.releasePointerCapture??=()=>{};Element.prototype.scrollIntoView??=()=>{};
});
afterEach(()=>cleanup());
function monta(bozza=posVuoto()){
 const onContinua=vi.fn(),onClose=vi.fn();
 render(<Dialog open><PreparaBozzaPos bozza={bozza} fontiInCaricamento={false} fontiNonDisponibili={false} rileggiFonti={vi.fn()} companyId="az-1" orderId="ordine-1" onClose={onClose} onContinua={onContinua} onVaiAllaVerifica={vi.fn()}/></Dialog>);
 return {onContinua,onClose,bozza};
}
async function categoria(name:string){fireEvent.pointerDown(screen.getByRole('combobox',{name:'Tipo di intervento'}),{button:0,ctrlKey:false,pointerType:'mouse'});fireEvent.click(await screen.findByRole('option',{name}));}
describe('Preparazione guidata POS sul desktop',()=>{
 it('parte senza attività aggiunte e consente di continuare senza inventare lavori',()=>{
  const p=monta();expect(screen.queryByRole('checkbox',{name:'Demolizioni e rimozioni'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Vai alla verifica'}));expect(p.onContinua).toHaveBeenCalledWith(null);
 });
 it('seleziona l’intervento, mostra i quesiti pertinenti e applica solo le attività scelte',async()=>{
  const p=monta();await categoria('Interni e ristrutturazioni');
  const c=screen.getByRole('checkbox',{name:'Demolizioni e rimozioni'});expect(c).not.toBeChecked();fireEvent.click(c);
  expect(screen.getByText('Cosa dovrai chiarire nella scheda')).toBeInTheDocument();
  expect(p.onContinua).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Applica e vai alla verifica'}));
  const result=p.onContinua.mock.calls[0][0];expect(result.lavorazioni).toHaveLength(1);expect(result.lavorazioni[0]).toMatchObject({verificata:false,fonti_scheda:{standard:{id:'demolizioni'}}});
  expect(result.lavorazioni[0].fonti_scheda.quesiti.every((q:{risposta:string})=>q.risposta==='')).toBe(true);
  expect(p.bozza.lavorazioni).toEqual([]);
 });
 it('cambiare tipo mantiene le scelte visibili nel riepilogo e permette di ritirarle',async()=>{
  monta();await categoria('Interni e ristrutturazioni');fireEvent.click(screen.getByRole('checkbox',{name:'Demolizioni e rimozioni'}));
  await categoria('Impianti e installazioni');expect(screen.getByRole('status')).toHaveTextContent('Demolizioni e rimozioni');
  fireEvent.click(screen.getByRole('checkbox',{name:'Impianto elettrico, quadri e prove'}));expect(screen.getByRole('status')).toHaveTextContent('2 attività');
  await categoria('Interni e ristrutturazioni');const c=screen.getByRole('checkbox',{name:'Demolizioni e rimozioni'});expect(c).toBeChecked();fireEvent.click(c);expect(screen.getByRole('status')).toHaveTextContent('1 attività');
 });
 it('annullare non modifica la bozza, e una scheda già presente non viene duplicata',async()=>{
  const b=posVuoto();const {nuoveAttivitaGuidatePos}=await import('@/lib/sicurezza/posAttivitaGuidate');b.lavorazioni=nuoveAttivitaGuidatePos([],['demolizioni']);
  const p=monta(b);await categoria('Interni e ristrutturazioni');expect(screen.getByRole('checkbox',{name:'Demolizioni e rimozioni'})).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox',{name:'Realizzazione di tramezzi'}));fireEvent.click(screen.getByRole('button',{name:'Annulla'}));expect(p.onClose).toHaveBeenCalledOnce();expect(p.onContinua).not.toHaveBeenCalled();expect(b.lavorazioni).toHaveLength(1);
 });
 it('una fase selezionata e un’attività guidata dello stesso modello producono una sola scheda con fonte fase',async()=>{
  m.fasi=[{id:'fase-1',name:'Demolizioni e rimozioni'}];const p=monta();await categoria('Interni e ristrutturazioni');
  fireEvent.click(within(screen.getByRole('region',{name:'Attività previste dall’impresa'})).getByRole('checkbox',{name:'Demolizioni e rimozioni'}));
  const fasi=screen.getByRole('region',{name:'Fasi della commessa'});fireEvent.click(within(fasi).getByRole('checkbox',{name:'Demolizioni e rimozioni'}));
  fireEvent.click(screen.getByRole('button',{name:'Applica e vai alla verifica'}));await waitFor(()=>expect(p.onContinua).toHaveBeenCalledOnce());expect(p.onContinua.mock.calls[0][0].lavorazioni).toMatchObject([{fase_id:'fase-1',verificata:false}]);
 });
 it('non propone attività esecutive a un’impresa esclusivamente affidataria',()=>{
  const b=posVuoto();b.impresa.ruolo='affidataria';monta(b);expect(screen.queryByRole('combobox',{name:'Tipo di intervento'})).toBeNull();
 });
});

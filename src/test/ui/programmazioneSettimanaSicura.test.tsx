import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import VistaSettimana from "@/components/programmazione/VistaSettimana";
import type { Giornata, PersonaGiorno } from "@/lib/programmazione/giornata";
import type { AnteprimaGiornate } from "@/lib/programmazione/salvataggi";
const stato=vi.hoisted(()=>({errore:false,sabato:false,solaLettura:false}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canEditOrders:true,solaLettura:stato.solaLettura})}));
vi.mock("@/hooks/useProgrammazioneGiornata",()=>({useGiornatePreparate:(_c:string,giorni:string[])=>giorni.map((g):{giorno:string;caricamento:boolean;errore:Error|null;versione:number;giornata:Giornata|null}=>({giorno:g,caricamento:false,errore:stato.errore?new Error('rete'):null,versione:g==='2026-12-07'?2:0,giornata:g==='2026-12-12'&&stato.sabato?{giorno:g,interventi:[{id:'sab',tipo:'altro',orderId:null,titolo:'Cantiere sabato',codice:null,indirizzo:null,faseId:null,capoId:null,note:null,persone:['mario'],mezzi:[],inizio:'08:00',fine:'10:00'}]}:g==='2026-12-07'?{giorno:g,interventi:[{id:'i',tipo:'commessa',orderId:'c',codice:'C1',titolo:'Milano',indirizzo:null,faseId:null,inizio:'08:00',fine:'12:00',persone:['mario','luca'],capoId:'mario',mezzi:[],note:null}]}:null}))}));
vi.mock("sonner",()=>({toast:{success:vi.fn(),error:vi.fn()}}));
const persona=(id:string):PersonaGiorno=>({id,nome:id,cognome:'Demo',colore:null,mansione:null,operaio:true,ruolo:'operaio',squadraId:null,previstoOrderId:null,assenza:null});
const anteprima=async(g:Giornata[]):Promise<AnteprimaGiornate>=>({versioni:Object.fromEntries(g.map(x=>[x.giorno,x.giorno==='2026-12-07'?2:0])),problemi:[],precedenti:Object.fromEntries(g.map(x=>[x.giorno,{giorno:x.giorno,interventi:[] as Giornata["interventi"],parziale:true}]))});
const crea=(opts:{verifica?:typeof anteprima;salva?:(g:Giornata[],o?:unknown)=>Promise<unknown>;nelDatabase?:boolean}={})=>{
 const verifica=vi.fn(opts.verifica??anteprima);const salva=vi.fn(opts.salva??(async(g:Giornata[])=>({versioni:Object.fromEntries(g.map(x=>[x.giorno,3])),giaApplicata:false})));
 render(<VistaSettimana companyId="azienda" giorno="2026-12-07" nelDatabase={opts.nelDatabase??true} persone={[persona('mario'),persona('luca')]} squadraDellaPersona={new Map()} onApriGiorno={vi.fn()} onSalvaGiorni={salva} onVerificaGiorni={verifica}/>);return{verifica,salva};
};
beforeEach(()=>{stato.errore=false;stato.sabato=false;stato.solaLettura=false;vi.stubGlobal('ResizeObserver',class{observe(){}unobserve(){}disconnect(){}});});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.clearAllMocks();});
describe('settimana: anteprima, spostamento e annullamento',()=>{
 it('non scrive prima della conferma e passa la versione osservata con UUID richiesta',async()=>{
  const {verifica,salva}=crea();fireEvent.click(screen.getByRole('button',{name:'Copia questa settimana sulla prossima'}));
  await screen.findByRole('dialog');expect(verifica.mock.calls[0][0][0].giorno).toBe('2026-12-14');expect(salva).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Conferma programmazione'}));await waitFor(()=>expect(salva).toHaveBeenCalledOnce());
  expect(salva.mock.calls[0][1]).toMatchObject({versioni:{'2026-12-14':0},richiesta:expect.any(String)});
 });
 it('assenza futura bloccante si vede nell’anteprima e non consente il salvataggio',async()=>{
  const {salva}=crea({verifica:async g=>({...await anteprima(g),problemi:[{giorno:'2026-12-14',tipo:'assenza',personaId:'mario',bloccante:true}]})});
  fireEvent.click(screen.getByRole('button',{name:'Copia questa settimana sulla prossima'}));await screen.findByRole('dialog');
  expect(screen.getByText('2026-12-14: persona assente o a riposo')).toBeInTheDocument();expect(screen.getByRole('button',{name:'Conferma programmazione'})).toBeDisabled();expect(salva).not.toHaveBeenCalled();
 });
 it('il doppio click non esegue due richieste mentre la prima è ancora pendente',async()=>{
  let completa:((r:unknown)=>void)|undefined;const {salva}=crea({salva:()=>new Promise(r=>{completa=r;})});
  fireEvent.click(screen.getByRole('button',{name:'Copia questa settimana sulla prossima'}));await screen.findByRole('dialog');
  const bottone=screen.getByRole('button',{name:'Conferma programmazione'});fireEvent.click(bottone);fireEvent.click(bottone);expect(salva).toHaveBeenCalledOnce();
  await act(async()=>completa?.({versioni:{'2026-12-14':1}}));
 });
 it('un errore conserva l’anteprima e lo stesso UUID per un ritentativo sicuro',async()=>{
  const fn=vi.fn().mockRejectedValueOnce(new Error('rete')).mockResolvedValueOnce({versioni:{'2026-12-14':1}});const {salva}=crea({salva:fn});
  fireEvent.click(screen.getByRole('button',{name:'Copia questa settimana sulla prossima'}));await screen.findByRole('dialog');fireEvent.click(screen.getByRole('button',{name:'Conferma programmazione'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Conferma programmazione'})).toBeEnabled());fireEvent.click(screen.getByRole('button',{name:'Conferma programmazione'}));
  await waitFor(()=>expect(salva).toHaveBeenCalledTimes(2));expect(salva.mock.calls[1][1]).toEqual(salva.mock.calls[0][1]);
 });
 it('annulla con la versione risultante e non con una scrittura forzata',async()=>{
  const {salva}=crea();fireEvent.click(screen.getByRole('button',{name:'Copia questa settimana sulla prossima'}));await screen.findByRole('dialog');fireEvent.click(screen.getByRole('button',{name:'Conferma programmazione'}));
  fireEvent.click(await screen.findByRole('button',{name:'Annulla ultima modifica'}));await waitFor(()=>expect(salva).toHaveBeenCalledTimes(2));
  expect(salva.mock.calls[1][0]).toEqual([{giorno:'2026-12-14',interventi:[],parziale:true}]);expect(salva.mock.calls[1][1]).toMatchObject({versioni:{'2026-12-14':3}});
 });
 it('lo spostamento da tastiera propone solo la persona selezionata e due giornate atomiche',async()=>{
  const {verifica,salva}=crea();fireEvent.keyDown(screen.getByRole('button',{name:'mario Demo: Milano, 2026-12-07 alle 08:00'}),{key:'ArrowRight',altKey:true});await screen.findByRole('dialog');
  const giornate=verifica.mock.calls[0][0];expect(giornate).toHaveLength(2);expect(giornate[0].interventi[0].persone).toEqual(['luca']);expect(giornate[1].interventi[0].persone).toEqual(['mario']);expect(salva).not.toHaveBeenCalled();
 });
 it('rifiuta lo spostamento se l’anteprima scopre una versione più nuova della settimana mostrata',async()=>{
  const {salva}=crea({verifica:async g=>({...await anteprima(g),versioni:{'2026-12-07':99,'2026-12-08':0}})});
  fireEvent.keyDown(screen.getByRole('button',{name:'mario Demo: Milano, 2026-12-07 alle 08:00'}),{key:'ArrowRight',altKey:true});await act(async()=>{});expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(salva).not.toHaveBeenCalled();
 });
 it('errori di lettura non diventano giornate vuote copiabili',()=>{
  stato.errore=true;crea();expect(screen.getByRole('alert')).toHaveTextContent('Non riesco a leggere tutte le giornate');expect(screen.getByRole('button',{name:'Copia questa settimana sulla prossima'})).toBeDisabled();
 });
 it('non promette un salvataggio batch quando il servizio non è ancora installato',()=>{
  crea({nelDatabase:false});expect(screen.getByRole('button',{name:'Copia questa settimana sulla prossima'})).toBeDisabled();
 });
 it('il fine settimana appare su scelta esplicita e solo allora entra nella copia settimanale',async()=>{
  stato.sabato=true;const {verifica}=crea();expect(screen.queryByRole('button',{name:'mario Demo: Cantiere sabato, 2026-12-12 alle 08:00'})).not.toBeInTheDocument();
  expect(screen.getByText('1 giorno preparato')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Mostra fine settimana'}));
  expect(screen.getByRole('button',{name:'mario Demo: Cantiere sabato, 2026-12-12 alle 08:00'})).toBeInTheDocument();expect(screen.getByText('2 giorni preparati')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Copia questa settimana sulla prossima'}));await screen.findByRole('dialog');
  expect(verifica.mock.calls[0][0].map(g=>g.giorno)).toEqual(['2026-12-14','2026-12-19']);
  expect(screen.getByText(/2026-12-19 · 1 interventi/)).toBeInTheDocument();
 });
 it('raggruppa la settimana per cantiere senza moltiplicare le attività per ogni persona assegnata',()=>{
  crea();fireEvent.change(screen.getByLabelText('Raggruppa settimana'),{target:{value:'cantieri'}});
  expect(screen.getByLabelText('Settimana per cantiere')).toBeInTheDocument();
  expect(screen.getAllByRole('button',{name:'C1: 2026-12-07, 1 attività'})).toHaveLength(1);
  expect(screen.getByText('mario Demo, luca Demo')).toBeInTheDocument();
 });
 it('nella griglia per cantiere il toggle weekend conserva i giorni e gli interventi del sabato',()=>{
  stato.sabato=true;crea();fireEvent.change(screen.getByLabelText('Raggruppa settimana'),{target:{value:'cantieri'}});fireEvent.click(screen.getByRole('button',{name:'Mostra fine settimana'}));
  expect(screen.getByRole('button',{name:'Altre attività: 2026-12-12, 1 attività'})).toBeInTheDocument();
 });
 it('duplica la settimana precedente soltanto dopo aver letto le fonti e confermato il riepilogo',async()=>{
  const {verifica,salva}=crea({verifica:async g=>{
   const a=await anteprima(g);
   if(g.some(x=>x.giorno==='2026-11-30'))a.precedenti!['2026-11-30']={giorno:'2026-11-30',interventi:[{id:'prec',tipo:'altro',orderId:null,codice:null,titolo:'Settimana prima',indirizzo:null,faseId:null,inizio:'08:00',fine:'10:00',persone:['mario'],capoId:null,mezzi:[],note:null}]};
   return a;
  }});
  fireEvent.click(screen.getByRole('button',{name:'Copia settimana precedente'}));await screen.findByRole('dialog');
  expect(verifica.mock.calls[0][0].map(g=>g.giorno)).toEqual(['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04']);
  expect(salva).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Conferma programmazione'}));await waitFor(()=>expect(salva).toHaveBeenCalledOnce());
  expect(salva.mock.calls[0][0][0]).toMatchObject({giorno:'2026-12-07',interventi:[expect.objectContaining({titolo:'Settimana prima'})]});
 });
 it('in sola lettura copia e spostamento sono disabilitati ma la navigazione resta disponibile',async()=>{
  stato.solaLettura=true;const {verifica,salva}=crea();expect(screen.getByRole('button',{name:'Copia settimana precedente'})).toBeDisabled();
  expect(screen.getByRole('button',{name:'Copia questa settimana sulla prossima'})).toBeDisabled();
  fireEvent.keyDown(screen.getByRole('button',{name:'mario Demo: Milano, 2026-12-07 alle 08:00'}),{key:'ArrowRight',altKey:true});await act(async()=>{});
  expect(verifica).not.toHaveBeenCalled();expect(salva).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'Mostra fine settimana'})).toBeEnabled();
 });
});

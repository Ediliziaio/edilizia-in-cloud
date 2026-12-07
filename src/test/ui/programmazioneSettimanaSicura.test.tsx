import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import VistaSettimana from "@/components/programmazione/VistaSettimana";
import VistaSettimanaCantieri from "@/components/programmazione/VistaSettimanaCantieri";
import type { Giornata, MezzoGiorno, PersonaGiorno } from "@/lib/programmazione/giornata";
import type { AnteprimaGiornate } from "@/lib/programmazione/salvataggi";
const stato=vi.hoisted(()=>({errore:false,sabato:false,solaLettura:false,caricamento:false,erroreMartedi:false,mezzi:[] as string[],rimosso:false,canViewOrders:true,quattro:false,note:"Note della giornata"}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canEditOrders:true,canViewOrders:stato.canViewOrders,isLoading:false,loadError:null,solaLettura:stato.solaLettura})}));
vi.mock("@/hooks/useProgrammazioneGiornata",()=>({useGiornatePreparate:(_c:string,giorni:string[])=>giorni.map(g=>{
 const intervento:Giornata["interventi"][number]={id:'i',tipo:'commessa',orderId:'c',codice:'C1',titolo:'Milano',indirizzo:null,faseId:null,inizio:'08:00',fine:'12:00',persone:['mario','luca'],capoId:'mario',mezzi:stato.mezzi,note:stato.note};
 const lavoro=stato.quattro?['Milano','Milano secondo','Milano terzo','Milano quarto'].map((titolo,n)=>({...intervento,id:n?`i-${n}`:'i',titolo})): [intervento];
 const giornata:Giornata|null=g==='2026-12-12'&&stato.sabato?{giorno:g,interventi:[{id:'sab',tipo:'altro',orderId:null,titolo:'Cantiere sabato',codice:null,indirizzo:null,faseId:null,capoId:null,note:null,persone:['mario'],mezzi:[],inizio:'08:00',fine:'10:00'}]}:g==='2026-12-07'?{giorno:g,interventi:stato.rimosso?[]:lavoro}:null;
 return {giorno:g,caricamento:stato.caricamento,errore:stato.errore||(stato.erroreMartedi&&g==='2026-12-08')?new Error('rete'):null,versione:g==='2026-12-07'?2:0,giornata};
})}));
vi.mock("@/components/programmazione/DettaglioInterventoSettimana",()=>({default:({intervento,giorno,onChiudi,onApriGiorno,onRipristinaFocus}:{onRipristinaFocus?:()=>void;intervento:Giornata["interventi"][number]|null;giorno:string;onChiudi:()=>void;onApriGiorno:(giorno:string)=>void})=>intervento?<aside aria-label="Dettaglio rapido"><p>{intervento.titolo}</p><p>{intervento.note}</p><button onClick={()=>{onChiudi();onRipristinaFocus?.();}}>Chiudi dettaglio</button><button onClick={()=>{onChiudi();onApriGiorno(giorno);}}>Apri giornata dal dettaglio</button></aside>:null}));
vi.mock("sonner",()=>({toast:{success:vi.fn(),error:vi.fn()}}));
const persona=(id:string):PersonaGiorno=>({id,nome:id,cognome:'Demo',colore:null,mansione:null,operaio:true,ruolo:'operaio',squadraId:null,previstoOrderId:null,assenza:null});
const anteprima=async(g:Giornata[]):Promise<AnteprimaGiornate>=>({versioni:Object.fromEntries(g.map(x=>[x.giorno,x.giorno==='2026-12-07'?2:0])),problemi:[],precedenti:Object.fromEntries(g.map(x=>[x.giorno,{giorno:x.giorno,interventi:[] as Giornata["interventi"],parziale:true}]))});
const crea=(opts:{verifica?:typeof anteprima;salva?:(g:Giornata[],o?:unknown)=>Promise<unknown>;nelDatabase?:boolean;gestisci?:boolean;mezzi?:MezzoGiorno[]}={})=>{
 const verifica=vi.fn(opts.verifica??anteprima);const salva=vi.fn(opts.salva??(async(g:Giornata[])=>({versioni:Object.fromEntries(g.map(x=>[x.giorno,3])),giaApplicata:false})));
 const apri=vi.fn();const props={companyId:"azienda",giorno:"2026-12-07",nelDatabase:opts.nelDatabase??true,persone:[persona("mario"),persona("luca")],mezzi:opts.mezzi,squadraDellaPersona:new Map(),onApriGiorno:apri,onSalvaGiorni:salva,onVerificaGiorni:verifica};const view=render(<VistaSettimana companyId="azienda" giorno="2026-12-07" nelDatabase={opts.nelDatabase??true} persone={[persona('mario'),persona('luca')]} mezzi={opts.mezzi} squadraDellaPersona={new Map()} onApriGiorno={apri} onSalvaGiorni={salva} onVerificaGiorni={verifica}/>);if(opts.gestisci!==false)fireEvent.click(screen.getByRole("button",{name:"Gestisci settimana"}));return{verifica,salva,apri,rerender:(change:Partial<typeof props>={})=>view.rerender(<VistaSettimana {...props} {...change}/>)};
};
beforeEach(()=>{stato.errore=false;stato.sabato=false;stato.solaLettura=false;stato.caricamento=false;stato.erroreMartedi=false;stato.mezzi=[];stato.rimosso=false;stato.canViewOrders=true;stato.quattro=false;stato.note="Note della giornata";vi.stubGlobal('ResizeObserver',class{observe(){}unobserve(){}disconnect(){}});});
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
  expect(screen.getAllByRole('group',{name:'C1: 2026-12-07, 1 attività'})).toHaveLength(1);
  expect(screen.getByText('mario Demo, luca Demo')).toBeInTheDocument();
 });
 it('nella griglia per cantiere il toggle weekend conserva i giorni e gli interventi del sabato',()=>{
  stato.sabato=true;crea();fireEvent.change(screen.getByLabelText('Raggruppa settimana'),{target:{value:'cantieri'}});fireEvent.click(screen.getByRole('button',{name:'Mostra fine settimana'}));
  expect(screen.getByRole('group',{name:'Altre attività: 2026-12-12, 1 attività'})).toBeInTheDocument();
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


describe("settimana: lavoro leggibile e strumenti progressivi",()=>{
 it("tiene le copie richiuse e non avvia verifiche soltanto aprendo i comandi",()=>{
  const {verifica,salva}=crea({gestisci:false});
  expect(screen.getByRole("button",{name:"Gestisci settimana"})).toHaveAttribute("aria-expanded","false");
  expect(screen.queryByRole("button",{name:"Copia settimana precedente"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Gestisci settimana"}));
  expect(screen.getByRole("button",{name:"Copia settimana precedente"})).toBeVisible();
  expect(verifica).not.toHaveBeenCalled();expect(salva).not.toHaveBeenCalled();
 });
 it("apre il dettaglio toccando un intervento e naviga solo con il comando esplicito",()=>{
  const {apri,verifica,salva}=crea({gestisci:false});
  fireEvent.click(screen.getByRole("button",{name:"mario Demo: Milano, 2026-12-07 alle 08:00"}));
  expect(screen.getByRole("complementary",{name:"Dettaglio rapido"})).toBeVisible();expect(apri).not.toHaveBeenCalled();expect(verifica).not.toHaveBeenCalled();expect(salva).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Apri giornata dal dettaglio"}));expect(apri).toHaveBeenCalledWith("2026-12-07");expect(screen.queryByRole("complementary",{name:"Dettaglio rapido"})).toBeNull();
 });
 it("contrassegna la colonna selezionata e mantiene un accesso da tastiera alla giornata",()=>{
  const {apri}=crea({gestisci:false});
  const header=screen.getByRole("button",{name:/lun 7 dic.*1 intervento/i});
  expect(header).toHaveAttribute("aria-pressed","true");fireEvent.click(header);expect(apri).toHaveBeenCalledWith("2026-12-07");
 });
 it("non mostra interventi precedenti o giorni vuoti mentre una lettura è fallita",()=>{
  stato.errore=true;crea({gestisci:false});
  expect(screen.queryByRole("button",{name:"mario Demo: Milano, 2026-12-07 alle 08:00"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Apri giornata"})).toBeNull();
  expect(screen.getByText("Programma da verificare")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Raggruppa settimana"),{target:{value:"cantieri"}});
  expect(screen.getByText(/La settimana non è ancora verificata/)).toBeVisible();
  expect(screen.queryByText("Nessun cantiere programmato nei giorni caricati.")).toBeNull();
 });
 it("distingue il caricamento da un giorno ancora da preparare",()=>{
  stato.caricamento=true;crea({gestisci:false});
  expect(screen.getAllByText("Caricamento…").length).toBeGreaterThan(0);
  expect(screen.queryByRole("button",{name:"Apri giornata"})).toBeNull();
  expect(screen.queryByRole("button",{name:"mario Demo: Milano, 2026-12-07 alle 08:00"})).toBeNull();
 });
});


it("Alt e freccia sposta nella settimana senza attivare la navigazione globale",async()=>{
 const globale=vi.fn();document.addEventListener("keydown",globale);
 try {
  const {verifica}=crea({gestisci:false});
  fireEvent.keyDown(screen.getByRole("button",{name:"mario Demo: Milano, 2026-12-07 alle 08:00"}),{key:"ArrowRight",altKey:true});
  await screen.findByRole("dialog");expect(verifica).toHaveBeenCalledOnce();expect(globale).not.toHaveBeenCalled();
 } finally {document.removeEventListener("keydown",globale);}
});


it("il lettore schermo distingue un giorno fallito da zero attività del cantiere",()=>{
 stato.erroreMartedi=true;crea({gestisci:false});
 fireEvent.change(screen.getByLabelText("Raggruppa settimana"),{target:{value:"cantieri"}});
 expect(screen.getByRole("group",{name:"C1: 2026-12-08, lettura non riuscita"})).toBeVisible();
 expect(screen.queryByRole("group",{name:"C1: 2026-12-08, 0 attività"})).toBeNull();
 expect(screen.getByRole("group",{name:"C1: 2026-12-07, 1 attività"})).toBeVisible();
});


it("il comando settimana controlla sempre un pannello esistente e inizialmente nascosto",()=>{
 crea({gestisci:false});const button=screen.getByRole("button",{name:"Gestisci settimana"});
 const id=button.getAttribute("aria-controls");expect(id).toBeTruthy();expect(document.getElementById(id!)?.hidden).toBe(true);
 fireEvent.click(button);expect(document.getElementById(id!)?.hidden).toBe(false);
});
it("due settimane montate hanno identificativi dei pannelli distinti",()=>{
 crea({gestisci:false});crea({gestisci:false});
 const ids=screen.getAllByRole("button",{name:"Gestisci settimana"}).map(b=>b.getAttribute("aria-controls"));
 expect(new Set(ids).size).toBe(2);expect(ids.every(id=>id&&document.getElementById(id))).toBe(true);
});


it("i mezzi assegnati sono leggibili per persona e per cantiere, senza mostrare ID sconosciuti",()=>{
 stato.mezzi=['furgone-noto','raw-id-riservato'];
 const {apri,verifica,salva}=crea({gestisci:false,mezzi:[{id:'furgone-noto',nome:'Furgone squadra posa',targa:null,orderId:null}]});
 const persona=screen.getByRole('button',{name:'mario Demo: Milano, 2026-12-07 alle 08:00'});
 expect(within(persona).getByText(/Furgone squadra posa, Mezzo non disponibile/)).toBeVisible();
 expect(screen.queryByText(/raw-id-riservato/)).toBeNull();
 fireEvent.change(screen.getByLabelText('Raggruppa settimana'),{target:{value:'cantieri'}});
 const cantiere=screen.getByRole('group',{name:'C1: 2026-12-07, 1 attività'});
 expect(within(cantiere).getByText(/Furgone squadra posa, Mezzo non disponibile/)).toBeVisible();
 expect(within(cantiere).getByText('mario Demo, luca Demo')).toBeVisible();
 expect(screen.queryByText(/raw-id-riservato/)).toBeNull();
 fireEvent.click(within(cantiere).getByRole('button',{name:'Dettagli Milano, 2026-12-07'}));expect(screen.getByRole('complementary',{name:'Dettaglio rapido'})).toBeVisible();expect(apri).not.toHaveBeenCalled();expect(verifica).not.toHaveBeenCalled();expect(salva).not.toHaveBeenCalled();
});
it.each(['errore','caricamento'] as const)("una lettura %s non espone mezzi da un programma precedente",statoLettura=>{
 stato.mezzi=['furgone-noto'];stato[statoLettura]=true;
 crea({gestisci:false,mezzi:[{id:'furgone-noto',nome:'Furgone del programma precedente',targa:null,orderId:null}]});
 expect(screen.queryByText(/Furgone del programma precedente/)).toBeNull();
 fireEvent.change(screen.getByLabelText('Raggruppa settimana'),{target:{value:'cantieri'}});
 expect(screen.queryByText(/Furgone del programma precedente/)).toBeNull();
});


describe("settimana: dettaglio sempre derivato dalla lettura corrente",()=>{
 it.each(['errore','caricamento','rimosso'] as const)("chiude il dettaglio su %s e non lo riapre alla lettura successiva",cambio=>{
  const {rerender}=crea({gestisci:false});
  fireEvent.click(screen.getByRole('button',{name:'mario Demo: Milano, 2026-12-07 alle 08:00'}));
  expect(screen.getByRole('complementary',{name:'Dettaglio rapido'})).toHaveTextContent('Note della giornata');
  stato[cambio]=true;rerender();expect(screen.queryByRole('complementary',{name:'Dettaglio rapido'})).toBeNull();
  stato[cambio]=false;rerender();expect(screen.queryByRole('complementary',{name:'Dettaglio rapido'})).toBeNull();
 });
 it('aggiorna le note dal nuovo snapshot verificato, senza conservare oggetti precedenti',()=>{
  const {rerender}=crea({gestisci:false});
  fireEvent.click(screen.getByRole('button',{name:'mario Demo: Milano, 2026-12-07 alle 08:00'}));
  stato.note='Note aggiornate dal collega';rerender();
  expect(screen.getByRole('complementary',{name:'Dettaglio rapido'})).toHaveTextContent('Note aggiornate dal collega');
  expect(screen.queryByText('Note della giornata')).toBeNull();
 });
 it('chiude immediatamente su revoca anche se un reader conserva un oggetto',()=>{
  const {rerender}=crea({gestisci:false});
  fireEvent.click(screen.getByRole('button',{name:'mario Demo: Milano, 2026-12-07 alle 08:00'}));
  stato.canViewOrders=false;rerender();expect(screen.queryByRole('complementary',{name:'Dettaglio rapido'})).toBeNull();
  stato.canViewOrders=true;rerender();expect(screen.queryByRole('complementary',{name:'Dettaglio rapido'})).toBeNull();
 });
 it.each(['giorno','companyId','nelDatabase'] as const)('chiude quando cambia ambito %s',campo=>{
  const {rerender}=crea({gestisci:false});
  fireEvent.click(screen.getByRole('button',{name:'mario Demo: Milano, 2026-12-07 alle 08:00'}));
  rerender(campo==='giorno'?{giorno:'2026-12-08'}:campo==='companyId'?{companyId:'altra-azienda'}:{nelDatabase:false});
  expect(screen.queryByRole('complementary',{name:'Dettaglio rapido'})).toBeNull();
 });
 it('chiude al cambio raggruppamento e al toggle del fine settimana',()=>{
  crea({gestisci:false});
  fireEvent.click(screen.getByRole('button',{name:'mario Demo: Milano, 2026-12-07 alle 08:00'}));
  fireEvent.change(screen.getByLabelText('Raggruppa settimana'),{target:{value:'cantieri'}});
  expect(screen.queryByRole('complementary',{name:'Dettaglio rapido'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Dettagli Milano, 2026-12-07'}));
  fireEvent.click(screen.getByRole('button',{name:'Mostra fine settimana'}));
  expect(screen.queryByRole('complementary',{name:'Dettaglio rapido'})).toBeNull();
 });
 it('in sola lettura apre il dettaglio senza avviare preflight o salvataggi',()=>{
  stato.solaLettura=true;const {verifica,salva,apri}=crea({gestisci:false});
  fireEvent.click(screen.getByRole('button',{name:'mario Demo: Milano, 2026-12-07 alle 08:00'}));
  expect(screen.getByRole('complementary',{name:'Dettaglio rapido'})).toBeVisible();
  expect(verifica).not.toHaveBeenCalled();expect(salva).not.toHaveBeenCalled();expect(apri).not.toHaveBeenCalled();
 });
});


it('il dettaglio conserva il riferimento al pulsante che lo ha aperto',()=>{
 crea({gestisci:false});const apritore=screen.getByRole('button',{name:'mario Demo: Milano, 2026-12-07 alle 08:00'});
 apritore.focus();fireEvent.click(apritore);
 const chiudi=screen.getByRole('button',{name:'Chiudi dettaglio'});chiudi.focus();fireEvent.click(chiudi);
 expect(apritore).toHaveFocus();expect(screen.queryByRole('complementary',{name:'Dettaglio rapido'})).toBeNull();
});
it('il cantiere isolato conserva la navigazione precedente senza callback del dettaglio',()=>{
 const apri=vi.fn();const giornata:Giornata={giorno:'2026-12-07',interventi:[{id:'altro',tipo:'altro',orderId:null,codice:null,titolo:'Intervento autonomo',indirizzo:null,faseId:null,inizio:null,fine:null,persone:[],mezzi:[],capoId:null,note:null}]};
 render(<VistaSettimanaCantieri settimana={[{giorno:giornata.giorno,giornata,caricamento:false}]} persone={[]} onApriGiorno={apri}/>);
 fireEvent.click(screen.getByRole('button',{name:'Dettagli Intervento autonomo, 2026-12-07'}));expect(apri).toHaveBeenCalledWith('2026-12-07');
 expect(document.querySelector('button button')).toBeNull();
});


it.each(['persone','cantieri'] as const)('espande inline e apre il quarto intervento per %s senza uscire dalla griglia',raggruppamento=>{
 stato.quattro=true;const {apri,verifica,salva}=crea({gestisci:false});
 if(raggruppamento==='cantieri')fireEvent.change(screen.getByLabelText('Raggruppa settimana'),{target:{value:'cantieri'}});
 const quarto=raggruppamento==='cantieri'?'Dettagli Milano quarto, 2026-12-07':'mario Demo: Milano quarto, 2026-12-07 alle 08:00';
 expect(screen.queryByRole('button',{name:quarto})).toBeNull();
 const ambito=raggruppamento==='cantieri'?'C1':'mario Demo';
 fireEvent.click(screen.getByRole('button',{name:`Mostra 1 altro intervento per ${ambito}, 2026-12-07`}));
 fireEvent.click(screen.getByRole('button',{name:quarto}));
 expect(screen.getByRole('complementary',{name:'Dettaglio rapido'})).toHaveTextContent('Milano quarto');
 expect(screen.getByRole('combobox',{name:'Raggruppa settimana'})).toHaveValue(raggruppamento);
 expect(apri).not.toHaveBeenCalled();expect(verifica).not.toHaveBeenCalled();expect(salva).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Chiudi dettaglio'}));
 fireEvent.click(screen.getByRole('button',{name:`Mostra meno interventi per ${ambito}, 2026-12-07`}));
 expect(screen.queryByRole('button',{name:quarto})).toBeNull();
});
it('il cambio ambito richiude le celle espanse',()=>{
 stato.quattro=true;const {rerender}=crea({gestisci:false});
 const quarto='mario Demo: Milano quarto, 2026-12-07 alle 08:00';
 fireEvent.click(screen.getByRole('button',{name:'Mostra 1 altro intervento per mario Demo, 2026-12-07'}));expect(screen.getByRole('button',{name:quarto})).toBeVisible();
 rerender({giorno:'2026-12-08'});expect(screen.queryByRole('button',{name:quarto})).toBeNull();
 rerender({giorno:'2026-12-07'});expect(screen.queryByRole('button',{name:quarto})).toBeNull();
});

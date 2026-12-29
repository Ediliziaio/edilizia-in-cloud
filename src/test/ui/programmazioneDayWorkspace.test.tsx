import { act, cleanup, render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { Giornata, Intervento, CommessaGiorno, PersonaGiorno, MezzoGiorno, MerceGiorno } from "@/lib/programmazione/giornata";
import type { ProntezzaCommessa } from "@/lib/operations/readiness";
const DAY="2026-12-04",C="d2000000-0000-4000-a000-000000000002",O="d2000000-0000-4000-a000-000000000020";
const mocks=vi.hoisted(()=>({ server:{} as Record<string,unknown>,vistaAzienda:"" as string,modalita:undefined as unknown,salvaModalita:vi.fn(),suggerimenti:[] as Intervento[],prepare:vi.fn(),created:vi.fn(),creationProps:vi.fn(),merce:[] as MerceGiorno[],company:"d2000000-0000-4000-a000-000000000002",hook:vi.fn(),rpc:vi.fn(),local:[] as Intervento[],registered:[] as Intervento[],loading:false,dayError:null as Error|null,serverError:null as Error|null,save:"salvato",version:1,readonly:false,publish:vi.fn(),map:vi.fn(),change:vi.fn(),undo:vi.fn(),search:vi.fn(),searchRows:[] as CommessaGiorno[],searchPages:null as Record<number,CommessaGiorno[]>|null,searchHasNext:false,searchFetching:false,searchPending:false,searchError:null as Error|null,people:[] as PersonaGiorno[],vehicles:[] as MezzoGiorno[],viewAs:null as string|null,authCompany:"d2000000-0000-4000-a000-000000000002",canViewOrders:true,permissionsLoading:false,nativeRows:null as Intervento[]|null,nativeVersion:1,nativeLoading:false,nativeError:null as Error|null,phaseLoading:false,phaseError:null as Error|null,printState:vi.fn(),clipboard:vi.fn(),canEditOperai:false,proposte:{} as Record<string,{n:number;commesse:string[]}>,giorniVuoti:[] as string[] }));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"admin"},effectiveCompany:{id:mocks.authCompany},viewAsUserId:mocks.viewAs,profile:{company_id:mocks.company}})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canEditOperai:mocks.canEditOperai,canViewOrders:mocks.canViewOrders,canViewTickets:true,canEditOrders:!mocks.readonly,solaLettura:mocks.readonly,isLoading:mocks.permissionsLoading})}));
vi.mock("@/hooks/useProntezzaOperativa",()=>({useProntezzaOperativa:(input:unknown)=>mocks.hook(input)}));
vi.mock("@/hooks/useOperai",()=>({oggiRoma:()=>"2026-12-04",useSalvaOperaio:()=>({mutateAsync:vi.fn(),isPending:false})}));
vi.mock("@/hooks/useProgrammazioneGiornata",()=>({
 useBozzaGiornata:(giorno:string)=>({config:mocks.vistaAzienda?{attiva:true,origine:"manuale",vista:mocks.vistaAzienda}:null,modalita:mocks.modalita,suggerimenti:mocks.suggerimenti,companyId:mocks.company,giornata:{giorno,interventi:mocks.local},persone:mocks.people,squadre:[] as unknown[],mezzi:mocks.vehicles,commesse:[] as unknown[],esterni:[] as unknown[],merce:mocks.merce,uscite:[] as unknown[],utenteDi:new Map(),capi:new Map(),caricamento:mocks.loading,errore:mocks.dayError,daBozza:true,conAbilitazioni:false,conCosti:false,nelDatabase:true,pubblicando:false,salvataggio:mocks.save,server:{esiste:true,stato:"bozza",versione:mocks.version,pubblicata_at:null as string | null,modificata_dopo:false,interventi:mocks.registered,utenti:{},...mocks.server},erroreServer:mocks.serverError,cambia:mocks.change,annulla:mocks.undo,rifai:vi.fn(),puoAnnullare:false,puoRifare:false,ricarica:vi.fn(),ricominciaDallaProposta:vi.fn(),pubblica:mocks.publish,leggiGiorno:vi.fn(),verificaAltriGiorni:vi.fn(),salvaAltriGiorni:vi.fn()}),
 useProposteGiorni:()=>({data:mocks.proposte}),useGiornatePreparate:(_c:string,date:string[])=>date.map(giorno=>({giorno,giornata:mocks.giorniVuoti.includes(giorno)?null:{giorno,interventi:mocks.nativeRows??mocks.registered},caricamento:mocks.nativeLoading,errore:mocks.nativeError,versione:mocks.nativeVersion})),useCercaCommesse:(text:string,options:{pagina?:number})=>{mocks.search(text,options);const page=options.pagina??0;return{data:mocks.searchPages ? mocks.searchPages[page]??[] : mocks.searchRows,hasNext:mocks.searchPages ? !!mocks.searchPages[page+1] : mocks.searchHasNext,isFetching:mocks.searchFetching,isPending:mocks.searchPending,error:mocks.searchError};},useFasiCommesse:()=>({data:[] as unknown[],error:mocks.phaseError,isFetching:mocks.phaseLoading}),useFasiAssistenze:()=>({data:[] as unknown[],isError:false,error:null as Error | null,isFetching:false,refetch:vi.fn()}),useMeteoPunti:()=>new Map(),usePuntiCommesse:()=>({data:new Map()}),leggiBozza:():null=>null,chiaveMeteo:()=>"",conflittoDiVersione:()=>false,
}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:mocks.rpc,from:()=>{const q:Record<string,unknown>={};for(const k of ["select","eq","neq","is","in","gte","lte","order","limit","or","range"])q[k]=()=>q;q.then=(ok:(x:unknown)=>unknown)=>Promise.resolve({data:[],error:null}).then(ok);return q;}}}));
vi.mock("@/components/programmazione/ImpostazioniProgrammazione",()=>({ImpostazioniProgrammazione:():null=>null}));
vi.mock("@/components/programmazione/VistaMappa",()=>({default:(p:{giornata:Giornata})=>{mocks.map(p);return <section aria-label="Mappa verificata">{p.giornata.interventi.map(i=><p key={i.id}>{i.titolo}</p>)}</section>;}}));
vi.mock("@/components/programmazione/VistaPersone",()=>({default:():null=>null}));
vi.mock("@/components/programmazione/VistaGiorno",()=>({default:():null=>null}));
vi.mock("@/components/programmazione/ProgrammazionePeriodo",()=>({default:():null=>null}));
vi.mock("@/components/programmazione/CruscottoProgrammazione",()=>({default:():null=>null}));
vi.mock("@/components/programmazione/VistaCantieriAperti",()=>({default:():null=>null}));
vi.mock("@/components/programmazione/NuovaCommessaVeloce",()=>({NuovaCommessaVeloce:(p:{onFatto:(c:CommessaGiorno,e:unknown)=>void})=>{mocks.creationProps(p);return <button onClick={()=>{mocks.created();p.onFatto({id:"nuova",codice:"NEW",cliente:"Nuovo cantiere creato",descrizione:null,indirizzo:null,inizio:null,dal:DAY,al:null,avanzamento:null},{orderId:"nuova",giaCreata:false});}}>Salva nuovo cantiere nativo</button>;}}));
vi.mock("@/components/programmazione/NuovoInterventoLibero",()=>({NuovoInterventoLibero:(p:{testo:string;onAggiungi:(t:string,title:string,x:unknown)=>void})=><><input readOnly aria-label="Titolo attività nel modulo" value={p.testo}/><button onClick={()=>p.onAggiungi("commissione","Consegna materiale",{inizio:"09:00"})}>Aggiungi attività dimostrativa</button></>}));
vi.mock("@/components/programmazione/DettaglioIntervento",()=>({DettaglioIntervento:()=><section role="dialog" aria-label="Scheda intervento completa"/>}));
vi.mock("@/components/programmazione/SalvaComeSquadra",()=>({default:():null=>null}));
vi.mock("@/components/programmazione/RiepiloghiProgrammazione",()=>({RiepilogoCommessa:():null=>null,RiepilogoFase:():null=>null}));
vi.mock("@/components/programmazione/DialoghiProgrammazione",async()=>{const real=await vi.importActual<typeof import("@/components/programmazione/DialoghiProgrammazione")>("@/components/programmazione/DialoghiProgrammazione");return{FoglioStampa:(props:unknown)=>{mocks.printState(props);return <div data-testid="foglio-stampa-verificato" hidden/>;},RiepilogoGiornata:real.RiepilogoGiornata,MessaggiSenzaApp:real.MessaggiSenzaApp,PortaADomani:():null=>null,RiempiBuchi:():null=>null};});
vi.mock("@/components/programmazione/PreparaIntervento",async()=>{const real=await vi.importActual<typeof import("@/components/programmazione/PreparaIntervento")>("@/components/programmazione/PreparaIntervento");return{...real,default:(p:React.ComponentProps<typeof real.default>)=>{mocks.prepare(p);return <real.default {...p}/>;}};});
import ProgrammazioneGiornata from "@/components/programmazione/ProgrammazioneGiornata";
let client:QueryClient;
function intervention(title="Cantiere locale"):Intervento{return{id:"i",tipo:"commessa",orderId:O,codice:"DEMO",titolo:title,indirizzo:null,faseId:null,inizio:null,fine:null,persone:[],capoId:null,mezzi:[],note:null};}
function snapshot(){return{companyId:mocks.company,giorno:DAY,versione:mocks.version,stato:"bozza",modificataDopo:false,interventi:[intervention("Solo snapshot autorizzato")]};}
function readiness():ProntezzaCommessa{return{companyId:mocks.company,orderId:O,giorno:DAY,stato:"dati_insufficienti",ruleVersion:"operations-readiness-v1",evaluatedAt:null,completa:false,fonti:{programma:{stato:"ready",updatedAt:null},risorse:{stato:"unknown",updatedAt:null},materiali:{stato:"unknown",updatedAt:null},sicurezza:{stato:"unknown",updatedAt:null},prerequisiti:{stato:"unknown",updatedAt:null}},motivi:[]};}
function Shell({view="cantieri"}:{view?:string}){return <QueryClientProvider client={client}><MemoryRouter initialEntries={[`/azienda/ordini?tab=programmazione&giorno=${DAY}&vista_programmazione=${view}`]}><ProgrammazioneGiornata/></MemoryRouter></QueryClientProvider>;}
beforeEach(()=>{mocks.server={};mocks.modalita=undefined;mocks.suggerimenti=[];mocks.salvaModalita.mockReset();mocks.vistaAzienda="";mocks.canEditOperai=false;mocks.proposte={};mocks.giorniVuoti=[];mocks.prepare.mockReset();mocks.created.mockReset();mocks.creationProps.mockReset();mocks.merce=[];mocks.viewAs=null;mocks.authCompany=C;mocks.canViewOrders=true;mocks.permissionsLoading=false;mocks.nativeRows=null;mocks.nativeVersion=1;mocks.nativeLoading=false;mocks.nativeError=null;mocks.phaseLoading=false;mocks.phaseError=null;mocks.printState.mockReset();mocks.clipboard.mockReset();mocks.clipboard.mockResolvedValue(undefined);Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:mocks.clipboard}});HTMLElement.prototype.scrollIntoView=vi.fn();localStorage.clear();sessionStorage.clear();mocks.company=C;mocks.local=[intervention()];mocks.registered=mocks.local;mocks.loading=false;mocks.dayError=null;mocks.serverError=null;mocks.save="salvato";mocks.version=1;mocks.readonly=false;mocks.change.mockReset();mocks.undo.mockReset();mocks.search.mockReset();mocks.searchRows=[];mocks.searchPages=null;mocks.searchHasNext=false;mocks.searchFetching=false;mocks.searchPending=false;mocks.searchError=null;mocks.people=[];mocks.vehicles=[];mocks.map.mockReset();mocks.publish.mockReset();mocks.hook.mockReset();mocks.hook.mockImplementation(()=>({byOrder:{[O]:readiness()},programmaConfermato:snapshot(),orderIdsConfermati:[O],ordiniConfermati:{[O]:{codice:"DEMO",descrizione:"Titolo attuale autorizzato"}},isPending:false,error:null,refetch:vi.fn().mockResolvedValue(null)}));client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0},mutations:{retry:false}}});});
afterEach(async()=>{cleanup();client.clear();vi.restoreAllMocks();await act(async()=>{await new Promise<void>(resolve=>setTimeout(resolve,0));});});

const cantiere:CommessaGiorno={id:O,codice:"DEMO",cliente:"Cantiere di prova con un titolo leggibile per intero",descrizione:null,indirizzo:"Via dimostrativa",inizio:null,dal:DAY,al:null,avanzamento:0};
function ultimaModifica(base:Giornata):Giornata { const fn=mocks.change.mock.calls.at(-1)?.[0] as (g:Giornata)=>Giornata; expect(fn).toBeTypeOf("function");return fn(base); }
async function prepara(nome:string){fireEvent.keyDown(screen.getByRole("button",{name:/^Prepara/}),{key:"Enter"});fireEvent.click(await screen.findByRole("menuitem",{name:nome}));}
function confermaAggiunta(){fireEvent.click(within(screen.getByRole("form",{name:"Prepara intervento"})).getByRole("button",{name:"Aggiungi alla giornata"}));}
describe("Workspace giornata: cantieri e risorse senza duplicare il planner",()=>{
 it("mantiene risorse a sinistra e un solo punto di aggiunta anche con giornata vuota",()=>{
  mocks.local=[];mocks.registered=mocks.local;render(<Shell/>);
  expect(screen.getByRole("heading",{name:"Persone e mezzi"})).toBeVisible();
  expect(screen.getByRole("region",{name:"Lavagna del giorno"})).toBeVisible();
  expect(screen.getAllByRole("button",{name:"Aggiungi alla giornata"})).toHaveLength(1);
  expect(screen.getByRole("button",{name:"Aggiungi alla giornata"})).toBeEnabled();
  expect(screen.queryByRole("button",{name:"Nuovo intervento"})).toBeNull();
  expect(mocks.search.mock.calls.every(([,o])=>o.enabled===false)).toBe(true);
 });
 it("sceglie una commessa esistente dal catalogo e la inserisce nella giornata corrente",async()=>{
  mocks.searchRows=[cantiere];render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));
  const choice=await screen.findByRole("button",{name:/Cantiere di prova.*aggiungi un altro intervento/i});fireEvent.click(choice);
  expect(mocks.change).not.toHaveBeenCalled();confermaAggiunta();
  const next=ultimaModifica({giorno:DAY,interventi:mocks.local});
  expect(next.giorno).toBe(DAY);expect(next.interventi).toHaveLength(2);expect(next.interventi[1]).toMatchObject({orderId:O,titolo:cantiere.cliente});
  expect(next.interventi[1].id).not.toBe(next.interventi[0].id);expect(mocks.rpc).not.toHaveBeenCalled();
  expect(screen.queryByRole("textbox",{name:"Cerca cantiere da programmare"})).toBeNull();
 });
 it("la creazione di un nuovo cantiere riusa il modulo nativo e poi aggiunge l'intervento",async()=>{
  render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));
  fireEvent.click(await screen.findByRole("button",{name:/Crea un nuovo cantiere/}));fireEvent.click(screen.getByRole("button",{name:"Salva nuovo cantiere nativo"}));
  expect(mocks.change).not.toHaveBeenCalled();confermaAggiunta();
  expect(ultimaModifica({giorno:DAY,interventi:[]}).interventi[0]).toMatchObject({orderId:"nuova",titolo:"Nuovo cantiere creato"});
  expect(mocks.rpc).not.toHaveBeenCalled();
 });
 it("un intervento libero generico resta raggiungibile dallo stesso catalogo",()=>{
  render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));
  fireEvent.click(screen.getByRole("button",{name:"Altre attività"}));
  fireEvent.click(screen.getByRole("button",{name:"Attività libera"}));
  fireEvent.click(screen.getByRole("button",{name:"Aggiungi attività dimostrativa"}));
  expect(mocks.change).not.toHaveBeenCalled();confermaAggiunta();
  expect(ultimaModifica({giorno:DAY,interventi:[]}).interventi[0]).toMatchObject({tipo:"commissione",orderId:null,titolo:"Consegna materiale",inizio:"09:00"});
  expect(mocks.search.mock.calls.at(-1)?.[1]).toMatchObject({enabled:false});
 });
 it("sola lettura blocca aggiunte, pubblicazione e scorciatoie di modifica",()=>{
  mocks.readonly=true;render(<Shell/>);
  expect(screen.getByRole("button",{name:"Aggiungi alla giornata"})).toBeDisabled();expect(screen.getByRole("button",{name:"Pubblica"})).toBeDisabled();
  fireEvent.keyDown(window,{key:"n"});fireEvent.keyDown(window,{key:"z",ctrlKey:true});
  expect(screen.queryByRole("button",{name:"Aggiungi attività dimostrativa"})).toBeNull();expect(mocks.change).not.toHaveBeenCalled();expect(mocks.undo).not.toHaveBeenCalled();
 });
 it("revocare il permesso chiude un catalogo aperto e non lascia aggiungere il risultato",async()=>{
  mocks.searchRows=[cantiere];const app=render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));await screen.findByRole("textbox",{name:"Cerca cantiere da programmare"});
  mocks.readonly=true;app.rerender(<Shell/>);
  expect(screen.queryByRole("textbox",{name:"Cerca cantiere da programmare"})).toBeNull();expect(mocks.change).not.toHaveBeenCalled();
 });
 it("anche senza la personalizzazione ci sono le stesse quattro voci, e Settimana si apre",()=>{
  render(<Shell view="settimana"/>);const nav=within(screen.getByRole("navigation",{name:"Viste della programmazione"}));
  expect(nav.getByRole("button",{name:"Settimana"})).toHaveAttribute("aria-pressed","true");for(const nome of ["Giorno","Mese","Incarichi"])expect(nav.getByRole("button",{name:nome})).toBeVisible();
 });
 it("il titolo dell'intervento è completo e apre un controllo accessibile da tastiera",()=>{
  mocks.local=[intervention(cantiere.cliente!)];mocks.registered=mocks.local;render(<Shell/>);
  const title=screen.getByRole("button",{name:`Apri intervento ${cantiere.cliente}`});expect(title).toBeVisible();expect(title).not.toHaveClass("truncate");
 });
});

it.each(["persona","mezzo"])("assegna %s da tastiera senza obbligare al trascinamento",kind=>{
 mocks.people=[{id:"p",nome:"Luca",cognome:"Test",colore:null,mansione:null,operaio:true,ruolo:"operaio",squadraId:null,previstoOrderId:null,assenza:null}];
 mocks.vehicles=[{id:"m",nome:"Furgone prova",targa:null,orderId:null}];render(<Shell/>);
 if(kind==="mezzo")fireEvent.click(screen.getByRole("button",{name:"Mezzi"}));
 const resource=screen.getByRole("button",{name:kind==="persona"?/Luca Test/:/Furgone prova/});
 fireEvent.keyDown(resource,{key:"Enter"});fireEvent.click(screen.getByRole("button",{name:"Assegna qui la risorsa selezionata"}));
 const next=ultimaModifica({giorno:DAY,interventi:mocks.local});
 expect(kind==="persona"?next.interventi[0].persone:next.interventi[0].mezzi).toEqual([kind==="persona"?"p":"m"]);
 expect(mocks.publish).not.toHaveBeenCalled();expect(mocks.rpc).not.toHaveBeenCalled();
});
it("cambiare giornata chiude il catalogo e scarta la ricerca precedente",async()=>{
 mocks.searchRows=[cantiere];render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));
 fireEvent.change(await screen.findByRole("textbox",{name:"Cerca cantiere da programmare"}),{target:{value:"Cantiere precedente"}});
 fireEvent.click(screen.getByRole("button",{name:"Giorno dopo"}));
 expect(screen.getByLabelText("Scegli il giorno")).toHaveValue("2026-12-05");expect(screen.queryByRole("textbox",{name:"Cerca cantiere da programmare"})).toBeNull();
 expect(mocks.change).not.toHaveBeenCalled();
});


it("N apre lo stesso catalogo senza duplicare i comandi di aggiunta",()=>{
 render(<Shell/>);fireEvent.keyDown(window,{key:"n"});
 expect(screen.getByRole("textbox",{name:"Cerca cantiere da programmare"})).toBeVisible();
 expect(screen.getAllByRole("button",{name:"Aggiungi alla giornata"})).toHaveLength(1);
 expect(mocks.change).not.toHaveBeenCalled();expect(mocks.publish).not.toHaveBeenCalled();
});
it("un solo «Da controllare» raccoglie i problemi, e i comandi stanno in «Prepara la giornata»",async()=>{
 mocks.people=[{id:"p",nome:"Luca",cognome:"Test",colore:null,mansione:null,operaio:true,ruolo:"operaio",squadraId:null,previstoOrderId:null,assenza:"Ferie"}];
 mocks.local=[{...intervention(),persone:["p"]}];mocks.registered=mocks.local;render(<Shell/>);
 expect(screen.getByText("Luca è ferie")).toBeVisible();
 const controlli=screen.getByRole("button",{name:/^Da controllare/});expect(controlli).toHaveAttribute("aria-expanded","false");
 fireEvent.click(controlli);expect(controlli).toHaveAttribute("aria-expanded","true");
 expect(screen.getByText(/Fermano la pubblicazione/)).toBeVisible();
 fireEvent.keyDown(screen.getByRole("button",{name:/^Prepara/}),{key:"Enter"});expect(await screen.findByRole("menuitem",{name:"Riempi i buchi"})).toBeVisible();
 expect(mocks.change).not.toHaveBeenCalled();expect(mocks.publish).not.toHaveBeenCalled();
});
it("la nota resta visibile sulla carta e «Dettagli» apre la scheda completa senza assegnare la risorsa scelta",()=>{
 mocks.local=[{...intervention(),note:"Nota operativa secondaria"}];mocks.registered=mocks.local;
 mocks.people=[{id:"p",nome:"Luca",cognome:"Test",colore:null,mansione:null,operaio:true,ruolo:"operaio",squadraId:null,previstoOrderId:null,assenza:null}];render(<Shell/>);
 expect(screen.getByDisplayValue("Nota operativa secondaria")).toBeVisible();
 fireEvent.keyDown(screen.getAllByRole("button",{name:/Luca Test/}).at(-1)!,{key:"Enter"});
 fireEvent.click(screen.getByRole("button",{name:"Dettagli Cantiere locale"}));
 const scheda=screen.getByRole("dialog",{name:"Cantiere locale"});expect(within(scheda).getByText("Nota operativa secondaria")).toBeVisible();expect(mocks.change).not.toHaveBeenCalled();
 fireEvent.click(within(scheda).getByRole("button",{name:"Modifica intervento"}));
 expect(screen.getByRole("dialog",{name:"Scheda intervento completa"})).toBeVisible();expect(mocks.change).not.toHaveBeenCalled();
});
it("in sola lettura i dettagli restano consultabili e gli strumenti non modificano il piano",async()=>{
 mocks.readonly=true;mocks.local=[{...intervention(),note:"Nota consultabile"}];mocks.registered=mocks.local;render(<Shell/>);
 expect(screen.getByDisplayValue("Nota consultabile")).toBeDisabled();
 fireEvent.click(screen.getByRole("button",{name:"Dettagli Cantiere locale"}));const scheda=screen.getByRole("dialog",{name:"Cantiere locale"});
 expect(within(scheda).getByText("Nota consultabile")).toBeVisible();expect(within(scheda).queryByRole("button",{name:"Modifica intervento"})).toBeNull();fireEvent.keyDown(scheda,{key:"Escape"});
 expect(screen.getByRole("button",{name:"Annulla (Ctrl+Z)"})).toBeDisabled();
 fireEvent.keyDown(screen.getByRole("button",{name:/^Prepara/}),{key:"Enter"});expect(await screen.findByRole("menuitem",{name:"Riempi i buchi"})).toHaveAttribute("aria-disabled","true");
 expect(mocks.change).not.toHaveBeenCalled();expect(mocks.publish).not.toHaveBeenCalled();
});

describe("Riepilogo autorizzato della giornata",()=>{
 function apri(){fireEvent.click(screen.getByRole("button",{name:"Riepilogo e messaggio"}));}
 it("copia il programma nativo confermato ed esclude risorse non assegnate e dati economici",async()=>{
  mocks.people=[{id:"p",nome:"Luca",cognome:"Test",colore:null,mansione:null,operaio:true,ruolo:"operaio",squadraId:null,previstoOrderId:null,assenza:null,costoOrario:9876},{id:"privato",nome:"Persona",cognome:"Non assegnata",colore:null,mansione:null,operaio:true,ruolo:"operaio",squadraId:null,previstoOrderId:null,assenza:null}];
  mocks.nativeRows=[{...intervention("Cantiere nativo confermato"),persone:["p"],note:"Nota nativa verificata",inizio:"08:00",fine:"10:00"}];
  render(<Shell/>);apri();
  const dialog=screen.getByRole("dialog",{name:"Riepilogo da condividere"});
  expect(within(dialog).getByText("Cantiere nativo confermato")).toBeVisible();
  expect(within(dialog).queryByText("Cantiere locale")).toBeNull();expect(screen.getByTestId("foglio-stampa-verificato")).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button",{name:"Copia tutto"}));
  await act(async()=>{});
  const text=mocks.clipboard.mock.calls[0]?.[0] as string;
  expect(text).toContain(DAY);expect(text).toContain("08:00–10:00");expect(text).toContain("Nota nativa verificata");expect(text).toContain("Luca Test");
  expect(text).not.toContain("Non assegnata");expect(text).not.toContain("9876");expect(mocks.change).not.toHaveBeenCalled();expect(mocks.publish).not.toHaveBeenCalled();
 });
 it.each(["lettura","errore","versione","fonti"])("non esporta uno snapshot durante %s non confermato",kind=>{
  if(kind==="lettura")mocks.nativeLoading=true;
  if(kind==="errore")mocks.nativeError=new Error("Fonte negata");
  if(kind==="versione")mocks.nativeVersion=2;
  if(kind==="fonti")mocks.phaseLoading=true;
  render(<Shell/>);apri();
  expect(screen.getByRole("dialog",{name:"Riepilogo della giornata"})).toBeVisible();
  expect(screen.queryByRole("button",{name:"Copia tutto"})).toBeNull();expect(screen.queryByRole("button",{name:"Scarica TXT"})).toBeNull();expect(mocks.clipboard).not.toHaveBeenCalled();expect(screen.queryByTestId("foglio-stampa-verificato")).toBeNull();
 });
 it.each(["giorno","view-as","azienda","revoca"])("chiude il riepilogo al cambio di %s senza mantenere un testo copiabile",kind=>{
  const app=render(<Shell/>);apri();expect(screen.getByRole("button",{name:"Copia tutto"})).toBeVisible();
  if(kind==="giorno")fireEvent.change(screen.getByLabelText("Scegli il giorno"),{target:{value:"2026-12-05"}});
  else{
   if(kind==="view-as")mocks.viewAs="attore-diverso";
   if(kind==="azienda"){mocks.company="azienda-diversa";mocks.authCompany="azienda-diversa";}
   if(kind==="revoca")mocks.canViewOrders=false;
   app.rerender(<Shell/>);
  }
  expect(screen.queryByRole("button",{name:"Copia tutto"})).toBeNull();expect(screen.queryByRole("dialog",{name:"Riepilogo da condividere"})).toBeNull();expect(mocks.clipboard).not.toHaveBeenCalled();expect(screen.queryByTestId("foglio-stampa-verificato")).toBeNull();
 });
 it("consente riepilogo e stampa in sola lettura senza rendere modificabile la giornata",()=>{
  mocks.readonly=true;const print=vi.spyOn(window,"print").mockImplementation(()=>{});render(<Shell/>);apri();
  expect(screen.getByRole("button",{name:"Copia tutto"})).toBeEnabled();
  fireEvent.click(screen.getByRole("button",{name:"Stampa / PDF"}));expect(print).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button",{name:"Pubblica",hidden:true})).toBeDisabled();expect(mocks.change).not.toHaveBeenCalled();expect(mocks.publish).not.toHaveBeenCalled();
 });
 it("indica fonti incomplete invece di dichiarare che non ci sono cose da fare",()=>{
  mocks.phaseError=new Error("Lavorazioni non disponibili");render(<Shell/>);apri();
  expect(screen.getByRole("dialog",{name:"Riepilogo da condividere"})).toHaveTextContent("Cose da fare da verificare");
 });
 it("prepara i messaggi individuali senza link WhatsApp o invii",()=>{
  mocks.people=[{id:"p",nome:"Luca",cognome:"Test",telefono:"390000000000",haApp:true,colore:null,mansione:null,operaio:true,ruolo:"operaio",squadraId:null,previstoOrderId:null,assenza:null}];mocks.nativeRows=[{...intervention(),persone:["p"],note:"Nota del programma"}];
  render(<Shell/>);apri();fireEvent.click(screen.getByRole("button",{name:"Un messaggio a ciascuno"}));
  const dialog=screen.getByRole("dialog",{name:"Il programma da mandare"});expect(dialog).toHaveTextContent("Nota del programma");expect(within(dialog).queryByRole("link",{name:"WhatsApp"})).toBeNull();
  expect(mocks.rpc).not.toHaveBeenCalled();expect(mocks.publish).not.toHaveBeenCalled();
 });
});

it("il catalogo separa la ricerca cantieri dal titolo delle altre attività",()=>{
 render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));
 fireEvent.change(screen.getByRole("textbox",{name:"Cerca cantiere da programmare"}),{target:{value:"Cantiere da cercare"}});
 fireEvent.click(screen.getByRole("button",{name:"Altre attività"}));
 expect(screen.queryByRole("textbox",{name:"Cerca cantiere da programmare"})).toBeNull();
 const title=screen.getByRole("textbox",{name:"Descrivi l’attività"});expect(title).toHaveValue("");
 fireEvent.change(title,{target:{value:"Ritiro protezioni"}});
 fireEvent.click(screen.getByRole("button",{name:"Ritiro in magazzino"}));
 expect(screen.getByRole("textbox",{name:"Titolo attività nel modulo"})).toHaveValue("Ritiro protezioni");
 expect(mocks.search.mock.calls.at(-1)?.[1]).toMatchObject({enabled:false});expect(mocks.change).not.toHaveBeenCalled();expect(mocks.rpc).not.toHaveBeenCalled();
});
it("chiudere il catalogo azzera descrizione e scelta senza inserire attività",()=>{
 render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));
 fireEvent.click(screen.getByRole("button",{name:"Altre attività"}));
 fireEvent.change(screen.getByRole("textbox",{name:"Descrivi l’attività"}),{target:{value:"Da non conservare"}});
 fireEvent.click(screen.getByRole("button",{name:"Chiudi aggiunta alla giornata"}));
 fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));
 expect(screen.getByRole("button",{name:"Cantieri"})).toHaveAttribute("aria-pressed","true");
 expect(screen.getByRole("textbox",{name:"Cerca cantiere da programmare"})).toHaveValue("");
 fireEvent.click(screen.getByRole("button",{name:"Altre attività"}));
 expect(screen.getByRole("textbox",{name:"Descrivi l’attività"})).toHaveValue("");expect(mocks.change).not.toHaveBeenCalled();
});


it("sceglie orari persone e mezzi prima di aggiungere una commessa una sola volta",()=>{
 mocks.searchRows=[cantiere];mocks.people=[{id:"p",nome:"Luca",cognome:"Test",colore:null,mansione:null,operaio:true,ruolo:"operaio",squadraId:null,previstoOrderId:null,assenza:null}];mocks.vehicles=[{id:"m",nome:"Furgone prova",targa:null,orderId:null}];
 render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:/Cantiere di prova.*aggiungi un altro intervento/i}));
 const form=screen.getByRole("form",{name:"Prepara intervento"});
 fireEvent.change(within(form).getByLabelText("Inizio"),{target:{value:"08:30"}});fireEvent.change(within(form).getByLabelText("Fine"),{target:{value:"10:45"}});
 fireEvent.click(within(form).getByRole("checkbox",{name:/Luca Test/}));fireEvent.click(within(form).getByRole("checkbox",{name:"Furgone prova"}));
 expect(mocks.change).not.toHaveBeenCalled();const callback=mocks.prepare.mock.calls.at(-1)![0].onConferma;
 confermaAggiunta();expect(mocks.change).toHaveBeenCalledTimes(1);
 expect(ultimaModifica({giorno:DAY,interventi:[]}).interventi[0]).toMatchObject({orderId:O,inizio:"08:30",fine:"10:45",persone:["p"],mezzi:["m"]});
 act(()=>callback({inizio:null,fine:null,persone:[],mezzi:[],capoId:null,momento:null}));expect(mocks.change).toHaveBeenCalledTimes(1);expect(mocks.publish).not.toHaveBeenCalled();
});
it("il ritiro diretto prepara risorse senza perdere commessa indirizzo e note",()=>{
 mocks.merce=[{id:"merce",numero:"M1",orderId:O,fornitore:"Fornitore prova",giorno:DAY,magazzino:"Deposito",magazzinoIndirizzo:"Via deposito",indirizzo:null}];
 render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:"Altre attività"}));
 fireEvent.click(screen.getByRole("button",{name:/Fornitore prova · M1/}));expect(mocks.change).not.toHaveBeenCalled();confermaAggiunta();
 expect(ultimaModifica({giorno:DAY,interventi:[]}).interventi[0]).toMatchObject({tipo:"commissione",orderId:O,codice:"M1",indirizzo:"Via deposito",note:"In magazzino Deposito"});
});
it("annullare la programmazione dopo creazione non ricrea o aggiunge la commessa",()=>{
 render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:"Crea un nuovo cantiere"}));fireEvent.click(screen.getByRole("button",{name:"Salva nuovo cantiere nativo"}));
 expect(screen.getByText(/Cantiere creato\. Ora prepara/)).toBeVisible();expect(mocks.created).toHaveBeenCalledTimes(1);expect(mocks.change).not.toHaveBeenCalled();
 fireEvent.click(within(screen.getByRole("form",{name:"Prepara intervento"})).getByRole("button",{name:"Torna alla scelta"}));
 expect(screen.getByRole("textbox",{name:"Cerca cantiere da programmare"})).toBeVisible();expect(screen.queryByRole("button",{name:"Salva nuovo cantiere nativo"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Chiudi aggiunta alla giornata"}));expect(mocks.created).toHaveBeenCalledTimes(1);expect(mocks.change).not.toHaveBeenCalled();
});
it.each(["giorno","view-as","azienda","revoca"])("una preparazione precedente non conferma dopo cambio %s",kind=>{
 mocks.searchRows=[cantiere];const app=render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:/Cantiere di prova.*aggiungi un altro intervento/i}));
 const callback=mocks.prepare.mock.calls.at(-1)![0].onConferma;
 if(kind==="giorno")fireEvent.change(screen.getByLabelText("Scegli il giorno"),{target:{value:"2026-12-05"}});
 else{if(kind==="view-as")mocks.viewAs="nuovo-attore";if(kind==="azienda"){mocks.company="altra";mocks.authCompany="altra";}if(kind==="revoca")mocks.readonly=true;app.rerender(<Shell/>);}
 expect(screen.queryByRole("form",{name:"Prepara intervento"})).toBeNull();act(()=>callback({inizio:null,fine:null,persone:[],mezzi:[],capoId:null,momento:null}));expect(mocks.change).not.toHaveBeenCalled();
});
it("una risorsa rimossa non passa alla conferma tramite una callback vecchia",()=>{
 mocks.searchRows=[cantiere];mocks.people=[{id:"p",nome:"Luca",cognome:"Test",colore:null,mansione:null,operaio:true,ruolo:"operaio",squadraId:null,previstoOrderId:null,assenza:null}];const app=render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:/Cantiere di prova.*aggiungi un altro intervento/i}));
 const callback=mocks.prepare.mock.calls.at(-1)![0].onConferma;mocks.people=[];app.rerender(<Shell/>);act(()=>callback({inizio:null,fine:null,persone:["p"],mezzi:[],capoId:null,momento:null}));expect(mocks.change).not.toHaveBeenCalled();
});

it.each(["caricamento","errore"])("la preparazione si chiude se la base entra in %s",kind=>{
 mocks.searchRows=[cantiere];const app=render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:/Cantiere di prova.*aggiungi un altro intervento/i}));
 const callback=mocks.prepare.mock.calls.at(-1)![0].onConferma;
 if(kind==="caricamento")mocks.loading=true;else mocks.dayError=new Error("Fonte non verificata");app.rerender(<Shell/>);
 expect(screen.queryByRole("form",{name:"Prepara intervento"})).toBeNull();act(()=>callback({inizio:null,fine:null,persone:[],mezzi:[],capoId:null,momento:null}));expect(mocks.change).not.toHaveBeenCalled();
});
it("una creazione tardiva di una vecchia apertura non riapre la preparazione",()=>{
 render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:"Crea un nuovo cantiere"}));const callback=mocks.creationProps.mock.calls.at(-1)![0].onFatto;
 fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));
 act(()=>callback({...cantiere,id:"creata-tardiva"},{orderId:"creata-tardiva",giaCreata:false}));
 expect(screen.queryByRole("form",{name:"Prepara intervento"})).toBeNull();expect(screen.getByRole("textbox",{name:"Cerca cantiere da programmare"})).toBeVisible();expect(mocks.change).not.toHaveBeenCalled();
});
it("ripristinare la base non riapre un catalogo chiuso durante il caricamento",()=>{
 mocks.searchRows=[cantiere];const app=render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:/Cantiere di prova.*aggiungi un altro intervento/i}));
 mocks.loading=true;app.rerender(<Shell/>);mocks.loading=false;app.rerender(<Shell/>);
 expect(screen.queryByRole("form",{name:"Prepara intervento"})).toBeNull();expect(screen.queryByRole("textbox",{name:"Cerca cantiere da programmare"})).toBeNull();expect(mocks.change).not.toHaveBeenCalled();
});
it("una creazione tardiva non risorge tornando al giorno originario",()=>{
 render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:"Crea un nuovo cantiere"}));const callback=mocks.creationProps.mock.calls.at(-1)![0].onFatto;
 fireEvent.change(screen.getByLabelText("Scegli il giorno"),{target:{value:"2026-12-05"}});fireEvent.change(screen.getByLabelText("Scegli il giorno"),{target:{value:DAY}});
 fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));act(()=>callback({...cantiere,id:"tardiva"},{orderId:"tardiva",giaCreata:false}));
 expect(screen.queryByRole("form",{name:"Prepara intervento"})).toBeNull();expect(screen.getByRole("textbox",{name:"Cerca cantiere da programmare"})).toBeVisible();expect(mocks.change).not.toHaveBeenCalled();
});
it("un errore sincrono di inserimento lascia riprovare la stessa preparazione",()=>{
 mocks.searchRows=[cantiere];mocks.change.mockImplementationOnce(()=>{throw new Error("Aggiornamento locale rifiutato");});
 render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:/Cantiere di prova.*aggiungi un altro intervento/i}));confermaAggiunta();
 expect(screen.getByRole("form",{name:"Prepara intervento"})).toHaveTextContent("L’intervento non è stato aggiunto");confermaAggiunta();expect(mocks.change).toHaveBeenCalledTimes(2);
 expect(ultimaModifica({giorno:DAY,interventi:[]}).interventi[0]).toMatchObject({orderId:O});expect(screen.queryByRole("form",{name:"Prepara intervento"})).toBeNull();
});
it("il nuovo passaggio parte dall’inizio anche dopo un modulo già scorso",()=>{
 render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:"Altre attività"}));fireEvent.click(screen.getByRole("button",{name:"Attività libera"}));
 const popover=screen.getByRole("dialog");popover.scrollTop=250;fireEvent.click(screen.getByRole("button",{name:"Aggiungi attività dimostrativa"}));
 expect(popover.scrollTop).toBe(0);expect(screen.getByRole("heading",{name:"Consegna materiale"})).toHaveFocus();expect(mocks.change).not.toHaveBeenCalled();
});
it("Indietro dalla preparazione del cantiere riporta il focus al titolo del catalogo",()=>{
 mocks.searchRows=[cantiere];render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:/Cantiere di prova.*aggiungi un altro intervento/i}));
 fireEvent.click(within(screen.getByRole("form",{name:"Prepara intervento"})).getByRole("button",{name:"Torna alla scelta"}));
 expect(screen.getByRole("heading",{name:"Aggiungi alla giornata"})).toHaveFocus();expect(mocks.change).not.toHaveBeenCalled();
});
it("Indietro dalla preparazione libera focalizza un comando del modulo preservato",()=>{
 render(<Shell/>);fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));fireEvent.click(screen.getByRole("button",{name:"Altre attività"}));fireEvent.click(screen.getByRole("button",{name:"Attività libera"}));
 fireEvent.click(screen.getByRole("button",{name:"Aggiungi attività dimostrativa"}));fireEvent.click(within(screen.getByRole("form",{name:"Prepara intervento"})).getByRole("button",{name:"Torna alla scelta"}));
 expect(screen.getByRole("button",{name:"Aggiungi attività dimostrativa"})).toHaveFocus();expect(screen.queryByRole("form",{name:"Prepara intervento"})).toBeNull();expect(mocks.change).not.toHaveBeenCalled();
});


describe("Catalogo cantieri: filtri e pagine server",()=>{
 const seconda:CommessaGiorno={...cantiere,id:"seconda",codice:"P2",cliente:"Cantiere della seconda pagina"};
 function apri(){fireEvent.click(screen.getByRole("button",{name:"Aggiungi alla giornata"}));}
 function avanti(){fireEvent.click(screen.getByRole("button",{name:"Pagina successiva dei cantieri"}));}
 function ultimo(){return mocks.search.mock.calls.at(-1)?.[1];}
 beforeEach(()=>{mocks.searchPages={0:[cantiere],1:[seconda]};});
 it("parte dai cantieri aperti senza limitare il periodo e naviga solo pagine disponibili",()=>{
  render(<Shell/>);apri();expect(ultimo()).toMatchObject({enabled:true,pagina:0,stato:"aperti",recenti:false});
  expect(screen.getByRole("button",{name:"Pagina precedente dei cantieri"})).toBeDisabled();avanti();
  expect(screen.getByText("Pagina 2")).toBeVisible();expect(ultimo()).toMatchObject({pagina:1});
  expect(screen.getByRole("button",{name:"Pagina successiva dei cantieri"})).toBeDisabled();
  expect(screen.getByRole("button",{name:/Cantiere della seconda pagina.*Aggiungi alla giornata/})).toBeVisible();
  expect(screen.queryByRole("button",{name:/Cantiere di prova.*aggiungi un altro intervento/i})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Pagina precedente dei cantieri"}));expect(ultimo()).toMatchObject({pagina:0});expect(mocks.change).not.toHaveBeenCalled();
 });
 it("testo e filtri tornano subito alla prima pagina, senza una richiesta con pagina precedente",()=>{
  render(<Shell/>);apri();avanti();fireEvent.change(screen.getByRole("textbox",{name:"Cerca cantiere da programmare"}),{target:{value:"Monza"}});
  expect(mocks.search.mock.calls.filter(([text])=>text==="Monza").every(([,o])=>o.pagina===0)).toBe(true);expect(ultimo()).toMatchObject({pagina:0});
  avanti();fireEvent.change(screen.getByLabelText("Stato dei cantieri"),{target:{value:"tutti"}});expect(ultimo()).toMatchObject({pagina:0,stato:"tutti"});
  avanti();fireEvent.change(screen.getByLabelText("Periodo di creazione dei cantieri"),{target:{value:"recenti"}});expect(ultimo()).toMatchObject({pagina:0,stato:"tutti",recenti:true});
  expect(screen.getByText("Pagina 1")).toBeVisible();expect(mocks.change).not.toHaveBeenCalled();
 });
 it("un roundtrip di testo o filtro non recupera una pagina precedente",()=>{
  render(<Shell/>);apri();const input=screen.getByRole("textbox",{name:"Cerca cantiere da programmare"});
  fireEvent.change(input,{target:{value:"A"}});avanti();expect(ultimo()).toMatchObject({pagina:1});
  fireEvent.change(input,{target:{value:"B"}});fireEvent.change(input,{target:{value:"A"}});expect(ultimo()).toMatchObject({pagina:0});
  avanti();fireEvent.change(screen.getByLabelText("Stato dei cantieri"),{target:{value:"tutti"}});fireEvent.change(screen.getByLabelText("Stato dei cantieri"),{target:{value:"aperti"}});expect(ultimo()).toMatchObject({pagina:0});
  avanti();fireEvent.change(screen.getByLabelText("Periodo di creazione dei cantieri"),{target:{value:"recenti"}});fireEvent.change(screen.getByLabelText("Periodo di creazione dei cantieri"),{target:{value:"tutti"}});expect(ultimo()).toMatchObject({pagina:0});
  expect(mocks.change).not.toHaveBeenCalled();
 });
 it("chiudere ripristina filtri e pagina; Altre attività disabilita la ricerca",()=>{
  render(<Shell/>);apri();fireEvent.change(screen.getByLabelText("Stato dei cantieri"),{target:{value:"tutti"}});fireEvent.change(screen.getByLabelText("Periodo di creazione dei cantieri"),{target:{value:"recenti"}});avanti();
  fireEvent.click(screen.getByRole("button",{name:"Altre attività"}));expect(ultimo()).toMatchObject({enabled:false});
  fireEvent.click(screen.getByRole("button",{name:"Chiudi aggiunta alla giornata"}));apri();
  expect(ultimo()).toMatchObject({enabled:true,pagina:0,stato:"aperti",recenti:false});expect(screen.getByLabelText("Stato dei cantieri")).toHaveValue("aperti");expect(screen.getByLabelText("Periodo di creazione dei cantieri")).toHaveValue("tutti");
 });
 it.each(["caricamento","pending","errore"])("maschera vecchi risultati e blocca entrambe le frecce durante %s",stato=>{
  const app=render(<Shell/>);apri();avanti();if(stato==="caricamento")mocks.searchFetching=true;else if(stato==="pending")mocks.searchPending=true;else mocks.searchError=new Error("errore interno non esposto");app.rerender(<Shell/>);
  expect(screen.queryByRole("button",{name:/Cantiere della seconda pagina.*Aggiungi alla giornata/})).toBeNull();expect(screen.getByRole("button",{name:"Pagina precedente dei cantieri"})).toBeDisabled();expect(screen.getByRole("button",{name:"Pagina successiva dei cantieri"})).toBeDisabled();
  expect(screen.queryByText("errore interno non esposto")).toBeNull();expect(mocks.change).not.toHaveBeenCalled();
 });
 it("la selezione paginata prepara senza scrivere e conserva pagina e filtri tornando indietro",()=>{
  render(<Shell/>);apri();fireEvent.change(screen.getByLabelText("Stato dei cantieri"),{target:{value:"tutti"}});avanti();
  const lista=screen.getByRole("list",{name:"Risultati cantieri"});lista.scrollTop=70;
  fireEvent.click(screen.getByRole("button",{name:/Cantiere della seconda pagina.*Aggiungi alla giornata/}));
  expect(screen.getByRole("form",{name:"Prepara intervento"})).toHaveTextContent("Cantiere della seconda pagina");expect(ultimo()).toMatchObject({enabled:false,pagina:1,stato:"tutti"});expect(mocks.change).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole("form",{name:"Prepara intervento"})).getByRole("button",{name:"Torna alla scelta"}));
  expect(ultimo()).toMatchObject({enabled:true,pagina:1,stato:"tutti"});expect(screen.getByText("Pagina 2")).toBeVisible();expect(screen.getByRole("list",{name:"Risultati cantieri"}).scrollTop).toBe(70);
  fireEvent.click(screen.getByRole("button",{name:/Cantiere della seconda pagina.*Aggiungi alla giornata/}));confermaAggiunta();expect(ultimaModifica({giorno:DAY,interventi:[]}).interventi[0]).toMatchObject({orderId:"seconda",titolo:seconda.cliente});expect(mocks.change).toHaveBeenCalledOnce();expect(mocks.rpc).not.toHaveBeenCalled();
 });
});

describe("Schede: giorni a sinistra, lavagna dei cantieri, risorse a destra",()=>{
 const luca:PersonaGiorno={id:"p",nome:"Luca",cognome:"Test",colore:null,mansione:null,operaio:true,ruolo:"operaio",squadraId:null,previstoOrderId:null,assenza:null} as PersonaGiorno;
 const furgone:MezzoGiorno={id:"m",nome:"Furgone",targa:"AB123CD",orderId:null};
 const betoniera:MezzoGiorno={id:"b",nome:"Betoniera",targa:null,orderId:null,attrezzatura:true};
 it("si apre di default, con i giorni, la carta del cantiere e un solo pulsante per aggiungere",()=>{
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[`/azienda/ordini?tab=programmazione&giorno=${DAY}`]}><ProgrammazioneGiornata/></MemoryRouter></QueryClientProvider>);
  expect(screen.getByRole("button",{name:"Schede"})).toHaveAttribute("aria-pressed","true");
  const giorni=screen.getByRole("navigation",{name:"Giorni"});
  expect(within(giorni).getAllByRole("button",{name:/cantier/})).toHaveLength(14);
  expect(within(giorni).getByRole("button",{current:"date"})).toHaveAccessibleName(/Venerdì 4 dicembre: 1 cantiere/);
  const lavagna=screen.getByRole("region",{name:"Lavagna del giorno"});
  expect(within(lavagna).getByRole("article",{name:"Cantiere locale"})).toBeVisible();
  expect(screen.getByRole("button",{name:"Aggiungi alla giornata"})).toBeVisible();expect(within(lavagna).getByRole("button",{name:/^Aggiungi cantiere o lavoro/})).toBeVisible();
  expect(screen.getByRole("heading",{name:"Persone e mezzi"})).toBeInTheDocument();
 });
 it("un giorno mai preparato si legge «da preparare» con i cantieri proposti, non vuoto",()=>{
  mocks.giorniVuoti=["2026-12-08","2026-12-09"];mocks.proposte={"2026-12-08":{n:3,commesse:[]},"2026-12-09":{n:0,commesse:[]}};render(<Shell view="lavagna"/>);
  const giorni=screen.getByRole("navigation",{name:"Giorni"});
  expect(within(giorni).getByRole("button",{name:"Martedì 8 dicembre: da preparare, 3 cantieri proposti"})).toBeVisible();
  expect(within(giorni).getByRole("button",{name:"Mercoledì 9 dicembre: 0 cantieri, 0 persone"})).toBeVisible();
 });
 it("cambia giorno dalla colonna di sinistra",()=>{
  render(<Shell view="lavagna"/>);
  fireEvent.click(within(screen.getByRole("navigation",{name:"Giorni"})).getByRole("button",{name:/^Lunedì 7 dicembre/}));
  expect(screen.getByRole("heading",{level:2,name:"Lunedì 7 dicembre: Lavori"})).toBeVisible();
  expect(screen.getByLabelText("Scegli il giorno")).toHaveValue("2026-12-07");
 });
 it("mostra persone, mezzi e attrezzature sulla carta e li toglie con la x",()=>{
  mocks.people=[luca];mocks.vehicles=[furgone,betoniera];mocks.local=[{...intervention(),persone:["p"],mezzi:["m","b"]}];
  render(<Shell view="lavagna"/>);
  const carta=screen.getByRole("article",{name:"Cantiere locale"});
  expect(within(carta).getByText("Luca Test")).toBeVisible();expect(within(carta).getByText("Furgone")).toBeVisible();expect(within(carta).getByText("Betoniera")).toBeVisible();
  fireEvent.click(within(carta).getByRole("button",{name:"Togli Luca Test"}));
  const next=ultimaModifica({giorno:DAY,interventi:mocks.local});
  expect(next.interventi[0].persone).toEqual([]);expect(next.interventi[0].mezzi).toEqual(["m","b"]);
 });
 it("tocca una persona nell'elenco e poi la carta: la mette nel cantiere",()=>{
  mocks.people=[luca];render(<Shell view="lavagna"/>);
  fireEvent.click(screen.getAllByText("Luca Test").at(-1)!);
  fireEvent.click(within(screen.getByRole("article",{name:"Cantiere locale"})).getByText("Manca la squadra"));
  expect(ultimaModifica({giorno:DAY,interventi:mocks.local}).interventi[0].persone).toEqual(["p"]);
 });
 it("«Assegna» nella scheda scoperta propone chi è libero e lo mette nel cantiere",()=>{
  mocks.people=[luca,{...luca,id:"q",nome:"Marco"} as PersonaGiorno,{...luca,id:"z",nome:"Sara",assenza:"In ferie"} as PersonaGiorno];mocks.vehicles=[furgone];
  mocks.local=[intervention(),{...intervention("Secondo cantiere"),id:"j",persone:["q"]}];render(<Shell view="lavagna"/>);
  fireEvent.click(screen.getByRole("button",{name:"Assegna Cantiere locale"}));
  const scelta=screen.getByRole("dialog",{name:"Chi mandare a Cantiere locale"});
  expect(within(within(scelta).getByRole("region",{name:"Persone libere"})).getAllByRole("button").map(b=>b.textContent)).toEqual(["LTLuca Test"]);
  expect(within(scelta).getByRole("region",{name:"Già in altri lavori"})).toHaveTextContent("Marco Testgià in 1 lavoro");
  expect(within(scelta).getByRole("button",{name:/Furgone/})).toBeVisible();expect(within(scelta).queryByText(/Sara/)).toBeNull();
  fireEvent.click(within(scelta).getByRole("button",{name:/Luca Test/}));
  expect(ultimaModifica({giorno:DAY,interventi:mocks.local}).interventi.map(i=>i.persone)).toEqual([["p"],["q"]]);
 });
 it("chi è in tre posti si legge una volta sola per scheda",()=>{
  mocks.people=[luca];mocks.local=["i","j","k"].map(id=>({...intervention(id==="i"?"Cantiere locale":`Cantiere ${id}`),id,persone:["p"],inizio:"08:00",fine:"12:00"}));render(<Shell view="lavagna"/>);
  expect(within(screen.getByRole("article",{name:"Cantiere locale"})).getAllByText("Luca è in due posti")).toHaveLength(1);
 });
 it("scrive la nota per la squadra e la salva uscendo dal campo",()=>{
  render(<Shell view="lavagna"/>);
  fireEvent.click(screen.getByRole("button",{name:"Aggiungi una nota"}));
  const nota=screen.getByRole("textbox",{name:"Nota per la squadra"});
  fireEvent.change(nota,{target:{value:"Portare il trabattello"}});fireEvent.blur(nota);
  expect(ultimaModifica({giorno:DAY,interventi:mocks.local}).interventi[0].note).toBe("Portare il trabattello");
 });
 it("«Un altro lavoro qui» aggiunge un secondo lavoro sullo stesso cantiere, senza persone né nota",()=>{
  mocks.local=[{...intervention(),persone:["p"],note:"x"}];render(<Shell view="lavagna"/>);
  fireEvent.keyDown(screen.getByRole("button",{name:"Azioni Cantiere locale"}),{key:"Enter"});fireEvent.click(screen.getByRole("menuitem",{name:"Un altro lavoro qui"}));
  const next=ultimaModifica({giorno:DAY,interventi:mocks.local});
  expect(next.interventi).toHaveLength(2);expect(next.interventi[1]).toMatchObject({orderId:O,persone:[],note:null});
 });
 it("ogni carta ha la maniglia per spostarla su un altro giorno; la squadra si sposta intera da due persone in su",()=>{
  mocks.people=[luca,{...luca,id:"q",nome:"Marco"} as PersonaGiorno];mocks.local=[{...intervention(),persone:["p","q"]},{...intervention("Secondo cantiere"),id:"j",persone:["p"]}];
  render(<Shell view="lavagna"/>);
  expect(screen.getByLabelText("Sposta Cantiere locale in un altro giorno")).toBeInTheDocument();
  expect(within(screen.getByRole("article",{name:"Cantiere locale"})).getByText(/Squadra · 2/)).toBeVisible();
  expect(within(screen.getByRole("article",{name:"Secondo cantiere"})).queryByText(/Squadra ·/)).toBeNull();
 });
 it("«Persona non in elenco» c'è solo per chi può creare operai, e apre la scheda veloce",()=>{
  render(<Shell view="lavagna"/>);expect(screen.queryByRole("button",{name:"Persona non in elenco"})).toBeNull();cleanup();
  mocks.canEditOperai=true;render(<Shell view="lavagna"/>);fireEvent.click(screen.getByRole("button",{name:"Persona non in elenco"}));
  expect(screen.getByRole("dialog",{name:"Persona non in elenco"})).toBeVisible();expect(screen.getByRole("button",{name:"Crea e metti nel cantiere"})).toBeDisabled();
 });
 it("in sola lettura non si trascina e non si aggiunge",()=>{
  mocks.readonly=true;render(<Shell view="lavagna"/>);
  expect(screen.queryByRole("button",{name:"Aggiungi una nota"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Azioni Cantiere locale"})).toBeNull();expect(screen.queryByRole("button",{name:"Assegna Cantiere locale"})).toBeNull();
  expect(within(screen.getByRole("article",{name:"Cantiere locale"})).getByText("Nessuno assegnato")).toBeVisible();
  expect(screen.queryByLabelText("Sposta Cantiere locale in un altro giorno")).toBeNull();
 });
});

it("apre la vista scelta dall’azienda e permette di passare alle schede senza cambiare la bozza", async()=>{
  mocks.vistaAzienda="note";
  mocks.rpc.mockResolvedValue({data:{testo:"Appunti per la squadra",versione:1},error:null});
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[`/azienda/ordini?tab=programmazione&giorno=${DAY}`]}><ProgrammazioneGiornata/></MemoryRouter></QueryClientProvider>);
  expect(await screen.findByDisplayValue("Appunti per la squadra",{}, {timeout:8000})).toBeVisible();
  expect(screen.getByRole("region",{name:"Lavagna del giorno"})).toBeVisible();
  expect(screen.getByRole("navigation",{name:"Giorni"})).toBeVisible();
  await prepara("Scrivi gli appunti");
  await waitFor(()=>expect(screen.getByDisplayValue("Appunti per la squadra")).toHaveFocus());
  await prepara("Detta a voce");
  const voce=(await screen.findAllByText("Detta a voce")).find(e=>e.closest("details"))!;
  await waitFor(()=>expect(voce.closest("details")).toHaveAttribute("open"));
  fireEvent.click(voce);
  expect(voce.closest("details")).not.toHaveAttribute("open");
  expect(screen.getByRole("region",{name:"Lavagna del giorno"})).toBeVisible();
  fireEvent.click(within(screen.getByRole("navigation",{name:"Viste della programmazione"})).getByRole("button",{name:"Giorno"}));
  fireEvent.click(screen.getByRole("button",{name:"Schede"}));
  expect(screen.getByRole("region",{name:"Lavagna del giorno"})).toBeVisible();
  expect(mocks.change).not.toHaveBeenCalled();
  expect(mocks.vistaAzienda).toBe("note");
  mocks.rpc.mockReset();
},15000);

it("azienda abilitata passa tra settimana e mese e mantiene la data selezionata",async()=>{
 mocks.vistaAzienda="lavagna";
 render(<Shell view="settimana"/>);
 const nav=screen.getByRole("navigation",{name:"Viste della programmazione"});
 expect(within(nav).getByText("Settimana")).toHaveAttribute("aria-pressed","true");
 fireEvent.click(within(nav).getByText("Mese"));
 expect(within(nav).getByText("Mese")).toHaveAttribute("aria-pressed","true");
 expect(screen.getByLabelText("Scegli il giorno")).toHaveValue(DAY);
 fireEvent.click(within(nav).getByText("Giorno"));
 expect(screen.getByRole("region",{name:"Lavagna del giorno"})).toBeVisible();
 expect(mocks.change).not.toHaveBeenCalled();
});

it("in manuale mantiene affiancati appunti, giorni e schede mentre si scrive", async () => {
  mocks.vistaAzienda = "lavagna";
  mocks.rpc.mockResolvedValue({data:{testo:"",versione:1},error:null});
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[`/azienda/ordini?tab=programmazione&giorno=${DAY}`]}><ProgrammazioneGiornata/></MemoryRouter></QueryClientProvider>);
  const campo = await screen.findByLabelText("Nota della giornata");
  fireEvent.change(campo, {target:{value:"Ritiro materiali alle 8"}});
  fireEvent.click(screen.getByText("Appunti privati"));
  expect(campo).not.toBeVisible();
  await prepara("Scrivi gli appunti");
  await waitFor(()=>expect(campo).toBeVisible());
  await waitFor(()=>expect(campo).toHaveFocus());
  expect(campo).toHaveValue("Ritiro materiali alle 8");
  expect(screen.getByRole("navigation",{name:"Giorni"})).toBeVisible();
  expect(screen.getByRole("region",{name:"Lavagna del giorno"})).toBeVisible();
  expect(screen.getByRole("heading",{name:"Persone e mezzi"})).toBeVisible();
  expect(mocks.change).not.toHaveBeenCalled();
  mocks.rpc.mockReset();
});

it("l'amministratore spegne e riaccende le proposte automatiche dal menu Prepara", async () => {
  const automatica = { disponibile:true, ai:false, attiva:false, admin:true, origine:"automatica", vista:"lavagna", versione:3 };
  mocks.modalita = { attuale: automatica, salva: mocks.salvaModalita, inCorso: false };
  const {unmount} = render(<Shell view="lavagna"/>);
  await prepara("Parti da giornate vuote");
  expect(mocks.salvaModalita).toHaveBeenCalledWith({ ...automatica, attiva:true, origine:"manuale" });
  unmount();
  mocks.vistaAzienda = "lavagna";
  mocks.modalita = { attuale: { ...automatica, attiva:true, origine:"manuale" }, salva: mocks.salvaModalita, inCorso: false };
  mocks.rpc.mockResolvedValue({data:{testo:"",versione:1},error:null});
  render(<Shell view="lavagna"/>);
  await prepara("Proponi i cantieri da solo");
  expect(mocks.salvaModalita).toHaveBeenLastCalledWith({ ...automatica, attiva:true, origine:"automatica" });
  mocks.rpc.mockReset();
});

it("chi non è amministratore non vede la scelta per tutta l'azienda", async () => {
  mocks.modalita = { attuale: { disponibile:true, admin:false, attiva:false, origine:"automatica", vista:"lavagna", versione:3 }, salva: mocks.salvaModalita, inCorso: false };
  render(<Shell view="lavagna"/>);
  fireEvent.keyDown(screen.getByRole("button",{name:/^Prepara/}),{key:"Enter"});
  await screen.findByRole("menuitem",{name:"Riparti dalle squadre"});
  expect(screen.queryByRole("menuitem",{name:"Parti da giornate vuote"})).toBeNull();
});

it("a giornata vuota la proposta si chiede dal menu e aggiunge senza togliere né raddoppiare", async () => {
  mocks.vistaAzienda = "lavagna";
  mocks.suggerimenti = [intervention("Già presente"), {...intervention("Nuovo proposto"), id:"p2", orderId:"altra"}];
  mocks.rpc.mockResolvedValue({data:{testo:"",versione:1},error:null});
  render(<Shell view="lavagna"/>);
  await prepara("Proponi dalle squadre");
  const dopo = ultimaModifica({giorno:DAY, interventi:[intervention("Cantiere locale")]});
  expect(dopo.interventi.map(i=>i.titolo)).toEqual(["Cantiere locale","Nuovo proposto"]);
  mocks.rpc.mockReset();
});

it("richiude e riapre i pannelli senza perdere testo, data e ricerca",async()=>{
  mocks.vistaAzienda="lavagna";
  mocks.rpc.mockResolvedValue({data:{testo:"Posa serramenti",versione:1},error:null});
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[`/azienda/ordini?tab=programmazione&giorno=${DAY}`]}><ProgrammazioneGiornata/></MemoryRouter></QueryClientProvider>);
  const nota=await screen.findByDisplayValue("Posa serramenti");
  const campo=screen.getByLabelText("Cerca persona, squadra o mezzo");
  fireEvent.change(campo,{target:{value:"Rossi"}});
  const giorni=screen.getByRole("navigation",{name:"Giorni"});
  const data=within(giorni).getByRole("button",{current:"date"});
  const premi=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
  premi("Nascondi persone e mezzi");
  expect(campo).not.toBeVisible();
  expect(giorni).toBeVisible();
  premi("Nascondi date");
  expect(giorni).not.toBeVisible();
  expect(nota).toBeVisible();
  premi("Mostra persone e mezzi");
  expect(campo).toBeVisible();
  expect(campo).toHaveValue("Rossi");
  expect(giorni).not.toBeVisible();
  premi("Nascondi entrambi i pannelli");
  premi("Mostra entrambi i pannelli");
  expect(data).toBeVisible();
  expect(data).toHaveAttribute("aria-current","date");
  expect(nota).toHaveValue("Posa serramenti");
  expect(mocks.change).not.toHaveBeenCalled();
  mocks.rpc.mockReset();
});

it("una giornata ritoccata dopo la pubblicazione dice che gli operai vedono ancora quella pubblicata",()=>{
 mocks.server={stato:"pubblicata",pubblicata_at:"2026-12-03T16:30:00Z",modificata_dopo:true};render(<Shell/>);
 expect(screen.getByText(/nell'app gli operai vedono ancora quella del 3 dic.*Ripubblica per aggiornarla/)).toBeVisible();
});
it("ripubblicando una giornata passata non promette avvisi",async()=>{
 const riuscita=vi.spyOn(toast,"success");mocks.publish.mockResolvedValue({avvisati:0,tolti:0,senza_app:2,persone:2});render(<Shell/>);
 fireEvent.click(screen.getByRole("button",{name:"Giorno prima"}));fireEvent.click(screen.getByRole("button",{name:"Pubblica"}));
 await vi.waitFor(()=>expect(riuscita).toHaveBeenCalledWith("Giornata pubblicata",expect.objectContaining({description:"Giornata passata: nessun avviso agli operai"})));
});

it("i lavori si vedono anche in tabella, una riga ciascuno, con la stessa assegnazione delle schede",()=>{
 mocks.people=[{id:"p",nome:"Luca",cognome:"Test",colore:null,mansione:null,operaio:true,ruolo:"operaio",squadraId:null,previstoOrderId:null,assenza:null}];
 mocks.local=[intervention(),{...intervention("Secondo lavoro"),id:"i2"}];mocks.registered=mocks.local;render(<Shell view="lavagna"/>);
 fireEvent.click(screen.getByRole("button",{name:"Lavori in tabella"}));
 const righe=within(screen.getByRole("table")).getAllByRole("row");expect(righe).toHaveLength(3);
 expect(within(righe[0]).getAllByRole("columnheader").map(c=>c.textContent).slice(0,4)).toEqual(["Lavoro","Stato","Persone","Orario"]);
 fireEvent.keyDown(screen.getAllByRole("button",{name:/Luca Test/}).at(-1)!,{key:"Enter"});
 fireEvent.click(within(righe[2]).getByRole("button",{name:"Assegna a Secondo lavoro"}));
 const next=ultimaModifica({giorno:DAY,interventi:mocks.local});
 expect(next.interventi.map(i=>i.persone)).toEqual([[],["p"]]);
 fireEvent.click(screen.getByRole("button",{name:"Lavori in schede"}));expect(screen.getByRole("article",{name:"Secondo lavoro"})).toBeVisible();
});

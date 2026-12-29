import { fireEvent, cleanup, render, screen, waitFor ,within} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Giornata } from '@/lib/programmazione/giornata';
import type { useBozzaGiornata,useGiornatePreparate,useCercaCommesse,useFasiCommesse,useFasiAssistenze } from '@/hooks/useProgrammazioneGiornata';
import type { ComandoPeriodo } from '@/lib/programmazione/periodo';

const state=vi.hoisted(()=>({company:'azienda-a',verifica:vi.fn(),salva:vi.fn(),rpc:vi.fn()}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:'utente'},effectiveCompany:{id:state.company},profile:{company_id:state.company}})}));
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>({canEditOrders:true,canViewOrders:true,canViewTickets:true,solaLettura:false})}));
vi.mock('@/hooks/useOperai',()=>({oggiRoma:()=> '2026-12-02'}));
vi.mock('@/hooks/useProgrammazioneGiornata',()=>({
  useBozzaGiornata:(giorno:string):ReturnType<typeof useBozzaGiornata>=>({
    modalita:{attuale:{disponibile:false,attiva:false,ai:false,admin:false,origine:'automatica',vista:'lavagna',versione:0},salva:vi.fn(),inCorso:false},
    config:null, propostaAttiva:false, caricamentoConfig:false, erroreConfig:false, configDaLeggere:false, suggerimenti:[],
    companyId:state.company,giornata:{giorno,interventi:[]},persone:[],squadre:[],mezzi:[],commesse:[],esterni:[],merce:[],uscite:[],utenteDi:new Map(),capi:new Map(),
    caricamento:false,errore:null,daBozza:true,conAbilitazioni:false,conCosti:false,nelDatabase:true,pubblicando:false,salvataggio:'salvato',server:{esiste:true,stato:'bozza',versione:1,pubblicata_at:null,modificata_dopo:false,interventi:[],utenti:{}},erroreServer:null,
    condivisa:true,fontiFerme:[],cantieriFuori:null,cantieriConclusi:[],elencoCompleto:true,elenchiInArrivo:false,aggiornaElenchi:vi.fn(),usciteNonLette:false,riprovaLetture:vi.fn(),rilettura:false,modificata:false,erroreSalvataggio:null,riprova:vi.fn(),rileggi:vi.fn(),
    cambia:vi.fn(),annulla:vi.fn(),rifai:vi.fn(),puoAnnullare:false,puoRifare:false,ricarica:vi.fn(),tieniLaMia:vi.fn(),ricominciaDallaProposta:vi.fn(),pubblica:vi.fn(),leggiGiorno:vi.fn(),
    verificaAltriGiorni:state.verifica,salvaAltriGiorni:state.salva,
  }),
  useProposteGiorni:()=>({data:{}}),useGiornatePreparate:(_c:string,date:string[]):ReturnType<typeof useGiornatePreparate>=>date.map((giorno):ReturnType<typeof useGiornatePreparate>[number]=>({giorno,giornata:{giorno,interventi:[]},caricamento:false,errore:null,versione:1})),
  useCercaCommesse:():Pick<ReturnType<typeof useCercaCommesse>,'data'|'isFetching'|'error'>=>({data:[],isFetching:false,error:null}),useFasiCommesse:():Pick<ReturnType<typeof useFasiCommesse>,'data'|'error'>=>({data:[],error:null}),useFasiAssistenze:():Pick<ReturnType<typeof useFasiAssistenze>,'data'|'isError'|'refetch'>=>({data:[],isError:false,refetch:vi.fn()}),
  useMeteoPunti:()=>new Map(),usePuntiCommesse:()=>({data:new Map()}),leggiBozza:():Giornata|null=>null,chiaveMeteo:()=>'',conflittoDiVersione:()=>false,
}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:state.rpc,from:()=>{
  const q:Record<string,unknown>={};for(const k of ['select','eq','neq','is','in','gte','lte','order','limit','or','range'])q[k]=()=>q;
  q.then=(ok:(x:unknown)=>unknown)=>Promise.resolve({data:[],error:null}).then(ok);return q;
}}}));

interface PeriodoProps {companyId:string;giorno:string;onVerificaGiorni:(g:Giornata[])=>unknown;onSalvaGiorni:(g:Giornata[])=>unknown;comando?:ComandoPeriodo;onApriGiorno:(giorno:string)=>void}
function PeriodoFinto(p:PeriodoProps){
  const [testo,setTesto]=useState('');
  return <section aria-label="Periodo montato"><span>Azienda periodo: {p.companyId}</span><output data-testid="comando-periodo">{JSON.stringify(p.comando??null)}</output>
    <input aria-label="Bozza nel periodo" value={testo} onChange={e=>setTesto(e.target.value)}/>
    <button onClick={()=>p.onVerificaGiorni([{giorno:p.giorno,interventi:[]}])}>Verifica periodo</button>
    <button onClick={()=>p.onSalvaGiorni([{giorno:p.giorno,interventi:[]}])}>Salva periodo</button>
    <button onClick={()=>p.onApriGiorno('2026-12-14')}>Apri giorno dal periodo</button></section>;
}
vi.mock('@/components/programmazione/ProgrammazionePeriodo',()=>({default:(p:PeriodoProps)=><PeriodoFinto {...p}/>}));
interface RiepilogoProps {companyId:string;dal:string;al:string;filtroAnomalia?:string;onApriGiorno:(giorno:string)=>void;onApriCantiere:(id:string)=>void}
vi.mock('@/components/programmazione/CruscottoProgrammazione',()=>({default:(p:RiepilogoProps)=><section aria-label="Riepilogo montato"><output data-testid="riepilogo-date">{`${p.dal} / ${p.al}`}</output><output data-testid="riepilogo-filtro">{p.filtroAnomalia}</output><span>Azienda riepilogo: {p.companyId}</span><button onClick={()=>p.onApriGiorno('2026-12-14')}>Apri giorno dal riepilogo</button><button onClick={()=>p.onApriCantiere('cantiere-demo')}>Apri cantiere dal riepilogo</button></section>}));
interface CantieriProps {onComandoPeriodo:(c:Omit<ComandoPeriodo,'id'>)=>void;onFiltroAnomalia:(tipo:string)=>void}
vi.mock('@/components/programmazione/VistaCantieriAperti',()=>({default:(p:CantieriProps)=><section aria-label="Tutti i cantieri montato"><button onClick={()=>p.onComandoPeriodo({azione:'ripeti',personaId:'persona-demo',dal:'2026-12-07',al:'2026-12-18',giorniSettimana:[1,3,5]})}>Comando ripeti dal catalogo</button><button onClick={()=>p.onFiltroAnomalia('materiali_mancanti')}>Verifica materiali dal catalogo</button><button onClick={()=>p.onFiltroAnomalia('rapportino_mancante')}>Verifica rapportini dal catalogo</button></section>}));
vi.mock('@/components/programmazione/ImpostazioniProgrammazione',()=>({ImpostazioniProgrammazione:()=> <button>Impostazioni della programmazione</button>}));
vi.mock('@/components/programmazione/VistaPersone',()=>({default:():null=>null}));
vi.mock('@/components/programmazione/VistaGiorno',()=>({default:():null=>null}));
vi.mock('@/components/programmazione/VistaMappa',()=>({default:():null=>null}));
vi.mock('@/components/programmazione/NuovaCommessaVeloce',()=>({NuovaCommessaVeloce:():null=>null}));
vi.mock('@/components/programmazione/NuovoInterventoLibero',()=>({NuovoInterventoLibero:():null=>null}));
vi.mock('@/components/programmazione/DettaglioIntervento',()=>({DettaglioIntervento:():null=>null}));
vi.mock('@/components/programmazione/SalvaComeSquadra',()=>({default:():null=>null}));
vi.mock('@/components/programmazione/RiepiloghiProgrammazione',()=>({RiepilogoCommessa:():null=>null,RiepilogoFase:():null=>null}));
vi.mock('@/components/programmazione/DialoghiProgrammazione',()=>({FoglioStampa:():null=>null,MessaggiSenzaApp:():null=>null,PortaADomani:():null=>null,RiempiBuchi:():null=>null}));

import ProgrammazioneGiornata from '@/components/programmazione/ProgrammazioneGiornata';
let client:QueryClient;
function Indirizzo(){const l=useLocation();return <output data-testid="indirizzo">{`${l.pathname}${l.search}`}</output>;}
function Shell({url}:{url:string}){return <QueryClientProvider client={client}><MemoryRouter initialEntries={[url]}><ProgrammazioneGiornata/><Indirizzo/></MemoryRouter></QueryClientProvider>;}
function app(giorno='2026-12-02',vista='tutti_cantieri'){return render(<Shell url={`/azienda/commesse?tab=programmazione&giorno=${giorno}&vista_programmazione=${vista}`}/>);}
const barra=()=>within(screen.getByRole('navigation',{name:'Viste della programmazione'}));
async function voce(nome:string){fireEvent.click(barra().getByRole('button',{name:nome}));await waitFor(()=>expect(barra().getByRole('button',{name:nome})).toHaveAttribute('aria-pressed','true'));}
/** Elenco e «Ore e verifiche» sono modi di guardare la settimana o il mese. */
async function modo(passo:'Settimana'|'Mese',nome:string){await voce(passo);fireEvent.click(screen.getByRole('button',{name:nome}));await waitFor(()=>expect(screen.getByRole('button',{name:nome})).toHaveAttribute('aria-pressed','true'));}
beforeEach(()=>{localStorage.clear();sessionStorage.clear();state.company='azienda-a';state.verifica.mockReset();state.salva.mockReset();state.rpc.mockReset();state.verifica.mockResolvedValue({versioni:{},problemi:[]});state.salva.mockResolvedValue({versioni:{}});client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0},mutations:{retry:false}}});});
afterEach(()=>{cleanup();client.clear();});

describe('Navigazione reale del contenitore Programmazione',()=>{
 it('Periodo riceve le funzioni native di verifica e salvataggio; impostazioni visibili',async()=>{
  app();await screen.findByRole('button',{name:'Impostazioni della programmazione'});await modo('Settimana','Elenco');await screen.findByRole('region',{name:'Periodo montato'});
  fireEvent.click(screen.getByRole('button',{name:'Verifica periodo'}));fireEvent.click(screen.getByRole('button',{name:'Salva periodo'}));
  expect(state.verifica).toHaveBeenLastCalledWith([{giorno:'2026-12-02',interventi:[]}]);expect(state.salva).toHaveBeenLastCalledWith([{giorno:'2026-12-02',interventi:[]}]);
  expect(state.rpc).not.toHaveBeenCalled();
 });
 it('il comando di Tutti i cantieri apre Periodo conservando parametri e aggiungendo identificativo univoco',async()=>{
  app();fireEvent.click(await screen.findByRole('button',{name:'Comando ripeti dal catalogo'}));await screen.findByRole('region',{name:'Periodo montato'});
  const comando=JSON.parse(screen.getByTestId('comando-periodo').textContent!);expect(comando).toMatchObject({azione:'ripeti',personaId:'persona-demo',dal:'2026-12-07',al:'2026-12-18',giorniSettimana:[1,3,5],id:expect.any(String)});expect(comando.id).toMatch(/^[a-f0-9-]{36}$/);expect(screen.getByTestId('indirizzo')).toHaveTextContent('vista_programmazione=periodo');
 });
 it.each([['Verifica materiali dal catalogo','materiali'],['Verifica rapportini dal catalogo','rapportino_atteso']])('il comando %s apre Riepilogo con filtro canonico %s',async(bottone,filtro)=>{
  app();fireEvent.click(await screen.findByRole('button',{name:bottone}));await screen.findByRole('region',{name:'Riepilogo montato'});expect(screen.getByTestId('riepilogo-filtro')).toHaveTextContent(filtro);expect(screen.getByRole('button',{name:'Ore e verifiche'})).toHaveAttribute('aria-pressed','true');
 });
 it.each([
  ['2026-03-29','2026-03-23 / 2026-03-29','2026-03-01 / 2026-03-31'],
  ['2026-10-25','2026-10-19 / 2026-10-25','2026-10-01 / 2026-10-31'],
  ['2028-02-29','2028-02-28 / 2028-03-05','2028-02-01 / 2028-02-29'],
  ['2027-01-03','2026-12-28 / 2027-01-03','2027-01-01 / 2027-01-31'],
 ])('riepilogo %s usa date civili corrette anche con cambio ora, anno o bisestile',async(giorno,settimana,mese)=>{
  app(giorno,'riepilogo');await screen.findByRole('region',{name:'Riepilogo montato'});expect(screen.getByTestId('riepilogo-date')).toHaveTextContent(settimana);await voce('Mese');fireEvent.click(screen.getByRole('button',{name:'Ore e verifiche'}));await screen.findByRole('region',{name:'Riepilogo montato'});expect(screen.getByTestId('riepilogo-date')).toHaveTextContent(mese);await voce('Settimana');fireEvent.click(screen.getByRole('button',{name:'Ore e verifiche'}));await screen.findByRole('region',{name:'Riepilogo montato'});expect(screen.getByTestId('riepilogo-date')).toHaveTextContent(settimana);
 });
 it('il cambio azienda rimonta il form Periodo e cancella il comando della precedente',async()=>{
  const el=app();fireEvent.click(await screen.findByRole('button',{name:'Comando ripeti dal catalogo'}));await screen.findByRole('region',{name:'Periodo montato'});fireEvent.change(screen.getByRole('textbox',{name:'Bozza nel periodo'}),{target:{value:'Bozza azienda A'}});expect(screen.getByTestId('comando-periodo')).toHaveTextContent('persona-demo');
  state.company='azienda-b';el.rerender(<Shell url="/azienda/commesse"/>);await screen.findByText('Azienda periodo: azienda-b');expect(screen.getByRole('textbox',{name:'Bozza nel periodo'})).toHaveValue('');await waitFor(()=>expect(screen.getByTestId('comando-periodo')).toHaveTextContent('null'));expect(state.salva).not.toHaveBeenCalled();
 });
 it('l’apertura di giorno e cantiere dal riepilogo usa le navigazioni del gestionale',async()=>{
  app('2026-12-02','riepilogo');fireEvent.click(await screen.findByRole('button',{name:'Apri giorno dal riepilogo'}));await waitFor(()=>expect(barra().getByRole('button',{name:'Giorno'})).toHaveAttribute('aria-pressed','true'));expect(screen.getByLabelText('Scegli il giorno')).toHaveValue('2026-12-14');await modo('Settimana','Ore e verifiche');fireEvent.click(await screen.findByRole('button',{name:'Apri cantiere dal riepilogo'}));expect(screen.getByTestId('indirizzo')).toHaveTextContent('/azienda/commesse/cantiere-demo');
 });
});


it('mantiene quattro voci e la stessa testata negli incarichi continuativi', async()=>{
 app(); await screen.findByRole('region',{name:'Tutti i cantieri montato'});
 expect(screen.getByRole('heading',{level:1,name:'Programmazione'})).toBeVisible();
 expect(barra().getAllByRole('button').map(b=>b.textContent).slice(0,4)).toEqual(['Giorno','Settimana','Mese','Incarichi']);
 expect(barra().getByRole('button',{name:'Incarichi'})).toHaveAttribute('aria-pressed','true');
 expect(screen.getByText('Giorno da preparare:')).toBeVisible();
 expect(screen.queryByText('È sera e domani non è ancora preparato.')).toBeNull();
 expect(screen.queryByRole('button',{name:'Prepara domani'})).toBeNull();
 expect(screen.queryByRole('button',{name:'Pubblica'})).toBeNull();
 await voce('Giorno');
 expect(screen.getByRole('heading',{level:1,name:'Programmazione'})).toBeVisible();
 expect(screen.getByTestId('indirizzo')).toHaveTextContent('vista_programmazione=lavagna');
 expect(screen.getByLabelText('Scegli il giorno')).toHaveValue('2026-12-02');
});
it('i modi di vedere il giorno stanno nella stessa riga e non cambiano la data', async()=>{
 app('2026-12-02','lavagna');
 const modi=within(screen.getByRole('group',{name:'Come vedere il giorno'}));
 expect(modi.getAllByRole('button').map(b=>b.textContent)).toEqual(['Schede','Orari','Persone','Mappa']);
 for(const nome of ['Orari','Persone','Mappa','Schede']){
  fireEvent.click(modi.getByRole('button',{name:nome}));
  await waitFor(()=>expect(screen.getByRole('button',{name:nome})).toHaveAttribute('aria-pressed','true'));
  expect(barra().getByRole('button',{name:'Giorno'})).toHaveAttribute('aria-pressed','true');
  expect(screen.getByLabelText('Scegli il giorno')).toHaveValue('2026-12-02');
 }
});

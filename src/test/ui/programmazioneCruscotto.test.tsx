import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CruscottoProgrammazione from '@/components/programmazione/CruscottoProgrammazione';
import { MieiCantieriProgrammati } from '@/components/campo/MieiCantieriProgrammati';
import { leggiCruscotto } from '@/lib/programmazione/cruscotto';
import { cruscottoData,cruscottoCompany as A,cruscottoOrder as O } from '@/test/fixtures/programmazioneCruscottoData';
const state=vi.hoisted(()=>({calls:[] as {name:string;args:Record<string,unknown>}[],noCost:false,bad:false,error:false,agendaMissing:false,agendaError:null as {code:string;message:string}|null}));
vi.mock('@/hooks/useOperai',()=>({oggiRoma:()=> '2026-12-02'}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:'a0000000-0000-4000-a000-000000000003'},profile:{company_id:'a0000000-0000-4000-a000-000000000001'},effectiveCompany:{id:'a0000000-0000-4000-a000-000000000001'}})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:async(name:string,args:Record<string,unknown>):Promise<{data:unknown;error:{code?:string;message:string}|null}>=>{
 state.calls.push({name,args});
 if(state.error)return{data:null,error:{message:'Accesso negato'}};
 if(name==='programmazione_miei_cantieri_periodo'){
  if(state.agendaError)return{data:null,error:state.agendaError};
  if(state.agendaMissing)return{data:null,error:{code:'PGRST202',message:'Could not find the function public.programmazione_miei_cantieri_periodo(p_al, p_dal, p_filtro, p_limite, p_offset) in the schema cache'}};
  const future=args.p_filtro==='domani';
  return{data:{cantieri:[{id:O,codice:'C-01',titolo:'Milano',indirizzo:'Via Demo',accessibile_oggi:!future,giorni:['2026-12-03'],origini:['incarico'],oggi:!future,domani:future,prossimi:true,in_ritardo:false,sovrapposizione:false}],totale:1,conteggi:{oggi:1,domani:1,prossimi:1,assegnati:1,attenzione:0},offset:0,limite:50},error:null};
 }
 if(state.bad)return{data:{persone:'errato'},error:null};
 const data=cruscottoData();data.costi_visibili=!state.noCost;
 const f=args.p_filtri as Record<string,unknown>;
 if(f.persona_id){data.persone[0].giorni=[{giorno:'2026-11-30',previste:8,hr:8,rapportini:8,effettive:8,capacita:8}];data.persone[0].incarichi=[{order_id:O,codice:'C-01',titolo:'Milano',ruolo:'responsabile',ruolo_nome:'Responsabile di cantiere',responsabile:true,dal:null,al:null,origine:'incarico'}];}
 if(f.anomalia&&f.anomalia!=='materiali'){data.anomalie=[];data.totali.anomalie=0;}
 return{data,error:null};
}}}));
afterEach(cleanup);
beforeEach(()=>{state.calls=[];state.noCost=false;state.bad=false;state.error=false;state.agendaMissing=false;state.agendaError=null;});
function shell(child:React.ReactNode,url="/"){return <MemoryRouter initialEntries={[url]}><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}})}>{child}</QueryClientProvider></MemoryRouter>;}
function app(props:Partial<React.ComponentProps<typeof CruscottoProgrammazione>>={}){return render(shell(<CruscottoProgrammazione companyId={A} dal="2026-11-30" al="2026-12-06" {...props}/>));}
describe('Cruscotto: dettagli nativi, dati mancanti e filtri reali',()=>{
 it('KPI avvia filtro server; persona apre giorni e incarichi verificabili',async()=>{const open=vi.fn();app({onApriGiorno:open});await screen.findByText('Mario Rossi');fireEvent.click(screen.getByRole('button',{name:/Ore pianificate/}));await waitFor(()=>expect(state.calls.at(-1)?.args.p_filtri).toMatchObject({solo:'programmati'}));fireEvent.click(screen.getByRole('button',{name:'Mario Rossi'}));await screen.findByText('Giorni di Mario Rossi');expect(screen.getByText(/Incarichi attuali e futuri/)).toHaveTextContent('1 cantieri');fireEvent.click(screen.getByRole('button',{name:'Apri giornata 30 nov'}));expect(open).toHaveBeenCalledWith('2026-11-30');});
 it('comando parent seleziona davvero le evidenze e cambia filtro',async()=>{app({filtroAnomalia:'materiali'});await screen.findByText('Materiale richiesto');expect(screen.getByRole('combobox',{name:'Tipo di verifica'})).toHaveValue('materiali');expect(state.calls.at(-1)?.args.p_filtri).toMatchObject({anomalia:'materiali'});fireEvent.change(screen.getByRole('combobox',{name:'Tipo di verifica'}),{target:{value:'rapportino_atteso'}});await screen.findByText('Nessun risultato per i filtri selezionati.');expect(state.calls.at(-1)?.args.p_filtri).toMatchObject({anomalia:'rapportino_atteso'});});
 it('costo nascosto anche se la risposta porta accidentalmente un valore',async()=>{state.noCost=true;app();await screen.findByText('Mario Rossi');fireEvent.click(screen.getByRole('button',{name:'Cantieri'}));expect(screen.queryByText('Costo approvato')).not.toBeInTheDocument();expect(screen.queryByText(/200,00/)).not.toBeInTheDocument();});
 it('cambio intervallo reinizializza i filtri e non mantiene una persona estranea al periodo',async()=>{const el=app();await screen.findByText('Mario Rossi');fireEvent.click(screen.getByRole('button',{name:'Mario Rossi'}));await screen.findByText('Giorni di Mario Rossi');el.rerender(shell(<CruscottoProgrammazione companyId={A} dal="2026-12-01" al="2026-12-31"/>));await waitFor(()=>expect(state.calls.at(-1)?.args).toMatchObject({p_dal:'2026-12-01',p_filtri:{offset:0,limite:50}}));expect((state.calls.at(-1)?.args.p_filtri as Record<string,unknown>).persona_id).toBeUndefined();});
 it('risposta malformata mostra un errore, senza inventare indicatori',async()=>{state.bad=true;app();expect(await screen.findByRole('alert')).toHaveTextContent('Riepilogo non disponibile');expect(screen.queryByText('Ore pianificate')).not.toBeInTheDocument();});
 it('accetta gli id fuori dallo standard RFC: una persona sola non svuota la pagina',()=>{const d=cruscottoData();const id='d2000000-0000-0000-0000-000000000009';d.persone[0].id=id;expect(leggiCruscotto(d).persone[0].id).toBe(id);d.persone[0].id='non-un-id';expect(()=>leggiCruscotto(d)).toThrow();});
 it('contratto scarta campi sensibili e azioni non appartenenti al gestionale',()=>{const d=cruscottoData();expect(leggiCruscotto({...d,iban:'non deve uscire'})).not.toHaveProperty('iban');expect(()=>leggiCruscotto({...d,anomalie:[{...d.anomalie[0],azione_url:'https://evil.example'}]})).toThrow();});
});
describe('I miei cantieri: programma e incarichi, nessuna duplicazione azioni',()=>{
 it('futuro è consultabile senza collegamenti operativi anticipati',async()=>{render(shell(<MieiCantieriProgrammati/>));await screen.findByText('C-01 · Milano');expect(screen.getByRole('link',{name:'Apri'})).toHaveAttribute('href',`/campo/cantieri/${O}`);fireEvent.click(screen.getByRole('button',{name:/Domani/}));await screen.findByText('Accesso operativo dalla data prevista');expect(screen.queryByRole('link',{name:'Apri'})).not.toBeInTheDocument();expect(state.calls.at(-1)?.args.p_filtro).toBe('domani');expect(screen.queryByRole('button',{name:/timbra|prelievo|bolla/i})).not.toBeInTheDocument();});
 it('servizio non aggiornato mantiene l’elenco nativo preesistente',async()=>{state.agendaMissing=true;render(shell(<MieiCantieriProgrammati fallback={<p>Elenco nativo</p>}/>));expect(await screen.findByText('Elenco nativo')).toBeInTheDocument();expect(screen.queryByRole('alert')).not.toBeInTheDocument();});
 it.each([
  {code:'42883',message:'function private.programmazione_dipendenza_interna(uuid) does not exist'},
  {code:'PGRST202',message:'Could not find the function public.un_altro_endpoint() in the schema cache'},
 ])('dipendenza o endpoint diverso assente non viene mascherato dal fallback ($code)',async(error)=>{state.agendaError=error;render(shell(<MieiCantieriProgrammati fallback={<p>Elenco nativo</p>}/>));expect(await screen.findByRole('alert')).toHaveTextContent('Non riesco a leggere gli incarichi');expect(screen.queryByText('Elenco nativo')).not.toBeInTheDocument();});
 it('solo errore PostgreSQL dell’endpoint esatto consente il fallback',async()=>{state.agendaError={code:'42883',message:'function public.programmazione_miei_cantieri_periodo(date, date, text, integer, integer) does not exist'};render(shell(<MieiCantieriProgrammati fallback={<p>Elenco nativo</p>}/>));expect(await screen.findByText('Elenco nativo')).toBeInTheDocument();});
});

it('link del promemoria apre Domani e legge esattamente il giorno indicato',async()=>{
 render(shell(<MieiCantieriProgrammati/>,"/campo?programma=2026-12-03"));await screen.findByText('C-01 · Milano');expect(screen.getByRole('button',{name:/Domani/})).toHaveAttribute('aria-pressed','true');expect(state.calls.at(-1)?.args).toMatchObject({p_dal:'2026-12-03',p_al:'2026-12-03',p_filtro:'domani'});expect(screen.getByText(/Programma del 3 dicembre 2026/)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:/Assegnati/}));await waitFor(()=>expect(state.calls.at(-1)?.args).toMatchObject({p_dal:'2026-12-02',p_al:'2027-01-01',p_filtro:'assegnati',p_offset:0}));
});
it('link incarichi apre Assegnati senza cambiare identità o concedere accessi',async()=>{
 render(shell(<MieiCantieriProgrammati/>,"/campo?cantieri=assegnati&company_id=estranea"));await screen.findByText('C-01 · Milano');expect(screen.getByRole('button',{name:/Assegnati/})).toHaveAttribute('aria-pressed','true');expect(state.calls.at(-1)?.args.p_filtro).toBe('assegnati');expect(state.calls.at(-1)?.args).not.toHaveProperty('company_id');
});
it('dal telefono: tre cantieri subito, e quello non ancora aperto non è un collegamento',async()=>{
 const largo=Object.getOwnPropertyDescriptor(window,'innerWidth')!;Object.defineProperty(window,'innerWidth',{configurable:true,writable:true,value:390});
 try{render(shell(<MieiCantieriProgrammati/>));expect(await screen.findByRole('link',{name:/Milano/})).toHaveAttribute('href',`/campo/cantieri/${O}`);
  fireEvent.click(screen.getByRole('button',{name:/Domani/}));await screen.findByText(/si apre il giorno del lavoro/);expect(screen.queryByRole('link',{name:/Milano/})).not.toBeInTheDocument();
 }finally{Object.defineProperty(window,'innerWidth',largo);}
});

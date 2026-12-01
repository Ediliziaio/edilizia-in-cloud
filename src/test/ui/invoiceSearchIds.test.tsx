import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useInvoiceSearchIds, type InvoiceSearchDirection } from '@/hooks/useInvoiceSearch';

type RpcResult = { data: unknown; error: { code: string } | null };
const state = vi.hoisted(() => ({
  company: 'demo-2', user: 'user-a', role: 'company_admin',
  calls: [] as { args: Record<string, unknown>; signal: AbortSignal }[],
  respond: null as null | ((args: Record<string, unknown>, signal: AbortSignal) => Promise<RpcResult> | RpcResult),
}));
vi.mock('@/hooks/useEffectiveCompanyId', () => ({ useEffectiveCompanyId: () => state.company }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: state.user }, role: state.role, userRoles: [state.role] }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (_name: string, args: Record<string, unknown>) => ({ abortSignal: (signal: AbortSignal) => {
  state.calls.push({ args, signal });
  return Promise.resolve(state.respond?.(args, signal) ?? { data: { results: [], hasMore: false }, error: null });
} }) } }));
const resultPage = (rows: {id:string;source:string}[], hasMore = false): RpcResult => ({data:{results:rows,hasMore},error:null});
const rows = (offset: number, count: number, source = 'ricevute') => Array.from({length:count}, (_, index) => ({id:`document-${offset + index}`,source}));
function setup(initial = 'cemento', direction: InvoiceSearchDirection = 'ricevute', contextQuery = '') {
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  function Harness() {
    const [text, setText] = useState(initial);
    const search = useInvoiceSearchIds(text, direction, true, contextQuery);
    return <><input aria-label="Barra originale" value={text} onChange={event => setText(event.target.value)} />
      {search.ids && <output aria-label="Identificativi completi">{[...search.ids].join(',')}</output>}
      {search.sourceIds && <output aria-label="Origini complete">{[...search.sourceIds].join(',')}</output>}
      {(search.isFetching || search.waiting) && <p role="status">Ricerca in corso</p>}
      {search.error && <p role="alert">{search.error instanceof Error ? search.error.message : 'Errore'}</p>}
      {!!search.errors.length && <p role="alert">{search.errors.join(' ')}</p>}
    </>;
  }
  const element = () => <QueryClientProvider client={client}><Harness /></QueryClientProvider>;
  const view = render(element());
  return {...view,client,redraw:() => view.rerender(element())};
}
beforeEach(() => { state.company='demo-2'; state.user='user-a'; state.role='company_admin'; state.calls=[]; state.respond=null; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('identificativi completi per filtrare la tabella originale', () => {
  it('legge tutte le pagine da100, include la corrispondenza finale e non pubblica dati parziali', async () => {
    let releaseSecond: ((value: RpcResult) => void) | undefined;
    state.respond = args => {
      const offset = Number(args.p_offset);
      if (offset === 0) return resultPage(rows(0,100),true);
      if (offset === 100) return new Promise(resolve => { releaseSecond=resolve; });
      return resultPage([{id:'last-match',source:'ricevute'}]);
    };
    setup();
    await waitFor(() => expect(state.calls).toHaveLength(2));
    expect(screen.queryByLabelText('Identificativi completi')).toBeNull();
    await act(async () => releaseSecond!(resultPage(rows(100,100),true)));
    const output = await screen.findByLabelText('Identificativi completi');
    expect(output.textContent!.split(',')).toHaveLength(201);
    expect(output).toHaveTextContent('last-match');
    expect(state.calls.map(call => call.args.p_offset)).toEqual([0,100,200]);
    expect(state.calls.every(call => call.args.p_limit===100)).toBe(true);
    expect(state.calls.every(call => (call.args.p_query as {mode?:string}).mode==='ids')).toBe(true);
  });
  it('accetta anche la risposta completa del backend precedente senza usare le anteprime', async () => {
    state.respond=()=>({data:{results:[{id:'legacy-document',source:'ricevute',numero:'42',data:'2026-12-01',controparte:'Fornitore',totale:100,matches:[{field:'riga',line:1,text:'cemento'}],score:100}],hasMore:false,coverage:{partial:true}},error:null});
    const view=setup();
    expect(await screen.findByLabelText('Identificativi completi')).toHaveTextContent(/^legacy-document$/);
    expect(state.calls[0].args.p_query).toMatchObject({mode:'ids',raw:'cemento'});
    const cached=view.client.getQueryCache().getAll()[0].state.data;
    expect(cached).toEqual({ids:['legacy-document'],sourceIds:['ricevute:legacy-document']});
  });
  it('un errore di permesso nella seconda pagina non espone neanche la prima', async () => {
    state.respond = args => Number(args.p_offset) === 0 ? resultPage(rows(0,100),true) : {data:null,error:{code:'42501'}};
    setup();
    expect(await screen.findByRole('alert')).toHaveTextContent('non autorizzato');
    expect(screen.queryByLabelText('Identificativi completi')).toBeNull();
    expect(state.calls).toHaveLength(2);
  });
  it('annulla la richiesta vecchia durante il ciclo e ignora le sue pagine quando cambia il testo', async () => {
    let oldSignal: AbortSignal | undefined;
    state.respond = (args, signal) => {
      if ((args.p_query as {raw:string}).raw === 'cemento') {
        if (Number(args.p_offset) === 0) return resultPage(rows(0,100),true);
        oldSignal=signal;
        return new Promise(resolve => signal.addEventListener('abort',() => resolve({data:null,error:{code:'cancelled'}})));
      }
      return resultPage([{id:'new-match',source:'ricevute'}]);
    };
    setup();
    await waitFor(() => expect(state.calls).toHaveLength(2));
    fireEvent.change(screen.getByRole('textbox',{name:'Barra originale'}),{target:{value:'tubi'}});
    await waitFor(() => expect(oldSignal?.aborted).toBe(true));
    expect(screen.queryByLabelText('Identificativi completi')).toBeNull();
    expect(await screen.findByLabelText('Identificativi completi')).toHaveTextContent(/^new-match$/);
  });
  it('una query non valida non chiama RPC e non diventa un falso elenco vuoto', async () => {
    setup('anno:nonvalido');
    expect(await screen.findByRole('alert')).toHaveTextContent('Anno non valido');
    expect(state.calls).toHaveLength(0);
    expect(screen.queryByLabelText('Identificativi completi')).toBeNull();
  });
  it('distingue zero corrispondenze complete da ricerca non completata', async () => {
    state.respond = () => resultPage([]);
    setup();
    expect(await screen.findByLabelText('Identificativi completi')).toBeEmptyDOMElement();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('si ferma esplicitamente prima di richiedere un offset superiore a10000 senza restituire il prefisso', async () => {
    state.respond = args => resultPage(rows(Number(args.p_offset),100),true);
    setup();
    expect(await screen.findByRole('alert')).toHaveTextContent('Aggiungi un termine o un filtro');
    expect(state.calls).toHaveLength(101);
    expect(state.calls.at(-1)?.args.p_offset).toBe(10000);
    expect(screen.queryByLabelText('Identificativi completi')).toBeNull();
  });
  it('mantiene identità di fonte distinta anche quando due archivi hanno lo stesso UUID', async () => {
    state.respond = () => resultPage([{id:'shared-uuid',source:'native'},{id:'shared-uuid',source:'importate'}]);
    setup('cemento','emesse');
    expect(await screen.findByLabelText('Identificativi completi')).toHaveTextContent(/^shared-uuid$/);
    expect(screen.getByLabelText('Origini complete')).toHaveTextContent('native:shared-uuid,importate:shared-uuid');
  });
  it('il refetch dopo revoca non lascia a vista gli identificativi già in cache', async () => {
    state.respond = () => resultPage([{id:'private-match',source:'ricevute'}]);
    const view=setup();
    expect(await screen.findByLabelText('Identificativi completi')).toHaveTextContent('private-match');
    state.respond = () => ({data:null,error:{code:'42501'}});
    await view.client.invalidateQueries({queryKey:['invoice-search-v3']});
    expect(await screen.findByRole('alert')).toHaveTextContent('non autorizzato');
    expect(screen.queryByLabelText('Identificativi completi')).toBeNull();
  });
  it('annulla il ciclo al cambio azienda e non trasferisce corrispondenze precedenti', async () => {
    let firstSignal: AbortSignal | undefined;
    state.respond = (args,signal) => {
      if (args.p_company_id==='demo-2') { firstSignal=signal; return new Promise(resolve => signal.addEventListener('abort',()=>resolve({data:null,error:{code:'cancelled'}}))); }
      return resultPage([{id:'tenant-b-match',source:'ricevute'}]);
    };
    const view=setup();
    await waitFor(() => expect(state.calls).toHaveLength(1));
    state.company='tenant-b'; view.redraw();
    await waitFor(() => expect(firstSignal?.aborted).toBe(true));
    expect(await screen.findByLabelText('Identificativi completi')).toHaveTextContent(/^tenant-b-match$/);
  });
  it('passa il contesto anno insieme ai termini e rifiuta pagine incomplete con hasMore', async () => {
    state.respond = () => resultPage(rows(0,50),true);
    setup('cemento','ricevute','anno:2026');
    expect(await screen.findByRole('alert')).toHaveTextContent('pagina non valida');
    expect(state.calls[0].args.p_query).toMatchObject({terms:['cemento'],filters:[{field:'anno',operator:':',value:'2026'}]});
    expect(screen.getByRole('textbox',{name:'Barra originale'})).toHaveValue('cemento');
    expect(screen.queryByLabelText('Identificativi completi')).toBeNull();
  });
  it('il timeout interrompe la singola chiamata e non pubblica identificativi incompleti', async () => {
    vi.useFakeTimers();
    let requestSignal: AbortSignal | undefined;
    state.respond = (_args, signal) => {
      requestSignal=signal;
      return new Promise(resolve => signal.addEventListener('abort',()=>resolve({data:null,error:{code:'cancelled'}})));
    };
    setup();
    await act(async () => { await Promise.resolve(); });
    expect(state.calls).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(12_001); });
    expect(requestSignal?.aborted).toBe(true);
    expect(screen.getByRole('alert')).toHaveTextContent('timeout');
    expect(screen.queryByLabelText('Identificativi completi')).toBeNull();
  });

  it('riabilitare una pagina lasciata inattiva dopo mezzanotte usa il giorno italiano corrente già nella prima RPC', async () => {
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(new Date('2026-12-01T22:50:00Z'));
    state.respond = () => resultPage([]);
    let enabled=false;
    const client = new QueryClient();
    function IdlePage() {
      const search=useInvoiceSearchIds('periodo:ultimi-30-giorni','ricevute',enabled);
      return <p>{search.ids ? 'Completato' : 'In attesa'}</p>;
    }
    const element = () => <QueryClientProvider client={client}><IdlePage /></QueryClientProvider>;
    const view=render(element());
    expect(state.calls).toHaveLength(0);
    vi.setSystemTime(new Date('2026-12-01T23:10:00Z'));
    enabled=true; view.rerender(element());
    await waitFor(() => expect(state.calls).toHaveLength(1));
    expect(state.calls[0].args.p_query).toMatchObject({filters:[
      {field:'data_emissione',operator:'>=',value:'2026-11-03'},
      {field:'data_emissione',operator:'<=',value:'2026-12-02'},
    ]});
    const {mode,...payload} = state.calls[0].args.p_query as Record<string,unknown>;
    expect(mode).toBe('ids');
    expect(payload).toEqual(client.getQueryCache().getAll().at(-1)?.queryKey[8]);
    expect(client.getQueryCache().getAll().at(-1)?.queryKey[8]).not.toHaveProperty('mode');
  });

});

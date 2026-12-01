import { useState } from "react";
import { emptySearchCriteria } from "../../../shared/search/criteria";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { InvoiceSearchButton, InvoiceSearchDialog, InvoiceSearchField, InvoiceSearchInline, InvoiceSearchSnippet } from "@/components/fatturazione/InvoiceSearchDialog";
import { invoiceSearchUrl, invoiceSearchOriginUrl, type InvoiceSearchOrigin, type InvoiceSearchResult } from "@/hooks/useInvoiceSearch";

const state = vi.hoisted(() => ({
  company: "demo-2", user: "user-a", role: "company_admin", calls: [] as { args: Record<string, unknown>; signal: AbortSignal }[],
  response: { data: { results: [], hasMore: false, coverage: {} }, error: null } as { data: unknown; error: null | { code: string } },
  pending: false,
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => state.company }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: state.user }, role: state.role, userRoles: [state.role] }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (text: string, values?: Record<string, string | number>) => text.replace(/\{([^}]+)\}/g, (_, key: string) => String(values?.[key] ?? key)) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (_name: string, args: Record<string, unknown>) => ({ abortSignal: (signal: AbortSignal) => {
  state.calls.push({ args, signal });
  if (state.pending) return new Promise(resolve => signal.addEventListener("abort", () => resolve({ data: null, error: { code: "aborted" } })));
  return Promise.resolve(state.response);
} }) } }));
const preferenceKeys = () => Array.from({length:localStorage.length}, (_, index) => localStorage.key(index)).filter((key): key is string => key !== null && key.startsWith('eic:invoice-search:'));
const preferenceContents = () => preferenceKeys().map(key => localStorage.getItem(key) ?? '').join('');
const result: InvoiceSearchResult = { id: "doc-1", source: "ricevute", numero: "128", data: "2026-01-02", controparte: "Rossi", totale: 100, stato: "pagata", score: 100, matches: [{ field: "line", line: 7, text: '<img src=x onerror="alert(1)"> Tubo 20x20' }] };
function setup(query = "tubi 20x20") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const element = () => <QueryClientProvider client={client}><MemoryRouter><InvoiceSearchDialog open onOpenChange={vi.fn()} direction="ricevute" initialQuery={query} /></MemoryRouter></QueryClientProvider>;
  const rendered = render(element());
  return { ...rendered, client, redraw: () => rendered.rerender(element()) };
}
function setupInline(initial = '', options: { contextQuery?: string; scopeDescription?: string; onUnavailable?: () => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Host() {
    const [query, setQuery] = useState(initial);
    return <><input aria-label="Barra originale" value={query} onChange={event => setQuery(event.target.value)} /><InvoiceSearchInline query={query} onQueryChange={setQuery} direction="ricevute" {...options} /></>;
  }
  const element = () => <QueryClientProvider client={client}><MemoryRouter><Host /></MemoryRouter></QueryClientProvider>;
  const rendered = render(element());
  return { ...rendered, client, redraw: () => rendered.rerender(element()) };
}
beforeAll(() => {
  // Radix Select uses real browser pointer capture and layout APIs absent in jsdom.
  HTMLElement.prototype.hasPointerCapture ??= () => false;
  HTMLElement.prototype.setPointerCapture ??= () => {};
  HTMLElement.prototype.releasePointerCapture ??= () => {};
  HTMLElement.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  localStorage.clear();
  state.company = "demo-2"; state.user = "user-a"; state.role = "company_admin"; state.calls = []; state.pending = false;
  state.response = { data: { results: [], hasMore: false, coverage: {} }, error: null };
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("ricerca fatture locale", () => {
  it("evidenzia soltanto token letterali interi mantenendo HTML e codici originali come testo", () => {
    const text = '<img src=x> Vite M8 M80 20x20';
    const { container } = render(<InvoiceSearchSnippet text={text} terms={['m8', '20x20']} />);
    expect(container.textContent).toBe(text);
    expect([...container.querySelectorAll('mark')].map(mark => mark.textContent)).toEqual(['M8', '20x20']);
    expect(container.querySelector('img')).toBeNull();
  });
  it("distingue la nota di credito dalla fattura nei risultati", async () => {
    state.response.data = { results: [{ ...result, tipo: 'TD04' }], hasMore: false, coverage: {} };
    setup();
    expect(await screen.findByText(/^Nota di credito 128/)).toBeInTheDocument();
    expect(screen.queryByText('Fattura 128')).not.toBeInTheDocument();
  });
  it("spiega ambito, posizione originale e apre la fattura corretta senza interpretare HTML", async () => {
    state.response.data = { results: [result], hasMore: false, coverage: {} };
    setup();
    expect(screen.getByText(/tutti gli anni/)).toBeInTheDocument();
    expect((await screen.findByText(/<img src=x/)).textContent).toBe(result.matches[0].text);
    expect(screen.getByText(/Trovato in:/).textContent).toContain("Riga 7");
    expect(document.querySelector("img[src=x]")).toBeNull();
    expect(screen.getByRole("link", { name: /Apri fattura/ })).toHaveAttribute("href", "/azienda/documenti/fatture-ricevute?fattura=doc-1");
    expect(state.calls[0].args).toMatchObject({ p_company_id: "demo-2", p_limit: 25, p_offset: 0 });
  });
  it("paginazione server e nuova ricerca ripartono dalla prima pagina", async () => {
    state.response.data = { results: [result], hasMore: true, coverage: {} };
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Successiva" }));
    await waitFor(() => expect(state.calls.at(-1)?.args.p_offset).toBe(25));
    fireEvent.change(screen.getByRole("textbox", { name: "Cerca nelle fatture, nelle righe e nei riferimenti" }), { target: { value: "cemento" } });
    expect(screen.queryByText("Rossi")).toBeNull();
    await waitFor(() => expect(state.calls.at(-1)?.args).toMatchObject({ p_offset: 0, p_query: { terms: ["cemento"] } }));
  });
  it("un errore di installazione non diventa un falso nessun risultato", async () => {
    state.response = { data: null, error: { code: "PGRST202" } };
    setup();
    expect(await screen.findByRole("alert")).toHaveTextContent("non è installato");
    expect(screen.queryByText(/^Nessun risultato/)).toBeNull();
  });
  it("rende visibile la copertura parziale anche senza risultati", async () => {
    state.response.data = { results: [], hasMore: false, coverage: { partial: true, limitations: ["Testo allegati non ancora indicizzato"] } };
    setup();
    expect(await screen.findByText(/Copertura parziale:/)).toBeInTheDocument();
    expect(screen.getByText(/Nessun risultato nei contenuti attualmente ricercabili/)).toBeInTheDocument();
  });
  it("rifiuta query non valide senza una RPC", async () => {
    setup("anno:xyz");
    expect(await screen.findByRole("alert")).toHaveTextContent("Anno non valido");
    expect(state.calls).toHaveLength(0);
  });
  it("annulla la richiesta al cambio azienda e non mostra i risultati precedenti", async () => {
    state.pending = true;
    const view = setup();
    await waitFor(() => expect(state.calls).toHaveLength(1));
    const first = state.calls[0].signal;
    state.company = "demo-other";
    view.redraw();
    await waitFor(() => expect(first.aborted).toBe(true));
    expect(state.calls.at(-1)?.args.p_company_id).toBe("demo-other");
    expect(screen.queryByText("Rossi")).toBeNull();
  });
  it("isola anche l'identità utente nelle chiavi della cache", async () => {
    const view = setup();
    await waitFor(() => expect(state.calls).toHaveLength(1));
    state.user = "user-b";
    view.redraw();
    await waitFor(() => expect(state.calls).toHaveLength(2));
    const keys = view.client.getQueryCache().getAll().map(query => JSON.stringify(query.queryKey));
    expect(keys.some(key => key.includes("user-b"))).toBe(true);
  });
  it("resta nascosta quando il flag locale non è attivo", () => {
    vi.stubEnv("VITE_SEARCH_ENGINE_V3", "0");
    render(<InvoiceSearchButton direction="ricevute" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("con il flag locale la barra resta un input e offre una ricerca avanzata facoltativa", async () => {
    vi.stubEnv("VITE_SEARCH_ENGINE_V3", "1");
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><MemoryRouter><InvoiceSearchField initialQuery="tubi" direction="ricevute"><input aria-label="Vecchia ricerca" /></InvoiceSearchField></MemoryRouter></QueryClientProvider>);
    expect(screen.getByLabelText("Vecchia ricerca")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ricerca avanzata" }));
    expect(await screen.findByRole("textbox", { name: "Cerca nelle fatture, nelle righe e nei riferimenti" })).toHaveValue("tubi");
  });
  it("le emesse importate e native hanno percorsi diversi", () => {
    expect(invoiceSearchUrl({ ...result, source: "invoices" }, "emesse")).toBe("/azienda/documenti/importata/doc-1");
    expect(invoiceSearchUrl({ ...result, source: "documenti_fiscali" }, "emesse")).toBe("/azienda/documenti/doc-1/dettaglio");
  });
  it("ripristina il campo precedente se il nuovo motore non è installato", async () => {
    vi.stubEnv("VITE_SEARCH_ENGINE_V3", "1");
    state.response = { data: null, error: { code: 'PGRST202' } };
    const client = new QueryClient();
    const onSimpleSearchQuery = vi.fn();
    render(<QueryClientProvider client={client}><MemoryRouter><InvoiceSearchField initialQuery="tubi" direction="ricevute" onSimpleSearchQuery={onSimpleSearchQuery}><input aria-label="Vecchia ricerca" /></InvoiceSearchField></MemoryRouter></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Ricerca avanzata' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Cerca nelle fatture, nelle righe e nei riferimenti' }), { target: { value: 'cemento' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Usa la ricerca semplice dell’elenco' }));
    expect(onSimpleSearchQuery).toHaveBeenCalledWith('cemento');
    expect(screen.getByLabelText('Vecchia ricerca')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ricerca avanzata' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it("applica date visuali e residuo come filtri tipizzati, senza cambiare termini", async () => {
    setup("cemento");
    fireEvent.click(screen.getByText("Date, residuo e ricerche salvate"));
    fireEvent.change(screen.getByLabelText("Data iniziale"), { target: { value: "2026-11-01" } });
    fireEvent.change(screen.getByLabelText("Data finale"), { target: { value: "2026-11-30" } });
    fireEvent.change(screen.getByLabelText("Residuo da pagare/incassare"), { target: { value: "20,01" } });
    await waitFor(() => expect((state.calls.at(-1)?.args.p_query as {filters: unknown[]}).filters).toEqual([
      {field:'residuo',operator:'>',value:'20.01'},
      {field:'data_emissione',operator:'>=',value:'2026-11-01'},
      {field:'data_emissione',operator:'<=',value:'2026-11-30'},
    ]));
  });
  it("salva e riapplica solo i criteri, isolando la ricerca al cambio ruolo", async () => {
    const view = setup("cemento");
    fireEvent.click(screen.getByText("Date, residuo e ricerche salvate"));
    fireEvent.change(screen.getByLabelText("Nome della ricerca salvata"), { target: { value: "Acquisti cemento" } });
    fireEvent.click(screen.getByRole('button', { name: 'Salva criteri' }));
    expect(screen.getByRole('button', {name:'Acquisti cemento'})).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', {name:'Cerca nelle fatture, nelle righe e nei riferimenti'}), {target:{value:'tubi'}});
    fireEvent.click(screen.getByRole('button', {name:'Acquisti cemento'}));
    expect(screen.getByRole('textbox', {name:'Cerca nelle fatture, nelle righe e nei riferimenti'})).toHaveValue('cemento');
    expect(preferenceContents()).not.toContain('matches');
    state.role = 'reader'; view.redraw();
    expect(screen.queryByRole('button', {name:'Acquisti cemento'})).toBeNull();
    expect(screen.queryByText('Rossi')).toBeNull();
  });
  it("ricorda i criteri solo dopo scelta esplicita e li elimina disattivandola", async () => {
    const first = setup("cemento");
    fireEvent.click(screen.getByText("Date, residuo e ricerche salvate"));
    fireEvent.click(screen.getByRole('checkbox', {name:'Ricorda questi criteri su questo dispositivo'}));
    first.unmount();
    const second = setup("");
    expect(screen.getByRole('textbox', {name:'Cerca nelle fatture, nelle righe e nei riferimenti'})).toHaveValue('cemento');
    fireEvent.click(screen.getByText("Date, residuo e ricerche salvate"));
    fireEvent.click(screen.getByRole('checkbox', {name:'Ricorda questi criteri su questo dispositivo'}));
    second.unmount(); setup("");
    expect(screen.getByRole('textbox', {name:'Cerca nelle fatture, nelle righe e nei riferimenti'})).toHaveValue('');
  });
  it("rende esplicita la provenienza DDT senza presentare merce come fatturata", async () => {
    const origin: InvoiceSearchOrigin = {kind:'ddt',id:'ddt-1',label:'DDT 45',url:'/azienda/ddt/ddt-1',relation:'esplicita',content:'riga'};
    state.response.data = {results:[{...result,matches:[{field:'ddt_collegato',line:2,text:'Tubi 20x20',origin}]}],hasMore:false,coverage:{}};
    setup();
    expect(await screen.findByText(/non prova che l’articolo sia stato consegnato, fatturato o pagato/)).toBeInTheDocument();
    expect(screen.getByRole('link',{name:'Apri origine: DDT 45'})).toHaveAttribute('href','/azienda/ddt/ddt-1');
    expect(invoiceSearchOriginUrl({...origin,url:'https://evil.invalid'})).toBeNull();
    expect(invoiceSearchOriginUrl({...origin,url:'//evil.invalid'})).toBeNull();
    expect(invoiceSearchOriginUrl({...origin,url:'javascript:alert(1)'})).toBeNull();
    expect(invoiceSearchOriginUrl({...origin,url:'/azienda/../../admin'})).toBeNull();
  });
  it("un errore temporaneo recupera con Riprova senza esiti falsi", async () => {
    state.response = {data:null,error:{code:'57014'}};
    setup();
    fireEvent.click(await screen.findByRole('button',{name:'Riprova'}));
    state.response = {data:{results:[result],hasMore:false,coverage:{}},error:null};
    fireEvent.click(await screen.findByRole('button',{name:'Riprova'}));
    expect(await screen.findByText('Rossi')).toBeInTheDocument();
  });

  it("una revoca durante la rilettura nasconde anche eventuali risultati già in cache", async () => {
    state.response = {data:{results:[result],hasMore:false,coverage:{}},error:null};
    const view = setup();
    expect(await screen.findByText('Rossi')).toBeInTheDocument();
    state.response = {data:null,error:{code:'42501'}};
    await view.client.invalidateQueries({queryKey:['invoice-search-v3']});
    expect(await screen.findByRole('alert')).toHaveTextContent('Non hai accesso');
    expect(screen.queryByText('Rossi')).toBeNull();
  });
  it("il cambio azienda annulla la richiesta e non mostra nomi o criteri salvati dell'azienda precedente", async () => {
    const view = setup('cemento');
    fireEvent.click(screen.getByText('Date, residuo e ricerche salvate'));
    fireEvent.change(screen.getByLabelText('Nome della ricerca salvata'),{target:{value:'Privato azienda A'}});
    fireEvent.click(screen.getByRole('button',{name:'Salva criteri'}));
    fireEvent.click(screen.getByRole('checkbox',{name:'Ricorda questi criteri su questo dispositivo'}));
    state.pending = true;
    fireEvent.change(screen.getByRole('textbox',{name:'Cerca nelle fatture, nelle righe e nei riferimenti'}),{target:{value:'fornitore:riservato'}});
    await waitFor(() => expect((state.calls.at(-1)?.args.p_query as {raw:string}).raw).toBe('fornitore:riservato'));
    const pending = state.calls.at(-1)!.signal;
    state.company = 'demo-B'; view.redraw();
    await waitFor(() => expect(pending.aborted).toBe(true));
    expect(screen.queryByRole('button',{name:'Privato azienda A'})).toBeNull();
    expect(screen.getByRole('textbox',{name:'Cerca nelle fatture, nelle righe e nei riferimenti'})).toHaveValue('cemento');
    expect(screen.getByRole('checkbox',{name:'Ricorda questi criteri su questo dispositivo'})).not.toBeChecked();
  });

  it("mantiene filtri identici fra chiave cache e RPC a cavallo della mezzanotte italiana", async () => {
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(new Date('2026-12-01T22:59:00Z'));
    const view = setup('periodo:ultimi-30-giorni');
    await waitFor(() => expect(state.calls).toHaveLength(1));
    const firstQuery = state.calls[0].args.p_query;
    const firstKey = view.client.getQueryCache().getAll()[0].queryKey[8];
    expect(firstQuery).toEqual(firstKey);
    expect((firstQuery as {filters:{value:string}[]}).filters.at(-1)?.value).toBe('2026-12-01');
    vi.setSystemTime(new Date('2026-12-01T23:01:00Z'));
    await view.client.refetchQueries({queryKey:['invoice-search-v3']});
    expect(state.calls.at(-1)?.args.p_query).toEqual(firstKey);
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect((state.calls.at(-1)?.args.p_query as {filters:{value:string}[]}).filters.at(-1)?.value).toBe('2026-12-02'));
    expect(state.calls.at(-1)?.args.p_query).toEqual(view.client.getQueryCache().getAll().at(-1)?.queryKey[8]);
  });
  it("lo stato pagamento visuale invia il filtro canonico distinto dal residuo", async () => {
    setup('cemento');
    fireEvent.click(screen.getByText('Date, residuo e ricerche salvate'));
    const trigger = screen.getByRole('combobox',{name:'Stato pagamento'});
    fireEvent.pointerDown(trigger,{button:0,ctrlKey:false,pointerType:'mouse'});
    fireEvent.click(await screen.findByRole('option',{name:'Pagamento non previsto'}));
    await waitFor(() => expect((state.calls.at(-1)?.args.p_query as {filters:unknown[]}).filters).toContainEqual({field:'pagamento',operator:':',value:'non-previsto'}));
  });

  it("apre l'origine OCR del payload precedente senza URL usando il documento padre reale", async () => {
    const origin: InvoiceSearchOrigin = {kind:'allegato',id:'attachment-1',attachmentId:'attachment-1',analysisId:'analysis-1',label:'COLLAUDO-LOCALE-OCR.txt',relation:'esplicita',content:'ocr'};
    state.response.data = {results:[{...result,matches:[{field:'allegato_ocr',line:null,text:'QA-OCR-7788',origin}]}],hasMore:false,coverage:{}};
    setup('QA-OCR-7788');
    const link = await screen.findByRole('link',{name:'Apri origine: COLLAUDO-LOCALE-OCR.txt'});
    expect(link).toHaveAttribute('href','/azienda/documenti/fatture-ricevute?fattura=doc-1');
    expect(screen.getByText(/cerca il file COLLAUDO-LOCALE-OCR.txt nella sezione Allegati/)).toBeInTheDocument();
    expect(invoiceSearchOriginUrl({...origin,parentSource:'native',parentDocumentId:'native-1'})).toBe('/azienda/documenti/native-1/dettaglio');
    expect(invoiceSearchOriginUrl({...origin,parentSource:'importate',parentDocumentId:'import-1'})).toBe('/azienda/documenti/importata/import-1');
    expect(invoiceSearchOriginUrl(origin)).toBeNull();
  });
  it("apre il padre ricevuto tramite callback senza affidarsi al cambio query della stessa pagina", async () => {
    const origin: InvoiceSearchOrigin = {kind:'allegato',id:'file-1',label:'Scheda tecnica.pdf',relation:'esplicita',content:'metadata'};
    const invoice: InvoiceSearchResult = {...result,matches:[{field:'allegato_nome',line:null,text:'Scheda tecnica.pdf',origin}]};
    state.response.data = {results:[invoice],hasMore:false,coverage:{}};
    const onOpenDocument = vi.fn();
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><MemoryRouter><InvoiceSearchDialog open onOpenChange={vi.fn()} direction="ricevute" initialQuery="scheda" onOpenDocument={onOpenDocument} /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('link',{name:'Apri origine: Scheda tecnica.pdf'}));
    expect(onOpenDocument).toHaveBeenCalledWith(invoice);
  });
  it("la callback locale apre l'allegato originale, mantenendo distinti ID file e analisi", async () => {
    const origin: InvoiceSearchOrigin = {kind:'allegato',id:'file-1',attachmentId:'file-1',analysisId:'analysis-1',label:'Scheda tecnica.pdf',relation:'esplicita',content:'ocr'};
    state.response.data = {results:[{...result,matches:[{field:'allegato_ocr',line:null,text:'QA-OCR-7788',origin}]}],hasMore:false,coverage:{}};
    const onOpenOrigin = vi.fn(), onOpenDocument = vi.fn();
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><MemoryRouter><InvoiceSearchDialog open onOpenChange={vi.fn()} direction="ricevute" initialQuery="QA-OCR-7788" onOpenOrigin={onOpenOrigin} onOpenDocument={onOpenDocument} /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('link',{name:'Apri origine: Scheda tecnica.pdf'}));
    expect(onOpenOrigin).toHaveBeenCalledWith(origin);
    expect(onOpenOrigin.mock.calls[0][0].id).toBe('file-1');
    expect(onOpenOrigin.mock.calls[0][0].analysisId).toBe('analysis-1');
    expect(onOpenDocument).not.toHaveBeenCalled();
  });

  it("cerca digitando nella barra originale, senza dialog né secondo input di ricerca o cambio focus", async () => {
    state.response.data = {results:[result],hasMore:false,coverage:{}};
    setupInline();
    const input = screen.getByRole('textbox',{name:'Barra originale'});
    input.focus();
    fireEvent.change(input,{target:{value:'tubi 20x20'}});
    expect(await screen.findByText('Rossi')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('textbox',{name:'Cerca nelle fatture, nelle righe e nei riferimenti'})).toBeNull();
    expect(document.activeElement).toBe(input);
    expect(state.calls.at(-1)?.args.p_query).toMatchObject({terms:['tubo','20x20']});
    fireEvent.change(input,{target:{value:'cemento'}});
    expect(screen.queryByText('Rossi')).toBeNull();
    await waitFor(() => expect(state.calls.at(-1)?.args.p_query).toMatchObject({terms:['cemento']}));
    expect(screen.getByRole('textbox',{name:'Barra originale'})).toBe(input);
    expect(document.activeElement).toBe(input);
  });
  it("la ricerca inline annulla subito la query precedente mentre si continua a digitare", async () => {
    state.pending = true;
    setupInline('cemento');
    await waitFor(() => expect(state.calls).toHaveLength(1));
    const signal = state.calls[0].signal;
    fireEvent.change(screen.getByRole('textbox',{name:'Barra originale'}),{target:{value:'tubo'}});
    await waitFor(() => expect(signal.aborted).toBe(true));
    expect(screen.queryByText('Rossi')).toBeNull();
  });
  it("la ricerca inline riparte da pagina1 e conserva i filtri visuali quando cambia la barra", async () => {
    state.response.data = {results:[result],hasMore:true,coverage:{}};
    setupInline('tubo');
    fireEvent.click(await screen.findByRole('button',{name:'Successiva'}));
    await waitFor(() => expect(state.calls.at(-1)?.args.p_offset).toBe(25));
    fireEvent.click(screen.getByText('Date, residuo e ricerche salvate'));
    fireEvent.change(screen.getByLabelText('Data iniziale'),{target:{value:'2026-01-01'}});
    fireEvent.change(screen.getByRole('textbox',{name:'Barra originale'}),{target:{value:'cemento'}});
    await waitFor(() => expect(state.calls.at(-1)?.args).toMatchObject({p_offset:0,p_query:{terms:['cemento'],filters:[{field:'data_emissione',operator:'>=',value:'2026-01-01'}]}}));
    expect(screen.getByLabelText('Data iniziale')).toHaveValue('2026-01-01');
    expect(screen.getByText(/Filtri avanzati attivi:/)).toHaveTextContent('dal:2026-01-01');
  });
  it("il contesto dell'elenco filtra la RPC ma non modifica né salva il testo della barra", async () => {
    setupInline('cemento',{contextQuery:'anno:2026',scopeDescription:'Ricerca nelle fatture del 2026'});
    await waitFor(() => expect(state.calls.at(-1)?.args.p_query).toMatchObject({terms:['cemento'],filters:[{field:'anno',operator:':',value:'2026'}]}));
    expect(screen.getByText('Ricerca nelle fatture del 2026')).toBeInTheDocument();
    expect(screen.getByRole('textbox',{name:'Barra originale'})).toHaveValue('cemento');
    fireEvent.click(screen.getByText('Date, residuo e ricerche salvate'));
    fireEvent.change(screen.getByLabelText('Nome della ricerca salvata'),{target:{value:'Cemento'}});
    fireEvent.click(screen.getByRole('button',{name:'Salva criteri'}));
    expect(preferenceContents()).not.toContain('anno:2026');
  });
  it("solo motore mancante attiva il ripiego inline alla ricerca classica", async () => {
    const onUnavailable = vi.fn();
    state.response = {data:null,error:{code:'PGRST202'}};
    setupInline('cemento',{onUnavailable});
    expect(await screen.findByRole('alert')).toHaveTextContent('non è installato');
    await waitFor(() => expect(onUnavailable).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/^Nessun risultato/)).toBeNull();
  });
  it("la revoca nella ricerca inline elimina le anteprime e non ripiega su un percorso alternativo", async () => {
    const onUnavailable = vi.fn();
    state.response = {data:{results:[result],hasMore:false,coverage:{}},error:null};
    const view = setupInline('cemento',{onUnavailable});
    expect(await screen.findByText('Rossi')).toBeInTheDocument();
    state.response = {data:null,error:{code:'42501'}};
    await view.client.invalidateQueries({queryKey:['invoice-search-v3']});
    expect(await screen.findByRole('alert')).toHaveTextContent('Non hai accesso');
    expect(screen.queryByText('Rossi')).toBeNull();
    expect(onUnavailable).not.toHaveBeenCalled();
  });
  it("i criteri salvati inline aggiornano la barra originale controllata", async () => {
    setupInline('cemento');
    fireEvent.click(screen.getByText('Date, residuo e ricerche salvate'));
    fireEvent.change(screen.getByLabelText('Nome della ricerca salvata'),{target:{value:'Solo cemento'}});
    fireEvent.click(screen.getByRole('button',{name:'Salva criteri'}));
    fireEvent.change(screen.getByRole('textbox',{name:'Barra originale'}),{target:{value:'tubi'}});
    fireEvent.click(screen.getByRole('button',{name:'Solo cemento'}));
    expect(screen.getByRole('textbox',{name:'Barra originale'})).toHaveValue('cemento');
    await waitFor(() => expect(state.calls.at(-1)?.args.p_query).toMatchObject({terms:['cemento']}));
  });

  it("applica una ricerca salvata di sole date e residuo senza smontare i risultati inline né duplicare filtri", async () => {
    // Create the same criterion-only search an operator can save in the dialog.
    const dialog = setup('');
    fireEvent.click(screen.getByText('Date, residuo e ricerche salvate'));
    fireEvent.change(screen.getByLabelText('Data iniziale'),{target:{value:'2026-01-01'}});
    fireEvent.change(screen.getByLabelText('Residuo da pagare/incassare'),{target:{value:'10'}});
    fireEvent.change(screen.getByLabelText('Nome della ricerca salvata'),{target:{value:'Solo date e residuo'}});
    fireEvent.click(screen.getByRole('button',{name:'Salva criteri'}));
    expect(screen.getByRole('textbox',{name:'Cerca nelle fatture, nelle righe e nei riferimenti'})).toHaveValue('');
    dialog.unmount();
    // Match the real list: an empty bar unmounts InvoiceSearchInline entirely.
    function ConditionalList() {
      const [query, setQuery] = useState('cemento');
      return <><input aria-label="Barra originale" value={query} onChange={event => setQuery(event.target.value)} />{query.trim() ? <InvoiceSearchInline query={query} onQueryChange={setQuery} direction="ricevute" /> : <p>Elenco classico</p>}</>;
    }
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><MemoryRouter><ConditionalList /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(screen.getByText('Date, residuo e ricerche salvate'));
    fireEvent.click(screen.getByRole('button',{name:'Solo date e residuo'}));
    expect(screen.getByRole('textbox',{name:'Barra originale'})).toHaveValue('campo_data:emissione dal:2026-01-01 residuo>10');
    expect(screen.queryByText('Elenco classico')).toBeNull();
    expect(screen.getByRole('region',{name:'Ricerca nelle fatture'})).toBeInTheDocument();
    expect(screen.getByLabelText('Data iniziale')).toHaveValue('');
    expect(screen.getByLabelText('Residuo da pagare/incassare')).toHaveValue('');
    await waitFor(() => expect(state.calls.at(-1)?.args.p_query).toMatchObject({terms:[],filters:[
      {field:'residuo',operator:'>',value:'10'}, {field:'data_emissione',operator:'>=',value:'2026-01-01'},
    ]}));
    expect((state.calls.at(-1)?.args.p_query as {filters:unknown[]}).filters).toHaveLength(2);
  });
  it("azzera i filtri visuali inline conservando testo della barra e contesto dell'elenco", async () => {
    setupInline('cemento',{contextQuery:'anno:2026'});
    fireEvent.click(screen.getByText('Date, residuo e ricerche salvate'));
    fireEvent.change(screen.getByLabelText('Data iniziale'),{target:{value:'2026-01-01'}});
    fireEvent.change(screen.getByLabelText('Residuo da pagare/incassare'),{target:{value:'10'}});
    fireEvent.click(screen.getByRole('button',{name:'Azzera filtri avanzati'}));
    expect(screen.getByRole('textbox',{name:'Barra originale'})).toHaveValue('cemento');
    expect(screen.getByLabelText('Data iniziale')).toHaveValue('');
    expect(screen.getByLabelText('Residuo da pagare/incassare')).toHaveValue('');
    await waitFor(() => expect(state.calls.at(-1)?.args.p_query).toMatchObject({terms:['cemento'],filters:[{field:'anno',operator:':',value:'2026'}]}));
    expect(screen.queryByText(/Filtri avanzati attivi:/)).toBeNull();
  });

  it("sincronizza ricerche salvate fra dialog e inline simultanei senza sostituire i criteri attivi o perdere i nuovi nomi", async () => {
    function ConcurrentList() {
      const [query, setQuery] = useState('cemento');
      const [dialogOpen, setDialogOpen] = useState(false);
      return <><input aria-label="Barra originale" value={query} onChange={event => setQuery(event.target.value)} /><button onClick={() => setDialogOpen(true)}>Apri avanzata di prova</button><InvoiceSearchInline query={query} onQueryChange={setQuery} direction="ricevute" /><InvoiceSearchDialog open={dialogOpen} onOpenChange={setDialogOpen} initialQuery="tubi" direction="ricevute" /></>;
    }
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><MemoryRouter><ConcurrentList /></MemoryRouter></QueryClientProvider>);
    const inline = screen.getByRole('region',{name:'Ricerca nelle fatture'});
    fireEvent.click(within(inline).getByText('Date, residuo e ricerche salvate'));
    fireEvent.click(within(inline).getByRole('checkbox',{name:'Ricorda questi criteri su questo dispositivo'}));
    await waitFor(() => expect(preferenceContents()).toContain('cemento'));
    fireEvent.click(screen.getByRole('button',{name:'Apri avanzata di prova'}));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText('Date, residuo e ricerche salvate'));
    fireEvent.change(within(dialog).getByLabelText('Nome della ricerca salvata'),{target:{value:'Salvata nel dialog'}});
    fireEvent.click(within(dialog).getByRole('button',{name:'Salva criteri'}));
    await waitFor(() => expect(inline).toHaveTextContent('Salvata nel dialog'));
    fireEvent.click(within(dialog).getByRole('button',{name:'Chiudi'}));
    const input = screen.getByRole('textbox',{name:'Barra originale'});
    expect(input).toHaveValue('cemento');
    input.focus();
    fireEvent.change(input,{target:{value:'cemento nuovo'}});
    await waitFor(() => {
      const key = preferenceKeys()[0]!;
      const store = JSON.parse(localStorage.getItem(key)!);
      expect(store.remembered.text).toBe('cemento nuovo');
      expect(store.searches.map((row: {name:string}) => row.name)).toContain('Salvata nel dialog');
    });
    expect(within(inline).getByRole('button',{name:'Salvata nel dialog'})).toBeInTheDocument();
    expect(document.activeElement).toBe(input);
  });
  it("rilegge uno storage event dell'altra scheda senza applicare query o filtri ricordati esterni", async () => {
    setupInline('cemento');
    fireEvent.click(screen.getByText('Date, residuo e ricerche salvate'));
    fireEvent.click(screen.getByRole('checkbox',{name:'Ricorda questi criteri su questo dispositivo'}));
    const key = preferenceKeys()[0]!;
    const previous = JSON.parse(localStorage.getItem(key)!);
    const next = {...previous, remembered:{...emptySearchCriteria('tubi'),from:'2026-01-01'}, searches:[{id:'other-tab-1',name:'Dall’altra scheda',criteria:emptySearchCriteria('serramento'),savedAt:'2026-12-01T10:00:00Z'}]};
    localStorage.setItem(key,JSON.stringify(next));
    const input = screen.getByRole('textbox',{name:'Barra originale'});
    input.focus();
    fireEvent(window,new StorageEvent('storage',{key,newValue:JSON.stringify(next)}));
    expect(await screen.findByRole('button',{name:'Dall’altra scheda'})).toBeInTheDocument();
    expect(input).toHaveValue('cemento');
    expect(screen.getByLabelText('Data iniziale')).toHaveValue('');
    expect(document.activeElement).toBe(input);
  });

  it("revocare Ricorda nel dialog disabilita il writer inline e i cambi query successivi non ripristinano il consenso", async () => {
    function ConcurrentList() {
      const [query, setQuery] = useState('cemento');
      const [dialogOpen, setDialogOpen] = useState(false);
      return <><input aria-label="Barra originale" value={query} onChange={event => setQuery(event.target.value)} /><button onClick={() => setDialogOpen(true)}>Apri avanzata di prova</button><InvoiceSearchInline query={query} onQueryChange={setQuery} direction="ricevute" /><InvoiceSearchDialog open={dialogOpen} onOpenChange={setDialogOpen} initialQuery="tubi" direction="ricevute" /></>;
    }
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><MemoryRouter><ConcurrentList /></MemoryRouter></QueryClientProvider>);
    const inline = screen.getByRole('region',{name:'Ricerca nelle fatture'});
    fireEvent.click(within(inline).getByText('Date, residuo e ricerche salvate'));
    fireEvent.click(within(inline).getByRole('checkbox',{name:'Ricorda questi criteri su questo dispositivo'}));
    fireEvent.click(screen.getByRole('button',{name:'Apri avanzata di prova'}));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText('Date, residuo e ricerche salvate'));
    expect(within(dialog).getByRole('checkbox',{name:'Ricorda questi criteri su questo dispositivo'})).toBeChecked();
    fireEvent.click(within(dialog).getByRole('checkbox',{name:'Ricorda questi criteri su questo dispositivo'}));
    fireEvent.click(within(dialog).getByRole('button',{name:'Chiudi'}));
    expect(within(inline).getByRole('checkbox',{name:'Ricorda questi criteri su questo dispositivo'})).not.toBeChecked();
    fireEvent.change(screen.getByRole('textbox',{name:'Barra originale'}),{target:{value:'cemento nuovo'}});
    await waitFor(() => expect(state.calls.at(-1)?.args.p_query).toMatchObject({terms:['cemento','nuovo']}));
    const key = preferenceKeys()[0]!;
    expect(JSON.parse(localStorage.getItem(key)!).remembered).toBeUndefined();
  });

});

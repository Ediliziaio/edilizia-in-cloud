import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ContextType } from "react";
import { AuthContext } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import Scadenzario from "@/pages/azienda/billing/Scadenzario";

const state = vi.hoisted(() => ({ studio: false, fail: false, summaryFail: false, extraRows: false, senzaData: false, exportCompleto: false, exportCsv: vi.fn(), writes: vi.fn(), projectionErrors: vi.fn(), filtriOr: vi.fn(), documento: "" }));
vi.mock("@/components/charts/grafici/GraficoEntrateUscite", () => ({ GraficoEntrateUscite: (): null => null }));
vi.mock("@/hooks/usePermissions", async (importa) => {
  const vero = await importa<typeof import("@/hooks/usePermissions")>();
  return { ...vero, usePermissions: () => ({ ...vero.usePermissions(), ...(state.studio ? { studioDelegato: true, isAdmin: false } : {}) }) };
});
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/lib/csvExport", () => ({ exportToCSV: state.exportCsv }));
vi.mock("@/components/fatturazione/GestionaleEsterno", () => ({ invalidaFattureImportate: vi.fn() }));
vi.mock("@/components/scadenzario/FattureDaRegistrareCard", () => ({ default: (): null => null }));
vi.mock("@/components/scadenzario/AdempimentiFiscali", () => ({ default: (): null => null }));
vi.mock("@/components/scadenzario/IncassiPerSettimana", () => ({ IncassiPerSettimanaVista: (): null => null }));
vi.mock("@/components/scadenzario/NewScadenzaDialog", () => ({ default: (): null => null }));
vi.mock("@/components/scadenzario/MarkPaidDialog", () => ({ default: (): null => null }));
vi.mock("@/components/scadenzario/AnnullaIncassoDialog", () => ({ AnnullaIncassoDialog: (): null => null }));
vi.mock("@/components/scadenzario/ScadenzarioTable", () => ({ default: ({ scadenze, onRowClick, rimandoVuoto }: { scadenze: { id: string; description: string }[]; onRowClick: (s: never) => void; rimandoVuoto?: { testo: string; onClick: () => void } }) => <ul aria-label="Risultati scadenze">{scadenze.map(s => <li key={s.id}>{s.description}<button aria-label={`Apri ${s.id}`} onClick={() => onRowClick(s as never)}>Apri</button></li>)}{!scadenze.length && rimandoVuoto && <li><button onClick={rimandoVuoto.onClick}>{rimandoVuoto.testo}</button></li>}</ul> }));
vi.mock("@/components/fatturazione/FatturaRicevutaOperativa", () => ({ FatturaRicevutaOperativa: ({fatturaId, companyId, onClose}: {fatturaId:string;companyId:string;onClose:()=>void}) => <div role="dialog" aria-label="Fattura ricevuta completa"><p>{companyId}:{fatturaId}</p><button onClick={onClose}>Chiudi fattura</button></div> }));
vi.mock("@/components/scadenzario/ScadenzeDocumentoConcordate", () => ({ScadenzeDocumentoConcordate:():null=>null}));
vi.mock("@/pages/azienda/fatturazione/DocumentoDetail", async()=>{const {useIdDocumento}=await import("@/lib/orders/documentoPopup");return {default:function FatturaNativa(){const id=useIdDocumento(undefined);return <div>Fattura nativa completa {id}<button>Apri PDF</button></div>}};});
vi.mock("@/pages/azienda/fatturazione/DettaglioFatturaImportata", async()=>{const {useIdDocumento}=await import("@/lib/orders/documentoPopup");return {default:function FatturaImportata(){const id=useIdDocumento(undefined);return <div>Fattura importata completa {id}<button>Apri PDF</button></div>}};});
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  // scadenzario_totali (23/11/2026) risponde riepilogo e mesi insieme: una
  // chiamata sola invece del riepilogo più due giri del grafico.
  rpc: (name: string, args?: {p_cerca?: string}) => name === "scadenzario_ricerca_documenti" ? supabase.from("scadenze").select("*").ilike("description", `%${args?.p_cerca}%`) : name === "fatture_email_ultimo_invio" ? Promise.resolve({data:[],error:null}) : (name === "scadenzario_fonti" || name === "scadenzario_periodo") ? supabase.from("scadenze") : { abortSignal: (signal: AbortSignal) => { signal.throwIfAborted(); return Promise.resolve({ data: { riepilogo: { senza_data_count: state.senzaData ? 1 : 0 }, mesi: null }, error: state.summaryFail ? { message: "Riepilogo assente" } : null }); } },
  from: (table: string) => {
    const year = new Date().getFullYear();
    let rows = [
      { id: "1", description: "Incasso aperto", direction: "entrata", status: "da_pagare" },
      { id: "2", description: "Incasso parziale", direction: "entrata", status: "parziale" },
      { id: "3", description: "Incasso già saldato", direction: "entrata", status: "pagata" },
      { id: "4", description: "Pagamento aperto", direction: "uscita", status: "da_pagare" },
      { id: "5", description: "Pagamento già saldato", direction: "uscita", status: "pagata" },
      { id: "6", description: "Incasso annullato", direction: "entrata", status: "annullata" },
    ].map(r => ({ ...r, company_id: "demo", due_date: `${year}-01-01` as string | null, amount: 100, paid_amount: 0,
      order_id: state.exportCompleto ? "commessa-demo" : null, orders: state.exportCompleto ? { order_code: "C-DEMO" } : null,
      notes: state.exportCompleto ? "Nota piano" : null,
      fattura_ricevuta_id: state.documento === "ricevuta" && r.id === "4" ? "fr-demo" : null,
      invoice_id: state.documento === "importata" && r.id === "1" ? "11111111-1111-4111-8111-111111111111" : null,
    }));
    if (state.documento === "nativa") rows = rows.map(r => r.id === "1" ? {...r,notes:"[DOC:11111111-1111-4111-8111-111111111111]"} : r);
    if (state.extraRows) rows = [...rows, ...Array.from({ length: 1001 }, (_, i) => ({ ...rows[0], id: `extra-${i}`, description: `Scadenza demo ${i}` }))];
    if (state.senzaData) rows.push({ ...rows[0], id: "senza-data", description: "Commessa senza data", due_date: null });
    if (table === "documenti_fiscali") rows = [];
    let from = 0, to = Infinity;
    let proiezione = "*";
    const q: Record<string, unknown> = {};
    const methods: Record<string, (a: unknown, b: unknown) => void> = {
      eq: (k, v) => { rows = rows.filter(r => r[k as keyof typeof r] === v); },
      neq: (k, v) => { rows = rows.filter(r => r[k as keyof typeof r] !== v); },
      in: (k, v) => { rows = rows.filter(r => (v as unknown[]).includes(r[k as keyof typeof r])); },
      is: (k, v) => { rows = rows.filter(r => r[k as keyof typeof r] === v); },
      or: (v) => { state.filtriOr(String(v)); }, abortSignal: () => {},
      gte: () => {}, lte: () => {}, lt: () => {},
      ilike: (_, v) => { rows = rows.filter(r => r.description.toLowerCase().includes(String(v).slice(1, -1).toLowerCase())); },
      order: (campo) => {
        if (campo === "id" && !proiezione.includes("*") && !proiezione.split(",").some(c => c.trim() === "id")) {
          state.projectionErrors();
          throw new Error("column scadenze.id does not exist");
        }
      },
      select: (campi) => { proiezione = String(campi ?? "*"); }, range: (a, b) => { from = Number(a); to = Number(b); }, limit: () => {},
    };
    for (const [name, fn] of Object.entries(methods)) q[name] = (a: unknown, b: unknown) => { fn(a, b); return q; };
    for (const name of ["insert", "update", "delete"]) q[name] = state.writes;
    q.maybeSingle = async () => ({data: null as null,error:null as null});
    q.then = (ok: (value: unknown) => unknown) => Promise.resolve({ data: state.fail ? null : rows.slice(from, to + 1), count: rows.length, error: state.fail ? { message: "Rete assente" } : null }).then(ok);
    return q;
  },
} }));

const sessione = {
  user: { id: "utente-demo" },
  role: "company_admin",
  effectiveCompany: { id: "demo" },
  multiCompanyAccesses: [],
} as ContextType<typeof AuthContext>;

function setup(indirizzo = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[indirizzo]}>
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={sessione}><Scadenzario /></AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  // Le tendine Radix portano in vista la voce scelta: jsdom non ha scrollIntoView.
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
  // Ogni prova parte in una nuova scheda, senza i filtri della prova precedente.
  sessionStorage.clear();
  localStorage.clear();
  state.fail = false; state.summaryFail = false; state.extraRows = false; state.senzaData = false; state.exportCompleto = false;
  state.documento = ""; state.exportCsv.mockClear(); state.writes.mockClear(); state.projectionErrors.mockClear();
});
afterEach(cleanup);

// «Esporta» apre una finestra (colonne, ordine, Excel, PDF, CSV): la pagina ne monta due (barra mobile e barra comandi).
// «Da incassare» e «Da pagare» sono i numeri del riepilogo (22/12/2026), non più linguette.
const numero = (nome: RegExp) => within(screen.getByRole("group", { name: "Riepilogo del periodo" })).getByRole("button", { name: nome });
const bottoniEsporta = (hidden = false) => screen.getAllByRole("button", { name: "Esporta", hidden });
async function esportaCsv() {
  fireEvent.click(bottoniEsporta()[0]);
  const finestra = await screen.findByRole("dialog", { name: "Esporta scadenzario" });
  fireEvent.click(within(finestra).getByRole("button", { name: "CSV" }));
}

describe("Scadenzario: viste aperte e recupero errori", () => {
  it("la vista «Annullate» (in Altre viste) mostra solo le scadenze annullate", async () => {
    setup();await screen.findByText("Incasso aperto");
    expect(screen.queryByText("Incasso annullato")).toBeNull();
    const altre = screen.getByRole("button", { name: "Altre viste dello scadenzario" });
    fireEvent.pointerDown(altre, { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Annullate" }));
    expect(await screen.findByText("Incasso annullato")).toBeTruthy();
    expect(screen.queryByText("Incasso aperto")).toBeNull();
  });
  it("apre un pannello compatto e mostra date e filtri avanzati su richiesta", async () => {
    setup();
    await screen.findByText("Incasso aperto");
    fireEvent.click(screen.getAllByRole("button", { name: "Filtri" })[0]);
    const pannello = within(screen.getByRole("dialog", { name: "Filtri" }));
    // 28/11/2026: la pagina si apre su «Tutte» e sul mese corrente (prima «Aperte» e l'anno).
    expect(pannello.getByRole("combobox", { name: "Vista" })).toHaveValue("tutte");
    expect(pannello.queryByLabelText("Da")).toBeNull();

    const periodo = pannello.getByRole("combobox", { name: "Periodo" });
    fireEvent.change(periodo, { target: { value: "custom" } });
    expect(pannello.getByLabelText("Da")).toBeVisible();
    expect(pannello.getByLabelText("A", { exact: true })).toBeVisible();
    fireEvent.change(periodo, { target: { value: "anno:all" } });
    expect(pannello.queryByLabelText("Da")).toBeNull();

    const altriFiltri = pannello.getByText("Altri filtri");
    expect(altriFiltri.closest("details")).not.toHaveAttribute("open");
    fireEvent.click(altriFiltri);
    expect(altriFiltri.closest("details")).toHaveAttribute("open");
    expect(pannello.getByRole("combobox", { name: "Pagamento" })).toBeVisible();
    fireEvent.click(pannello.getByRole("button", { name: "Azzera" }));
    const adesso = new Date();
    expect(periodo).toHaveValue(`mese:${adesso.getFullYear()}-${String(adesso.getMonth() + 1).padStart(2, "0")}`);
    expect(state.writes).not.toHaveBeenCalled();
  });
  it("include commesse, cantiere e numero documento nelle colonne e nelle righe del CSV", async () => {
    state.exportCompleto = true;
    setup();await screen.findByText("Incasso aperto");
    await esportaCsv();
    await waitFor(() => expect(state.exportCsv).toHaveBeenCalled());
    expect(state.exportCsv.mock.calls[0][0][0]).toEqual(expect.objectContaining({ cantiere: expect.stringContaining("C-DEMO") }));
    expect(state.exportCsv.mock.calls[0][1]).toEqual(expect.arrayContaining([{ key: "cantiere", label: "Cantiere" }, { key: "numero", label: "N. documento" }]));
  });
  it("carica il grafico con l'identità necessaria all'ordinamento della RPC", async () => {
    setup();
    await screen.findByText("Incasso aperto");
    expect(state.projectionErrors).not.toHaveBeenCalled();
  });
  it("Da incassare e Da pagare escludono saldati e annullati, anche nell'export", async () => {
    setup();
    // Si apre su «Tutte» (28/11/2026): il saldato c'è; con «Aperte» sparisce.
    await screen.findByText("Incasso aperto");
    await screen.findByText("Incasso già saldato");
    // Lo stato è una tendina della barra (24/12/2026), non più una fila di pillole.
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Stato" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: /^Aperte/ }));
    await waitFor(() => expect(screen.queryByText("Incasso già saldato")).toBeNull());
    fireEvent.click(numero(/^Da incassare/));
    await screen.findByText("Incasso aperto");
    expect(screen.queryByText("Incasso già saldato")).toBeNull();
    expect(screen.getByText("Incasso parziale")).toBeTruthy();
    expect(screen.queryByText("Incasso annullato")).toBeNull();
    await esportaCsv();
    await waitFor(() => expect(state.exportCsv).toHaveBeenCalled());
    expect(state.exportCsv.mock.calls[0][0].map((r: { lavorazione: string }) => r.lavorazione)).toEqual(["Incasso aperto", "Incasso parziale"]);
    fireEvent.click(numero(/^Da pagare/));
    await screen.findByText("Pagamento aperto");
    expect(screen.queryByText("Pagamento già saldato")).toBeNull();
    expect(state.writes).not.toHaveBeenCalled();
  });
  it("esporta tutte le pagine oltre il limite REST di 1000 righe", async () => {
    state.extraRows = true;
    setup();
    await screen.findByText("Incasso aperto");
    fireEvent.click(numero(/^Da incassare/));
    await screen.findByText("Incasso parziale");
    await esportaCsv();
    await waitFor(() => expect(state.exportCsv).toHaveBeenCalledTimes(1));
    expect(state.exportCsv.mock.calls[0][0]).toHaveLength(1003);
    expect(state.writes).not.toHaveBeenCalled();
  });
  it("aspetta che la ricerca sia applicata e scarica lo stesso risultato visibile", async () => {
    // Con un testo cercato il periodo si applica nella pagina: il finto database non filtra le date.
    setup("/?periodo=anno&anno=all");
    await screen.findByText("Incasso aperto");
    const esporta = bottoniEsporta()[0];
    fireEvent.change(screen.getByRole("textbox", { name: "Cerca nello scadenzario" }), { target: { value: "  Incasso parziale  " } });
    expect(esporta).toBeDisabled();
    expect(state.exportCsv).not.toHaveBeenCalled();
    await waitFor(() => expect(esporta).toBeEnabled());
    expect(screen.queryByText("Incasso aperto")).toBeNull();
    expect(screen.getByText("Incasso parziale")).toBeInTheDocument();
    await esportaCsv();
    await waitFor(() => expect(state.exportCsv.mock.calls[0][0]).toEqual([expect.objectContaining({ lavorazione: "Incasso parziale" })]));
  });
  it("una ricerca vuota nel mese dice in quale mese si trova e ci porta", async () => {
    const anno = new Date().getFullYear() - 1;
    // Un mese prima dei dati finti (1° gennaio di quest'anno): lì la ricerca non trova niente.
    setup(`/?periodo=mese%3A${anno}-12&anno=${anno}&cerca=Incasso+parziale`);
    fireEvent.click(await screen.findByRole("button", { name: `Si trova a gennaio ${anno + 1}: vai al mese` }));
    expect(await screen.findByText("Incasso parziale")).toBeInTheDocument();
  });
  it("segnala l’intervallo invertito prima dell’esportazione", async () => {
    setup();
    await screen.findByText("Incasso aperto");
    fireEvent.click(screen.getAllByRole("button", { name: "Filtri" })[0]);
    const pannello = within(screen.getByRole("dialog", { name: "Filtri" }));
    fireEvent.change(pannello.getByRole("combobox", { name: "Periodo" }), { target: { value: "custom" } });
    fireEvent.change(pannello.getByLabelText("Da", { exact: true }), { target: { value: "2026-11-30" } });
    fireEvent.change(pannello.getByLabelText("A", { exact: true }), { target: { value: "2026-11-01" } });
    expect(screen.getByRole("alert", { hidden: true })).toHaveTextContent(/data finale/);
    bottoniEsporta(true).forEach(b => expect(b).toBeDisabled());
  });
  it("un errore di lettura non appare come elenco vuoto e Riprova recupera i dati", async () => {
    state.fail = true; setup();
    expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a caricare le scadenze");
    expect(screen.queryByRole("list", { name: "Risultati scadenze" })).toBeNull();
    bottoniEsporta().forEach(b => expect(b).toBeDisabled());
    state.fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Riprova scadenze" }));
    expect(await screen.findByText("Incasso aperto")).toBeTruthy();
    expect(state.writes).not.toHaveBeenCalled();
  });
  it("con il riepilogo del database in errore l'elenco resta usabile e i riquadri non mostrano numeri", async () => {
    // Il riepilogo del database ormai serve solo al conteggio «senza data» e al grafico: i numeri del periodo
    // arrivano dal riepilogo del periodo, che ha il suo segnaposto.
    state.summaryFail = true; setup();
    expect(await screen.findByText("Incasso aperto")).toBeTruthy();
    expect(state.writes).not.toHaveBeenCalled();
  });
});

describe("Scadenzario: periodo nell'indirizzo", () => {
  it("dopo un ricarico l'arretrato resta: nome, «Torna al mese» e niente campi data", async () => {
    setup("/?vista=scadute&periodo=custom&al=2026-10-31&arretrato=1&rp=mese%3A2026-11&ra=2026");
    expect(await screen.findByRole("button", { name: /Arretrato al 31\/10\/2026/ })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Torna al mese" }).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Da")).toBeNull();
  });
  it("ignora mese e date non valide e si apre sul mese corrente", async () => {
    setup("/?periodo=mese%3A2026-13&dal=abc&al=31-12-2026");
    const adesso = new Date().toLocaleDateString("it-IT", { month: "long", year: "numeric" });
    expect(await screen.findByRole("button", { name: new RegExp(`periodo: ${adesso}`, "i") })).toBeTruthy();
    // Anche la striscia dei mesi si accende sul mese corrente, e solo su quello.
    expect(within(screen.getByRole("group", { name: "Scegli il mese" })).getAllByRole("button", { pressed: true })).toHaveLength(1);
  });
});

it("rende visibili gli importi senza data anche con l'anno corrente e li esporta", async () => {
  state.senzaData = true; setup();
  await screen.findByText("Commessa senza data");
  // Stanno fra le cose da sistemare: un bottone solo, poi la voce (22/12/2026).
  fireEvent.click(await screen.findByRole("button", { name: /1 da sistemare/ }));
  fireEvent.click(await screen.findByRole("button", { name: /1\s*importi aperti senza data/ }));
  await waitFor(() => expect(screen.queryByText("Incasso aperto")).toBeNull());
  expect(await screen.findByText("Commessa senza data")).toBeInTheDocument();
  await esportaCsv();
  await waitFor(() => expect(state.exportCsv).toHaveBeenCalledOnce());
  expect(state.exportCsv.mock.calls[0][0]).toEqual([expect.objectContaining({ lavorazione: "Commessa senza data", data: "" })]);
});


it("con un anno intero l'elenco non aggiunge le rate senza data: hanno la loro vista", async () => {
  state.filtriOr.mockClear(); setup(`/?periodo=anno&anno=${new Date().getFullYear()}`);
  await screen.findByText("Incasso aperto");
  const conDate = state.filtriOr.mock.calls.map((c) => String(c[0])).filter((v) => v.includes("due_date.gte"));
  expect(conDate.length).toBeGreaterThan(0);
  expect(conDate.filter((v) => v.includes("due_date.is.null"))).toEqual([]);
});

it("dal pagamento apre la scheda completa della fattura ricevuta e torna allo stesso elenco", async()=>{
  state.documento="ricevuta";setup();fireEvent.click(await screen.findByRole("button",{name:"Apri 4"}));
  const dialog=await screen.findByRole("dialog",{name:"Fattura ricevuta completa"});
  expect(dialog).toHaveTextContent("demo:fr-demo");
  fireEvent.click(screen.getByText("Chiudi fattura"));
  expect(screen.queryByRole("dialog",{name:"Fattura ricevuta completa"})).toBeNull();
  expect(screen.getByText("Pagamento aperto")).toBeVisible();expect(state.writes).not.toHaveBeenCalled();
});
it.each(["nativa","importata"])("dall'incasso apre la fattura %s completa nel popup con PDF", async tipo=>{
  state.documento=tipo;setup();fireEvent.click(await screen.findByRole("button",{name:"Apri 1"}));
  const doc=await screen.findByText(`Fattura ${tipo} completa 11111111-1111-4111-8111-111111111111`);
  expect(doc.closest('[role="dialog"]')).toHaveClass("scadenzario-documento-completo");
  expect(screen.getByRole("button",{name:"Apri PDF"})).toBeVisible();
  expect(state.writes).not.toHaveBeenCalled();
});
it("lo studio delegato consulta lo scadenzario: niente nuova scadenza, e lo sa", async () => {
  state.studio = true;
  try {
    setup();
    expect(await screen.findByText("Pagamento aperto")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Nuova/ })).toBeNull();
    expect(screen.getByText(/Hai la sola consultazione/)).toBeInTheDocument();
  } finally { state.studio = false; }
});

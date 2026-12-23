import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DaPagare } from "@/components/scadenzario/DaPagare";
import type { Scadenza, ScadenzarioFilters } from "@/hooks/useScadenzario";

const xlsx = vi.hoisted(() => vi.fn(async () => new ArrayBuffer(0)));
vi.mock("@/lib/finance/collegamentiFinanza", async (o) => ({ ...await o<object>(), oggiIso: () => "2026-12-22" }));
vi.mock("@/lib/scadenzario/esportaScadenzario", async (o) => ({ ...await o<object>(), generaXlsx: xlsx, scaricaBuffer: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const h = vi.hoisted(() => ({ paga: vi.fn(async (_: Record<string, unknown>) => ({})), rpc: vi.fn(async (_n: string, _a: unknown) => ({ data: null as unknown, error: null as unknown })) }));
vi.mock("@/lib/orders/expensePayments", () => ({ registerExpensePayment: h.paga }));
vi.mock("@/hooks/useContiPrimaNota", () => ({ useContiPrimaNota: () => ({ data: [{ valore: "b", etichetta: "Conto", bank_account_id: "b", conto_liquidita_id: null as string | null, account_label: "Conto" }] }) }));
// Fatture e rate del dettaglio, e le scritture: ogni catena ricorda tabella, filtri e valori.
const db = vi.hoisted(() => ({ righe: {} as Record<string, unknown[]>, scritte: [] as Array<{ tabella: string; valori: unknown; filtri: unknown[] }>, toccate: [{ id: "x" }] as unknown[] }));
const catena = vi.hoisted(() => (tabella: string) => {
  let scrittura: { tabella: string; valori: unknown; filtri: unknown[] } | null = null;
  const c: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: scrittura ? db.toccate : db.righe[tabella] ?? [], error: null }).then(ok) };
  for (const m of ["select", "order", "limit"]) c[m] = () => c;
  for (const m of ["eq", "is", "in"]) c[m] = (k: string, v: unknown) => { scrittura?.filtri.push([k, v]); return c; };
  c.update = (valori: unknown) => { scrittura = { tabella, valori, filtri: [] }; db.scritte.push(scrittura); return c; };
  return c;
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc, from: catena } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, effectiveCompany: { id: "c" } }) }));
// jsdom non lo ha e la tendina di Radix lo chiama aprendosi.
Element.prototype.scrollIntoView = vi.fn();
afterEach(() => { cleanup(); localStorage.clear(); db.righe = {}; db.scritte = []; db.toccate = [{ id: "x" }]; xlsx.mockClear(); h.paga.mockReset().mockResolvedValue({}); h.rpc.mockReset().mockResolvedValue({ data: null, error: null }); });

const riga = (id: string, due_date: string, x: Record<string, unknown> = {}) => ({
  id, direction: "uscita", status: "da_pagare", amount: 100, paid_amount: 0, due_date, payment_method: "riba",
  suppliers: { name: `Fornitore ${id}` }, auto_source: "fonte_costo", cost_id: id, ...x,
}) as unknown as Scadenza;

async function apri(carica: (f: ScadenzarioFilters) => Promise<Scadenza[]>, onApri = vi.fn(), altro: { puoPagare?: boolean; vedeBanca?: boolean; onModifica?: (s: Scadenza) => void } = {}) {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <DaPagare companyId="c" carica={carica} onApri={onApri} {...altro} /></QueryClientProvider></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Da pagare" }));
  return within(await screen.findByRole("dialog"));
}
const dati = async (f: ScadenzarioFilters) => f.dateFrom
  ? [riga("uno", "2026-12-31"), riga("due", "2027-01-10", { auto_source: "fonte_fattura", cost_id: null, fattura_ricevuta_id: "f" })]
  : [riga("vecchia", "2026-10-31"), riga("nel-giro", "2026-12-15")];

describe("Da pagare", () => {
  it("si apre già sul giro giusto, solo sulle Ri.Ba. in uscita ancora aperte", async () => {
    const carica = vi.fn(dati);
    const d = await apri(carica);
    await d.findByText("Fornitore uno");
    expect(carica).toHaveBeenCalledWith({ direction: "uscita", soloAperte: true, dateFrom: "2026-12-11", dateTo: "2027-01-10" });
    expect(carica).toHaveBeenCalledWith({ direction: "uscita", soloAperte: true, metodo: "riba", dateFrom: null, dateTo: "2026-12-10" });
    expect(d.getByText("Da registrare")).toBeTruthy();
    expect(d.getByText("200,00 €", { selector: "strong" })).toBeTruthy();
  });

  it("le arretrate si aggiungono con una spunta, senza contare due volte quelle del giro", async () => {
    const d = await apri(vi.fn(dati));
    fireEvent.click(await d.findByRole("checkbox"));
    expect(d.getByText("Fornitore vecchia")).toBeTruthy();
    expect(d.queryByText("Fornitore nel-giro")).toBeNull();
    fireEvent.click(d.getByRole("button", { name: "Scarica Excel" }));
    await waitFor(() => expect(xlsx).toHaveBeenCalledOnce());
    expect((xlsx.mock.calls[0] as unknown as [{ id: string }[]])[0].map(r => r.id).sort()).toEqual(["due", "uno", "vecchia"]);
  });

  it("cambia mese, e la riga si apre sul dettaglio, da cui si va alla fattura", async () => {
    db.righe = { fatture_ricevute: [{ id: "f1", numero_fattura: "77", data_fattura: "2026-11-30", totale_documento: 100, note_interne: "in attesa", piano_pagamento: [] }] };
    const carica = vi.fn(dati), onApri = vi.fn();
    const d = await apri(carica, onApri);
    fireEvent.click(await d.findByText("Fornitore uno"));
    expect(await d.findByText("77 del 30/11/2026")).toBeTruthy();
    expect(onApri).not.toHaveBeenCalled();
    fireEvent.click(d.getByRole("button", { name: "Apri la fattura" }));
    expect(onApri).toHaveBeenCalledWith(expect.objectContaining({ id: "uno" }));
    fireEvent.click(d.getByRole("button", { name: "Mese dopo" }));
    await waitFor(() => expect(carica).toHaveBeenCalledWith(expect.objectContaining({ dateFrom: "2027-01-11", dateTo: "2027-02-10" })));
  });

  it("se la lettura fallisce lo dice: mai un elenco vuoto o un file a metà", async () => {
    const d = await apri(vi.fn(async () => { throw new Error("rete"); }));
    expect(await d.findByText(/Non riesco a caricare le scadenze/)).toBeTruthy();
    expect(d.queryByRole("button", { name: "Scarica Excel" })).toBeNull();
  });

  it("cambia modalità senza rileggere il periodo, e non nasconde le scadenze di altre modalità", async () => {
    const carica = vi.fn(async (f: ScadenzarioFilters) => f.dateFrom ? [riga("bon", "2026-12-31", { payment_method: "MP05" }), riga("senza", "2026-12-31", { payment_method: null })] : []);
    const d = await apri(carica);
    expect(await d.findByText(/Niente con questa modalità in queste date.*ce ne sono 2/)).toBeTruthy();
    fireEvent.click(d.getByRole("button", { name: "Bonifici" }));
    expect(await d.findByText("Fornitore bon")).toBeTruthy();
    expect(d.queryByText("Fornitore senza")).toBeNull();
    fireEvent.click(d.getByRole("button", { name: "Tutto" }));
    expect(await d.findByText("Fornitore senza")).toBeTruthy();
    expect(carica.mock.calls.filter(([f]) => f.dateFrom)).toHaveLength(1);
  });

  it("la ricerca vale per totale e file: mai una riga nascosta", async () => {
    const d = await apri(vi.fn(dati));
    await d.findByText("Fornitore uno");
    fireEvent.change(d.getByRole("searchbox", { name: "Cerca tra le scadenze" }), { target: { value: "UNO" } });
    expect(d.queryByText("Fornitore due")).toBeNull();
    expect(d.getByText("100,00 €", { selector: "strong" })).toBeTruthy();
    fireEvent.click(d.getByRole("button", { name: "Scarica Excel" }));
    await waitFor(() => expect(xlsx).toHaveBeenCalledOnce());
    const [righe, meta] = xlsx.mock.calls[0] as unknown as [{ id: string }[], { filtri: string[] }];
    expect(righe.map(r => r.id)).toEqual(["uno"]);
    expect(meta.filtri).toContain("ricerca «UNO»");
  });

  it("le colonne scelte si vedono nell'elenco e finiscono nel file", async () => {
    localStorage.setItem("colonne-da_pagare-v1:u:c", JSON.stringify({ ordine: ["scadenza", "fornitore", "fattura", "residuo", "note"], nascoste: ["cantiere", "lavorazione", "modalita", "importo", "stato"] }));
    const d = await apri(vi.fn(dati));
    await d.findByText("Fornitore uno");
    expect(d.queryByRole("columnheader", { name: "Cantiere" })).toBeNull();
    expect(d.getByRole("columnheader", { name: "Note" })).toBeTruthy();
    fireEvent.click(d.getByRole("button", { name: "Scarica Excel" }));
    await waitFor(() => expect(xlsx).toHaveBeenCalledOnce());
    expect((xlsx.mock.calls[0] as unknown[])[2]).toEqual(["data", "controparte", "numero", "importo", "note"]);
  });

  it("un clic sulla testa ordina tutto l'elenco", async () => {
    const d = await apri(vi.fn(async (f: ScadenzarioFilters) => f.dateFrom ? [riga("a", "2026-12-15", { amount: 300 }), riga("b", "2026-12-31", { amount: 20 })] : []));
    await d.findByText("Fornitore a");
    const nomi = () => d.getAllByText(/^Fornitore [ab]$/).map(x => x.textContent);
    expect(nomi()).toEqual(["Fornitore a", "Fornitore b"]);
    fireEvent.click(within(d.getByRole("columnheader", { name: "Da pagare" })).getByRole("button"));
    expect(nomi()).toEqual(["Fornitore b", "Fornitore a"]);
  });

  it("dal dettaglio si cambia la data della rata giusta", async () => {
    db.righe = {
      fatture_ricevute: [{ id: "f1", numero_fattura: "77", data_fattura: "2026-11-30", totale_documento: 200, note_interne: null, piano_pagamento: [{}, {}] }],
      rate_fornitori: [{ numero: 1, scadenza: "2026-11-30", importo: 100, stato: "pagata", fattura_ricevuta_id: "f1" }, { numero: 2, scadenza: "2026-12-31", importo: 100, stato: "da_pagare", iban: "IT60X", fattura_ricevuta_id: "f1" }],
    };
    const d = await apri(vi.fn(dati), vi.fn(), { puoPagare: true });
    fireEvent.click(await d.findByText("Fornitore uno"));
    fireEvent.click(await d.findByRole("button", { name: "Cambia la scadenza della rata 2" }));
    expect(d.getByText("IT60X")).toBeTruthy();
    fireEvent.change(d.getByLabelText("Scadenza", { selector: "input" }), { target: { value: "2027-01-05" } });
    fireEvent.click(d.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("fattura_ricevuta_imposta_scadenza", { p_fattura_id: "f1", p_scadenza: "2027-01-05", p_rata: 2 }));
  });

  it("un costo senza fattura: la data si salva sul costo solo se nessuno l'ha cambiata", async () => {
    const d = await apri(vi.fn(dati), vi.fn(), { puoPagare: true });
    fireEvent.click(await d.findByText("Fornitore uno"));
    fireEvent.change(await d.findByLabelText("Nuova scadenza"), { target: { value: "2027-01-05" } });
    fireEvent.click(d.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(db.scritte).toEqual([{ tabella: "company_costs", valori: { due_date: "2027-01-05" }, filtri: [["id", "uno"], ["company_id", "c"], ["due_date", "2026-12-31"]] }]));
  });

  it("la modalità mancante di un costo senza rate si mette dal dettaglio", async () => {
    const d = await apri(vi.fn(async (f: ScadenzarioFilters) => f.dateFrom ? [riga("s", "2026-12-31", { payment_method: null })] : []), vi.fn(), { puoPagare: true });
    fireEvent.click(await d.findByRole("button", { name: "Vedi tutto" }));
    fireEvent.click(await d.findByText("Fornitore s"));
    fireEvent.click(await d.findByRole("combobox", { name: "Modalità di pagamento" }));
    fireEvent.click(await screen.findByRole("option", { name: "RiBa" }));
    await waitFor(() => expect(db.scritte).toEqual([{ tabella: "company_costs", valori: { payment_method: "riba" }, filtri: [["id", "s"], ["company_id", "c"], ["payment_method", null]] }]));
  });

  it("la modalità di una rata si cambia solo per quella rata, anche a fattura non registrata", async () => {
    db.righe = { fatture_ricevute: [{ id: "f", numero_fattura: "9", data_fattura: "2026-11-30", totale_documento: 200, note_interne: null, piano_pagamento: [{}, {}] }] };
    const d = await apri(vi.fn(async (f: ScadenzarioFilters) => f.dateFrom
      ? [riga("r", "2026-12-31", { payment_method: null, auto_source: "fonte_fattura", cost_id: null, fattura_ricevuta_id: "f", rata_numero: 2 })] : []), vi.fn(), { puoPagare: true });
    fireEvent.click(await d.findByRole("button", { name: "Vedi tutto" }));
    fireEvent.click(await d.findByText("Fornitore r"));
    fireEvent.click(await d.findByRole("combobox", { name: "Modalità di pagamento" }));
    fireEvent.click(await screen.findByRole("option", { name: "RiBa" }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("fattura_ricevuta_imposta_metodo", { p_fattura_id: "f", p_metodo: "riba", p_rata: 2 }));
    expect(db.scritte).toEqual([]);
  });

  it("chi non può modificare legge il dettaglio senza comandi che scrivono", async () => {
    const d = await apri(vi.fn(dati));
    fireEvent.click(await d.findByText("Fornitore uno"));
    expect(await d.findByRole("link", { name: "Apri il costo" })).toBeTruthy();
    expect(d.queryByLabelText("Nuova scadenza")).toBeNull();
  });

  it("la scadenza scritta a mano si corregge dalla sua finestra", async () => {
    const onModifica = vi.fn();
    const d = await apri(vi.fn(async (f: ScadenzarioFilters) => f.dateFrom ? [riga("m", "2026-12-31", { auto_source: null, cost_id: null })] : []), vi.fn(), { puoPagare: true, onModifica });
    fireEvent.click(await d.findByText("Fornitore m"));
    fireEvent.click(d.getByRole("button", { name: "Modifica scadenza" }));
    expect(onModifica).toHaveBeenCalledWith(expect.objectContaining({ id: "m" }));
  });

  it("chi non può pagare non vede i comandi che scrivono", async () => {
    const d = await apri(vi.fn(dati));
    await d.findByText("Fornitore uno");
    expect(d.queryByRole("button", { name: "Segna pagate" })).toBeNull();
    expect(d.queryByRole("button", { name: /Registra le fatture/ })).toBeNull();
  });

  it("segna pagate: propone solo le scadute, chiede conferma, manda una richiesta per riga", async () => {
    const d = await apri(vi.fn(dati), vi.fn(), { puoPagare: true });
    fireEvent.click(await d.findByRole("checkbox"));
    fireEvent.click(d.getByRole("button", { name: "Segna pagate" }));
    const di = (n: string) => d.getByRole("checkbox", { name: `Segna pagata: Fornitore ${n}` });
    expect(di("vecchia").getAttribute("aria-checked")).toBe("true");
    expect(di("uno").getAttribute("aria-checked")).toBe("false");
    expect((di("due") as HTMLButtonElement).disabled).toBe(true); // da registrare: non è ancora un costo
    fireEvent.click(di("uno"));
    fireEvent.click(d.getByRole("button", { name: "Segna pagate" }));
    expect(h.paga).not.toHaveBeenCalled();
    expect(d.getByText(/Segno pagate 2 scadenze per 200,00 €, il 22\/12\/2026/)).toBeTruthy();
    fireEvent.click(d.getByRole("button", { name: "Sì, segna pagate" }));
    await waitFor(() => expect(h.paga).toHaveBeenCalledTimes(2));
    expect(h.paga.mock.calls.map(([x]) => x.costId)).toEqual(["vecchia", "uno"]);
    expect(h.paga.mock.calls[0][0]).toMatchObject({ amount: 100, date: "2026-12-22", method: "ri.ba", account: { bankAccountId: "b" } });
  });

  it("una riga rifiutata non ferma le altre, si dice quale, e riprovare usa la stessa richiesta", async () => {
    h.paga.mockRejectedValueOnce(new Error("Importo superiore al residuo"));
    const d = await apri(vi.fn(dati), vi.fn(), { puoPagare: true });
    fireEvent.click(await d.findByRole("checkbox"));
    fireEvent.click(d.getByRole("button", { name: "Segna pagate" }));
    fireEvent.click(d.getByRole("checkbox", { name: "Segna pagata: Fornitore uno" }));
    const paga = async () => { fireEvent.click(await d.findByRole("button", { name: "Segna pagate" })); fireEvent.click(await d.findByRole("button", { name: "Sì, segna pagate" })); };
    await paga();
    expect(await d.findByText(/Importo superiore al residuo/)).toBeTruthy();
    expect(h.paga).toHaveBeenCalledTimes(2);
    await waitFor(() => expect((d.getByRole("button", { name: "Segna pagate" }) as HTMLButtonElement).disabled).toBe(false));
    await paga();
    await waitFor(() => expect(h.paga).toHaveBeenCalledTimes(4));
    expect(h.paga.mock.calls[2][0].requestId).toBe(h.paga.mock.calls[0][0].requestId);
  });

  it("registra insieme le fatture da registrare, una volta sola per fattura", async () => {
    h.rpc.mockResolvedValue({ data: { company_cost_id: "c1" }, error: null });
    const d = await apri(vi.fn(async (f: ScadenzarioFilters) => f.dateFrom
      ? ["a", "b"].map(i => riga(i, "2026-12-31", { auto_source: "fonte_fattura", cost_id: null, fattura_ricevuta_id: "f" })) : []), vi.fn(), { puoPagare: true });
    fireEvent.click(await d.findByRole("button", { name: "Registra le fatture (1)" }));
    expect(h.rpc).not.toHaveBeenCalled();
    fireEvent.click(d.getByRole("button", { name: "Sì, registra" }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("contabilizza_fattura_ricevuta", { p_fattura_id: "f" }));
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });

  it("per le arretrate mostra la distinta aperta che le copre", async () => {
    h.rpc.mockImplementation(async (n) => n === "distinte_registro"
      ? { data: { righe: [{ movimento_id: "m", data: "2026-11-02", strumento: "riba", importo_banca: 900, stato: "da_abbinare" }] }, error: null }
      : { data: { candidati: [], puo_collegare: true }, error: null });
    const d = await apri(vi.fn(dati), vi.fn(), { vedeBanca: true });
    fireEvent.click(await d.findByRole("checkbox"));
    expect(await d.findByText("Distinta Ri.Ba. del 02/11/2026 ancora da chiudere")).toBeTruthy();
    expect(d.getByRole("button", { name: "Apri la distinta" })).toBeTruthy();
  });
});

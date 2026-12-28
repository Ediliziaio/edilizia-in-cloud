/**
 * Registro incassi (27/12/2026): una fattura di commessa si incassa con le sue quote, anche col bonifico parlante, e
 * nell'elenco entra solo ciò che si incassa. Componente e salvataggio veri, Supabase finto.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn(), quote: vi.fn(), documenti: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const passo of ["select", "eq", "gte", "lte", "order", "limit"]) q[passo] = () => q;
  q.then = (avanti: (r: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(avanti);
  return { supabase: { from: () => q, rpc: (nome: string, dati: unknown) => (nome === "quote_incasso_commesse_disponibili" ? m.quote(dati) : m.rpc(nome, dati)) } };
});
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda-1" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, canManagePayments: true, canViewBilling: true, canViewPrimaNota: true, canViewTesoreria: true, canViewScadenzario: true, canReconcileBankTransactions: true }) }));
vi.mock("@/hooks/useDocumentiFiscali", () => ({ useDocumentiFiscali: (f: unknown) => ({ data: { documenti: m.documenti(f) } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import RegistroIncassi from "@/pages/azienda/fatturazione/RegistroIncassi";

Element.prototype.scrollIntoView ??= () => {};
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const doc = (x: Record<string, unknown>) => ({ tipo: "fattura", stato: "emessa", totale_da_pagare: 1220, importo_pagato: 0, cliente_snapshot: { ragione_sociale: "Rossi" }, data_scadenza: "2026-01-10", ...x });
const monta = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter><RegistroIncassi /></MemoryRouter>
  </QueryClientProvider>,
);
const scrivi = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
const scegli = async (indice: number, nome: RegExp) => {
  fireEvent.click(screen.getAllByRole("combobox")[indice]);
  fireEvent.click(await screen.findByRole("option", { name: nome }));
};
const invia = () => screen.getAllByRole("button", { name: /^Registra Incasso/ }).at(-1)!;
const apri = async () => { fireEvent.click(screen.getByRole("button", { name: /^Registra Incasso/ })); await scegli(0, /FT-1/); };

beforeEach(() => {
  vi.clearAllMocks();
  m.rpc.mockResolvedValue({ data: "ok", error: null });
  m.quote.mockResolvedValue({ data: { richiede_quote: true, da_verificare: false, quote: [{ ordine_id: "o1", nome: "COM-1", totale: 1220, incassato: 0 }] }, error: null });
  m.documenti.mockImplementation((f: { tipo?: unknown }) => (f.tipo === "nota_credito" ? [] : [
    doc({ id: "f1", numero: "FT-1" }), doc({ id: "f2", numero: "TD24-2", tipo: "fattura_riepilogativa" }),
    doc({ id: "n1", numero: "NC-3", tipo: "nota_credito" }), doc({ id: "d1", numero: "DDT-4", tipo: "ddt" }),
    doc({ id: "b1", numero: "BOZZA-5", stato: "bozza" }), doc({ id: "p1", numero: "PRO-6", tipo: "proforma" }),
  ]));
});
afterEach(cleanup);

it("il bonifico parlante di una fattura divisa fra commesse parte solo con le quote, e le manda", async () => {
  m.quote.mockResolvedValue({ data: { richiede_quote: true, da_verificare: false, quote: [{ ordine_id: "o1", nome: "COM-1", totale: 1220, incassato: 0 }, { ordine_id: "o2", nome: "COM-2", totale: 500, incassato: 0 }] }, error: null });
  monta();
  await apri();
  await scegli(1, /Bonifico parlante/);
  scrivi("bp-ritenuta", "110"); scrivi("bp-netto", "1110"); scrivi("bp-banca", "Banca Uno");
  fireEvent.change(screen.getAllByRole("textbox").find((x) => !x.id && !(x as HTMLInputElement).value)!, { target: { value: "TRN12345" } });
  fireEvent.click(screen.getByRole("checkbox"));
  await screen.findByText("Ripartisci l'incasso tra le commesse");
  expect(invia()).toBeDisabled();
  scrivi("incasso-commessa-0", "1220");
  await waitFor(() => expect(invia()).toBeEnabled());
  fireEvent.click(invia());
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("registra_bonifico_parlante_quote", expect.objectContaining({
    p_documento: "f1", p_lordo: 1220, p_ritenuta: 110, p_netto: 1110, p_quote: [{ ordine_id: "o1", centesimi: 122000 }],
  })));
});

it("con una commessa sola l'incasso normale parte subito, senza riscrivere la quota, e la manda", async () => {
  monta();
  await apri();
  await screen.findByText(/L'incasso va sulla commessa COM-1/);
  expect(document.getElementById("incasso-commessa-0")).toBeNull();
  await waitFor(() => expect(invia()).toBeEnabled());
  fireEvent.click(invia());
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("registra_incasso_quote_commesse", expect.objectContaining({ p_amount: 1220, p_quote: [{ ordine_id: "o1", centesimi: 122000 }] })));
});

it("una fattura senza commessa si incassa come prima, senza quote", async () => {
  m.quote.mockResolvedValue({ data: { richiede_quote: false }, error: null });
  monta();
  await apri();
  await waitFor(() => expect(invia()).toBeEnabled());
  fireEvent.click(invia());
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("registra_incasso_singolo_idempotente", expect.not.objectContaining({ p_quote: expect.anything() })));
});

it("si scelgono e si contano solo le fatture da incassare, compresa quella da DDT", async () => {
  monta();
  fireEvent.click(screen.getByRole("button", { name: /^Registra Incasso/ }));
  fireEvent.click(screen.getAllByRole("combobox")[0]);
  const voci = (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
  expect(voci).toHaveLength(2);
  expect(voci.join()).toMatch(/FT-1.*TD24-2/);
  cleanup();
  monta();
  fireEvent.click(screen.getAllByText("Fatture da incassare")[0]);
  expect((await screen.findAllByText(/^N° /)).map((x) => x.textContent)).toEqual(["N° FT-1", "N° TD24-2"]);
});

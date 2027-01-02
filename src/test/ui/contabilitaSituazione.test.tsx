/**
 * Contabilità generale (25/12/2026): all'apertura la «Situazione» dice cosa manca e dove si sistema, la scrittura a mano
 * si compila da tastiera, e dal bilancio si arriva ai movimenti e si torna indietro.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";

const state = vi.hoisted(() => ({
  rpc: [] as Array<{ fn: string; args: Record<string, unknown> }>, puoScrivere: true, bancaRotta: false, aPosto: false, quante: 0,
}));
const conto = (id: string, codice: string, descrizione: string, natura: string, sezione_cee: string, voce_cee: string, mastro_id: string | null = null) =>
  ({ id, codice, descrizione, natura, sezione_cee, voce_cee, mastro_id, movimentabile: !id.startsWith("m-"), attivo: true, codice_standard: codice, nota: null as string | null });
const conti = [
  conto("m-06", "06", "Disponibilità liquide", "attivo", "SPA", "C.IV"), conto("m-30", "30", "Costi della produzione", "costo", "CE", "B"),
  conto("banca", "06.01", "Banca", "attivo", "SPA", "C.IV.1", "m-06"), conto("cassa", "06.03", "Cassa", "attivo", "SPA", "C.IV.3", "m-06"),
  conto("spese", "30.05", "Spese varie", "costo", "CE", "B.14", "m-30"),
];
const scrittura = (numero: number, data: string, origine: string, causale: string, righe: Array<[string, number, number]>) => ({
  id: `s${numero}`, esercizio: 2026, numero, data_registrazione: data, causale, descrizione: null as string | null, documento_numero: null as string | null, documento_data: null as string | null,
  origine, origine_id: null as string | null, storno_di: null as string | null, contabilita_righe: righe.map(([conto_id, dare, avere], i) => ({ riga: i + 1, conto_id, dare, avere, descrizione: null as string | null })),
});
const base = [
  scrittura(1, "2026-01-01", "apertura", "Apertura", [["cassa", 500, 0], ["banca", 0, 500]]),
  scrittura(2, "2026-02-03", "manuale", "Prelievo", [["cassa", 80, 0], ["banca", 0, 80]]),
  scrittura(3, "2026-02-04", "manuale", "Piccole spese", [["spese", 30, 0], ["cassa", 0, 30]]),
];
const f24 = [{ tributo_code: "1001", tributo_descrizione: "Ritenute", importo: 120.5, data_scadenza: "2026-01-16", anno: 2026, mese: 1 }];

function builder(table: string) {
  const tante = Array.from({ length: state.quante }, (_, i) => scrittura(i + 4, "2026-03-01", "manuale", `Spesa ${i}`, [["spese", 1, 0], ["cassa", 0, 1]]));
  const dati = table === "contabilita_conti" ? conti : table === "contabilita_scritture" ? [...base, ...tante] : table === "f24_entries" ? (state.aPosto ? [] : f24)
    : table === "contabilita_esercizi" ? { anno: 2026, chiuso_il: null as string | null, stampato_fino_al: null as string | null, stampe: [] as unknown[], generato_il: null as string | null, generato_esito: state.aPosto ? null : { errori: ["Fattura 12: manca il cliente"], avvisi: [] as string[] } } : [];
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "or", "not", "gte", "lte", "order", "range", "limit", "in", "is", "maybeSingle", "single"]) b[m] = () => b;
  let primaDi = Infinity;
  b.lt = (_c: string, n: number) => { primaDi = n; return b; };
  b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ count: 0, error: null as unknown,
    data: table === "contabilita_scritture" ? (dati as typeof base).filter((s) => s.numero < primaDi).sort((x, y) => y.numero - x.numero).slice(0, 1000) : dati }).then(ok);
  return b;
}
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (t: string) => builder(t),
  rpc: async (fn: string, args: Record<string, unknown>) => {
    state.rpc.push({ fn, args });
    if (fn === "contabilita_puo_scrivere") return { data: state.puoScrivere, error: null };
    if (fn === "contabilita_quadratura_banca") return state.bancaRotta ? { data: null as unknown, error: { message: "Timeout" } }
      : { data: state.aPosto ? { al: "2026-12-25", contabile: 0, banca: 0, differenza: 0, conti: [] } : { al: "2026-12-25", contabile: -580, banca: -480, differenza: 100, conti: [{ nome: "Banca Uno", manuale: false, saldo: -480, ultimo_movimento: "2026-12-24", giorni_fermo: 1, movimenti: 9, da_riconciliare: 3, importo_da_riconciliare: 100 }] }, error: null };
    if (fn === "contabilita_costi_senza_conto") return { data: { fatture: 0, importo: 0, fornitori: [] }, error: null };
    if (fn === "paghe_scoperti") return { data: { scoperti: [], altrove: [], puoScrivere: true }, error: null };
    return { data: null, error: null };
  },
} }));
vi.mock("@/hooks/useControlloIva", async (vero) => ({ ...(await vero<object>()), useControlloIva: () => ({ data: undefined as unknown, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true, canViewBilling: true, isLoading: false }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-finta" } }) }));
vi.mock("@/hooks/useAnagraficaAzienda", () => ({ useAnagraficaAzienda: () => ({ data: { ragione_sociale: "Prova srl" } }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));

import ContabilitaGenerale from "@/components/contabilita/ContabilitaGenerale";

Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
const Dove = () => <output data-testid="dove">{useLocation().search}</output>;
const dove = () => new URLSearchParams(screen.getByTestId("dove").textContent!);
const apri = (cerca = "?anno=2026") => render(
  <MemoryRouter initialEntries={[`/${cerca}`]}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ContabilitaGenerale /><Dove /></QueryClientProvider></MemoryRouter>);
beforeEach(() => { Object.assign(state, { rpc: [], puoScrivere: true, bancaRotta: false, aPosto: false, quante: 0 }); localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("si apre sulla situazione: ogni cosa nel suo gruppo, col posto dove si sistema", async () => {
  apri();
  const registrare = await screen.findByRole("region", { name: "Da registrare" });
  expect(await within(registrare).findByText("3 movimenti di banca da riconciliare")).toBeTruthy();
  expect(within(registrare).getByText("1 documenti non registrati")).toBeTruthy();
  expect(within(registrare).getAllByRole("link", { name: "Vai alla Tesoreria" })[0]).toHaveAttribute("href", "/azienda/tesoreria");
  expect(within(screen.getByRole("region", { name: "Non quadra" })).getByText(/La banca non torna di 100,00/)).toBeTruthy();
  const scade = screen.getByRole("region", { name: "Scade" });
  fireEvent.click(await within(scade).findByRole("button", { name: "Apri F24" }));
  expect(dove().get("iva_vista")).toBe("f24");
});

it("un controllo non letto non passa per «a posto»; quando è tutto a posto lo dice", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
  Object.assign(state, { aPosto: true, bancaRotta: true });
  apri();
  expect(await screen.findByText(/Controlli non letti: Banca/)).toBeTruthy();
  expect(screen.queryByText(/sono a posto/)).toBeNull();
  state.bancaRotta = false;
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByText("I conti del 2026 sono a posto.")).toBeTruthy();
});

it("al cambio di anno segnala che l’esercizio precedente è ancora aperto", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-02T12:00:00Z"));
  state.aPosto = true;
  apri();
  expect(await screen.findByText("L'esercizio 2026 è ancora da chiudere")).toBeTruthy();
  expect(screen.queryByText(/sono a posto/)).toBeNull();
});

it("i collegamenti di prima aprono ancora le scritture", async () => {
  apri("?anno=2026&nuova=scrittura");
  expect(await screen.findByRole("dialog")).toHaveTextContent("Nuova scrittura Dare/Avere");
  cleanup();
  apri("?anno=2026&cg_cerca=Prelievo");
  expect(await screen.findByText("Prelievo")).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Da registrare" })).toBeNull();
});

it("si duplica una scrittura a mano, si pareggia con «=» e si registra con Ctrl+Invio", async () => {
  apri("?anno=2026&vista=scritture");
  fireEvent.click(await screen.findByRole("button", { name: /Apri scrittura 2\/2026/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Duplica" }));
  const finestra = await screen.findByRole("dialog", { name: "Copia di una scrittura" });
  const dare = within(finestra).getByLabelText("Dare, riga 1"), avere = within(finestra).getByLabelText("Avere, riga 2");
  expect(dare).toHaveValue("80");
  fireEvent.change(dare, { target: { value: "95,50" } });
  expect(within(finestra).getByRole("status")).toHaveTextContent(/Differenza 15,50/);
  expect(within(finestra).getByRole("button", { name: "Registra" })).toBeDisabled();
  fireEvent.keyDown(avere, { key: "=" });
  expect(avere).toHaveValue("95,50");
  expect(within(finestra).getByRole("status")).toHaveTextContent("Quadra");
  fireEvent.keyDown(avere, { key: "Enter", ctrlKey: true });
  await waitFor(() => expect(state.rpc.filter((c) => c.fn === "contabilita_registra_scrittura")).toHaveLength(1));
  const mandata = state.rpc.find((c) => c.fn === "contabilita_registra_scrittura")!.args;
  expect(JSON.stringify(mandata)).toContain('"dare":95.5');
  expect(JSON.stringify(mandata)).toContain("Prelievo");
});

it("dal bilancio al conto e ritorno, con la data scelta e il mastro ancora aperto", async () => {
  apri("?anno=2026&vista=bilancio&bi_al=2026-11-30");
  const attivo = within(await screen.findByRole("region", { name: "Stato patrimoniale" })).getByText("Disponibilità liquide");
  const mastro = attivo.closest("details")!;
  mastro.open = true;
  fireEvent(mastro, new Event("toggle"));
  fireEvent.click(within(mastro).getByRole("button", { name: /Cassa/ }));
  expect(dove().get("conto")).toBe("cassa");
  expect(await screen.findByText("Totale del conto")).toBeTruthy();
  expect(screen.getByText("Piccole spese")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Torna a Bilancio" }));
  expect(await screen.findByLabelText("Bilancio al")).toHaveValue("2026-11-30");
  expect(within(screen.getByRole("region", { name: "Stato patrimoniale" })).getByText("Disponibilità liquide").closest("details")!.open).toBe(true);
});

it("il giornale con migliaia di righe ne disegna poche, ma i totali sono di tutte", async () => {
  state.quante = 1500;
  apri("?anno=2026&vista=giornale");
  // 500 + 80 + 30 delle tre scritture, più 1500 da un euro.
  const totali = (await screen.findByText("Totali dell'esercizio")).closest("tr")!;
  expect(within(totali).getAllByText(/2\.110,00/)).toHaveLength(2);
  expect(document.querySelectorAll("tr[data-riga]").length).toBeLessThanOrEqual(100);
});

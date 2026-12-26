import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { canoneAllAnno } from "@/lib/manutenzione/contratto";
import { componiMacro } from "@/lib/manutenzione/macroManutenzione";
import { leggiCruscottoGenerali } from "@/lib/orders/generali/cruscottoGenerali";
import { leggiRiepilogo, modelliAMano, modelliValidi } from "@/lib/orders/commesseGenerali";

const giorno = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const m = vi.hoisted(() => ({
  tabelle: {} as Record<string, unknown[]>, letture: [] as string[], rpc: vi.fn(),
  permessi: { canEditOrders: true, canEditTickets: true, canViewCosts: true, solaLettura: false } as Record<string, boolean>,
}));
vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string) => {
    m.letture.push(tabella);
    const p: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: m.tabelle[tabella] ?? [], error: null }).then(ok) };
    for (const k of ["select", "eq", "not", "is", "order", "range", "limit"]) p[k] = () => p;
    // Qui nessun contratto vale per tutta la commessa.
    p.in = (k: string) => (k === "commessa_generale_id" ? { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok) } : p);
    return p;
  };
  return { supabase: { from: catena, rpc: m.rpc } };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.permessi }));
vi.mock("@/components/manutenzione/NuovoImpiantoWizard", () => ({
  NuovoImpiantoWizard: (p: Record<string, unknown>) => <div data-testid="wizard">{JSON.stringify({ c: p.clienteIniziale ?? null, m: p.macroId, n: p.nelleCommesse })}</div>,
}));
import { MacroManutenzione } from "@/components/orders/generali/MacroManutenzione";
import { haManutenzioniNelleCommesse, senzaManutenzioni } from "@/hooks/useCommesseGenerali";
import { PortaNelleCommesse } from "@/components/manutenzione/PortaNelleCommesse";

const riepilogo = (clienteId: string | null = "rossi") => leggiRiepilogo({
  generale: { id: "macro", codice: "O-7", nome: "Manutenzioni — Mario Rossi", cliente: "Mario Rossi", cliente_id: clienteId, modello: "manutenzione" },
  figlie: [
    { id: "s1", codice: "MAN-0001", nome: "Caldaia — Baxi", costo: 40, importo: 0 },
    { id: "s2", codice: "MAN-0002", nome: "Cancello", costo: 0, importo: 0 },
    { id: "s3", codice: "O-9", nome: "Sostituzione motore", importo: 900, stato_nome: "In corso" },
  ],
  permessi: { importi: true, costi: true, margini: true },
})!;
const vedi = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

beforeEach(() => {
  m.letture = []; m.rpc.mockReset();
  m.permessi = { canEditOrders: true, canEditTickets: true, canViewCosts: true, solaLettura: false };
  m.tabelle = {
    impianti_cliente: [
      { id: "i1", commessa_manutenzione_id: "s1", attivo: true, customer: { first_name: "Mario", last_name: "Rossi", business_name: null } },
      { id: "i2", commessa_manutenzione_id: "s2", attivo: true, customer: null },
    ],
    piani_manutenzione: [{ impianto_id: "i1", prossima_scadenza: giorno(60) }, { impianto_id: "i2", prossima_scadenza: giorno(-10) }],
    contratti_manutenzione: [{ impianto_id: "i1", nome_contratto: "Cura annuale", stato: "attivo", importo_canone: 30, tipo_fatturazione: "mensile" }],
    tickets: [{ impianto_id: "i2" }],
  };
});

it("i canoni si sommano all'anno e solo dai contratti attivi", () => {
  expect(canoneAllAnno({ stato: "attivo", importo_canone: 100, tipo_fatturazione: "trimestrale" })).toBe(400);
  expect(canoneAllAnno({ stato: "sospeso", importo_canone: 100, tipo_fatturazione: "mensile" })).toBe(0);
});

it("prima chi è in ritardo, le archiviate in fondo e fuori dai conti", () => {
  const f = riepilogo().figlie;
  const macro = componiMacro(f, [
    { id: "i1", commessa_manutenzione_id: "s1", attivo: false, cliente: null },
    { id: "i2", commessa_manutenzione_id: "s2", attivo: true, cliente: null },
  ], [{ impianto_id: "i1", prossima_scadenza: giorno(-90) }, { impianto_id: "i2", prossima_scadenza: giorno(3) }], [], new Map());
  expect(macro.righe.map((r) => r.commessa.id)).toEqual(["s2", "s1"]);
  expect(macro).toMatchObject({ attive: 1, scadute: 0, inScadenza: 1 });
  expect(macro.extra.map((x) => x.id)).toEqual(["s3"]);
});

it("il tipo si accende come gli altri ma non nasce dalla finestra delle generali", () => {
  expect(modelliValidi(["manutenzione", "appalto"])).toEqual(["appalto", "manutenzione"]);
  expect(modelliAMano(["appalto", "manutenzione"])).toEqual(["appalto"]);
});

it("la pagina: numeri, righe che aprono la sottocommessa e lavori fuori contratto a parte", async () => {
  vedi(<MacroManutenzione riepilogo={riepilogo()} />);
  const numeri = await screen.findByRole("region", { name: "I numeri delle manutenzioni" });
  expect(numeri).toHaveTextContent(/Manutenzioni\s*2/);
  expect(numeri).toHaveTextContent(/In ritardo\s*1/);
  expect(numeri).toHaveTextContent(/Canoni all'anno\s*360/);
  const link = screen.getAllByRole("link");
  expect(link.map((l) => l.getAttribute("href"))).toEqual(["/azienda/ordini", "/azienda/ordini/s2", "/azienda/ordini/s1", "/azienda/ordini/s3"]);
  expect(screen.getByRole("region", { name: "Lavori fuori contratto" })).toHaveTextContent("Sostituzione motore");
});

it("nella macro di tutti si legge il cliente e una nuova manutenzione sceglie da sola la commessa", async () => {
  vedi(<MacroManutenzione riepilogo={riepilogo(null)} />);
  expect(await screen.findByText("MAN-0001 · Mario Rossi")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Nuova manutenzione" }));
  expect(screen.getByTestId("wizard")).toHaveTextContent('{"c":null,"m":null,"n":true}');
});

it("chi legge soltanto non può aggiungere né togliere, e senza costi non vede soldi", async () => {
  m.permessi = { canEditOrders: false, canEditTickets: false, canViewCosts: false, solaLettura: true };
  vedi(<MacroManutenzione riepilogo={{ ...riepilogo(), figlie: riepilogo().figlie.map((f) => ({ ...f, importo: null as number | null, costo: null as number | null })), permessi: { importi: false, costi: false, margini: false } }} />);
  expect(await screen.findByRole("region", { name: "I numeri delle manutenzioni" })).toHaveTextContent(/In ritardo\s*1/);
  expect(screen.queryByRole("button", { name: /Aggiungi|Nuova manutenzione|Altre azioni/ })).toBeNull();
  expect(screen.queryByText(/€/)).toBeNull();
});

it("tipo spento: nessuna lettura e nessun invito", () => {
  const { container } = vedi(<PortaNelleCommesse attivo={false} />);
  expect(container).toBeEmptyDOMElement();
  expect(m.letture).toEqual([]);
});

it("prima si vede la prova, poi si conferma", async () => {
  m.tabelle.impianti_cliente = [{ id: "i1", commessa_manutenzione_id: null }, { id: "i2", commessa_manutenzione_id: "s2" }];
  m.tabelle.orders = [];
  m.rpc.mockResolvedValue({ data: [{ macro_id: "macro", nome: "Manutenzioni — Mario Rossi", cliente: "Mario Rossi", nuova: true, cose: [{ impianto_id: "i1", commessa_id: "x", nome: "Caldaia", codice: "MAN-0001", cliente: "Mario Rossi" }] }], error: null });
  vedi(<PortaNelleCommesse attivo />);
  // Anche quella la cui commessa è nel cestino è da riportare.
  expect(await screen.findByText("2 manutenzioni non sono ancora nelle commesse.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Porta nelle commesse" }));
  expect(await screen.findByText("MAN-0001 · Caldaia")).toBeInTheDocument();
  expect(m.rpc.mock.calls.map((c) => c[1].p_prova)).toEqual([true]);
  fireEvent.click(screen.getByRole("button", { name: "Porta dentro" }));
  await waitFor(() => expect(m.rpc.mock.calls.map((c) => c[1].p_prova)).toEqual([true, false]));
  expect(m.rpc.mock.calls[1][1]).toMatchObject({ p_azienda: "azienda", p_impianti: ["i1", "i2"], p_macro: null });
});

it("il cruscotto non scambia le manutenzioni per operazioni immobiliari", () => {
  const riga = (modello: string) => ({ id: modello, codice: "O-1", modello, in_corso: true, riepilogo: { generale: { id: modello, nome: modello, modello }, figlie: [] as unknown[], permessi: {} } });
  const c = leggiCruscottoGenerali({ attiva: true, permessi: {}, generali: [riga("manutenzione"), riga("sviluppo"), riga("appalto")] })!;
  expect([c.appalti.length, c.operazioni.length]).toEqual([1, 1]);
});

it("la colonna delle schede si chiede solo dove c'è una commessa «Manutenzioni»", async () => {
  m.tabelle.commesse_generali = [];
  expect(await haManutenzioniNelleCommesse("azienda")).toBe(false);
  m.tabelle.commesse_generali = [{ order_id: "macro" }];
  expect(await haManutenzioniNelleCommesse("azienda")).toBe(true);
  const eq = vi.fn(() => "filtrata");
  expect([senzaManutenzioni({ eq }, false), senzaManutenzioni({ eq }, true)]).toEqual([{ eq }, "filtrata"]);
  expect(eq).toHaveBeenCalledExactlyOnceWith("di_manutenzione", false);
});

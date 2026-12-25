import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { contrattoPrincipale, statoRinnovo, unAnnoDopo, type ContrattoManutenzione } from "@/lib/manutenzione/contratto";
import { componiMacro } from "@/lib/manutenzione/macroManutenzione";
import { leggiRiepilogo } from "@/lib/orders/commesseGenerali";

const m = vi.hoisted(() => ({
  tabelle: {} as Record<string, unknown[]>, scritture: [] as [string, string, unknown][], funzioni: {} as Record<string, unknown>, chiamate: [] as [string, unknown][],
  permessi: { canEditOrders: true, canEditTickets: true, canViewCosts: true, canViewBilling: true, solaLettura: false } as Record<string, boolean>,
  fattura: null as Record<string, unknown> | null,
}));
vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string) => {
    let filtri: [string, unknown][] = [];
    const dati = () => (m.tabelle[tabella] ?? []).filter((r) => filtri.every(([k, v]) => (Array.isArray(v) ? v.includes((r as never)[k]) : (r as never)[k] === undefined || (r as never)[k] === v)));
    const p: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: dati(), error: null }).then(ok) };
    for (const k of ["select", "not", "is", "order", "range", "limit"]) p[k] = () => p;
    p.eq = (k: string, v: unknown): unknown => { if (k !== "company_id") filtri = [...filtri, [k, v]]; return p; };
    p.in = (k: string, v: unknown): unknown => { filtri = [...filtri, [k, v]]; return p; };
    p.single = (): unknown => Promise.resolve({ data: dati()[0] ?? null, error: null });
    for (const k of ["insert", "update"]) p[k] = (v: unknown): unknown => { m.scritture.push([tabella, k, v]); const e: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [{ id: "x" }], error: null }).then(ok) }; e.eq = (): unknown => e; e.select = (): unknown => e; return e; };
    return p;
  };
  return { supabase: { from: catena, rpc: (f: string, a: unknown) => { m.chiamate.push([f, a]); return Promise.resolve({ data: m.funzioni[f] ?? null, error: null }); } } };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.permessi }));
vi.mock("@/components/manutenzione/NuovoImpiantoWizard", () => ({ NuovoImpiantoWizard: (): null => null }));
vi.mock("@/components/tickets/CreaFatturaAssistenzaDialog", () => ({ CreaFatturaAssistenzaDialog: (p: Record<string, unknown>): null => { m.fattura = p; return null; } }));
import { MacroManutenzione } from "@/components/orders/generali/MacroManutenzione";

const ORA = "2026-12-22";
const contratto = (x: Partial<ContrattoManutenzione> = {}): ContrattoManutenzione => ({
  id: "c1", nome_contratto: "Tutto compreso", stato: "attivo", importo_canone: 500, tipo_fatturazione: "semestrale", data_inizio: "2020-01-01", data_scadenza: new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10),
  rinnovo_automatico: true, note: null, customer_id: "rossi", impianto_id: null, commessa_generale_id: "macro", visite_comprese: 2, ...x,
});
const riepilogo = leggiRiepilogo({
  generale: { id: "macro", codice: "O-7", nome: "Manutenzioni — Mario Rossi", cliente: "Mario Rossi", cliente_id: "rossi", modello: "manutenzione" },
  figlie: [{ id: "s1", codice: "MAN-0001", nome: "Caldaia", costo: 40, importo: 0 }, { id: "s2", codice: "MAN-0002", nome: "Cancello", costo: 0, importo: 0 }],
  permessi: { importi: true, costi: true, margini: true },
})!;
const vedi = (r = riepilogo) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><MacroManutenzione riepilogo={r} /></MemoryRouter></QueryClientProvider>);

beforeEach(() => {
  m.scritture = []; m.chiamate = []; m.fattura = null;
  m.permessi = { canEditOrders: true, canEditTickets: true, canViewCosts: true, canViewBilling: true, solaLettura: false };
  m.tabelle = {
    impianti_cliente: [{ id: "i1", commessa_manutenzione_id: "s1", attivo: true, customer: null }, { id: "i2", commessa_manutenzione_id: "s2", attivo: true, customer: null }],
    contratti_manutenzione: [contratto()],
  };
  m.funzioni = {
    manutenzione_canoni_da_fatturare: [{ contratto_id: "c1", nome_contratto: "Tutto compreso", cliente_id: "rossi", cliente: "Mario Rossi", impianto_id: null, macro_id: "macro", dal: "2026-07-01", al: "2026-12-31", importo: 500 }],
    manutenzione_copertura: { contratto_id: "c1", nome: "Tutto compreso", tutta: true, comprese: 2, usate: 1, compreso: true },
    manutenzione_conto: { canoni: 500, bozze: 0, extra: 80, costi: 130 },
  };
});

it("scadenze e anni: vicino, scaduto, e il 29 febbraio non salta al primo marzo", () => {
  expect(statoRinnovo({ stato: "attivo", data_scadenza: "2027-02-20" }, ORA)).toBe("vicino");
  expect(statoRinnovo({ stato: "attivo", data_scadenza: "2027-02-21" }, ORA)).toBeNull();
  expect(statoRinnovo({ stato: "attivo", data_scadenza: "2026-12-21" }, ORA)).toBe("scaduto");
  expect(statoRinnovo({ stato: "sospeso", data_scadenza: "2026-12-21" }, ORA)).toBeNull();
  expect([unAnnoDopo("2028-02-29"), unAnnoDopo("2026-12-31")]).toEqual(["2029-02-28", "2027-12-31"]);
  expect(contrattoPrincipale([contratto({ id: "a", stato: "terminato", data_inizio: "2027-01-01" }), contratto({ id: "b" })])?.id).toBe("b");
});

it("il contratto comune si conta una volta, anche se ricorda la cosa da cui è nato", () => {
  const suo = contratto({ impianto_id: "i1" });
  const macro = componiMacro(riepilogo.figlie, m.tabelle.impianti_cliente as never, [], [suo], new Map(), suo);
  expect(macro).toMatchObject({ coperte: true, canoniAnno: 0, conContratto: 0 });
});

it("la pagina: contratto, visite, canone maturato e margine, ognuno una volta sola", async () => {
  vedi();
  const blocco = await screen.findByRole("region", { name: "Contratto" });
  expect(await within(blocco).findByText(/1 usate su 2/)).toBeInTheDocument();
  expect(blocco).toHaveTextContent(/1\.?000.*all'anno/);
  expect(await within(blocco).findByText("01/07/2026 – 31/12/2026")).toBeInTheDocument();
  expect(await within(blocco).findByText(/^Margine .*450/)).toBeInTheDocument();
  expect(screen.queryByText("Senza contratto")).toBeNull();
  expect(within(screen.getByRole("region", { name: "I numeri delle manutenzioni" })).queryByText("Costi")).toBeNull();
  // La fattura parte col periodo già scritto e senza toccare niente da sola.
  fireEvent.click(within(blocco).getByRole("button", { name: /Fattura il canone/ }));
  expect(m.fattura).toMatchObject({ contrattoId: "c1", periodo: { dal: "2026-07-01", al: "2026-12-31" }, defaultImporto: 500, customerId: "rossi" });
  expect(m.scritture).toEqual([]);
  // «Già fatturato» vale fino alla fine del periodo, non solo dal suo primo giorno.
  fireEvent.keyDown(within(blocco).getAllByRole("button", { name: "Altre azioni" })[0], { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: /Già fatturato/ }));
  await waitFor(() => expect(m.scritture).toEqual([["contratti_manutenzione", "update", { canoni_fatturati_fino: "2026-12-31" }]]));
});

it("due contratti nella stessa commessa: ogni canone dice di quale è", async () => {
  m.funzioni.manutenzione_canoni_da_fatturare = [...(m.funzioni.manutenzione_canoni_da_fatturare as object[]), { contratto_id: "c2", nome_contratto: "Solo caldaia", cliente_id: "rossi", cliente: "Mario Rossi", impianto_id: "i1", macro_id: "macro", dal: "2026-07-01", al: "2026-12-31", importo: 90 }];
  vedi();
  const canoni = await screen.findByRole("list", { name: "Canoni da fatturare" });
  expect(within(canoni).getByText("Tutto compreso")).toBeInTheDocument();
  expect(within(canoni).getByText("Solo caldaia")).toBeInTheDocument();
});

it("il rinnovo lo conferma una persona e manda la scadenza che ha visto", async () => {
  vedi();
  fireEvent.click(await screen.findByRole("button", { name: "Rinnova" }));
  const finestra = await screen.findByRole("dialog");
  fireEvent.change(within(finestra).getByLabelText(/Canone/), { target: { value: "520,50" } });
  fireEvent.click(within(finestra).getByRole("button", { name: "Rinnova" }));
  const c = contratto();
  await waitFor(() => expect(m.chiamate).toContainEqual(["manutenzione_rinnova_contratto", { p_contratto: "c1", p_scadenza_attuale: c.data_scadenza, p_scadenza: unAnnoDopo(c.data_scadenza!), p_canone: 520.5 }]));
});

it("senza contratto se ne aggiunge uno per tutte; chi non vede i soldi non li vede e non li azzera", async () => {
  m.tabelle.contratti_manutenzione = [{ ...contratto(), commessa_generale_id: null, impianto_id: "i1" }];
  m.funzioni = {};
  const { unmount } = vedi();
  fireEvent.keyDown(await screen.findByRole("button", { name: "Aggiungi" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Un contratto per tutte" }));
  const nuovo = await screen.findByRole("dialog");
  expect(nuovo).toHaveTextContent("Una manutenzione ha già un contratto suo");
  fireEvent.change(within(nuovo).getByLabelText("Canone (€)"), { target: { value: "300" } });
  fireEvent.click(within(nuovo).getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(m.scritture[0]).toMatchObject(["contratti_manutenzione", "insert", { commessa_generale_id: "macro", customer_id: "rossi", importo_canone: 300, visite_comprese: null, company_id: "azienda" }]));
  expect(m.scritture[0][2]).not.toHaveProperty("impianto_id");
  unmount();

  m.scritture = []; m.chiamate = []; m.tabelle.contratti_manutenzione = [contratto()];
  m.permessi = { ...m.permessi, canViewCosts: false, canViewBilling: false };
  vedi({ ...riepilogo, permessi: { importi: false, costi: false, margini: false } });
  fireEvent.click(await screen.findByRole("button", { name: "Modifica contratto" }));
  const finestra = await screen.findByRole("dialog");
  expect(within(finestra).queryByLabelText("Canone (€)")).toBeNull();
  fireEvent.click(within(finestra).getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(m.scritture).toHaveLength(1));
  expect(m.scritture[0][2]).not.toHaveProperty("importo_canone");
  expect(screen.queryByText(/€/)).toBeNull();
  expect(m.chiamate.map(([f]) => f)).not.toContain("manutenzione_conto");
}, 20000);

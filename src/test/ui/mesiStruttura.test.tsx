import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CompanyStructureResult } from "@/hooks/controlloGestione/useCompanyStructure";

const m = vi.hoisted(() => ({
  tabelle: {} as Record<string, unknown>, rpc: vi.fn(), leggi: vi.fn(), admin: true, solaLettura: false,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-a" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: m.admin, solaLettura: m.solaLettura }) }));
vi.mock("@/hooks/controlloGestione/useCompanyStructure", () => ({ leggiStrutturaAzienda: m.leggi }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: m.rpc,
    from: (tabella: string) => {
      const b: Record<string, unknown> = {};
      for (const k of ["select", "eq", "is", "order", "limit", "abortSignal"]) b[k] = () => b;
      b.maybeSingle = () => Promise.resolve({ data: m.tabelle[tabella] ?? null, error: null });
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve(ok({ data: [], error: null }));
      return b;
    },
  },
}));
import { strutturaStorica } from "@/lib/controlloGestione/strutturaStorica";
import { MesiStruttura } from "@/components/costi/MesiStruttura";

const storico = strutturaStorica(
  [{ id: "a", status: "in_corso", percentuale_avanzamento: 10, work_start_date: "2026-01-01", work_end_date: null } as never],
  [{ id: "c", nome: "Affitto", categoria: "Affitto", importo: 1000, dal: "2026-01-01" }], "2026-03-10", new Set(),
  [{ mese: "2026-01", revisione: 1, calcolataIl: "2026-02-05T09:00:00Z", origine: 100000, attribuito: 100000, azienda: 0, giorni_scoperti: 0, commesse: [] }],
);
const dati = (extra = {}) => ({
  today: "2026-03-10", storico, fuoriRiparto: { righe: 0, totale: 0 }, storni: { righe: 0, totale: 0 }, ...extra,
}) as unknown as CompanyStructureResult;
const apri = (d = dati()) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MesiStruttura dati={d} /></QueryClientProvider>,
);
beforeEach(() => {
  m.tabelle = {}; m.admin = true; m.solaLettura = false;
  m.rpc.mockReset(); m.leggi.mockReset().mockResolvedValue({ storico });
});
afterEach(cleanup);
const scegliMese = async (stato: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name: stato }));
  fireEvent.change(await screen.findByLabelText(/Motivo e riferimento/), { target: { value: "Verificato col consulente" } });
};

it("mostra quali mesi sono congelati e fa scegliere solo quelli conclusi", () => {
  apri();
  expect(screen.getByRole("button", { name: /Congelato il/ })).toBeTruthy();
  // Febbraio si può chiudere; marzo è in corso e resta solo testo.
  expect(screen.getAllByText("Aperto, ricalcolato")).toHaveLength(2);
  expect(screen.getAllByRole("button", { name: "Aperto, ricalcolato" })).toHaveLength(1);
});

it.each([[false, false], [true, true]])("chi non amministra o ha la sola lettura vede i mesi ma non li chiude", (admin, solaLettura) => {
  m.admin = admin; m.solaLettura = solaLettura;
  apri();
  expect(screen.getByText(/Congelato il/)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("alla chiusura rilegge la struttura e manda la fotografia insieme al motivo", async () => {
  m.rpc.mockResolvedValue({ data: { stato: "chiuso" }, error: null });
  apri();
  await scegliMese("Aperto, ricalcolato");
  fireEvent.click(screen.getByRole("button", { name: "Conferma chiusura mese" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledTimes(1));
  expect(m.leggi).toHaveBeenCalledWith("azienda-a", undefined, "2026-02");
  const [nome, dato] = m.rpc.mock.calls[0];
  expect(nome).toBe("struttura_chiudi_mese");
  expect(dato).toMatchObject({ p_company: "azienda-a", p_mese: "2026-02-01", p_revisione: 0, p_motivo: "Verificato col consulente",
    p_foto: { mese: "2026-02", origine: 100000, attribuito: 100000, azienda: 0, commesse: [{ order_id: "a", quota: 100000 }] } });
});

it("se la struttura non si legge il mese non si chiude", async () => {
  m.leggi.mockRejectedValue(new Error("Lettura fallita"));
  apri();
  await scegliMese("Aperto, ricalcolato");
  fireEvent.click(screen.getByRole("button", { name: "Conferma chiusura mese" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Lettura fallita");
  expect(m.rpc).not.toHaveBeenCalled();
});

it("la riapertura passa dalla chiusura che c'era già, col motivo", async () => {
  m.tabelle = { fiscalita_periodi: { stato: "chiuso", revisione: 1, motivo: "ok", aggiornato_il: "" }, struttura_mesi_foto: { calcolata_il: "2026-02-05T09:00:00Z" } };
  m.rpc.mockResolvedValue({ data: { stato: "aperto" }, error: null });
  apri();
  await scegliMese(/Congelato il/);
  expect(screen.queryByRole("button", { name: "Congela la quota di struttura" })).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Riapri mese con motivo" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("fiscalita_transizione_periodo",
    { p_company: "azienda-a", p_mese: "2026-01-01", p_revisione: 1, p_motivo: "Verificato col consulente", p_stato: "aperto" }));
});

it("un mese già chiuso prima si congela solo se lo si chiede", async () => {
  m.tabelle = { fiscalita_periodi: { stato: "chiuso", revisione: 3, motivo: "ok", aggiornato_il: "" } };
  m.rpc.mockResolvedValue({ data: { ok: true }, error: null });
  apri();
  await scegliMese("Aperto, ricalcolato");
  expect(m.rpc).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Congela la quota di struttura" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("struttura_fotografa_mese", expect.objectContaining({ p_mese: "2026-02-01", p_revisione: 3 })));
});

it("dice quanto resta fuori dal riparto e quali storni non vengono sottratti", () => {
  apri(dati({ fuoriRiparto: { righe: 2, totale: 1500 }, storni: { righe: 1, totale: -300 } }));
  expect(screen.getByText(/fuori dalla quota di struttura: 2, per 1\.?500,00/)).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toMatch(/importo negativo: 1, per -300,00/);
});

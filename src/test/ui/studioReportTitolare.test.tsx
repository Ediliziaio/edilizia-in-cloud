import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AccountantReport from "@/pages/accountant/AccountantReport";

const finto = vi.hoisted(() => ({ rpc: vi.fn(), risposte: {} as Record<string, unknown> }));
vi.mock("@/hooks/useSEO", () => ({ useSEO: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: finto.rpc } }));
vi.mock("@/hooks/accountant/useAccountantPortalData", () => ({
  useAccountantFirm: () => ({ data: { id: "studio", name: "Studio Bianchi", brand_name: null as string | null, brand_logo_url: null as string | null } }),
  useAccountantCompanies: () => ({ data: [{ company_id: "a", id: "d-a", status: "active", company: { name: "Impresa Alfa" } }], isPending: false, isError: false, refetch: vi.fn() }),
}));

const chiamate = (nome: string) => finto.rpc.mock.calls.filter((c) => c[0] === nome).map((c) => c[1]);
const mese = (m: string, v: number) => ({ mese: `${m}-01`, emesse: 3, emesse_imponibile: v, emesse_iva: v / 10, ricevute: 2, ricevute_imponibile: 100, ricevute_iva: 22, da_contabilizzare: 0, chiuso: false });
const colleghi = (ruolo: string) => [{ user_id: "io", nome: "Anna", ruolo, sono_io: true }, { user_id: "luca", nome: "Luca", ruolo: "collaborator", sono_io: false }];

function apri(percorso = "/commercialista/report?cliente=a&periodo=2026-11") {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[percorso]}><Routes>
    <Route path="/commercialista/report" element={<AccountantReport />} />
  </Routes></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  finto.risposte = {
    studio_colleghi: colleghi("owner"),
    studio_elenco_clienti: [{ company_id: "a", responsabile: "io", nota: null, iva_periodicita: null, iva_regime: null }],
    studio_cliente_andamento: [mese("2026-11", 1000), mese("2025-11", 4000)],
    studio_cliente_scaduti: [], studio_cliente_scaduti_fasce: [{ verso: "entrata", fascia: "oltre_90", quante: 2, residuo: 15000 }],
    studio_chiusura_periodo: [{ company_id: "a", emesse: 3, ricevute: 2, bozze: 0, scartate: 0, da_contabilizzare: 0, senza_importi: 0, possibili_doppioni: 0, lipe_confermate: 0, lipe_inviate: 0, mesi_chiusi_azienda: 0, stato: "aperta", controlli: [], nota: null, fotografia: null, revisione: 0 }],
    studio_revisione_controlli: [], studio_perimetro_clienti: [], studio_movimenti_da_riconciliare: [{ company_id: "a", da_lavorare: 3, con_proposta: 0, importo: 500, piu_vecchio: "2026-11-03" }], studio_report_cliente: [],
  };
  finto.rpc.mockImplementation(async (nome: string) => { const r = finto.risposte[nome]; return r instanceof Error ? { data: null, error: r } : { data: r ?? 1, error: null }; });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("numeri del periodo col confronto, scaduti per fascia e tre criticità proposte che si salvano in bozza", async () => {
  apri();
  const report = within(await screen.findByRole("article", { name: "Report di Novembre 2026 per Impresa Alfa" }));
  const fatturato = report.getByRole("row", { name: /^Fatturato/ });
  expect(fatturato.textContent).toMatch(/-75%/);
  expect(report.getByText("oltre 90 giorni · 2")).toBeTruthy();
  expect(report.getByText("Da completare")).toBeTruthy();
  expect((await report.findByLabelText("Titolo della criticità 1") as HTMLInputElement).value).toBe("Crediti scaduti da incassare");
  expect((report.getByLabelText("Titolo della criticità 2") as HTMLInputElement).value).toBe("Fatturato in calo");
  fireEvent.change(report.getByLabelText("Chi se ne occupa, criticità 2"), { target: { value: "luca" } });
  fireEvent.change(report.getByLabelText("Entro quando, criticità 2"), { target: { value: "2027-01-15" } });
  fireEvent.click(report.getByRole("button", { name: "Togli la criticità 3" }));
  fireEvent.change(report.getByRole("textbox", { name: "Commento dello studio" }), { target: { value: "Mese debole, da seguire." } });
  fireEvent.click(report.getByRole("button", { name: "Salva bozza" }));
  await waitFor(() => expect(chiamate("studio_report_salva")).toHaveLength(1));
  expect(chiamate("studio_report_salva")[0]).toMatchObject({ p_studio: "studio", p_azienda: "a", p_dal: "2026-11-01", p_al: "2026-11-30", p_commento: "Mese debole, da seguire.", p_revisione: 0,
    p_criticita: [expect.objectContaining({ chiave: "crediti_scaduti" }), expect.objectContaining({ chiave: "calo_fatturato", responsabile: "luca", scadenza: "2027-01-15" })] });
});

it("una criticità senza motivo non si salva; un report salvato si segna consegnato alla sua revisione", async () => {
  finto.risposte.studio_report_cliente = [{ stato: "bozza", commento: "Ok", criticita: [{ chiave: "a_mano", titolo: "Cassa", motivo: "Poca liquidità", azione: "", responsabile: "impresa", scadenza: null }], revisione: 4, aggiornato_da: "Anna", aggiornato_il: "2026-12-10T10:00:00Z", consegnato_da: null, consegnato_il: null }];
  apri();
  const report = within(await screen.findByRole("article"));
  fireEvent.click(await report.findByRole("button", { name: "Segna come consegnato" }));
  await waitFor(() => expect(chiamate("studio_report_consegnato")).toEqual([{ p_studio: "studio", p_azienda: "a", p_dal: "2026-11-01", p_al: "2026-11-30", p_revisione: 4 }]));
  fireEvent.change(report.getByLabelText("Motivo della criticità 1"), { target: { value: "" } });
  expect((report.getByRole("button", { name: "Salva bozza" }) as HTMLButtonElement).disabled).toBe(true);
  expect(report.getByRole("alert").textContent).toBe("Criticità 1: scrivi il motivo.");
  expect(report.queryByRole("button", { name: "Segna come consegnato" })).toBeNull();
});

it("un lettore legge il report senza comandi; senza le funzioni nuove si prepara e si stampa, senza salvare né inventare fasce", async () => {
  finto.risposte.studio_colleghi = colleghi("viewer");
  apri();
  const lettura = within(await screen.findByRole("article"));
  expect(await lettura.findByText("1. Crediti scaduti da incassare")).toBeTruthy();
  expect(lettura.queryByRole("button", { name: "Salva bozza" })).toBeNull();
  cleanup();

  finto.risposte.studio_colleghi = colleghi("owner");
  finto.risposte.studio_report_cliente = Object.assign(new Error("x"), { code: "PGRST202" });
  finto.risposte.studio_cliente_scaduti_fasce = Object.assign(new Error("x"), { code: "PGRST202" });
  finto.risposte.studio_cliente_scaduti = [{ id: "x", verso: "entrata", descrizione: null, scadenza: "2026-01-10", residuo: 50, quante: 1, totale: 50 }];
  apri();
  const report = within(await screen.findByRole("article"));
  expect(await report.findByText(/Il salvataggio del report non è ancora attivo/)).toBeTruthy();
  expect(report.getAllByText(/Totale senza fasce di ritardo/)).toHaveLength(2);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("esporta gli importi del periodo, IVA e confronto annuale", async () => {
  const csv = vi.spyOn(await import("@/components/shared/import-wizard/scaricaRighe"), "scaricaCsv").mockImplementation(() => {});
  try {
    apri();
    await screen.findByRole("article");
    fireEvent.click(screen.getByRole("button", { name: "Numeri in CSV" }));
    expect(csv).toHaveBeenCalledWith("numeri-impresa-alfa-2026-11-01-2026-11-30.csv",
      expect.stringContaining("Impresa Alfa;2026-11-01;2026-11-30;Fatturato;3;1000;100;1100;4000;-75"));
  } finally {
    csv.mockRestore();
  }
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * Prima nota mostrava «Nuova registrazione», la matita e «Allinea banca e fatture» a chiunque aprisse
 * la pagina: a chi può solo leggere il rifiuto arrivava dal database, al salvataggio.
 */
const s = vi.hoisted(() => ({ role: "company_admin", puoContabilita: true, permessi: {} as Record<string, boolean>, aperta: false }));
const riga = { id: "r1", company_id: "demo", direction: "uscita", amount: 100, entry_date: "2026-11-19", created_at: "2026-11-19", category: "altro", description: "Uscita a mano",
  is_auto: false, notes: null as null, attachment_url: null as null, attachment_name: null as null, cost_id: null as null, documento_fiscale_id: null as null, bank_transaction_id: null as null, invoice_id: null as null };
vi.mock("@/hooks/usePrimaNota", async (importa) => ({
  ...await importa<typeof import("@/hooks/usePrimaNota")>(),
  usePrimaNota: () => ({ entries: [riga], isLoading: false, totalCount: 1, totalPages: 1, saldo: { entrate: 0, uscite: 100, saldo: -100 }, isSaldoLoading: false, monthlyChart: {},
    create: { isPending: false }, remove: { isPending: false }, removeMany: { isPending: false }, update: { isPending: false }, updateNotes: vi.fn(), fetchAllForExport: vi.fn() }),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" }, role: s.role }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => s.permessi }));
vi.mock("@/hooks/useContabilitaPuoScrivere", () => ({ useContabilitaPuoScrivere: () => s.puoContabilita }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/hooks/useAnagraficaAzienda", () => ({ useAnagraficaAzienda: () => ({ data: null as null }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/components/contabilita/DaVerificareCard", () => ({ DaVerificareCard: (): null => null }));
vi.mock("@/components/charts/grafici/GraficoEntrateUscite", () => ({ GraficoEntrateUscite: (): null => null }));
vi.mock("@/components/prima-nota/NewEntryDialog", () => ({ default: (p: { open: boolean; entry?: unknown }): null => { if (p.open && !p.entry) s.aperta = true; return null; } }));

import PrimaNota from "@/pages/azienda/PrimaNota";

beforeEach(() => { s.role = "company_admin"; s.puoContabilita = true; s.permessi = {}; s.aperta = false; });
afterEach(cleanup);
/** I menu a tendina si aprono anche da tastiera. */
const apriMenu = (e: HTMLElement) => fireEvent.keyDown(e, { key: "Enter" });
const apri = () => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><PrimaNota /></QueryClientProvider></MemoryRouter>);
const nuova = () => screen.queryByRole("button", { name: "Nuova registrazione" });
const matita = () => screen.queryByRole("button", { name: "Modifica Uscita a mano" });
async function altreAzioni() {
  apriMenu(screen.getByRole("button", { name: "Altre azioni" }));
  return (await screen.findAllByRole("menuitem")).map((v) => v.textContent);
}

it("titolare: movimento e scrittura Dare/Avere dallo stesso pulsante", async () => {
  s.permessi = { isAdmin: true, canViewPrimaNota: true, canViewTesoreria: true };
  apri();
  expect(matita()).toBeInTheDocument();
  apriMenu(nuova()!);
  expect((await screen.findAllByRole("menuitem")).map((v) => v.textContent)).toEqual(["Movimento di cassa o banca", "Scrittura Dare/Avere · stipendi e altri costi"]);
});

it("chi ha solo la Prima nota registra i movimenti, senza passare dalle scritture che non può fare", async () => {
  s.role = "company_staff"; s.puoContabilita = false; s.permessi = { canViewPrimaNota: true };
  apri();
  expect(matita()).toBeInTheDocument();
  fireEvent.click(nuova()!);
  expect(s.aperta).toBe(true);
  const voci = await altreAzioni();
  expect(voci).not.toContain("Allinea banca e fatture");
  expect(voci).not.toContain("Banca e riconciliazione");
});

it("chi vede anche fatture e tesoreria può riallineare banca e fatture", async () => {
  s.role = "company_staff"; s.puoContabilita = false; s.permessi = { canViewPrimaNota: true, canViewTesoreria: true };
  apri();
  expect(await altreAzioni()).toEqual(expect.arrayContaining(["Allinea banca e fatture", "Banca e riconciliazione"]));
});

it.each([
  ["lo studio con la sola lettura", "accountant", { canViewPrimaNota: true, canViewTesoreria: true, canViewBilling: true }],
  ["il collaboratore in sola lettura", "company_staff", { canViewPrimaNota: true, canViewTesoreria: true, solaLettura: true }],
])("%s non trova pulsanti che il database rifiuterebbe", async (_chi, ruolo, permessi) => {
  s.role = ruolo; s.puoContabilita = false; s.permessi = permessi;
  apri();
  expect(nuova()).toBeNull();
  expect(matita()).toBeNull();
  const voci = await altreAzioni();
  expect(voci).not.toContain("Allinea banca e fatture");
  expect(voci).toContain("Stampa il registro");
});

it("lo studio con la delega operativa registra come il titolare", () => {
  s.role = "accountant"; s.permessi = { canViewPrimaNota: true };
  apri();
  expect(nuova()).toBeInTheDocument();
  expect(matita()).toBeInTheDocument();
});

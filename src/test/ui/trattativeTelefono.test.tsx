import { TooltipProvider } from "@/components/ui/tooltip";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";

const m = vi.hoisted(() => ({
  mobile: true, sposta: vi.fn(), filtri: [] as unknown[][], errore: false, seguire: [] as unknown[],
  toast: { success: vi.fn(), error: vi.fn() }, pipelines: [] as unknown[], soloSue: false,
}));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => m.mobile }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "a1" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ onlyAssigned: m.soloSue, isLoading: false, canViewMarketingAppointments: true }) }));
vi.mock("@/hooks/useOpportunitiesData", () => ({
  useUpdateOpportunityStage: () => ({ mutate: m.sposta, isPending: false }),
  usePipelines: () => ({ data: m.pipelines }),
  filtroSoloMiei: (id: string) => `assigned_to.eq.${id}`,
  enrichPage: async (righe: unknown[]) => righe,
}));
vi.mock("@/components/opportunities/OpportunityDetailDialog", () => ({ OpportunityDetailDialog: (): null => null, default: (): null => null }));
vi.mock("@/components/opportunities/LossReasonDialog", () => ({ LossReasonDialog: ({ open }: { open: boolean }) => open ? <p>motivo della perdita</p> : null }));
vi.mock("@/integrations/supabase/client", () => {
  const catena = (): unknown => new Proxy({}, { get: (_t, metodo: string) => metodo === "then"
    ? (ok: (v: unknown) => unknown) => Promise.resolve(m.errore ? { data: null, count: null, error: new Error("rete") } : { data: m.seguire, count: m.seguire.length, error: null }).then(ok)
    : (...a: unknown[]) => { m.filtri.push([metodo, ...a]); return catena(); } });
  return { supabase: { from: () => catena() } };
});

import { OpportunityListView } from "@/components/opportunities/OpportunityListView";

const fasi = [{ id: "f1", name: "Nuovo", position: 0 }, { id: "f2", name: "Preventivo inviato", position: 1 }, { id: "f3", name: "Persa", position: 2, auto_status: "lost" }];
const trattativa = { id: "o1", name: "Infissi — Mario Rossi", stage_id: "f1", pipeline_id: "p1", status: "open", value: 12000, contact_id: "c1", next_action: "Richiamare", next_action_date: "2020-01-01",
  marketing_contacts: { id: "c1", first_name: "Mario", last_name: "Rossi", phone: "333 1234567", city: "Verona", address: "Via Roma 1" } };
const Dove = () => { const l = useLocation(); return <output>{l.pathname + l.search}</output>; };

function apri(altro: Record<string, unknown> = {}) {
  const props = { stages: fasi, opportunities: [trattativa], riepilogo: { totale: 1, per_fase: { f1: { n: 1, valore: 12000 } } }, mobileStageId: null as string | null, onMobileStageChange: vi.fn(), selectedIds: new Set(), onSelect: vi.fn(), canEdit: true, pipelineId: "p1", ...altro };
  render(<MemoryRouter initialEntries={["/azienda/marketing/opportunita"]}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TooltipProvider><OpportunityListView {...props as any} /><Dove /></TooltipProvider></QueryClientProvider></MemoryRouter>);
  return props;
}

beforeEach(() => {
  Object.assign(m, { mobile: true, errore: false, soloSue: false, seguire: [trattativa], pipelines: [{ id: "p1", name: "Vendite", marketing_pipeline_stages: fasi }] });
  m.filtri.length = 0; vi.clearAllMocks();
});

it("si chiama dalla riga e, aperta, si scrive, si naviga e si fissa", () => {
  apri();
  expect(screen.getByRole("link", { name: "Chiama Mario Rossi" }).getAttribute("href")).toBe("tel:3331234567");
  fireEvent.click(screen.getByRole("button", { name: /Infissi/ }));
  expect(screen.getByRole("link", { name: /WhatsApp/ }).getAttribute("href")).toContain("393331234567");
  expect(screen.getByRole("link", { name: /Naviga/ }).getAttribute("href")).toContain("Via%20Roma%201");
  fireEvent.click(screen.getByRole("button", { name: "Fissa un appuntamento" }));
  expect(screen.getByRole("status").textContent).toBe("/azienda/marketing/calendario?fissa=c1");
});

it("cambia fase con un tocco e si torna indietro da «Annulla»", () => {
  apri();
  fireEvent.click(screen.getByRole("button", { name: /Infissi/ }));
  fireEvent.click(screen.getByRole("button", { name: "Cambia fase" }));
  const schermata = screen.getByRole("dialog", { name: "In che fase la metti?" });
  expect(within(schermata).getByRole("button", { name: /Nuovo/ }).getAttribute("aria-current")).toBe("true");
  fireEvent.click(within(schermata).getByRole("button", { name: /Preventivo inviato/ }));
  expect(m.sposta.mock.calls[0][0]).toMatchObject({ id: "o1", stage_id: "f2" });
  m.sposta.mock.calls[0][1].onSuccess();
  m.toast.success.mock.calls[0][1].action.onClick();
  expect(m.sposta.mock.calls[1][0]).toMatchObject({ id: "o1", stage_id: "f1", auto_status: "open" });
});

it("verso «Persa» chiede prima il motivo", () => {
  apri();
  fireEvent.click(screen.getByRole("button", { name: /Infissi/ }));
  fireEvent.click(screen.getByRole("button", { name: "Cambia fase" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Persa/ }));
  expect(screen.getByText("motivo della perdita")).toBeTruthy();
  expect(m.sposta).not.toHaveBeenCalled();
});

it("in sola lettura non si sposta e non si fissa", () => {
  apri({ canEdit: false });
  fireEvent.click(screen.getByRole("button", { name: /Infissi/ }));
  expect(screen.queryByRole("button", { name: "Cambia fase" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Fissa un appuntamento" })).toBeNull();
  expect(screen.getByRole("button", { name: "Apri la scheda" })).toBeTruthy();
});

it("«Da seguire» legge le aperte fino a oggi e, per chi vede solo le sue, solo quelle", async () => {
  m.soloSue = true;
  apri({ opportunities: [] });
  fireEvent.click(await screen.findByRole("button", { name: /Da seguire\s*1/ }));
  expect(await screen.findByText(/In ritardo dal/)).toBeTruthy();
  expect(m.filtri).toEqual(expect.arrayContaining([["eq", "status", "open"], ["eq", "pipeline_id", "p1"], ["or", "assigned_to.eq.u1"]]));
  expect(m.filtri.some(([f, campo]) => f === "lte" && campo === "next_action_date")).toBe(true);
});

it("se la lettura fallisce lo dice, non mostra un elenco vuoto", async () => {
  m.errore = true;
  apri();
  fireEvent.click(screen.getByRole("button", { name: /Da seguire/ }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Non riesco a leggere le trattative da seguire."));
  expect(screen.queryByText("Per oggi niente da seguire")).toBeNull();
});

it("un importo riservato è un trattino", () => {
  apri({ opportunities: [{ ...trattativa, value: null, commercial_access: { value_visible: false, move: false } }] });
  const riga = screen.getByRole("button", { name: /Infissi/ });
  expect(riga.textContent).not.toContain("€ 0");
  fireEvent.click(riga);
  expect(screen.queryByRole("button", { name: "Cambia fase" })).toBeNull();
});

it("da computer resta la tabella e non si legge «Da seguire»", () => {
  m.mobile = false;
  apri();
  expect(screen.queryByRole("button", { name: /Da seguire/ })).toBeNull();
  expect(m.filtri).toHaveLength(0);
});

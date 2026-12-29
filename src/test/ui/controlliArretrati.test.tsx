import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ControlliArretrati } from "@/components/dashboard/ControlliArretrati";
import { blocchiStandard, conNovita } from "@/lib/cruscotto/blocchi";
import { arretrato } from "@/test/fixtures/arretrati";

const m = vi.hoisted(() => ({ importi: true, altri: true, voci: {} as Record<string, unknown[] | undefined>, chiamate: [] as unknown[][] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" }, user: { id: "u" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewOrders: true, canViewOrderAmounts: m.importi }) }));
vi.mock("@/hooks/useWorkReportAuthorization", () => ({ useWorkReportAuthorization: () => ({ others: m.altri, loading: false }) }));
vi.mock("@/hooks/useCentroArretrati", () => ({ useCentroArretrati: (tipo: string, ...a: unknown[]) => { m.chiamate.push([tipo, ...a]); return { voci: m.voci[tipo], isError: false, refetch: vi.fn() }; } }));

beforeEach(() => { m.importi = true; m.altri = true; m.chiamate = []; m.voci = { rapportini: [arretrato("a", { data: "2026-10-01" }), arretrato("b")], rendiconti: [arretrato("c", { orderId: "o9" })] }; });
afterEach(cleanup);
const apri = () => render(<MemoryRouter><ControlliArretrati /></MemoryRouter>);

it("porta agli arretrati già aperti, e un cantiere con entrambi conta una volta", () => {
  apri();
  expect(screen.getByRole("link", { name: "Controlla rapportini" })).toHaveAttribute("href", "/azienda/ordini?tab=rapportini&rap_ambito=arretrati");
  expect(screen.getByRole("link", { name: "Controlla rendiconti" })).toHaveAttribute("href", "/azienda/ordini?tab=rapportini&rap_sezione=rendiconti&rap_r_ambito=arretrati");
  expect(screen.getByText(/Cantieri: 2 · Mesi incompleti: 2/)).toBeInTheDocument();
  expect(screen.getByText("Il più vecchio: 88 giorni")).toBeInTheDocument();
});
it("senza gli importi non chiede né mostra i rendiconti; chi vede solo i suoi conta solo i suoi", () => {
  m.importi = false; m.altri = false;
  apri();
  expect(screen.queryByText("rendiconti arretrati")).not.toBeInTheDocument();
  expect(m.chiamate).toEqual([["rapportini", "c1", "u"], ["rendiconti", null]]);
});
it("si aggiunge a mano: non compare da solo né di partenza né a chi ha già la sua pagina", () => {
  const id = "operativo:controlli";
  expect(blocchiStandard("operativo").some((b) => b.id === id)).toBe(false);
  expect(conNovita("operativo", [], []).some((b) => b.id === id)).toBe(false);
});

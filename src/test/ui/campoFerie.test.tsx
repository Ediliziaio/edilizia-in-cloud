import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const stato = vi.hoisted(() => ({ filtri: [] as string[], annulla: vi.fn(), righe: [] as unknown[], errore: null as unknown }));
vi.mock("@/hooks/useRichieste", () => ({ annullaRichiestaPersonale: stato.annulla, assertNoOverlappingRequest: vi.fn() }));
vi.mock("@/hooks/useTimbratura", () => ({ useMyHrProfilo: () => ({ data: { id: "p1", company_id: "c1", ferie_residue: 10 }, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, role: "employee", companyId: "c1" }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "in", "gte", "lte"]) q[m] = () => q;
  q.or = (f: string) => { stato.filtri.push(f); return q; };
  q.maybeSingle = () => Promise.resolve({ data: null, error: null });
  q.limit = () => Promise.resolve({ data: stato.righe, error: stato.errore });
  return q;
} } }));

import CampoFerie from "@/pages/campo/CampoFerie";

const riga = (id: string, s: string, tipo = "ferie") => ({ id, stato: s, tipo, company_id: "c1", profilo_id: "p1", user_id: null as string | null, data_inizio: "2026-12-07", data_fine: "2026-12-07", ore_richieste: null as number | null, motivo: null as string | null, note_risposta: null as string | null, created_at: "2026-12-01T10:00:00Z" });
const apri = () => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CampoFerie /></QueryClientProvider></MemoryRouter>);
beforeEach(() => { stato.filtri = []; stato.annulla.mockReset().mockResolvedValue(true); stato.errore = null; });

it("vede anche le richieste inserite dall'ufficio, con lo stato vero, e ritira quella in attesa", async () => {
  stato.righe = [riga("r1", "in_attesa"), riga("r2", "revocata", "legge_104"), riga("r3", "annullata")];
  apri();
  expect(await screen.findByText("Revocata")).toBeTruthy();
  expect(screen.getByText("Annullata")).toBeTruthy();
  expect(screen.getByText("Legge 104")).toBeTruthy();
  expect(stato.filtri[0]).toBe("user_id.eq.u1,profilo_id.eq.p1");
  const annulla = screen.getAllByRole("button", { name: "Annulla" });
  expect(annulla).toHaveLength(1);
  fireEvent.click(annulla[0]);
  await waitFor(() => expect(stato.annulla).toHaveBeenCalledWith("r1", "p1", "c1"));
});

it("se le richieste non si leggono lo dice, invece di sembrare vuoto", async () => {
  stato.righe = []; stato.errore = { message: "boom" };
  apri();
  expect(await screen.findByText("Richieste non caricate")).toBeTruthy();
});

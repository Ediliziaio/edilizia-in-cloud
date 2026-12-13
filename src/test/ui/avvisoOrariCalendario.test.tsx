import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { AvvisoOrariCalendario } from "@/components/opportunities/AvvisoOrariCalendario";

const db = vi.hoisted(() => ({ limit: vi.fn(), eq: vi.fn(), configure: true }));
vi.mock("@/hooks/useCommercialAccess", () => ({ useCommercialCapabilities: () => ({ can: () => db.configure }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: db.eq, order() { return this; }, limit: db.limit }) }) },
}));

function mostra(attivo: boolean | null, error = false) {
  db.eq.mockReturnThis();
  db.limit.mockResolvedValue({data: attivo === null ? [] : [{ is_enabled: attivo }], error});
  render(<QueryClientProvider client={new QueryClient()}>
    <AvvisoOrariCalendario azienda="a1" calendario="c2" messaggio="Giorno chiuso" />
  </QueryClientProvider>);
}
afterEach(() => { cleanup(); db.configure = true; vi.clearAllMocks(); });

it("apre il calendario giusto senza abbandonare la bozza", async () => {
  mostra(null);
  const link = await screen.findByRole("link", { name: "Imposta gli orari" });
  expect(link).toHaveAttribute("href", "/azienda/impostazioni/calendari?tab=availability&calendarId=c2");
  expect(link).toHaveAttribute("target", "_blank");
  expect(db.eq).toHaveBeenCalledWith("company_id", "a1");
  expect(db.eq).toHaveBeenCalledWith("calendar_id", "c2");
  expect(screen.getByText("Calendario senza orari configurati")).toBeTruthy();
});
it("senza diritto di configurare non offre accesso alle impostazioni", async () => {
  db.configure = false;
  mostra(false);
  expect(await screen.findByText("Nessuna fascia oraria attiva")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});
it("mantiene il motivo originale quando il calendario ha fasce attive", async () => {
  mostra(true);
  expect(await screen.findByText("Giorno chiuso")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});
it("un errore di lettura non equivale a un calendario vuoto", async () => {
  mostra(null, true);
  expect(await screen.findByRole("button", { name: /Riprova/ })).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});

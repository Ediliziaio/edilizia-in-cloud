import { expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SceltaEntitaInline } from "@/components/scadenzario/SceltaEntitaScadenzario";
import { CARTELLA_SG } from "@/lib/fatturazione/cartellaRicevute";
import { queryFontiScadenzario } from "@/lib/finance/fontiScadenzario";
import { chiaveRiepilogo, filtriPeriodo } from "@/lib/finance/riepilogoPeriodoScadenzario";

const api = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(),
  data: [{ id: "c", order_code: "0", description: "Via Roma", protocollo_sigla: "RM", indirizzo_lavori: "Milano" }],
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: api }));

it("mostra il nome anche con codice zero, cerca per indirizzo e seleziona SG", async () => {
  const scegli = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <SceltaEntitaInline tipo="cantiere" companyId="a" valore={null} onScegli={scegli} />
  </QueryClientProvider>);
  expect(await screen.findByText("RM · Via Roma · Milano · 0")).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Milano" } });
  await screen.findByText("RM · Via Roma · Milano · 0");
  expect(api.eq).toHaveBeenCalledWith("company_id", "a");
  expect(api.or).toHaveBeenCalledWith(expect.stringContaining("indirizzo_lavori.ilike.%Milano%"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "SG" } });
  fireEvent.click(await screen.findByText("Spese generali"));
  expect(scegli).toHaveBeenCalledWith({ id: CARTELLA_SG, label: "Spese generali" });
});

it("mantiene la cartella nei totali, differenzia la cache e conserva la lettura senza filtro", () => {
  const f = filtriPeriodo({ cartella: CARTELLA_SG });
  expect(chiaveRiepilogo("a", f)).not.toEqual(chiaveRiepilogo("a", {}));
  queryFontiScadenzario("a", { cartella: f.cartella, conteggio: false });
  expect(api.rpc).toHaveBeenCalledWith("scadenzario_fonti_cartella", { p_company_id: "a", p_cartella: CARTELLA_SG }, undefined);
  queryFontiScadenzario("a");
  expect(api.rpc).toHaveBeenCalledWith("scadenzario_fonti", { p_company_id: "a" }, { count: "exact" });
});

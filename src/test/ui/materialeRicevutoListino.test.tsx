import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MaterialeRicevutoListino } from "@/components/listino/MaterialeRicevutoListino";

const stato = vi.hoisted(() => ({ rpc: vi.fn(), edit: true, costs: true }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: stato.rpc } }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditSettingsPricing: stato.edit, canViewCosts: stato.costs }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
const apri = (tipo: "ddt" | "fattura" = "ddt") => render(
  <QueryClientProvider client={new QueryClient()}>
    <MaterialeRicevutoListino companyId="a" tipo={tipo} documento="d" fonte="q" />
  </QueryClientProvider>,
);
afterEach(() => { cleanup(); stato.rpc.mockReset(); stato.edit = true; stato.costs = true; });
it.each(["edit", "costs"] as const)("non espone prezzi quando manca %s", permesso => {
  stato[permesso] = false;
  apri();
  expect(screen.queryByRole("button")).toBeNull();
  expect(stato.rpc).not.toHaveBeenCalled();
});
it.each(["ddt", "fattura"] as const)("attende conferma esplicita da %s e invia solo riferimenti e impronta", async tipo => {
  stato.rpc.mockResolvedValueOnce({ data: {
    azione: "crea", prezzo: 11, unita: "kg", nome: "Malta", fornitore: "Edil Test", impronta: "v1", origine: { fatturato: tipo === "fattura" },
  } }).mockResolvedValueOnce({ data: { azione: "salvato" } });
  apri(tipo);
  expect(stato.rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Verifica nel listino"));
  const conferma = await screen.findByText("Aggiungi al listino");
  expect(conferma).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(conferma);
  await screen.findByText("Listino aggiornato.");
  expect(stato.rpc).toHaveBeenLastCalledWith("listino_da_ricezione", {
    p_company: "a", p_tipo: tipo, p_documento: "d", p_fonte: "q", p_riga: null, p_dopo: null, p_impronta: "v1",
  });
});
it("non conferma se la fonte cambia prima del salvataggio", async () => {
  stato.rpc.mockResolvedValueOnce({ data: {
    azione: "aggiorna", precedente: 8, prezzo: 9, unita: "kg", nome: "Malta", fornitore: "Test", impronta: "v1", origine: { fatturato: true },
  } }).mockResolvedValueOnce({ error: { message: "Dati cambiati" } });
  apri();
  fireEvent.click(screen.getByText("Verifica nel listino"));
  fireEvent.click(await screen.findByRole("checkbox"));
  fireEvent.click(screen.getByText("Aggiorna costo di acquisto"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Dati cambiati");
  expect(screen.queryByText("Listino aggiornato.")).toBeNull();
});

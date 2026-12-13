import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ManutenzioneCombobox } from "@/components/orders/ManutenzioneCombobox";
const m = vi.hoisted(() => ({ quanti: 1, errore: false, filtri: [] as unknown[][], scegli: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  let da = 0, a = 499;
  const q = { select: () => q, order: () => q,
    eq: (c: string, v: unknown) => { m.filtri.push([c, v]); return q; },
    range: (inizio: number, fine: number) => { da = inizio; a = fine; m.filtri.push(["range", da, a]); return q; },
    then: (resolve: (v: unknown) => unknown) => Promise.resolve({ error: m.errore && da >= 500 ? new Error("offline") : null,
      data: Array.from({ length: Math.max(0, Math.min(m.quanti - da, a - da + 1)) }, (_, i) => ({
        id: `im${da + i}`, customer_id: "cliente1", codice: `MAN-${da + i}`, tipo_impianto: "caldaia", marca: "Marca", modello: "M1", attivo: true,
        customer: { first_name: "José", last_name: "D’Angelo" },
      })),
    }).then(resolve),
  }; return q;
} } }));
beforeEach(() => {
  vi.clearAllMocks(); m.quanti = 1; m.errore = false; m.filtri = [];
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const apri = async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ManutenzioneCombobox value={null} onChange={m.scegli} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("combobox", { name: "Manutenzione" }));
  return screen.findByRole("combobox", { name: "Cerca manutenzione per cliente o codice" });
};
it("trova il cliente per nome completo con accenti, apostrofi e spazi incollati", async () => {
  const input = await apri(); fireEvent.change(input, { target: { value: "  JOSE   D'ANGELO " } });
  fireEvent.click(await screen.findByRole("option", { name: /MAN-0/ }));
  expect(m.scegli).toHaveBeenCalledWith(expect.objectContaining({ id: "im0", customer_id: "cliente1" }));
  expect(m.filtri).toContainEqual(["company_id", "c1"]);
});
it("cerca anche la manutenzione oltre la prima pagina e oltre i primi 50 risultati", async () => {
  m.quanti = 1001; const input = await apri();
  await waitFor(() => expect(m.filtri).toContainEqual(["range", 1000, 1499]));
  fireEvent.change(input, { target: { value: "MAN-1000" } });
  fireEvent.click(await screen.findByRole("option", { name: /MAN-1000/ }));
  expect(m.scegli).toHaveBeenCalledWith(expect.objectContaining({ id: "im1000" }));
});
it("una pagina non caricata è un errore riprovabile e non una lista parziale", async () => {
  m.quanti = 501; m.errore = true; const input = await apri();
  expect(await screen.findByRole("alert")).toHaveTextContent("Manutenzioni non caricate"); expect(screen.queryAllByRole("option")).toHaveLength(0);
  m.errore = false; fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  fireEvent.change(input, { target: { value: "MAN-500" } }); expect(await screen.findByRole("option", { name: /MAN-500/ })).toBeVisible();
});

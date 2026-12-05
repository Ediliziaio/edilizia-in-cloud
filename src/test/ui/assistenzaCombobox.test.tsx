import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AssistenzaCombobox } from "@/components/orders/AssistenzaCombobox";

const m = vi.hoisted(() => ({ filtro: vi.fn(), ambito: vi.fn(), scegli: vi.fn(), errore: false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const q = { select: () => q, eq: (c: string, v: unknown) => { m.ambito(c, v); return q; }, is: (c: string, v: unknown) => { m.ambito(c, v); return q; }, order: () => q, limit: () => q,
    ilike: (colonna: string, valore: string) => { m.filtro(colonna, valore); return q; },
    then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [{ id: "t1", subject: "Perdita (bagno), piano 2", order_id: null }], error: m.errore ? new Error("offline") : null }).then(resolve),
  }; return q;
} } }));
beforeEach(() => {
  vi.clearAllMocks(); m.errore = false;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const apri = async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AssistenzaCombobox value={null} onChange={m.scegli} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("combobox", { name: "Assistenza" }));
  return screen.findByRole("combobox", { name: "Cerca assistenza" });
};
it("cerca il titolo completo conservando virgole e parentesi e seleziona il ticket", async () => {
  const input = await apri();
  fireEvent.change(input, { target: { value: "Perdita (bagno), piano 2" } });
  await waitFor(() => expect(m.filtro).toHaveBeenLastCalledWith("subject", "%Perdita (bagno), piano 2%"));
  fireEvent.click(await screen.findByRole("option", { name: "Perdita (bagno), piano 2" }));
  expect(m.scegli).toHaveBeenCalledWith({ id: "t1", subject: "Perdita (bagno), piano 2", order_id: null });
});
it("tratta percentuali e underscore digitati come testo", async () => {
  const input = await apri(); fireEvent.change(input, { target: { value: "Prova 50% lotto_2" } });
  await waitFor(() => expect(m.filtro).toHaveBeenLastCalledWith("subject", "%Prova 50\\% lotto\\_2%"));
});
it("dopo un errore distingue la mancata lettura e permette di riprovare", async () => {
  m.errore = true; await apri(); expect(await screen.findByRole("alert")).toHaveTextContent("Assistenze non caricate");
  m.errore = false; fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByRole("option", { name: "Perdita (bagno), piano 2" })).toBeVisible();
});
it("cerca gli interventi della sola manutenzione scelta e della propria azienda", async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AssistenzaCombobox value={null} onChange={m.scegli} impiantoId="im1" /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("combobox", { name: "Intervento di manutenzione" }));
  await screen.findByRole("option");
  expect(m.ambito).toHaveBeenCalledWith("company_id", "c1");
  expect(m.ambito).toHaveBeenCalledWith("impianto_id", "im1");
});

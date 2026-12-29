// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FermiCantiereUfficio } from "@/components/personale/FermiCantiereUfficio";

const letture = vi.hoisted(() => ({ fermi: vi.fn(), ordini: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      if (table === "orders") return { select: () => ({ in: letture.ordini }) };
      const q = { select: () => q, eq: () => q, gte: () => q, order: () => q, limit: letture.fermi };
      return q;
    },
  },
}));

const elenco = { data: [{
  id: "fermo", order_id: "ordine", giorno: "2026-12-01", causa: "pioggia",
  ore_perse: 2, persone: [] as string[], note: null as string | null, meteo: null as string | null,
}], error: null as Error | null };
const errore = { data: null as null, error: new Error("offline") };
const csv = () => screen.getByRole("button", { name: "CSV" });
const periodo = () => screen.getByRole("combobox", { name: "Periodo" });

function apri() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><FermiCantiereUfficio /></QueryClientProvider>);
  return client;
}

beforeEach(() => {
  letture.fermi.mockResolvedValue(elenco);
  letture.ordini.mockResolvedValue({ data: [{ id: "ordine", order_code: "Demo" }], error: null });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:demo");
    static revokeObjectURL = vi.fn();
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  letture.fermi.mockReset();
  letture.ordini.mockReset();
});

it("consente di allargare un intervallo vuoto e di tornare ai 60 giorni", async () => {
  letture.fermi.mockResolvedValueOnce({ data: [], error: null });
  apri();
  await screen.findByText("Nessun dato nel periodo selezionato.");
  expect(periodo()).toHaveValue("60");
  expect(csv()).toBeDisabled();
  fireEvent.change(periodo(), { target: { value: "180" } });
  await screen.findByText("Demo");
  expect(csv()).toBeEnabled();
  fireEvent.change(periodo(), { target: { value: "60" } });
  await screen.findByText("Nessun dato nel periodo selezionato.");
  expect(csv()).toBeDisabled();
});

it("blocca il CSV al fallimento di una rilettura e lo riabilita solo dopo il recupero", async () => {
  const client = apri();
  await screen.findByText("Demo");
  letture.fermi.mockResolvedValueOnce(errore);
  await act(async () => { await client.invalidateQueries(); });
  await screen.findByRole("alert");
  expect(csv()).toBeDisabled();
  fireEvent.click(csv());
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  await screen.findByText("Demo");
  fireEvent.click(csv());
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
});

it("non esporta righe della cache durante l’aggiornamento", async () => {
  const client = apri();
  await screen.findByText("Demo");
  let completa!: (result: typeof elenco) => void;
  letture.fermi.mockReturnValueOnce(new Promise((resolve) => { completa = resolve; }));
  const aggiornamento = client.invalidateQueries();
  await waitFor(() => expect(csv()).toBeDisabled());
  fireEvent.click(csv());
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  await act(async () => { completa(elenco); await aggiornamento; });
  await waitFor(() => expect(csv()).toBeEnabled());
});

it("non produce un CSV incompleto quando fallisce la lettura dei cantieri", async () => {
  letture.ordini.mockResolvedValueOnce(errore);
  apri();
  await screen.findByRole("alert");
  expect(csv()).toBeDisabled();
  expect(screen.queryByText("Nessun dato nel periodo selezionato.")).toBeNull();
});

/**
 * L'elenco dei mezzi senza voce di listino (28/11/2026): c'è solo quando ce ne sono, propone le
 * voci che somigliano al nome e collega una volta sola.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { MezziSenzaVoceListino } from "@/components/mezzi/MezziSenzaVoceListino";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (f: string, a: object) => m.rpc(f, a) } }));

const mezzo = {
  mezzo_id: "mz1", nome: "MAN CAMION 3 ASSI", targa: "HE749NF", tipo: "camion",
  proposte: [{ listino_voce_id: "t9", descrizione: "Camion 3 assi - a freddo", unita: "h", prezzo: 35, somiglianza: 0.54 }],
};

beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  }
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});
beforeEach(() => {
  m.rpc.mockReset();
  m.rpc.mockImplementation(async (f: string) => ({
    data: f === "mezzi_senza_voce_proposte" ? [mezzo] : f === "voci_nolo_azienda" ? [] : null,
    error: null,
  }));
});
afterEach(cleanup);

const draw = (puoModificare = true) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MezziSenzaVoceListino companyId="c1" puoModificare={puoModificare} />
  </QueryClientProvider>,
);

it("dice quanti sono e perché conta, poi li elenca con la proposta", async () => {
  draw();
  fireEvent.click(await screen.findByRole("button", { name: /Senza prezzo\s*1/ }));
  expect(await screen.findByText("1 mezzo senza voce di listino")).toBeVisible();
  expect(screen.getByText(/nei rendiconti nascono a prezzo zero/)).toBeVisible();
  expect(await screen.findByLabelText("Voce di listino per MAN CAMION 3 ASSI")).toBeTruthy();
});

it("senza mezzi scollegati non occupa spazio", async () => {
  m.rpc.mockImplementation(async () => ({ data: [], error: null }));
  const { container } = draw();
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});

it("chi non può modificare le commesse non lo vede, e non interroga il database", async () => {
  const { container } = draw(false);
  await waitFor(() => expect(container).toBeEmptyDOMElement());
  expect(m.rpc).not.toHaveBeenCalled();
});

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { NuovoContoVeloce } from "@/components/contabilita/NuovoContoVeloce";

const conto = (id: string, codice: string, natura: ContoContabile["natura"], voce: string, mastro: string | null, descrizione = id): ContoContabile => ({
  id, codice, descrizione, natura, sezione_cee: natura === "attivo" ? "SPA" : natura === "passivo" ? "SPP" : "CE",
  voce_cee: voce, mastro_id: mastro, movimentabile: mastro !== null, attivo: true,
});
const piano = [
  conto("debiti", "13", "passivo", "D", null, "Debiti"),
  conto("iva", "13.10", "passivo", "D.12", "debiti"),
  conto("ritenute", "13.12", "passivo", "D.12", "debiti"),
  conto("fornitori", "13.04", "passivo", "D.7", "debiti"),
  conto("finanza", "40", "costo", "C", null, "Proventi e oneri finanziari"),
  conto("tfr", "12", "passivo", "C", null, "Trattamento di fine rapporto"),
];
const apri = (nome = "Addizionale regionale") => render(
  <QueryClientProvider client={new QueryClient()}>
    <NuovoContoVeloce companyId="az" tutti={piano} nome={nome} onCreato={vi.fn()} onAnnulla={vi.fn()} />
  </QueryClientProvider>,
);
const crea = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Crea e usa" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalled());
  return m.rpc.mock.calls[0][1];
};
beforeEach(() => m.rpc.mockReset().mockResolvedValue({ data: "nuovo", error: null }));
afterEach(cleanup);

it("sotto un mastro generico propone la voce che dice il nome, e si può cambiare", async () => {
  apri();
  fireEvent.click(screen.getByText("Debiti"));
  const voce = screen.getByLabelText("Voce CEE");
  expect(voce).toHaveValue("D.12");
  fireEvent.change(voce, { target: { value: "D.14" } });
  expect(await crea()).toMatchObject({ p_voce_cee: "D.14", p_natura: "passivo", p_sezione_cee: "SPP", p_mastro: "debiti" });
});

it.each([
  ["Mutuo BCC", "D.4"], ["Soci c/finanziamenti", "D.3"], ["Inail c/contributi", "D.13"], ["Subappaltatori c/garanzia", "D.7"],
  ["Cauzioni passive", "D.14"], ["Mario Rossi", "D.14"],
])("«%s» fra i debiti va in %s, non nella voce più usata", (nome, voce) => {
  apri(nome);
  fireEvent.click(screen.getByText("Debiti"));
  expect(screen.getByLabelText("Voce CEE")).toHaveValue(voce);
});

it("fra proventi e oneri finanziari la natura segue la voce scelta", async () => {
  apri();
  fireEvent.click(screen.getByText("Proventi e oneri finanziari"));
  fireEvent.change(screen.getByLabelText("Voce CEE"), { target: { value: "C.16" } });
  expect(await crea()).toMatchObject({ p_voce_cee: "C.16", p_natura: "ricavo" });
});

it("se il mastro ha già una voce precisa si usa quella", async () => {
  apri();
  fireEvent.click(screen.getByText("Trattamento di fine rapporto"));
  expect(screen.queryByLabelText("Voce CEE")).not.toBeInTheDocument();
  expect(await crea()).toMatchObject({ p_voce_cee: "C", p_natura: "passivo" });
});

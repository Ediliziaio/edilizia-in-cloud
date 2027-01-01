import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QualitaBanca } from "@/components/tesoreria/ControlliBanca";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/finance/bankWorkspace", () => ({ bankRpc: rpc }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/tesoreria/RiferimentiVerificati", () => ({ RiferimentiVerificati: (): null => null }));

afterEach(() => {
  cleanup();
  rpc.mockReset();
});

it("segnala il controllo concorrente e rilegge senza lanciare una seconda analisi", async () => {
  const base: Record<string, number | null | never[]> = {
    totale: 25001, chiusi: 0, aperti: 25001, controllati: 0, verificati: 0, correzioni: 0,
    ultimo: null, segnali: [], memoria: [], senza_prova: [],
  };
  rpc.mockResolvedValueOnce(base)
    .mockResolvedValueOnce({ ...base, analisi_in_corso: true })
    .mockResolvedValueOnce({ ...base, ultimo: "2026-01-31T12:30:00Z", analisi_in_corso: false });
  render(<QualitaBanca company="lab" apri={vi.fn()} write />);
  fireEvent.click(screen.getByRole("button", { name: "Qualità e anomalie" }));
  fireEvent.click(await screen.findByRole("button", { name: "Esegui controlli ora" }));
  expect(await screen.findByText(/Un altro controllo è in corso/)).toBeTruthy();
  expect(screen.queryByText(/Nessuna analisi eseguita/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Rileggi ultimo/ }));
  expect(await screen.findByText(/Ultima analisi/)).toBeTruthy();
  expect(screen.queryByText(/Un altro controllo è in corso/)).toBeNull();
  expect(rpc.mock.calls.map(([name, p]) => [name, p.p_company, p.p_aggiorna])).toEqual([
    ["tes_quadro", "lab", false],
    ["tes_quadro", "lab", true],
    ["tes_quadro", "lab", false],
  ]);
});

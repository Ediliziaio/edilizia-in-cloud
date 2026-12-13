import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EffettiPanel } from "@/components/scadenzario/EffettiPanel";
const fake = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("@/hooks/useEffetti", () => ({
  useEffettiElenco: () => ({ isPending: false, isError: false, data: [{ id: "e1", stato: "pagato", tipo: "assegno", direzione: "ricevuto", importo: 30, data_scadenza: "2026-01-02", documento_id: "d1" }] }),
  useStornaEffetto: () => ({ isPending: false, mutate: fake.mutate }),
}));
describe("annullamento incasso effetto", () => {
  it("chiede conferma e passa l'effetto alla funzione di annullamento", () => {
    render(<EffettiPanel companyId="c1" onAzione={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Pagati" }));
    fireEvent.click(screen.getByRole("button", { name: "Annulla incasso" }));
    expect(screen.getByText("L'effetto sarà annullato e la fattura tornerà da incassare.")).toBeInTheDocument();
    expect(fake.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Annulla incasso" }).at(-1)!);
    expect(fake.mutate).toHaveBeenCalledWith("e1", expect.any(Object));
  });
});

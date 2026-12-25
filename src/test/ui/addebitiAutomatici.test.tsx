import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AddebitiAutomatici } from "@/components/fatturazione/AddebitiAutomatici";

const apri = (altro: Partial<Parameters<typeof AddebitiAutomatici>[0]> = {}) => {
  const p = {
    metodo: "rid" as const, onMetodo: vi.fn(), conteggi: { rid: 2, carta: 5 }, dal: "2026-01-01", al: "2026-12-22", oggi: "2026-12-22",
    onDal: vi.fn(), onAl: vi.fn(), pagate: false, onPagate: vi.fn(), stato: "pronto" as const,
    proposte: { n: 2, totale: 150 }, bloccato: false, onSeleziona: vi.fn(), onChiudi: vi.fn(), ...altro,
  };
  render(<AddebitiAutomatici {...p} />);
  return p;
};

describe("Addebiti automatici", () => {
  it("dice a cosa serve e quanti ce ne sono per ogni metodo", () => {
    const p = apri();
    expect(screen.getByRole("status")).toHaveTextContent("Controlla l'estratto conto");
    expect(screen.getByRole("button", { name: /SEPA \/ RID/ })).toHaveTextContent("2");
    fireEvent.click(screen.getByRole("button", { name: /Carta di credito/ }));
    expect(p.onMetodo).toHaveBeenCalledWith("carta");
  });

  it("seleziona solo le proposte e chiude", () => {
    const p = apri();
    fireEvent.click(screen.getByRole("button", { name: /Seleziona 2 da confermare/ }));
    expect(p.onSeleziona).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
    expect(p.onChiudi).toHaveBeenCalledOnce();
  });

  it("senza proposte non offre la selezione e segnala le date sbagliate", () => {
    apri({ proposte: { n: 0, totale: 0 }, stato: "date" });
    expect(screen.queryByRole("button", { name: /Seleziona/ })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("non può superare oggi");
  });
});

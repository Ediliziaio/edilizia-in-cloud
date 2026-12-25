import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { AvvisiLettura } from "@/components/documenti/AvvisiLettura";

it("dice cosa manca e quale movimento controllare", () => {
  render(<AvvisiLettura lettura={{ pagine_mancanti: [4, 5], pagine_parziali: [2], parziale: true, righe_scartate: 2 }} fasce={["0-1000"]}
    quadratura={{ quadra: false, differenza: -100, segno_da_controllare: { date: "2026-12-01", description: "Bonifico", amount: 50 } }} />);
  const avviso = screen.getByRole("alert");
  for (const testo of ["Pagine non lette: 4, 5.", "solo in parte: 2", "0-1000", "2 righe illeggibili", "non tornano", "01/12/2026, Bonifico"]) expect(avviso).toHaveTextContent(testo);
});

it("tace quando è tutto letto, conferma quando i saldi tornano", () => {
  const { container, rerender } = render(<AvvisiLettura lettura={{ pagine_mancanti: [], righe_scartate: 0 }} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<AvvisiLettura quadratura={{ quadra: true, differenza: 0 }} />);
  expect(screen.getByRole("status")).toHaveTextContent("tornano con i saldi");
});

it("mostra i controlli senza AI, e conta gli importi oltre l'ottavo invece di nasconderli", () => {
  render(<AvvisiLettura lettura={{ controlli: {
    importi_da_verificare: Array.from({ length: 10 }, (_, i) => ({ riga: `Art${i}`, valore: i + 1 })),
    codici_prezzi_diversi: ["A12"], righe_senza_prezzo: 3, codici_fiscali_errati: ["Mario Rossi"] } }} />);
  const avviso = screen.getByRole("alert");
  for (const testo of ["Art0", "(+2)", "prezzi diversi: A12", "senza prezzo: 3", "Mario Rossi"]) expect(avviso).toHaveTextContent(testo);
});

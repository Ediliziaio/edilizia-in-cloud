import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrdineInBreve } from "@/components/acquisti/OrdineInBreve";

afterEach(cleanup);
const righe = [
  { quantity: 100, quantity_received: 80, unit_of_measure: "pz" },
  { quantity: 5, quantity_received: 5, unit_of_measure: "m²" },
];
const base = { righe, caricamentoRighe: false, seguito: true, totale: 1220, bolle: { testo: "nessuna" } };
const valore = (etichetta: string) => screen.getByText(etichetta).nextElementSibling;

it("dice cosa manca con la sua unità e lo aggiorna quando la merce arriva", () => {
  const { rerender } = render(<OrdineInBreve {...base} />);
  expect(valore("Arrivato")).toHaveTextContent("90%1 di 2 articoli completi");
  expect(valore("Manca")).toHaveTextContent("20 pz");
  expect(valore("Manca")).not.toHaveTextContent("m²");
  rerender(<OrdineInBreve {...base} righe={[{ ...righe[0], quantity_received: 100 }, righe[1]]} />);
  expect(valore("Arrivato")).toHaveTextContent("100%");
  expect(valore("Manca")).toHaveTextContent("Niente");
});

it("scrive il da fatturare solo a lettura riuscita, e a chi non vede i costi non lo mostra", () => {
  const { rerender } = render(<OrdineInBreve {...base} fatturato={{ lettura: "errore" }} />);
  expect(valore("Da fatturare")).toHaveTextContent("Lettura non disponibile");
  rerender(<OrdineInBreve {...base} fatturato={{ lettura: "pronto", conto: { stato: "parziale", residuo: 220, eccedenza: 0 } }} />);
  expect(valore("Da fatturare")).toHaveTextContent(/220,00/);
  rerender(<OrdineInBreve {...base} fatturato={{ lettura: "pronto", conto: { stato: "nessuna", residuo: 0, eccedenza: 0 } }} />);
  expect(valore("Da fatturare")).toHaveTextContent(/1\.?220,00/);
  rerender(<OrdineInBreve {...base} />);
  expect(screen.queryByText("Da fatturare")).not.toBeInTheDocument();
});

it("senza prezzi non scrive importi; in bozza niente arrivi né fatture", () => {
  const { container, rerender } = render(<OrdineInBreve {...base} totale={undefined} />);
  expect(valore("Ordinato")).toHaveTextContent("2 articoli");
  expect(container).not.toHaveTextContent("€");
  rerender(<OrdineInBreve {...base} seguito={false} />);
  expect(screen.queryByText("Arrivato")).not.toBeInTheDocument();
});

it("apre i documenti collegati e dice quelli che mancano", () => {
  const apri = vi.fn();
  render(<OrdineInBreve {...base} bolle={{ testo: "DDT 852", apri }} originale={{ testo: "non allegato" }} />);
  fireEvent.click(screen.getByRole("button", { name: "DDT 852" }));
  expect(apri).toHaveBeenCalledOnce();
  expect(screen.getByText("non allegato")).toBeVisible();
  expect(screen.queryByRole("button", { name: "non allegato" })).not.toBeInTheDocument();
});

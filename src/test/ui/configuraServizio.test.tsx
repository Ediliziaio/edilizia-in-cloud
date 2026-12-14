import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { ConfiguraServizio } from "@/components/moduli/ConfiguraServizio";
import { changeFormControl } from "@/test/helpers/changeFormControl";
afterEach(cleanup);
const imposta = (label: RegExp, value: string) =>
  changeFormControl(screen.getByLabelText(label), { target: { value } });
it("calcola cinque viaggi A/R e aggiunge la riga solo alla conferma", () => {
  const append = vi.fn();
  render(
    <ConfiguraServizio
      id="trasporti-materiali-edili-su-pallet"
      azienda="a"
      progetto="p"
      righe={[]}
      aggiungi={append}
    />,
  );
  fireEvent.click(screen.getByText(/Configura/));
  imposta(/Viaggi/, "5");
  imposta(/Distanza/, "120");
  imposta(/Prezzo di vendita/, "1,80");
  expect(screen.getByRole("button")).toBeDisabled();
  imposta(/Costo materiali/, "60");
  imposta(/Costo manodopera/, "70");
  expect(append).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button"));
  expect(append).toHaveBeenCalledWith([
    expect.objectContaining({
      company_id: "a",
      progetto_id: "p",
      quantita: 5,
      prezzo_unitario: 216,
      importo: 1080,
      margine_eur: 430,
    }),
  ]);
  expect(screen.getByRole("button")).toBeDisabled();
});
it("arrotonda le piante per eccesso e applica il ribasso", () => {
  const append = vi.fn();
  render(
    <ConfiguraServizio
      id="florovivaismo-aiuole-ornamentali"
      azienda="b"
      progetto="p"
      righe={[]}
      aggiungi={append}
    />,
  );
  fireEvent.click(screen.getByText(/Configura/));
  imposta(/Superficie/, "10,1");
  imposta(/cad\/m²/, "5");
  imposta(/Prezzo di vendita/, "10");
  imposta(/Costo materiali/, "4");
  imposta(/Costo manodopera/, "1");
  imposta(/Sconto/, "10");
  fireEvent.click(screen.getByRole("button"));
  expect(append).toHaveBeenCalledWith([
    expect.objectContaining({ quantita: 51, importo: 459, margine_eur: 204 }),
  ]);
});

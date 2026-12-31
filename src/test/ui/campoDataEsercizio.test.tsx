import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CampoDataEsercizio } from "@/components/contabilita/CampoDataEsercizio";

it("riscrivendo l'anno la data non torna indietro", () => {
  const scelta = vi.fn();
  render(<><label htmlFor="d">Bilancio al</label><CampoDataEsercizio id="d" anno={2026} valore="2026-11-30" onScelta={scelta} /></>);
  const campo = screen.getByLabelText("Bilancio al") as HTMLInputElement;
  fireEvent.change(campo, { target: { value: "0002-11-30" } });
  expect(campo.value).toBe("0002-11-30");
  expect(scelta).not.toHaveBeenCalled();
  fireEvent.change(campo, { target: { value: "2026-10-31" } });
  expect(scelta).toHaveBeenCalledWith("2026-10-31");
  fireEvent.change(campo, { target: { value: "0020-10-31" } });
  fireEvent.blur(campo);
  expect(campo.value).toBe("2026-11-30");
});

import { afterEach, describe, expect, it } from "vitest";
import { haPaginaPrima, paginaSopra } from "@/lib/ui/indietro";

const ID = "d2000000-0000-4000-800c-000000000149";
afterEach(() => window.history.replaceState(null, ""));

describe("La freccia indietro quando la pagina è stata aperta da un link", () => {
  it("sa se prima c'è una pagina dell'app", () => {
    expect(haPaginaPrima()).toBe(false);
    window.history.replaceState({ idx: 0 }, "");
    expect(haPaginaPrima()).toBe(false);
    window.history.replaceState({ idx: 2 }, "");
    expect(haPaginaPrima()).toBe(true);
  });

  it("dalla modifica torna alla scheda, dalla scheda all'elenco", () => {
    expect(paginaSopra(`/azienda/ordini/${ID}/modifica`, "/azienda/ordini")).toBe(`/azienda/ordini/${ID}`);
    expect(paginaSopra(`/azienda/ordini/${ID}`, "/azienda/ordini")).toBe("/azienda/ordini");
    expect(paginaSopra("/azienda/ordini/nuovo", "/azienda/ordini")).toBe("/azienda/ordini");
    expect(paginaSopra(`/azienda/mezzi/${ID}`, undefined)).toBe("/azienda");
  });
});

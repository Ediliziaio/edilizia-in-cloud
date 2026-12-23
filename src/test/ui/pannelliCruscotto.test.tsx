import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { PannelliCruscotto } from "@/components/dashboard/PannelliCruscotto";

const m = vi.hoisted(() => ({ telefono: false, scelta: null as null | { ordine: string[]; nascosti: string[] } }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => m.telefono }));
vi.mock("@/hooks/usePannelliSalvati", () => ({ useSceltaPannelli: () => m.scelta }));

const contenuti = {
  sintesi: <p>Numeri</p>,
  andamento: <p>Grafico</p>,
  "da-guardare": <p>Elenco</p>,
  soldi: <p>Soldi</p>,
  margini: null as null,
  generali: <p>Tabella</p>,
};
const testi = () => [...document.querySelectorAll("p")].map((x) => x.textContent);

beforeEach(() => { m.telefono = false; m.scelta = null; });

describe("riquadri di una dashboard", () => {
  it("li mette nell'ordine del registro e salta quelli senza contenuto", () => {
    render(<PannelliCruscotto scheda="economico" pannelli={contenuti} />);
    expect(testi()).toEqual(["Numeri", "Grafico", "Elenco", "Soldi", "Tabella"]);
  });

  it("rispetta i riquadri nascosti e l'ordine scelto", () => {
    m.scelta = { ordine: ["generali", "da-guardare", "sintesi", "andamento", "soldi"], nascosti: ["soldi"] };
    render(<PannelliCruscotto scheda="economico" pannelli={contenuti} />);
    expect(testi()).toEqual(["Tabella", "Elenco", "Numeri", "Grafico"]);
    expect(screen.queryByText("Soldi")).toBeNull();
  });

  it("dal telefono restano solo quelli da telefono, e si leggono nell'ordine scelto", () => {
    m.telefono = true;
    render(<PannelliCruscotto scheda="economico" pannelli={contenuti} />);
    expect(testi()).toEqual(["Numeri", "Elenco"]);
  });
});

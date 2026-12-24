import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { DocumentiVuoti } from "@/components/orders/DocumentiVuoti";
import { usePeriodoDocumenti } from "@/hooks/usePeriodoDocumenti";

vi.mock("@/lib/campo/workDay", () => ({ campoWorkDay: () => "2026-09-24" }));
const leggi = (f: string) => readFileSync(f, "utf8");

function Prova() {
  const p = usePeriodoDocumenti();
  return <>{p.comando}<DocumentiVuoti icona={() => null} mesePrima={p.mesePrima} tuttiIPeriodi={p.tuttiIPeriodi}>Vuoto</DocumentiVuoti><output>{JSON.stringify(p.intervallo)}</output><i data-testid="via">{useLocation().search}</i></>;
}
const apri = (search = "") => render(<MemoryRouter initialEntries={[`/azienda/ordini${search}`]}><Prova /></MemoryRouter>);

describe("Rapportini, Rendiconti, Giornale, Assistenze: stesso periodo e stessi posti", () => {
  it("parte dal mese in corso, col nome maiuscolo, e va al mese prima", () => {
    apri();
    expect(screen.getByText("Settembre 2026")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vai ad agosto 2026" }));
    expect(screen.getByText("Agosto 2026")).toBeInTheDocument();
    expect(screen.getByText('{"da":"2026-08-01","a":"2026-08-31"}')).toBeInTheDocument();
  });

  it("«Tutti i periodi» toglie mese e date e poi non si propone più", () => {
    apri("?tab=rapportini&rap_mese=2026-07&rap_giorno=2026-07-02");
    fireEvent.click(screen.getByRole("button", { name: "Tutti i periodi" }));
    expect(screen.getByTestId("via").textContent).toBe("?tab=rapportini&rap_periodo=tutti");
    expect(screen.queryByRole("button", { name: "Tutti i periodi" })).toBeNull();
  });

  it("un mese futuro o scritto male torna a quello in corso", () => {
    apri("?rap_mese=2027-05");
    expect(screen.getByText("Settembre 2026")).toBeInTheDocument();
  });

  it("ogni scheda ha la riga dei numeri col periodo e l'elenco vuoto comune", () => {
    for (const f of ["src/components/orders/DiarioAssistenzeAzienda.tsx", "src/pages/azienda/GiornaleLavori.tsx", "src/components/orders/RendicontiAzienda.tsx"]) {
      expect(leggi(f), f).toContain("usePeriodoDocumenti()");
      expect(leggi(f), f).toContain("<DocumentiVuoti");
    }
    expect(leggi("src/pages/azienda/RapportiniCommesse.tsx")).toContain("<DocumentiVuoti");
  });

  it("i comandi si accorciano con la larghezza della testata, che così non va a capo", () => {
    const css = leggi("src/styles/cornice-azienda.css");
    expect(css).toContain("container: testata / inline-size");
    expect(css.match(/@container testata \(max-width: \d+px\)/g)).toHaveLength(3);
    expect(leggi("src/components/orders/TestataScheda.tsx")).toContain("testata-pagina testata-sezioni");
  });
});

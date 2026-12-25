import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { DettagliVerificaPagamento } from "@/components/operazioni/DettagliVerificaPagamento";

afterEach(cleanup);
const esito = (ddt: Array<{ numero: string; candidati: number }>) => ({ stato: "da_verificare" as const, bloccata: true, impronta: "x", ddt });
const mostra = (ddt: Array<{ numero: string; candidati: number }>) => render(<MemoryRouter><DettagliVerificaPagamento esito={esito(ddt)} /></MemoryRouter>);

describe("bolle da collegare prima del pagamento (23/11/2026)", () => {
  it("oltre 3 bolle solo da collegare: una riga che si apre, le scelte restano in vista", () => {
    mostra([...Array.from({ length: 41 }, (_, i) => ({ numero: `2026-DT05-${i}`, candidati: 0 })), { numero: "77", candidati: 2 }]);
    expect(screen.getByText("41 bolle citate in fattura ancora da caricare o collegare")).toBeInTheDocument();
    expect(screen.getByText(/Bolla 77.*più bolle possibili/)).toBeInTheDocument();
    expect(screen.queryByText(/2026-DT05-3 · da collegare/)).toBeNull();
  });
  it("poche bolle: una per riga, come prima", () => {
    mostra([{ numero: "A1", candidati: 0 }, { numero: "A2", candidati: 1 }]);
    expect(screen.getByText(/Bolla A1.*da reperire/)).toBeInTheDocument();
    expect(screen.getByText(/Bolla A2.*da collegare/)).toBeInTheDocument();
  });
});

describe("righe da verificare (11/12/2026)", () => {
  const quantita = (riga: number, descrizione: string, fatturata: number) => ({ tipo: "quantita", riga, descrizione, fatturata, ricevuta: 0, mancante: fatturata, unita: "pz", ddt_id: "d" + riga });
  const render2 = (problemi: unknown[]) => render(<MemoryRouter><DettagliVerificaPagamento esito={{ stato: "da_verificare", bloccata: true, impronta: "x", problemi } as never} /></MemoryRouter>);
  it("righe con stessa descrizione e unità diventano una voce che si apre, con i totali", () => {
    render2([quantita(3, "SPESE IMBALLO", 38), quantita(5, "SPESE IMBALLO", 34), quantita(13, "SPESE IMBALLO", 8), quantita(2, "BLOCCO", 2280)]);
    expect(screen.getByText(/SPESE IMBALLO ×3/)).toBeInTheDocument();
    expect(screen.getByText(/80 in fattura, 0 ricevuti, 80 pz da verificare/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Apri bolla" })).toHaveLength(4);
  });
  it("una riga sola resta com'era", () => {
    render2([quantita(2, "BLOCCO", 2280)]);
    expect(screen.queryByText(/×/)).toBeNull();
    expect(screen.getByText(/2280 in fattura, 0 ricevuti, 2280 pz da verificare/)).toBeInTheDocument();
  });
});

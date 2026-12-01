/**
 * La ricerca di un elenco torna anche nel campo, non solo nell'indirizzo (01/12/2026).
 *
 * «Sulle fatture ricevute la ricerca resta, sulle emesse no.» I filtri a tendina tornavano
 * su entrambe, perché si leggono dall'indirizzo; il campo di ricerca no, perché era un
 * `useState` inizializzato una volta sola al montaggio. La memoria dell'elenco riscrive
 * l'indirizzo in un effetto, cioè dopo: nell'indirizzo c'era «?cerca=Indecal», nel campo
 * niente, e l'elenco mostrava tutto. Qui si prova il pezzo che lo tiene allineato nei due
 * versi: `useRicercaUrl`.
 */
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "az1" } }),
}));

import { useFiltriUrl } from "@/hooks/useFiltriUrl";
import { useRicercaUrl } from "@/hooks/useRicercaUrl";

function Elenco() {
  const filtriUrl = useFiltriUrl("prova", { cerca: "", stato: "all" });
  const { testo, scriviTesto, fermo } = useRicercaUrl(
    filtriUrl.valori.cerca,
    (t) => filtriUrl.imposta("cerca", t),
  );
  return (
    <div>
      <input aria-label="Cerca" value={testo} onChange={(e) => scriviTesto(e.target.value)} />
      <button onClick={() => filtriUrl.imposta("stato", "pagate")}>Solo pagate</button>
      <button onClick={filtriUrl.azzera}>Azzera</button>
      {/* Quello che si vede nel campo e quello su cui l'elenco filtra davvero. */}
      <p data-testid="campo">{testo}</p>
      <p data-testid="filtrato">{fermo}</p>
    </div>
  );
}

function Indirizzo() {
  const l = useLocation();
  return <p data-testid="indirizzo">{l.pathname + l.search}</p>;
}

function App({ da = "/elenco" }: { da?: string }) {
  return (
    <MemoryRouter initialEntries={[da]}>
      <Routes>
        <Route path="/elenco" element={<Elenco />} />
      </Routes>
      <Indirizzo />
    </MemoryRouter>
  );
}

const campo = () => screen.getByTestId("campo").textContent;
const filtrato = () => screen.getByTestId("filtrato").textContent;
const indirizzo = () => screen.getByTestId("indirizzo").textContent;
/** Le dita si fermano: scatta l'attesa di 300 ms. */
const ditaFerme = () => act(() => { vi.advanceTimersByTime(400); });

beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("il campo di ricerca di un elenco", () => {
  it("scrive l'indirizzo solo quando le dita si fermano", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Cerca"), { target: { value: "Indecal" } });
    // Subito: la tastiera ha risposto, il router non è stato disturbato.
    expect(campo()).toBe("Indecal");
    expect(indirizzo()).toBe("/elenco");
    ditaFerme();
    expect(indirizzo()).toContain("cerca=Indecal");
    expect(filtrato()).toBe("Indecal");
  });

  it("tornando all'elenco dal menu, la ricerca è nel campo e filtra", () => {
    const primo = render(<App />);
    fireEvent.change(screen.getByLabelText("Cerca"), { target: { value: "Indecal" } });
    ditaFerme();
    fireEvent.click(screen.getByText("Solo pagate"));
    primo.unmount();

    // L'indirizzo nudo, come chi esce dalla fattura e rientra dal menu.
    render(<App />);
    ditaFerme();
    expect(indirizzo()).toContain("cerca=Indecal");
    // Il guasto era qui: l'indirizzo ce l'aveva, il campo era vuoto e l'elenco mostrava tutto.
    expect(campo()).toBe("Indecal");
    expect(filtrato()).toBe("Indecal");
  });

  it("un link con «?cerca=» riempie il campo", () => {
    render(<App da="/elenco?cerca=Battaglino" />);
    expect(campo()).toBe("Battaglino");
    expect(filtrato()).toBe("Battaglino");
  });

  it("«Azzera filtri» svuota anche il campo", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Cerca"), { target: { value: "Indecal" } });
    ditaFerme();
    fireEvent.click(screen.getByText("Azzera"));
    expect(indirizzo()).toBe("/elenco");
    expect(campo()).toBe("");
    ditaFerme();
    expect(filtrato()).toBe("");
    // E non si riscrive da sé l'indirizzo appena svuotato.
    expect(indirizzo()).toBe("/elenco");
  });

  it("gli spazi ai bordi non finiscono nell'indirizzo, ma restano nel campo", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Cerca"), { target: { value: "  Indecal " } });
    ditaFerme();
    expect(indirizzo()).toContain("cerca=Indecal");
    expect(campo()).toBe("  Indecal ");
  });
});

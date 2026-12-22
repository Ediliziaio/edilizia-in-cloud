import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TabellaDocumentiCantiere } from "@/components/orders/TabellaDocumentiCantiere";
import type { DocumentoCantiere } from "@/lib/orders/documentiCantiere";
import type { RapportinoRiga } from "@/lib/orders/rapportiniMese";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" }, user: { id: "utente-1" } }) }));

const rapportino = (id: string, data: string, cliente: string, lavori: string): DocumentoCantiere => ({
  tipo: "rapportino", chiave: id, data,
  riga: { id, data_rapportino: data, stato: "approvato", descrizione_lavori: lavori, order: { client_name: cliente } } as unknown as RapportinoRiga,
});

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it("rapportini: si ordinano col clic sulla testa e le colonne si scelgono", () => {
  render(<MemoryRouter><TabellaDocumentiCantiere
    righe={[rapportino("a", "2026-12-05", "Rossi", "Massetto"), rapportino("b", "2026-12-07", "Bianchi", "Intonaco"), rapportino("c", "2026-12-06", "Verdi", "Demolizioni")]}
    onApri={vi.fn()} onPdf={vi.fn()} pdfInCorso={null} giornoLungo={(g) => g} /></MemoryRouter>);
  const tabella = screen.getByRole("table", { name: "Elenco rapportini" });
  const cantieri = () => within(tabella).getAllByRole("row").slice(1).map((r) => r.querySelectorAll("td")[2]?.textContent);
  expect(cantieri()).toEqual(["Rossi", "Bianchi", "Verdi"]);
  fireEvent.click(within(tabella).getByRole("button", { name: "Cantiere" }));
  expect(cantieri()).toEqual(["Bianchi", "Rossi", "Verdi"]);
  fireEvent.click(within(tabella).getByRole("button", { name: "Data" }));
  expect(cantieri()).toEqual(["Rossi", "Verdi", "Bianchi"]);
  expect(screen.getByRole("button", { name: /Colonne/ })).toBeInTheDocument();
});

it("sotto «Cantiere» c'è il codice della commessa, il cliente ha la sua colonna, la descrizione dei lavori si accende", () => {
  const riga = rapportino("a", "2026-12-05", "", "Massetto");
  riga.riga.order = { order_code: "HOTEL CENTRALE - TAORMINA", client_name: null, cliente_scheda: "Alberghi Srl", description: "Realizzazione impianti" } as RapportinoRiga["order"] as never;
  render(<MemoryRouter><TabellaDocumentiCantiere righe={[riga]} onApri={vi.fn()} onPdf={vi.fn()} pdfInCorso={null} giornoLungo={(g) => g} /></MemoryRouter>);
  const celle = [...within(screen.getByRole("table")).getAllByRole("row")[1].querySelectorAll("td")].map((c) => c.textContent);
  expect(celle.slice(2, 5)).toEqual(["HOTEL CENTRALE - TAORMINA", "Alberghi Srl", "Massetto"]);
  expect(celle).not.toContain("Realizzazione impianti");
});

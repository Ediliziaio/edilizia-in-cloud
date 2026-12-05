import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { RiepilogoConti } from "@/components/contabilita/RiepilogoConti";
import type { ContoContabile, Scrittura } from "@/lib/contabilita/libroGiornale";

const conti: ContoContabile[] = [
  { id: "materiali", codice: "30.01", descrizione: "Acquisto materiali", natura: "costo", sezione_cee: "CE", voce_cee: "B.6", mastro_id: null, attivo: true, movimentabile: true },
  { id: "ricavi", codice: "20.01", descrizione: "Ricavi da lavori", natura: "ricavo", sezione_cee: "CE", voce_cee: "A.1", mastro_id: null, attivo: true, movimentabile: true },
  { id: "banca", codice: "06.01", descrizione: "Banca", natura: "attivo", sezione_cee: "SPA", voce_cee: "C.IV.1", mastro_id: null, attivo: true, movimentabile: true },
];
const scritture: Scrittura[] = [{ id: "s", esercizio: 2026, numero: 1, data_registrazione: "2026-03-01", causale: "Pagamento", descrizione: null, documento_numero: null, documento_data: null, origine: "pagamento_banca", storno_di: null, contabilita_righe: [{ riga: 1, conto_id: "materiali", dare: 25, avere: 0, descrizione: null }, { riga: 2, conto_id: "banca", dare: 0, avere: 25, descrizione: null }] }];

it("offre costi, ricavi e liquidità distinti, ricerca e collegamento al mastrino del periodo", () => {
  render(<MemoryRouter><RiepilogoConti scritture={scritture} conti={conti} anno={2026} onRiprova={vi.fn()} /></MemoryRouter>);
  expect(screen.getByText("Costi contabilizzati")).toBeInTheDocument();
  expect(screen.getByText("Entrate registrate")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /30.01/ })).toHaveAttribute("href", "/?vista=mastrini&anno=2026&conto=materiali");
  fireEvent.change(screen.getByRole("searchbox", { name: "Cerca conto" }), { target: { value: "inesistente" } });
  expect(screen.getByText("Nessun conto movimentato nei filtri scelti.")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Cassa e banche" }));
  expect(within(screen.getByRole("table")).getByRole("link", { name: "06.01 · Banca" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /30.01/ })).toBeNull();
});

it("una lettura tagliata non mostra totali apparentemente validi e si può ricaricare", () => {
  const retry = vi.fn();
  render(<MemoryRouter><RiepilogoConti scritture={[{ ...scritture[0], contabilita_righe: [scritture[0].contabilita_righe[0]] }]} conti={conti} anno={2026} onRiprova={retry} /></MemoryRouter>);
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(screen.queryByText("Costi contabilizzati")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Riprova caricamento" }));
  expect(retry).toHaveBeenCalledTimes(1);
});

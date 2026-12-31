import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OggiStudio } from "@/components/accountant/OggiStudio";
import { aziendeOggi } from "@/lib/commercialista/oggiStudio";

afterEach(cleanup);
const lettura = { isPending: false, isError: false, refetch: vi.fn() };
const letture = { scadute: lettura, messaggi: lettura, riaperta: lettura, attesa: lettura, banca: lettura, documenti: lettura };
const righe = aziendeOggi({ oggi: "2026-12-31", nomi: new Map([["a", "Città Edile"], ["b", "Riva"]]),
  scadenze: [], quadro: [], chiusure: [], inAttesa: [{ company_id: "a" }, { company_id: "b" }],
  messaggi: [{ company_id: "a", da_leggere: 2, ultimo_il: null, ultimo_testo: null }] });
const props = { righe, letture, categoria: "", onCategoria: vi.fn(), ricerca: "", onRicerca: vi.fn(), returnTo: "/commercialista" };

it("ricerca senza accenti e apre anche la seconda azione del cliente", () => {
  render(<MemoryRouter><OggiStudio {...props} ricerca="citta" /></MemoryRouter>);
  expect(screen.queryByText("Riva")).toBeNull();
  const link = screen.getAllByRole("link").map(l => l.getAttribute("href"));
  expect(link).toContain("/commercialista/clienti/a#messaggi");
  expect(link.some(h => h?.startsWith("/commercialista/richieste?"))).toBe(true);
});
it("permette di togliere la ricerca senza perdere la categoria", () => {
  render(<MemoryRouter><OggiStudio {...props} ricerca="nessuno" categoria="messaggi" /></MemoryRouter>);
  expect(screen.getByText(/Nessun risultato/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancella ricerca" }));
  expect(props.onRicerca).toHaveBeenCalledWith("");
  expect(props.onCategoria).not.toHaveBeenCalled();
});

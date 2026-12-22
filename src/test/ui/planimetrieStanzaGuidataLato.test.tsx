import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StanzaGuidata } from "@/components/planimetrie/editor/StanzaGuidata";
import { aggiungiStanzaDaMisure, provaPosto } from "@/components/planimetrie/editor/comandi";
import { piantaVuota } from "@/components/planimetrie/editor/adattatore";

afterEach(cleanup);

/** Sala con la camera a destra. */
const pianta = aggiungiStanzaDaMisure(aggiungiStanzaDaMisure(piantaVuota(), 500, 400, { nome: "Sala" }).pianta, 300, 400, { nome: "Camera" }).pianta;
const [sala] = pianta.locali;

function apri(iniziale?: string) {
  const aggiungi = vi.fn();
  render(<StanzaGuidata prima={false} chiudi={vi.fn()} aggiungi={aggiungi} posti={{
    stanze: pianta.locali.map(l => ({ id: l.id, nome: l.nome, contorno: l.contorno })), iniziale,
    prova: (w, h, posto) => provaPosto(pianta, "fatto", w, h, posto),
  }} />);
  return aggiungi;
}
const misure = (x: string, y: string) => {
  fireEvent.change(screen.getByLabelText("Larghezza (m)"), { target: { value: x } });
  fireEvent.change(screen.getByLabelText("Lunghezza (m)"), { target: { value: y } });
};
const lato = (nome: string) => screen.getByRole("button", { name: nome });
const invia = () => fireEvent.click(screen.getByRole("button", { name: "Aggiungi la stanza" }));

it("senza una stanza scelta si affianca a tutta la pianta, a destra", () => {
  const aggiungi = apri();
  expect(lato("A destra")).toHaveAttribute("aria-pressed", "true");
  misure("3", "3");
  invia();
  expect(aggiungi).toHaveBeenCalledWith(300, 300, undefined, "altro", { lato: "destra" });
});
it("dalla stanza scelta propone il primo lato libero e spegne quelli occupati", () => {
  const aggiungi = apri(sala.id);
  expect(screen.getByLabelText("Accanto a")).toHaveValue(sala.id);
  expect(lato("A destra")).toBeDisabled();
  expect(lato("A sinistra")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(lato("Sotto"));
  misure("3", "2,5");
  invia();
  expect(aggiungi).toHaveBeenCalledWith(300, 250, undefined, "altro", { lato: "sotto", accanto: sala.id });
});
it("cambiando stanza di riferimento il lato si sceglie di nuovo", () => {
  apri(sala.id);
  fireEvent.click(lato("Sopra"));
  fireEvent.change(screen.getByLabelText("Accanto a"), { target: { value: pianta.locali[1].id } });
  expect(lato("A sinistra")).toBeDisabled();
  expect(lato("A destra")).toHaveAttribute("aria-pressed", "true");
});
it("nella prima stanza non c'è niente da scegliere", () => {
  render(<StanzaGuidata prima chiudi={vi.fn()} aggiungi={vi.fn()} />);
  expect(screen.queryByText("Dove va")).toBeNull();
});
it("l'anteprima mostra la pianta che c'è e la stanza nuova", () => {
  apri();
  misure("3", "3");
  expect(screen.getByRole("status").querySelectorAll("polygon")).toHaveLength(3);
});

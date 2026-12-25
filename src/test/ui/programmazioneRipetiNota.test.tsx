import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { RipetiNota } from "@/components/programmazione/RipetiNota";
import { ripetiNota } from "@/lib/programmazione/ripetiNota";
import {
  interventoDaCommessa,
  type Giornata,
} from "@/lib/programmazione/giornata";
afterEach(cleanup);
const i = interventoDaCommessa(
  {
    id: "a",
    codice: null,
    cliente: "Rossi",
    descrizione: null,
    indirizzo: null,
    inizio: null,
  },
  { persone: ["Mario"], mezzi: ["Daily"], note: "Montare pannelli" },
);
const base: Giornata = {
  giorno: "2027-03-26",
  interventi: [i, { ...i, id: "2", tipo: "commissione", fonteId: "evento" }],
};
const testo = "Ripeti giornata per 3 giorni feriali";
it("venerdì prima dell’ora legale, tre giorni senza weekend né appuntamenti", () => {
  const g = ripetiNota(testo, base);
  expect(g.map((x) => x.giorno)).toEqual([
    "2027-03-29",
    "2027-03-30",
    "2027-03-31",
  ]);
  expect(g.every((x) => x.interventi.length === 1)).toBe(true);
  expect(new Set([i.id, ...g.map((x) => x.interventi[0].id)]).size).toBe(4);
  expect(
    ripetiNota("Ripeti la giornata fino al 29/03/2027", base),
  ).toHaveLength(3);
});
it.each([
  "Non ripeti giornata per 2 giorni",
  "Ripeti giornata per 3 giorni e sposta Mario",
  "Ripeti giornata fino al 31/04/2027",
  "Ripeti giornata per 63 giorni",
  "Ripeti giornata fino al 26/03/2027",
])("blocca %s", (s) => expect(() => ripetiNota(s, base)).toThrow());
it("blocca un mezzo condiviso senza orari", () =>
  expect(() =>
    ripetiNota(testo, { ...base, interventi: [i, { ...i, id: "b" }] }),
  ).toThrow(/mezzi/));
const versioni = { "2027-03-29": 0, "2027-03-30": 2, "2027-03-31": 0 };
it("preserva la modifica del collega e ritenta con lo stesso identificativo dopo caduta rete", async () => {
  const salva = vi
    .fn()
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValue({});
  const verifica = vi.fn().mockResolvedValue({ versioni, problemi: [] });
  render(
    <RipetiNota
      nota={2}
      revisione={1}
      ops={{ base, verifica, salva }}
      testo={testo}
      pronta
    />,
  );
  fireEvent.click(screen.getByText(/Controlla date/));
  await screen.findByText(/Già preparate · mar 30 mar/);
  expect(salva).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/Conferma nuove/));
  await screen.findByText(/Salvataggio non confermato/);
  fireEvent.click(screen.getByText(/Conferma nuove/));
  await screen.findByText(/Bozze salvate: 2/);
  expect(salva.mock.calls[0]).toEqual(salva.mock.calls[1]);
  expect(salva.mock.calls[0][0].map((x: Giornata) => x.giorno)).toEqual([
    "2027-03-29",
    "2027-03-31",
  ]);
  expect(salva.mock.calls[0][1].versioni).toEqual({
    "2027-03-29": 0,
    "2027-03-31": 0,
  });
});
it("assenza mercoledì blocca tutte le copie", async () => {
  const salva = vi.fn();
  const verifica = vi.fn().mockResolvedValue({
    versioni,
    problemi: [{ giorno: "2027-03-31", tipo: "assenza", bloccante: true }],
  });
  render(
    <RipetiNota
      nota={2}
      revisione={1}
      ops={{ base, verifica, salva }}
      testo={testo}
      pronta
    />,
  );
  fireEvent.click(screen.getByText(/Controlla date/));
  await screen.findByText(/persona assente/);
  expect(screen.getByText(/Conferma nuove/)).toBeDisabled();
});

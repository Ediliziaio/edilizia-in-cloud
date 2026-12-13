import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { AzioniGiornata } from "@/components/programmazione/AzioniGiornata";
import {
  avvisi,
  type Giornata,
  type PersonaGiorno,
} from "@/lib/programmazione/giornata";
import {
  suggerisciCambio,
  sostituisci,
} from "@/lib/programmazione/sostituzioni";
import { analizza } from "@/lib/programmazione/analisiNota";
afterEach(cleanup);
const persone = ["Mario", "Marco", "Luca", "Anna", "Paolo", "Stefano"].map(
  (nome, id): PersonaGiorno => ({
    nome,
    id: String(id),
    cognome: "Prova",
    colore: null,
    mansione: null,
    operaio: true,
    ruolo: "operaio",
    assenza: id === 5 ? "Ferie" : null,
    squadraId: null,
    previstoOrderId: null,
    abilitazioni: id === 1 ? [] : ["gru"],
  }),
);
const g: Giornata = {
  giorno: "2026-12-14",
  interventi: ["Rossi", "Villa"].map((titolo, id): Giornata["interventi"][number] => ({
    id: String(id),
    titolo,
    orderId: String(id),
    tipo: "commessa",
    codice: null,
    indirizzo: null,
    inizio: "08:00",
    fine: "10:00",
    faseId: null,
    mezzi: [],
    persone: id ? ["0"] : ["0", "2"],
    capoId: "0",
    richiede: ["gru"],
    note: null,
  })),
};
const input = {
  giornata: g,
  persone,
  senzaDocumenti: new Set(["4"]),
  squadraDi: new Map<string, string>(),
  puntoDi: (): null => null,
};
it("esclude assenti, non abilitati, documenti scaduti e persone impegnate, rimuove il ruolo senza trasferirlo", () => {
  const cambio = suggerisciCambio(input, avvisi(g, new Set()))!;
  expect(cambio.opzioni.map((x) => x.persona.nome)).toEqual(["Anna"]);
  expect(sostituisci(g, cambio, "5")).toBe(g);
  const nuova = sostituisci(g, cambio, "3");
  expect(nuova.interventi[1]).toMatchObject({ persone: ["3"], capoId: null });
  expect(nuova.interventi[0]).toBe(g.interventi[0]);
  expect(sostituisci(nuova, cambio, "3")).toBe(nuova);
});
it("gestisce un assente senza candidati", () => {
  const giornata = {
    ...g,
    interventi: [{ ...g.interventi[1], persone: ["5"] }],
  };
  expect(
    suggerisciCambio(
      { ...input, giornata, persone: persone.slice(5) },
      avvisi(giornata, new Set(["5"])),
    )?.opzioni,
  ).toEqual([]);
});
it("separa le eccezioni dalla commessa, domani è relativo alla data odierna", () => {
  const r = analizza(
    "Domani Mario da Rossi. Stefano è in ferie. Come oggi per gli altri.",
    {
      commesse: [
        {
          id: "r",
          cliente: "Rossi",
          codice: null,
          indirizzo: null,
          descrizione: null,
          inizio: null,
        },
      ],
      persone,
      mezzi: [],
      squadre: [],
    },
    g.giorno,
    "",
    "2026-12-13",
  );
  expect(r).toHaveLength(3);
  expect(r[0].persone).toEqual(["0"]);
  expect(r[0].dubbi.join()).toContain("2026-12-14");
  expect(r[1].includi || r[2].includi).toBe(false);
});
it("conta una sola volta le persone e mantiene separate copia, voce e pubblicazione", () => {
  const apri = vi.fn(),
    importa = vi.fn(),
    pubblica = vi.fn(),
    cambiaData = vi.fn();
  const props = {
    g,
    persone,
    oggi: "2026-12-13",
    problemi: 1,
    modifica: true,
    pronta: true,
    selezione: false,
    vista: "lavagna",
    cambiaData,
    apri,
    importa,
    settimana: vi.fn(),
    ripeti: vi.fn(),
    pubblica,
  };
  const { rerender } = render(<AzioniGiornata {...props} />);
  expect(screen.getByText("2 su 5")).toBeTruthy();
  fireEvent.click(screen.getByText("Copia oggi su domani"));
  fireEvent.click(screen.getByText("Scrivi"));
  fireEvent.click(screen.getByLabelText("Data successiva"));
  expect(cambiaData).toHaveBeenCalledWith("2026-12-15");
  expect(apri).toHaveBeenCalledWith("scrivi");
  expect(importa).toHaveBeenCalledOnce();
  expect(pubblica).not.toHaveBeenCalled();
  rerender(<AzioniGiornata {...props} modifica={false} />);
  expect(screen.queryByText("Pubblica")).toBeNull();
  expect(screen.queryByText("Scrivi")).toBeNull();
});

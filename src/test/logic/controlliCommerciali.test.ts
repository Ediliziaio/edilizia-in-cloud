import { it, expect } from "vitest";
import { controlliCommerciali as controlla } from "@/lib/preventivi/controlliCommerciali";
import { verificaPagina } from "@/lib/preventivi/verificaOfferta";
it("indica le righe obbligatorie senza prezzo salvo prezzo a corpo", () => {
  const righe = [
    { prezzo_unitario: 3 },
    { prezzo_unitario: 0 },
    { opzionale: true },
    { prezzo_totale: 12 },
    {},
  ];
  expect(controlla({ righe }, 15).senzaPrezzo).toEqual([2, 5]);
  expect(controlla({ righe, prezzoManuale: 15 }, 15).note).toEqual([]);
});
it("riconcilia i centesimi delle rate", () => {
  const scadenze = Array.from({ length: 3 }, () => ({ percentuale: 33.33 }));
  expect(
    controlla({ righe: [], scadenze }, 100).rate.map((r) => r.importo),
  ).toEqual([33.33, 33.33, 33.34]);
});
it("segnala rate incoerenti, finanziamento e condizioni", () => {
  const e = controlla(
    {
      righe: [],
      condizioniModello: false,
      finanziamentoDaRicalcolare: true,
      scadenze: [{ percentuale: 90 }],
    },
    100,
  );
  expect(e.rate).toEqual([]);
  expect(e.note).toHaveLength(3);
});
it("riconosce segnaposti senza confondere il computo senza prezzi", () => {
  expect(
    verificaPagina(
      "Cliente dimostrativo, foto non disponibile, prezzo mancante",
    ),
  ).toHaveLength(3);
  expect(
    verificaPagina("Computo senza prezzi per richiesta di offerta"),
  ).toEqual([]);
});

import { colonnePercorso } from "@/lib/preventivi/colonnePercorso";
it("bilancia le fasi in base alla quantità di testo", () => {
  const righe = (n: number, lunghezza: number) =>
    Array.from({ length: n }, () => ({
      titolo: "Posa",
      descrizione: "A".repeat(lunghezza),
    }));
  expect(colonnePercorso(righe(5, 45))).toBe(5);
  expect(colonnePercorso(righe(12, 45))).toBe(4);
  expect(colonnePercorso(righe(5, 200))).toBe(3);
  expect(colonnePercorso(righe(4, 300))).toBe(2);
  expect(colonnePercorso(righe(3, 650))).toBe(1);
});

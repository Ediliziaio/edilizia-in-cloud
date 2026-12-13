import type { Giornata,CommessaGiorno,PersonaGiorno } from "@/lib/programmazione/giornata";
import { it, expect } from "vitest";
import {
  analizza,
  prepara,
  type Catalogo,
} from "@/lib/programmazione/analisiNota";
const g:Giornata = { giorno: "2026-12-14", interventi: [] };
const c: Catalogo = {
  commesse: ["Milano", "Monza"].map((id):CommessaGiorno => ({
    id,
    cliente: id,
    codice: null,
    descrizione: null,
    indirizzo: null,
    inizio: null,
  })),
  squadre: [],
  persone: ["Mario", "Marco", "Marco"].map((nome, i):PersonaGiorno => ({
    nome,
    cognome: ["Neri", "Rossi", "Bianchi"][i],
    id: String(i),
    colore: null,
    mansione: null,
    operaio: true,
    ruolo: "operaio",
    squadraId: null,
    previstoOrderId: null,
    assenza: null,
  })),
  mezzi: [{ id: "m", nome: "Iveco Daily", targa: null, orderId: null }],
};
it("interpreta due cantieri, ammette fasce consecutive e non duplica", () => {
  const r = analizza(
    "Cantiere Milano\nMario 08:00-10:00 con il camion\n\nCantiere Monza\nMario 10:00-12:00",
    c,
    g.giorno,
    "camion = Iveco Daily",
  );
  expect(r[0].mezzi).toEqual(["m"]);
  const a = prepara(g, r, c);
  expect(a.giornata.interventi).toHaveLength(2);
  expect(prepara(a.giornata, r, c).giornata).toBe(a.giornata);
  r[1].inizio = "09:00";
  expect(prepara(g, r, c).giornata).toBe(g);
});
it("blocca assenze e richiede scelta esplicita per omonimi e date", () => {
  expect(analizza("Domani Marco a Monza", c, g.giorno)[0]).toMatchObject({
    includi: false,
    persone: [],
  });
  const r = analizza("Marco Bianchi a Monza", c, g.giorno);
  expect(r[0].persone).toEqual(["2"]);
  expect(
    prepara(g, r, {
      ...c,
      persone: c.persone.map((p) => ({ ...p, assenza: "Ferie" })),
    }).giornata,
  ).toBe(g);
});
it("permette attività interne esplicite e non crea una commessa", () => {
  const r = analizza("Carico Mario", c, g.giorno);
  expect(r[0].includi).toBe(false);
  Object.assign(r[0], {
    cantiere: "libero",
    attivita: "Carico materiali",
    includi: true,
  });
  const a = prepara(g, r, c);
  expect(a.giornata.interventi[0]).toMatchObject({
    tipo: "altro",
    orderId: null,
    persone: ["0"],
  });
  expect(prepara(a.giornata, r, c).giornata).toBe(a.giornata);
});

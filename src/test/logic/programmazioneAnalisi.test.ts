import type {
  Giornata,
  CommessaGiorno,
  PersonaGiorno,
} from "@/lib/programmazione/giornata";
import { it, expect } from "vitest";
import {
  analizza,
  prepara,
  type Catalogo,
} from "@/lib/programmazione/analisiNota";
const g: Giornata = { giorno: "2026-12-14", interventi: [] };
const c: Catalogo = {
  commesse: ["Milano", "Monza"].map((id): CommessaGiorno => ({
    id,
    cliente: id,
    codice: null,
    descrizione: null,
    indirizzo: null,
    inizio: null,
  })),
  squadre: [],
  persone: ["Mario", "Marco", "Marco"].map((nome, i): PersonaGiorno => ({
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

import { modificaNota } from "@/lib/programmazione/modificheNota";
it("sposta, sostituisce e rimuove solo con riferimenti univoci", () => {
  const giorno = prepara(
    g,
    analizza("Milano Mario\n\nMonza Marco Bianchi", c, g.giorno),
    c,
  ).giornata;
  const azione = (t: string) => modificaNota(t, giorno, c)!;
  expect(azione("Sposta Marco al cantiere Milano").errore).toMatch(/ambiguo/);
  expect(
    azione("Sposta Mario al cantiere Monza").giornata.interventi.map(
      (i) => i.persone,
    ),
  ).toEqual([[], ["2", "0"]]);
  expect(
    azione("Sostituisci Mario con Marco Rossi").giornata.interventi[0].persone,
  ).toEqual(["1"]);
  expect(
    azione("Togli Mario dal cantiere Milano").giornata.interventi[0].persone,
  ).toEqual([]);
  expect(
    azione("Annulla il cantiere di Monza").giornata.interventi,
  ).toHaveLength(1);
  expect(
    azione("Inverti le squadre").giornata.interventi.map((i) => i.persone),
  ).toEqual([["2"], ["0"]]);
  expect(azione("Svuota giornata").giornata.interventi).toHaveLength(0);
  expect(azione("Non annulla il cantiere di Monza").giornata).toBe(giorno);
  expect(azione("Annulla il cantiere di Monza domani").giornata).toBe(giorno);
  expect(giorno.interventi[0].persone).toEqual(["0"]);
});
it("collega le fasi soltanto alla commessa corretta", () => {
  const catalogo = {
    ...c,
    fasi: [{ id: "f", nome: "Demolizione", orderId: "Milano" }],
  };
  const r = analizza("Milano Mario demolizione", catalogo, g.giorno);
  expect(prepara(g, r, catalogo).giornata.interventi[0].faseId).toBe("f");
  r[0].cantiere = "Monza";
  expect(prepara(g, r, catalogo).giornata).toBe(g);
});
it("risolve lunedì prossimo anche a cavallo del cambio d'ora e richiede conferma", () => {
  const proposta = analizza("Lunedì prossimo Milano Mario", c, "2026-03-28")[0];
  expect(proposta.includi).toBe(false);
  expect(proposta.dubbi.join(" ")).toContain("2026-03-30");
});
it("soprannomi e omonimi indicati per esteso nella stessa squadra", () => {
  const [r] = analizza(
    "Milano Pino e Marco Bianchi",
    c,
    g.giorno,
    "Pino = Marco Rossi",
  );
  expect(r.persone.sort()).toEqual(["1", "2"]);
  expect(analizza("Milano Pino", c, g.giorno)[0].persone).toEqual([]);
});
it.each(["Maroi", "Mariio", "Marjo"])(
  "il refuso %s non assegna Mario",
  (nome) => {
    const [r] = analizza("Milano " + nome, c, g.giorno);
    expect(r.includi).toBe(false);
    expect(r.persone).toEqual([]);
    expect(r.dubbi.join(" ")).toMatch(/mario/i);
  },
);
it("un nome esatto non viene confuso con un nome simile", () => {
  const [r] = analizza("Milano Mario", c, g.giorno);
  expect(r.persone).toEqual(["0"]);
  expect(r.includi).toBe(true);
});

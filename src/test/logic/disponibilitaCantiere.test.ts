import { expect, it } from "vitest";
import { caricoPerGiorno, riepilogoDisponibilita } from "@/lib/orders/disponibilitaCantiere";
import { ripartisciMicroOre, validaRipartizione, type PianoPrevisto } from "@/lib/orders/previsionaleSalvato";

it("conta la fase e le sue voci una volta sola; riporta le ore residue e gli impegni senza quantità", () => {
  const dal = "2026-11-23", al = "2026-11-24";
  const fase: PianoPrevisto = {
    ambito: { tipo: "fase", id: "f", faseId: "f" },
    persone: ["p"], squadre: [], operai: [{ id: "p", nome: "Mario", tariffa: 25 }],
    dal, al, giorni: [dal, al], oreGiorno: 6, microOreGiorno: 6_000_000, sabato: false,
  };
  const voce: PianoPrevisto = { ...fase, ambito: { tipo: "sottofase", id: "s", faseId: "f" }, giorni: [dal], oreGiorno: 4, microOreGiorno: 4_000_000 };
  const altri = caricoPerGiorno([fase, voce], new Set(["p"]), dal, al);
  expect(altri.map((i) => i.ore)).toEqual([6, 6]);
  const impegni = altri.map((i) => ({ ...i, commessa: "b", codice: "ORD-B" }));
  const esito = riepilogoDisponibilita({
    oreGiornaliere: { p: 8 }, assegnazioniVerificate: true,
    impegni: [...impegni, { persona: "p", giorno: al, ore: null, commessa: "C", codice: "ORD-C" }],
  }, ["p"], [dal, al], 8)[0];
  expect(esito.date[0]).toMatchObject({ giorno: dal, residuo: 2, eccedenza: 6, daVerificare: false });
  expect(esito.date[1]).toMatchObject({ giorno: al, residuo: 2, eccedenza: 6, daVerificare: true });
});

it("conserva il totale anche nel riparto frazionario e rifiuta quote fuori dal monte ore", () => {
  expect(ripartisciMicroOre(8, 3)).toEqual([2_666_667, 2_666_667, 2_666_666]);
  expect(validaRipartizione([6_000_000, 2_000_000], 8, 2)).toBe(true);
  expect(validaRipartizione([6_000_000, 4_000_000], 8, 2)).toBe(false);
  expect(validaRipartizione([8_000_000, 0], 8, 2)).toBe(false);
});

it("sottrae le indisponibilità e segnala le giornate senza ore certe", () => {
  const esito = riepilogoDisponibilita({
    oreGiornaliere: { p: 8 }, assegnazioniVerificate: true, assenzeVerificate: true,
    assenze: [{ persona: "p", giorno: "lun", ore: 2.5 }, { persona: "p", giorno: "mar", ore: null }],
    impegni: [{ persona: "p", giorno: "lun", ore: 3, commessa: "c", codice: "C" }],
  }, ["p"], ["lun", "mar"], 4)[0];
  expect(esito.date[0]).toMatchObject({ residuo: 2.5, eccedenza: 1.5, daVerificare: false });
  expect(esito.date[1].daVerificare).toBe(true);
});

it("usa i minuti approvati senza conservare motivo o tipo di assenza", async () => {
  const { leggiAssenzeCantiere } = await import("@/lib/orders/assenzeCantiere");
  const giorno = "2026-12-17";
  const query = {
    from() { return this; }, select() { return this; }, in() { return this; }, eq() { return this; },
    lte() { return this; }, gte() { return this; },
    limit: () => ({ data: [{ id: "a", profilo_id: "hr", stato: "approvata", tipo: "permesso", motivo: "riservato",
      data_inizio: giorno, data_fine: giorno, consumo_minuti: [{ data: giorno, minuti: 90 }] }], error: null as null }),
  };
  expect(await leggiAssenzeCantiere(query as never, "az", giorno, giorno, new Map([["hr", "p"]]), new Map(), { p: 8 }))
    .toEqual({ complete: true, assenze: [{ persona: "p", giorno, ore: 1.5 }] });
});

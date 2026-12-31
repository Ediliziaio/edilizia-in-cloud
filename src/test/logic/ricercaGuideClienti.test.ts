import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { creaRicerca, type GuidaIndicizzata } from "@/lib/guide/ricerca";

const { guide } = JSON.parse(readFileSync("public/guide/indice.json", "utf8")) as { guide: GuidaIndicizzata[] };
const motore = creaRicerca(guide);
const proposte = (domanda: string) => {
  const e = motore.cerca(domanda);
  return (e.tipo === "trovata" ? [e.guida, ...e.altre] : e.tipo === "nessuna" ? e.vicine : e.guide).slice(0, 3).map(g => g.id);
};

describe("ricerca delle guide con le parole di chi non conosce il programma", () => {
  // Domande scritte senza vedere né il motore né i modi di dire: la guida giusta deve stare fra le prime tre.
  it.each([
    ["è sparita la smerigliatrice e nessuno sa chi l'aveva", "Ho dato il trapano a un operaio: come segno chi ce l'ha?"],
    ["il fornitore ha rincarato senza dirmelo e me ne sono accorto tardi", "Un fornitore mi ha alzato i prezzi: come lo vedo?"],
    ["ho tutta la rubrica in un foglio di calcolo, non voglio ricopiare trecento nomi", "Come importo i clienti da un file Excel?"],
    ["sono forfettario, devo aggiungere quei 2 euro quando supero una certa cifra", "Devo mettere la marca da bollo da 2 euro in fattura?"],
    ["al cliente ho promesso il 10% in meno, dove lo tolgo", "Come faccio uno sconto in fattura?"],
  ])("«%s»", (domanda, titolo) => {
    expect(proposte(domanda)).toContain(guide.find(g => g.titolo === titolo)?.id);
  });

  it.each(["quale banca dà il mutuo migliore", "posso congelare le lasagne", "quanto guadagna un gruista", "chi ha inventato il cemento"])(
    "di un altro mondo, non si dà come risposta: «%s»", domanda => {
      expect(motore.cerca(domanda).tipo).toBe("nessuna");
    });
});

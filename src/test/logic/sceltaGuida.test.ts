import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { leggiRichiesta, leggiScelte, messaggi, senzaDati } from "../../../supabase/functions/_shared/sceltaGuida";
import { conScelte, creaRicerca, incerta, voceGuida, type GuidaIndicizzata } from "@/lib/guide/ricerca";

const { guide } = JSON.parse(readFileSync("public/guide/indice.json", "utf8")) as { guide: GuidaIndicizzata[] };
const motore = creaRicerca(guide);

/** Con il solo voto restavano fuori dalle prime venti: nessuna parola in comune con gli argomenti conosciuti. */
const ESEMPI = [
  ["esportare tutto, cambio programma", "653"],
  ["Non voglio dare l'accesso alla mia banca, posso comunque segnare i movimenti su un conto mio?", "431"],
  ["voglio vedere chi e dentro al programma adesso e se qualcuno a lasciato aperto", "117"],
  ["non lavoriamo più con un fornitore, non voglio cancellare gli ordini vecchi", "680"],
  ["quali lavori vanno peggio", "1769"],
] as const;

describe("scelta della guida con un modello piccolo", () => {
  it("legge solo risposte fatte di numeri", () => {
    expect(leggiScelte("3, 7", 20)).toEqual([2, 6]);
    expect(leggiScelte("[3]", 20)).toEqual([2]);
    expect(leggiScelte("0", 20)).toEqual([]);
    expect(leggiScelte("1,1,2,3,4,5,6", 20)).toEqual([0, 1, 2]);
    expect(leggiScelte("La domanda parla di fatture.\n\n4, 2", 20)).toEqual([3, 1]);
    for (const no of ["", "La 3", "25", "ecco: 2", "99, 98"]) expect(leggiScelte(no, 20)).toBeUndefined();
  });

  it("rifiuta le richieste fuori forma prima di spendere", () => {
    const titoli = ["Come faccio una fattura?", "Come la correggo?"];
    expect(leggiRichiesta({ domanda: "come fatturo", titoli })).toEqual({ domanda: "come fatturo", titoli });
    for (const no of [null, {}, { domanda: "x", titoli }, { domanda: "a".repeat(301), titoli }, { domanda: "come fatturo", titoli: ["una"] },
      { domanda: "come fatturo", titoli: Array(61).fill("t") }, { domanda: "come fatturo", titoli: ["a", 3] }]) expect(leggiRichiesta(no)).toBeUndefined();
  });

  it("non manda fuori email, telefoni, partite IVA e codici fiscali", () => {
    expect(senzaDati("scrivi a mario@ditta.it o al +39 333 123 4567, p.iva 01234567890, RSSMRA80A01H501U")).not.toMatch(/mario|333|4567|0123|RSSMRA/);
    expect(senzaDati("la marca da 2 euro sulla fattura 118 del 2026")).toBe("la marca da 2 euro sulla fattura 118 del 2026");
  });

  it("resta corta: sessanta voci con le frasi dei clienti stanno in circa 4.000 token", () => {
    const titoli = motore.candidate("ho sbagliato a mettere il cliente nella fattura", 60).map(voceGuida);
    expect(leggiRichiesta({ domanda: "ho sbagliato cliente", titoli })?.titoli).toHaveLength(60);
    expect(titoli.every(t => t.includes(" — "))).toBe(true);
    expect(titoli).toHaveLength(60);
    expect(messaggi({ domanda: "ho sbagliato a mettere il cliente nella fattura", titoli }).map(m => m.content).join("").length).toBeLessThan(14_000);
  });

  it("fra le candidate c'è la guida giusta anche per chi racconta con parole sue", () => {
    for (const [domanda, id] of ESEMPI) expect(motore.candidate(domanda, 60).map(g => g.id), domanda).toContain(id);
  });

  it("a chi ha un accesso limitato fa arrivare anche la guida della pagina chiusa", () => {
    const chiusa = guide.find(g => g.id === "978")!;
    const aperte = guide.filter(g => g.percorso.startsWith("/azienda/magazzino"));
    const d = "il mio fornitore di infissi ha un nuovo profilo in pvc, voglio metterlo sotto di lui con ricarico 50%. come si fa";
    const limitato = creaRicerca(aperte);
    expect(limitato.candidate(d, 60)).not.toContain(chiusa);
    expect(limitato.candidate(d, 60, guide)).toContain(chiusa);
    expect(limitato.trova("978")).toBeUndefined();
  });

  it("chiede aiuto solo quando serve", () => {
    const serve = (d: string) => incerta(motore.cerca(d), d);
    expect(serve(guide.find(g => g.principale)!.titolo)).toBe(false);
    expect(serve("fatture")).toBe(false);
    expect(serve("vedo i dati di un'altra azienda")).toBe(false);
    expect(serve("non riesco a capire dove finiscono i soldi del capannone")).toBe(true);
  });

  it("mette davanti le scelte e non inventa una risposta se non ce n’è", () => {
    const [a, b, c, d] = guide;
    expect(conScelte({ tipo: "scegli", guide: [a, b, c] }, [d, b])).toEqual({ tipo: "scegli", guide: [d, b, a, c] });
    expect(conScelte({ tipo: "nessuna", vicine: [a] }, [b])).toEqual({ tipo: "scegli", guide: [b, a] });
    expect(conScelte({ tipo: "scegli", guide: [a, b] }, [])).toEqual({ tipo: "nessuna", vicine: [a, b] });
  });
});

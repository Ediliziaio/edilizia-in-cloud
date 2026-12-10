import { describe, expect, it } from "vitest";
import { letturaAssistitaValida, type ElementoLetturaTavola } from "../../../shared/planimetrie/letturaAssistita";
import { nuovaPlanimetria, type Locale } from "../../../shared/planimetrie/modello";
import { esaminaPropostaTavola, localePerSuperficie, trascriviSuperficieTavola } from "@/lib/planimetrie/letturaAssistita";
import { rilevaSullaTavola, superficieDaScritta } from "@/lib/planimetrie/rilevaTavola";
import { integraRigheIngrandite } from "@/lib/planimetrie/analisiTavola";
import type { PlanText } from "@/lib/preventivi/planReading";

const letta: PlanText = { text: "mq. 15.20", confidence: 1, bbox: [.1, .2, .04, .02] };
const foto = { larghezza: 100, altezza: 100, pixel: new Uint8Array(10000) };
const area = rilevaSullaTavola(foto, [letta])[0];
const locale: Locale = {
  id: "gia-disegnato", nome: "Locale A", origine: "da_documento", destinazione: "altro", altezza: 280,
  contorno: [{ x: 100, y: 0 }, { x: 180, y: 0 }, { x: 180, y: 80 }, { x: 100, y: 80 }],
};

function documento(elementi: ElementoLetturaTavola[] = [area]) {
  const doc = nuovaPlanimetria(), p = doc.livelli[0], percorso = "azienda/ricalco/tavola.png";
  p.ricalco = { percorso, x: 15, y: 250, larghezzaCm: 1000, proporzione: 1, opacita: 1, calibrata: false };
  p.fatto.locali = [locale];
  p.letturaAssistita = { percorso, elementi };
  return doc;
}

describe("superfici dichiarate nella tavola", () => {
  it.each([["mq. 15.20", 15.2], ["mq.2,75", 2.75], ["M² 18", 18], ["9,20 mq.", 9.2]])("riconosce %s", (s, n) => {
    expect(superficieDaScritta(String(s))).toBe(n);
  });
  it.each(["90x90", "mq.", "100", "totale 125 m²", "mq.2.75.3", "mq.0", "23 cm²"])("esclude %s", s => {
    expect(superficieDaScritta(s)).toBeUndefined();
  });
  it.each(["15.20 SF", "15,20 sq. ft", "SF 15.20", "15.20 ft²"])("converte la superficie imperiale esplicita %s", s => {
    expect(superficieDaScritta(s)).toBeCloseTo(15.2*.09290304,10);
  });
  it("restituisce l'evidenza normalizzata in attesa di conferma e unifica solo letture concordanti", () => {
    const altra: PlanText = { ...letta, text: "mq. 15,20", bbox: [.101, .201, .039, .019] };
    const nuova = { ...altra, text: "mq. 13.20" };
    expect(integraRigheIngrandite([letta], [altra, nuova])).toEqual([letta, nuova]);
    expect(rilevaSullaTavola(foto, [letta, altra, { ...altra, confidence: .3 }])).toEqual([{
      id: "superficie-1", tipo: "superficie", superficieMq: 15.2, stato: "da_verificare",
      zona: { x: .1, y: .2, larghezza: .04, altezza: .02 },
    }]);
    expect(letturaAssistitaValida(documento().livelli[0].letturaAssistita)).toBe(true);
    expect(letturaAssistitaValida(documento([{...area, superficieMq: NaN}]).livelli[0].letturaAssistita)).toBe(false);
  });
  it("conserva geometria e scala e associa solo nello stato scelto dopo conferma", () => {
    const doc = documento(), piano = doc.livelli[0];
    piano.proposte = [{ ...piano.fatto, id: "variante", nome: "Variante" }];
    expect(localePerSuperficie(piano, area)?.nome).toBe("Locale A");
    const aggiornato = esaminaPropostaTavola(doc, piano.id, area.id, "inserito", false, "variante");
    const aggiornatoPiano = aggiornato.livelli[0];
    expect(aggiornatoPiano.fatto).toBe(piano.fatto);
    expect(aggiornatoPiano.proposte[0].locali[0]).toEqual({ ...locale, superficieDichiarataMq: 15.2 });
    expect(aggiornatoPiano.letturaAssistita?.elementi[0]).toMatchObject({ stato: "inserito", propostaId: "variante" });
    expect(aggiornatoPiano.riscontroScala).toBe(piano.riscontroScala);
    expect(esaminaPropostaTavola(aggiornato, piano.id, area.id, "inserito")).toBe(aggiornato);
    expect(esaminaPropostaTavola(doc, piano.id, area.id, "scartato").livelli[0].fatto).toBe(piano.fatto);
  });
  it("registra punto e origine manuale e applica il valore solo dopo la conferma", () => {
    const doc = documento([]), piano = doc.livelli[0], punto = { x: .12, y: .21 };
    piano.proposte = [{ ...piano.fatto, id: "variante", nome: "Variante" }];
    const { documento: bozza, id } = trascriviSuperficieTavola(doc, piano.id, punto, "2,75");
    const p = bozza.livelli[0], elemento = p.letturaAssistita!.elementi[0];
    expect(p.fatto).toBe(piano.fatto);
    expect(p.proposte).toBe(piano.proposte);
    expect(elemento).toMatchObject({ stato: "da_verificare", puntoTrascritto: punto, superficieMq: 2.75 });
    expect(letturaAssistitaValida(p.letturaAssistita)).toBe(true);
    expect(trascriviSuperficieTavola(bozza, p.id, punto, "2.75").documento).toBe(bozza);
    const confermata = esaminaPropostaTavola(bozza, p.id, id, "inserito", false, "variante").livelli[0];
    expect(confermata.proposte[0].locali[0].superficieDichiarataMq).toBe(2.75);
    expect(confermata.fatto).toBe(piano.fatto);
  });
  it("rifiuta trascrizioni fuori tavola, nulle e frazioni malformate", () => {
    const doc = documento([]), p = doc.livelli[0], punto = { x: .5, y: .5 };
    for (const s of ["", "0", "-2", "2e5", "2,345", "due"]) {
      expect(() => trascriviSuperficieTavola(doc, p.id, punto, s)).toThrow(/positiva/);
    }
    expect(() => trascriviSuperficieTavola(doc, p.id, { x: -.01, y: .5 }, "2")).toThrow(/posizione/);
  });
  it("rifiuta contorni mancanti, sovrapposti o con la scritta sul bordo", () => {
    for (const locali of [[], [locale, {...locale, id:"coperta"}], [locale]]) {
      const doc = documento(), piano = doc.livelli[0]; piano.fatto.locali = locali;
      if (locali.length === 1) piano.ricalco!.x = -20; // centro x = 100 sul bordo
      expect(() => esaminaPropostaTavola(doc, piano.id, area.id, "inserito")).toThrow(/un solo locale/);
      expect(piano.fatto.locali).toEqual(locali);
    }
  });
  it("in presenza di valori discordanti richiede di risolvere il conflitto prima dell'associazione", () => {
    const dati = documento([area, { ...area, id: "superficie-2", superficieMq: 3.1 }]);
    expect(() => esaminaPropostaTavola(dati, "pt", area.id, "inserito")).toThrow(/superfici diverse/);
    const rivisto = esaminaPropostaTavola(dati, "pt", "superficie-2", "scartato");
    expect(esaminaPropostaTavola(rivisto, "pt", area.id, "inserito").livelli[0].fatto.locali[0].superficieDichiarataMq).toBe(15.2);
  });
});

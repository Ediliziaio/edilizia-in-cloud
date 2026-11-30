import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { htmlRegistroIva, righeExcelIva, type RigaIva } from "@/lib/contabilita/registroIva";
import { NORME_STANDARD, titoloInapplicabilita, type CodiceIvaNorma } from "@/lib/contabilita/titoloInapplicabilita";

// Artt. 23 c. 3 e 25 c. 1 DPR 633/72: per le operazioni senza imposta il registro
// riporta, in luogo dell'imposta, il titolo di inapplicabilità e, eventualmente, la norma.

const riga = (r: Partial<RigaIva>): RigaIva => ({
  date: "2026-10-10",
  periodDate: "2026-10-10",
  number: "1",
  counterparty: "Fornitore srl",
  side: "acquisti",
  base: 100000,
  tax: 0,
  rate: null,
  nature: "",
  ...r,
});

const stampa = (righe: RigaIva[], codici?: CodiceIvaNorma[]) =>
  htmlRegistroIva({ azienda: { ragione_sociale: "Prova srl" }, righe, lato: "acquisti", dal: "2026-10-01", al: "2026-10-31", codici });

describe("titolo di inapplicabilità", () => {
  it("un'operazione esente stampa «art. 10», e la natura N4 resta accanto", () => {
    const t = titoloInapplicabilita(riga({ nature: "N4" }));
    expect(t).toMatchObject({ codice: "ES10", titolo: "Operazione esente", norma: "art. 10 DPR 633/1972", obbligatorio: true, manca: null });
    const html = stampa([riga({ nature: "N4" })]);
    expect(html).toContain("Titolo di inapplicabilità");
    expect(html).toContain("Operazione esente — art. 10 DPR 633/1972");
    expect(html).toContain(">N4<");
  });

  it("un'operazione esclusa stampa «art. 15»", () => {
    expect(titoloInapplicabilita(riga({ nature: "N1" })).testo).toBe("Esclusa dalla base imponibile — art. 15 DPR 633/1972");
  });

  it("il reverse charge edile stampa l'art. 17 c. 6, con o senza integrazione", () => {
    // Senza aliquota (integrazione non confermata): imposta assente, il titolo è dovuto.
    const senza = titoloInapplicabilita(riga({ nature: "N6.3" }));
    expect(senza).toMatchObject({ titolo: "Inversione contabile", norma: "art. 17, c. 6, lett. a) e a-ter), DPR 633/1972", obbligatorio: true });
    // Integrato al 22%: l'imposta c'è, il titolo si mostra ma non è dovuto.
    const integrato = titoloInapplicabilita(riga({ nature: "N6.7", rate: "22", tax: 22000 }));
    expect(integrato).toMatchObject({ codice: "22RE", titolo: "Inversione contabile", obbligatorio: false, manca: null });
    expect(integrato.norma).toContain("art. 17, c. 6");
  });

  it("un codice senza norma non inventa un articolo: campo vuoto e segnalato", () => {
    // Fuori campo standard (N2.2): nessun articolo comune a tutti i casi.
    const fci = titoloInapplicabilita(riga({ nature: "N2.2" }));
    expect(fci).toMatchObject({ codice: "FCI", titolo: "Operazione non soggetta", norma: null, manca: "norma" });
    expect(fci.testo).toBe("Operazione non soggetta — norma non indicata");
    expect(fci.testo).not.toMatch(/art\./);

    // L'azienda ha tolto la norma al suo ES10: non si ripiega sullo standard.
    const codici: CodiceIvaNorma[] = [{ codice: "ES10", regime: "esente", natura_sdi: "N4", norma: null }];
    const es = titoloInapplicabilita(riga({ nature: "N4" }), { codici });
    expect(es).toMatchObject({ titolo: "Operazione esente", norma: null, manca: "norma" });

    const html = stampa([riga({ nature: "N2.2" }), riga({ number: "2", nature: "N4" })], codici);
    expect(html).toContain("Titolo senza norma di riferimento: 2 righe");
    expect(html).toContain("FCI, ES10");
    expect(html).not.toContain("art. 10 DPR");
  });

  it("la norma del codice dell'azienda batte lo standard", () => {
    const codici: CodiceIvaNorma[] = [{ codice: "ES10", regime: "esente", natura_sdi: "N4", norma: "art. 10, c. 1, n. 8), DPR 633/1972" }];
    expect(titoloInapplicabilita(riga({ nature: "N4" }), { codici }).norma).toBe("art. 10, c. 1, n. 8), DPR 633/1972");
  });

  it("un rottame in reverse charge (N6.1) non prende la norma dell'edilizia", () => {
    const t = titoloInapplicabilita(riga({ nature: "N6.1", rate: "22", tax: 22000 }));
    expect(t.titolo).toBe("Inversione contabile");
    expect(t.norma).toBeNull();
  });

  it("una riga senza imposta e senza natura esce con «Titolo da indicare» e il foglio lo conta", () => {
    const t = titoloInapplicabilita(riga({ nature: "", rate: null }));
    expect(t).toMatchObject({ titolo: null, obbligatorio: true, manca: "titolo", testo: "Titolo da indicare" });
    const html = stampa([riga({ nature: "" })]);
    expect(html).toContain("Titolo da indicare");
    expect(html).toContain("Senza imposta e senza titolo di inapplicabilità: 1 riga");
  });

  it("un'operazione imponibile non ha titolo, e senza righe senza imposta la colonna non c'è", () => {
    const t = titoloInapplicabilita(riga({ rate: "22", tax: 22000 }));
    expect(t).toMatchObject({ titolo: null, obbligatorio: false, testo: "" });
    expect(stampa([riga({ rate: "22", tax: 22000 })])).not.toContain("Titolo di inapplicabilità");
  });

  it("le proiezioni del reverse charge non sono registrazioni: nessun titolo dovuto", () => {
    expect(titoloInapplicabilita(riga({ nature: "N6.3", synthetic: true })).obbligatorio).toBe(false);
  });

  it("la data dell'operazione arriva all'aggancio del lotto L10", () => {
    const visti: unknown[] = [];
    const t = titoloInapplicabilita(riga({ nature: "N4", date: "2027-01-15" }), {
      normaAllaData: (codice, salvata, data) => {
        visti.push([codice, salvata, data]);
        return "art. 37 D.Lgs. 10/2026";
      },
    });
    expect(visti).toEqual([["ES10", "art. 10 DPR 633/1972", "2027-01-15"]]);
    expect(t.testo).toBe("Operazione esente — art. 37 D.Lgs. 10/2026");
  });

  it("l'Excel ha titolo e norma in colonne proprie, accanto alla natura", () => {
    const [r] = righeExcelIva([riga({ nature: "N4" })]);
    expect(r).toMatchObject({ natura: "N4", titolo_inapplicabilita: "Operazione esente", norma: "art. 10 DPR 633/1972" });
  });

  it("le norme standard in TS coincidono con quelle che la migrazione carica", () => {
    const sql = readFileSync(resolve(__dirname, "../../../supabase/migrations/20290722100000_iva_codici_norma.sql"), "utf8");
    const corpo = sql.slice(sql.indexOf("iva_codici_standard()"), sql.indexOf("iva_codici_precarica(p_company uuid)"));
    const righe = [...corpo.matchAll(/\('([0-9A-Z]+)',\s*'[^']*',.*?,\s*(NULL(?:::text)?|'[^']*')\)/g)];
    expect(righe.length).toBe(14);
    for (const [, codice, normaSql] of righe) {
      const norma = normaSql.startsWith("'") ? normaSql.slice(1, -1) : null;
      if (NORME_STANDARD[codice]) expect(NORME_STANDARD[codice].norma ?? null).toBe(norma);
      else expect(norma).toBeNull();
    }
  });
});

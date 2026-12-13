/**
 * Lo schema del modulo di cantiere dopo l'unione dei cinque lotti del piano dell'08/12/2026.
 *
 * `CampoModulo` e `ModuloSchema` sono stati estesi da tre lotti scritti in parallelo, su rami diversi:
 *   · etichette tradotte      → `etichette`, `aiuti`, `opzioni_lingue` sul campo; `titoli`, `voci_lingue` sullo schema;
 *   · materiali configurabili → `livello: "riga_materiale"` sul campo; `materiali` sullo schema;
 *   · moduli multipli         → niente nello schema (sta nelle colonne della tabella), ma lo schema di un modulo
 *                               passa da `moduli_cantiere_salva` tale e quale, e torna indietro da `leggiSchema`.
 *
 * `leggiSchema` BUTTA VIA ciò che non conosce: è il suo mestiere. Quindi un modulo salvato da una versione che
 * conosce un'estensione, e riletto da una che non la conosce, la perde in silenzio — nessun errore, nessun avviso.
 * Dopo l'unione il lettore è uno solo e le conosce tutte: questa prova lo tiene fermo. Se una `CREATE OR REPLACE`
 * del client o una riscrittura di `leggiCampo` ne lasciasse fuori una, il giro completo qui sotto fallisce.
 */
import { describe, expect, it } from "vitest";
import {
  LIVELLI_CAMPO, MATERIALI_COME_OGGI, SORGENTI_MATERIALE, leggiSchema,
  type ModuloSchema,
} from "../../../supabase/functions/_shared/moduliCantiere";

/** Un modulo che usa, insieme, tutto ciò che i tre lotti hanno aggiunto. */
const COMPLETO = {
  formato: 1,
  blocchi: { fasi: true, materiali: true, mezzi: true, foto: true, straordinario: false, avanzamento: true },
  campi: [
    {
      chiave: "metri_posati", etichetta: "Metri posati", tipo: "number", obbligatorio: true, unita: "ml",
      etichette: { ro: "Metri pozați", sq: "Metra të vendosur" },
      aiuto: "Quanti ne hai posati oggi", aiuti: { ro: "Câți ai pozat azi" },
      chi: "tutti", ditte: "tutti", quando: "sempre", livello: "rapportino", stampa: "cliente",
    },
    {
      chiave: "esito_fase", etichetta: "Esito", tipo: "select", obbligatorio: false,
      opzioni: ["Finita", "In corso"],
      opzioni_lingue: { Finita: { ro: "Terminată" }, "In corso": { ro: "În curs" } },
      chi: "capo", ditte: "dipendenti", quando: "fine_lavori", livello: "fase", stampa: "interno",
    },
    {
      chiave: "lotto", etichetta: "Lotto", tipo: "text", obbligatorio: true,
      etichette: { ro: "Lot", de: "Charge" },
      chi: "tutti", ditte: "tutti", quando: "sempre", livello: "riga_materiale", stampa: "mai",
    },
  ],
  materiali: {
    sorgenti: ["magazzino"],
    unita: ["ml", "sacco"],
    quantita_obbligatoria: true,
    fase_obbligatoria: true,
  },
  titolo: "Verbale di collaudo",
  titoli: { ro: "Proces-verbal de recepție" },
  voci: ["Pulizia", "Serramenti"],
  voci_lingue: { Pulizia: { ro: "Curățenie" } },
  dal_cantiere: true,
};

describe("lo schema del modulo regge le estensioni dei tre lotti insieme", () => {
  const letto = leggiSchema(COMPLETO);

  it("tiene le traduzioni del campo accanto al livello «riga di materiale»", () => {
    const [metri, esito, lotto] = letto.campi;
    expect(metri.etichette).toEqual({ ro: "Metri pozați", sq: "Metra të vendosur" });
    expect(metri.aiuti).toEqual({ ro: "Câți ai pozat azi" });
    expect(metri.livello).toBe("rapportino");
    expect(esito.opzioni_lingue).toEqual({ Finita: { ro: "Terminată" }, "In corso": { ro: "În curs" } });
    expect(esito.livello).toBe("fase");
    // Il campo di riga: traduzione del lotto 3 e livello del lotto 4 sullo stesso campo.
    expect(lotto.livello).toBe("riga_materiale");
    expect(lotto.etichette).toEqual({ ro: "Lot", de: "Charge" });
    expect(lotto.stampa).toBe("mai");
  });

  it("tiene insieme le scelte sui materiali e le traduzioni del verbale", () => {
    expect(letto.materiali).toEqual({
      sorgenti: ["magazzino"], unita: ["ml", "sacco"], quantita_obbligatoria: true, fase_obbligatoria: true,
    });
    expect(letto.titoli).toEqual({ ro: "Proces-verbal de recepție" });
    expect(letto.voci_lingue).toEqual({ Pulizia: { ro: "Curățenie" } });
    expect(letto.voci).toEqual(["Pulizia", "Serramenti"]);
  });

  it("rilegge il proprio risultato senza perdere niente: è il giro salva → rileggi", () => {
    // moduli_cantiere_salva scrive lo schema tale e quale; chi lo rilegge passa di qui.
    const giro = leggiSchema(JSON.parse(JSON.stringify(letto)));
    expect(giro).toEqual(letto);
    const dueGiri = leggiSchema(JSON.parse(JSON.stringify(giro)));
    expect(dueGiri).toEqual(letto);
  });

  it("un modulo scritto prima di tutto questo resta com'era, e i materiali sono quelli di sempre", () => {
    const vecchio = {
      formato: 1,
      blocchi: { fasi: true, materiali: true, mezzi: true, foto: true, straordinario: true, avanzamento: true },
      campi: [{ chiave: "note_capo", etichetta: "Note del capo", tipo: "textarea", obbligatorio: false,
                chi: "capo", ditte: "tutti", quando: "sempre", stampa: "interno" }],
    };
    const letto2 = leggiSchema(vecchio);
    expect(letto2.materiali).toEqual(MATERIALI_COME_OGGI);
    expect(letto2.campi[0].livello).toBe("rapportino");
    expect(letto2.campi[0].etichette).toBeUndefined();
    expect(letto2.campi[0].etichetta).toBe("Note del capo");
  });

  it("i tre livelli e le tre provenienze sono quelli che il resto del codice si aspetta", () => {
    expect([...LIVELLI_CAMPO]).toEqual(["rapportino", "fase", "riga_materiale"]);
    expect([...SORGENTI_MATERIALE]).toEqual(["computo", "magazzino", "libero"]);
  });

  it("una chiave sconosciuta nello schema sparisce, e per questo il registro non salva da sé", () => {
    const conExtra = leggiSchema({ ...COMPLETO, chiave_di_un_lotto_futuro: { x: 1 } } as unknown as ModuloSchema);
    expect((conExtra as unknown as Record<string, unknown>).chiave_di_un_lotto_futuro).toBeUndefined();
  });
});

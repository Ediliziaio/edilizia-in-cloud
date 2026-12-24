/**
 * Tre difetti del preventivo visti guardando i PDF generati con dati veri (30/11/2026,
 * `docs/pdf-qualita-allegati.md`), e corretti lo stesso giorno:
 *
 *  1. ogni riga stampata due volte quando `name` e `description` coincidono — i preventivi
 *     scritti dal bot WhatsApp e da Silvio fanno così (84 righe su 4 preventivi in produzione);
 *  2. «presso .» nell'Art. 1 delle condizioni, quando il cliente non ha indirizzo: 117
 *     preventivi su 1.105 non hanno né cantiere né indirizzo, e il preventivo firmato è il
 *     contratto;
 *  3. due date nello stesso foglio — copertina e testata col giorno della stampa, l'Art. 1
 *     con la data vera del preventivo.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { costruisciDatiEdile, dataPerEsteso, type ProgettoComune } from "@/components/preventivi/pdf/adattatoreEdile";
import { MODULI_EDILI } from "@/components/preventivi/pdf/moduliEdili";
import { substituteMergeTags, buildMergeContext } from "../../../supabase/functions/_shared/quoteTemplateComposer";

const PROGETTO: ProgettoComune = {
  code: "OFF-2026-008", tipo_intervento: "Rifacimento bagno", cliente_nome: "Lorenzo", cliente_cognome: "Bassi",
  cantiere_indirizzo: null, cantiere_citta: null, cantiere_provincia: null, cantiere_cap: null,
  immobile_tipo: null, immobile_superficie_mq: null, immobile_anno: null, immobile_piani: null,
  created_at: "2026-09-28T09:42:45.161Z",
};
const TOTALI = { imponibileLordo: 100, scontoEur: 0, scontoPct: 0, imponibile: 100, iva: 22, ivaPct: 22, totale: 122, detrazionePct: 0, detrazioneEur: 0, costoTot: 0, margineEur: null as number | null, marginePct: null as number | null };

const conVoce = (voce: Record<string, unknown>) => costruisciDatiEdile({
  modulo: MODULI_EDILI.ristrutturazione, progetto: PROGETTO, template: {}, azienda: null, media: [], totali: TOTALI,
  capitoli: [{ nome: "Lavorazioni", subtotale: 437, voci: [{ id: "r1", descrizione: "Demolizione pavimenti e rivestimenti bagno", unita_misura: "mq", quantita: 23, prezzo_unitario: 19, importo: 437, ...voce }] }],
}).capitoli[0].voci[0];

describe("1. la riga non si stampa due volte", () => {
  it("la descrizione estesa che ripete il nome della voce non esce", () => {
    expect(conVoce({ descrizione_estesa: "Demolizione pavimenti e rivestimenti bagno", descrizione_scritta: true }).dettaglio).toBeNull();
  });

  it("basta la differenza di spazi, maiuscole o punto finale: resta un doppione", () => {
    expect(conVoce({ descrizione_estesa: "  demolizione  pavimenti e rivestimenti BAGNO. ", descrizione_scritta: true }).dettaglio).toBeNull();
  });

  it("una descrizione che aggiunge qualcosa si stampa, come sempre", () => {
    expect(conVoce({ descrizione_estesa: "Demolizione fino al massetto, con smaltimento in discarica.", descrizione_scritta: true }).dettaglio)
      .toContain("smaltimento");
  });

  it("l'ambiente e la marca restano anche quando la descrizione è il nome ripetuto", () => {
    const voce = conVoce({ descrizione_estesa: "Demolizione pavimenti e rivestimenti bagno", descrizione_scritta: true, ambiente: "Bagno padronale" });
    expect(voce.dettaglio).toBe("Bagno padronale");
  });
});

describe("2. nessun buco nelle condizioni contrattuali", () => {
  const art1 = "{{azienda.ragione_sociale}} si impegna a eseguire i lavori descritti nel preventivo {{preventivo.numero}} del {{preventivo.data}} per {{cliente.nome_completo}} (di seguito «il Committente»), presso {{cantiere.indirizzo}}.";
  const contesto = (indirizzo: string) => buildMergeContext({
    quote: { quote_number: "OFF-2026-008", client_name: "Lorenzo Bassi", created_at: "2026-09-28T09:42:45.161Z" },
    company: { name: "Demo Azienda 2 S.r.l." }, contact: {}, cantiere: { indirizzo }, template: {},
  });

  it("senza indirizzo la frase si chiude, non resta «presso .»", () => {
    const testo = substituteMergeTags(art1, contesto(""));
    expect(testo).not.toContain("presso .");
    expect(testo).toContain("(di seguito «il Committente»).");
  });

  it("con l'indirizzo la frase resta quella di sempre", () => {
    expect(substituteMergeTags(art1, contesto("Via Garibaldi 12, Sesto San Giovanni")))
      .toContain("«il Committente»), presso Via Garibaldi 12, Sesto San Giovanni.");
  });

  it("un segnaposto vuoto in mezzo a una frase non incolla le parole né lascia segni", () => {
    const testo = substituteMergeTags("Il referente {{cliente.telefono}} è a disposizione.", contesto(""));
    expect(testo).toBe("Il referente è a disposizione.");
    expect(testo).not.toContain("\u0000");
  });
});

describe("3. una sola data per documento", () => {
  it("la data del documento è quella del preventivo, scritta per esteso", () => {
    expect(dataPerEsteso("2026-09-28T09:42:45.161Z")).toBe("28 settembre 2026");
    expect(dataPerEsteso(null)).toBeNull();
    expect(dataPerEsteso("non è una data")).toBeNull();
  });

  it("l'adattatore la porta nel documento", () => {
    expect(costruisciDatiEdile({
      modulo: MODULI_EDILI.ristrutturazione, progetto: PROGETTO, template: {}, azienda: null, capitoli: [], media: [], totali: TOTALI,
    }).dataDocumento).toBe("28 settembre 2026");
  });

  it("copertina, testata e riquadro di accettazione la usano; il piè resta al giorno di stampa", () => {
    const doc = readFileSync(resolve(process.cwd(), "src/components/preventivi/pdf/DocumentoEdilePDF.tsx"), "utf8");
    expect(doc).toContain("`PREVENTIVO N. ${codice} · ${dati.dataDocumento || oggi()}`");
    expect(doc).toContain('valore: data ?? dati.dataDocumento ?? oggi()');
    expect(doc).toContain("`del ${dati.dataDocumento || oggi()}`");
    // Il piè di pagina dice quando il file è stato generato: lì il giorno di stampa è il dato giusto.
    expect(doc).toContain("emesso tramite EdiliziaInCloud");
  });
});

describe("il bundle del renderer porta le tre correzioni fino al server", () => {
  it.each([
    ["supabase/functions/_shared/preventivoRenderer.mjs", "il preventivo che parte al cliente"],
    ["supabase/functions/bgn-genera-pdf/_render.mjs", "il PDF del bagno su WhatsApp"],
  ])("%s è aggiornato (%s)", (percorso) => {
    // I bundle sono precompilati e minificati (`npm run build:preventivi`): i nomi delle funzioni
    // spariscono, due segni restano. Ci sono solo se il bundle è stato rifatto dopo queste
    // correzioni, e un bundle rifatto le porta tutte e tre.
    const bundle = readFileSync(resolve(process.cwd(), percorso), "utf8");
    expect(bundle).toContain("dataDocumento");
    expect(bundle).toContain("presso|in|a|ad|da|di|per|con|entro");
  });
});

import { describe, expect, it } from "vitest";
import { fontePerCliente } from "@/lib/preventivi/fontePerCliente";
import { computoCompletoDimostrativo } from "../fixtures/computoCompleto";
import { generaComputoPdf } from "@/lib/computo/esportaComputo";
import { vociDaBozza, vociPerAnteprima } from "@/lib/computo/editorNativo";
import { costruisciDatiEdile } from "@/components/preventivi/pdf/adattatoreEdile";
import { MODULI_EDILI } from "@/components/preventivi/pdf/moduliEdili";
import { FONTE_MANUALE } from "@/lib/preventivi/coordinatore/computo";

const STIMA = "Stima AI indicativa, non prezzario verificato. Intervallo netto: 60,00 € - 90,00 € / mq. Base di prova";
const MANUALE = "Prezzo manuale dichiarato. Scritto in ufficio";
const LISTINO = "Prezzario Lazio 2023 - A 9.02.5";

describe("le note interne sul prezzo restano in ufficio", () => {
  it("toglie anche le note sul prezzo scritto a mano, in tutte le forme salvate", () => {
    for (const s of [MANUALE, FONTE_MANUALE, "Prezzo manuale di progetto", "Prezzo manuale", "Prezzo manuale · provenienza da verificare"]) expect(fontePerCliente(s)).toBeNull();
    // Il prezzo ripreso da un altro preventivo o dall'offerta di un fornitore: al cliente non si racconta.
    for (const s of ["Prezzo aziendale dichiarato. Storico preventivo Bagno Rossi · 12 · accettata", "Storico preventivo del 07/12/2026: «Demolizione», 28,50 €/mq.", "Offerta fornitore dichiarata. Preventivo Ceramiche Bianchi"]) expect(fontePerCliente(s)).toBeNull();
    expect(fontePerCliente("Prezzo concordato con il fornitore")).toBe("Prezzo concordato con il fornitore");
  });
  it("toglie solo le stime indicative e conserva i riferimenti veri", () => {
    for (const s of [STIMA, "Stima indicativa, non prezzario verificato. Ipotesi: accesso ordinario", "Stima AI indicativa", "Stima AI indicativa - sconto riga 10%", "", "  ", null, undefined]) expect(fontePerCliente(s)).toBeNull();
    expect(fontePerCliente(` ${LISTINO} `)).toBe(LISTINO);
    expect(fontePerCliente("Stima del geometra Rossi")).toBe("Stima del geometra Rossi");
  });

  it.each(["editoriale", "primus"] as const)("nel computo %s con le fonti accese non compare, il listino sì", async impaginazione => {
    const b = computoCompletoDimostrativo();
    const bozza = { ...b, voci: b.voci.slice(0, 3).map((v, i) => ({ ...v, fonte: [STIMA, LISTINO, MANUALE][i] })) };
    for (const voci of [vociDaBozza(bozza), vociPerAnteprima(bozza).voci]) {
      const out = (await generaComputoPdf(voci, { titolo: "Fonti", impaginazione, mostraFonti: true })).output();
      expect(out).not.toMatch(/Stima AI|non prezzario verificato|Prezzo manuale/);
      expect(out).toContain(LISTINO);
    }
    // Il dato salvato non cambia: serve a Silvio per sapere quali prezzi confermare.
    expect(bozza.voci.map(v => v.fonte)).toEqual([STIMA, LISTINO, MANUALE]);
  });

  it("nei preventivi per mestiere sparisce la scritta, restano ipotesi ed esclusioni", () => {
    const descrizione = `${"Dettaglio della prestazione. ".repeat(12)}Esclusioni: nuova linea elettrica.`;
    const voce = { descrizione: "Posa", descrizione_estesa: descrizione, unita_misura: "mq", quantita: 1, prezzo_unitario: 100, importo: 100 };
    const dati = costruisciDatiEdile({
      modulo: MODULI_EDILI.bagni, template: {}, azienda: null, media: [],
      progetto: { code: "P1", tipo_intervento: null, cliente_nome: "Mario", cliente_cognome: "Rossi", cantiere_indirizzo: null, cantiere_citta: null, cantiere_cap: null, cantiere_provincia: null, immobile_tipo: null, immobile_superficie_mq: null, immobile_anno: null, immobile_piani: null, mostra_finanziamento: false },
      totali: { imponibileLordo: 200, imponibile: 200, scontoEur: 0, scontoPct: 0, iva: 0, ivaPct: 0, totale: 200, costoTot: 0, margineEur: null, marginePct: null, detrazionePct: 0, detrazioneEur: 0 },
      capitoli: [{ nome: "Lavori", subtotale: 200, voci: [{ ...voce, id: "a", fonte: STIMA }, { ...voce, id: "b", fonte: LISTINO }, { ...voce, id: "c", fonte: MANUALE }] }],
    });
    expect(dati.capitoli[0].voci.map(v => v.fonte)).toEqual([null, LISTINO, null]);
    expect(dati.capitoli[0].voci[0].dettaglio).toContain("Esclusioni: nuova linea elettrica.");
  });
});

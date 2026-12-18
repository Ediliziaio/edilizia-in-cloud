/**
 * Lettera h) del punto 3.2.1 (audit Sicurezza cantiere del 18/12/2026, criticità A1).
 * Prima: con il PSC collegato bastava spegnere «Il PSC chiede procedure» per avere un POS completo, e una
 * risposta di rito («utilizzare i DPI») passava. Ora il «no» vale solo con una conferma nominativa, datata e
 * legata alla revisione del PSC, e la risposta generica finisce in «Cosa manca». Vale per le sole bozze che
 * portano il segno `versione_risposta_psc`: i POS già approvati non cambiano.
 */
import { describe, expect, it } from "vitest";
import {
  confermaNessunaValida, lavorazioneVuota, normalizzaPos, posVuoto, puntiPscLetti, rispostaPscGenerica, vociMancanti,
  type PosContenuto,
} from "../../../supabase/functions/_shared/posModello";
import { costruisciHtmlPos } from "../../../supabase/functions/_shared/posHtml";
import type { RiferimentoPsc } from "../../../supabase/functions/_shared/posPsc";

const SHA = "a".repeat(64);
const documento = (revisione = "2"): RiferimentoPsc => ({
  archivio: "sicurezza_documenti", id: "11111111-1111-4111-8111-111111111111", company_id: "c", order_id: "o",
  titolo: "PSC condominio", file_name: "psc.pdf", file_path: "c/o/psc.pdf", data_documento: "2026-11-02", revisione, sha256: SHA,
});
const identita = (revisione = "2") => ({ id: documento().id, revisione, sha256: SHA });
const voci = (p: PosContenuto) => vociMancanti(p).filter((v) => v.sezione === "psc").map((v) => v.testo);

/** Bozza nuova con il PSC collegato e l'interruttore «chiede procedure» spento. */
function bozza(): PosContenuto {
  const p = posVuoto();
  p.versione_psc = 1;
  p.versione_risposta_psc = 1;
  p.procedure_psc = { psc_presente: true, richieste: false, voci: [], documento: documento() };
  return p;
}
const conPuntoLetto = (p: PosContenuto) => {
  p.lavorazioni = [{ ...lavorazioneVuota("l1"), titolo: "Posa serramenti", fonti_scheda: { psc: { ...identita(), estratti: [{ pagina: 47, testo: "Divieto di transito nel cortile durante i sollevamenti." }] } } }];
  return p;
};

describe("«il PSC non chiede procedure» è una dichiarazione con nome e data", () => {
  it("senza conferma il POS non è completo, e la voce porta al pulsante di conferma", () => {
    const m = vociMancanti(bozza()).filter((v) => v.sezione === "psc");
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ riferimento: "3.2.1 h)", campo: "psc-conferma" });
    expect(m[0].testo).toContain("Conferma con il tuo nome");
  });

  it("se nelle lavorazioni ci sono punti letti dal PSC, la voce dice quanti", () => {
    const p = conPuntoLetto(bozza());
    expect(puntiPscLetti(p)).toBe(1);
    expect(voci(p)[0]).toContain("1 punto collegato");
  });

  it("i punti di una revisione diversa da quella in uso non si contano", () => {
    const p = conPuntoLetto(bozza());
    p.procedure_psc.documento = documento("3");
    expect(puntiPscLetti(p)).toBe(0);
  });

  it("con la conferma sulla revisione in uso la voce sparisce", () => {
    const p = conPuntoLetto(bozza());
    p.procedure_psc.conferma_nessuna = { nome: "Mario Rossi", il: "2026-12-18", psc: identita() };
    expect(confermaNessunaValida(p)).toBe(true);
    expect(voci(p)).toEqual([]);
  });

  it("cambiata la revisione del PSC la conferma non vale più", () => {
    const p = bozza();
    p.procedure_psc.conferma_nessuna = { nome: "Mario Rossi", il: "2026-12-18", psc: identita() };
    p.procedure_psc.documento = documento("3");
    expect(confermaNessunaValida(p)).toBe(false);
    expect(voci(p)[0]).toContain("un'altra revisione");
  });

  it("una conferma senza nome o con una data che non esiste non vale e non si salva", () => {
    const p = bozza();
    p.procedure_psc.conferma_nessuna = { nome: "Mario Rossi", il: "2026-02-31", psc: identita() };
    expect(confermaNessunaValida(p)).toBe(false);
    const letto = normalizzaPos({ ...p, procedure_psc: { ...p.procedure_psc, conferma_nessuna: { nome: " ", il: "2026-12-18" } } });
    expect(letto.procedure_psc.conferma_nessuna).toBeUndefined();
  });

  it("la conferma e il segno della bozza sopravvivono a salvataggio e rilettura", () => {
    const p = bozza();
    p.procedure_psc.conferma_nessuna = { nome: "Mario Rossi", il: "2026-12-18", psc: identita() };
    const letto = normalizzaPos(JSON.parse(JSON.stringify(p)));
    expect(letto.versione_risposta_psc).toBe(1);
    expect(letto.procedure_psc.conferma_nessuna).toEqual(p.procedure_psc.conferma_nessuna);
  });

  it("un POS di prima (senza il segno) resta com'era: nessuna voce nuova", () => {
    const p = conPuntoLetto(bozza());
    delete p.versione_risposta_psc;
    expect(voci(p)).toEqual([]);
    p.procedure_psc.richieste = true;
    p.procedure_psc.voci = [{ procedura: "Divieto di transito nel cortile", indicazioni: "Utilizzare i DPI" }];
    expect(voci(p)).toEqual([]);
  });

  it("senza PSC non si chiede nessuna conferma", () => {
    const p = posVuoto();
    p.versione_risposta_psc = 1;
    expect(voci(p)).toEqual([]);
  });
});

describe("una risposta di rito non è una risposta", () => {
  it.each([
    "Utilizzare i DPI", "utilizzare i DPI previsti.", "Uso dei dispositivi di protezione individuale",
    "Rispettare le norme di sicurezza", "Attenersi al PSC", "Seguire le prescrizioni del piano",
    "Come da PSC", "vedi PSC", "Secondo normativa vigente", "Prestare la massima attenzione", "Massima attenzione",
  ])("«%s» è generica", (r) => expect(rispostaPscGenerica(r, "Divieto di transito nel cortile")).toBe(true));

  it.each([
    "Consegna vetri dopo le 10, a sollevamento finito; moviere al cancello del cortile",
    "Rispettare il divieto di transito: i vetri entrano dal passo carraio di via Roma con il capocantiere",
    "Utilizzare i DPI anticaduta di terza categoria con doppio cordino durante la posa dal ponteggio lato cortile",
    "Preposto Luca Bianchi sospende la posa al terzo piano durante i sollevamenti",
    "",
  ])("«%s» non è generica", (r) => expect(rispostaPscGenerica(r, "Divieto di transito nel cortile")).toBe(false));

  it("ricopiare la prescrizione non è rispondere", () => {
    expect(rispostaPscGenerica("Divieto di transito nel cortile.", "DIVIETO di transito nel cortile")).toBe(true);
  });

  it("la risposta generica finisce in «Cosa manca» sul campo della risposta; quella vera no", () => {
    const p = bozza();
    p.procedure_psc.richieste = true;
    p.procedure_psc.voci = [{ procedura: "Divieto di transito nel cortile durante i sollevamenti", indicazioni: "Utilizzare i DPI" }];
    const m = vociMancanti(p).filter((v) => v.sezione === "psc");
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ campo: "psc-0-i" });
    expect(m[0].testo).toContain("generica");
    p.procedure_psc.voci[0].indicazioni = "Consegna vetri dopo le 10, a sollevamento finito; moviere al cancello";
    expect(voci(p)).toEqual([]);
  });
});

describe("nel documento compare chi ha dichiarato il «no»", () => {
  const stampa = (p: PosContenuto) => costruisciHtmlPos({ contenuto: p, stato: "approvato", revisione: 0, revisioni: [] });

  it("con la conferma: nome, data e revisione del PSC", () => {
    const p = bozza();
    p.procedure_psc.conferma_nessuna = { nome: "Mario <Rossi>", il: "2026-12-18", psc: identita() };
    const html = stampa(p);
    expect(html).toContain("Dichiarazione di Mario &lt;Rossi&gt; del 18/12/2026");
    expect(html).toContain("riferita alla revisione 2 del PSC");
  });

  it("senza conferma (POS di prima) il documento resta quello di prima", () => {
    expect(stampa(bozza())).not.toContain("Dichiarazione di");
  });
});

import { describe, expect, it } from "vitest";
import {
  datiRstDalRilievo, differenzeRst, lavorazioniDalRilievo, lavorazioniDaProporre, leggiSopralluogoRst, percorsoNuovaRistrutturazione, type RilievoRst,
} from "@/lib/ristrutturazione/catenaSopralluogo";

const SOP = "11111111-1111-4111-8111-111111111111";
const area = (id: string, name: string, area_data: Record<string, unknown>, position = 0) => ({ id, name, area_data, position });
const el = (id: string, area_id: string, element_type: string, values: Record<string, unknown>, position = 0) => ({ id, area_id, element_type, element_label: null as string | null, values, position, quantity: 1 });
const rilievo = (o: { survey?: object; areas?: object[]; elements?: object[] } = {}) => ({
  survey: { id: SOP, header_data: {}, notes: null, ...o.survey }, areas: o.areas ?? [], elements: o.elements ?? [],
  template: { schema: {
    element_types: [
      { key: "pavimento", label: "Pavimento", sections: [{ fields: [{ key: "tipo_nuovo", type: "select", options: [{ value: "gres", label: "Gres" }] }] }] },
      { key: "porta_interna", label: "Porta interna", sections: [] }, { key: "verifica", label: "Verifica capitolato", sections: [] },
    ],
    output_mapping: { estimate_lines: { pavimento: { unit: "mq", description_template: "Pavimento {tipo_nuovo} {formato} - {area_name}" }, porta_interna: { unit: "pz", description_template: "Porta interna {tipologia}" } } },
  } },
}) as unknown as RilievoRst;

describe("indirizzo della pagina", () => {
  it("porta sopralluogo, cliente e opportunità, e rifiuta quello che non è un id", () => {
    const p = percorsoNuovaRistrutturazione({ id: SOP, contact_id: "c", opportunity_id: null });
    expect(p).toBe(`/azienda/ristrutturazione/nuovo?sopralluogo=${SOP}&contact_id=c`);
    expect(leggiSopralluogoRst(new URLSearchParams(p.split("?")[1]))).toBe(SOP);
    expect(leggiSopralluogoRst({ survey_id: "x" })).toBeNull();
    expect(leggiSopralluogoRst(null)).toBeNull();
  });
});

describe("dati dell'immobile", () => {
  it("somma le stanze e pesa l'altezza sui metri, in metri", () => {
    const d = datiRstDalRilievo(rilievo({ areas: [area("a", "Soggiorno", { mq: 30, altezza: 300 }), area("b", "Camera", { mq: "10,5", altezza: 270 }), area("c", "Balcone", { mq: 8 }), area("d", "Ripostiglio", { mq: 3, tipo_intervento_stanza: "abbattere" })] }));
    expect(d).toMatchObject({ immobile_superficie_mq: 40.5, numero_vani: 2, altezza_media_m: 2.92 });
  });
  it("con una stanza senza metri non scrive una somma più piccola della casa", () => {
    expect(datiRstDalRilievo(rilievo({ areas: [area("a", "Soggiorno", { mq: 30 }), area("b", "Camera", {})] })).immobile_superficie_mq).toBeNull();
  });
  it("la testata del rilievo vince sulle stanze; vincoli e note insieme", () => {
    const d = datiRstDalRilievo(rilievo({
      survey: { header_data: { tipo_intervento: "parziale", tipo_immobile: "villetta", mq_calpestabili: 95, altezza_media_soffitti: 280, anno_costruzione: 1972, n_piani: 2, vincoli: ["condominiale", "nessuno"] }, notes: "Scala stretta", address: "Via Roma", address_number: "3", city: "Torino" },
      areas: [area("a", "Soggiorno", { mq: 30 })],
    }));
    expect(d).toMatchObject({ tipo_intervento: "ristrutturazione_parziale", immobile_tipo: "villa", immobile_superficie_mq: 95, altezza_media_m: 2.8, immobile_anno: 1972, immobile_piani: 2,
      note: "Vincoli: condominiale (serve la delibera)\nScala stretta", cantiere_indirizzo: "Via Roma 3", cantiere_citta: "Torino" });
  });
  it("le differenze contano solo quello che il rilievo sa", () => {
    const d = datiRstDalRilievo(rilievo({ areas: [area("a", "Soggiorno", { mq: 30 })] }));
    expect(differenzeRst({ immobile_superficie_mq: 28, numero_vani: 1, altezza_media_m: 2.7 }, d)).toEqual([{ campo: "immobile_superficie_mq", nelPreventivo: 28, nelRilievo: 30 }]);
  });
});

describe("lavorazioni", () => {
  const righe = (elements: object[], dati: Record<string, unknown> = { mq: 12 }) =>
    lavorazioniDalRilievo(rilievo({ areas: [area("a", "Soggiorno", dati)], elements })).map((l) => [l.descrizione, l.unita_misura, l.quantita]);
  it("un pavimento da sostituire è rimozione più posa; da tenere non è niente", () => {
    expect(righe([el("e", "a", "pavimento", { azione: "sostituire", tipo_nuovo: "gres", formato: "60x60", battiscopa_nuovo: true })]))
      .toEqual([["Rimozione pavimento esistente", "mq", 12], ["Pavimento Gres 60x60", "mq", 12], ["Battiscopa", "ml", null]]);
    expect(righe([el("e", "a", "pavimento", { azione: "mantenere", mq: 12 })])).toEqual([]);
  });
  it("pareti: una voce per lavoro, metri vuoti se non rilevati, parete nuova in entrambe le forme salvate", () => {
    expect(righe([el("e", "a", "pareti", { azione: ["tinteggio", "rasatura"], nuova_parete: true, nuova_parete_mq: 6, nuova_parete_tipo: "cartongesso" })]))
      .toEqual([["Nuova parete in cartongesso", "mq", 6], ["Tinteggiatura pareti", "mq", null], ["Rasatura pareti", "mq", null]]);
    expect(righe([el("e", "a", "pareti", { mq_pareti: 40, azione: ["tinteggio"], nuova_parete: { value: true, nuova_parete_mq: 5 }, demolizione_richiesta: false })]))
      .toEqual([["Nuova parete", "mq", 5], ["Tinteggiatura pareti", "mq", 40]]);
  });
  it("controsoffitto una volta sola, impianti contati, elementi che il modello non prezza fuori", () => {
    expect(righe([
      el("s", "a", "soffitto", { azione: ["controsoffitto_nuovo", "tinteggio"], controsoffitto: true, controsoffitto_mq: 10 }),
      el("i", "a", "impianto_elettrico_stanza", { punti_luce_attuali: 9, punti_luce_nuovi: 2, prese_nuove: 5 }, 1),
      el("p", "a", "porta_interna", { tipologia: "battente" }, 2), el("v", "a", "verifica", { ok: true }, 3),
    ])).toEqual([["Controsoffitto nuovo", "mq", 10], ["Tinteggiatura soffitto", "mq", 12], ["Nuovo punto luce", "cad", 2], ["Nuova presa", "cad", 5], ["Porta interna battente", "cad", 1]]);
  });
  it("non ripropone quelle già viste o già nel computo della stessa stanza", () => {
    const tutte = lavorazioniDalRilievo(rilievo({ areas: [area("a", "Soggiorno", { mq: 12 }), area("b", "Camera", { mq: 9 }, 1)], elements: ["a", "b"].map((x) => el(`e${x}`, x, "soffitto", { azione: ["tinteggio"] })) }));
    expect(lavorazioniDaProporre(tutte, [{ ambiente: "soggiorno", descrizione: "Tinteggiatura soffitto" }], new Set()).map((l) => l.ambiente)).toEqual(["Camera"]);
    expect(lavorazioniDaProporre(tutte, [], new Set(tutte.map((l) => l.id)))).toEqual([]);
  });
});

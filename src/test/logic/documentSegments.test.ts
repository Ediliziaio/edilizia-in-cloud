import { describe, expect, it } from "vitest";
import { leggiSegmentazioneDocumento, MAX_SEGMENTI_DOCUMENTO, richiedeRevisioneSegmenti, valutaSegmentazioneDocumento } from "../../../shared/documenti/segmentazione";

const original = { storage_bucket: "documenti-smart", storage_path: "company/original.pdf", file_name: "Originale.pdf", sha256: "hash-originale", page_count: 4 };
const segmento = (start_page = 1, end_page = 4, extra: Record<string, unknown> = {}) => ({ start_page, end_page, doc_type: "ddt", confidence: .9, label: "DDT 10", ...extra });
function valuta(proposta: unknown, page_count: number | null = 4) {
  return valutaSegmentazioneDocumento({ proposta, originale: {...original, page_count}, tipiConsentiti: ["ddt", "fattura", "altro"], tipoClassificato: "ddt" });
}
const proposta = (segments: unknown[] = [segmento()], extra = {}) => ({ multiple_documents: false, uncertain: false, segments, ...extra });

describe("Segmenti PDF: confini e decisione umana", () => {
  it("accetta solo copertura esatta dello stesso documento", () => {
    expect(valuta(proposta())).toMatchObject({status: "single_document", requires_human_decision: false, issues: [], original, segments: [segmento()]});
  });
  it.each([
    [undefined, "segmentation_missing"],
    [null, "segmentation_invalid"],
    [proposta([], {}), "segment_count_invalid"],
    [proposta([segmento()], {uncertain: true}), "document_boundaries_uncertain"],
    [proposta([segmento()], {multiple_documents: true}), "segmentation_contradictory"],
    [proposta([segmento(1,2), segmento(3,4)]), "multiple_documents"],
    [proposta([segmento(1,3)]), "pages_unassigned"],
    [proposta([segmento(2,4)]), "pages_unassigned"],
    [proposta([segmento(1,3), segmento(3,4)]), "segments_overlap_or_unordered"],
    [proposta([segmento(3,4), segmento(1,2)]), "segments_overlap_or_unordered"],
    [proposta([segmento(1,4,{confidence:.84})]), "segment_low_confidence"],
    [proposta([segmento(1,4,{doc_type:"fattura"})]), "document_type_conflict"],
    [proposta(Array.from({length:MAX_SEGMENTI_DOCUMENTO+1}, () => segmento())), "segment_count_invalid"],
  ])("richiede revisione per proposta %j", (input, issue) => {
    const out = valuta(input);
    expect(out.requires_human_decision).toBe(true); expect(out.issues).toContain(issue);
    expect(out.automatic_merge_allowed).toBe(false); expect(out.original_preserved).toBe(true);
  });
  it.each([
    segmento(0,4), segmento(1,5), segmento(2,1), segmento(1.5,4), segmento(1,4.5),
    segmento(1,4,{confidence:".99"}), segmento(1,4,{confidence:Infinity}), segmento(1,4,{confidence:-1}),
    segmento(1,4,{doc_type:"hacker"}), segmento(1,4,{label:{evil:"payload"}}), null,
  ])("non espone segmenti fuori contratto %j", raw => {
    const out = valuta(proposta([raw]));
    expect(out.segments).toEqual([]); expect(out.issues).toContain("segment_invalid");
    expect(out.requires_human_decision).toBe(true);
  });
  it("non prende percorsi, pagine totali o azioni proposte dall'AI", () => {
    const out = valuta(proposta([segmento(1,4,{label:"x".repeat(300), storage_path:"other/attack", next_action:{kind:"autoflow"}})], {original:{page_count:4,storage_path:"other/attack"}}));
    expect(out.original).toEqual(original); expect(out.segments[0].label).toHaveLength(160);
    expect(JSON.stringify(out)).not.toContain("attack");
  });
  it("senza conteggio fisico attendibile non considera verificata la proposta AI", () => {
    expect(valuta(proposta(), null)).toMatchObject({requires_human_decision:true, issues:["page_count_unknown"]});
  });
  it("il contratto conserva il blocco alla riapertura e non equivale a uno split eseguito", () => {
    const result = valuta(proposta([segmento(1,2), segmento(3,4)]));
    const fields = JSON.parse(JSON.stringify({_document_segments:result}));
    expect(leggiSegmentazioneDocumento(fields)).toEqual(result);
    expect(richiedeRevisioneSegmenti(fields)).toBe(true);
    expect(richiedeRevisioneSegmenti({_document_segments:{requires_human_decision:true}})).toBe(true);
    expect(leggiSegmentazioneDocumento({_document_segments:{requires_human_decision:true}})).toBeNull();
    expect(richiedeRevisioneSegmenti(null)).toBe(false);
  });
  it("non passa alla UI oggetti al posto di etichette o segmenti null persistiti", () => {
    const originalResult = valuta(proposta());
    const fields = {_document_segments: {...originalResult, segments:[null, segmento(1,4,{label:{jsx:"no"}}), segmento()]}};
    const result = leggiSegmentazioneDocumento(fields)!;
    expect(result.segments).toEqual([segmento()]);
    expect(result.requires_human_decision).toBe(true);
    expect(richiedeRevisioneSegmenti(fields)).toBe(true);
    expect(result.issues).toContain("persisted_segmentation_invalid");
  });
  it.each([
    null, undefined, {version:2,requires_human_decision:false},
    {version:1,requires_human_decision:false,segments:[],issues:[]},
    {...valuta(proposta()),segments:"invalid"},
  ])("contratto presente ma invalido %j non autorizza il file intero", value => {
    expect(richiedeRevisioneSegmenti({_document_segments:value})).toBe(true);
  });
  it.each([
    [segmento(1,2),segmento(3,4)], [segmento(1,3),segmento(3,4)], [segmento(1,2)],
    [segmento(1,5)], [segmento(1,4,{doc_type:"hacker"})],
  ].map(segments => ({segments})))("ricontrolla i confini della cache nonostante i flag falsi %j", ({segments}) => {
    const fields = {_document_segments:{...valuta(proposta()),status:"single_document",requires_human_decision:false,segments}};
    expect(richiedeRevisioneSegmenti(fields)).toBe(true);
    expect(leggiSegmentazioneDocumento(fields)?.requires_human_decision).toBe(true);
  });
  it("ricontrolla il conflitto di tipo principale anche se la cache dichiara lettura singola valida", () => {
    const fields = {_document_segments:{...valuta(proposta()),classified_doc_type:"fattura",requires_human_decision:false}};
    expect(richiedeRevisioneSegmenti(fields)).toBe(true);
    expect(leggiSegmentazioneDocumento(fields)?.issues).toContain("document_type_conflict");
  });
});

import { describe, expect, it } from "vitest";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria, Proposta } from "../../../shared/planimetrie/modello.ts";
import { controlliTecniciInterventoEdilizio, creaInterventoEdilizio, firmaInterventoEdilizio, type FamigliaInterventoEdilizio } from "../../../shared/planimetrie/interventiEdilizi.ts";
import { controlloPrimaDellUso, esigiVerificaDocumento } from "../../../shared/planimetrie/verificaDocumento.ts";
import { aggiornaVoceStudio, applicaRiscontroStudio, firmaMisuraStudio, misuraStrutturaleBloccata } from "@/lib/planimetrie/completaVoceStudio";
import type { RigaStudio } from "@/lib/planimetrie/studioImmobiliare";

function scenario(famiglia: FamigliaInterventoEdilizio = "risanamento") {
  const doc = structuredClone(bilocale) as unknown as Planimetria;
  const livello = doc.livelli[0];
  const proposta: Proposta = { ...structuredClone(livello.fatto), id: "variante-test", nome: "Variante test" };
  const i = creaInterventoEdilizio(famiglia, "opera-test");
  i.condizioneEsistente = "Condizione da rilievo sintetico del test"; i.commessa = "commessa-test"; i.fase = "Fase test";
  i.geometrie = [{ tipo: "area", origine: "rilevata", fonte: "Rilievo sintetico del test", punti: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }] }];
  i.evidenze = [{ id: "foto-test", titolo: "Rilievo test", tipo: "foto", riferimento: "foto:rilievo-test" }];
  i.lavorazioni = i.lavorazioni.map(l => ({ ...l, ...(l.scelta === "opzionale" ? { motivazione: "Opzione da valutare con la committenza" } : {}) }));
  i.verifiche = i.verifiche.map(v => ({ ...v, scadenza: "2026-12-30" }));
  i.datiTecnici = famiglia === "strutture_locali" ? { intervento: "Intervento da progetto test", progetto: "Progetto del tecnico test", appoggi: "Riferimento progetto test", carichi: "Riferimento verifiche nel progetto test" } : { causaIpotesi: "Ipotesi test", causaConfermata: "Riscontro test", trattamento: "Trattamento documentato test" };
  i.riscontro = { tecnico: "Tecnico test", riferimento: "documento:riscontro-test", data: "2026-11-29", firma: firmaInterventoEdilizio(i, proposta) };
  proposta.interventiEdilizi = [i]; livello.proposte = [proposta];
  return { doc, proposta, i };
}
const sospesa: RigaStudio = { id: "opera-pt-opera-test:trattamento", livelloId: "pt", piano: "Piano terra", fase: "Risanamento", gruppo: "Comuni", descrizione: "Trattamento documentato", unita: "m²", quantita: null, quantitaIndicativa: 2, criterio: "Riscontro del tecnico sulla versione corrente mancante o da aggiornare", stimata: false, quantificazioneSospesa: true };

describe("guard finale delle nuove opere edilizie", () => {
  it.each(["pdf", "computo"] as const)("blocca %s se il riscontro del tecnico manca o non è più riferito al progetto", uso => {
    const { doc, proposta, i } = scenario();
    expect(controlloPrimaDellUso(doc, uso).ok).toBe(true);
    delete i.riscontro;
    const c = controlloPrimaDellUso(doc, uso);
    expect(c.ok).toBe(false);
    expect(c.correzioni).toContainEqual(expect.objectContaining({ livelloId: "pt", ambito: `progetto:${proposta.id}`, descrizione: expect.stringContaining("Riscontro del tecnico") }));
    expect(() => esigiVerificaDocumento(doc, uso)).toThrow(/Riscontro del tecnico/);
    i.riscontro = { tecnico: "Tecnico test", riferimento: "documento:test", data: "2026-11-29", firma: firmaInterventoEdilizio(i, proposta) };
    i.geometrie[0].punti[1].x += 25;
    expect(controlloPrimaDellUso(doc, uso).ok).toBe(false);
  });
  it("non estende il gate tecnico delle opere a render e vista 3D", () => {
    const { doc, i } = scenario(); delete i.riscontro;
    expect(controlloPrimaDellUso(doc, "pdf").ok).toBe(false);
    expect(controlloPrimaDellUso(doc, "3d").ok).toBe(true);
    expect(controlloPrimaDellUso(doc, "render").ok).toBe(true);
  });
  it("non richiede prezzi o verbali finali per un progetto con dati tecnici riscontrati", () => {
    const { doc, proposta, i } = scenario();
    expect(i.lavorazioni.every(l => !l.prezzo)).toBe(true);
    expect(i.verifiche.every(v => v.esito === "attesa")).toBe(true);
    expect(controlliTecniciInterventoEdilizio(i, proposta)).toEqual([]);
    expect(controlloPrimaDellUso(doc, "pdf").ok).toBe(true);
    expect(controlloPrimaDellUso(doc, "computo").ok).toBe(true);
  });
  it("mantiene quantità da progetto non ancora misurate fuori dai totali senza inventarle nel gate", () => {
    const { doc, proposta, i } = scenario("strutture_locali");
    expect(i.lavorazioni.every(l => !l.misura)).toBe(true);
    expect(controlliTecniciInterventoEdilizio(i, proposta)).toEqual([]);
    expect(controlloPrimaDellUso(doc, "computo").ok).toBe(true);
  });
  it("un riscontro di quantità non rimuove la sospensione tecnica della scheda", () => {
    const firma = firmaMisuraStudio(sospesa, "geometria-test");
    const misura = { quantita: 2, unita: sospesa.unita, motivo: "Rilievo test della superficie", firma };
    expect(misuraStrutturaleBloccata(sospesa)).toBe(true);
    expect(applicaRiscontroStudio(sospesa, misura, "geometria-test")).toBe(sospesa);
    const { doc, proposta } = scenario();
    expect(() => aggiornaVoceStudio(doc, proposta.id, "integrazione", sospesa, { misura: { quantita: 2, motivo: "Rilievo test" } })).toThrow(/scheda dell’intervento edilizio/);
    // Il prezzo documentato può essere conservato mentre si completa la scheda.
    const aggiornata = aggiornaVoceStudio(doc, proposta.id, "integrazione", sospesa, { prezzo: { importo: 10, unita: "m²", fonte: "Listino test", tariffa: "T.1", data: "2026-11-29" } });
    expect(aggiornata.livelli[0].proposte[0].prezziLavorazioni?.[sospesa.id]?.importo).toBe(10);
  });
  it("continua ad applicare i rilievi manuali ordinari quando il ciclo tecnico non è sospeso", () => {
    const ordinaria = { ...sospesa, quantificazioneSospesa: false, criterio: "Quantità da rilievo disponibile", quantita: 2 };
    const misura = { quantita: 3, unita: ordinaria.unita, motivo: "Rilievo test", firma: firmaMisuraStudio(ordinaria, "geometria-test") };
    expect(applicaRiscontroStudio(ordinaria, misura, "geometria-test")).toMatchObject({ quantita: 3, quantificazioneSospesa: false, misuraConfermata: misura });
  });
});

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Buffer } from "node:buffer";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import trilocale from "../../../shared/planimetrie/esempi/trilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import type { RigaStudio } from "@/lib/planimetrie/studioImmobiliare";
import { csvComputoPlanimetria, definizionePdfComputoPlanimetria, pdfComputoPlanimetria, preparaComputoPlanimetria, type ComputoPlanimetriaExport } from "@/lib/planimetrie/computoPlanimetriaExport";

beforeAll(() => vi.stubGlobal("Uint8Array", Object.getPrototypeOf(Buffer.prototype).constructor));
afterAll(() => vi.unstubAllGlobals());

function caso(): ComputoPlanimetriaExport {
  const doc = structuredClone(trilocale) as unknown as Planimetria;
  const livello = doc.livelli[0], proposta = livello.proposte[0];
  proposta.muri[0].id = "parete-tecnica-010";
  const c = preparaComputoPlanimetria(doc, { varianteId: proposta.id, versione: 7, includiPrezzi: true });
  const base: RigaStudio = {
    id: "riga-tecnica-001", livelloId: livello.id, piano: livello.nome, fase: "Finiture", gruppo: "Parti comuni",
    descrizione: "Intonaco della parete", unita: "m²", quantita: 2, stimata: false,
    criterio: "Superficie netta di parete-tecnica-010. Riscontro di 2 m² in sito.", riferimento: { tipo: "muro", id: proposta.muri[0].id },
    prezzo: { unita: "m²", importo: 10, fonte: "Offerta verificata", tariffa: "FIN.01", data: "2026-11-29" },
  };
  c.capitoli = [{ nome: "Finiture", righe: [base, { ...base, id: "riga-tecnica-002", descrizione: "Rivestimento da misurare", quantita: null, quantitaIndicativa: 8.8 },
    { ...base, id: "riga-tecnica-003", descrizione: "Finitura opzionale", quantita: 3, aParte: true }] }];
  Object.assign(c, { voci: 3, vociQuotate: 1, daMisurare: 1, daQuotare: 0, totale: 20, totaleOpzioni: 30, avvisi: [] });
  return c;
}

function testi(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(testi);
  if (!node || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([key, value]) => key === "text" && typeof value === "string" ? [value] : testi(value));
}

describe("computo PDF nativo leggibile e verificabile", () => {
  it("mantiene riferimenti originali nel CSV e nel registro, con nomi umani nel computo e nel capitolato", () => {
    const c = caso(), prima = csvComputoPlanimetria(c), def = definizionePdfComputoPlanimetria(c);
    const indice = def.content.findIndex(n => testi(n).includes("Appendice / Registro dei riferimenti"));
    const principale = testi(def.content.slice(0, indice)).join(" "), appendice = testi(def.content.slice(indice)).join(" ");
    expect(principale).toContain("Parete esterna 1");
    expect(principale).toContain("Superficie netta di Parete esterna 1. Riscontro di 2 m² in sito.");
    expect(principale).not.toMatch(/parete-tecnica-010|riga-tecnica-00/);
    expect(appendice).toContain("parete-tecnica-010");
    expect(appendice).toContain("riga-tecnica-002");
    expect(appendice).toContain(c.capitoli[0].righe[0].criterio);
    expect(csvComputoPlanimetria(c)).toBe(prima);
    expect(prima).toContain("parete-tecnica-010");
  });

  it("separa gli importi delle opzioni, conserva il prezzo con quantità ignota e nasconde i prezzi se esclusi", () => {
    const c = caso(), text = testi(definizionePdfComputoPlanimetria(c)).join(" ");
    expect(text).toContain("Importo delle voci valorizzate: 20,00");
    expect(text).toContain("Opzioni a parte: 30,00");
    expect(text).toContain("Da quantificare");
    expect(text).toContain("Lettura indicativa: 8,8 m²; esclusa dagli importi.");
    expect(text).toContain("Prezzo unitario: 10,00");
    expect(text).not.toContain("88,00");
    // La compatibilità include chiamanti che preparano da soli l'oggetto di esportazione.
    delete c.riferimentiStampa;
    c.includiPrezzi = false;
    const senzaPrezzi = testi(definizionePdfComputoPlanimetria(c)).join(" ");
    expect(senzaPrezzi).not.toMatch(/10,00|20,00|30,00|Offerta verificata|FIN\.01|2026-11-29|Importo lavori/);
    expect(senzaPrezzi).toContain("Da quantificare");
  });

  it("indica la bozza in ogni pagina con scala incerta, conserva il CSV e non rivela i prezzi esclusi", async () => {
    const doc = structuredClone(trilocale) as unknown as Planimetria;
    const livello = doc.livelli[0], proposta = livello.proposte[0];
    livello.riscontroScala = { stato: "da_verificare" };
    const scelte = { varianteId: proposta.id, versione: 2, includiPrezzi: false };
    const voce = preparaComputoPlanimetria(doc, scelte).capitoli.flatMap(cap => cap.righe)[0];
    proposta.prezziLavorazioni = { [voce.id]: { unita: voce.unita, importo: 9876.54, fonte: "Listino riservato", tariffa: "SEGRETO.99" } };
    expect(preparaComputoPlanimetria(doc, { ...scelte, includiPrezzi: true }).capitoli.flatMap(cap => cap.righe).some(r => r.prezzo?.tariffa === "SEGRETO.99")).toBe(true);
    const c = preparaComputoPlanimetria(doc, scelte);
    expect(c.preliminare).toBe(true);
    const csv = csvComputoPlanimetria(c);
    const manuale: ComputoPlanimetriaExport = { ...c };
    delete manuale.preliminare;
    expect(csvComputoPlanimetria(manuale)).toBe(csv);
    expect(testi(definizionePdfComputoPlanimetria(manuale).footer(1, 2))).not.toContain("BOZZA PRELIMINARE");
    expect(testi(definizionePdfComputoPlanimetria({ ...c, preliminare: false }).footer(1, 2))).not.toContain("BOZZA PRELIMINARE");
    const task = getDocument({ data: new Uint8Array(await pdfComputoPlanimetria(c)), useSystemFonts: true });
    try {
      const pdf = await task.promise;
      expect(pdf.numPages).toBeGreaterThan(1);
      for (let n = 1; n <= pdf.numPages; n++) {
        const content = await (await pdf.getPage(n)).getTextContent();
        const items = content.items.filter(item => "str" in item);
        const testo = items.map(item => item.str).join(" ");
        expect(testo).toContain("BOZZA PRELIMINARE");
        expect(testo).not.toMatch(/9876|9[. ]876|Listino riservato|SEGRETO\.99|Prezzo unitario|Importo lavori|€/);
        const bozza = items.find(item => item.str === "BOZZA PRELIMINARE")!;
        expect(bozza.transform[4]).toBeGreaterThanOrEqual(40);
        expect(bozza.transform[4] + bozza.width).toBeLessThanOrEqual(555.3);
      }
    } finally { await task.destroy(); }
  }, 20000);

  it("genera pagine A4 con testo entro i margini e conserva ogni voce nel PDF effettivo", async () => {
    const c = caso();
    const prima = c.capitoli[0].righe[0];
    c.capitoli[0].righe.push(...Array.from({ length: 18 }, (_, i) => ({ ...prima, id: `voce-lunga-${i}`, descrizione: `Lavorazione di verifica ${i + 1} - preparazione accurata del supporto e controllo della superficie prima della finitura` })));
    c.voci += 18;
    c.totale = 380;
    c.vociQuotate += 18;
    const dati = await pdfComputoPlanimetria(c);
    if (process.env.TEST_COMPUTO_PDF_PATH) {
      mkdirSync(dirname(process.env.TEST_COMPUTO_PDF_PATH), { recursive: true });
      writeFileSync(process.env.TEST_COMPUTO_PDF_PATH, dati);
    }
    const task = getDocument({ data: new Uint8Array(dati), useSystemFonts: true });
    try {
      const pdf = await task.promise, pagine: string[] = [];
      expect(pdf.numPages).toBeGreaterThan(4);
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        expect(page.view[2]).toBeCloseTo(595.28, 1);
        const content = await page.getTextContent();
        const items = content.items.filter(item => "str" in item).filter(item => item.str.trim());
        pagine.push(items.map(item => item.str).join(" "));
        expect(items[0]?.str).not.toMatch(/^Prezzo unitario:/);
        for (const item of items) {
          expect(item.transform[4], item.str).toBeGreaterThanOrEqual(39.5);
          expect(item.transform[4] + item.width, item.str).toBeLessThanOrEqual(556);
        }
      }
      const text = pagine.join(" ");
      expect(text).toContain("Capitolato e criteri di misura");
      expect(text).toContain("Appendice / Registro dei riferimenti");
      expect(text).toContain("Lavorazione di verifica 18");
      expect(text).toContain("voce-lunga-17");
      expect(text).toContain("FIN.01");
      expect(pagine.some(p => p.includes("Da quantificare") && p.includes("10,00"))).toBe(true);
    } finally {
      await task.destroy();
    }
  }, 20000);
});

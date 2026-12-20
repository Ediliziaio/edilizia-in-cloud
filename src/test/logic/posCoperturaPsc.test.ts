// @vitest-environment node
import { PDFDocument, StandardFonts, degrees, type PDFPage } from "pdf-lib";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { extractPdfWithCoverage } from "../../../supabase/functions/_shared/pdfExtraction";
import { preparaContestoAiPos, applicaFontiProposteAiPos } from "../../../supabase/functions/_shared/posAiContesto";
import { coperturaPsc, intervalliPagine, normalizzaCoperturaPsc } from "../../../supabase/functions/_shared/posCoperturaPsc";
import { normalizzaFontiSchedaPos } from "../../../supabase/functions/_shared/posFontiScheda";
import { conSegnoPagina, senzaSegnoPagina } from "../../../supabase/functions/_shared/posOcrStato";
import { estrattiOcrPsc, paginaOcrPsc, riepilogoOcrPsc } from "../../../supabase/functions/_shared/posOcrPsc";

vi.mock("../../../supabase/functions/_shared/modelloOcr.ts", () => ({ aiOcrComplete: vi.fn(() => { throw new Error("Nessuna chiamata a pagamento"); }) }));
vi.mock("../../../supabase/functions/_shared/posAiFonti.ts", () => ({ scaricaPscPerAnalisi: vi.fn(async () => new Uint8Array()), riferimentoPscCorrente: vi.fn() }));

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZeUAAAAASUVORK5CYII=";
const CARTIGLIO = "Tavola A - Percorsi e aree di cantiere - Rev. 2 - scala 1:200";
const fonte = { archivio: "sicurezza_documenti" as const, id: "psc", company_id: "a", order_id: "o", file_name: "PSC.pdf", file_path: "a/PSC.pdf",
  titolo: "PSC", data_documento: "", revisione: "02", sha256: "a".repeat(64) };

async function documento() {
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica);
  const scrivi = (p: PDFPage, righe: string[]) => righe.forEach((r, i) => p.drawText(r, { x: 40, y: 780 - i * 14, size: 9, font }));
  return { pdf, scrivi };
}
/** Piccola planimetria: edificio, vie oblique, percorso e simboli tondi. */
function disegna(p: PDFPage) {
  for (let i = 0; i < 24; i++) p.drawLine({ start: { x: 60 + i * 12, y: 200 }, end: { x: 90 + i * 12, y: 420 } });
  for (let i = 0; i < 12; i++) p.drawCircle({ x: 80 + i * 35, y: 500, size: 6 });
  for (let i = 0; i < 10; i++) p.drawRectangle({ x: 60 + i * 40, y: 560, width: 30, height: 50, borderWidth: 1 });
}
function tabella(p: PDFPage) {
  for (let r = 0; r < 25; r++) for (let c = 0; c < 5; c++) p.drawRectangle({ x: 40 + c * 100, y: 100 + r * 18, width: 100, height: 18, borderWidth: 0.5 });
}

describe("pagine con poco testo e molto disegno", () => {
  const ocr = vi.fn(async (_pagina: number) => ({ text: "Tavola B - Emergenze - scala 1:100", finishReason: "stop" }));
  const leggi = async (pdf: PDFDocument) => {
    const bytes = await pdf.save();
    return await extractPdfWithCoverage(new Uint8Array(bytes).buffer, { maxChars: 1_000_000, ocrPage: ocr });
  };
  beforeAll(() => { ocr.mockClear(); });

  it("S1: su 52 pagine segna solo la tavola a pagina 51, senza OCR", async () => {
    const { pdf, scrivi } = await documento();
    for (let n = 1; n <= 52; n++) {
      const p = pdf.addPage([595, 842]);
      if (n === 51) { scrivi(p, [CARTIGLIO]); disegna(p); continue; }
      if (n === 1) { scrivi(p, ["PIANO DI SICUREZZA E COORDINAMENTO", "Condominio Aurora"]); continue; }
      // Tabelle fitte di bordi, anche con pochissimo testo: non sono disegni.
      scrivi(p, n % 10 === 0 ? ["Fase - Impresa - Zona"] : Array.from({ length: 40 }, (_, i) => `${i + 1}. Testo generico di organizzazione del cantiere`));
      if (n % 5 === 0) tabella(p);
    }
    const r = await leggi(pdf);
    expect(r.pages.filter(p => p.daGuardare).map(p => p.page)).toEqual([51]);
    expect(r.pages[50]).toMatchObject({ method: "native", text: CARTIGLIO });
    expect(ocr).not.toHaveBeenCalled();
  });

  it("S6: scansione ruotata con la sola intestazione leggibile, un solo OCR come prima", async () => {
    const { pdf, scrivi } = await documento();
    const img = await pdf.embedPng(PIXEL);
    for (let n = 1; n <= 6; n++) {
      const p = pdf.addPage([595, 842]);
      if (n === 2) { p.drawImage(img, { x: 0, y: 0, width: 595, height: 842 }); p.setRotation(degrees(90)); }
      else scrivi(p, Array.from({ length: 20 }, () => "Prescrizioni generali di cantiere"));
    }
    const r = await leggi(pdf);
    expect(r.pages.filter(p => p.daGuardare).map(p => p.page)).toEqual([2]);
    expect(ocr.mock.calls.map(c => c[0])).toEqual([2]);
  });
});

describe("pagine analizzate e rimaste fuori", () => {
  it("un PSC di 60 pagine dice quali non sono entrate e lo conserva con la scheda", () => {
    const pagine = Array.from({ length: 60 }, (_, i) => ({ pagina: i + 1, testo: `Posa serramenti ${"x".repeat(2984)}` }));
    const contesto = preparaContestoAiPos({ fasi: [], ambito: "Posa serramenti", descrizione: "", computo: null, limitaAlPerimetro: true,
      psc: { riferimento: fonte, totale: 60, bianche: [60], pagine: pagine.slice(0, 36) } });
    expect(contesto.copertura).toEqual({ revisione: "02", totale: 60, usate: "1-6", parziali: "", escluse: "7-59" });
    const [l] = applicaFontiProposteAiPos([{ titolo: "Posa serramenti", descrizione: "Posa" }], "ai", contesto,
      { perimetroEsplicito: false, inSubappalto: false, subappaltatori: [] });
    expect(normalizzaFontiSchedaPos(JSON.parse(JSON.stringify(l.fonti_scheda)))?.copertura_psc).toEqual(contesto.copertura);
  });
  it("segnala le pagine entrate solo in parte", () => {
    const { copertura } = preparaContestoAiPos({ fasi: [], ambito: "", descrizione: "", computo: null, limitaAlPerimetro: false,
      psc: { riferimento: fonte, totale: 2, pagine: [{ pagina: 1, testo: "a".repeat(6000) }, { pagina: 2, testo: "b", tagliata: true }] } });
    expect(copertura).toMatchObject({ usate: "1-2", parziali: "1-2", escluse: "" });
  });
  it("scrive gli intervalli e scarta un elenco rovinato", () => {
    expect(intervalliPagine([5, 1, 2, 3, 9, 8])).toBe("1-3, 5, 8-9");
    const c = coperturaPsc({ revisione: "1", totale: 9, usate: [1, 3], parziali: [] });
    expect(normalizzaCoperturaPsc(c)).toEqual(c);
    expect(normalizzaCoperturaPsc({ ...c, escluse: "4-" })).toBeUndefined();
    expect(normalizzaFontiSchedaPos({ quesiti: [{ domanda: "Dove?" }] })).toEqual({ quesiti: [{ domanda: "Dove?", risposta: "" }] });
  });
});

describe("archivio della lettura", () => {
  type Riga = { pagina: number; metodo: string; testo: string };
  const archivio = (righe: Riga[]) => ({
    from(tabella: string) {
      let sel = righe, singola = false;
      const q = {
        select: () => q, order: () => q,
        eq: (c: string, v: unknown) => { if (c === "pagina" || c === "metodo") sel = sel.filter(r => r[c] === v); return q; },
        in: (_: string, v: string[]) => { sel = sel.filter(r => v.includes(r.metodo)); return q; },
        like: (_: string, v: string) => { sel = sel.filter(r => r.testo.startsWith(v.slice(0, -1))); return q; },
        not: (_: string, __: string, v: string) => { sel = sel.filter(r => !r.testo.startsWith(v.slice(0, -1))); return q; },
        maybeSingle: () => { singola = true; return q; },
        then: (ok: (r: unknown) => void) => ok(tabella === "pos_ocr_letture" ? { data: { id: "l", stato: "pronta", pagine_totali: righe.length } }
          : { data: singola ? sel[0] ?? null : sel, count: sel.length }),
      };
      return q;
    },
    rpc: async (nome: string) => ({ data: nome === "pos_ocr_estratti" ? righe.filter(r => r.metodo === "native")
      : { id: "l", stato: "pronta", totale: righe.length, esaminate: righe.length, letto: 2, bianche: 1, illeggibili: [] as number[], errore: null as string | null } }),
  });
  it("conta a parte le tavole, pulisce il testo e passa pagine totali e bianche", async () => {
    const db = archivio([{ pagina: 1, metodo: "native", testo: conSegnoPagina("Prescrizioni", false) },
      { pagina: 2, metodo: "native", testo: conSegnoPagina(CARTIGLIO, true) }, { pagina: 3, metodo: "blank", testo: "" }]);
    expect(await riepilogoOcrPsc(db, fonte)).toMatchObject({ letto: 1, da_guardare: [2], disegni_controllati: true });
    expect(await paginaOcrPsc(db, fonte, 2)).toEqual({ pagina: 2, metodo: "native", testo: CARTIGLIO, da_guardare: true });
    const r = await estrattiOcrPsc(db, fonte, "posa");
    expect(r?.fonte).toMatchObject({ totale: 3, bianche: [3], daArchivio: true, pagine: [{ pagina: 1, testo: "Prescrizioni" }, { pagina: 2, testo: CARTIGLIO }] });
    expect(r?.avviso).toContain("Disegni da guardare sull’originale: pagine 2.");
  });
  it("apre le letture salvate prima del controllo, senza dichiararle controllate", async () => {
    const db = archivio([{ pagina: 1, metodo: "native", testo: "Prescrizioni" }, { pagina: 2, metodo: "ocr", testo: "Emergenze" }]);
    expect(await riepilogoOcrPsc(db, fonte)).toMatchObject({ letto: 2, da_guardare: [], disegni_controllati: false });
    expect(await paginaOcrPsc(db, fonte, 1)).toEqual({ pagina: 1, metodo: "native", testo: "Prescrizioni" });
    expect(senzaSegnoPagina("Prescrizioni")).toEqual({ testo: "Prescrizioni", daGuardare: false });
  });
});

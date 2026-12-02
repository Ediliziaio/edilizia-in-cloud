import { describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { disegnaConPdfmake } from "../../lib/sicurezza/posPdfMotore";
import { esempioPdfPos } from "../fixtures/posEsempioPdf";
import { costruisciHtmlPos } from "../../../supabase/functions/_shared/posHtml";
import { layoutPdfPos } from "../../../supabase/functions/_shared/posPdfLayout";

type Nodo = Record<string, unknown> & { table?: { body?: unknown; dontBreakRows?: boolean; keepWithHeaderRows?: number; headerRows?: number; widths?: unknown[]; heights?: unknown }; unbreakable?: boolean };
const nodi = (v: unknown): Nodo[] => Array.isArray(v) ? v.flatMap(nodi)
  : v && typeof v === "object" ? [v as Nodo, ...Object.values(v).flatMap(nodi)] : [];

async function pdfLetto(html: string) {
  const bytes = await disegnaConPdfmake({ html, codice: "TEST-POS-2026", revisione: 0, emessoIl: "2026-12-02T12:00:00Z", anteprima: true });
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
  const doc = await task.promise;
  try {
    const pagine: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const pagina = await doc.getPage(i);
      const elementi = (await pagina.getTextContent()).items;
      for (const e of elementi) if ("str" in e && e.str.startsWith("Misura sintetica")) {
        expect(e.transform[5]).toBeGreaterThan(50);
        expect(e.transform[5]).toBeLessThan(790);
      }
      pagine.push(elementi.map(v => "str" in v ? v.str : "").join(" "));
    }
    return pagine;
  } finally { await task.destroy(); }
}

describe("PDF POS: righe più alte di una pagina", () => {
  it("conserva tutte le 150 misure, i contenuti successivi e le intestazioni nel PDF reale", async () => {
    const dati = esempioPdfPos(true);
    const html = costruisciHtmlPos({ ...dati, stato: "bozza" });
    const definizione = layoutPdfPos(html, "TEST-POS-2026", 0, "2026-12-02T12:00:00Z", true).definizione;
    const lunga = nodi(definizione).find(n => n.table && JSON.stringify(n.table.body).includes("FINE-RIGA-LUNGA-150"));
    expect(lunga?.table.dontBreakRows).toBe(false);
    expect(lunga?.table.keepWithHeaderRows).toBeUndefined();
    const pagine = await pdfLetto(html);
    const testo = pagine.join(" ");
    for (let i = 1; i <= 150; i++) expect(testo).toContain(`Misura sintetica ${i}:`);
    expect(testo).toContain("FINE-RIGA-LUNGA-150");
    expect(testo).toContain("Scheda sintetica.pdf");
    expect(testo).toContain("11. Firme");
    const pagineMisure = pagine.filter(p => p.includes("Misura sintetica"));
    expect(pagineMisure.length).toBeGreaterThan(2);
    for (const p of pagineMisure) {
      expect(p).toContain("ESEMPIO SINTETICO");
      expect(p).toContain("Pagina");
    }
  }, 60_000);

  it("spezza anche la PRIMA riga di dati dopo un'intestazione, senza vincolarla al gruppo header", async () => {
    const dati = esempioPdfPos();
    const righe = Array.from({ length: 95 }, (_, i) => `FONTEX${String(i + 1).padStart(3, "0")}`).join("\n");
    dati.contenuto.formazione[0].attestati = `${righe}\nFINE0095`;
    const html = costruisciHtmlPos({ ...dati, stato: "bozza" });
    const pagine = await pdfLetto(html);
    const testo = pagine.join(" ");
    const pagineFonti = pagine.filter(p => p.includes("FONTEX"));
    expect(pagineFonti.length).toBeGreaterThan(1);
    for (const pagina of pagineFonti) expect(pagina).toContain("Lavoratori impegnati in cantiere");
    for (let i = 1; i <= 95; i++) expect(testo).toContain(`FONTEX${String(i).padStart(3, "0")}`);
    expect(testo).toContain("FINE0095");
    expect(testo).toContain("Marco Operaio");
  }, 60_000);

  it("un'intestazione di lavorazione oltre pagina continua senza diventare un header indivisibile", async () => {
    const dati = esempioPdfPos();
    const titolo = Array.from({ length: 250 }, (_, i) => `TITOLO${String(i + 1).padStart(3, "0")}`).join("\n") + "\nFINETITOLO250";
    dati.contenuto.lavorazioni[0].titolo = titolo;
    const html = costruisciHtmlPos({ ...dati, stato: "bozza" });
    const definizione = layoutPdfPos(html, "TEST", 0, "2026-12-02T12:00:00Z", true).definizione;
    const tabella = nodi(definizione).find(n => n.table && JSON.stringify(n.table.body).includes("FINETITOLO250"));
    expect(tabella?.table.headerRows).toBe(0);
    expect(tabella?.table.dontBreakRows).toBe(false);
    const testo = (await pdfLetto(html)).join(" ");
    for (let i = 1; i <= 250; i++) expect(testo).toContain(`TITOLO${String(i).padStart(3, "0")}`);
    expect(testo).toContain("FINETITOLO250");
    expect(testo).toContain("Parapetti sul ponteggio");
    expect(testo).toContain("11. Firme");
  }, 60_000);

  it("un nominativo firma molto lungo non fa scomparire il riquadro firme", async () => {
    const dati = esempioPdfPos();
    dati.contenuto.impresa.datore_lavoro = Array.from({ length: 100 }, (_, i) => `FIRMATARIO${String(i + 1).padStart(3, "0")}`).join("\n") + "\nFINEFIRMA100";
    const html = costruisciHtmlPos({ ...dati, stato: "bozza" });
    const testo = (await pdfLetto(html)).join(" ");
    // The person is intentionally repeated in company data and signature: both
    // must survive; no approval or signature is created by this rendering test.
    expect(testo.match(/FINEFIRMA100/g)?.length).toBe(2);
    expect(testo).toContain("Il datore di lavoro dell'impresa");
    expect(testo).toContain("11. Firme");
    expect(testo).toContain("Il CSE, se presente");
  }, 60_000);

  it("non perde intestazione e prima riga che eccedono la pagina soltanto quando sommate", async () => {
    const dati = esempioPdfPos();
    dati.contenuto.lavorazioni[0].titolo = `HEADERBEGIN ${"W".repeat(1900)} HEADEREND`;
    dati.contenuto.lavorazioni[0].descrizione = `DATABEGIN ${"W".repeat(1450)} DATAEND`;
    const html = costruisciHtmlPos({ ...dati, stato: "bozza" });
    const definizione = layoutPdfPos(html, "TEST", 0, "2026-12-02T12:00:00Z", true).definizione;
    const tabella = nodi(definizione).find(n => n.table && JSON.stringify(n.table.body).includes("HEADERBEGIN"));
    expect(tabella?.table.dontBreakRows).toBe(false);
    expect(tabella?.table.keepWithHeaderRows).toBeUndefined();
    const testo = (await pdfLetto(html)).join(" ").replace(/\s/g, "");
    for (const marker of ["HEADERBEGIN", "HEADEREND", "DATABEGIN", "DATAEND", "11.Firme"]) expect(testo).toContain(marker);
  }, 60_000);

  it("conserva il riquadro firme anche quando è la somma di nominativi lunghi a superare una pagina", async () => {
    const dati = esempioPdfPos();
    dati.contenuto.impresa.datore_lavoro = `DATOREFIRST ${"W".repeat(1000)} DATORELAST`;
    dati.contenuto.rls.nominativo = `RLSFIRST ${"W".repeat(1000)} RLSLAST`;
    dati.contenuto.impresa.subappalto_a = `AFFIDFIRST ${"W".repeat(1000)} AFFIDLAST`;
    const html = costruisciHtmlPos({ ...dati, stato: "bozza" });
    const testo = (await pdfLetto(html)).join(" ").replace(/\s/g, "");
    for (const marker of ["DATORELAST", "RLSLAST", "AFFIDLAST"]) expect(testo.split(marker).length - 1).toBe(2);
    expect(testo).toContain("11.Firme");
    expect(testo).toContain("IlCSE,sepresente");
  }, 60_000);

  it("mantiene intere le righe ordinarie e i riquadri firma", () => {
    const html = costruisciHtmlPos(esempioPdfPos());
    const definizione = layoutPdfPos(html, "TEST", 0, "2026-12-02T12:00:00Z").definizione;
    const tabelle = nodi(definizione).filter(n => n.table && n.table.widths?.length > 1);
    expect(tabelle.every(n => n.table.dontBreakRows === true)).toBe(true);
    expect(tabelle.some(n => n.unbreakable === true && typeof n.table.heights === "function")).toBe(true);
  });
  it("conserva una descrizione integrale di fonte su più pagine fino alla precisazione finale", async () => {
    const dati = esempioPdfPos();
    const righe = Array.from({ length: 130 }, (_, i) => `FONTEINTEGRALE${String(i + 1).padStart(3, "0")}: precisazione documentale della riga del computo.`).join("\n");
    dati.contenuto.lavorazioni[0].fonti_scheda = { computo: { id: "computo-test", titolo: "Computo sintetico con fonte lunga", voci: [{ id: "riga-lunga", codice: "TEST.LUNGA", titolo: righe.slice(0, 320), descrizione_integrale: righe + "\nFINEFONTE130: sola zona Nord.", capitolo: "Nord", quantita: 25.75, unita: "mq" }] } };
    const pagine = await pdfLetto(costruisciHtmlPos({ ...dati, stato: "bozza" }));
    const testo = pagine.join(" ");
    for (let i = 1; i <= 130; i++) expect(testo).toContain(`FONTEINTEGRALE${String(i).padStart(3, "0")}`);
    expect(testo).toContain("FINEFONTE130"); expect(testo).toContain("sola zona Nord");
    expect(testo).toContain("TEST.LUNGA"); expect(testo).toContain("11. Firme");
    expect(pagine.filter(p => p.includes("FONTEINTEGRALE")).length).toBeGreaterThan(1);
  }, 60_000);

});

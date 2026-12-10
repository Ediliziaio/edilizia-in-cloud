import { describe, expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { costruisciHtmlPos } from "../../../supabase/functions/_shared/posHtml";
import { generaDocxBozzaPos, nomeDocxBozzaPos } from "@/lib/sicurezza/posDocx";
import { esempioPdfPos } from "../fixtures/posEsempioPdf";

const leggi = (bytes: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v)]));
const documento = (xml: string) => new DOMParser().parseFromString(xml, "application/xml");
describe("POS Word nativo", () => {
  it("genera un vero pacchetto OOXML, con relazioni interne risolte e XML valido", () => {
    const files = leggi(generaDocxBozzaPos(esempioPdfPos()));
    expect(files["[Content_Types].xml"]).toContain("document.main+xml");
    for (const [nome, s] of Object.entries(files)) {
      expect(documento(s).querySelector("parsererror"), nome).toBeNull();
      expect(s, nome).not.toContain('TargetMode="External"');
    }
    const rels = documento(files["word/_rels/document.xml.rels"]);
    for (const r of rels.querySelectorAll("Relationship")) expect(files[`word/${r.getAttribute("Target")}`]).toBeTruthy();
    expect(Object.keys(files).some(n => /macro|vba|media|embedding/i.test(n))).toBe(false);
  });
  it("riporta tutte le sezioni, tabelle native e il testo lungo fino all'ultima riga", () => {
    const dati = esempioPdfPos(true);
    const files = leggi(generaDocxBozzaPos(dati));
    const doc = documento(files["word/document.xml"]);
    const html = new DOMParser().parseFromString(costruisciHtmlPos({ ...dati, stato: "bozza" }), "text/html");
    const testo = [...doc.querySelectorAll("t")].map(n => n.textContent).join(" ");
    expect(doc.getElementsByTagNameNS("*", "tbl").length).toBeGreaterThan(15);
    for (const h of html.querySelectorAll("h2")) expect(testo).toContain(h.textContent!.trim());
    expect(testo).toContain("FINE-RIGA-LUNGA-150");
    expect(testo).toContain("Ștefan Țurcan · Łukasz Żółć · Αλέξανδρος · Кирилл");
    expect(testo).toContain("Scheda sintetica.pdf");
    expect(files["word/document.xml"]).toContain("w:gridSpan");
    expect(files["word/document.xml"]).toContain("w:tblHeader");
    expect(files["word/styles.xml"]).toContain("w:outlineLvl");
    const compatta = (s: string) => s.replace(/\s+/g, " ").trim();
    const testoCompatto = compatta(testo);
    for (const cella of html.querySelectorAll("td, th")) {
      const copia = cella.cloneNode(true) as Element;
      copia.querySelectorAll("br").forEach(br => br.replaceWith(" "));
      const valore = compatta(copia.textContent ?? "");
      if (valore) expect(testoCompatto).toContain(valore);
    }
    for (const griglia of doc.getElementsByTagNameNS("*", "tblGrid")) {
      const larghezze = [...griglia.children].map(c => Number(c.getAttribute("w:w")));
      expect(larghezze.reduce((a, b) => a + b, 0)).toBe(9638);
    }
  });
  it("esporta sempre una bozza e non trasferisce approvazione, QR o firma della fonte", () => {
    const dati = { ...esempioPdfPos(), urlVerifica: "https://esempio.invalid/firma/riservata" };
    const files = leggi(generaDocxBozzaPos(dati));
    const all = Object.values(files).join(" ");
    expect(all).toContain("COPIA WORD MODIFICABILE");
    expect(all).toContain("non vale come POS approvato");
    expect(all).not.toContain("APPROVATORE SINTETICO");
    expect(all).not.toContain("esempio.invalid/firma");
    expect(all).not.toContain("Approvato nell&apos;app");
  });
  it("non esegue richieste remote o AI, non modifica la fonte e tratta markup e controlli come testo", () => {
    const rete = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Rete bloccata"));
    try {
      const dati = esempioPdfPos();
      dati.contenuto.opera.descrizione_attivita = '<script>alert("X")</script> & Documento\u0001';
      const prima = JSON.stringify(dati);
      const files = leggi(generaDocxBozzaPos(dati));
      const doc = documento(files["word/document.xml"]);
      expect(doc.querySelector("parsererror")).toBeNull();
      expect(doc.documentElement.textContent).toContain('<script>alert("X")</script> & Documento');
      expect(files["word/document.xml"]).not.toContain("\u0001");
      expect(JSON.stringify(dati)).toBe(prima);
      expect(rete).not.toHaveBeenCalled();
    } finally { rete.mockRestore(); }
  });
  it("limita il nome file ed elimina separatori e caratteri di percorso", () => {
    expect(nomeDocxBozzaPos("../../Cantiere / Milano: uno")).toBe("POS--Cantiere-Milano-uno-bozza.docx");
    expect(nomeDocxBozzaPos()).toBe("POS-cantiere-bozza.docx");
    expect(nomeDocxBozzaPos("a".repeat(500)).length).toBeLessThan(130);
  });
});

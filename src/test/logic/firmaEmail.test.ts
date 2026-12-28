// 28/12/2026: la firma scritta nel profilo non entrava nelle email scritte dalla Posta e dalle Conversazioni.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { conFirma, htmlFirma, formatoFirma, larghezzaLogo, logoNellaFirma, logoPerFirma, pulisciFirma, senzaFirma } from "@/lib/email/firma";

const testo = "Mario Rossi\nUfficio tecnico";
const firma = { signature_text: testo, signature_html: htmlFirma(testo) };
const quante = (dove: string, cosa: string) => dove.split(cosa).length - 1;

describe("firma in fondo alle email", () => {
  it("si aggiunge a testo e html", () => {
    const e = conFirma({ html: "<p>Ciao</p>", text: "Ciao" }, firma);
    expect(e.text).toBe(`Ciao\n\n-- \n${testo}`);
    expect(e.html).toMatch(/^<p>Ciao<\/p>.*Mario Rossi/);
  });
  it("in una risposta sta sopra il messaggio originale", () => {
    const o = "----- Messaggio originale -----";
    const e = conFirma({ html: `<p>Va bene</p><p>${o}</p><p>&gt; Mario Rossi</p>`, text: `Va bene\n\n${o}\n> ${testo.replace("\n", "\n> ")}` }, firma);
    expect(e.text.indexOf("-- \nMario")).toBeLessThan(e.text.indexOf(o));
    expect(e.html.indexOf("data-firma-casella")).toBeGreaterThan(e.html.indexOf("Va bene"));
    expect(e.html.indexOf("data-firma-casella")).toBeLessThan(e.html.indexOf(o));
    expect(e.html).toContain(`<p>${o}</p>`);
  });
  it("riprovando non raddoppia, nemmeno se l'editor ha tolto il segno", () => {
    const una = conFirma({ html: "<p>Ciao</p>", text: "Ciao" }, firma);
    expect(conFirma(una, firma)).toEqual(una);
    const ripulita = { ...una, html: una.html.replace(' data-firma-casella="1"', "") };
    expect(quante(conFirma(ripulita, firma).html, "Mario Rossi")).toBe(1);
  });
  it("senza firma il messaggio resta com'è", () => {
    const corpo = { html: "<p>Ciao</p>", text: "Ciao" };
    expect(conFirma(corpo, { signature_text: null, signature_html: null })).toBe(corpo);
    expect(conFirma(corpo, undefined)).toBe(corpo);
  });
  it("toglie i segni di Outlook anche dalle firme già salvate", () => {
    expect(pulisciFirma("Geom. Rossi\n¬¬Impresa srl\n   \n\n\nTel")).toBe("Geom. Rossi\nImpresa srl\n\nTel");
    const e = conFirma({ html: "<p>Ciao</p>", text: "Ciao" }, { signature_text: "¬¬Impresa", signature_html: "<p>¬¬Impresa</p>" });
    expect(e.html + e.text).not.toContain("¬");
  });
  it("il logo entra solo se chi riceve può vederlo", () => {
    expect(logoPerFirma("https://esempio.it/logo.png")).toBe("https://esempio.it/logo.png");
    expect(logoPerFirma("https://esempio.it/object/sign/logo.png?token=abc")).toBeNull();
    expect(logoPerFirma("data:image/png;base64,AAAA")).toBeNull();
    expect(logoNellaFirma(htmlFirma("A & B", "https://esempio.it/l.png?a=1&b=2"))).toBe("https://esempio.it/l.png?a=1&b=2");
    expect(htmlFirma("<script>")).not.toContain("<script>");
  });
  it("impagina: nome in evidenza, recapiti cliccabili, avviso di riservatezza in piccolo", () => {
    const h = htmlFirma("Cordiali saluti\nGeom. Rossi\nmario@esempio.it\nwww.esempio.it\n____________\nNOTICE\nRiservato")!;
    expect(h).toMatch(/font-weight:bold[^>]*>Geom\. Rossi/);
    expect(h).toContain('href="mailto:mario@esempio.it"');
    expect(h).toContain('href="https://www.esempio.it"');
    expect(h).toMatch(/font-size:11px[^>]*>NOTICE<br\/>Riservato/);
    expect(h).not.toContain("____");
  });
  it("tolta da chi scrive, il server non la rimette e il segno non esce", () => {
    expect(conFirma(senzaFirma({ html: "<p>Ciao</p>", text: "Ciao" }), firma)).toEqual({ html: "<p>Ciao</p>", text: "Ciao" });
  });
  it("le email automatiche, solo html, la ricevono dentro il corpo e una volta sola", () => {
    const e = conFirma({ html: "<html><body><p>Ciao</p></body></html>", text: null as string | null }, firma);
    expect(e.html).toMatch(/Mario Rossi.*<\/body><\/html>$/);
    expect(e.text).toBeNull();
    expect(conFirma({ html: "<p>Ciao</p><p>Mario Rossi</p><p>Ufficio tecnico</p>", text: null as string | null }, firma).html).not.toContain("data-firma-casella");
  });
  it("chi spedisce la aggiunge a ogni email", () => {
    const f = readFileSync("supabase/functions/email-send/index.ts", "utf8");
    expect(f).toContain("signature_text, signature_html");
    expect(f).toMatch(/conFirma\(\{ html: outbox\.body_html, text: outbox\.body_text \}, connRow\)/);
  });
  it("un logo largo sta sopra, e ci resta anche nell'email", () => {
    const salvata = htmlFirma("Rossi", "https://esempio.it/l.png", larghezzaLogo(1000, 160));
    expect(salvata).toContain('width="240"');
    const { html } = conFirma({ html: "<p>Ciao</p>", text: "Ciao" }, { signature_text: "Rossi", signature_html: salvata });
    expect(html).toMatch(/width="240".*<\/tr><tr>.*Rossi/);
    expect(htmlFirma("Rossi", "https://esempio.it/l.png", larghezzaLogo(300, 300))).not.toContain("</tr><tr>");
  });
  it("formato classico: persona, riga, ragione sociale in grassetto, marchi, avviso; e resta quello scelto", () => {
    const testo = "Cordiali saluti\n\nMaria Bianchi\nUfficio segreteria\n__________\nImpresa Esempio s.r.l.\n\nNOTICE\nRiservato";
    const salvata = htmlFirma(testo, "https://esempio.it/marchi.png", 240, "classica");
    expect(formatoFirma(salvata)).toBe("classica");
    const { html } = conFirma({ html: "<p>Ciao</p>", text: "Ciao" }, { signature_text: testo, signature_html: salvata });
    expect(html).toMatch(/Cordiali saluti.*Maria Bianchi.*Ufficio segreteria.*border-bottom:1px solid.*font-weight:bold">Impresa Esempio s\.r\.l\..*marchi\.png.*NOTICE/);
  });
  it("ogni formato tiene tutti i dati", () => {
    for (const formato of ["moderna", "classica", "essenziale", "compatta"] as const) {
      const h = htmlFirma("Mario Rossi\nGeometra\nRossi S.r.l.\nTel. 02 1\n-----\nAvviso", "https://esempio.it/l.png", 110, formato)!;
      for (const pezzo of ["Mario Rossi", "Geometra", "Rossi S.r.l.", "Tel. 02 1", "Avviso", "l.png"]) expect(h).toContain(pezzo);
    }
  });
});

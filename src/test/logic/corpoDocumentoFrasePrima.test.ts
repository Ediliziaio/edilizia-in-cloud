/**
 * 29/11/2026 — La frase sugli allegati in più va PRIMA della chiusura.
 * Concatenata in coda al corpo finiva dopo «Cordiali saluti», e l'email chiedeva
 * di compilare un foglio a firma già messa.
 */
import { expect, it } from "vitest";
import { corpoDocumento, type AziendaDocumento, type DocumentoOperativo } from "@/lib/documentiOperativi/modello";

const azienda = { name: "Noi Srl" } as AziendaDocumento;
const documento: DocumentoOperativo = {
  tipo: "richiesta", riguardaLavori: true, numero: "SUB-ABC", data: "2026-11-29",
  destinatario: { nome: "Impresa Alfa" }, righe: [],
};

it("mette la frase prima del riscontro e della firma, e non la aggiunge se non c’è", () => {
  const corpo = corpoDocumento(documento, azienda, true, "In allegato trovate anche il foglio Excel da compilare.");
  expect(corpo.indexOf("foglio Excel")).toBeGreaterThan(0);
  expect(corpo.indexOf("foglio Excel")).toBeLessThan(corpo.indexOf("cortese riscontro"));
  expect(corpo.indexOf("foglio Excel")).toBeLessThan(corpo.indexOf("Cordiali saluti"));
  expect(corpoDocumento(documento, azienda, true)).not.toContain("<p></p>");
  expect(corpoDocumento(documento, azienda, true, "   ")).toBe(corpoDocumento(documento, azienda, true));
});

it("non lascia passare HTML dalla frase: è testo, non markup", () => {
  expect(corpoDocumento(documento, azienda, true, "<script>x</script>")).not.toContain("<script>");
});

it("il link per rispondere online si legge per intero, prima della frase sugli allegati", () => {
  const url = "https://app.example.invalid/preventivo-ditta/abc?x=1&y=\"2";
  const corpo = corpoDocumento(documento, azienda, true, "Anche il foglio Excel.", { frase: "Rispondete qui:", url });
  expect(corpo).toContain('<a href="https://app.example.invalid/preventivo-ditta/abc?x=1&amp;y=&quot;2">');
  expect(corpo.indexOf("Rispondete qui:")).toBeLessThan(corpo.indexOf("foglio Excel"));
  expect(corpoDocumento(documento, azienda, true, null, null)).not.toContain("<a ");
});

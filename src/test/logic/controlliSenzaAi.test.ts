// @vitest-environment node
import { jsPDF } from "jspdf";
import { expect, it } from "vitest";
import { codiceFiscaleErrato, codiceFiscaleValido, numeriNelTesto, testoPerControllo, valoriAssenti } from "../../../supabase/functions/_shared/controlliSenzaAi.ts";

const v = (valore: number, riga = "x") => ({ riga, valore });

it("riconosce lo stesso numero scritto in modi diversi", () => {
  const n = numeriNelTesto("Cemento 1.234,50 € · 0,1250 · 1,234.50 · 2 500,00 · -45,9 · pezzi 12");
  for (const x of [1234.5, 0.125, 2500, 45.9, 12]) expect(n.has(x.toFixed(4)), String(x)).toBe(true);
  expect(n.has((1243.5).toFixed(4))).toBe(false);
});

it("segnala il prezzo con le cifre scambiate, col segno indifferente", () => {
  expect(valoriAssenti([v(12.5), v(-30), v(98, "Sabbia")], "12,50 30,00 89,00")).toEqual([v(98, "Sabbia")]);
});

it("se manca più di metà dei valori il testo non è affidabile: non accusa la lettura", () => {
  expect(valoriAssenti([v(1.11), v(2.22), v(3.33)], "1,11 @@##")).toBeNull();
  expect(valoriAssenti([], "")).toEqual([]);
});

it("legge il testo di un PDF vero; un file rovinato vale «nessun controllo»", { timeout: 60_000 }, async () => {
  const pdf = new jsPDF();
  pdf.text("Cemento 32.5 sacco 1.234,50", 10, 20);
  pdf.text("Condizioni di vendita: consegna franco cantiere, pagamento a trenta giorni fine mese.", 10, 30);
  // Il lettore si ferma dopo 8 secondi, caricamento dei moduli compreso: su un computer carico il primo giro serve solo a caricarli.
  await testoPerControllo(new Uint8Array(pdf.output("arraybuffer")));
  const testo = await testoPerControllo(new Uint8Array(pdf.output("arraybuffer")));
  expect(valoriAssenti([v(1234.5), v(32.5), v(7)], testo!)).toEqual([v(7)]);
  expect(await testoPerControllo(new Uint8Array([1, 2, 3]))).toBeNull();
  expect(await testoPerControllo(new Uint8Array(pdf.output("arraybuffer")), 21)).toBeNull();
});

it("codice fiscale e partita IVA: una cifra sbagliata si vede, vuoto ed estero no", () => {
  expect(codiceFiscaleValido("RSSMRA85T10A562S")).toBe(true);
  expect(["RSSMRA85T10A562S", "", null, "DE123456789", "IT00743110157", "00743110157"].map(codiceFiscaleErrato)).toEqual([false, false, false, false, false, false]);
  expect(["RSSMRA85T11A562S", "00743110158", "123"].map(codiceFiscaleErrato)).toEqual([true, true, true]);
});

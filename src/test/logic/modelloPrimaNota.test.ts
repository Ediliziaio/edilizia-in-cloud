import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { leggiPrimaNota } from "@/lib/paghe/primaNotaConsulente";
import {
  centesimi,
  leggiModelloPrimaNota,
  modelloPrimaNota,
  tipoOriginale,
  quadratureModello,
  SEZIONI_MODELLO,
} from "@/lib/paghe/modelloPrimaNota";

const pagine = JSON.parse(
  readFileSync("src/test/fixtures/paghe/stprim-settembre-anonimo.json", "utf8"),
) as string[][];
const CF = "00000000000";
const daPdf = () => leggiPrimaNota(pagine, CF, 2026, 9);
const buffer = async (n = daPdf()) => (await modelloPrimaNota(CF, 2026, 9, n)) as ArrayBuffer;

async function csvDa(n = daPdf()) {
  const { Workbook } = await import("exceljs");
  const libro = new Workbook();
  await libro.xlsx.load(await buffer(n));
  const righe: string[] = [];
  libro.worksheets[0].eachRow((r) =>
    righe.push([1, 2, 3, 4].map((i) => {
      const v = r.getCell(i).value;
      return typeof v === "number" ? v.toFixed(2).replace(".", ",") : String(v ?? "");
    }).join(";")),
  );
  return new TextEncoder().encode(righe.join("\r\n")).buffer as ArrayBuffer;
}

describe("modello Excel della prima nota paghe", () => {
  it("il modello precompilato dallo STPRIM restituisce la stessa prima nota", async () => {
    const letta = await leggiModelloPrimaNota(await buffer(), "modello.xlsx", CF, 2026, 9);
    expect({ ...letta, formato: undefined }).toEqual({ ...daPdf(), formato: undefined });
    expect(letta.formato).toBe("modello");
  });
  it("anche la versione CSV con la virgola decimale", async () => {
    const letta = await leggiModelloPrimaNota(await csvDa(), "modello.csv", CF, 2026, 9);
    expect(letta.attesi).toEqual(daPdf().attesi);
    expect(letta.netto).toBe(daPdf().netto);
  });
  it("CSV separato da virgole con gli importi all'italiana fra virgolette", async () => {
    const testo = new TextDecoder().decode(await csvDa());
    const virgole = testo.split("\r\n").map((r) => r.split(";").map((c) => '"' + c + '"').join(",")).join("\r\n");
    const letta = await leggiModelloPrimaNota(new TextEncoder().encode(virgole).buffer as ArrayBuffer, "m.csv", CF, 2026, 9);
    expect(letta.netto).toBe(daPdf().netto);
    expect(letta.attesi).toEqual(daPdf().attesi);
  });
  it("l'originale si riscarica con la sua estensione", async () => {
    expect(tipoOriginale(new TextEncoder().encode("%PDF-1.4")).estensione).toBe(".pdf");
    expect(tipoOriginale(new Uint8Array(await buffer())).estensione).toBe(".xlsx");
    expect(tipoOriginale(new Uint8Array(await csvDa())).estensione).toBe(".csv");
  });
  it("tutte le quadrature del server tornano sulla prima nota vera", () => {
    expect(quadratureModello(daPdf()).filter((q) => !q.ok)).toEqual([]);
  });
  it("un DM10 sbagliato si vede subito, con la regola che non torna", () => {
    const n = daPdf();
    n.attesi.DM10 += 100;
    const ko = quadratureModello(n).filter((q) => !q.ok).map((q) => q.nome);
    expect(ko.some((x) => x.startsWith("DM10"))).toBe(true);
    expect(ko).toContain("Dare = Avere");
  });
  it("rifiuta mese, azienda e file diversi dal modello", async () => {
    const b = await buffer();
    await expect(leggiModelloPrimaNota(b, "m.xlsx", CF, 2026, 10)).rejects.toThrow(/del mese 09\/2026/);
    await expect(leggiModelloPrimaNota(b, "m.xlsx", "11111111111", 2026, 9)).rejects.toThrow(/altra azienda/);
    await expect(
      leggiModelloPrimaNota(new TextEncoder().encode("a;b\n1;2").buffer as ArrayBuffer, "x.csv", CF, 2026, 9),
    ).rejects.toThrow(/Non è il modello/);
    await expect(
      leggiModelloPrimaNota(new TextEncoder().encode("%PDF-1.4").buffer as ArrayBuffer, "x.pdf", CF, 2026, 9),
    ).rejects.toThrow(/\.xlsx/);
  });
  it("modello vuoto: chiede i campi obbligatori", async () => {
    const vuoto = (await modelloPrimaNota(CF, 2026, 9)) as ArrayBuffer;
    await expect(leggiModelloPrimaNota(vuoto, "m.xlsx", CF, 2026, 9)).rejects.toThrow(/Compila «Retribuzioni lorde/);
  });
  it("i crediti F24 si scrivono in positivo e diventano negativi", () => {
    const campi = SEZIONI_MODELLO.flatMap((s) => s.campi);
    expect(campi.filter((c) => c.credito).map((c) => c.chiave)).toEqual(["F24.1701", "F24.1704"]);
    expect(daPdf().attesi["1701"]).toBeLessThan(0);
  });
  it("730 e imposta sul TFR: una riga per codice, sempre in positivo", async () => {
    const n = daPdf();
    n.attesi = { ...n.attesi, "4731": 6000, "1631": -2500, "1712": 900 };
    const letta = await leggiModelloPrimaNota(await buffer(n), "modello.xlsx", CF, 2026, 9);
    expect(letta.attesi).toEqual(n.attesi);
    const csv = new TextDecoder().decode(await csvDa(n));
    expect(csv).toMatch(/F24\.1631;[^;]*;25,00/);
  });
  it("una chiave F24 che non è un codice tributo resta un errore", async () => {
    const csv = new TextDecoder().decode(await csvDa()) + "\r\nF24.ABC;Altro;10,00;";
    await expect(leggiModelloPrimaNota(new TextEncoder().encode(csv).buffer as ArrayBuffer, "m.csv", CF, 2026, 9)).rejects.toThrow(/sconosciuta/);
  });
  it("legge gli importi all'italiana e all'inglese", () => {
    expect(centesimi("1.234,56", 1)).toBe(123456);
    expect(centesimi("1234,5", 1)).toBe(123450);
    expect(centesimi("1234.56", 1)).toBe(123456);
    expect(centesimi("-0,83", 1)).toBe(-83);
    expect(centesimi(12.3, 1)).toBe(1230);
    expect(centesimi("", 1)).toBeNull();
    expect(() => centesimi("12,345", 1)).toThrow();
    expect(() => centesimi("=A1", 1)).toThrow();
  });
});

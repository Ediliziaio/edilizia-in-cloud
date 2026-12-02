import { Workbook } from "exceljs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, it } from "vitest";
import type { GiornataWithProfilo } from "@/hooks/useGiornate";
import type { DailyHoursLine, DailyHoursUnassigned } from "@/lib/orders/dailyHours";
import { creaHrPdf, creaHrXlsx } from "@/lib/personale/hrExportDocuments";
import type { CellaMensile, RigaMensile } from "@/lib/personale/hrMensile";
import { preparaOreMensiliHr, preparaOreMensiliCantieri, type MetadatiOreMensili } from "@/lib/personale/hrOreMensiliExport";

const meta: MetadatiOreMensili = { companyName: "Impresa di prova", companyId: "azienda-a", month: "2026-07", state: "Aperto", revision: 1, generatedAt: "2026-08-01T10:00:00Z" };
const data = (d: number) => `${meta.month}-${String(d).padStart(2, "0")}`;
function profilo(id: string): RigaMensile {
  return { persona: { id, employee_id: id, nome: "Anna", cognome: "Rossi", reparto: null, attivo: true, data_assunzione: null, data_cessazione: null, sede_id: null }, celle: new Map() };
}
function cella(id: string, d: number, ore: number, extra: number): CellaMensile {
  const g: GiornataWithProfilo = { id: `${id}-${d}`, company_id: "azienda-a", profilo_id: id, data: data(d), stato: "presente", ore_lavorate: ore,
    ore_straordinario: extra, ore_pausa: 0, ore_mancanti: 0, ore_previste: 8, prima_entrata: null, ultima_uscita: null, anomalia: false,
    anomalia_motivo: null, bloccata: true, note: null, created_at: "", updated_at: "", profilo_nome: "Anna", profilo_cognome: "Rossi",
    profilo_colore: "", profilo_mansione: null, profilo_reparto: null };
  return { giornata: g, richieste: [], timbrature: [], oreCantiere: [] };
}
function riga(id: string, d: number, ore: number, extra: number) {
  const r = profilo(id);
  r.celle.set(data(d), cella(id, d, ore, extra));
  return r;
}
function lavoro(key: string, employeeId: string, d: number, hours: number, pending = false): DailyHoursLine {
  return { key, reportId: key, employeeId, orderId: `ordine-${key}`, day: data(d), hours, pending,
    cost: 7654321, overtimeHours: 0, office: false, note: null, updatedAt: "" };
}
const quota: DailyHoursUnassigned = { key: "kq", reportId: "rq", groupId: "gruppo-non-pubblico", orderId: "o", day: data(5),
  hours: 10, count: 2, pending: false, updatedAt: "", activity: null, sourceDocument: false, documents: [], name: null, memberHours: [5, 5] };
const people = new Map([["p1", "Anna Rossi"], ["p2", "Anna Rossi"]]);

it("scrive 31 giorni numerici in Excel, mantiene zero e assenza distinti e usa solo le ore HR", async () => {
  const a = riga("p1", 1, 8, 2), b = riga("p2", 31, 4, 1);
  a.celle.get(data(1))!.oreCantiere.push(lavoro("non-hr", "p1", 1, 7));
  a.celle.set(data(2), cella("p1", 2, 0, 0));
  a.celle.get(data(2))!.giornata!.stato = "ferie";
  const s = preparaOreMensiliHr(meta, [b, a], "xlsx");
  expect(s.tables.map(t => t.name)).toEqual(["Ore HR", "Riepilogo mese", "Causali HR"]);
  expect(s).not.toHaveProperty("companyId");
  const t = s.tables[0];
  expect(t.columns.filter(c => c.key.startsWith("2026-07-")).length).toBe(31);
  expect(t.rows[0]).toMatchObject({ persona: "Anna Rossi · Profilo 2", [data(1)]: "—", [data(31)]: 4, totale: 4, extra: 1 });
  expect(t.rows[1]).toMatchObject({ persona: "Anna Rossi · Profilo 1", [data(1)]: 8, [data(2)]: 0, [data(3)]: "—", totale: 8, extra: 2 });
  expect(t.totalValues?.totale).toBe(12);
  expect(s.tables[2].rows).toMatchObject([{ data: data(2), causale: "Ferie" }]);
  const wb = new Workbook();
  await wb.xlsx.load(await creaHrXlsx(s));
  const sheet = wb.getWorksheet("Ore HR")!;
  expect(sheet.views[0]).toMatchObject({ state: "frozen", xSplit: 1, ySplit: 2 });
  expect(sheet.getCell("B4").value).toBe(8);
  expect(sheet.getCell("C4").value).toBe(0);
  expect(sheet.getCell("D4").value).toBe("—");
  expect(sheet.getCell("AF3").value).toBe(4);
  expect(sheet.getCell("AG5").value).toEqual({ formula: "SUM(AG3:AG4)", result: 12 });
});

it("valida mese e giorni reali, identità, azienda e misure dei dati registrati", () => {
  const a = riga("p1", 1, 8, 1);
  expect(() => preparaOreMensiliHr({ ...meta, month: "2026-13" }, [], "xlsx")).toThrow(/mese/i);
  expect(() => preparaOreMensiliHr({ ...meta, month: "2026-02" }, [a], "xlsx")).toThrow(/data/i);
  expect(() => preparaOreMensiliHr(meta, [a, a], "pdf")).toThrow();
  expect(() => preparaOreMensiliHr({ ...meta, companyId: "azienda-x" }, [a], "pdf")).toThrow(/azienda/i);
  expect(() => preparaOreMensiliHr(meta, [riga("p1", 3, 5, 6)], "xlsx")).toThrow(/straordinarie/i);
  expect(() => preparaOreMensiliHr(meta, [riga("p1", 3, Number.NaN, 0)], "xlsx")).toThrow(/ore/i);
  expect(preparaOreMensiliHr({ ...meta, month: "2024-02" }, [], "xlsx").tables[0].columns.some(c => c.key === "2024-02-29")).toBe(true);
  expect(preparaOreMensiliHr({ ...meta, month: "2026-02" }, [], "xlsx").tables[0].columns.some(c => c.key === "2026-02-29")).toBe(false);
});

it("conserva il totale incompleto quando una giornata consolidata manca della misura", () => {
  const a = riga("p1", 1, 8, 0), b = profilo("p2");
  const vuota = cella("p1", 2, 3, 0);
  Object.assign(vuota.giornata!, { ore_lavorate: null, ore_straordinario: null });
  a.celle.set(data(2), vuota);
  const t = preparaOreMensiliHr(meta, [a, b], "xlsx");
  expect(t.tables[0].rows[0]).toMatchObject({ [data(1)]: 8, [data(2)]: "—", totale: "—" });
  expect(t.tables[0].totalValues?.totale).toBeNull();
  expect(t.tables[1].totalValues?.hr).toBeNull();
  expect(t.tables[2].rows[0]).toMatchObject({ verifica: "Da verificare" });
});

it("somma commesse distinte per dipendente e data, separa attesa e quote senza nominativo", () => {
  const lines = [lavoro("a", "p1", 1, 3), { ...lavoro("b", "p1", 1, 5), overtimeHours: 1 }, lavoro("c", "p2", 1, 2, true)];
  const s = preparaOreMensiliCantieri(meta, { lines, people, unassigned: [quota], orders: new Map([["o", "Viale Prova"]]) }, "xlsx");
  expect(s.tables.map(t => t.name)).toEqual(["Ore approvate", "Ore in attesa", "Riepilogo mese", "Ore da attribuire"]);
  expect(s.tables[0].rows).toHaveLength(1);
  expect(s.tables[0].rows[0]).toMatchObject({ persona: "Anna Rossi · Profilo 1", [data(1)]: 8, extra: 1 });
  expect(s.tables[1].rows).toHaveLength(1);
  expect(s.tables[2].rows).toMatchObject([{ approvate: 8, attesa: "—" }, { approvate: "—", attesa: 2 }]);
  expect(s.tables[3].rows).toMatchObject([{ gruppo: "Gruppo 1", commessa: "Viale Prova", persone: 2, ore: 10 }]);
  expect(JSON.stringify(s)).not.toMatch(/7654321|gruppo-non-pubblico/);
  expect(() => preparaOreMensiliCantieri(meta, { lines: [lines[0], lines[0]], people, unassigned: [] }, "pdf")).toThrow(/duplicato/i);
  expect(() => preparaOreMensiliCantieri(meta, { lines: [], people, unassigned: [quota, quota] }, "pdf")).toThrow(/duplicato/i);
  expect(() => preparaOreMensiliCantieri(meta, { lines: [{ ...lines[0], day: "2026-07-32" }], people, unassigned: [] }, "pdf")).toThrow(/data/i);
  expect(() => preparaOreMensiliCantieri(meta, { lines: [{ ...lines[0], hours: -1 }], people, unassigned: [] }, "pdf")).toThrow(/ore/i);
});

it("il PDF reale contiene due metà complete con subtotali e un riepilogo unico senza gruppi di colonne aggiuntivi", async () => {
  const a = riga("p1", 1, 8, 2);
  a.celle.set(data(16), cella("p1", 16, 5, 0));
  a.celle.set(data(31), cella("p1", 31, 4.123456, 0));
  const s = preparaOreMensiliHr(meta, [a], "pdf");
  expect(s.tables.map(t => t.name)).toEqual(["Ore HR 01–15", "Ore HR 16–31", "Riepilogo mese"]);
  expect(s.tables[0].rows[0].totale).toBe(8);
  expect(s.tables[1].rows[0].totale).toBeCloseTo(9.123456, 8);
  expect(s.tables[2].rows[0].hr).toBeCloseTo(17.123456, 8);
  const pdf = await getDocument({ data: new Uint8Array(await creaHrPdf(s)), useSystemFonts: true }).promise;
  try {
    const text: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const { width } = page.getViewport({ scale: 1 });
      for (const item of (await page.getTextContent()).items) if ("str" in item && item.str.trim()) {
        expect(item.transform[4]).toBeGreaterThanOrEqual(26);
        expect(item.transform[4] + item.width).toBeLessThan(width - 26);
        text.push(item.str);
      }
    }
    const tutto = text.join(" ");
    for (const v of ["Giorni 01–15", "Giorni 16–31", "Subtotale", "4,12", "9,12", "17,12"]) expect(tutto).toContain(v);
    expect(tutto).not.toContain("Gruppo colonne");
    expect(tutto).not.toContain("123456");
    expect(tutto.match(/Riepilogo dell’intero mese/g)).toHaveLength(1);
  } finally { await pdf.cleanup(); }
}, 30_000);

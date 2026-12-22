import { Workbook } from "exceljs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, it } from "vitest";
import type { CellaMensile } from "@/lib/personale/hrMensile";
import type { OstacoloHrMensile } from "@/hooks/useHrMensile";
import type { GiornataWithProfilo } from "@/hooks/useGiornate";
import type { DailyHoursLine } from "@/lib/orders/dailyHours";
import { creaHrPdf, creaHrXlsx, type HrExportPackage } from "@/lib/personale/hrExportDocuments";
import { preparaPacchettoHr, type AnagraficaHrExport, type DestinatarioHrExport } from "@/lib/personale/hrExportModel";
import { preparaSintesiHr } from "@/lib/personale/hrExportSummary";

function completo(recipient: DestinatarioHrExport, quanti = 2): HrExportPackage {
  const people: AnagraficaHrExport[] = Array.from({ length: quanti }, (_, i): AnagraficaHrExport => ({
    id: `ID-TECNICO-${i}`, employee_id: `dip-${i}`, company_id: "demo", cognome: i < 2 ? "Omologo" : `Persona ${i}`, nome: "Anna",
    codice_fiscale: `CF-TEST-${i}`, matricola: `MATR-${i}`, attivo: true, tipo_contratto: "Indeterminato", data_assunzione: "2022-01-03",
    data_cessazione: null, ore_settimanali: 40, ore_giornaliere: 8, livello_ccnl: null, ccnl: "CCNL-TEST", mansione: "Tecnica", reparto: null, sede_id: null,
  }));
  const siteLines: DailyHoursLine[] = [];
  const rows = people.map((persona, i) => {
    const celle = new Map(Array.from({ length: 30 }, (_, j): [string, CellaMensile] => {
      const data = `2026-09-${String(j + 1).padStart(2, "0")}`;
      const g: GiornataWithProfilo = { id: `${persona.id}-${j}`, company_id: "demo", profilo_id: persona.id, data, stato: "presente", ore_lavorate: 8,
        ore_straordinario: 1, ore_pausa: 0, ore_mancanti: 0, ore_previste: 8, prima_entrata: null, ultima_uscita: null, anomalia: false,
        anomalia_motivo: null, bloccata: true, note: null, created_at: "", updated_at: "", profilo_nome: persona.nome,
        profilo_cognome: persona.cognome, profilo_colore: "", profilo_mansione: null, profilo_reparto: null };
      const line: DailyHoursLine = { key: `${persona.id}:${j}`, reportId: `r-${i}-${j}`, employeeId: `dip-${i}`, orderId: "o", day: data,
        hours: (j === 0 ? 8 : 2) + i, cost: i ? 100 : null, pending: j === 1, office: false, updatedAt: "", note: null };
      if (j < 2) siteLines.push(line);
      return [data, { giornata: g, richieste: [], timbrature: [], oreCantiere: j < 2 ? [line] : [] }];
    }));
    return { persona, celle };
  });
  siteLines.push({ ...siteLines[0], key: "riga-senza-profilo", hours: 2, cost: 50 });
  return preparaPacchettoHr({ companyId: "demo", companyName: "Impresa sintetica", month: "2026-09", state: "Aperto", revision: 3,
    generatedAt: "2026-10-05T12:00:00Z", recipient, canReadSites: true, canReadCosts: true, people, rows, siteLines,
    unassigned: [{ key: "q", reportId: "rapporto", groupId: "gruppo", orderId: "o", day: "2026-09-10", hours: 10, count: 2,
      pending: false, activity: null, updatedAt: "", sourceDocument: false, documents: [], name: null, memberHours: [5, 5] }],
    orders: new Map([["o", "Com. di prova"]]), sites: new Map(), preflightComplete: false,
    obstacles: Array.from({ length: 171 }, (_, i): OstacoloHrMensile => ({ tipo: i % 2 ? "giornata_hr" : "rapportino_attesa", profilo_id: null, record_id: `r${i}`, data: "2026-09-10" })),
  });
}

it("conserva ore HR, distingue omonimi e costi ignoti, divide le quote anonime e raggruppa le verifiche", () => {
  const pack = completo("commercialista");
  const prima = structuredClone(pack);
  const s = preparaSintesiHr(pack);
  expect(pack).toEqual(prima);
  expect(s).toMatchObject({ title: "Sintesi mensile del personale", revision: 3, state: "Aperto", notes: pack.notes });
  expect(s.tables.map(t => t.name)).toEqual(["Riepilogo", "Ore cantieri", "Da attribuire", "Verifiche"]);
  const [hr, site, altre, verifiche] = s.tables;
  expect(hr.columns.every(c => !c.sumIf)).toBe(true);
  expect(hr.rows[0]).toMatchObject({ totale: 240, ordinarie: 210, straordinarie: 30 });
  expect(site.rows).toEqual([{ cognome: "Omologo", nome: "Anna", riferimento: "Profilo 1", approvate: 8, inAttesa: 2, costo: null },
    { cognome: "Omologo", nome: "Anna", riferimento: "Profilo 2", approvate: 9, inAttesa: 3, costo: 100 }]);
  expect(altre.rows).toEqual([{ ambito: "Registrazioni senza profilo HR collegato", approvate: 2, inAttesa: 0, costo: 50 },
    { ambito: "Quote senza nominativo", approvate: 10, inAttesa: 0, costo: null }]);
  expect(verifiche.rows.map(r => r.conteggio)).toEqual([86, 85]);
  expect(JSON.stringify(s)).not.toContain("ID-TECNICO");
  s.notes.push("nota locale");
  hr.rows[0].totale = 1;
  expect(pack).toEqual(prima);
});

it("propaga una misura mancante e conserva zero documentato", () => {
  const pack = completo("commercialista");
  const table = pack.tables.find(t => t.name === "Ore cantieri")!;
  table.rows.push({ ...table.rows[0], ore: null, costo: 12 });
  table.rows[2].ore = 0;
  table.rows[2].costo = 0;
  const rows = preparaSintesiHr(pack).tables.find(t => t.name === "Ore cantieri")!.rows;
  expect(rows[0]).toMatchObject({ approvate: null, costo: null, inAttesa: 2 });
  expect(rows[1]).toMatchObject({ approvate: 0, costo: 0, inAttesa: 3 });
});

it("il totale costo ignora le righe solo pendenti ma conserva dati approvati mancanti e zeri", async () => {
  const pack = completo("commercialista");
  const source = pack.tables.find(t => t.name === "Ore cantieri")!;
  source.rows = source.rows.filter(r => r.profiloId != null);
  source.rows[0].stato = "In attesa";
  function totaleCosto() { return preparaSintesiHr(pack).tables.find(t => t.name === "Ore cantieri")!.totalValues?.costo; }
  expect(totaleCosto()).toBe(100);
  const workbook = new Workbook();
  await workbook.xlsx.load(await creaHrXlsx(preparaSintesiHr(pack)));
  const sheet = workbook.getWorksheet("Ore cantieri")!;
  const col = sheet.columnCount;
  expect(sheet.getRow(2).getCell(col).text).toBe("Costo storico approvato (€)");
  expect(sheet.getRow(3).getCell(col).value).toBeNull();
  expect(sheet.getRow(5).getCell(col).result).toBe(100);
  source.rows[2].costo = 0;
  expect(totaleCosto()).toBe(0);
  source.rows[2].costo = null;
  expect(totaleCosto()).toBeNull();
  source.rows[2].stato = "In attesa";
  expect(totaleCosto()).toBeNull();
});

it.each(["consulente", "cantiere", "anagrafica"] as const)("rispetta la proiezione del destinatario %s", recipient => {
  const pack = completo(recipient);
  const s = preparaSintesiHr(pack);
  expect(s.notes).toEqual(pack.notes);
  if (recipient === "consulente") {
    expect(s.tables.map(t => t.name)).toEqual(["Riepilogo", "Verifiche"]);
    expect(s.tables[0].rows[0]).toMatchObject({ codiceFiscale: "CF-TEST-0" });
  } else if (recipient === "cantiere") {
    expect(s.tables.map(t => t.name)).toEqual(["Ore cantieri", "Da attribuire", "Verifiche"]);
    expect(s.tables[0].rows[0]).not.toHaveProperty("costo");
    expect(s.tables[1].rows[0]).not.toHaveProperty("costo");
    expect(JSON.stringify(s)).not.toContain("CF-TEST");
    expect(s.tables.at(-1)?.rows).toEqual([{ tipo: "Rapportino in attesa", conteggio: 86 }]);
  } else {
    expect(s.tables.map(t => t.name)).toEqual(["Anagrafica", "Organizzazione"]);
    expect(s.tables[1].columns.map(c => c.key)).toEqual(["cognome", "nome", "riferimento", "mansione", "reparto", "sede", "stato"]);
    expect(s.tables[0].rows[0]).toMatchObject({ matricola: "MATR-0", codiceFiscale: "CF-TEST-0" });
    expect(s.tables[0].rows[0]).not.toHaveProperty("ccnl");
  }
});

it.each(["commercialista", "consulente", "cantiere", "anagrafica"] as const)("genera il PDF %s per 46 persone, entro quattro pagine A4 e nei margini", async recipient => {
  const pack = completo(recipient, 46);
  const bytes = await creaHrPdf(preparaSintesiHr(pack));
  const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
  try {
    expect(pdf.numPages).toBeGreaterThanOrEqual(2);
    expect(pdf.numPages).toBeLessThanOrEqual(4);
    const chunks: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const p = await pdf.getPage(n);
      const { width, height } = p.getViewport({ scale: 1 });
      expect(width).toBeCloseTo(841.89, 0);
      expect(height).toBeCloseTo(595.28, 0);
      for (const item of (await p.getTextContent()).items) if ("str" in item && item.str.trim()) {
        expect(item.transform[4]).toBeGreaterThanOrEqual(26);
        expect(item.transform[4] + item.width).toBeLessThanOrEqual(width - 26);
        expect(item.transform[5]).toBeGreaterThan(0);
        expect(item.transform[5]).toBeLessThan(height);
        chunks.push(item.str);
      }
    }
    const testo = chunks.join(" ");
    for (const v of ["Sintesi mensile del personale", "Persona 45"]) expect(testo).toContain(v);
    for (const v of ["ID-TECNICO", "Dettaglio giornaliero", "10/09/2026"]) expect(testo).not.toContain(v);
    expect(testo.includes("Costo storico approvato")).toBe(recipient === "commercialista");
    expect(testo.includes("CF-TEST-0")).toBe(recipient !== "cantiere");
    expect(testo.includes("Quote senza nominativo")).toBe(recipient === "cantiere" || recipient === "commercialista");
    // Nel foglio presenze la matricola identifica la persona per chi fa le paghe.
    expect(testo.includes("MATR-0")).toBe(recipient === "anagrafica" || recipient === "consulente");
    expect(testo.includes("171")).toBe(recipient === "commercialista" || recipient === "consulente");
  } finally { await pdf.cleanup(); }
}, 30_000);

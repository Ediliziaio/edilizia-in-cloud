import { Workbook } from "exceljs";
import { describe, expect, it } from "vitest";
import type { GiornataWithProfilo } from "@/hooks/useGiornate";
import type { DailyHoursLine, DailyHoursUnassigned } from "@/lib/orders/dailyHours";
import { creaHrXlsx, type HrExportPackage } from "@/lib/personale/hrExportDocuments";
import {
  preparaPacchettoHr,
  type AnagraficaHrExport,
  type InputPacchettoHr,
} from "@/lib/personale/hrExportModel";
import { creaGrigliaMensile, type CellaMensile, type RigaMensile } from "@/lib/personale/hrMensile";

const COMPANY = "company-test";
const MONTH = "2026-09";
const DAY = "2026-09-10";
const OUTSIDE = "2026-10-01";
const CF = "CF-SINTETICO-1";
const CCNL = "CONTRATTO-SINTETICO-1";
const COST = 1234.56;
const ACTIVITY = "Attività esclusiva cantiere";

function profile(overrides: Partial<AnagraficaHrExport> = {}): AnagraficaHrExport {
  return {
    id: "profilo-a", company_id: COMPANY, nome: "Anna", cognome: "Rossi", employee_id: "dipendente-a",
    codice_fiscale: CF, matricola: "001", tipo_contratto: "Indeterminato", data_assunzione: "2026-01-01",
    data_cessazione: null, ore_settimanali: 40, ore_giornaliere: 8, livello_ccnl: "Q1", ccnl: CCNL,
    mansione: "Tecnica", reparto: "Ufficio Tecnico", sede_id: "sede-a", attivo: true, ...overrides,
  };
}

function day(person: AnagraficaHrExport, overrides: Partial<GiornataWithProfilo> = {}): GiornataWithProfilo {
  return {
    id: `giornata-${person.id}`, company_id: person.company_id, profilo_id: person.id, data: DAY,
    stato: "presente", ore_previste: 8, ore_lavorate: 8, ore_straordinario: 1, ore_pausa: 1,
    ore_mancanti: 0, prima_entrata: "08:00:00", ultima_uscita: "17:00:00", note: null,
    anomalia: false, anomalia_motivo: null, bloccata: true, created_at: `${DAY}T19:00:00Z`,
    updated_at: `${DAY}T19:00:00Z`, profilo_nome: person.nome, profilo_cognome: person.cognome,
    profilo_mansione: person.mansione, profilo_colore: "#123456", profilo_reparto: person.reparto,
    ...overrides,
  };
}

function report(overrides: Partial<DailyHoursLine> = {}): DailyHoursLine {
  return {
    key: "rapportino-a:dipendente-a", reportId: "rapportino-a", employeeId: "dipendente-a",
    day: DAY, orderId: "commessa-a", hours: 6, cost: COST, pending: false, office: false,
    updatedAt: `${DAY}T19:00:00Z`, note: null, activity: ACTIVITY, ...overrides,
  };
}

function unassigned(overrides: Partial<DailyHoursUnassigned> = {}): DailyHoursUnassigned {
  return {
    key: "rapportino-b:gruppo-a", reportId: "rapportino-b", groupId: "gruppo-a", orderId: "commessa-a",
    day: DAY, hours: 5, count: 2, pending: false, updatedAt: `${DAY}T19:00:00Z`,
    activity: null, sourceDocument: false, documents: [], name: null, memberHours: [2, 3], ...overrides,
  };
}

function row(person: AnagraficaHrExport, cell: Partial<CellaMensile> = {}, date = DAY): RigaMensile {
  return {
    persona: person,
    celle: new Map([[date, { timbrature: [], richieste: [], oreCantiere: [], giornata: day(person), ...cell }]]),
  };
}

function input(overrides: Partial<InputPacchettoHr> = {}): InputPacchettoHr {
  const person = profile();
  const line = report();
  return {
    companyId: COMPANY, companyName: "Impresa Prova", month: MONTH, state: "Aperto", revision: null,
    recipient: "consulente", generatedAt: "2026-10-02T08:00:00Z",
    people: [person], rows: [row(person, { oreCantiere: [line] })], siteLines: [line],
    unassigned: [], orders: new Map([["commessa-a", "Cantiere Prova"]]), sites: new Map([["sede-a", "Sede Prova"]]),
    canReadSites: true, canReadCosts: true, obstacles: [], preflightComplete: true, ...overrides,
  };
}

function table(pack: HrExportPackage, name: string) {
  const found = pack.tables.find(t => t.name === name);
  if (!found) throw new Error(`Tabella non presente: ${name}`);
  return found;
}

describe("esportazione HR per destinatario", () => {
  it("limita il capo cantiere a nominativi, organizzazione e ore di cantiere anche con tutte le autorizzazioni", () => {
    const person = profile();
    const line = report();
    const pack = preparaPacchettoHr(input({
      recipient: "cantiere",
      rows: [row(person, { giornata: day(person, { stato: "malattia", anomalia: true, anomalia_motivo: "CAUSA_SANITARIA_TEST" }), oreCantiere: [line] })],
      obstacles: [
        { tipo: "giornata_hr", profilo_id: person.id, data: DAY, record_id: "giornata-a" },
        { tipo: "rapportino_attesa", profilo_id: null, data: DAY, record_id: line.reportId, order_id: line.orderId },
      ],
    }));
    expect(pack.tables.map(t => t.name)).toEqual(["Organizzazione", "Ore cantieri", "Verifiche"]);
    expect(table(pack, "Organizzazione").rows[0]).toMatchObject({ nome: "Anna", mansione: "Tecnica" });
    expect(table(pack, "Ore cantieri").rows[0]).toMatchObject({ ore: 6, attivita: ACTIVITY });
    expect(table(pack, "Ore cantieri").columns.map(c => c.key)).not.toContain("costo");
    expect(table(pack, "Verifiche").rows.map(r => r.tipo)).toEqual(["Rapportino in attesa"]);
    const serialized = JSON.stringify(pack);
    for (const privateValue of [CF, CCNL, "Malattia", "CAUSA_SANITARIA_TEST", String(COST)]) {
      expect(serialized).not.toContain(privateValue);
    }
  });

  it("fornisce al consulente le ore HR e le anagrafiche senza costi o attività di cantiere", () => {
    const pack = preparaPacchettoHr(input());
    expect(pack.tables.map(t => t.name)).toEqual(["Anagrafica", "Organizzazione", "Riepilogo", "Giornate"]);
    expect(table(pack, "Anagrafica").rows[0]).toMatchObject({ codiceFiscale: CF, matricola: "001" });
    expect(table(pack, "Organizzazione").rows[0]).toMatchObject({ ccnl: CCNL });
    expect(table(pack, "Riepilogo").rows[0]).toMatchObject({ ordinarie: 7, straordinarie: 1, totale: 8 });
    expect(JSON.stringify(pack)).not.toContain(ACTIVITY);
    expect(JSON.stringify(pack)).not.toContain(String(COST));
  });

  // Il caso Alex Casagranda: ore di rapportino senza riga in hr_giornate. Prima del
  // 12/12/2026 il prospetto per il consulente le ignorava e dava zero giornate.
  it("riporta al consulente anche le giornate rilevate dai soli rapportini", () => {
    const person = profile();
    const line = report();
    const pack = preparaPacchettoHr(input({
      rows: [{ persona: person, celle: new Map([[DAY, { timbrature: [], richieste: [], oreCantiere: [line] }]]) }],
    }));
    const giornate = table(pack, "Giornate").rows;
    expect(giornate).toHaveLength(1);
    expect(giornate[0]).toMatchObject({
      data: DAY, cantiere: 6, cantiereAttesa: 0, rilevata: 1, registrata: 0,
      causale: "Da consolidare", fonte: "Rilevata dai rapportini di cantiere",
      verifica: "Giornata HR da consolidare",
    });
    expect(table(pack, "Riepilogo").rows[0]).toMatchObject({ rilevate: 1, giornate: 0, totale: null, cantiere: 6, cantiereAttesa: 0 });
  });

  it("nega l'esportazione cantiere quando la lettura delle commesse è revocata", () => {
    expect(() => preparaPacchettoHr(input({ recipient: "cantiere", canReadSites: false })))
      .toThrow(/cantieri non consentita/i);
  });

  it.each([
    { canReadSites: false, canReadCosts: true, error: /cantieri non consentita/ },
    { canReadSites: false, canReadCosts: false, error: /cantieri non consentita/ },
    { canReadSites: true, canReadCosts: false, error: /costi non consentita/ },
  ])("nega il commercialista con permessi cantieri=$canReadSites e costi=$canReadCosts", ({ error, ...permissions }) => {
    expect(() => preparaPacchettoHr(input({ recipient: "commercialista", ...permissions }))).toThrow(error);
  });

  it("separa ore HR, ore di cantiere attribuite e ore senza nominativo, mascherando i costi non approvati", () => {
    const pending = report({ key: "attesa", reportId: "attesa", hours: 2, cost: 567.89, pending: true });
    const pack = preparaPacchettoHr(input({
      recipient: "commercialista", siteLines: [report(), pending], unassigned: [unassigned()],
    }));
    expect(table(pack, "Riepilogo").rows[0].totale).toBe(8);
    expect(table(pack, "Ore cantieri").rows).toMatchObject([
      { ore: 6, costo: COST, stato: "Approvato", profiloId: "profilo-a" },
      { ore: 2, costo: null, stato: "In attesa", profiloId: null },
    ]);
    expect(table(pack, "Da attribuire").rows).toMatchObject([{ ore: 5, persone: 2 }]);
    expect(table(pack, "Ore cantieri").totalKeys).toEqual(["ore"]);
    expect(JSON.stringify(pack)).not.toContain("567.89");
  });

  it("mantiene distinti i profili storici dello stesso dipendente e attribuisce ore solo nella finestra di impiego", () => {
    const old = profile({ id: "storico", attivo: false, data_cessazione: "2026-09-15" });
    const current = profile({ id: "attuale", data_assunzione: "2026-09-16" });
    const later = "2026-09-23";
    const lineOld = report({ key: "ore-prima" });
    const lineCurrent = report({ key: "ore-dopo", day: later, hours: 3 });
    const rows = creaGrigliaMensile({
      mese: MONTH, persone: [old, current],
      giornate: [day(old), day(current, { data: later, ore_lavorate: 4, ore_straordinario: 0 })],
      oreCantiere: [lineOld, lineCurrent], timbrature: [], richieste: [],
    });
    const pack = preparaPacchettoHr(input({ recipient: "commercialista", people: [old, current], rows, siteLines: [lineOld, lineCurrent] }));
    expect(table(pack, "Riepilogo").rows).toMatchObject([{ profiloId: "storico", totale: 8 }, { profiloId: "attuale", totale: 4 }]);
    expect(table(pack, "Ore cantieri").rows).toMatchObject([{ profiloId: "storico", ore: 6 }, { profiloId: "attuale", ore: 3 }]);
    expect(table(pack, "Riepilogo").columns.find(c => c.key === "totale")?.sumIf).toMatchObject({
      matchKey: "profiloId", sourceMatchKey: "profiloId", sourceTable: "Giornate",
    });
  });
});

describe("integrità delle fonti", () => {
  it("distingue ore non consolidate, costi mancanti e zero registrato", () => {
    const known = profile();
    const missing = profile({ id: "profilo-b", employee_id: null, ore_settimanali: null, ore_giornaliere: null });
    const zero = profile({ id: "profilo-c", employee_id: null });
    const raw = row(missing, { giornata: undefined, timbrature: [
      { id: "entrata", profilo_id: missing.id, data_evento: DAY, ora_evento: "08:00", tipo: "entrata", fonte: "campo" },
      { id: "uscita", profilo_id: missing.id, data_evento: DAY, ora_evento: "18:00", tipo: "uscita", fonte: "campo" },
    ] });
    const line = report({ cost: null });
    const pack = preparaPacchettoHr(input({
      recipient: "commercialista", people: [known, missing, zero],
      rows: [row(known, { oreCantiere: [line] }), raw, row(zero, {
        giornata: day(zero, { stato: "ferie", ore_lavorate: 0, ore_straordinario: 0 }),
      })],
      siteLines: [line],
    }));
    expect(table(pack, "Riepilogo").rows).toMatchObject([
      { totale: 8, giornate: 1 }, { totale: null, giornate: 0 }, { totale: 0, giornate: 1 },
    ]);
    expect(table(pack, "Organizzazione").rows[1]).toMatchObject({ oreSettimanali: null, oreGiornaliere: null });
    expect(table(pack, "Ore cantieri").rows[0].costo).toBeNull();
    expect(pack.notes.join(" ")).toMatch(/costi storici mancanti/i);
  });

  it("mantiene vuoto lo stato contrattuale sconosciuto distinguendolo da uno stato non attivo", async () => {
    const unknown = profile({ attivo: null });
    const inactive = profile({ id: "profilo-b", attivo: false });
    const pack = preparaPacchettoHr(input({ recipient: "anagrafica", people: [unknown, inactive], rows: [] }));
    expect(table(pack, "Organizzazione").rows).toMatchObject([{ stato: null }, { stato: "Non attivo" }]);
    const workbook = new Workbook();
    await workbook.xlsx.load(await creaHrXlsx(pack));
    const sheet = workbook.getWorksheet("Organizzazione")!;
    expect(sheet.getCell("K2").value).toBe("Stato");
    expect(sheet.getCell("K3").value).toBeNull();
    expect(sheet.getCell("K4").value).toBe("Non attivo");
  });

  it("lascia vuoto il totale della persona se una giornata del periodo non è consolidata", () => {
    const person = profile();
    const unconsolidated = "2026-09-11";
    const monthlyRow = row(person);
    monthlyRow.celle.set(unconsolidated, {
      oreCantiere: [], richieste: [],
      timbrature: [{ id: "entrata", profilo_id: person.id, data_evento: unconsolidated, ora_evento: "08:00", tipo: "entrata", fonte: "campo" }],
    });
    const pack = preparaPacchettoHr(input({ people: [person], rows: [monthlyRow] }));
    expect(table(pack, "Giornate").rows).toMatchObject([{ totale: 8 }, { totale: null, registrata: 0 }]);
    expect(table(pack, "Riepilogo").rows[0]).toMatchObject({ giornate: 1, totale: null, verifiche: 1 });
  });

  it("rifiuta anagrafiche esterne, profili duplicati e righe senza anagrafica", () => {
    expect(() => preparaPacchettoHr(input({ people: [profile({ company_id: "altra" })] }))).toThrow(/azienda/i);
    expect(() => preparaPacchettoHr(input({ people: [profile(), profile()] }))).toThrow(/coerenti/i);
    expect(() => preparaPacchettoHr(input({ people: [] }))).toThrow(/incomplete/i);
  });

  it("rifiuta duplicati delle stesse registrazioni per profilo e per cantiere", () => {
    const person = profile();
    const line = report();
    expect(() => preparaPacchettoHr(input({ rows: [row(person), row(person)] }))).toThrow(/duplicate/i);
    expect(() => preparaPacchettoHr(input({ recipient: "cantiere", siteLines: [line, line] }))).toThrow(/duplicate/i);
  });

  it("respinge una giornata di un’altra azienda anche con ID profilo atteso", () => {
    const person = profile();
    expect(() => preparaPacchettoHr(input({ rows: [row(person, { giornata: day(person, { company_id: "altra" }) })] })))
      .toThrow(/azienda/i);
  });

  it("respinge date fuori periodo per giornate e ore attribuite", () => {
    const person = profile();
    expect(() => preparaPacchettoHr(input({ rows: [row(person, { giornata: day(person, { data: OUTSIDE }) }, OUTSIDE)] })))
      .toThrow(/fuori dal periodo/i);
    expect(() => preparaPacchettoHr(input({ recipient: "commercialista", siteLines: [report({ day: OUTSIDE })] })))
      .toThrow(/fuori dal periodo/i);
  });

  it("respinge ore da attribuire fuori dal periodo", () => {
    expect(() => preparaPacchettoHr(input({ recipient: "cantiere", unassigned: [unassigned({ day: OUTSIDE })] })))
      .toThrow(/periodo/i);
  });

  it("respinge verifiche fuori dal periodo", () => {
    expect(() => preparaPacchettoHr(input({
      obstacles: [{ tipo: "giornata_hr", profilo_id: "profilo-a", data: OUTSIDE, record_id: "altro-periodo" }],
    }))).toThrow(/periodo/i);
  });

  it("respinge date testuali che non sono ISO canoniche", () => {
    const malformed = `${DAY}xyz`;
    const person = profile();
    expect(() => preparaPacchettoHr(input({ rows: [row(person, { giornata: day(person, { data: malformed }) }, malformed)] })))
      .toThrow(/data|periodo/i);
  });
});

it("rilegge l'XLSX capocantiere con stringhe non eseguibili e senza campi HR riservati", async () => {
  const person = profile({ nome: "=1+2" });
  const line = report({ activity: "@SUM(A1:A5)" });
  const pack = preparaPacchettoHr(input({
    recipient: "cantiere", people: [person], rows: [row(person, { oreCantiere: [line] })], siteLines: [line], canReadCosts: false,
  }));
  const workbook = new Workbook();
  await workbook.xlsx.load(await creaHrXlsx(pack));
  expect(workbook.worksheets.map(s => s.name)).toEqual(["Informazioni", "Organizzazione", "Ore cantieri"]);
  const values: string[] = [];
  for (const sheet of workbook.worksheets) {
    sheet.eachRow(r => r.eachCell(cell => values.push(String(cell.value ?? ""))));
  }
  expect(values).toContain("'=1+2");
  expect(values).toContain("'@SUM(A1:A5)");
  for (const value of [CF, CCNL, String(COST), "Codice fiscale", "Livello CCNL", "Costo storico approvato"]) {
    expect(values).not.toContain(value);
  }
  expect(workbook.getWorksheet("Ore cantieri")?.getCell("G3").value).toBe(6);
});

it("la cache di cantiere non aggira la revoca del permesso", () => {
  expect(() => preparaPacchettoHr(input({ canReadSites: false }))).toThrow(/cantieri non consentita/);
});

it.each([8, 9])("due cantieri e una pagina ripetuta mantengono %i ore HR", ore => {
  const p = profile();
  const a = report({ hours: 4 });
  const b = report({ key: "b", reportId: "b", orderId: "b", hours: 4 });
  const rows = creaGrigliaMensile({ mese: MONTH, persone: [p], giornate: [day(p, { ore_lavorate: ore })],
    oreCantiere: [a, b, a], timbrature: [], richieste: [] });
  const pack = preparaPacchettoHr(input({ rows }));
  expect(table(pack, "Giornate").rows).toMatchObject([{ totale: ore, cantiere: 8 }]);
});

it.each(["08:00:11", "08:03:38", "08:04:59.999", "08:00:00"])("segnala senza correggere un intervallo breve fino alle %s", uscita => {
  const p = profile();
  const g = day(p, { prima_entrata: "08:00:00", ultima_uscita: uscita, ore_lavorate: 0.02 });
  const pack = preparaPacchettoHr(input({ rows: [row(p, { giornata: g })] }));
  expect(table(pack, "Giornate").rows[0]).toMatchObject({ totale: 0.02, verifica: expect.stringContaining("5 minuti") });
});

it("rilegge il prospetto sintetico e il file Excel con due giorni da consolidare", async () => {
  const { preparaSintesiHr } = await import("@/lib/personale/hrExportSummary");
  const p = profile();
  const oreCantiere = [report({ hours: 8, pending: true }), report({ hours: 8, pending: false, key: "altro", reportId: "altro", day: "2026-09-11" })];
  const rows = creaGrigliaMensile({ mese: MONTH, persone: [p], giornate: [], oreCantiere, timbrature: [], richieste: [] });
  const pack = preparaPacchettoHr(input({ rows }));
  expect(table(preparaSintesiHr(pack), "Riepilogo").rows[0]).toMatchObject({
    rilevate: 2, giornate: 0, totale: null, cantiere: 8, cantiereAttesa: 8,
  });
  const wb = new Workbook();
  await wb.xlsx.load(await creaHrXlsx(pack));
  const foglio = wb.getWorksheet("Riepilogo")!;
  const cella = (key: string) => foglio.getRow(3).getCell(table(pack, "Riepilogo").columns.findIndex(c => c.key === key) + 1);
  expect(cella("totale").value ?? "").toBe("");
  expect(cella("cantiere").result).toBe(8);
  expect(cella("cantiereAttesa").result).toBe(8);
});

it("raggruppa le ore per commessa e conta una volta giorni e cantieri approvati nella settimana", async () => {
  const righe = [
    report({ hours: 2.5 }), report({ key: "b", hours: 1.5 }),
    report({ key: "c", orderId: "altro", hours: 4 }),
    report({ key: "d", orderId: "in-attesa", hours: 3, pending: true }),
    report({ key: "e", hours: 5, day: "2026-09-13" }),
    report({ key: "f", hours: 7, day: "2026-09-14" }),
    report({ key: "g", hours: 0, day: "2026-09-30" }),
  ];
  const p = profile();
  const rows = creaGrigliaMensile({ mese: MONTH, persone: [p], giornate: [], oreCantiere: righe, timbrature: [], richieste: [] });
  const pack = preparaPacchettoHr(input({ recipient: "commercialista", rows, siteLines: [...righe,
    report({ key: "orfana", employeeId: "sconosciuto", hours: 10 })], unassigned: [unassigned()],
    dettagliCommesse: new Map([["commessa-a", { id: "commessa-a", code: "001", name: "001 · Scuola", description: "Scuola", address: "Via Verdi 5" }]]) }));
  expect(table(pack, "Settimane").rows).toMatchObject([
    { periodo: "07/09 – 13/09", giorni: 2, cantieri: 2, approvate: 13, attesa: 3 },
    { periodo: "14/09 – 20/09", giorni: 1, cantieri: 1, approvate: 7, attesa: 0 },
    { periodo: "28/09 – 30/09", giorni: 0, cantieri: 0, approvate: 0, attesa: 0 },
  ]);
  const giornaliere = table(pack, "Giorni per commessa");
  expect(giornaliere.rows).toHaveLength(6);
  expect(giornaliere.rows[0]).toMatchObject({ persona: "Anna Rossi", data: DAY, codice: "001", commessa: "Scuola", indirizzo: "Via Verdi 5", approvate: 4 });
  const libro = new Workbook();
  await libro.xlsx.load(await creaHrXlsx(pack));
  expect(libro.worksheets[0].name).toBe("Mese");
  expect(libro.worksheets[0].getCell("A3").hyperlink).toBe("#'Scheda 1'!A1");
  expect(libro.getWorksheet("Scheda 1")!.getCell("A1").value).toContain("Matricola 001");
  expect(libro.getWorksheet("Totali commesse")!.getCell("D3").value).toBe(3);
  const foglio = libro.getWorksheet("Giorni per commessa")!;
  expect(foglio.getCell("C3").value).toBe("001");
  expect(foglio.getCell("E3").value).toBe("Via Verdi 5");
  expect(foglio.getCell("F3").value).toBe(4);
  const { preparaSintesiHr } = await import("@/lib/personale/hrExportSummary");
  const { creaHrPdf } = await import("@/lib/personale/hrExportDocuments");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: new Uint8Array(await creaHrPdf(preparaSintesiHr(pack, true))), useSystemFonts: true }).promise;
  try {
    const pagina = async (n: number) => (await (await pdf.getPage(n)).getTextContent()).items.map(i => "str" in i ? i.str : "").join(" ").replace(/\s+/g, " ");
    expect(await pagina(1)).toContain("Riepilogo mensile");
    expect(await pagina(1)).toContain("Totali per commessa");
    const testo = await pagina(2);
    expect(testo).toContain("Matricola 001");
    for (const parola of ["Cantieri distinti", "Via Verdi 5", "Scuola", "001", "10/09/2026"]) expect(testo).toContain(parola);
  } finally { await pdf.cleanup(); }
}, 30000);

it("distingue gli omonimi e non duplica i giorni di una commessa condivisa", async () => {
  const a = profile(), b = profile({ id: "profilo-b", employee_id: "dip-b", matricola: "002" });
  const righe = [report(), report({ key: "secondo", reportId: "due", employeeId: "dip-b", hours: 8 })];
  const rows = creaGrigliaMensile({ mese: MONTH, persone: [a,b], giornate: [day(a),day(b)], oreCantiere: righe, timbrature: [], richieste: [] });
  const pack = preparaPacchettoHr(input({ recipient: "commercialista", rows, people: [a,b], siteLines: righe }));
  expect(table(pack, "Totali commesse").rows).toMatchObject([{ giorni: 1, approvate: 14 }]);
  expect(table(pack, "Commesse per persona").rows).toMatchObject([{ approvate: 6 }, { approvate: 8 }]);
  expect(table(pack, "Mese").rows).toMatchObject([{ giorni: 1, totale: 8, extra: 1, verifiche: 1 }, { giorni: 1, verifiche: 0 }]);
  expect(table(pack, "Assenze e controlli").rows).toMatchObject([{ differenza: 2 }]);
  const { preparaSintesiHr } = await import("@/lib/personale/hrExportSummary");
  const sintesi = preparaSintesiHr(pack, true);
  expect(sintesi.tables.filter(t => t.nuovaPagina).map(t => t.title)).toEqual([expect.stringContaining("Matricola 001"), expect.stringContaining("Matricola 002")]);
  expect(JSON.stringify(sintesi)).not.toContain("profilo-a");
  expect(table(sintesi, "Giorni per commessa 2").rows).toMatchObject([{ approvate: 8 }]);
});

it("separa ferie, malattia, permessi, giorni mancanti e lavoro senza cantiere", () => {
  const p = profile();
  const giornate = (["ferie","malattia","permesso","presente"] as const).map((stato,i) => day(p, {
    id: String(i), data: "2026-09-1" + i, stato, ore_lavorate: i === 3 ? 6 : 0, ore_straordinario: 0, ore_mancanti: i === 3 ? 2 : 0,
  }));
  const rows = creaGrigliaMensile({ mese: MONTH, persone: [p], giornate, oreCantiere: [], timbrature: [], richieste: [] });
  const pack = preparaPacchettoHr(input({ recipient: "commercialista", rows, siteLines: [],
    obstacles: [{ tipo: "giornata_mancante", data: "2026-09-14", profilo_id: p.id, record_id: null }] }));
  expect(table(pack, "Mese").rows).toMatchObject([{ giorni: 1, cantieri: 0, totale: 6 }]);
  expect(table(pack, "Assenze e controlli").rows).toMatchObject([{ causale: "Ferie" }, { causale: "Malattia" },
    { causale: "Permesso" }, { mancanti: 2, differenza: 6, motivo: expect.stringContaining("Senza cantiere") },
    { data: "2026-09-14", motivo: "Giornata senza registrazione" }]);
});

import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, it } from "vitest";
import { creaHrPdf, type HrExportColumn, type HrExportPackage, type HrExportTable } from "@/lib/personale/hrExportDocuments";
import { preparaSintesiHr } from "@/lib/personale/hrExportSummary";

const col = (key: string, label: string, extra?: Partial<HrExportColumn>): HrExportColumn => ({ key, label, ...extra });
const numero = (key: string, label: string) => col(key, label, { type: "number", width: 18 });

function pacchetto(tables: HrExportTable[]): HrExportPackage {
  return {
    companyName: "Impresa Prova", month: "2026-09", state: "Aperto", revision: null,
    recipient: "Commercialista — manodopera", generatedAt: "2026-10-02T08:00:00Z", notes: [], tables,
  };
}

function cantiere(rows: HrExportTable["rows"], options: { costs?: boolean; hidden?: boolean } = {}): HrExportTable {
  const columns = [col("profiloId", "ID profilo", { hidden: true }), col("cognome", "Cognome"), col("nome", "Nome"),
    col("commessa", "Commessa", { width: 40 }), col("attivita", "Attività", { width: 40 }), numero("ore", "Ore cantiere"), col("stato", "Stato")];
  if (options.costs) columns.push({ ...numero("costo", "Costo storico approvato"), hidden: options.hidden });
  return { name: "Ore cantieri", title: "Ore attribuite ai cantieri", columns, rows, totalKeys: ["ore"] };
}

it.each([
  { caso: "una parola da spezzare", descrizione: "W".repeat(1950), atteso: "W".repeat(1950) },
  { caso: "cento righe esplicite", descrizione: "\n" + "W\n".repeat(100), atteso: "W".repeat(100) },
])("mantiene il testo lungo nel fascicolo PDF completo ($caso)", async ({ descrizione, atteso }) => {
  const markerStart = "ORIGINEATTIVITA";
  const markerEnd = "FINEATTIVITA";
  const activity = `${markerStart}${descrizione}${markerEnd}`;
  const source = cantiere([{ profiloId: "profilo-a", nome: "Anna", cognome: "Rossi", commessa: "Commessa Prova",
    attivita: activity, ore: 6, stato: "Approvato" }]);
  const buffer = await creaHrPdf(pacchetto([source]));
  const pdf = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
  try {
    const text: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      for (const row of (await page.getTextContent()).items) if ("str" in row) text.push(row.str);
    }
    const normalized = text.join("").replace(/\s/g, "");
    expect(normalized).toContain(markerStart);
    expect(normalized).toContain(markerEnd);
    expect(normalized.match(/W/g)?.length).toBe(atteso.length);
    expect(normalized).toContain("Rossi");
    expect(normalized).toContain("CommessaProva");
  } finally { await pdf.cleanup(); }
});

it("mantiene distinti costo assente delle ore solo in attesa, costo ignoto approvato e zero documentato", () => {
  const source = cantiere([
    { profiloId: "p1", nome: "Anna", cognome: "Rossi", stato: "In attesa", ore: 8, costo: null },
    { profiloId: "p2", nome: "Luca", cognome: "Verdi", stato: "Approvato", ore: 7, costo: null },
    { profiloId: "p3", nome: "Mario", cognome: "Bianchi", stato: "Approvato", ore: 6, costo: 0 },
  ], { costs: true });
  const result = preparaSintesiHr(pacchetto([source]));
  expect(result.tables[0].rows).toMatchObject([
    { approvate: 0, inAttesa: 8, costo: null },
    { approvate: 7, inAttesa: 0, costo: null },
    { approvate: 6, inAttesa: 0, costo: 0 },
  ]);
});

it.each([
  { costoApprovato: 125.5, totaleAtteso: 125.5 },
  { costoApprovato: null, totaleAtteso: null },
])("calcola il totale storico sulle sole ore approvate con costo $costoApprovato", ({ costoApprovato, totaleAtteso }) => {
  const source = cantiere([
    { profiloId: "p1", nome: "Anna", cognome: "Rossi", stato: "In attesa", ore: 8, costo: 999 },
    { profiloId: "p2", nome: "Luca", cognome: "Verdi", stato: "Approvato", ore: 7, costo: costoApprovato },
  ], { costs: true });
  const result = preparaSintesiHr(pacchetto([source]));
  const site = result.tables[0];
  expect(site.rows[0].costo).toBeNull();
  expect(site.totalKeys).toContain("costo");
  expect(site.totalValues?.costo).toBe(totaleAtteso);
});

it.each([
  { costs: false, hidden: false },
  { costs: true, hidden: true },
])("rispetta una proiezione senza costi visibili quando la riga ha campi interni (colonna nascosta=$hidden)", options => {
  const source = cantiere([
    { profiloId: "p1", nome: "Anna", cognome: "Rossi", stato: "Approvato", ore: 8, costo: 765.43 },
  ], options);
  const result = preparaSintesiHr(pacchetto([source]));
  expect(result.tables[0].rows[0]).toMatchObject({ approvate: 8, inAttesa: 0 });
  expect(result.tables[0].rows[0]).not.toHaveProperty("costo");
  expect(result.tables[0].columns.some(c => c.key === "costo")).toBe(false);
  expect(JSON.stringify(result)).not.toContain("765.43");
});

it("in presenza di ore senza nominativo conserva bucket approvato/in attesa indipendenti dalle righe senza profilo HR", () => {
  const source = cantiere([
    { profiloId: null, stato: "Approvato", ore: 2, costo: 75 },
    { profiloId: null, stato: "In attesa", ore: 1, costo: 999 },
    { profiloId: "p1", nome: "Anna", cognome: "Rossi", stato: "Approvato", ore: 8, costo: 100 },
  ], { costs: true });
  const quote = { name: "Da attribuire", title: "Quote anonime",
    columns: [numero("ore", "Ore"), col("stato", "Stato")],
    rows: [{ ore: 4, stato: "Da attribuire" }, { ore: 3, stato: "In attesa" }] };
  const result = preparaSintesiHr(pacchetto([source, quote]));
  expect(result.tables[0].rows).toMatchObject([{ approvate: 8, inAttesa: 0, costo: 100 }]);
  expect(result.tables[1].rows).toMatchObject([
    { ambito: "Registrazioni senza profilo HR collegato", approvate: 2, inAttesa: 1, costo: 75 },
    { ambito: "Quote senza nominativo", approvate: 4, inAttesa: 3, costo: null },
  ]);
  expect(JSON.stringify(result)).not.toContain("999");
});

it("rende distinguibili nel prospetto cantiere due profili omonimi senza stampare identificativi riservati", () => {
  const source = cantiere([
    { profiloId: "tecnico-prima", nome: "Anna", cognome: "Rossi", stato: "Approvato", ore: 6 },
    { profiloId: "tecnico-secondo", nome: "Anna", cognome: "Rossi", stato: "Approvato", ore: 8 },
  ]);
  const organizzazione = { name: "Organizzazione", title: "Persone del cantiere",
    columns: [col("profiloId", "ID profilo", { hidden: true }), col("nome", "Nome"), col("cognome", "Cognome"), col("reparto", "Reparto")],
    rows: [
      { profiloId: "tecnico-prima", nome: "Anna", cognome: "Rossi", reparto: "Sede Tecnica", codiceFiscale: "CF-RISERVATO-1" },
      { profiloId: "tecnico-secondo", nome: "Anna", cognome: "Rossi", reparto: "Cantiere", codiceFiscale: "CF-RISERVATO-2" },
    ] };
  const result = preparaSintesiHr({ ...pacchetto([organizzazione, source]), recipient: "Responsabile di cantiere" });
  const site = result.tables.find(t => t.name === "Ore cantieri")!;
  expect(site.rows.map(r => r.approvate)).toEqual([6, 8]);
  const visibili = site.columns.filter(c => !c.hidden && c.type !== "number").map(c => c.key);
  expect(visibili.map(k => site.rows[0][k])).not.toEqual(visibili.map(k => site.rows[1][k]));
  expect(JSON.stringify(result)).not.toMatch(/tecnico-prima|tecnico-secondo|CF-RISERVATO/);
});

it("conserva in sintesi anagrafica la mansione, il reparto e la sede che compaiono nel fascicolo", () => {
  const anagrafica = { name: "Anagrafica", title: "Anagrafica e rapporto di lavoro",
    columns: [col("profiloId", "ID profilo", { hidden: true }), col("cognome", "Cognome"), col("nome", "Nome"), col("matricola", "Matricola")],
    rows: [{ profiloId: "tecnico-privato", cognome: "Rossi", nome: "Anna", matricola: "123" }] };
  const organizzazione = { name: "Organizzazione", title: "Organizzazione e orario",
    columns: [col("profiloId", "ID profilo", { hidden: true }), col("cognome", "Cognome"), col("nome", "Nome"),
      col("mansione", "Mansione"), col("reparto", "Reparto"), col("sede", "Sede")],
    rows: [{ profiloId: "tecnico-privato", cognome: "Rossi", nome: "Anna", mansione: "Tecnica", reparto: "Ufficio", sede: "Sede Nord" }] };
  const summary = preparaSintesiHr({ ...pacchetto([anagrafica, organizzazione]), recipient: "Anagrafica del personale" });
  const righePubblicate = summary.tables.flatMap(table => table.rows.map(r => Object.fromEntries(
    table.columns.filter(c => !c.hidden).map(c => [c.key, r[c.key]]),
  )));
  expect(righePubblicate).toEqual(expect.arrayContaining([
    expect.objectContaining({ mansione: "Tecnica", reparto: "Ufficio", sede: "Sede Nord" }),
    expect.objectContaining({ matricola: "123" }),
  ]));
  expect(JSON.stringify(summary)).not.toContain("tecnico-privato");
});

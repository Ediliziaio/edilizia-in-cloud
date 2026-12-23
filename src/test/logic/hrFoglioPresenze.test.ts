import { writeFileSync } from "node:fs";
import { Workbook } from "exceljs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { creaHrPdf, creaHrXlsx } from "@/lib/personale/hrExportDocuments";
import { preparaPacchettoHr, type AnagraficaHrExport, type InputPacchettoHr } from "@/lib/personale/hrExportModel";
import { preparaSintesiHr } from "@/lib/personale/hrExportSummary";
import type { CellaMensile, RigaMensile } from "@/lib/personale/hrMensile";

const AZIENDA = "azienda-prova";
const persona = (n: number, nome: string, cognome: string, altro: Partial<AnagraficaHrExport> = {}): AnagraficaHrExport => ({
  id: `p${n}`, company_id: AZIENDA, nome, cognome, employee_id: `e${n}`, codice_fiscale: null, matricola: null, tipo_contratto: null,
  data_assunzione: "2026-01-01", data_cessazione: null, ore_settimanali: 40, ore_giornaliere: 8, livello_ccnl: null, ccnl: null,
  mansione: null, reparto: null, sede_id: null, attivo: true, ...altro,
});
const g = (p: AnagraficaHrExport, data: string, stato = "presente", ore = 8, extra = 0, altro: object = {}): Partial<CellaMensile> => ({
  giornata: { id: `${p.id}-${data}`, company_id: AZIENDA, profilo_id: p.id, data, stato, ore_previste: 8, ore_lavorate: ore, ore_straordinario: extra,
    ore_pausa: 0, ore_mancanti: 0, prima_entrata: null, ultima_uscita: null, note: null, anomalia: false, anomalia_motivo: null, bloccata: false,
    created_at: "", updated_at: "", profilo_nome: p.nome, profilo_cognome: p.cognome, profilo_mansione: null, profilo_colore: "", profilo_reparto: null, ...altro } as never,
});
const chiesta = (p: AnagraficaHrExport, tipo: string, data: string, ore: number | null) => ({ richieste: [{ id: `r-${data}`, profilo_id: p.id, tipo, stato: "approvata", data_inizio: data, data_fine: data, ore_richieste: ore }] as never });
const cantiere = (data: string, hours: number, pending = false) => ({ oreCantiere: [{ key: `k-${data}`, reportId: "", employeeId: "", orderId: "", day: data, hours, cost: null, pending, office: false, updatedAt: "", note: null }] as never });
const riga = (p: AnagraficaHrExport, celle: Record<string, Partial<CellaMensile>>): RigaMensile => ({ persona: p,
  celle: new Map(Object.entries(celle).map(([d, c]): [string, CellaMensile] => [d, { oreCantiere: [], timbrature: [], richieste: [], ...c }])) });
const input = (rows: RigaMensile[], altro: Partial<InputPacchettoHr> = {}): InputPacchettoHr => ({
  companyId: AZIENDA, companyName: "Impresa Prova Srl", month: "2026-11", state: "Aperto", revision: null, recipient: "consulente",
  generatedAt: "2026-12-02T09:00:00Z", people: rows.map((r) => r.persona as AnagraficaHrExport), rows, siteLines: [], unassigned: [],
  orders: new Map(), sites: new Map(), canReadSites: true, canReadCosts: false, obstacles: [], preflightComplete: true, ...altro,
});
const foglio = (rows: RigaMensile[], altro: Partial<InputPacchettoHr> = {}) => preparaPacchettoHr(input(rows, altro)).foglio!;
const giorno = (n: number) => `2026-11-${String(n).padStart(2, "0")}`;
const p = persona(1, "Mario", "Rossi");
const cella = (c: Partial<CellaMensile>, n = 3, altro: Partial<InputPacchettoHr> = {}) => {
  const f = foglio([riga(p, { [giorno(n)]: c })], altro);
  return { ...f.righe[0].celle[n - 1], totali: f.righe[0].totali };
};

describe("foglio presenze per il consulente", () => {
  it("ha una riga per persona in ordine di cognome e una colonna per ogni giorno del mese", () => {
    const f = foglio([riga(persona(2, "Zeno", "Verdi"), {}), riga(persona(3, "Anna", "Bianchi"), {})]);
    expect(f.righe.map((r) => r.persona)).toEqual(["Bianchi Anna", "Verdi Zeno"]);
    expect(f.giorni).toHaveLength(30);
    expect(f.giorni[0]).toMatchObject({ numero: 1, settimana: "D", festivo: true });
    expect(f.giorni[1]).toMatchObject({ settimana: "L", festivo: false });
    // L'8 dicembre è martedì, ma è festa.
    expect(foglio([], { month: "2026-12" }).giorni[7]).toMatchObject({ settimana: "M", festivo: true });
    // Patrono (salvato in un altro anno) e chiusura dell'azienda sono grigi come le feste nazionali.
    const festivita = [{ data: "2024-12-10", descrizione: "Santo patrono", ricorrente: true }, { data: "2026-12-24", descrizione: "Chiusura natalizia", ricorrente: false }, { data: "2025-12-23", descrizione: "Chiusura natalizia", ricorrente: false }];
    const grigi = foglio([], { month: "2026-12", festivita }).giorni.filter((d) => d.festivo).map((d) => d.numero);
    expect(grigi).toEqual(expect.arrayContaining([10, 24]));
    expect(grigi).not.toContain(23);
  });

  it("scrive le ore come numero e separa ordinarie e straordinari nei totali", () => {
    expect(cella(g(p, giorno(3), "presente", 9.5, 1.5))).toMatchObject({ testo: 9.5, controlla: false, totali: { giorni: 1, ordinarie: 8, straordinari: 1.5 } });
  });

  it("scrive la sigla delle assenze intere e le conta in giorni", () => {
    expect(cella(g(p, giorno(3), "ferie", 0))).toMatchObject({ testo: "F", totali: { ferie: 1 } });
    expect(cella(g(p, giorno(3), "malattia", 0))).toMatchObject({ testo: "M", totali: { malattia: 1 } });
    expect(cella(g(p, giorno(3), "ferie", 0)).totali.giorni).toBeUndefined();
  });

  it("nel permesso di poche ore mostra lavoro e permesso insieme", () => {
    const c = { ...g(p, giorno(3), "permesso", 6), ...chiesta(p, "permesso", giorno(3), 2) };
    expect(cella(c)).toMatchObject({ testo: "6\nP 2", totali: { giorni: 1, ordinarie: 6, permesso: 2 } });
  });

  it("un permesso di tutta la giornata vale le ore previste", () => {
    expect(cella(g(p, giorno(3), "permesso", 0))).toMatchObject({ testo: "P", totali: { permesso: 8 } });
  });

  it("mezza giornata di ferie vale mezzo giorno", () => {
    const c = { ...g(p, giorno(3), "ferie", 4), ...chiesta(p, "ferie", giorno(3), 4) };
    expect(cella(c)).toMatchObject({ testo: "4\nF 4", totali: { ferie: 0.5, ordinarie: 4, giorni: 1 } });
  });

  it("la trasferta resta una giornata lavorata", () => {
    expect(cella(g(p, giorno(3), "trasferta"))).toMatchObject({ testo: "8\nT", totali: { giorni: 1, ordinarie: 8, trasferta: 1 } });
    const f = foglio([riga(p, { [giorno(3)]: g(p, giorno(3), "trasferta"), [giorno(4)]: g(p, giorno(4), "missione") })]);
    expect(f.totali.trasferta).toBe(2);
    expect(f.colonne.filter((c) => c.label.startsWith("Trasferta"))).toHaveLength(1);
  });

  it("i giorni non lavorativi restano vuoti e le feste hanno la loro sigla", () => {
    expect(foglio([riga(p, { [giorno(7)]: g(p, giorno(7), "non_lavorativo", 0, 0, { ore_previste: 0 }) })]).righe[0].celle[6]).toBeNull();
    expect(cella(g(p, giorno(3), "festivita", 0, 0, { ore_previste: 0 }))).toMatchObject({ testo: "FS", totali: {} });
  });

  it("le ore del solo rapportino si vedono con il punto di domanda e non entrano nei totali", () => {
    const f = foglio([riga(p, { [giorno(3)]: cantiere(giorno(3), 8), [giorno(4)]: g(p, giorno(4)) })]);
    expect(f.righe[0].celle[2]).toMatchObject({ testo: "8?", controlla: true, fuori: true });
    expect(f.righe[0].totali).toMatchObject({ giorni: 1, ordinarie: 8, controllare: 1 });
    expect(f.perGiorno.slice(2, 4)).toEqual([0, 8]);
    expect(f.avvisi[0]).toContain("1 giornata ha ore o assenze non ancora confermate");
  });

  it("segna i giorni di lavoro senza niente e dice quando il controllo non è completo", () => {
    const obstacles = [{ tipo: "giornata_mancante", profilo_id: "p1", data: giorno(3), order_id: null, record_id: null }] as never;
    const f = foglio([riga(p, {})], { obstacles });
    expect(f.righe[0].celle[2]).toMatchObject({ testo: "?", controlla: true });
    expect(f.avvisi).toEqual(["1 giorno di lavoro è senza presenza né assenza."]);
    expect(foglio([riga(p, {})], { preflightComplete: false }).avvisi[0]).toContain("Controllo del mese non completo");
    expect(foglio([riga(p, {})]).avvisi).toEqual([]);
  });

  it("dice a parte le giornate timbrate ma senza ore calcolate", () => {
    const f = foglio([riga(p, { [giorno(3)]: { timbrature: [{ id: "t", profilo_id: "p1", data_evento: giorno(3), ora_evento: "08:00", tipo: "entrata", fonte: "app" }] } })]);
    expect(f.righe[0].celle[2]).toMatchObject({ testo: "?", controlla: true, fuori: true });
    expect(f.avvisi).toEqual(["1 giornata timbrata non ha ancora le ore calcolate."]);
  });

  it("evidenzia le giornate con un'anomalia ma ne conta le ore", () => {
    expect(cella(g(p, giorno(3), "presente", 8, 0, { anomalia: true, anomalia_motivo: "Uscita mancante" }))).toMatchObject({ testo: 8, controlla: true, totali: { ordinarie: 8 } });
  });

  it("distingue gli omonimi e mostra le colonne delle sole causali del mese", () => {
    const f = foglio([riga(p, { [giorno(3)]: g(p, giorno(3), "ferie", 0) }), riga(persona(2, "Mario", "Rossi"), {})]);
    expect(new Set(f.righe.map((r) => r.persona)).size).toBe(2);
    expect(f.righe.every((r) => r.persona.startsWith("Rossi Mario · "))).toBe(true);
    expect(f.colonne.map((c) => c.label)).toEqual(["Giorni lavorati", "Ore ordinarie", "Ore straord.", "Ferie (gg)"]);
    expect(f.legenda).toContain("F = Ferie");
    expect(f.legenda).not.toContain("Malattia");
  });

  it("non esce per gli altri destinatari", () => {
    for (const recipient of ["cantiere", "anagrafica"] as const) expect(preparaPacchettoHr(input([riga(p, {})], { recipient })).foglio).toBeUndefined();
  });
});

function squadra() {
  const nomi = [["Alessandro", "Bernardeschi"], ["Ion", "Popescu"], ["Mario", "Rossi"], ["Giuseppe", "Esposito"], ["Ahmed", "El Mansouri"], ["Luca", "Ferrari"], ["Marco", "Gallo"], ["Paolo", "Conti"], ["Davide", "Ricci"], ["Andrea", "Moretti"], ["Stefan", "Ionescu"], ["Fabio", "Greco"]];
  return nomi.map(([nome, cognome], i) => {
    const x = persona(i + 10, nome, cognome, { matricola: i % 3 ? String(100 + i) : null, codice_fiscale: `RSSMRA80A01H${501 + i}U` });
    const celle: Record<string, Partial<CellaMensile>> = {};
    for (let n = 1; n <= 30; n++) {
      const d = giorno(n), w = new Date(`${d}T12:00:00Z`).getUTCDay();
      if (w === 0 || w === 6) { if (i === 2 && n === 14) celle[d] = g(x, d, "presente", 5, 5); continue; }
      celle[d] = i === 1 && n < 7 ? g(x, d, "ferie", 0) : i === 4 && n > 16 && n < 21 ? g(x, d, "malattia", 0)
        : i === 5 && n === 10 ? { ...g(x, d, "permesso", 5.5), ...chiesta(x, "permesso", d, 2.5) }
        : i === 7 && n === 12 ? cantiere(d, 8) : i === 8 && n === 24 ? g(x, d, "trasferta") : g(x, d, "presente", (n + i) % 5 ? 8 : 9.5, (n + i) % 5 ? 0 : 1.5);
    }
    return riga(x, celle);
  });
}

it("l'Excel si apre sul foglio presenze, con totali, giorni bloccati e stampa su un foglio", async () => {
  const pack = preparaPacchettoHr(input(squadra()));
  const bytes = await creaHrXlsx(pack);
  if (process.env.FOGLIO_PROVA) writeFileSync(`${process.env.FOGLIO_PROVA}/consulente.xlsx`, new Uint8Array(bytes));
  const wb = new Workbook();
  await wb.xlsx.load(bytes);
  expect(wb.worksheets.map((s) => s.name)).toEqual(["Presenze", "Informazioni", "Anagrafica", "Organizzazione", "Riepilogo", "Giornate"]);
  const s = wb.worksheets[0];
  expect(s.getCell("A1").value).toBe("Presenze novembre 2026 · Impresa Prova Srl");
  expect(s.views[0]).toMatchObject({ state: "frozen", xSplit: 2, ySplit: 3 });
  expect(s.pageSetup).toMatchObject({ orientation: "landscape", fitToWidth: 1, fitToHeight: 0 });
  const f = pack.foglio!, totale = s.getRow(4 + f.righe.length), colonna = 3 + 30 + 1;
  expect(totale.getCell(1).value).toBe("Totale");
  expect(totale.getCell(colonna).result).toBe(f.totali.ordinarie);
  // Zero ferie resta una cella vuota, zero ore no.
  expect(s.getRow(4).getCell(colonna + 2).value).toBeNull();
  expect(totale.getCell(3 + 8).numFmt).toBe("0.0#");
  // Il totale scritto è davvero la somma delle righe che si vedono.
  let somma = 0;
  for (let r = 4; r < 4 + f.righe.length; r++) somma += Number(s.getRow(r).getCell(colonna).value);
  expect(somma).toBe(f.totali.ordinarie);
  // Il foglio facile e il riepilogo di dettaglio devono dire le stesse ore.
  const ordinarie = pack.tables.find((t) => t.name === "Giornate")!.rows.reduce((n, r) => n + Number(r.ordinarie ?? 0), 0);
  expect(ordinarie).toBe(f.totali.ordinarie);
});

it("un nome che sembra una formula non viene eseguito", async () => {
  const x = persona(1, "SOMMA(1)", "=HYPERLINK");
  const wb = new Workbook();
  await wb.xlsx.load(await creaHrXlsx(preparaPacchettoHr(input([riga(x, {})]))));
  expect(wb.worksheets[0].getCell("A4").value).toBe("'=HYPERLINK SOMMA(1)");
});

it("il PDF ha il foglio presenze in prima pagina, tutto dentro i margini", async () => {
  const bytes = await creaHrPdf(preparaSintesiHr(preparaPacchettoHr(input(squadra()))));
  if (process.env.FOGLIO_PROVA) writeFileSync(`${process.env.FOGLIO_PROVA}/consulente.pdf`, bytes);
  const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
  try {
    const pagina = await pdf.getPage(1), { width } = pagina.getViewport({ scale: 1 });
    const pezzi = (await pagina.getTextContent()).items.filter((i) => "str" in i);
    const testo = pezzi.map((i) => i.str).join(" ");
    for (const x of ["Presenze novembre 2026", "Bernardeschi", "Popescu", "Totale", "F = Ferie"]) expect(testo).toContain(x);
    expect(testo).not.toContain("Sintesi mensile del personale");
    expect(pezzi.every((i) => i.transform[4] >= 27 && i.transform[4] + i.width <= width - 20)).toBe(true);
  } finally { await pdf.cleanup(); }
}, 30_000);

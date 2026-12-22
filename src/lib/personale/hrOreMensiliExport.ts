import type { DailyHoursLine, DailyHoursUnassigned } from "@/lib/orders/dailyHours";
import { etichetteAnagraficheHr } from "./hrAnagraficheControllo";
import type { HrExportColumn, HrExportPackage, HrExportTable } from "./hrExportDocuments";
import { causaleGiornata, periodoMensile, type RigaMensile } from "./hrMensile";
import { meseValido, statoPresenzaHr } from "./presenze";

export type MetadatiOreMensili = Pick<HrExportPackage, "companyName" | "month" | "state" | "revision" | "generatedAt"> & {
  companyId?: string; recipient?: string; notes?: readonly string[];
};
export type FormatoOreMensili = "xlsx" | "pdf";
export interface RegistroOreMensiliCantieri {
  lines: readonly DailyHoursLine[];
  unassigned: readonly DailyHoursUnassigned[];
  people: ReadonlyMap<string, string>;
  orders?: ReadonlyMap<string, string>;
}

type RigaExport = HrExportTable["rows"][number];
type Ore = { ore: number | null; extra: number | null };
type Calendario = Map<string, Ore>;
type PersonaOre = { id: string; persona: string; calendario: Calendario };
const ASSENTE = "—";
const PERSONA: HrExportColumn = { key: "persona", label: "Persona", width: 35, pdfWidth: 140 };
const GIORNO: HrExportColumn = { key: "data", label: "Data", type: "date", width: 15 };
const quantitativo = (key: string, label: string, width = 17): HrExportColumn => ({ key, label, type: "number", width, pdfWidth: 55, pdfDecimals: 2 });

function giorniDelMese(mese: string) {
  if (!meseValido(mese)) throw new Error("Mese del prospetto non valido.");
  return periodoMensile(mese).giorni;
}

function verificaData(giorni: readonly string[], data: string) {
  if (!giorni.includes(data)) throw new Error("Data non valida o fuori dal mese del prospetto.");
}

function verificaUnivoco(visti: Set<string>, id: string, tipo: string) {
  if (!id?.trim() || visti.has(id)) throw new Error(`Identificativo ${tipo} mancante o duplicato.`);
  visti.add(id);
}

function misura(value: number | null | undefined): number | null {
  if (value == null) return null;
  if (!Number.isFinite(value) || value < 0) throw new Error("Le ore registrate non sono valide.");
  return value;
}

function oreRegistrate(ore: number | null | undefined, extra: number | null | undefined): Ore {
  const valore = { ore: misura(ore), extra: misura(extra) };
  if (valore.ore != null && valore.extra != null && valore.extra > valore.ore) throw new Error("Le ore straordinarie superano il totale registrato.");
  return valore;
}

/** L'assenza di una registrazione non pesa nella somma. Una registrazione presente con misura mancante la rende incompleta. */
function totale(valori: Ore[], key: keyof Ore): number | null {
  if (!valori.length) return null;
  let somma = 0;
  for (const v of valori) {
    const n = v[key];
    if (n == null) return null;
    somma += n;
  }
  return somma;
}

function tabelleMatrice(nome: string, titolo: string, giorni: string[], persone: PersonaOre[], formato: FormatoOreMensili): HrExportTable[] {
  const periodi = formato === "pdf" ? [giorni.slice(0, 15), giorni.slice(15)] : [giorni];
  return periodi.map(date => {
    const intervallo = `${date[0].slice(8)}–${date[date.length - 1].slice(8)}`;
    const columns = [PERSONA, ...date.map(giorno => ({ key: giorno, label: giorno.slice(8), width: 5, type: "number" as const, pdfWidth: 26, pdfDecimals: 2 })),
      quantitativo("totale", formato === "pdf" ? "Subtotale (h)" : "Totale mese (h)"), quantitativo("extra", "Di cui straord. (h)")];
    const perGiorno = new Map(date.map(d => [d, [] as Ore[]]));
    const rows = persone.map(p => {
      const r: RigaExport = { persona: p.persona };
      const presenti: Ore[] = [];
      for (const d of date) {
        const v = p.calendario.get(d);
        r[d] = v?.ore ?? ASSENTE;
        if (v) { presenti.push(v); perGiorno.get(d)!.push(v); }
      }
      r.totale = totale(presenti, "ore") ?? ASSENTE;
      r.extra = totale(presenti, "extra") ?? ASSENTE;
      return r;
    });
    const valori = [...perGiorno.values()].flat();
    const totalValues = Object.fromEntries([...perGiorno].map(([d, v]) => [d, totale(v, "ore")]));
    totalValues.totale = totale(valori, "ore");
    totalValues.extra = totale(valori, "extra");
    return { name: formato === "pdf" ? `${nome} ${intervallo}` : nome, title: formato === "pdf" ? `${titolo} · Giorni ${intervallo}` : titolo,
      columns, rows, freezeColumns: 1, totalKeys: [...date, "totale", "extra"], totalValues };
  });
}

function pacchetto(meta: MetadatiOreMensili, title: string, fallback: string, tables: HrExportTable[], note: string, formato: FormatoOreMensili): HrExportPackage {
  return { companyName: meta.companyName, month: meta.month, state: meta.state, revision: meta.revision, generatedAt: meta.generatedAt,
    title, recipient: meta.recipient ?? fallback, compactPdf: true,
    notes: [...(meta.notes ?? []), "Il trattino indica un dato assente o incompleto. Lo zero indica ore registrate pari a zero.",
      "Le ore straordinarie sono già comprese nelle ore registrate.", note,
      ...(formato === "pdf" ? ["Il PDF visualizza le ore con un massimo di due decimali. I totali usano i valori originali, disponibili nel file Excel."] : [])], tables };
}

export function preparaOreMensiliHr(meta: MetadatiOreMensili, righe: readonly RigaMensile[], formato: FormatoOreMensili): HrExportPackage {
  const giorni = giorniDelMese(meta.month);
  const nomi = etichetteAnagraficheHr(righe.map(r => r.persona));
  const idsGiornata = new Set<string>();
  const causali: RigaExport[] = [];
  const persone = righe.map(({ persona, celle }): PersonaOre => {
    const nome = nomi.get(persona.id)!;
    const calendario: Calendario = new Map();
    for (const [data, cella] of celle) {
      verificaData(giorni, data);
      const g = cella.giornata;
      if (g) {
        if (meta.companyId && g.company_id !== meta.companyId) throw new Error("Giornata non coerente con l’azienda selezionata.");
        if (g.data !== data || g.profilo_id !== persona.id) throw new Error("Giornata non coerente con la persona o la data.");
        verificaUnivoco(idsGiornata, g.id, "giornata");
        calendario.set(data, oreRegistrate(g.ore_lavorate, g.ore_straordinario));
      }
      const richieste = cella.richieste.filter(r => r.stato === "approvata" || r.stato === "in_attesa");
      const nonConsolidata = !g && (richieste.length > 0 || cella.timbrature.length > 0 || cella.oreCantiere.length > 0);
      const oreMancanti = g && (g.ore_lavorate == null || g.ore_straordinario == null);
      if ((g && g.stato !== "presente") || richieste.length || nonConsolidata || g?.anomalia || oreMancanti) {
        causali.push({ persona: nome, data, causale: g?.stato ? statoPresenzaHr(causaleGiornata(cella) ?? g.stato).label : null,
          richieste: richieste.map(r => `${statoPresenzaHr(r.tipo).label} (${r.stato === "approvata" ? "approvata" : "in attesa"})`).join(", ") || null,
          verifica: nonConsolidata ? "Giornata da consolidare" : g?.anomalia || oreMancanti ? "Da verificare" : null });
      }
    }
    return { id: persona.id, persona: nome, calendario };
  });
  const riepilogo = riepilogoMensile(persone, [{ persone, label: "Ore HR registrate", key: "hr" }]);
  const tables = [...tabelleMatrice("Ore HR", "Ore HR registrate per persona", giorni, persone, formato), riepilogo];
  if (causali.length) tables.push({ name: "Causali HR", title: "Causali e giornate da verificare", columns: [PERSONA, GIORNO,
    { key: "causale", label: "Causale consolidata", width: 26 }, { key: "richieste", label: "Richieste HR", width: 34 },
    { key: "verifica", label: "Verifica", width: 24 }], rows: causali });
  return pacchetto(meta, "Ore mensili del personale", "Ufficio del personale", tables, "La matrice usa le ore delle giornate HR consolidate.", formato);
}

function riepilogoMensile(elenco: Pick<PersonaOre, "id" | "persona">[], fonti: { persone: PersonaOre[]; label: string; key: string }[]): HrExportTable {
  const rows: RigaExport[] = elenco.map(({ persona }) => ({ persona }));
  const columns = [PERSONA];
  const totalValues: Record<string, number | null> = {};
  for (const fonte of fonti) {
    const perPersona = new Map(fonte.persone.map(p => [p.id, p.calendario]));
    const extra = `${fonte.key}Extra`;
    columns.push(quantitativo(fonte.key, fonte.label), quantitativo(extra, `Di cui straord. · ${fonte.label}`));
    for (const [i, r] of rows.entries()) {
      const valori = [...(perPersona.get(elenco[i].id)?.values() ?? [])];
      r[fonte.key] = totale(valori, "ore") ?? ASSENTE;
      r[extra] = totale(valori, "extra") ?? ASSENTE;
    }
    const registrazioni = fonte.persone.flatMap(p => [...p.calendario.values()]);
    totalValues[fonte.key] = totale(registrazioni, "ore");
    totalValues[extra] = totale(registrazioni, "extra");
  }
  return { name: "Riepilogo mese", title: "Riepilogo dell’intero mese", columns, rows, totalKeys: Object.keys(totalValues), totalValues };
}

export function preparaOreMensiliCantieri(meta: MetadatiOreMensili, registro: RegistroOreMensiliCantieri, formato: FormatoOreMensili): HrExportPackage {
  const giorni = giorniDelMese(meta.month);
  const ids = [...new Set(registro.lines.map(l => l.employeeId))];
  const nomi = etichetteAnagraficheHr(ids.map(id => ({ id, nome: registro.people.get(id) || "Nominativo non disponibile", cognome: "" })));
  const approvate = new Map<string, Calendario>(), attesa = new Map<string, Calendario>();
  const viste = new Set<string>();
  for (const r of registro.lines) {
    verificaData(giorni, r.day);
    verificaUnivoco(viste, r.key, "riga ore");
    if (typeof r.pending !== "boolean") throw new Error("Stato delle ore di cantiere non valido.");
    const gruppo = r.pending ? attesa : approvate;
    const calendario = gruppo.get(r.employeeId) ?? new Map<string, Ore>();
    const valore = oreRegistrate(r.hours, r.overtimeHours);
    const prima = calendario.get(r.day);
    calendario.set(r.day, prima ? { ore: totale([prima, valore], "ore"), extra: totale([prima, valore], "extra") } : valore);
    gruppo.set(r.employeeId, calendario);
  }
  const persone = (gruppo: Map<string, Calendario>) => [...gruppo].map(([id, calendario]) => ({ id, persona: nomi.get(id)!, calendario }));
  const confermate = persone(approvate), pendenti = persone(attesa);
  const tables = [...tabelleMatrice("Ore approvate", "Ore di cantiere approvate", giorni, confermate, formato),
    ...tabelleMatrice("Ore in attesa", "Ore di cantiere in attesa", giorni, pendenti, formato),
    riepilogoMensile(ids.map(id => ({ id, persona: nomi.get(id)! })), [{ persone: confermate, label: "Ore approvate", key: "approvate" }, { persone: pendenti, label: "Ore in attesa", key: "attesa" }])];
  if (registro.unassigned.length) {
    const quoteViste = new Set<string>();
    const identificativi = [...new Set(registro.unassigned.map(q => q.groupId || q.key))].sort();
    const gruppi = new Map(identificativi.map((id, i) => [id, `Gruppo ${i + 1}`]));
    const rows = registro.unassigned.map(r => {
      verificaData(giorni, r.day);
      verificaUnivoco(quoteViste, r.key, "quota senza attribuzione");
      if (typeof r.pending !== "boolean" || !Number.isInteger(r.count) || r.count < 0) throw new Error("Quota senza attribuzione non valida.");
      return { gruppo: gruppi.get(r.groupId || r.key)!, data: r.day, commessa: registro.orders?.get(r.orderId) ?? "Commessa non disponibile",
        persone: r.count, stato: r.pending ? "In attesa" : "Approvate", ore: misura(r.hours) ?? ASSENTE };
    });
    tables.push({ name: "Ore da attribuire", title: "Ore senza attribuzione a una persona", columns: [{ key: "gruppo", label: "Gruppo", width: 19 }, GIORNO,
      { key: "commessa", label: "Commessa", width: 35 }, quantitativo("persone", "Persone nella quota"), { key: "stato", label: "Stato", width: 17 }, quantitativo("ore", "Ore")], rows });
  }
  return pacchetto(meta, "Ore mensili di cantiere", "Responsabile di cantiere", tables,
    "Il riepilogo mensile comprende solo le ore attribuite a una persona. Le quote senza attribuzione sono riportate separatamente.", formato);
}

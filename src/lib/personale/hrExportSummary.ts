import { etichetteAnagraficheHr } from "./hrAnagraficheControllo";
import type { HrExportColumn, HrExportPackage, HrExportTable } from "./hrExportDocuments";

type Riga = HrExportTable["rows"][number];

function riferimentiOmonimi(sorgenti: Map<string, HrExportTable>) {
  const profili = new Map<string, { id: string; nome: string; cognome: string; reparto?: string }>();
  for (const name of ["Ore cantieri", "Riepilogo", "Anagrafica", "Organizzazione"]) {
    const t = sorgenti.get(name);
    if (!t) continue;
    const repartoVisibile = t.columns.some(c => c.key === "reparto" && !c.hidden);
    for (const r of t.rows) {
      if (typeof r.profiloId !== "string" || !r.profiloId) continue;
      if (!profili.has(r.profiloId)) profili.set(r.profiloId, { id: r.profiloId, nome: String(r.nome ?? ""), cognome: String(r.cognome ?? "") });
      if (repartoVisibile && typeof r.reparto === "string") profili.get(r.profiloId)!.reparto = r.reparto;
    }
  }
  const riferimenti = new Map<string, string>();
  for (const [id, label] of etichetteAnagraficheHr([...profili.values()])) {
    const numero = label.match(/ · (Profilo \d+)$/)?.[1];
    if (numero) riferimenti.set(id, [profili.get(id)?.reparto, numero].filter(Boolean).join(" · "));
  }
  return riferimenti;
}

/** Conserva soltanto i valori pubblicati nelle colonne selezionate del pacchetto completo. */
function copiaTabella(tabella: HrExportTable, riferimenti: Map<string, string>, selezione?: string[]): HrExportTable {
  const rilevante = tabella.rows.some(r => riferimenti.has(String(r.profiloId)));
  const columns = tabella.columns.filter(c => !c.hidden && (!selezione || selezione.includes(c.key))).flatMap(c => {
    const col = { ...c };
    delete col.sumIf;
    return c.key === "nome" && rilevante ? [col, campo("riferimento", "Profilo", 19, "text")] : [col];
  });
  return { ...tabella, columns, rows: tabella.rows.map(r => Object.fromEntries(columns.map(c => [c.key,
    c.key === "riferimento" ? riferimenti.get(String(r.profiloId)) ?? null : r[c.key] ?? null]))),
    totalKeys: tabella.totalKeys?.filter(key => columns.some(c => c.key === key)) };
}

function campo(key: string, label: string, width: number, type: "text" | "number" = "number"): HrExportColumn {
  return { key, label, width, type };
}

function aggiungi(totale: number | null, valore: Riga[string]) {
  return totale != null && typeof valore === "number" && Number.isFinite(valore) ? totale + valore : null;
}

type OreAggregate = Record<"approvate" | "inAttesa" | "costo", number | null> & { haApprovate: boolean };

function aggregato(): OreAggregate {
  return { approvate: 0, inAttesa: 0, costo: 0, haApprovate: false };
}

function accumula(a: OreAggregate, r: Riga, approvazione: string, costoPubblicato: Riga[string]) {
  if (r.stato === "In attesa") a.inAttesa = aggiungi(a.inAttesa, r.ore);
  else if (r.stato === approvazione) {
    a.haApprovate = true;
    a.approvate = aggiungi(a.approvate, r.ore);
    a.costo = aggiungi(a.costo, costoPubblicato);
  } else throw new Error("Stato delle ore di cantiere sconosciuto nella sintesi.");
}

function cantieri(fonte: HrExportTable, riferimenti: Map<string, string>, quote?: HrExportTable): HrExportTable[] {
  const conCosti = fonte.columns.some(c => c.key === "costo" && !c.hidden);
  const indicatori = [campo("approvate", "Ore approvate", 19), campo("inAttesa", "Ore in attesa", 19)];
  if (conCosti) indicatori.push(campo("costo", "Costo storico approvato (€)", 29));
  const persone = new Map<string, { nome: Riga[string]; cognome: Riga[string]; ore: OreAggregate }>();
  let senzaProfilo: OreAggregate | undefined;
  for (const r of fonte.rows) {
    if (typeof r.profiloId === "string" && r.profiloId.length) {
      let gruppo = persone.get(r.profiloId);
      if (!gruppo) {
        gruppo = { nome: r.nome, cognome: r.cognome, ore: aggregato() };
        persone.set(r.profiloId, gruppo);
      }
      accumula(gruppo.ore, r, "Approvato", conCosti ? r.costo : null);
    } else {
      senzaProfilo ??= aggregato();
      accumula(senzaProfilo, r, "Approvato", conCosti ? r.costo : null);
    }
  }
  function valori(a: OreAggregate): Riga {
    return { approvate: a.approvate, inAttesa: a.inAttesa, ...(conCosti ? { costo: a.haApprovate ? a.costo : null } : {}) };
  }
  function totaleCosti(gruppi: OreAggregate[]) {
    if (!conCosti) return undefined;
    const approvati = gruppi.filter(g => g.haApprovate);
    const costo = approvati.length ? approvati.reduce<number | null>((sum, g) => aggiungi(sum, g.costo), 0) : null;
    return { costo };
  }
  const totalKeys = indicatori.map(c => c.key);
  const omonimi = [...persone.keys()].some(id => riferimenti.has(id));
  const colonneNome = [campo("cognome", "Cognome", 27, "text"), campo("nome", "Nome", 25, "text")];
  if (omonimi) colonneNome.push(campo("riferimento", "Profilo", 19, "text"));
  const tables: HrExportTable[] = [{ name: "Ore cantieri", title: "Ore di cantiere per profilo HR",
    columns: [...colonneNome, ...indicatori],
    rows: [...persone].map(([id, p]) => ({ cognome: p.cognome, nome: p.nome,
      ...(omonimi ? { riferimento: riferimenti.get(id) ?? null } : {}), ...valori(p.ore) })), totalKeys,
    totalValues: totaleCosti([...persone.values()].map(p => p.ore)) }];
  const altre: { ambito: string; ore: OreAggregate }[] = [];
  if (senzaProfilo) altre.push({ ambito: "Registrazioni senza profilo HR collegato", ore: senzaProfilo });
  if (quote?.rows.length) {
    const anonime = aggregato();
    for (const row of quote.rows) accumula(anonime, row, "Da attribuire", null);
    altre.push({ ambito: "Quote senza nominativo", ore: anonime });
  }
  if (altre.length) tables.push({ name: "Da attribuire", title: "Ore di cantiere senza attribuzione a un profilo HR",
    columns: [campo("ambito", "Origine delle ore", 48, "text"), ...indicatori],
    rows: altre.map(r => ({ ambito: r.ambito, ...valori(r.ore) })), totalKeys, totalValues: totaleCosti(altre.map(r => r.ore)) });
  return tables;
}

export function preparaSintesiHr(pack: HrExportPackage, perCommessa = false): HrExportPackage {
  const sorgenti = new Map(pack.tables.map(t => [t.name, t]));
  const riferimenti = riferimentiOmonimi(sorgenti);
  const hr = sorgenti.get("Riepilogo");
  const ore = sorgenti.get("Ore cantieri");
  const verifiche = sorgenti.get("Verifiche");
  const tables: HrExportTable[] = [];
  if (hr) tables.push(copiaTabella(hr, riferimenti));
  if (ore) tables.push(...cantieri(ore, riferimenti, sorgenti.get("Da attribuire")));
  if (!hr && !ore) {
    const anagrafica = sorgenti.get("Anagrafica");
    if (anagrafica) tables.push(copiaTabella(anagrafica, riferimenti));
    const organizzazione = sorgenti.get("Organizzazione");
    if (organizzazione) tables.push(copiaTabella(organizzazione, riferimenti, ["nome", "cognome", "mansione", "reparto", "sede", "stato"]));
  }
  if (verifiche?.rows.length) {
    const conteggi = new Map<string, number>();
    for (const r of verifiche.rows) {
      const tipo = typeof r.tipo === "string" && r.tipo ? r.tipo : "Tipo non disponibile";
      conteggi.set(tipo, (conteggi.get(tipo) ?? 0) + 1);
    }
    tables.push({ name: "Verifiche", title: "Verifiche riportate nel prospetto",
      columns: [campo("tipo", "Tipo di verifica", 50, "text"), campo("conteggio", "Occorrenze", 18)],
      rows: [...conteggi].map(([tipo, conteggio]) => ({ tipo, conteggio })), totalKeys: ["conteggio"] });
  }
  const mese = sorgenti.get("Mese");
  if (perCommessa && mese && ore && sorgenti.has("Totali commesse")) {
    const commesse = sorgenti.get("Totali commesse")!;
    const apertura = [copiaTabella(mese, riferimenti), copiaTabella(commesse, riferimenti)];
    const altre = tables.filter(t => t.name === "Da attribuire" || t.name === "Verifiche");
    const costi = tables.find(t => t.name === "Ore cantieri");
    if (costi?.columns.some(c => c.key === "costo") && costi.rows.length) apertura.push(costi);
    const schede = schedeDipendenti(mese, sorgenti);
    const notes = [
      "Le ore di cantiere non si sommano alle presenze. Ogni giorno lavorato conta una volta anche se diviso tra più cantieri.",
      "Le ore di presenza comprendono i dati disponibili. Giorni di cantiere e cantieri distinti contano solo le ore approvate e attribuite.",
      ...pack.notes.filter(n => /controllo completo|costi storici mancanti|Codice fiscale|non disponibile/i.test(n)),
    ];
    return { ...pack, title: "Ore e presenze per commessa", compactPdf: true, notes, tables: [...apertura, ...altre, ...schede] };
  }
  return { ...pack, title: "Sintesi mensile del personale", compactPdf: true, notes: [...pack.notes], tables };
}

export function schedeDipendenti(mese: HrExportTable, sorgenti: Map<string, HrExportTable>): HrExportTable[] {
  const sezioni = ["Commesse per persona", "Settimane", "Giorni per commessa", "Assenze e controlli"];
  const gruppi = sezioni.map(nome => {
    const fonte = sorgenti.get(nome);
    if (!fonte) throw new Error(`Dati mancanti per la scheda individuale · ${nome}`);
    const perId = new Map<string, Riga[]>();
    for (const r of fonte.rows) {
      const id = String(r.profiloId);
      const righe = perId.get(id) ?? [];
      righe.push(r);
      perId.set(id, righe);
    }
    return { fonte, perId };
  });
  const schede: HrExportTable[] = [];
  for (const [indice, r] of mese.rows.entries()) {
    const persona = String(r.persona);
    const intestazione = [persona, "Matricola " + (r.matricola || "—"), r.mansione || "Mansione non indicata"].join("   ·   ");
    const aggiungi = (fonte: HrExportTable, righe: Riga[], titolo: string, apertura = false) => {
      const columns = fonte.columns.filter(c => !c.hidden && !["persona", "matricola", "mansione"].includes(c.key));
      schede.push({ name: fonte.name + " " + (indice + 1), title: titolo, nuovaPagina: apertura, columns,
        rows: righe.map(r => Object.fromEntries(columns.map(c => [c.key, r[c.key] ?? null]))),
        totalKeys: !apertura && righe.length > 1 ? fonte.totalKeys : undefined });
    };
    aggiungi(mese, [r], intestazione, true);
    for (const { fonte, perId } of gruppi) {
      const righe = perId.get(String(r.profiloId));
      if (!righe?.length) continue;
      const titolo = fonte.name === "Commesse per persona" ? "Totali per commessa" :
        fonte.name === "Settimane" ? "Settimane · Giorni e cantieri con ore approvate" :
        fonte.name === "Giorni per commessa" ? "Dettaglio giornaliero" : fonte.title;
      aggiungi(fonte, righe, persona + "   /   " + titolo);
    }
  }
  return schede;
}

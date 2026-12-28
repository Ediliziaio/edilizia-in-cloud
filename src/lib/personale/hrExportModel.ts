import { anomalieCella, causaleGiornata, periodoMensile, type RigaMensile } from "./hrMensile";
import { prospettoCommesse } from "./hrCommesse";
import type { DailyHoursOrder, DailyHoursLine, DailyHoursUnassigned } from "@/lib/orders/dailyHours";
import type { OstacoloHrMensile } from "@/hooks/useHrMensile";
import type { HrExportPackage, HrExportColumn, HrExportTable } from "./hrExportDocuments";
import type { Holiday } from "./calendarioLavorativo";
import { preparaFoglioPresenze } from "./hrFoglioPresenze";
import { statoPresenzaHr } from "./presenze";

export type DestinatarioHrExport = "consulente" | "commercialista" | "cantiere" | "anagrafica";
export interface AnagraficaHrExport {
  id: string; company_id: string; nome: string; cognome: string; employee_id: string | null;
  codice_fiscale: string | null; matricola: string | null; tipo_contratto: string | null;
  data_assunzione: string | null; data_cessazione: string | null; ore_settimanali: number | null;
  ore_giornaliere: number | null; livello_ccnl: string | null; ccnl: string | null; mansione: string | null;
  reparto: string | null; sede_id: string | null; attivo: boolean | null;
}
export interface InputPacchettoHr {
  companyId: string; companyName: string; month: string; state: string; revision: number | null;
  recipient: DestinatarioHrExport; generatedAt: string;
  people: AnagraficaHrExport[]; rows: RigaMensile[]; siteLines: DailyHoursLine[];
  unassigned: DailyHoursUnassigned[]; orders: Map<string, string>; sites: Map<string, string>;
  dettagliCommesse?: ReadonlyMap<string, DailyHoursOrder>;
  canReadSites: boolean; canReadCosts: boolean; obstacles: OstacoloHrMensile[];
  preflightComplete: boolean;
  /** Calendario dell'azienda: patrono e chiusure in grigio sul foglio presenze. */
  festivita?: readonly Holiday[];
}

export function preparaPacchettoHr(input: InputPacchettoHr): HrExportPackage {
  return costruisciPacchetto(input);
}

const numero = (value: unknown) => value != null && typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const col = (key: string, label: string, type: HrExportColumn["type"] = "text", width = 22): HrExportColumn => ({ key, label, type, width });
const id: HrExportColumn = { key: "profiloId", label: "ID profilo", hidden: true, width: 38 };
const nome = [col("cognome", "Cognome"), col("nome", "Nome")];
const somma = (rows: Record<string, string | number | null>[], key: string) => {
  if (!rows.length || rows.some(r => r[key] == null)) return null;
  return Math.round(rows.reduce((n, r) => n + Number(r[key]), 0) * 100) / 100;
};
const cause: Record<string, string> = {
  calendario: "Calendario o assunzione da completare", giornata_mancante: "Giornata senza registrazione",
  rapportino_da_consolidare: "Ore di cantiere da consolidare in giornata HR",
  giornata_hr: "Giornata HR da verificare", timbratura_orfana: "Timbratura da consolidare",
  richiesta: "Richiesta HR in attesa", assenza_rapportino: "Ore di cantiere su giornata di assenza",
  rapportino_attesa: "Rapportino in attesa", rapportino_senza_persona: "Ore senza nominativo",
  profilo_ambiguo: "Collegamento del profilo da verificare",
};
function costruisciPacchetto(input: InputPacchettoHr): HrExportPackage {
  const { companyId, people, rows, recipient } = input;
  if (!/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$|^2200-(0[1-9]|1[0-2])$/.test(input.month)) throw new Error("Periodo del prospetto non valido.");
  const periodo = periodoMensile(input.month);
  const controllaData = (data: string) => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(data) ? new Date(`${data}T12:00:00Z`) : new Date(Number.NaN);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== data || data < periodo.inizio || data > periodo.fine) {
      throw new Error("Il prospetto contiene una data non valida o fuori dal periodo.");
    }
  };
  if (!companyId || people.some(p => p.company_id !== companyId) || new Set(people.map(p => p.id)).size !== people.length) {
    throw new Error("Anagrafiche non coerenti con l’azienda selezionata.");
  }
  const ids = new Map(people.map(p => [p.id, p]));
  if (new Set(rows.map(r => r.persona.id)).size !== rows.length || new Set(input.siteLines.map(r => r.key)).size !== input.siteLines.length) throw new Error("Il prospetto contiene registrazioni duplicate.");
  if (rows.some(r => !ids.has(r.persona.id))) throw new Error("Le anagrafiche del prospetto sono incomplete.");
  if ((recipient === "cantiere" || recipient === "commercialista") && !input.canReadSites) throw new Error("Lettura dei cantieri non consentita.");
  if (recipient === "commercialista" && !input.canReadCosts) throw new Error("Lettura dei costi non consentita.");
  const fields = people.map(p => ({
    profiloId: p.id, cognome: p.cognome, nome: p.nome, matricola: p.matricola, codiceFiscale: p.codice_fiscale,
    assunzione: p.data_assunzione, cessazione: p.data_cessazione, contratto: p.tipo_contratto,
    mansione: p.mansione, reparto: p.reparto, sede: p.sede_id ? input.sites.get(p.sede_id) ?? "Sede non disponibile" : null,
    livello: p.livello_ccnl, ccnl: p.ccnl, oreSettimanali: numero(p.ore_settimanali), oreGiornaliere: numero(p.ore_giornaliere),
    stato: p.attivo == null ? null : p.attivo ? "Attivo" : "Non attivo",
  }));
  const tables: HrExportTable[] = [
    { name: "Anagrafica", title: "Anagrafica e rapporto di lavoro", columns: [id, ...nome,
      col("matricola", "Matricola", "text", 15), col("codiceFiscale", "Codice fiscale", "text", 23),
      col("assunzione", "Assunzione", "date", 16), col("cessazione", "Cessazione", "date", 16), col("contratto", "Tipo contratto", "text", 25)], rows: fields },
    { name: "Organizzazione", title: "Organizzazione e orario contrattuale", columns: [id, ...nome,
      col("mansione", "Mansione", "text", 30), col("reparto", "Reparto"), col("sede", "Sede", "text", 30),
      col("ccnl", "CCNL", "text", 25), col("livello", "Livello CCNL", "text", 16), col("oreSettimanali", "Ore settimanali", "number", 18),
      col("oreGiornaliere", "Ore giornaliere", "number", 18), col("stato", "Stato", "text", 15)], rows: fields },
  ];
  if (recipient === "cantiere") {
    tables.splice(0, tables.length, { name: "Organizzazione", title: "Persone del cantiere", columns: [id, ...nome,
      col("mansione", "Mansione", "text", 30), col("reparto", "Reparto"), col("sede", "Sede", "text", 30)],
      rows: fields.map(p => ({ profiloId: p.profiloId, cognome: p.cognome, nome: p.nome, mansione: p.mansione, reparto: p.reparto, sede: p.sede })) });
  }
  const notes = [
    "Le anagrafiche riportano i dati attualmente presenti nel profilo. Le registrazioni riguardano il periodo indicato.",
    "Le ore HR e le ore dei cantieri sono fonti distinte: non vanno sommate fra loro.",
    "Le giornate rilevate dai soli rapportini di cantiere sono riportate con le loro ore, ma senza valore HR: vanno consolidate prima della chiusura del mese.",
    "I campi mancanti restano vuoti. Le causali e i dati segnalati richiedono verifica.",
  ];
  const cfMancanti = people.filter(p => !p.codice_fiscale?.trim()).length;
  if (cfMancanti && recipient !== "cantiere") notes.push(`Codice fiscale mancante · ${cfMancanti} ${cfMancanti === 1 ? "profilo" : "profili"}.`);
  const giornate: Record<string, string | number | null>[] = [];
  const dataGenerazione = new Date(input.generatedAt);
  if (!Number.isFinite(dataGenerazione.getTime())) throw new Error("Data di generazione non valida.");
  const parti = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(dataGenerazione);
  const parte = (tipo: string) => parti.find(p => p.type === tipo)?.value;
  const oggi = `${parte("year")}-${parte("month")}-${parte("day")}`;
  for (const r of rows) for (const [data, cella] of [...r.celle].sort(([a], [b]) => a.localeCompare(b))) {
    controllaData(data);
    if (!input.canReadSites && cella.oreCantiere.length) throw new Error("Lettura dei cantieri non consentita.");
    const g = cella.giornata;
    if (g && (g.company_id !== companyId || g.profilo_id !== r.persona.id || g.data !== data)) throw new Error("Giornata non coerente con l’azienda o la persona del prospetto.");
    const richieste = cella.richieste.filter(x => x.stato === "approvata");
    // Una giornata con sole ore di cantiere è comunque una giornata lavorata: va nel
    // prospetto, dichiarata come non consolidata, non taciuta.
    if (!g && !richieste.length && !cella.timbrature.length && !cella.oreCantiere.length) continue;
    const totale = numero(g?.ore_lavorate), extra = numero(g?.ore_straordinario);
    const valido = totale != null && extra != null && extra <= totale;
    const motivi = anomalieCella(cella, oggi).filter(motivo => motivo !== "Da consolidare");
    if (!g) motivi.push("Giornata HR da consolidare");
    if (g && !valido) motivi.push("Ore ordinarie o straordinarie da verificare");
    const richiestaSingola = richieste.filter(x => x.data_inizio === data && x.data_fine === data);
    const arrotonda = (n: number) => Math.round(n * 100) / 100;
    const cantiereApprovate = arrotonda(cella.oreCantiere.filter(x => !x.pending).reduce((n, x) => n + x.hours, 0));
    const cantiereAttesa = arrotonda(cella.oreCantiere.filter(x => x.pending).reduce((n, x) => n + x.hours, 0));
    giornate.push({ profiloId: r.persona.id, cognome: r.persona.cognome, nome: r.persona.nome,
      data, ordinarie: valido ? Math.round((totale - extra) * 100) / 100 : null,
      straordinarie: extra, totale, causale: g ? statoPresenzaHr(causaleGiornata(cella) ?? g.stato).label : richieste.map(x => statoPresenzaHr(x.tipo).label).join(", ") || "Da consolidare",
      ...(recipient === "commercialista" ? {
        mancanti: numero(g?.ore_mancanti),
        assenze: [...new Set(richieste.map(x => statoPresenzaHr(x.tipo).label))].join(", "),
      } : {}),
      oreCausale: richiestaSingola.length === 1 ? numero(richiestaSingola[0].ore_richieste) : null,
      cantiere: cella.oreCantiere.length ? cantiereApprovate : null,
      cantiereAttesa: cella.oreCantiere.length ? cantiereAttesa : null,
      fonte: g ? g.source === "campo" ? "Rapportino approvato" : "Giornata HR consolidata" : cella.oreCantiere.length ? "Rilevata dai rapportini di cantiere" : "Da consolidare",
      verifica: [...new Set(motivi)].join(" · "),
      registrata: g ? 1 : 0, rilevata: 1, segnalata: motivi.length ? 1 : 0 });
  }
  if (recipient === "consulente" || recipient === "commercialista") {
    const sommaPerPersona = (key: string, label: string): HrExportColumn => ({ ...col(key, label, "number", 18),
      sumIf: { sourceTable: "Giornate", sourceMatchKey: "profiloId", sourceValueKey:
        key === "giornate" ? "registrata" : key === "rilevate" ? "rilevata" : key === "verifiche" ? "segnalata" : key, matchKey: "profiloId" } });
    const perProfilo = new Map<string, typeof giornate>();
    for (const g of giornate) {
      const key = String(g.profiloId);
      const gruppo = perProfilo.get(key);
      if (gruppo) gruppo.push(g);
      else perProfilo.set(key, [g]);
    }
    const riepilogo = fields.map(p => {
      const giorni = perProfilo.get(p.profiloId) ?? [];
      const rapporti = giorni.filter(g => g.cantiere != null);
      return { profiloId: p.profiloId, cognome: p.cognome, nome: p.nome, codiceFiscale: p.codiceFiscale,
        cantiere: somma(rapporti, "cantiere"), cantiereAttesa: somma(rapporti, "cantiereAttesa"),
        giornate: giorni.reduce((n, g) => n + Number(g.registrata), 0),
        rilevate: giorni.length, ordinarie: somma(giorni, "ordinarie"),
        straordinarie: somma(giorni, "straordinarie"), totale: somma(giorni, "totale"), verifiche: giorni.reduce((n, g) => n + Number(g.segnalata), 0) };
    });
    tables.push({ name: "Riepilogo", title: "Riepilogo presenze per il periodo", columns: [id, ...nome,
      col("codiceFiscale", "Codice fiscale", "text", 23),
      sommaPerPersona("rilevate", "Giornate rilevate"), sommaPerPersona("giornate", "Di cui consolidate HR"),
      sommaPerPersona("ordinarie", "Ore ordinarie"), sommaPerPersona("straordinarie", "Straordinari inclusi"),
      sommaPerPersona("totale", "Ore HR totali"), sommaPerPersona("verifiche", "Giornate segnalate"),
      ...(input.canReadSites ? [sommaPerPersona("cantiere", "Ore di cantiere approvate"),
        sommaPerPersona("cantiereAttesa", "Ore di cantiere in attesa")] : [])], rows: riepilogo,
      totalKeys: ["rilevate", "giornate", "ordinarie", "straordinarie", "totale", "verifiche"] });
    tables.push({ name: "Giornate", title: "Dettaglio giornaliero delle presenze", columns: [id, ...nome,
      col("data", "Data", "date", 16), col("ordinarie", "Ore ordinarie", "number", 18),
      col("straordinarie", "Straordinari inclusi", "number", 20), col("totale", "Ore HR totali", "number", 18),
      col("causale", "Causale", "text", 22), col("oreCausale", "Ore causale documentate", "number", 23),
      col("cantiere", "Ore di cantiere approvate", "number", 24),
      col("cantiereAttesa", "Ore di cantiere in attesa", "number", 21),
      col("fonte", "Fonte", "text", 32), col("verifica", "Da verificare", "text", 45),
      { ...col("registrata", "Giornata HR registrata", "number"), hidden: true },
      { ...col("rilevata", "Giornata rilevata", "number"), hidden: true },
      { ...col("segnalata", "Giornata segnalata", "number"), hidden: true }], rows: giornate,
      totalKeys: ["ordinarie", "straordinarie", "totale", "cantiere", "cantiereAttesa"] });
  }
  if (recipient === "cantiere" || recipient === "commercialista") {
    notes.push("Le ore in attesa richiedono approvazione o completamento della valorizzazione nel registro di cantiere.");
    const attribuite = new Map(rows.flatMap(r => [...r.celle.values()].flatMap(c => c.oreCantiere.map(l => [l.key, r.persona.id] as const))));
    const nomi = new Map(people.map(p => [p.id, p]));
    const cantiere = input.siteLines.map(r => {
      controllaData(r.day);
      const p = nomi.get(attribuite.get(r.key) ?? "");
      return { profiloId: p?.id ?? null, cognome: p?.cognome ?? "Da verificare", nome: p?.nome ?? null,
        data: r.day, commessa: input.orders.get(r.orderId) ?? "Commessa non disponibile", attivita: r.activity ?? null,
        ore: numero(r.hours), stato: r.pending ? "In attesa" : "Approvato", fonte: r.office ? "Ufficio" : "Rapportino",
        ...(recipient === "commercialista" && input.canReadCosts ? { costo: !r.pending ? numero(r.cost) : null } : {}) };
    });
    const columns = [id, ...nome, col("data", "Data", "date", 16), col("commessa", "Commessa", "text", 40),
      col("attivita", "Attività", "text", 40), col("ore", "Ore cantiere", "number", 18), col("stato", "Stato", "text", 18), col("fonte", "Fonte", "text", 18)];
    if (recipient === "commercialista") columns.push(col("costo", "Costo storico approvato", "number", 25));
    tables.push({ name: "Ore cantieri", title: "Ore attribuite ai cantieri", columns, rows: cantiere, totalKeys: ["ore"] });
    if (recipient === "commercialista" && cantiere.some(r => r.stato === "Approvato" && r.costo == null)) notes.push("Sono presenti costi storici mancanti: il prospetto non costituisce un totale completo del costo della manodopera.");
    if (recipient === "commercialista") {
      tables.unshift(...prospettoCommesse(input, attribuite, giornate));
      notes.push("I giorni lavorati comprendono le date con ore di presenza o di cantiere approvate, una sola volta. Le ore di presenza includono solo le registrazioni disponibili.");
      notes.push("Le settimane vanno da lunedì a domenica, limitatamente al mese scelto. Ogni commessa conta una volta per dipendente e settimana. I conteggi settimanali e giornalieri per commessa escludono le ore senza profilo.");
    }
    input.unassigned.forEach(r => controllaData(r.day));
    if (input.unassigned.length) tables.push({ name: "Da attribuire", title: "Ore senza attribuzione personale", columns: [
      col("data", "Data", "date", 16), col("commessa", "Commessa", "text", 45), col("ore", "Ore complessive", "number", 20),
      col("persone", "Persone", "number", 18), col("stato", "Stato", "text", 20)], rows: input.unassigned.map(r => ({
        data: r.day, commessa: input.orders.get(r.orderId) ?? "Commessa non disponibile", ore: r.hours,
        persone: r.count, stato: r.pending ? "In attesa" : "Da attribuire" })) });
  }
  if (recipient !== "anagrafica") {
    input.obstacles.forEach(o => { if (o.data) controllaData(o.data); });
    const verifiche = input.obstacles.filter(o => (!o.profilo_id || ids.has(o.profilo_id)) &&
      (recipient !== "cantiere" || ["rapportino_attesa", "rapportino_senza_persona", "profilo_ambiguo"].includes(o.tipo))).map(o => {
      const p = ids.get(o.profilo_id ?? "");
      return { tipo: cause[o.tipo] ?? "Da verificare", persona: p ? `${p.cognome} ${p.nome}` : "Verifica del periodo",
        data: o.data, commessa: recipient !== "consulente" && o.order_id ? input.orders.get(o.order_id) ?? "Commessa non disponibile" : null };
    });
    if (verifiche.length) tables.push({ name: "Verifiche", title: "Verifiche prima della chiusura", columns: [
      col("tipo", "Tipo di verifica", "text", 45), col("persona", "Persona / ambito", "text", 30),
      col("data", "Data", "date", 16), col("commessa", "Commessa", "text", 45)], rows: verifiche });
    if (!input.preflightComplete) notes.push("Il controllo completo di chiusura non è disponibile o è parziale. Le informazioni esportate non attestano la validazione del mese.");
  }
  const foglio = recipient !== "consulente" ? undefined : preparaFoglioPresenze({
    month: input.month, rows, oggi, controlloCompleto: input.preflightComplete, festivita: input.festivita,
    codici: new Map(people.map(p => [p.id, p.matricola?.trim() || p.codice_fiscale?.trim() || ""])),
    mancanti: new Set(input.obstacles.filter(o => o.tipo === "giornata_mancante" && o.profilo_id && o.data).map(o => `${o.profilo_id}|${o.data}`)),
  });
  const destinatari: Record<DestinatarioHrExport, string> = { consulente: "Consulente del lavoro", commercialista: "Commercialista — manodopera", cantiere: "Responsabile di cantiere", anagrafica: "Anagrafica del personale" };
  return { companyName: input.companyName, month: input.month, state: input.state, revision: input.revision,
    recipient: destinatari[recipient], generatedAt: input.generatedAt, notes, tables, ...(foglio ? { foglio } : {}) };
}

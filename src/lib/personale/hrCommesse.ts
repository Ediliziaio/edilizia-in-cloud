import type { HrExportColumn, HrExportTable } from "./hrExportDocuments";
import type { InputPacchettoHr } from "./hrExportModel";
import { etichetteAnagraficheHr } from "./hrAnagraficheControllo";
import { periodoMensile } from "./hrMensile";

type Ore = { approvate: number; attesa: number };
type Settimana = Ore & { profiloId: string; persona: string; periodo: string; giorni: Set<string>; cantieri: Set<string> };
type Giorno = Ore & { profiloId: string; persona: string; data: string; codice: string | null; commessa: string; indirizzo: string | null };

const persona: HrExportColumn = { key: "persona", label: "Dipendente", width: 30, pdfWidth: 120 };
const ore: HrExportColumn[] = [
  { key: "approvate", label: "Ore approvate", type: "number", width: 18, pdfWidth: 68, pdfDecimals: 2 },
  { key: "attesa", label: "Ore in attesa", type: "number", width: 17, pdfWidth: 64, pdfDecimals: 2 },
];

function settimaneDelMese(mese: string) {
  const date = periodoMensile(mese).giorni;
  const periodi = new Map<string, string>();
  const breve = (data: string) => data.slice(8) + "/" + data.slice(5, 7);
  for (let i = 0; i < date.length;) {
    const giorno = new Date(date[i] + "T00:00:00Z").getUTCDay();
    const fine = Math.min(i + (7 - giorno) % 7, date.length - 1);
    const periodo = breve(date[i]) + " – " + breve(date[fine]);
    while (i <= fine) periodi.set(date[i++], periodo);
  }
  return periodi;
}

/** Solo righe già validate e collegate a un profilo della selezione. */
export function prospettoCommesse(input: InputPacchettoHr, attribuite: ReadonlyMap<string, string>, presenze: HrExportTable["rows"]): HrExportTable[] {
  const nomi = etichetteAnagraficheHr(input.people.map(({ id, nome, cognome }) => ({ id, nome, cognome })));
  const periodi = settimaneDelMese(input.month);
  const settimane = new Map<string, Settimana>();
  const giorni = new Map<string, Giorno>();
  type Gruppo = Ore & { giorni: Set<string>; codice: string | null; commessa: string; indirizzo: string | null; profiloId?: string; persona?: string };
  const perCommessa = new Map<string, Gruppo>();
  const perPersona = new Map<string, Gruppo>();
  const persone = new Map(input.people.map(p => [p.id, {
    profiloId: p.id, persona: nomi.get(p.id)!, matricola: p.matricola, mansione: p.mansione,
    giorni: new Set<string>(), cantieri: new Set<string>(), approvate: 0, attesa: 0,
    consolidate: 0, totale: 0, extra: 0, verifiche: 0,
  }]));
  for (const r of input.siteLines) {
    const id = attribuite.get(r.key);
    if (!id) continue;
    const persona = nomi.get(id)!;
    const mese = persone.get(id)!;
    if (!Number.isFinite(r.hours) || r.hours < 0) throw new Error("Ore di cantiere non valide.");
    const periodo = periodi.get(r.day)!;
    const settimana = JSON.stringify([id, periodo]);
    const chiave = JSON.stringify([id, r.day, r.orderId]);
    const sito = input.dettagliCommesse?.get(r.orderId);
    const s = settimane.get(settimana) ?? { profiloId: id, persona, periodo, giorni: new Set<string>(), cantieri: new Set<string>(), approvate: 0, attesa: 0 };
    const dati = { codice: sito?.code || null,
      commessa: sito?.description || input.orders.get(r.orderId) || "Commessa non disponibile",
      indirizzo: sito?.address || null };
    const g = giorni.get(chiave) ?? { ...dati, profiloId: id, persona, data: r.day, approvate: 0, attesa: 0 };
    const commessa = perCommessa.get(r.orderId) ?? { ...dati, giorni: new Set<string>(), approvate: 0, attesa: 0 };
    const coppia = JSON.stringify([id, r.orderId]);
    const quota = perPersona.get(coppia) ?? { ...dati, profiloId: id, persona, giorni: new Set<string>(), approvate: 0, attesa: 0 };
    const campo = r.pending ? "attesa" : "approvate";
    for (const gruppo of [s, g, mese, commessa, quota]) gruppo[campo] += r.hours;
    if (!r.pending && r.hours > 0) {
      for (const gruppo of [s, mese, commessa, quota]) gruppo.giorni.add(r.day);
      s.cantieri.add(r.orderId);
      mese.cantieri.add(r.orderId);
    }
    perCommessa.set(r.orderId, commessa);
    perPersona.set(coppia, quota);
    settimane.set(settimana, s);
    giorni.set(chiave, g);
  }
  const ordine = new Intl.Collator("it", { numeric: true });
  const righe = [...settimane.values()].map(({ giorni, cantieri, ...s }) => ({
    ...s, giorni: giorni.size, cantieri: cantieri.size,
  })).sort((a, b) => ordine.compare(a.persona, b.persona) || ordine.compare(a.periodo, b.periodo));
  const dettaglio = [...giorni.values()].sort((a, b) => ordine.compare(a.persona, b.persona) ||
    a.data.localeCompare(b.data) || ordine.compare(a.codice || a.commessa, b.codice || b.commessa));
  const controlli: HrExportTable["rows"] = [];
  const mancanti = new Map(input.obstacles.filter(o => o.tipo === "giornata_mancante" && o.profilo_id && o.data)
    .map(o => [JSON.stringify([o.profilo_id, o.data]), o]));
  for (const g of presenze) {
    const p = persone.get(String(g.profiloId))!;
    const motivi: string[] = [];
    mancanti.delete(JSON.stringify([p.profiloId, g.data]));
    if (typeof g.totale === "number") {
      p.consolidate++;
      p.totale += g.totale;
      if (g.totale > 0) p.giorni.add(String(g.data));
      if (typeof g.straordinarie === "number" && g.straordinarie <= g.totale) p.extra += g.straordinarie;
      else p.extra = NaN;
    } else {
      motivi.push(g.registrata ? "Ore mancanti" : "Presenza da consolidare");
    }
    if (Number(g.mancanti) > 0 && !motivi.includes("Ore mancanti")) motivi.push("Ore mancanti");
    if (Number(g.cantiereAttesa) > 0) motivi.push("Ore da approvare");
    const differenza = typeof g.totale === "number" ? Math.round((g.totale - Number(g.cantiere)) * 100) / 100 : null;
    if (Number(g.totale) > 0 && g.cantiere == null) motivi.push("Senza cantiere");
    else if (differenza) motivi.push(differenza > 0 ? "Ore non coperte dai cantieri approvati" : "Ore di cantiere superiori alle presenze");
    if (g.verifica && !motivi.length) motivi.push("Verificare la giornata");
    if (motivi.length) p.verifiche++;
    if (motivi.length || g.causale !== "Presente" || g.assenze) controlli.push({
      profiloId: p.profiloId, persona: p.persona, data: g.data, causale: g.assenze || g.causale,
      oreCausale: g.oreCausale, totale: g.totale, mancanti: g.mancanti, approvate: g.cantiere, attesa: g.cantiereAttesa,
      differenza, motivo: motivi.join(" · "),
    });
  }
  for (const o of mancanti.values()) {
    const p = persone.get(o.profilo_id!);
    if (!p) continue;
    p.verifiche++;
    controlli.push({ profiloId: p.profiloId, persona: p.persona, data: o.data, motivo: "Giornata senza registrazione" });
  }
  controlli.sort((a,b) => ordine.compare(String(a.persona), String(b.persona)) || String(a.data).localeCompare(String(b.data)));
  const numero = (key: string, label: string, pdfWidth = 62): HrExportColumn => ({ key, label, type: "number", width: 18, pdfWidth, pdfDecimals: 2 });
  const datiCommessa: HrExportColumn[] = [
    { key: "codice", label: "Codice", width: 18, pdfWidth: 72 },
    { key: "commessa", label: "Nome commessa", width: 34, pdfWidth: 136 },
    { key: "indirizzo", label: "Indirizzo cantiere", width: 46, pdfWidth: 145 },
  ];
  const data: HrExportColumn = { key: "data", label: "Data", type: "date", width: 16, pdfWidth: 66 };
  const riparto = (gruppi: Map<string, Gruppo>, individuale: boolean): HrExportTable => ({
    name: individuale ? "Commesse per persona" : "Totali commesse",
    title: individuale ? "Giorni e ore per dipendente e commessa" : "Totali per commessa · Giorni distinti con ore approvate",
    columns: [...(individuale ? [persona] : []), ...datiCommessa, numero("giorni", "Giorni"), ...ore],
    rows: [...gruppi.values()].sort((a,b) => ordine.compare(a.persona ?? "", b.persona ?? "") ||
      ordine.compare(a.codice || a.commessa, b.codice || b.commessa)).map(({ giorni, ...r }) => ({ ...r, giorni: giorni.size })),
    freezeColumns: 1, totalKeys: ["approvate", "attesa"],
  });
  return [
    { name: "Mese", title: "Riepilogo mensile · Gli straordinari sono inclusi nelle ore di presenza",
      columns: [persona, { key: "matricola", label: "Matricola", width: 16 }, { key: "mansione", label: "Mansione", width: 23 },
        numero("giorni", "Giorni lavorati"), numero("cantieri", "Cantieri"), numero("totale", "Ore presenza"),
        numero("extra", "Straordinari"), ...ore, numero("verifiche", "Giorni da verificare")],
      rows: [...persone.values()].map(({ giorni, cantieri, consolidate, totale, extra, ...p }) => ({
        ...p, giorni: giorni.size, cantieri: cantieri.size, totale: consolidate ? totale : null,
        extra: consolidate && Number.isFinite(extra) ? extra : null,
      })), freezeColumns: 1, totalKeys: ["totale", "extra", "approvate", "attesa"] },
    riparto(perCommessa, false), riparto(perPersona, true),
    { name: "Assenze e controlli", title: "Assenze e controlli · Differenza = ore di presenza meno ore approvate in cantiere",
      columns: [persona, data, { key: "causale", label: "Causale", width: 24, pdfWidth: 75 }, numero("oreCausale", "Ore causale", 42),
        numero("totale", "Ore presenza", 48), numero("mancanti", "Ore mancanti", 48), ...ore, numero("differenza", "Differenza", 52),
        { key: "motivo", label: "Da verificare", width: 48, pdfWidth: 138 }], rows: controlli, freezeColumns: 2 },
    { name: "Settimane", title: "Ore settimanali per dipendente · Giorni e cantieri con ore approvate",
      columns: [persona, { key: "periodo", label: "Settimana", width: 21 },
        { key: "giorni", label: "Giorni lavorati", type: "number", width: 19 },
        { key: "cantieri", label: "Cantieri distinti", type: "number", width: 20 }, ...ore],
      rows: righe, freezeColumns: 1, totalKeys: ["approvate", "attesa"] },
    { name: "Giorni per commessa", title: "Ore giornaliere per dipendente e commessa",
      columns: [persona, data, ...datiCommessa, ...ore],
      rows: dettaglio, freezeColumns: 2, totalKeys: ["approvate", "attesa"] },
  ];
}

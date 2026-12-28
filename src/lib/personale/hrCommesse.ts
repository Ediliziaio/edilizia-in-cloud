import type { HrExportColumn, HrExportTable } from "./hrExportDocuments";
import type { InputPacchettoHr } from "./hrExportModel";
import { etichetteAnagraficheHr } from "./hrAnagraficheControllo";
import { periodoMensile } from "./hrMensile";

type Ore = { approvate: number | null; attesa: number | null };
type Settimana = Ore & { persona: string; periodo: string; giorni: Set<string>; cantieri: Set<string> };
type Giorno = Ore & { persona: string; data: string; codice: string | null; commessa: string; indirizzo: string | null };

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
export function prospettoCommesse(input: InputPacchettoHr, attribuite: ReadonlyMap<string, string>): HrExportTable[] {
  const nomi = etichetteAnagraficheHr(input.people.map(({ id, nome, cognome }) => ({ id, nome, cognome })));
  const periodi = settimaneDelMese(input.month);
  const settimane = new Map<string, Settimana>();
  const giorni = new Map<string, Giorno>();
  for (const r of input.siteLines) {
    const id = attribuite.get(r.key);
    if (!id) continue;
    const persona = nomi.get(id)!;
    const periodo = periodi.get(r.day)!;
    const settimana = JSON.stringify([id, periodo]);
    const chiave = JSON.stringify([id, r.day, r.orderId]);
    const sito = input.dettagliCommesse?.get(r.orderId);
    const s = settimane.get(settimana) ?? { persona, periodo, giorni: new Set<string>(), cantieri: new Set<string>(), approvate: 0, attesa: 0 };
    const g = giorni.get(chiave) ?? { persona, data: r.day, codice: sito?.code || null,
      commessa: sito?.description || input.orders.get(r.orderId) || "Commessa non disponibile",
      indirizzo: sito?.address || null, approvate: 0, attesa: 0 };
    const campo = r.pending ? "attesa" : "approvate";
    for (const gruppo of [s, g]) {
      const prima = gruppo[campo];
      gruppo[campo] = prima != null && Number.isFinite(r.hours) && r.hours >= 0 ? prima + r.hours : null;
    }
    if (!r.pending && r.hours > 0) {
      s.giorni.add(r.day);
      s.cantieri.add(r.orderId);
    }
    settimane.set(settimana, s);
    giorni.set(chiave, g);
  }
  const ordine = new Intl.Collator("it", { numeric: true });
  const righe = [...settimane.values()].map(({ giorni, cantieri, ...s }) => ({
    ...s, giorni: giorni.size, cantieri: cantieri.size,
  })).sort((a, b) => ordine.compare(a.persona, b.persona) || ordine.compare(a.periodo, b.periodo));
  const dettaglio = [...giorni.values()].sort((a, b) => ordine.compare(a.persona, b.persona) ||
    a.data.localeCompare(b.data) || ordine.compare(a.codice || a.commessa, b.codice || b.commessa));
  return [
    { name: "Settimane", title: "Ore settimanali per dipendente · Giorni e cantieri con ore approvate",
      columns: [persona, { key: "periodo", label: "Settimana", width: 21 },
        { key: "giorni", label: "Giorni lavorati", type: "number", width: 19 },
        { key: "cantieri", label: "Cantieri distinti", type: "number", width: 20 }, ...ore],
      rows: righe, freezeColumns: 1, totalKeys: ["approvate", "attesa"] },
    { name: "Giorni per commessa", title: "Ore giornaliere per dipendente e commessa",
      columns: [persona, { key: "data", label: "Data", type: "date", width: 16, pdfWidth: 66 },
        { key: "codice", label: "Codice", width: 18, pdfWidth: 72 },
        { key: "commessa", label: "Nome commessa", width: 34, pdfWidth: 136 },
        { key: "indirizzo", label: "Indirizzo cantiere", width: 46, pdfWidth: 145 }, ...ore],
      rows: dettaglio, freezeColumns: 2, totalKeys: ["approvate", "attesa"] },
  ];
}

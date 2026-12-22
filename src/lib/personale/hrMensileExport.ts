import { exportToCSV, type CsvColumn } from "@/lib/csvExport";
import { statoPresenzaHr } from "@/lib/personale/presenze";
import { anomalieCella, causaleGiornata, type RigaMensile } from "@/lib/personale/hrMensile";
import type { DailyHoursLine, DailyHoursUnassigned } from "@/lib/orders/dailyHours";

export type DestinatarioMensile = "consulente" | "cantiere" | "titolare" | "dipendente";
export type MetadatiMensili = { mese: string; stato: string; revisione: number | null };
type RigaCsv = Record<string, string>;
const numero = (value: number | null | undefined) => value == null ? "" : value.toLocaleString("it-IT", { maximumFractionDigits: 2, useGrouping: false });

const METADATI: CsvColumn[] = [
  { key: "periodo", label: "Periodo" },
  { key: "statoPeriodo", label: "Stato periodo" },
  { key: "revisione", label: "Revisione chiusura" },
  { key: "schema", label: "Versione prospetto" },
];

export function scaricaProspettoMensile(destinatario: DestinatarioMensile, meta: MetadatiMensili, righe: RigaCsv[], colonne: CsvColumn[]) {
  const campi = { periodo: meta.mese, statoPeriodo: meta.stato, revisione: numero(meta.revisione), schema: "1" };
  exportToCSV(righe.map(riga => ({ ...riga, ...campi })), [...METADATI, ...colonne],
    `presenze-${destinatario}-${meta.mese}${meta.revisione ? `-rev-${meta.revisione}` : ""}.csv`);
}

const CONSULENTE: CsvColumn[] = [
  { key: "persona", label: "Persona" }, { key: "data", label: "Data" },
  { key: "ordinarie", label: "Ore ordinarie HR" }, { key: "straordinarie", label: "Ore straordinarie HR" },
  { key: "totale", label: "Ore lavorate HR (totale)" }, { key: "causale", label: "Causale consolidata" },
  { key: "oreCausale", label: "Ore causale approvata (giorno singolo)" },
  { key: "cantiere", label: "Ore di cantiere approvate" },
  { key: "attesa", label: "Ore di cantiere in attesa" },
  { key: "verifica", label: "Da verificare" },
];

export function preparaConsulente(righe: RigaMensile[], oggi: string) {
  const dati: RigaCsv[] = [];
  for (const { persona, celle } of righe) {
    for (const [data, cella] of [...celle.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const g = cella.giornata;
      const richieste = cella.richieste.filter(r => r.stato === "approvata" && r.data_inizio === data && r.data_fine === data);
      // Una giornata rilevata dai soli rapportini resta nel prospetto: le ore HR sono vuote,
      // la verifica dice che va consolidata.
      if (!g && !richieste.length && !cella.timbrature.length && !cella.oreCantiere.length) continue;
      const totale = g?.ore_lavorate;
      const extra = g?.ore_straordinario;
      const coerente = totale != null && extra != null && totale >= extra && extra >= 0;
      const oreCausale = richieste.length === 1 ? richieste[0].ore_richieste : null;
      dati.push({
        persona: `${persona.nome} ${persona.cognome}`, data,
        ordinarie: coerente ? numero(Number(totale) - Number(extra)) : "",
        straordinarie: numero(extra), totale: numero(totale),
        causale: g?.stato ? statoPresenzaHr(causaleGiornata(cella) ?? g.stato).label : richieste.map(r => statoPresenzaHr(r.tipo).label).join(", "),
        oreCausale: numero(oreCausale),
        cantiere: cella.oreCantiere.length ? numero(cella.oreCantiere.reduce((n, r) => r.pending ? n : n + r.hours, 0)) : "",
        attesa: cella.oreCantiere.length ? numero(cella.oreCantiere.reduce((n, r) => r.pending ? n + r.hours : n, 0)) : "",
        verifica: !g ? "Giornata HR da consolidare" : anomalieCella(cella, oggi).length || !coerente ? "Da verificare" : "",
      });
    }
  }
  return { dati, colonne: CONSULENTE };
}

const CANTIERE: CsvColumn[] = [
  { key: "persona", label: "Persona" }, { key: "data", label: "Data" },
  { key: "commessa", label: "Commessa" }, { key: "ore", label: "Ore" },
  { key: "attivita", label: "Attività" }, { key: "rapporto", label: "ID rapportino" },
  { key: "stato", label: "Stato riga" }, { key: "fonte", label: "Fonte" },
];

export function preparaCantiere(
  righe: DailyHoursLine[], persone: Map<string, string>, ordini: Map<string, string>,
) {
  return {
    dati: righe.map(r => ({
      persona: persone.get(r.employeeId) ?? "Persona non disponibile", data: r.day,
      commessa: ordini.get(r.orderId) ?? r.orderId, ore: numero(r.hours),
      attivita: r.activity ?? "",
      rapporto: r.reportId, stato: r.pending ? "In attesa" : "Confermato",
      fonte: r.office ? "Ufficio" : "Rapportino",
    })),
    colonne: CANTIERE,
  };
}

export function preparaTitolare(righe: DailyHoursLine[], ordini: Map<string, string>, puoVedereCosti: boolean, nonAttribuite: DailyHoursUnassigned[] = []) {
  const perCommessa = new Map<string, { confermate: number; inAttesa: number; costo: number; incompleto: boolean }>();
  for (const riga of righe) {
    const totale = perCommessa.get(riga.orderId) ?? { confermate: 0, inAttesa: 0, costo: 0, incompleto: false };
    if (riga.pending) {
      totale.inAttesa += riga.hours;
    } else {
      totale.confermate += riga.hours;
      if (puoVedereCosti) {
        if (riga.cost == null) totale.incompleto = true;
        else totale.costo += riga.cost;
      }
    }
    perCommessa.set(riga.orderId, totale);
  }
  for (const riga of nonAttribuite) {
    const totale = perCommessa.get(riga.orderId) ?? { confermate: 0, inAttesa: 0, costo: 0, incompleto: false };
    if (riga.pending) totale.inAttesa += riga.hours;
    else { totale.confermate += riga.hours; totale.incompleto = true; }
    perCommessa.set(riga.orderId, totale);
  }
  const colonne: CsvColumn[] = [
    { key: "commessa", label: "Commessa" },
    { key: "confermate", label: "Ore confermate" },
    { key: "attesa", label: "Ore in attesa" },
  ];
  if (puoVedereCosti) colonne.push(
    { key: "costo", label: "Costo manodopera registrato (EUR)" },
    { key: "stato", label: "Stato costo manodopera" },
  );
  const dati: RigaCsv[] = [...perCommessa].map(([id, r]) => {
    const row: RigaCsv = { commessa: ordini.get(id) ?? id, confermate: numero(r.confermate), attesa: numero(r.inAttesa) };
    if (puoVedereCosti) {
      row.costo = r.incompleto || r.confermate === 0 ? "" : numero(r.costo);
      row.stato = r.incompleto ? "Da valorizzare" : r.confermate === 0 ? "Nessuna ora confermata" : "Completo";
    }
    return row;
  });
  return { dati, colonne };
}

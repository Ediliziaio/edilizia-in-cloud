/**
 * Il foglio presenze per il consulente: una riga per persona, i giorni in colonna, i totali in fondo.
 * È il primo foglio dell'Excel e la prima pagina del PDF: il resto del fascicolo serve solo per approfondire.
 */
import { etichetteAnagraficheHr } from "./hrAnagraficheControllo";
import { italianHolidays, projectHoliday, type Holiday } from "./calendarioLavorativo";
import { anomalieCella, causaleGiornata, periodoMensile, type CellaMensile, type RigaMensile } from "./hrMensile";
import { statoPresenzaHr } from "./presenze";

/** Le sigle usate di solito nei fogli presenze. Conta: come si somma quella causale in fondo alla riga. */
const CAUSALI: Record<string, { sigla: string; conta?: "giorni" | "ore" }> = {
  ferie: { sigla: "F", conta: "giorni" }, permesso: { sigla: "P", conta: "ore" }, rol: { sigla: "R", conta: "ore" },
  legge_104: { sigla: "H", conta: "ore" }, malattia: { sigla: "M", conta: "giorni" }, infortunio: { sigla: "I", conta: "giorni" },
  maternita: { sigla: "MT", conta: "giorni" }, paternita: { sigla: "PT", conta: "giorni" }, lutto: { sigla: "L", conta: "giorni" },
  congedo_studio: { sigla: "CS", conta: "ore" }, sciopero: { sigla: "SC", conta: "giorni" }, assente: { sigla: "A", conta: "giorni" },
  festivita: { sigla: "FS" }, trasferta: { sigla: "T", conta: "giorni" }, missione: { sigla: "T", conta: "giorni" }, smart_working: { sigla: "SW" },
};
/** Presenze che il consulente deve riconoscere, ma che restano giornate lavorate. */
const LAVORATE = new Set(["presente", "trasferta", "missione", "smart_working", "festivita", "non_lavorativo"]);

export interface CellaFoglio {
  /** Quello che si legge: un numero quando sono solo ore, altrimenti la sigla (con le ore sopra, se ce ne sono). */
  testo: string | number;
  /** Da guardare prima di mandare il file. */
  controlla: boolean;
  /** Ore non confermate in Presenze: si vedono, ma non entrano nei totali. */
  fuori: boolean;
}
export interface ColonnaTotale { key: string; label: string }
export interface FoglioPresenze {
  giorni: { data: string; numero: number; settimana: string; festivo: boolean }[];
  colonne: ColonnaTotale[];
  righe: { persona: string; codice: string; celle: (CellaFoglio | null)[]; totali: Record<string, number> }[];
  totali: Record<string, number>;
  /** Ore di tutte le persone, giorno per giorno. */
  perGiorno: number[];
  legenda: string;
  avvisi: string[];
}

const due = (n: number) => Math.round(n * 100) / 100;
const misura = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
const it = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });

function cella(c: CellaMensile, data: string, oggi: string, somma: (key: string, n: number) => void, usate: Set<string>): CellaFoglio | null {
  const g = c.giornata;
  if (!g) {
    // Il lavoro c'è, la presenza no: si mostra senza contarlo, così nessuno lo perde e nessuno lo paga due volte.
    const ore = due(c.oreCantiere.reduce((n, x) => n + x.hours, 0));
    const assenza = c.richieste.find((r) => r.stato === "approvata");
    if (!ore && !c.timbrature.length && !assenza) return null;
    const sigla = !ore && !c.timbrature.length && assenza ? CAUSALI[assenza.tipo]?.sigla ?? "" : "";
    if (sigla) usate.add(assenza!.tipo);
    return { testo: `${sigla || (ore ? it(ore) : "")}?`, controlla: true, fuori: true };
  }
  const ore = misura(g.ore_lavorate), extra = misura(g.ore_straordinario ?? 0), previste = misura(g.ore_previste) ?? 0;
  if (ore == null || extra == null || extra > ore) return { testo: `${ore ? it(ore) : ""}?`, controlla: true, fuori: true };
  const stato = causaleGiornata(c) ?? g.stato, causale = CAUSALI[stato];
  const controlla = anomalieCella(c, oggi).length > 0;
  if (ore > 0) { somma("giorni", 1); somma("ordinarie", ore - extra); somma("straordinari", extra); }
  if (!causale) return ore > 0 ? { testo: due(ore), controlla, fuori: false } : controlla || stato === "presente" ? { testo: 0, controlla: true, fuori: false } : null;
  usate.add(stato);
  let ass = 0;
  if (!LAVORATE.has(stato)) {
    const chieste = c.richieste.filter((r) => r.stato === "approvata" && r.tipo === stato && r.data_inizio === data && r.data_fine === data)
      .reduce((n, r) => n + (Number(r.ore_richieste) || 0), 0);
    ass = chieste || Math.max(0, previste - (ore - extra));
  }
  if (causale.conta === "ore") somma(stato, ass);
  // Mezza giornata di ferie vale mezzo giorno; senza orario previsto si conta la giornata.
  else if (causale.conta === "giorni") somma(stato, ore > 0 && !LAVORATE.has(stato) && previste > 0 ? Math.min(1, ass / previste) : 1);
  if (!ore) return { testo: causale.conta === "ore" && ass && previste && ass < previste ? `${causale.sigla} ${it(ass)}` : causale.sigla, controlla, fuori: false };
  return { testo: `${it(ore)}\n${causale.sigla}${ass ? ` ${it(ass)}` : ""}`, controlla, fuori: false };
}

export function preparaFoglioPresenze({ month, rows, codici, oggi, mancanti, controlloCompleto, festivita = [] }: {
  month: string; rows: readonly RigaMensile[];
  /** Matricola o codice fiscale, per profilo. */
  codici: ReadonlyMap<string, string>;
  oggi: string;
  /** «profilo|giorno» senza niente di registrato, secondo il controllo del mese. */
  mancanti: ReadonlySet<string>;
  controlloCompleto: boolean;
  /** Patrono e chiusure dell'azienda; le feste nazionali ci sono sempre. */
  festivita?: readonly Holiday[];
}): FoglioPresenze {
  const { giorni } = periodoMensile(month);
  const anno = Number(month.slice(0, 4));
  const feste = new Set([...italianHolidays(anno).map((h) => h.data), ...festivita.map((h) => projectHoliday(h, anno)?.projectedDate)]);
  const etichette = etichetteAnagraficheHr(rows.map((r) => r.persona));
  const usate = new Set<string>(), totali: Record<string, number> = {}, perGiorno = giorni.map(() => 0);
  let fuori = 0, vuoti = 0, timbrati = 0;
  const righe = [...rows].sort((a, b) => `${a.persona.cognome} ${a.persona.nome}`.localeCompare(`${b.persona.cognome} ${b.persona.nome}`, "it")).map((r) => {
    const somme: Record<string, number> = {};
    const somma = (key: string, n: number) => { somme[key] = (somme[key] ?? 0) + n; };
    const celle = giorni.map((data, i) => {
      const c = r.celle.get(data);
      const prima = (somme.ordinarie ?? 0) + (somme.straordinari ?? 0);
      let x = c ? cella(c, data, oggi, somma, usate) : null;
      perGiorno[i] += (somme.ordinarie ?? 0) + (somme.straordinari ?? 0) - prima;
      if (!x && mancanti.has(`${r.persona.id}|${data}`)) { x = { testo: "?", controlla: true, fuori: true }; vuoti++; }
      else if (x?.fuori && x.testo === "?" && !c?.giornata) timbrati++;
      else if (x?.fuori) fuori++;
      if (x?.controlla) somma("controllare", 1);
      return x;
    });
    for (const k of Object.keys(somme)) { somme[k] = due(somme[k]); totali[k] = due((totali[k] ?? 0) + somme[k]); }
    // «Rossi Mario · Cantiere · Profilo 2»: il cognome davanti, il resto solo per gli omonimi.
    const nome = `${r.persona.cognome} ${r.persona.nome}`.trim(), distinzione = (etichette.get(r.persona.id) ?? "").split(" · ").slice(1).join(" · ");
    return { persona: distinzione ? `${nome} · ${distinzione}` : nome, codice: codici.get(r.persona.id) ?? "", celle, totali: somme };
  });
  // Trasferta e missione hanno la stessa sigla e lo stesso totale.
  if (totali.missione) {
    for (const t of [totali, ...righe.map((r) => r.totali)]) if (t.missione) { t.trasferta = (t.trasferta ?? 0) + t.missione; delete t.missione; }
  }
  const causali = Object.keys(CAUSALI).filter((k) => totali[k] && CAUSALI[k].conta);
  const nomi = new Map(Object.keys(CAUSALI).filter((k) => usate.has(k)).map((k) => [CAUSALI[k].sigla, statoPresenzaHr(k === "missione" ? "trasferta" : k).label]));
  return {
    giorni: giorni.map((data) => {
      const d = new Date(`${data}T12:00:00Z`);
      return { data, numero: d.getUTCDate(), settimana: ["D", "L", "M", "M", "G", "V", "S"][d.getUTCDay()], festivo: [0, 6].includes(d.getUTCDay()) || feste.has(data) };
    }),
    colonne: [{ key: "giorni", label: "Giorni lavorati" }, { key: "ordinarie", label: "Ore ordinarie" }, { key: "straordinari", label: "Ore straord." },
      ...causali.map((k) => ({ key: k, label: `${statoPresenzaHr(k).label} (${CAUSALI[k].conta === "ore" ? "ore" : "gg"})` })),
      ...(totali.controllare ? [{ key: "controllare", label: "Da controllare" }] : [])],
    righe, totali, perGiorno: perGiorno.map(due),
    legenda: ["I numeri sono le ore lavorate, straordinari compresi", ...[...nomi].map(([sigla, nome]) => `${sigla} = ${nome}`), "grigio = sabato, domenica, festivi e chiusure",
      ...(totali.controllare ? ["arancione = da controllare"] : []), ...(fuori + vuoti + timbrati ? ["? = non confermato, fuori dai totali"] : [])].join("  ·  "),
    avvisi: [
      ...(fuori ? [`${fuori === 1 ? "1 giornata ha" : `${fuori} giornate hanno`} ore o assenze non ancora confermate in Presenze: non ${fuori === 1 ? "è" : "sono"} nei totali.`] : []),
      ...(timbrati ? [`${timbrati === 1 ? "1 giornata timbrata non ha" : `${timbrati} giornate timbrate non hanno`} ancora le ore calcolate.`] : []),
      ...(vuoti ? [`${vuoti === 1 ? "1 giorno di lavoro è" : `${vuoti} giorni di lavoro sono`} senza presenza né assenza.`] : []),
      ...(!controlloCompleto ? ["Controllo del mese non completo: un giorno vuoto può essere una giornata non registrata."] : []),
    ],
  };
}

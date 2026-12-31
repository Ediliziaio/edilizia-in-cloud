/** Scadenzario dello studio: unisce date calcolate, dati dell'azienda e ciò che ha segnato lo studio. Modulo puro. */
import { calendarioFiscale } from "./quadroStudio";
import { daModello } from "./modelliAdempimenti";
import { contieneParole, seguitoDa, type ClienteStudio, type Io } from "./clientiStudio";
import { giornoIso } from "@/lib/periodoReport";

export type StatoScadenza = "da_fare" | "in_corso" | "fatto" | "non_dovuto";
export type TipoScadenza = "iva" | "lipe" | "f24" | "adempimento" | "attivita";
export const STATI_SCADENZA: { value: StatoScadenza; label: string }[] = [
  { value: "da_fare", label: "Da fare" }, { value: "in_corso", label: "In corso" },
  { value: "fatto", label: "Fatto" }, { value: "non_dovuto", label: "Non dovuto" },
];
export const TIPI_SCADENZA: { value: TipoScadenza; label: string }[] = [
  { value: "iva", label: "IVA" }, { value: "lipe", label: "LIPE" }, { value: "f24", label: "F24" },
  { value: "adempimento", label: "Adempimenti dell’azienda" }, { value: "attivita", label: "Attività dello studio" },
];
export const FINESTRE = [
  { value: "7", label: "Prossimi 7 giorni" }, { value: "30", label: "Prossimi 30 giorni" },
  { value: "90", label: "Prossimi 90 giorni" }, { value: "365", label: "Prossimo anno" },
] as const;
/**
 * Quanto indietro si mostrano le date CALCOLATE (IVA, LIPE) che lo studio non ha mai toccato. Ciò che è scritto da
 * qualche parte — un F24 o un adempimento dell'azienda, un'attività o una scadenza segnata dallo studio — e non è
 * chiuso resta in vista fino a GIORNI_STORICO: prima un F24 non pagato spariva dopo 45 giorni.
 */
export const GIORNI_INDIETRO = 45;
export const GIORNI_STORICO = 365;

export interface RigaScadenza {
  origine: "studio" | "azienda"; id: string | null; company_id: string; chiave: string | null;
  titolo: string; scadenza: string; stato: StatoScadenza; assegnata_a: string | null; nota: string | null;
  importo: number | null; chiusa_da: string | null; chiusa_il: string | null;
}
export interface VoceScadenzario {
  /** Unica nella pagina. */
  k: string;
  /** La riga dello studio, quando c'è già. */
  id: string | null;
  chiave: string | null; company_id: string; cliente: string; titolo: string; scadenza: string; tipo: TipoScadenza;
  stato: StatoScadenza;
  /** Pagata o non dovuta nel gestionale dell'azienda: lo stato arriva da lì. */
  statoDaAzienda: boolean;
  assegnata_a: string | null;
  /** Chi se ne occupa: l'incaricato o, se non c'è, il responsabile del cliente. */
  incaricato: string | null;
  nota: string | null; importo: number | null; chiusa_da: string | null; chiusa_il: string | null;
  /** Segnata dallo studio, ma oggi non risulta più né dal calendario né dall'azienda. */
  superata: boolean;
}

export const giorniDa = (iso: string, giorni: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + giorni);
  return giornoIso(d);
};

/**
 * `dal`/`al`: il periodo delle date calcolate. `vistaDal`: da dove si mostrano le voci aperte scritte da qualcuno
 * (le righe lette dal server possono partire prima di `dal`); di default coincide con `dal`.
 */
export function unisciScadenze(clienti: ClienteStudio[], righe: RigaScadenza[], dal: string, al: string, vistaDal = dal): VoceScadenzario[] {
  const perId = new Map(clienti.map((c) => [c.company_id, c]));
  const voci = new Map<string, VoceScadenzario>();
  // Le chiavi di prima («iva:2026-12-16», sulla data) puntano a quelle di adesso («iva:2026-11», sul periodo).
  const vecchie = new Map<string, string>();
  const scritte = new Set<string>();
  const aggiungi = (v: Pick<VoceScadenzario, "chiave" | "company_id" | "titolo" | "scadenza" | "tipo"> & Partial<VoceScadenzario>) => {
    const c = perId.get(v.company_id);
    if (!c) return;
    const k = `${v.company_id}|${v.chiave ?? v.id}`;
    voci.set(k, { k, id: null, stato: "da_fare", statoDaAzienda: false, assegnata_a: null, incaricato: c.responsabile, nota: null, importo: null, chiusa_da: null, chiusa_il: null, superata: false, ...v, cliente: c.nome });
  };
  const inizio = vistaDal < dal ? vistaDal : dal;
  for (const c of clienti) for (const s of calendarioFiscale(c.iva_periodicita, c.iva_regime, inizio, al)) {
    const chiave = `${s.tipo}:${s.periodo}`;
    aggiungi({ chiave, company_id: c.company_id, titolo: s.titolo, scadenza: s.data, tipo: s.tipo });
    vecchie.set(`${c.company_id}|${s.tipo}:${s.data}`, `${c.company_id}|${chiave}`);
  }
  for (const r of righe) if (r.origine === "azienda") {
    scritte.add(`${r.company_id}|${r.chiave ?? r.id}`);
    aggiungi({ chiave: r.chiave, company_id: r.company_id, titolo: r.titolo, scadenza: r.scadenza, tipo: r.chiave?.startsWith("f24:") ? "f24" : "adempimento",
      stato: r.stato, statoDaAzienda: r.stato !== "da_fare", importo: r.importo === null ? null : Number(r.importo) });
  }
  for (const r of righe) if (r.origine === "studio") {
    const k = r.chiave ? `${r.company_id}|${r.chiave}` : null;
    const kVera = k ? (voci.has(k) ? k : vecchie.get(k) ?? k) : null;
    const c = perId.get(r.company_id), base = kVera ? voci.get(kVera) : undefined;
    scritte.add(kVera ?? `${r.company_id}|${r.id}`);
    const dati = { id: r.id, assegnata_a: r.assegnata_a, incaricato: r.assegnata_a ?? c?.responsabile ?? null, nota: r.nota, chiusa_da: r.chiusa_da, chiusa_il: r.chiusa_il };
    if (base) Object.assign(base, dati, base.statoDaAzienda ? {} : { stato: r.stato });
    else aggiungi({ ...dati, chiave: r.chiave, company_id: r.company_id, titolo: r.titolo, scadenza: r.scadenza, stato: r.stato,
      // Le scadenze dei modelli dell'anno sono lavoro dello studio, e non «superate» perché il calendario non le calcola.
      tipo: daModello(r.chiave) ? "attivita" : (r.chiave?.split(":")[0] as TipoScadenza | undefined) ?? "attivita", superata: r.chiave !== null && !daModello(r.chiave) });
  }
  return [...voci.values()].filter((v) => v.scadenza >= dal || (v.scadenza >= vistaDal && eAperta(v) && scritte.has(v.k))).sort((a, b) => a.scadenza.localeCompare(b.scadenza) || a.titolo.localeCompare(b.titolo, "it") || a.cliente.localeCompare(b.cliente, "it"));
}

export const eAperta = (v: Pick<VoceScadenzario, "stato">) => v.stato === "da_fare" || v.stato === "in_corso";

export interface FiltriScadenze { data?: string; titolo?: string; cerca: string; cliente: string; chi: string; tipo: string; stato: string; io?: Io; oggi?: string }
/** Le scadenze di un gruppo: "" da chiudere, "ritardo", "oggi", "settimana" e "senza" (tra quelle da chiudere), "chiuse", "tutte" o uno stato preciso. */
export function nelGruppo(v: VoceScadenzario, gruppo: string, oggi = giornoIso(new Date())): boolean {
  if (gruppo === "oggi") return eAperta(v) && v.scadenza === oggi;
  if (gruppo === "tutte") return true;
  if (gruppo === "chiuse") return !eAperta(v);
  if (STATI_SCADENZA.some((s) => s.value === gruppo)) return v.stato === gruppo;
  return eAperta(v) && (gruppo === "ritardo" ? v.scadenza < oggi : gruppo === "settimana" ? v.scadenza >= oggi && v.scadenza <= giorniDa(oggi, 7) : gruppo !== "senza" || !v.incaricato);
}

/** I tratti dell'elenco: cosa è in ritardo, cosa scade oggi, cosa arriva. */
export function quandoScade(data: string, oggi: string, aperta: boolean): "In ritardo" | "Passate" | "Oggi" | "Nei prossimi 7 giorni" | "Più avanti" {
  if (data < oggi) return aperta ? "In ritardo" : "Passate";
  return data === oggi ? "Oggi" : data <= giorniDa(oggi, 7) ? "Nei prossimi 7 giorni" : "Più avanti";
}

export function filtraScadenze(voci: VoceScadenzario[], f: FiltriScadenze): VoceScadenzario[] {
  return voci.filter((v) => (!f.data || v.scadenza === f.data) && (!f.titolo || v.titolo === f.titolo)
    && (!f.cliente || v.company_id === f.cliente) && (!f.tipo || v.tipo === f.tipo) && seguitoDa(v.incaricato, f.chi, f.io)
    && nelGruppo(v, f.stato, f.oggi)
    && contieneParole(f.cerca, v.cliente, v.titolo, v.nota));
}

export interface GruppoScadenze { k: string; data: string; titolo: string; voci: VoceScadenzario[] }
/** Stessa data e stesso titolo: un gruppo con dentro i clienti. */
export function raggruppaScadenze(voci: VoceScadenzario[]): GruppoScadenze[] {
  const gruppi = new Map<string, GruppoScadenze>();
  for (const v of voci) {
    const k = `${v.scadenza}|${v.titolo}`;
    const g = gruppi.get(k) ?? { k, data: v.scadenza, titolo: v.titolo, voci: [] };
    g.voci.push(v);
    gruppi.set(k, g);
  }
  return [...gruppi.values()];
}

/** Come si manda una voce al server: per id se lo studio l'ha già scritta, altrimenti coi dati per crearla. */
export const perServer = (v: VoceScadenzario) => (v.id ? { id: v.id } : { azienda: v.company_id, chiave: v.chiave, titolo: v.titolo.slice(0, 200), scadenza: v.scadenza });

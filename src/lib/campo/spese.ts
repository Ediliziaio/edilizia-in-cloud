/**
 * Spese dell'operaio (24/11/2026): lo scontrino del carburante, del pedaggio, del parcheggio.
 * Una spesa = una foto + un importo. L'ufficio la approva, la rifiuta o la segna rimborsata (`campo_spese`).
 */
export type TipoSpesa = "carburante" | "pedaggio" | "parcheggio" | "pasto" | "alloggio" | "indennita_trasferta" | "materiale" | "altro";
export type StatoSpesa = "inviata" | "approvata" | "rifiutata" | "rimborsata";
export type PagataCon = "soldi_miei" | "carta_aziendale";

export const TIPI_SPESA: { value: TipoSpesa; label: string }[] = [
  { value: "carburante", label: "Carburante" },
  { value: "pedaggio", label: "Pedaggio" },
  { value: "parcheggio", label: "Parcheggio" },
  { value: "pasto", label: "Pasto" },
  { value: "alloggio", label: "Alloggio" },
  { value: "indennita_trasferta", label: "Indennità di trasferta" },
  { value: "materiale", label: "Materiale" },
  { value: "altro", label: "Altro" },
];

export const STATI_SPESA: Record<StatoSpesa, string> = {
  inviata: "In attesa",
  approvata: "Approvata",
  rifiutata: "Non approvata",
  rimborsata: "Rimborsata",
};

export const COLONNE_SPESA =
  "id, company_id, user_id, order_id, order_id_partenza, minuti_spostamento, km_spostamento, giorno, tipo, importo, descrizione, foto_path, pagata_con, stato, nota_ufficio, deciso_il, created_at, company_cost_id, expense_report_id";

export interface SpostamentoSpesa {
  order_id_partenza?: string | null;
  minuti_spostamento?: number | null;
  km_spostamento?: number | null;
}

export function leggiSpostamentoSpesa(minuti: string, km: string) {
  const durata = minuti.trim();
  const distanza = km.trim();
  const minuti_spostamento = durata === "" ? null : Number(durata);
  const km_spostamento = distanza === "" ? null : Number(distanza.replace(",", "."));
  if (minuti_spostamento !== null && (!/^\d+$/.test(durata) || minuti_spostamento < 1 || minuti_spostamento > 1440)) return null;
  if (km_spostamento !== null && (!/^\d+([.,]\d)?$/.test(distanza) || km_spostamento < 0.1 || km_spostamento > 9999999.9)) return null;
  return { minuti_spostamento, km_spostamento };
}

export interface Spesa extends SpostamentoSpesa {
  id: string;
  company_id: string;
  user_id: string;
  order_id: string | null;
  giorno: string;
  tipo: TipoSpesa;
  importo: number;
  descrizione: string | null;
  foto_path: string | null;
  pagata_con: PagataCon;
  stato: StatoSpesa;
  nota_ufficio: string | null;
  deciso_il: string | null;
  created_at: string;
  /** Il costo nato all'approvazione (sul cantiere, se c'è). */
  company_cost_id: string | null;
  /** La nota spese del mese in Tesoreria, se l'ha pagata l'operaio. */
  expense_report_id: string | null;
}

/** «12,50», «12.50 €», «€ 1.234,5» → numero; niente di sensato → null. */
export function leggiImporto(testo: string): number | null {
  let s = testo.replace(/[^\d.,]/g, "");
  if (!s) return null;
  const virgola = s.lastIndexOf(",");
  const punto = s.lastIndexOf(".");
  if (virgola > -1 && punto > -1) {
    // L'ultimo separatore è quello dei decimali, l'altro delle migliaia.
    s = virgola > punto ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (virgola > -1) {
    s = s.replace(/,/g, ".");
  }
  if ((s.match(/\./g) ?? []).length > 1) {
    const ultimo = s.lastIndexOf(".");
    s = s.slice(0, ultimo).replace(/\./g, "") + s.slice(ultimo);
  }
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0 || n >= 100_000) return null;
  return Math.round(n * 100) / 100;
}

/** Cartella privata: <azienda>/<utente>/<id>.<estensione> (la regola sul bucket la controlla). */
export function percorsoScontrino(companyId: string, userId: string, spesaId: string, nomeFile: string): string {
  const est = (nomeFile.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  return `${companyId}/${userId}/${spesaId}.${est}`;
}

export function euro(n: number): string {
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(n);
}

/** Totali per stato: quanto aspetta, quanto è approvato e da rimborsare. */
export function totaliSpese(spese: Pick<Spesa, "stato" | "importo" | "pagata_con">[]) {
  const somma = (f: (s: Pick<Spesa, "stato" | "importo" | "pagata_con">) => boolean) =>
    Math.round(spese.filter(f).reduce((t, s) => t + Number(s.importo), 0) * 100) / 100;
  return {
    inAttesa: somma(s => s.stato === "inviata"),
    daRimborsare: somma(s => s.stato === "approvata" && s.pagata_con === "soldi_miei"),
  };
}

/** Una segnalazione (ticket dal cantiere) fatta senza rete, con le foto (piano campo completo 1.7). */
export interface SegnalazioneInCoda {
  company_id: string;
  user_id: string;
  riga: Record<string, unknown> & { id: string };
  // Le code già presenti sul dispositivo contengono ancora Blob.
  foto: Array<{ path: string; contentType: string; nome: string } & ({ bytes: ArrayBuffer } | { blob: Blob })>;
}

/** Una riga con le foto da caricare prima, fatta senza rete (sicurezza e mezzi, piano campo completo 1.7).
 * `bucket` e `fotoTabella` dicono dove vanno le foto e (per i mezzi) la tabella che le collega. */
export interface RigaConFotoInCoda {
  company_id: string;
  user_id: string;
  riga: Record<string, unknown> & { id: string };
  bucket: string;
  foto: Array<{ path: string; blob: Blob; contentType: string }>;
}

/** Una spesa fatta senza rete, in coda sul telefono (piano campo completo 1.7). `user_id` e `company_id` in cima:
 * la coda li usa per sapere di chi è e di quale azienda (syncItemScope). */
export interface SpesaInCoda {
  company_id: string;
  user_id: string;
  riga: SpostamentoSpesa & {
    id: string; company_id: string; user_id: string; order_id: string | null; tipo: string; importo: number;
    descrizione: string | null; pagata_con: string; giorno: string;
  };
  foto?: { path: string; blob: Blob; contentType: string };
}

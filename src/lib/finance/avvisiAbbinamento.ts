import { cifreRiferimento, paroleNome } from "./collegamentiFinanza";

/**
 * Gli avvisi prima di collegare un'uscita a un fornitore (28/12/2026). Un'azienda aveva abbinato i bonifici
 * a fatture di altri fornitori, o emesse dopo il pagamento, solo perché l'importo ci stava. Non bloccano:
 * dicono cosa non torna, e decide chi collega.
 */
export interface MovimentoDaControllare {
  transaction_type: "credit" | "debit";
  booking_date: string | null;
  description: string | null;
  creditor_name?: string | null;
  debtor_name?: string | null;
}
export interface DocumentoDaControllare {
  key: string;
  tipo: string;
  id: string;
  titolo: string;
  sottotitolo?: string | null;
  controparte?: string | null;
  motivi?: string[];
}
export type AvvisoAbbinamento =
  | { tipo: "fornitore"; key: string; titolo: string; nome: string }
  | { tipo: "data"; key: string; titolo: string; emissione: string; pagamento: string };

/** Parole che stanno nel nome di mezzo settore: da sole non dicono di chi si parla. */
const GENERICHE = new Set([
  "costruzioni", "costruzione", "edil", "edile", "edili", "edilizia", "impresa", "consorzio", "italia", "italiana", "italiano",
  "group", "gruppo", "servizi", "service", "services", "ditta", "studio", "industria", "industrie", "per", "in", "ed", "dei", "delle", "degli",
]);
const DATA_IN_CODA = /(?:^|\s·\s)\d{4}-\d{2}-\d{2}$/;

/** Il nome di chi ha emesso il documento: il server lo scrive nel sottotitolo, seguito dalla data. */
export function nomeDelDocumento(d: DocumentoDaControllare): string {
  return (d.controparte ?? (d.sottotitolo ?? "").replace(DATA_IN_CODA, "")).trim();
}

/** Le banche troncano e attaccano i nomi («Gottardi Autotraspor»): basta una parola che comincia allo stesso modo. */
function nomeCompare(nome: string, testo: string): boolean {
  const tutte = paroleNome(nome);
  const proprie = tutte.filter((p) => !GENERICHE.has(p));
  const cercate = proprie.length ? proprie : tutte;
  const presenti = paroleNome(testo);
  return cercate.some((p) => presenti.some((t) =>
    t === p || (p.length >= 5 && t.includes(p)) || (t.length >= 5 && p.startsWith(t))));
}

/** Il numero del documento scritto nella causale: chi l'ha pagato l'ha citato. */
function numeroCitato(titolo: string, causale: string): boolean {
  const numero = cifreRiferimento(titolo.replace(/^Rata \d+ · /, "").match(/\d+(?:[/-]\d+)*/)?.[0] ?? "");
  return numero.length >= 3 && !/^(?:19|20)\d{2}$/.test(numero)
    && (causale.match(/\d+(?:[/-]\d+)*/g) ?? []).some((r) => cifreRiferimento(r) === numero);
}

export function avvisiAbbinamento(
  m: MovimentoDaControllare,
  documenti: DocumentoDaControllare[],
  /** Data di emissione per chiave: rate e scadenze portano la scadenza, che dopo il pagamento è normale. */
  emissioni: Record<string, string | null | undefined> = {},
): AvvisoAbbinamento[] {
  if (m.transaction_type !== "debit") return [];
  const testo = [m.description, m.creditor_name].filter(Boolean).join(" ");
  const avvisi: AvvisoAbbinamento[] = [];
  for (const d of documenti) {
    const nome = nomeDelDocumento(d);
    const riconosciuto = d.motivi?.some((x) => /^(?:Stessa controparte|Controparte corrispondente|IBAN della controparte corrispondente)/.test(x));
    if (testo.trim() && paroleNome(nome).length && !riconosciuto && !nomeCompare(nome, testo) && !numeroCitato(d.titolo, testo))
      avvisi.push({ tipo: "fornitore", key: d.key, titolo: d.titolo, nome });
    const emissione = emissioni[d.key];
    if (emissione && m.booking_date && emissione.slice(0, 10) > m.booking_date.slice(0, 10))
      avvisi.push({ tipo: "data", key: d.key, titolo: d.titolo, emissione: emissione.slice(0, 10), pagamento: m.booking_date.slice(0, 10) });
  }
  return avvisi;
}

/** Più movimenti, tutti in entrata: quasi sempre le uscite sono state lette senza il meno. */
export const soloEntrate = (righe: { amount: number }[]) => righe.length > 1 && righe.every((r) => r.amount > 0);

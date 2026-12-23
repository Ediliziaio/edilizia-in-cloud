/**
 * La distinta della banca e le sue Ri.Ba. (30/11/2026).
 *
 * Logica pura, separata dal componente perché la regola che accende il comando
 * si possa provare da sola: la somma delle rate scelte deve fare, AL CENTESIMO,
 * quello che resta da abbinare sul movimento. È l'unica prova sicura che quelle
 * rate sono proprio quelle che la banca ha ritirato; tutto il resto è
 * un'ipotesi, e un'ipotesi non chiude un pagamento.
 *
 * La fonte è `distinta_proposta(movimento)`; il comando è `distinta_abbina`, la
 * via di ritorno `distinta_disfa`.
 */

/** Come si può chiudere una rata. `null`: adesso non si può, e `motivo` dice perché. */
export type ViaRata = "pagamento" | "prova";

export interface RataDistinta {
  rata_id: string;
  fornitore: string | null;
  numero_fattura: string | null;
  numero_rata: number | null;
  scadenza: string | null;
  importo: number;
  stato: string;
  /** Quanto si abbinerebbe: il residuo da pagare, o l'importo già pagato se è una prova. */
  importo_proposto: number | null;
  via: ViaRata | null;
  motivo: string | null;
  fattura_ricevuta_id: string | null;
  /** Già collegata in banca a questo addebito: non si sceglie più, ed è fuori dal residuo. */
  collegata?: boolean;
}

export interface PropostaDistinta {
  strumento: "riba" | "rid" | null;
  data: string;
  importo_banca: number;
  /** Quello che resta da abbinare: l'addebito meno le quote già abbinate. */
  residuo: number;
  riconciliato: boolean;
  /** Altri addebiti dello stesso strumento nello stesso giorno: le rate sono di tutti. */
  altri_addebiti_quel_giorno: number;
  rate: RataDistinta[];
}

/** In centesimi, perché 0,1 + 0,2 non fa 0,3 e un pagamento non si chiude per un bit. */
export const centesimi = (n: number) => Math.round(Number(n ?? 0) * 100);

/** Le rate che si possono chiudere: le altre non entrano nemmeno nella scelta. */
export function rateAbbinabili(p: PropostaDistinta | undefined): RataDistinta[] {
  return (p?.rate ?? []).filter((r) => r.via !== null && r.importo_proposto != null);
}

/** Finché resta qualcosa da collegare si mostrano solo le rate libere; a distinta chiusa, tutte. */
export const rateDaMostrare = (p: PropostaDistinta | undefined) =>
  (p?.rate ?? []).filter((r) => !r.collegata || centesimi(p!.residuo) <= 0);

/** Quanto dell'addebito è già collegato (rate, o fatture collegate a mano): importo della banca meno il residuo. */
export const giaCollegato = (p: PropostaDistinta | undefined) =>
  p ? Math.max(0, centesimi(p.importo_banca) - centesimi(p.residuo)) / 100 : 0;

/**
 * La scelta di partenza: tutte le rate abbinabili. Non è una decisione, è il
 * punto da cui una persona toglie quello che non c'entra — e la somma le dice
 * subito se sta tornando o no.
 */
export function sceltePredefinite(p: PropostaDistinta | undefined): string[] {
  return rateAbbinabili(p).map((r) => r.rata_id);
}

export function sommaScelte(p: PropostaDistinta | undefined, scelte: Set<string>): number {
  return rateAbbinabili(p)
    .filter((r) => scelte.has(r.rata_id))
    .reduce((s, r) => s + centesimi(r.importo_proposto!), 0) / 100;
}

/** Quanto manca (positivo) o quanto avanza (negativo) rispetto all'addebito. */
export function differenza(p: PropostaDistinta | undefined, scelte: Set<string>): number {
  if (!p) return 0;
  return (centesimi(p.residuo) - centesimi(sommaScelte(p, scelte))) / 100;
}

export type Impedimento = "non_e_una_distinta" | "gia_abbinata" | "nessuna_scelta" | "non_quadra";

/**
 * Perché il comando è spento. `null` = si può chiudere. Il componente traduce:
 * qui non entra testo da mostrare, così la regola si prova senza interfaccia.
 */
export function impedimento(
  p: PropostaDistinta | undefined,
  scelte: Set<string>,
): Impedimento | null {
  if (!p || !p.strumento) return "non_e_una_distinta";
  if (centesimi(p.residuo) <= 0) return "gia_abbinata";
  const scelteVere = rateAbbinabili(p).filter((r) => scelte.has(r.rata_id));
  if (!scelteVere.length) return "nessuna_scelta";
  if (centesimi(sommaScelte(p, scelte)) !== centesimi(p.residuo)) return "non_quadra";
  return null;
}

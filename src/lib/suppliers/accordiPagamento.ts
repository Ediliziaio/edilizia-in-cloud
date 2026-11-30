/**
 * L'accordo di pagamento del fornitore: proposto, non inventato.
 *
 * Quando l'XML di una fattura ricevuta non dichiara la scadenza, la riserva è
 * l'accordo del fornitore. Se quell'accordo non è compilato, la rata nasce
 * senza data e non cade in nessun mese dello scadenzario: su Impresa Vulcano
 * erano 98 rate per 147.424,82 €, con l'accordo vuoto per tutti i 504
 * fornitori.
 *
 * La proposta la calcola `accordi_fornitori_proposte` dalle scadenze che le
 * fatture di quel fornitore DICHIARANO (mai dai pagamenti registrati, che qui
 * sono spesso tardivi). Qui c'è solo il modo di leggerla, di raccontarla e di
 * confermarla: la scrittura resta un gesto di una persona.
 */

import { terminiPagamentoTesto } from "@/lib/suppliers/anagraficaFornitore";

export type PropostaAccordo = {
  fornitore_id: string;
  fornitore: string;
  /** L'accordo già scritto in anagrafica, se c'è. */
  termini_giorni: number | null;
  termini_fine_mese: boolean | null;
  metodo_attuale: string | null;
  /** Quanto vale il buco: rate aperte senza scadenza di questo fornitore. */
  rate_senza_data: number;
  importo_senza_data: number;
  /** Le prove: fatture lette, di cui quante con UNA sola scadenza dichiarata. */
  fatture_lette: number;
  prove: number;
  fatture_rateizzate: number;
  mediana_giorni: number | null;
  giorni_minimi: number | null;
  giorni_massimi: number | null;
  a_fine_mese: number | null;
  /** La proposta, valorizzata solo quando le prove sono concordi. */
  proposta_giorni: number | null;
  proposta_fine_mese: boolean | null;
  proposta_metodo: string | null;
  azzeccate: number | null;
  concordi: boolean;
  /** Il perché, sempre: anche quando la proposta non si dà. */
  motivo: string;
};

export type RidatazioneRata = {
  fattura: string | null;
  fornitore: string | null;
  fornitore_id: string | null;
  rate_prima: number;
  rate_dopo: number;
  importo: number;
  scadenza: string;
  /** `immediato`: lo dice la fattura. `accordo`: lo dice l'accordo confermato. */
  fonte: string;
  gia_pagata: boolean;
  perche: string;
  applicato: boolean;
};

export type AccordoDaConfermare = {
  fornitore_id: string;
  giorni: number;
  fine_mese: boolean;
  metodo?: string | null;
};

/** Il minimo che serve per parlare col database: così i test usano un db finto. */
export type ClientAccordi = {
  rpc: (
    name: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

const numero = (v: unknown, perDifetto = 0): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : perDifetto;
};

export function leggiProposta(riga: Record<string, unknown>): PropostaAccordo {
  const forse = (v: unknown): number | null =>
    v === null || v === undefined || v === "" ? null : numero(v);
  return {
    fornitore_id: String(riga.fornitore_id ?? ""),
    fornitore: String(riga.fornitore ?? ""),
    termini_giorni: forse(riga.termini_giorni),
    termini_fine_mese: riga.termini_fine_mese == null ? null : Boolean(riga.termini_fine_mese),
    metodo_attuale: (riga.metodo_attuale as string | null) ?? null,
    rate_senza_data: numero(riga.rate_senza_data),
    importo_senza_data: numero(riga.importo_senza_data),
    fatture_lette: numero(riga.fatture_lette),
    prove: numero(riga.prove),
    fatture_rateizzate: numero(riga.fatture_rateizzate),
    mediana_giorni: forse(riga.mediana_giorni),
    giorni_minimi: forse(riga.giorni_minimi),
    giorni_massimi: forse(riga.giorni_massimi),
    a_fine_mese: forse(riga.a_fine_mese),
    proposta_giorni: forse(riga.proposta_giorni),
    proposta_fine_mese:
      riga.proposta_fine_mese == null ? null : Boolean(riga.proposta_fine_mese),
    proposta_metodo: (riga.proposta_metodo as string | null) ?? null,
    azzeccate: forse(riga.azzeccate),
    concordi: Boolean(riga.concordi),
    motivo: String(riga.motivo ?? ""),
  };
}

/**
 * Come si legge un termine. Le parole sono quelle dell'anagrafica
 * (`terminiPagamentoTesto`): una proposta e un accordo già scritto devono
 * leggersi allo stesso modo, altrimenti chi confronta non capisce.
 */
export function testoTermini(
  giorni: number | null | undefined,
  fineMese?: boolean | null,
): string | null {
  if (giorni === null || giorni === undefined) return null;
  return terminiPagamentoTesto({
    termini_giorni: giorni,
    termini_fine_mese: Boolean(fineMese),
  });
}

/** Una proposta si può confermare solo se le prove sono concordi. */
export function daConfermare(p: PropostaAccordo): boolean {
  return p.concordi && p.proposta_giorni !== null;
}

/** Quanto vale l'elenco: le rate senza data che un accordo potrebbe datare. */
export function valoreInGioco(proposte: PropostaAccordo[]): {
  fornitori: number;
  rate: number;
  importo: number;
} {
  return proposte.reduce(
    (acc, p) => ({
      fornitori: acc.fornitori + (p.rate_senza_data > 0 ? 1 : 0),
      rate: acc.rate + p.rate_senza_data,
      importo: acc.importo + p.importo_senza_data,
    }),
    { fornitori: 0, rate: 0, importo: 0 },
  );
}

export function payloadConferma(proposte: PropostaAccordo[]): AccordoDaConfermare[] {
  return proposte.filter(daConfermare).map((p) => ({
    fornitore_id: p.fornitore_id,
    giorni: p.proposta_giorni as number,
    fine_mese: Boolean(p.proposta_fine_mese),
    metodo: p.proposta_metodo ?? null,
  }));
}

/** Il riepilogo dell'anteprima: quante rate, quanto, quante «già pagate». */
export function riepilogoRidatazione(righe: RidatazioneRata[]): {
  rate: number;
  importo: number;
  giaPagate: number;
  dallAccordo: number;
  dallaFattura: number;
} {
  return righe.reduce(
    (acc, r) => ({
      rate: acc.rate + 1,
      importo: acc.importo + numero(r.importo),
      giaPagate: acc.giaPagate + (r.gia_pagata ? 1 : 0),
      dallAccordo: acc.dallAccordo + (r.fonte === "accordo" ? 1 : 0),
      dallaFattura: acc.dallaFattura + (r.fonte === "immediato" ? 1 : 0),
    }),
    { rate: 0, importo: 0, giaPagate: 0, dallAccordo: 0, dallaFattura: 0 },
  );
}

async function chiama(
  db: ClientAccordi,
  name: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>[]> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
}

export async function caricaProposte(
  db: ClientAccordi,
  companyId: string,
  opzioni?: { fornitore?: string | null; soloSenzaAccordo?: boolean },
): Promise<PropostaAccordo[]> {
  const righe = await chiama(db, "accordi_fornitori_proposte", {
    p_company_id: companyId,
    p_supplier: opzioni?.fornitore ?? null,
    p_solo_senza_accordo: opzioni?.soloSenzaAccordo ?? true,
  });
  return righe.map(leggiProposta);
}

export async function confermaAccordi(
  db: ClientAccordi,
  companyId: string,
  accordi: AccordoDaConfermare[],
): Promise<number> {
  if (accordi.length === 0) return 0;
  const { data, error } = await db.rpc("accordi_fornitori_conferma", {
    p_company_id: companyId,
    p_accordi: accordi,
  });
  if (error) throw new Error(error.message);
  return numero(data);
}

/**
 * L'anteprima della ridatazione (`applica` falso) o la ridatazione vera. Il
 * totale dovuto non cambia in nessuno dei due casi: ci pensa il database.
 */
export async function ridataRateSenzaData(
  db: ClientAccordi,
  companyId: string,
  opzioni?: { fornitore?: string | null; applica?: boolean },
): Promise<RidatazioneRata[]> {
  const righe = await chiama(db, "rate_fornitori_ridata_senza_data", {
    p_company_id: companyId,
    p_supplier: opzioni?.fornitore ?? null,
    p_applica: opzioni?.applica ?? false,
  });
  return righe.map((r) => ({
    fattura: (r.fattura as string | null) ?? null,
    fornitore: (r.fornitore as string | null) ?? null,
    fornitore_id: (r.fornitore_id as string | null) ?? null,
    rate_prima: numero(r.rate_prima),
    rate_dopo: numero(r.rate_dopo),
    importo: numero(r.importo),
    scadenza: String(r.scadenza ?? ""),
    fonte: String(r.fonte ?? ""),
    gia_pagata: Boolean(r.gia_pagata),
    perche: String(r.perche ?? ""),
    applicato: Boolean(r.applicato),
  }));
}

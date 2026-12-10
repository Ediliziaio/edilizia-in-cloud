/**
 * Quanto è pagato e quanto resta di un costo, per la tabella dei costi dell'operazione
 * (07/12/2026, richiesta di Florin: «la data della fattura, lo stato, il residuo»).
 *
 * Sulle fatture importate il costo porta solo l'imponibile e un «pagato sì/no»: la data della
 * fattura, il totale con l'IVA e le rate stanno nella fattura ricevuta collegata
 * (`fatture_ricevute.company_cost_id`) e nelle sue rate (`rate_fornitori`). Su Via Callimaco 28
 * nessuno dei 19 costi aveva la data del documento, tutti avevano la fattura collegata.
 *
 * Le rate si pagano sul netto a pagare (con l'IVA): il residuo si conta lì, non sull'imponibile.
 */

export interface FatturaDelCosto {
  data_fattura: string | null;
  numero_fattura: string | null;
  totale_documento: number | null;
  iva_totale: number | null;
  netto_a_pagare: number | null;
}

export interface RataDelCosto {
  importo: number | null;
  stato: string | null;
  pagata_il: string | null;
  scadenza: string | null;
}

export interface CostoDaPagare {
  amount: number | null;
  is_paid: boolean | null;
  paid_date: string | null;
  due_date: string | null;
  documento_data: string | null;
  fattura?: FatturaDelCosto | null;
  rate?: RataDelCosto[] | null;
}

export type StatoPagamentoCosto = "pagato" | "parziale" | "scaduto" | "da_pagare";

export interface PagamentoCosto {
  /** La data della fattura: quella del costo, altrimenti quella della fattura ricevuta. */
  dataFattura: string | null;
  /** Il totale da pagare (con l'IVA se c'è la fattura), altrimenti l'importo del costo. */
  totale: number | null;
  pagato: number;
  residuo: number;
  stato: StatoPagamentoCosto;
  /** La prima scadenza ancora da pagare; null se non nota. */
  scadenza: string | null;
  /** L'ultimo pagamento registrato. */
  pagatoIl: string | null;
}

const vera = (d: string | null | undefined) => (d && !d.startsWith("9999") ? d.slice(0, 10) : null);
const num = (n: number | string | null | undefined) => (n === null || n === undefined || n === "" ? null : Number(n));
const centesimi = (n: number) => Math.round(n * 100) / 100;

export function pagamentoCosto(c: CostoDaPagare, oggi: string): PagamentoCosto {
  const f = c.fattura ?? null;
  const totale = num(f?.netto_a_pagare) ?? num(f?.totale_documento) ?? num(c.amount);
  const rate = (c.rate ?? []).filter((r) => r.stato !== "stornata");
  const pagate = rate.filter((r) => r.stato === "pagata");
  const dateRate = pagate.map((r) => vera(r.pagata_il)).filter((d): d is string => !!d).sort();

  let pagato: number;
  let residuo: number;
  if (c.is_paid) {
    // «Pagato» sul costo vale più delle rate: è ciò che l'ufficio ha segnato.
    pagato = totale ?? 0;
    residuo = 0;
  } else if (rate.length > 0) {
    pagato = centesimi(pagate.reduce((s, r) => s + (num(r.importo) ?? 0), 0));
    const dovuto = rate.reduce((s, r) => s + (num(r.importo) ?? 0), 0) || (totale ?? 0);
    residuo = centesimi(Math.max(0, dovuto - pagato));
  } else {
    pagato = 0;
    residuo = totale ?? 0;
  }

  const scadenzeAperte = rate.filter((r) => r.stato !== "pagata").map((r) => vera(r.scadenza)).filter((d): d is string => !!d).sort();
  const scadenza = residuo > 0.005 ? scadenzeAperte[0] ?? vera(c.due_date) : null;
  const stato: StatoPagamentoCosto = residuo <= 0.005 ? "pagato"
    : scadenza && scadenza < oggi ? "scaduto"
      : pagato > 0.005 ? "parziale" : "da_pagare";

  return {
    dataFattura: vera(c.documento_data) ?? vera(f?.data_fattura),
    totale,
    pagato,
    residuo,
    stato,
    scadenza,
    pagatoIl: vera(c.paid_date) ?? dateRate[dateRate.length - 1] ?? null,
  };
}

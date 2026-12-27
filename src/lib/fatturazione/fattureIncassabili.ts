import type { DocumentoFiscale, StatoDocumento, TipoDocumento } from "@/types/fatturazione";
import { TIPI_INCASSABILI_DA_BANCA } from "@/lib/finance/fattureInterneBanca";
import { residuoDaIncassare } from "./incassi";

/** I documenti che un cliente paga, gli stessi della banca. Niente note di credito, DDT, pro forma, preventivi. */
export const TIPI_PAGABILI: TipoDocumento[] = [...TIPI_INCASSABILI_DA_BANCA];

/** Le fatture su cui si può emettere una nota di credito. */
export const TIPI_STORNABILI: TipoDocumento[] = [
  "fattura", "fattura_pa", "parcella", "fattura_accompagnatoria", "fattura_riepilogativa",
];

/**
 * Una fattura si incassa finché ha un residuo, non finché ha una certa etichetta: mandandola allo SDI lo stato diventa
 * «inviata_sdi», e prima del 20/09/2026 spariva dal registro. Mai una bozza, una stornata o un'annullata.
 */
export const STATI_REGISTRO_INCASSI: StatoDocumento[] = [
  "emessa", "parzialmente_pagata", "inviata_sdi", "consegnata", "accettata", "rifiutata", "scaduta",
];

/** Le note di credito che tolgono davvero qualcosa alla loro fattura, come documento_stornato_totale nel database. */
function stornoPerFattura(note: DocumentoFiscale[]): Map<string, number> {
  const storni = new Map<string, number>();
  for (const n of note) {
    if (n.tipo !== "nota_credito" || !n.documento_correlato_id) continue;
    if (["bozza", "annullata", "rifiutata"].includes(n.stato)) continue;
    if (String(n.sdi_stato ?? "").trim().toUpperCase() === "NS") continue;
    const importo = Math.abs(Number(n.totale_da_pagare ?? n.totale_documento ?? 0));
    storni.set(n.documento_correlato_id, (storni.get(n.documento_correlato_id) ?? 0) + importo);
  }
  return storni;
}

/** Le fatture con qualcosa ancora da incassare, al netto delle note di credito emesse. */
export function fattureDaIncassare(documenti: DocumentoFiscale[], note: DocumentoFiscale[] = []): DocumentoFiscale[] {
  const storni = stornoPerFattura(note);
  return documenti
    .filter((d) => TIPI_PAGABILI.includes(d.tipo) && STATI_REGISTRO_INCASSI.includes(d.stato))
    .map((d) => ({ ...d, stornato: storni.get(d.id) ?? 0 }))
    .filter((d) => residuoDaIncassare(d) > 0);
}

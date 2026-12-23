/**
 * I numeri dell'editor della fattura che non si leggono, «12o» (23/12/2026).
 *
 * Nello stato valgono NaN: il testo resta nel campo, e finché ce n'è uno la bozza non si salva e il documento non
 * parte. Qui si dice quali sono, e si dà una copia del documento senza: totali e anteprime contano quella, così una
 * lettera battuta per sbaglio non scrive «NaN €» e non rifà le rate su un totale che non c'è.
 */
import { validateDocumento, type ValidationError } from "@/lib/fatturazione/calcoli";
import type { DocumentoFiscale } from "@/types/fatturazione";

const DELLA_RIGA = [["quantita", "la quantità"], ["prezzo_unitario", "il prezzo"], ["sconto_percentuale", "lo sconto"]] as const;

type CampoDelDocumento = "sconto_globale_percentuale" | "arrotondamento" | "bollo_importo"
  | "cassa_aliquota" | "rivalsa_aliquota" | "ritenuta_aliquota" | "altra_ritenuta_aliquota";

/** Il campo, come si chiama e la voce che lo accende: spenta, il suo numero non si calcola e si salva vuoto. */
const DEL_DOCUMENTO: Array<[campo: CampoDelDocumento, nome: string, voce?: keyof DocumentoFiscale]> = [
  ["sconto_globale_percentuale", "Sconto sul totale: la percentuale"],
  ["arrotondamento", "Arrotondamento: l'importo"],
  ["bollo_importo", "Imposta di bollo: l'importo", "bollo_virtuale"],
  ["cassa_aliquota", "Cassa previdenziale: l'aliquota", "cassa_previdenziale"],
  ["rivalsa_aliquota", "Rivalsa INPS: l'aliquota", "rivalsa_inps"],
  ["ritenuta_aliquota", "Ritenuta d'acconto: l'aliquota", "ritenuta_acconto"],
  ["altra_ritenuta_aliquota", "Altra ritenuta: l'aliquota", "altra_ritenuta"],
];

const daCorreggere = (field: string, quale: string): ValidationError =>
  ({ field, message: `${quale} non è un numero valido`, severity: "error" });

/** Quello che un campo lascia nello stato: il numero, 0 se è vuoto, NaN se non si legge. */
export const numeroDelCampo = (valore: number | null, illeggibile: boolean): number =>
  illeggibile ? Number.NaN : valore ?? 0;

export function numeriIlleggibili(doc: Partial<DocumentoFiscale>): ValidationError[] {
  return [
    ...(doc.righe ?? []).flatMap((riga, i) => DELLA_RIGA
      .filter(([campo]) => Number.isNaN(riga[campo]))
      .map(([campo, nome]) => daCorreggere(`righe[${i}].${campo}`, `Riga ${i + 1}: ${nome}`))),
    ...(doc.scadenze_pagamento ?? []).flatMap((rata, i) =>
      Number.isNaN(rata.importo) ? [daCorreggere("scadenze_pagamento", `Rata ${i + 1}: l'importo`)] : []),
    ...DEL_DOCUMENTO
      .filter(([campo, , voce]) => Number.isNaN(doc[campo]) && (!voce || doc[voce]))
      .map(([campo, nome]) => daCorreggere(campo, nome)),
  ];
}

/** Lo stesso documento senza quei numeri, com'è se il campo fosse vuoto. Se non ce ne sono è proprio lo stesso oggetto. */
export function senzaIlleggibili<T extends Partial<DocumentoFiscale>>(doc: T): T {
  const cambi: Partial<DocumentoFiscale> = {};
  if (doc.righe?.some((riga) => DELLA_RIGA.some(([campo]) => Number.isNaN(riga[campo])))) {
    cambi.righe = doc.righe.map((riga) => {
      const rotti = DELLA_RIGA.filter(([campo]) => Number.isNaN(riga[campo])).map(([campo]) => [campo, 0]);
      return rotti.length ? { ...riga, ...Object.fromEntries(rotti) } : riga;
    });
  }
  if (doc.scadenze_pagamento?.some((rata) => Number.isNaN(rata.importo))) {
    cambi.scadenze_pagamento = doc.scadenze_pagamento.map((rata) => (Number.isNaN(rata.importo) ? { ...rata, importo: 0 } : rata));
  }
  for (const [campo] of DEL_DOCUMENTO) {
    // Il bollo vuoto vale i 2 € di legge, gli altri zero.
    if (Number.isNaN(doc[campo])) cambi[campo] = campo === "bollo_importo" ? undefined : 0;
  }
  return Object.keys(cambi).length ? { ...doc, ...cambi } : doc;
}

/** I controlli che nascono dai totali: con un numero da correggere direbbero una seconda volta la stessa cosa. */
const DAI_TOTALI = /^(scadenze|totale_|riepilogo_iva|bollo_|sconto_globale|rivalsa_inps)|_importo$/;

/** I controlli di sempre, con davanti i numeri che non si leggono. */
export function controllaDocumento(
  doc: Parameters<typeof validateDocumento>[0],
  contestoPa?: Parameters<typeof validateDocumento>[1],
): ValidationError[] {
  const illeggibili = numeriIlleggibili(doc);
  const altri = validateDocumento(senzaIlleggibili(doc), contestoPa);
  if (!illeggibili.length) return altri;
  const campi = new Set(illeggibili.map((e) => e.field));
  return [...illeggibili, ...altri.filter((e) => !campi.has(e.field) && !DAI_TOTALI.test(e.field))];
}

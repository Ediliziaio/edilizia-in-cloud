/**
 * «Quanti documenti non sono entrati nel calcolo, e perché» (P0-3 dell'audit
 * del 30/11/2026).
 *
 * Il motore della liquidazione conta i documenti che non ha potuto usare —
 * `acquisti_senza_riepilogo`, `vendite_senza_riepilogo`,
 * `reverse_charge_aliquota_ignota`, `acquisti_fuori_termine_detrazione`,
 * `acquisti_senza_data_ricezione` — e li mette nel JSON. Nessun componente li
 * stampava: l'utente arrivava alla via manuale, dove i controlli automatici si
 * disapplicano, senza sapere che 72 documenti erano stati scartati.
 *
 * Qui i contatori diventano frasi, in un posto solo, perché la scheda della
 * liquidazione e il registro dicano le stesse cose con le stesse parole.
 */
export interface DocumentiDelPeriodo {
  acquisti?: number | null;
  vendite?: number | null;
  acquisti_senza_riepilogo?: number | null;
  vendite_senza_riepilogo?: number | null;
  documenti_senza_importi?: number | null;
  reverse_charge_aliquota_ignota?: number | null;
  acquisti_fuori_termine_detrazione?: number | null;
  acquisti_senza_data_ricezione?: number | null;
}

export interface DocumentiScartati {
  /**
   * Quanti documenti il calcolo NON ha potuto usare per il loro valore vero:
   * quelli senza il riepilogo per aliquota e le fatture in reverse charge
   * senza aliquota. Sono due insiemi disgiunti — una riga in reverse charge
   * sta dentro un riepilogo, quindi un documento senza riepilogo non può
   * essere anche fra le seconde — e si sommano.
   *
   * Il termine di detrazione scaduto e la data di ricezione incerta NON sono
   * qui: quei documenti entrano nei numeri, con una riserva. Stanno fra i
   * `motivi`, perché chi scrive i totali a mano li deve sapere comunque.
   */
  quanti: number;
  /** Una frase per motivo, già pronta da stampare. */
  motivi: string[];
}

const n = (v: unknown): number => {
  const x = typeof v === "number" ? v : Number.parseFloat(String(v ?? ""));
  return Number.isFinite(x) && x > 0 ? Math.round(x) : 0;
};

const quanti = (k: number, uno: string, molti: string) => (k === 1 ? `1 ${uno}` : `${k} ${molti}`);

/** Le ragioni per cui dei documenti del periodo non entrano nei numeri. */
export function documentiScartati(d: DocumentiDelPeriodo | null | undefined): DocumentiScartati {
  const doc = d ?? {};
  const senzaRiepilogo = n(doc.acquisti_senza_riepilogo) + n(doc.vendite_senza_riepilogo);
  const senzaImporti = n(doc.documenti_senza_importi);
  const rc = n(doc.reverse_charge_aliquota_ignota);
  const fuoriTermine = n(doc.acquisti_fuori_termine_detrazione);
  const senzaRicezione = n(doc.acquisti_senza_data_ricezione);
  const motivi: string[] = [];

  if (senzaRiepilogo > 0) {
    motivi.push(
      `${quanti(senzaRiepilogo, "documento", "documenti")} senza il riepilogo IVA per aliquota: `
      + (senzaImporti > 0
        ? `${senzaImporti} di questi non hanno nemmeno gli importi totali e entrano per 0,00.`
        : "entrano nei registri col solo totale IVA."),
    );
  }
  if (rc > 0) {
    motivi.push(
      `${quanti(rc, "fattura", "fatture")} in reverse charge senza aliquota di integrazione: `
      + "l'IVA non è stata integrata, perché l'aliquota non si presume.",
    );
  }
  if (fuoriTermine > 0) {
    motivi.push(
      `${quanti(fuoriTermine, "acquisto", "acquisti")} con il termine di detrazione scaduto `
      + "(art. 19 c. 1 DPR 633/72).",
    );
  }
  if (senzaRicezione > 0) {
    motivi.push(
      `${quanti(senzaRicezione, "acquisto", "acquisti")} senza data di ricezione certa: `
      + "collocati alla data della fattura.",
    );
  }
  return { quanti: senzaRiepilogo + rc, motivi };
}

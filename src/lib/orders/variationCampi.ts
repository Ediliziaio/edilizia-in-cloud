/**
 * Le variazioni come le scrive una persona (22/12/2026): «1.250,00», «€ 1250», una riga lasciata vuota.
 *
 * La bozza salvata resta nella forma di sempre («1250,00»): il server e il database la leggono così, e
 * «1.250» là varrebbe 1,25. Quindi si pulisce qui, prima di salvare e di fare i conti, e
 * `variationDecimal` resta severo.
 */
import { variationDecimal, type VariationDraft, type VariationLine } from "./variationDraft";

/** «1.250,00», «€ 1.250», «1 250» → «1250,00», «1250», «1250». Quello che non si capisce torna com'era. */
export function importoDigitato(raw: string | null | undefined): string {
  // Una bozza di mesi fa può non avere tutti i campi.
  if (!raw) return "";
  const testo = raw.replace(/€|eur(?:o)?/gi, "").replace(/[\s\u00a0\u202f'’]/g, "").replace(/[−–]/g, "-");
  if (!testo) return "";
  if (variationDecimal(testo) !== null) return testo;
  const segno = testo.startsWith("-") ? "-" : "";
  const numero = segno ? testo.slice(1) : testo;
  // Italiano: punti alle migliaia, virgola ai decimali. Tre cifre dopo un punto sono migliaia per forza,
  // perché gli importi hanno al massimo due decimali.
  if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d{1,2})?$/.test(numero)) return segno + numero.replace(/\./g, "");
  // Copiato da un foglio in inglese: «1,250.00».
  if (/^[1-9]\d{0,2}(?:,\d{3})+\.\d{1,2}$/.test(numero)) return segno + numero.replace(/,/g, "").replace(".", ",");
  return raw.trim();
}

/** Il numero scritto da una persona, o `null` se non è un importo. */
export const leggiImporto = (raw: string | null | undefined): number | null => variationDecimal(importoDigitato(raw));

const vuota = (l: VariationLine) => !l.description.trim() && !l.price.trim();

/** La bozza pronta da salvare: importi nella forma del server, righe lasciate vuote tolte, giorni mai vuoti. */
export function bozzaPulita(draft: VariationDraft): VariationDraft {
  const righe = draft.lines ?? [];
  const scritte = righe.filter(l => !vuota(l));
  return {
    ...draft,
    amount: importoDigitato(draft.amount),
    estimatedCost: importoDigitato(draft.estimatedCost),
    days: draft.days?.trim() || "0",
    lines: (scritte.length ? scritte : righe).map(l => ({
      ...l, quantity: importoDigitato(l.quantity), price: importoDigitato(l.price),
      ...(l.cost ? { cost: importoDigitato(l.cost) } : {}),
    })),
  };
}

const centesimi = (n: number) => Math.sign(n) * Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100;

/** Quanto fanno le voci mentre si scrivono: quelle incomplete non contano ancora. */
export function totaleVoci(lines: VariationLine[]): number {
  return centesimi(lines.reduce((somma, l) => {
    const quantita = leggiImporto(l.quantity), prezzo = leggiImporto(l.price);
    return quantita !== null && prezzo !== null ? somma + centesimi(quantita * prezzo) : somma;
  }, 0));
}

/** Di quanto cambia il contratto, anche a bozza incompleta. `null`: l'importo non c'è ancora. */
export function deltaBozza(draft: VariationDraft): number | null {
  const segno = draft.kind === "riduzione" ? -1 : 1;
  if (draft.pricing === "voci") return (draft.lines ?? []).some(l => leggiImporto(l.price) !== null) ? segno * totaleVoci(draft.lines ?? []) : null;
  const importo = leggiImporto(draft.amount);
  return importo === null ? null : segno * importo;
}

/** Il contratto cala: nessuna fase nuova nelle Lavorazioni, come decide `variante_crea_lavori`. */
export const calaIlContratto = (draft: VariationDraft): boolean =>
  draft.kind === "riduzione" || (deltaBozza(draft) ?? 0) < 0;

export interface CampoDaCorreggere { campo: string; frase: string; n?: number }

/**
 * Il primo campo che ferma la variante, con la frase da mostrare: gli stessi controlli di
 * `prepareVariation`, che però non sa dire DOVE. Si passa la bozza già pulita.
 */
export function campoDaCorreggere(draft: VariationDraft): CampoDaCorreggere | null {
  if (!draft.title.trim()) return { campo: "variation-title", frase: "Scrivi il titolo del lavoro extra." };
  if (!draft.description.trim()) return { campo: "variation-description", frase: "Descrivi cosa cambia rispetto al contratto." };
  if (draft.pricing === "voci") {
    if (!draft.lines.length) return { campo: "variation-add-line", frase: "Aggiungi almeno una voce, oppure scegli un prezzo a corpo." };
    for (const [i, l] of draft.lines.entries()) {
      const quantita = variationDecimal(l.quantity), prezzo = variationDecimal(l.price), n = i + 1;
      if (!l.description.trim()) return { campo: `variation-line-${i}`, frase: "Voce {n}: scrivi la descrizione.", n };
      if (quantita === null || quantita <= 0) return { campo: `variation-quantity-${i}`, frase: "Voce {n}: controlla la quantità, con al massimo due decimali.", n };
      if (prezzo === null) return { campo: `variation-price-${i}`, frase: "Voce {n}: scrivi il prezzo, per esempio 85,50.", n };
      if (draft.kind !== "modifica" && prezzo < 0) return { campo: `variation-price-${i}`, frase: "Voce {n}: scrivi il prezzo senza il segno meno.", n };
    }
  } else {
    const importo = variationDecimal(draft.amount);
    if (importo === null) return { campo: "variation-amount", frase: "Scrivi l'importo, per esempio 1.250,00." };
    if (importo < 0 && draft.kind === "aggiunta") return { campo: "variation-amount", frase: "Per togliere lavori scegli «Riduzione dei lavori» e scrivi l'importo senza il segno meno." };
    if (importo < 0 && draft.kind === "riduzione") return { campo: "variation-amount", frase: "Scrivi l'importo senza il segno meno: viene sottratto da solo." };
  }
  if (!/^\d+$/.test(draft.days.trim()) || Number(draft.days) > 3650) return { campo: "variation-days", frase: "Indica da 0 a 3650 giorni interi aggiuntivi." };
  if (draft.estimatedCost?.trim() && variationDecimal(draft.estimatedCost) === null) return { campo: "variation-estimated-cost", frase: "Controlla il costo previsto: per esempio 350,00." };
  return null;
}

/** 1400 → «1400», 1400.5 → «1400,5»: la forma che accetta `variationDecimal`. */
export const numeroItaliano = (n: number): string => String(Math.round(n * 100) / 100).replace(".", ",");
